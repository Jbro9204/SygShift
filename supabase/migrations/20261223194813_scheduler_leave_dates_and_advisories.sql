begin;
set local lock_timeout = '2s';
set local statement_timeout = '15s';

-- Leave remains one immutable request. Store only dated, audited exclusions
-- from its scheduling interval, never a new approval or a payroll adjustment.
create table private.time_off_date_releases (
  request_id uuid not null references public.time_off_requests(id) on delete restrict,
  revision integer not null check (revision > 0),
  primary key (request_id, revision),
  reviewer_id uuid not null references public.employees(id) on delete restrict,
  recorded_at timestamptz not null,
  released_from date not null,
  released_through date not null check (released_through >= released_from),
  original_window tstzrange not null,
  released_window tstzrange not null check (not isempty(released_window) and released_window <@ original_window and lower(released_window) > recorded_at),
  reason text not null check (char_length(reason) between 1 and 2000)
);
create index time_off_date_releases_reviewer_idx on private.time_off_date_releases(reviewer_id);
alter table private.time_off_date_releases enable row level security;
alter table private.time_off_date_releases force row level security;
revoke all on private.time_off_date_releases from public,anon,authenticated,service_role;
create trigger time_off_date_releases_immutable before update or delete on private.time_off_date_releases
for each row execute function private.prevent_append_only_change();
create trigger maintenance_write_guard before insert or update or delete on private.time_off_date_releases
for each row execute function private.enforce_maintenance_feature_write('requests');

create function private.remaining_leave_v1(request_key uuid, original_span tstzrange)
returns tstzmultirange language plpgsql stable security definer set search_path='' as $$
declare
  effective tstzmultirange := tstzmultirange(private.effective_time_off_window(request_key,original_span));
  receipt record;
begin
  for receipt in select original_window,released_window from private.time_off_date_releases where request_id=request_key loop
    if original_span is distinct from receipt.original_window then
      raise check_violation using message='The original leave dates could not be verified.';
    end if;
    effective := effective - tstzmultirange(receipt.released_window);
  end loop;
  return effective;
end $$;
revoke all on function private.remaining_leave_v1(uuid,tstzrange) from public,anon,authenticated,service_role;

-- Keep the canonical protections for existing cancellations/early returns.
-- Both request readers and the early-return writer consult the same context.
alter function private.time_off_cancellation_context(uuid,uuid,timestamptz) rename to time_off_context_before_releases_v1;
create function private.time_off_cancellation_context(target_request_id uuid, viewer_id uuid, evaluated_at timestamptz)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare
  ctx jsonb := private.time_off_context_before_releases_v1(target_request_id,viewer_id,evaluated_at);
  request_row public.time_off_requests%rowtype;
  original_span tstzrange;
  spans tstzmultirange;
  zone text := ctx->>'timeZone';
  first_day date := (evaluated_at at time zone zone)::date + 1;
  rev integer;
  allowed boolean:=(ctx->>'blockReason') is null;
  periods jsonb;
  released jsonb;
