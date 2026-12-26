begin;
set local lock_timeout = '3s';
set local statement_timeout = '30s';

-- Enrollment, not a name, role, email address or payload flag, defines test
-- work. Authorized reviewers can still open the separate training queues.
-- Close previously issued actions on decision, but never fan out a test case.
do $routing$
declare
  definition text := pg_get_functiondef('private.route_request_workflow_notification()'::regprocedure);
  anchor text := 'perform private.resolve_workflow_notifications(source_type, source_id);';
  reviewer text := pg_get_functiondef('private.create_workflow_notification(uuid,text,uuid,text,text,text,text,text,uuid)'::regprocedure);
  old_branch text := $old$if training and not ('time.export_payroll'=any(grants)) then return null; end if;
      target_action_path := concat('/time/operations?request=',target_source_id,
        '&from=',to_char(work_day-1,'YYYY-MM-DD'),'&through=',to_char(work_day+1,'YYYY-MM-DD'),
        case when training then '&scope=training' else '' end);
      if training then
        target_title := 'Test account request needs review';
        target_action_label := 'Review test request';
      end if;$old$;
begin
  reviewer := replace(reviewer,E'\r\n',E'\n');
  old_branch := replace(old_branch,E'\r\n',E'\n');
  if cardinality(string_to_array(definition,anchor))<>2
    or cardinality(string_to_array(reviewer,old_branch))<>2 then
    raise exception 'Unexpected workflow routing definition.';
  end if;
  execute replace(definition,anchor,anchor || $isolate$
  if exists (select from private.training_accounts t where t.employee_id in (subject_id,requester_id)) then
    return new;
  end if;
  $isolate$);
  -- Direct calls (including action re-open) must not refresh an old inbox row.
  execute replace(reviewer,old_branch,$new$if training then return null; end if;
      target_action_path := concat('/time/operations?request=',target_source_id,
        '&from=',to_char(work_day-1,'YYYY-MM-DD'),'&through=',to_char(work_day+1,'YYYY-MM-DD'));$new$);
end
$routing$;

-- Cover independent status writers and retries against historical notices.
-- Use a fresh snapshot: the request can have been created by this same command.
create function private.is_training_time_notice(source_kind text, source_record uuid)
returns boolean language plpgsql security definer set search_path='' as $$
begin
  if source_kind='time_adjustment_request' then
    return exists (
      select from public.time_adjustment_requests r
      join private.training_accounts t on t.employee_id in (r.employee_id,r.submitted_by)
      where r.id=source_record
    );
  elsif source_kind='time_correction_request' then
    return exists (
      select from public.time_event_corrections c
      join public.time_events e on e.id=c.time_event_id
      join private.training_accounts t on t.employee_id in (e.employee_id,c.requested_by)
      where c.id=source_record
    );
  elsif source_kind in ('call_off_request','call_off_report') then
    return exists (
      select from public.call_off_reports r
      join private.training_accounts t on t.employee_id in (r.employee_id,r.reported_by)
      where r.id=source_record
    );
  elsif source_kind='shift_coverage' then
    return exists (
      select from public.shift_coverage_cases c
      join public.call_off_reports r on r.id=c.call_off_report_id
      join private.training_accounts t on t.employee_id in (r.employee_id,r.reported_by)
      where c.id=source_record
    );
  elsif source_kind='shift_request' then
    return exists (
      select from public.shift_requests r
      join private.training_accounts t on t.employee_id=r.employee_id
      where r.id=source_record
    ) or exists (
      select from public.shift_requests s join public.shift_coverage_cases c on c.coverage_shift_id=s.shift_id
      join public.call_off_reports r on r.id=c.call_off_report_id
      join private.training_accounts t on t.employee_id in (r.employee_id,r.reported_by)
      where s.id=source_record
    );
  elsif source_kind='availability_request' then
    return exists (
      select from public.employee_availability r
      join private.training_accounts t on t.employee_id in (r.employee_id,r.submitted_by)
      where r.id=source_record
    );
  elsif source_kind='time_off_request' then
    return exists (
      select from public.time_off_requests r
      join private.training_accounts t on t.employee_id=r.employee_id
      where r.id=source_record
    );
  elsif source_kind='timekeeping_operational_exception' then
    return exists (
      select from public.timekeeping_operational_exceptions x
      join private.training_accounts t on t.employee_id=x.employee_id
      where x.id=source_record
    );
  end if;
  return false;
end
$$;