begin
  if ctx is null then return null; end if;
  select * into request_row from public.time_off_requests where id=target_request_id;
  if request_row.starts_on=request_row.ends_on or request_row.partial_day_start is not null
    or request_row.partial_day_end is not null or request_row.pay_treatment is distinct from 'unpaid'
    or request_row.request_type is distinct from 'unpaid_time_off'
    or coalesce(request_row.employment_type_snapshot,'') not in ('hourly','flex')
    or nullif(btrim(request_row.submission_snapshot->>'timeZone'),'') is null then return ctx; end if;
  original_span:=tstzrange((ctx->>'startsAt')::timestamptz,(ctx->>'endsAt')::timestamptz,'[)');
  spans:=private.remaining_leave_v1(target_request_id,original_span);
  select coalesce(max(revision),0), coalesce(jsonb_agg(jsonb_build_object(
    'from',released_from,'through',released_through,'recordedAt',recorded_at) order by revision),'[]'::jsonb)
    into rev,released from private.time_off_date_releases where request_id=target_request_id;
  select coalesce(jsonb_agg(jsonb_build_object('startsAt',lower(span),'endsAt',upper(span),
    'from',(lower(span) at time zone zone)::date,'through',((upper(span)-interval '1 microsecond') at time zone zone)::date)
    order by lower(span)),'[]'::jsonb) into periods from unnest(spans) span;
  -- A released prefix is not leave taken. The last remaining day can still be
  -- canceled before it starts. An interior gap after used leave is different:
  -- release future dates only, never cancel the retained historical portion.
  if rev>0 and ctx->>'phase'='in_progress' and not (spans @> evaluated_at) then
    if lower(spans)>evaluated_at then
      ctx:=ctx||jsonb_build_object('phase','future','canEndNow',false,'canCancel',allowed);
    elsif upper(spans)<=evaluated_at then
      ctx:=ctx||jsonb_build_object('phase','ended','canEndNow',false,'blockReason',
        coalesce(ctx->>'blockReason','No unused leave remains.'));
    elsif allowed then
      ctx:=ctx||jsonb_build_object('canEndNow',false,'blockReason','Today is already released. Review the remaining dates.');
    end if;
  end if;
  return ctx || jsonb_build_object('remaining',periods,'released',released,'revision',rev,
    'firstReleasableOn',greatest(first_day,request_row.starts_on),
    'canReleaseDates', (ctx->>'phase') in ('future','in_progress') and
      allowed
      and upper(spans) > (first_day::timestamp at time zone zone)
      and (spans <@ tstzmultirange(tstzrange(first_day::timestamp at time zone zone,null,'[)')) is false
        or jsonb_array_length(periods)>1 or periods->0->>'from' <> periods->0->>'through'));
end $$;
revoke all on function private.time_off_cancellation_context(uuid,uuid,timestamptz) from public,anon,authenticated,service_role;

-- Keep the cancellation RPC, its original approval and its full-window HR and
-- payroll checks. Only its start gate uses the earliest date still approved.
do $cancel$
declare
  body text:=pg_get_functiondef('public.cancel_approved_time_off_request(uuid,text)'::regprocedure);
  original text:='if lower(request_span) <= clock_timestamp() then';
  stamp text:='cancellation_time := clock_timestamp();';
begin
  if cardinality(string_to_array(body,original))<>2 or cardinality(string_to_array(body,stamp))<>2 then
    raise exception 'Approved leave cancellation changed.';
  end if;
  body:=replace(body,original,$new$if exists(select 1 from private.time_off_date_releases where request_id=target_request_id) then
    lock table private.hr_leave_cases,private.payroll_export_rows in share mode nowait;
  end if;
  if (lower(private.remaining_leave_v1(target_request_id,request_span)) > clock_timestamp()) is not true then$new$);
  execute replace(body,stamp,$new$cancellation_time := clock_timestamp();
  if (lower(private.remaining_leave_v1(target_request_id,request_span)) > cancellation_time) is not true then
    raise check_violation using message='Leave has started. Refresh the request before continuing.';
  end if;$new$);
end $cancel$;

create function public.release_approved_leave_dates_v1(target_request_id uuid, target_employee_id uuid,
  expected_revision integer, release_from date, release_through date, target_reason text)
returns boolean language plpgsql security definer set search_path='' as $$
declare
  actor uuid:=public.current_employee_id();
  row_before public.time_off_requests%rowtype;
  prior private.time_off_date_releases%rowtype;
  clean_reason text:=btrim(coalesce(target_reason,''),E' \n\r\t');
  at_time timestamptz;
  ctx jsonb;
  original_span tstzrange;
  removed tstzrange;
  retained tstzmultirange;