create function private.filter_training_time_notice()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  if tg_table_name='employee_notifications' then
    -- Retiring a historical action is allowed. An INSERT, even if already
    -- resolved, must not reach downstream AFTER INSERT delivery hooks.
    if tg_op='UPDATE' and new.resolved_at is not null then return new; end if;
    if private.is_training_time_notice(new.source_type,new.source_id) then return null; end if;
  elsif exists (
    select from public.employee_notifications n where n.id=new.notification_id
      and private.is_training_time_notice(n.source_type,n.source_id)
  ) then
    return null;
  end if;
  return new;
end
$$;

-- Do not remove timekeeping evidence, job receipts or review history. Stop
-- the two independent automation outputs before any alert or email is queued.
create function private.filter_training_attendance_notice()
returns trigger language plpgsql security definer set search_path='' as $$
declare
  employee uuid;
  related_type text;
  related_id uuid;
begin
  if tg_table_name='operational_alerts' then
    employee := new.employee_id;
    related_type := new.related_record_type;
    related_id := new.related_record_id;
  else
    employee := new.recipient_employee_id;
    related_type := new.aggregate_type;
    related_id := new.aggregate_id;
  end if;
  if exists (select from private.training_accounts t where t.employee_id=employee) then
    return null;
  end if;
  if private.is_training_time_notice(related_type,related_id) then return null; end if;
  return new;
end
$$;
revoke all on function private.is_training_time_notice(text,uuid), private.filter_training_time_notice(),
  private.filter_training_attendance_notice() from public,anon,authenticated,service_role;

create trigger isolate_training_time_notices before insert or update of source_type,source_id,resolved_at on public.employee_notifications
  for each row when (new.source_type in (
    'time_adjustment_request','time_correction_request','call_off_request','call_off_report','shift_coverage',
    'shift_request','availability_request','time_off_request','timekeeping_operational_exception'
  ))
  execute function private.filter_training_time_notice();
create trigger isolate_training_time_email before insert on public.employee_notification_email_deliveries
  for each row execute function private.filter_training_time_notice();
create trigger isolate_training_time_push before insert on private.employee_push_deliveries
  for each row execute function private.filter_training_time_notice();
create trigger isolate_training_operational_alerts before insert on public.operational_alerts
  for each row execute function private.filter_training_attendance_notice();
create trigger isolate_training_alert_reopen before update of active on public.operational_alerts
  for each row when (new.active and not old.active) execute function private.filter_training_attendance_notice();
create trigger isolate_training_outbox before insert on private.notification_outbox
  for each row execute function private.filter_training_attendance_notice();

-- Use the same event-level open/void flags as payroll. Keep the count across
-- dates, not just the selected day. Do not change clock eligibility or lastEvent.
do $dashboard$
declare
  definition text := replace(pg_get_functiondef('public.get_timekeeping_dashboard(date)'::regprocedure),E'\r\n',E'\n');
  original text := $old$'voided', exists (select 1 from public.time_event_corrections correction where correction.time_event_id = event.id and correction.approved_at is not null and correction.voided)
  ) order by event.recorded_at desc), '[]'::jsonb) into recent_events
  from public.time_events event
  where event.employee_id = viewer_employee_id
    and (event.recorded_at at time zone employee_record.time_zone)::date = target_date;

  select count(*)::integer into pending_correction_count
  from public.time_event_corrections correction join public.time_events event on event.id = correction.time_event_id
  where event.employee_id = viewer_employee_id and correction.approved_at is null;$old$;
begin
  original := replace(original,E'\r\n',E'\n');
  if cardinality(string_to_array(definition,original))<>2 then
    raise exception 'Unexpected time dashboard correction definition.';
  end if;
  execute replace(definition,original,$new$'voided', exists (select 1 from public.time_event_corrections correction where correction.time_event_id = event.id and correction.approved_at is not null and correction.voided),
    'pendingCorrection', exists (select from private.timekeeping_effective_event_projection p
      where p.event_id=event.id and p.employee_id=viewer_employee_id and p.pending_correction and not p.voided)
  ) order by event.recorded_at desc), '[]'::jsonb),
  (select count(*)::integer from private.timekeeping_effective_event_projection p
    where p.employee_id=viewer_employee_id and p.pending_correction and not p.voided)
  into recent_events, pending_correction_count
  from public.time_events event
  where event.employee_id = viewer_employee_id
    and (event.recorded_at at time zone employee_record.time_zone)::date = target_date;$new$);
end
$dashboard$;

notify pgrst,'reload schema';
commit;