begin
  if actor is null or actor=target_employee_id or public.has_effective_permission('requests.manage') is not true
    or public.has_mfa() is not true then
    raise insufficient_privilege using message='An independent authorized reviewer with MFA is required.';
  end if;
  if target_employee_id is null or expected_revision is null or expected_revision<0
    or release_from is null or release_through is null or not isfinite(release_from) or not isfinite(release_through)
    or release_from>release_through or char_length(clean_reason) not between 1 and 2000 then
    raise check_violation using message='Choose future dates and provide a reason.';
  end if;
  perform private.lock_employee_schedule_time_off(target_employee_id);
  select * into row_before from public.time_off_requests where id=target_request_id and employee_id=target_employee_id for update;
  if not found or row_before.status<>'approved' then raise check_violation using message='Review the current approval.'; end if;
  perform 1 from public.employees where id=target_employee_id for share;
  select * into prior from private.time_off_date_releases where request_id=target_request_id order by revision desc limit 1;
  if coalesce(prior.revision,0) <> expected_revision then
    if prior.revision=expected_revision+1 and prior.reviewer_id=actor and prior.reason=clean_reason
      and prior.released_from=release_from and prior.released_through=release_through then return true; end if;
    raise check_violation using message='Leave changed. Review the current dates.';
  end if;
  -- Do not race a case creation or payroll lock. Fail promptly if either writer is active.
  lock table private.hr_leave_cases,private.payroll_export_rows in share mode nowait;
  at_time:=clock_timestamp();
  ctx:=private.time_off_cancellation_context(target_request_id,actor,at_time);
  if (ctx->>'canReleaseDates')::boolean is not true or release_from<(ctx->>'firstReleasableOn')::date
     or release_through>row_before.ends_on then
    raise check_violation using message='Only eligible, unused future dates can be released.';
  end if;
  original_span:=tstzrange((ctx->>'startsAt')::timestamptz,(ctx->>'endsAt')::timestamptz,'[)');
  removed:=private.time_off_window(release_from,release_through,null,null,ctx->>'timeZone');
  retained:=private.remaining_leave_v1(target_request_id,original_span);
  if not (retained @> removed) or retained=tstzmultirange(removed) or lower(removed)<=at_time then
    raise check_violation using message='Release only part of the remaining leave, without crossing an already released date.';
  end if;
  insert into private.time_off_date_releases(request_id,revision,reviewer_id,recorded_at,released_from,released_through,original_window,released_window,reason)
    values(target_request_id,expected_revision+1,actor,at_time,release_from,release_through,original_span,removed,clean_reason);
  insert into private.audit_events(auth_user_id,employee_id,schema_name,table_name,operation,row_id,old_record,new_record)
    values(auth.uid(),actor,'public','time_off_requests','RELEASE_APPROVED_DATES',target_request_id::text,
      jsonb_build_object('employeeId',target_employee_id,'originalWindow',original_span,'retained',retained,'approval',row_before.decision_snapshot),
      jsonb_build_object('revision',expected_revision+1,'released',removed,'retained',retained-tstzmultirange(removed),
        'timeZone',ctx->>'timeZone','reason',clean_reason,'reviewedAt',at_time));
  return true;
end $$;
revoke all on function public.release_approved_leave_dates_v1(uuid,uuid,integer,date,date,text) from public,anon,authenticated,service_role;
grant execute on function public.release_approved_leave_dates_v1(uuid,uuid,integer,date,date,text) to authenticated;

-- A staffing advisory is an operational heads-up, never availability policy,
-- a scheduling override, an employee absence, a leave event or a pay record.
create table private.staffing_advisories (
  id uuid primary key default gen_random_uuid(),
  employee_id uuid not null references public.employees(id) on delete restrict,
  revision integer not null check (revision>0),
  unique(employee_id,revision),
  reviewer_id uuid not null references public.employees(id) on delete restrict,
  recorded_at timestamptz not null,
  unavailable_until timestamptz check (unavailable_until>recorded_at and isfinite(unavailable_until)),
  reason text not null check (char_length(reason) between 1 and 500)
);
create index staffing_advisories_reviewer_idx on private.staffing_advisories(reviewer_id);
alter table private.staffing_advisories enable row level security;
alter table private.staffing_advisories force row level security;
revoke all on private.staffing_advisories from public,anon,authenticated,service_role;
create trigger staffing_advisories_immutable before update or delete on private.staffing_advisories
for each row execute function private.prevent_append_only_change();
create trigger maintenance_write_guard_requests before insert or update or delete on private.staffing_advisories
for each row execute function private.enforce_maintenance_feature_write('requests');
create trigger maintenance_write_guard_schedule before insert or update or delete on private.staffing_advisories
for each row execute function private.enforce_maintenance_feature_write('schedule');

create function private.staffing_until_v1(target_employee_id uuid)
returns timestamptz language sql stable security invoker set search_path='' as $$
  select case when a.unavailable_until>statement_timestamp() then a.unavailable_until end
  from private.staffing_advisories a where a.employee_id=target_employee_id order by a.revision desc limit 1
$$;
revoke all on function private.staffing_until_v1(uuid) from public,anon,authenticated,service_role;

create function public.get_staffing_advisories_v1()
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare result jsonb;
begin
  if public.current_employee_id() is null or public.has_mfa() is not true or
    not exists(select 1 from unnest(array['scheduler.view','scheduler.manage','schedule.manage','schedule.publish',
      'schedule.view','requests.manage']) permission where public.has_effective_permission(permission)) then
    raise insufficient_privilege using message='Verified team schedule or request access is required.';
  end if;
  select coalesce(jsonb_agg(jsonb_build_object('id',a.id,'employeeId',a.employee_id,
    'name',coalesce(nullif(e.preferred_name,''),e.first_name)||' '||e.last_name,
    'until',a.unavailable_until,'remainingMs',ceil(extract(epoch from a.unavailable_until-statement_timestamp())*1000))
    order by a.unavailable_until,a.id),'[]'::jsonb)
  into result from (select distinct on (employee_id) id,employee_id,unavailable_until
    from private.staffing_advisories order by employee_id,revision desc) a
  join public.employees e on e.id=a.employee_id and e.status='active'
  where a.unavailable_until>statement_timestamp();
  return result;
end $$;
revoke all on function public.get_staffing_advisories_v1() from public,anon,authenticated,service_role;
grant execute on function public.get_staffing_advisories_v1() to authenticated;

create function public.set_staffing_advisory_v1(target_employee_id uuid, expected_id uuid, until_date date, until_time time, target_reason text)
returns boolean language plpgsql security definer set search_path='' as $$
declare
  actor uuid:=public.current_employee_id();
  clean_reason text:=btrim(coalesce(target_reason,''),E' \n\r\t');
  now_at timestamptz;
  until_at timestamptz;
  current_id uuid;
  prior private.staffing_advisories%rowtype;
  saved_id uuid;
begin
  if actor is null or target_employee_id=actor or public.has_mfa() is not true or
    (public.has_effective_permission('requests.manage') is not true and public.has_effective_permission('schedule.manage') is not true
     and public.has_effective_permission('scheduler.manage') is not true) then
    raise insufficient_privilege using message='Independent management access with MFA is required.';
  end if;
  if char_length(clean_reason) not between 1 and 500 or num_nonnulls(until_date,until_time)=1 then
    raise check_violation using message='Provide a reason and both parts of the end time.';
  end if;
  perform private.lock_employee_schedule_time_off(target_employee_id);
  perform 1 from public.employees where id=target_employee_id and status='active' for share;
  if not found then raise check_violation using message='Choose an active employee.'; end if;
  select * into prior from private.staffing_advisories where employee_id=target_employee_id order by revision desc limit 1;
  now_at:=clock_timestamp();
  current_id:=case when prior.unavailable_until>now_at then prior.id end;
  if current_id is distinct from expected_id then
    raise check_violation using message='Status changed. Refresh before continuing.';
  end if;
  if until_date is not null then
    if not isfinite(until_date) or until_time>=time '24:00' then raise check_violation using message='Choose a valid end time.'; end if;
    until_at:=private.time_off_local_instant(until_date,until_time,'America/Denver');
    if until_at<=now_at then raise check_violation using message='Choose a future Denver end time.'; end if;
  elsif current_id is null then raise check_violation using message='No active staffing advisory to clear.';
  end if;
  insert into private.staffing_advisories(employee_id,revision,reviewer_id,recorded_at,unavailable_until,reason)
    values(target_employee_id,coalesce(prior.revision,0)+1,actor,now_at,until_at,clean_reason) returning id into saved_id;
  insert into private.audit_events(auth_user_id,employee_id,schema_name,table_name,operation,row_id,old_record,new_record)
    values(auth.uid(),actor,'private','staffing_advisories','STAFFING_ADVISORY',saved_id::text,
      jsonb_build_object('id',current_id,'until',prior.unavailable_until),
      jsonb_build_object('employeeId',target_employee_id,'until',until_at,'reason',clean_reason,'reviewedAt',now_at));
  return true;
end $$;
revoke all on function public.set_staffing_advisory_v1(uuid,uuid,date,time,text) from public,anon,authenticated,service_role;
grant execute on function public.set_staffing_advisory_v1(uuid,uuid,date,time,text) to authenticated;

-- All scheduling consumers already use the same early-return helper for
-- overlap checks. Extend only that expression. Refuse an unexpected shape.
do $patch$
declare
  signature text;
  definition text;
  original text:='private.effective_time_off_window(';
  roster text:='private.scheduler_candidate_checks_v1(uuid,text,uuid,uuid,uuid,date,jsonb,text,boolean,boolean,boolean,date,boolean)';
  old_flag text:=$old$return jsonb_build_object('available',not (absent or unavailable or collision),$old$;
  replacement text:=$new$declare
    advisory_until timestamptz:=private.staffing_until_v1(employee_key);
  begin
    if advisory_until is not null and (
      (jsonb_array_length(proposals)=0 and advisory_until>anchor_week::timestamp at time zone 'America/Denver')
      or exists(select 1 from jsonb_array_elements(proposals) q
          where (q->>'startsAt')::timestamptz<advisory_until and (q->>'endsAt')::timestamptz>statement_timestamp())
    ) then
      warnings:=array_append(warnings,'Unavailable until '||to_char(advisory_until at time zone 'America/Denver','MM/DD/YYYY FMHH12:MI AM')||' Denver (advisory).');
      unavailable:=true;
    end if;
  end;
  return jsonb_build_object('available',not (absent or unavailable or collision),$new$;
begin
  foreach signature in array array[
    'private.enforce_assignment_capacity_and_overlap()',
    'private.salaried_shift_assignment_has_approved_time_off(uuid)',
    'public.submit_time_off_request_v2(text,date,date,time without time zone,time without time zone,date,text)',
    'public.replace_schedule_week_draft_from_revision(uuid,date,boolean,boolean)',
    roster
  ] loop
    definition:=pg_get_functiondef(to_regprocedure(signature));
    if definition is null or length(definition)-length(replace(definition,original,''))<>length(original) then
      raise exception 'Expected one leave overlap check in %',signature;
    end if;
    definition:=replace(definition,original,'private.remaining_leave_v1(');
    if signature=roster then
      if strpos(definition,old_flag)=0 then raise exception 'Scheduler candidate flags changed.'; end if;
      definition:=replace(definition,old_flag,replacement);
    end if;
    execute definition;
  end loop;

  -- Keep immutable submitted dates in the detail/history. For adjusted rows
  -- classify by the exact end instant, not midnight in the viewer's zone.
  definition:=pg_get_functiondef('public.get_time_off_request_page_v1(text,text,text,integer,jsonb,uuid)'::regprocedure);
  if strpos(definition,'r.created_at,r.ends_on,r.status::text as status')=0 or strpos(definition,'r.ends_on>=local_today')=0
    or strpos(definition,'ends_on<local_today')=0
    or strpos(definition,'left join private.time_off_request_early_returns early on early.request_id=r.id')=0 then
    raise exception 'Time-off history cohort changed.';
  end if;
  definition:=replace(definition,'ends_on<local_today','past_end');
  definition:=replace(definition,'r.created_at,r.ends_on,r.status::text as status',
    'r.created_at,coalesce(adjusted.until_at<=cutoff,r.ends_on<local_today) as past_end,r.status::text as status');
  definition:=replace(definition,'r.ends_on>=local_today','coalesce(adjusted.until_at>cutoff,r.ends_on>=local_today)');
  definition:=replace(definition,'left join private.time_off_request_early_returns early on early.request_id=r.id',
    $new$left join private.time_off_request_early_returns early on early.request_id=r.id
      left join lateral (
        select upper(tstzmultirange(d.original_window) - range_agg(d.released_window)) as until_at
        from private.time_off_date_releases d where d.request_id=r.id group by d.original_window
      ) adjusted on true$new$);
  execute definition;

  -- Enrich only the candidates the existing coverage workspace authorized.
  -- A notice must not modify assignment eligibility or expose the reason.
  definition:=pg_get_functiondef('public.get_call_off_coverage_workspace(uuid)'::regprocedure);
  if strpos(definition,$old$return payload || jsonb_build_object('actionable', true);$old$)=0 then
    raise exception 'Unexpected coverage response.';
  end if;
  definition:=replace(definition,$old$return payload || jsonb_build_object('actionable', true);$old$,
    $new$if jsonb_typeof(payload->'candidates')='array' then
      payload:=jsonb_set(payload,'{candidates}',(
        select coalesce(jsonb_agg(case
          when (item->>'eligible')::boolean and exists(
            select 1 from public.time_off_requests r join public.employees e on e.id=r.employee_id
            where r.employee_id=(item->>'id')::uuid and r.status='approved'
              and private.remaining_leave_v1(r.id,private.time_off_window(r.starts_on,r.ends_on,
                r.partial_day_start,r.partial_day_end,coalesce(nullif(r.submission_snapshot->>'timeZone',''),e.time_zone)))
                  && tstzrange((payload#>>'{shift,startsAt}')::timestamptz,shift_ends_at,'[)')
          ) then item||jsonb_build_object('eligible',false,'available',false,'recommended',false,
            'blockReason','Approved time off overlaps this shift.')
          when shift_ends_at>statement_timestamp() and private.staffing_until_v1((item->>'id')::uuid) >
            (payload#>>'{shift,startsAt}')::timestamptz then item||jsonb_build_object(
              'recommended',false,'staffingUntil',private.staffing_until_v1((item->>'id')::uuid))
          else item end order by position),'[]'::jsonb)
        from jsonb_array_elements(payload->'candidates') with ordinality t(item,position)));
    end if;
    return payload || jsonb_build_object('actionable', true);$new$);
  execute definition;

  -- Attendance reports retain one event per request, even when a middle
  -- date was released. Choose the first remaining span in the report window.
  definition:=replace(pg_get_functiondef('private.get_attendance_events(date,date)'::regprocedure),E'\r\n',E'\n');
  if strpos(definition,'left join private.time_off_request_early_returns early_return on early_return.request_id = request.id')=0
    or strpos(definition,'else private.effective_time_off_window(request.id,private.time_off_window(')=0 then
    raise exception 'Attendance projection changed.';
  end if;
  definition:=replace(definition,'left join private.time_off_request_early_returns early_return on early_return.request_id = request.id',
    $new$left join lateral (
      select request.id as request_id,coalesce(e.time_zone,request.submission_snapshot->>'timeZone') as time_zone
      from (values (1)) seed(n) left join private.time_off_request_early_returns e on e.request_id=request.id
      where e.request_id is not null or exists(select 1 from private.time_off_date_releases d where d.request_id=request.id)
    ) early_return on true$new$);
  definition:=replace(definition,'else private.effective_time_off_window(request.id,private.time_off_window(',
    'else (select kept from unnest(private.remaining_leave_v1(request.id,private.time_off_window(');
  if strpos(definition,'employee.time_zone))) end as span')=0 then raise exception 'Attendance window changed.'; end if;
  definition:=replace(definition,'employee.time_zone))) end as span',
    $new$employee.time_zone)))) kept
          where kept && tstzrange(target_from_date::timestamp at time zone early_return.time_zone,
             (target_through_date+1)::timestamp at time zone early_return.time_zone,'[)')
          order by lower(kept) limit 1) end as span$new$);
  execute definition;
end $patch$;
notify pgrst,'reload schema';
commit;
