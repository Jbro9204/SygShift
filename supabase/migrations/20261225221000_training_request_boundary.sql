begin;
set local lock_timeout = '4s';
set local statement_timeout = '30s';

-- Scope the installed readers after their normal permission, date and
-- employee checks. Only the UUID registry determines account membership.
-- Keep personal history available even to an employee enrolled for testing.
alter function public.get_missing_time_request_workspace(date,date) set schema private;
alter function public.get_pending_time_event_corrections(date,date) set schema private;
alter function public.get_timekeeping_operations_workspace(date,date) set schema private;
revoke all on function private.get_missing_time_request_workspace(date,date),
  private.get_pending_time_event_corrections(date,date),
  private.get_timekeeping_operations_workspace(date,date) from public,anon,authenticated,service_role;

create function private.require_training_request_review()
returns void language plpgsql stable security invoker set search_path='' as $$
begin
  if private.current_employee_id() is null or public.has_mfa() is not true
     or public.has_effective_permission('time.export_payroll') is not true
     or public.has_effective_permission('time.adjustments.review') is not true then
    raise insufficient_privilege using message='Verified test account and request review access required.';
  end if;
end
$$;
revoke all on function private.require_training_request_review() from public,anon,authenticated,service_role;

create function private.scoped_missing_time_requests(first_day date,last_day date,training boolean,personal boolean)
returns jsonb language plpgsql stable security invoker set search_path='' as $$
declare
  result jsonb;
  actor uuid := private.current_employee_id();
  key text;
  scoped jsonb;
begin
  if training then perform private.require_training_request_review(); end if;
  result := private.get_missing_time_request_workspace(first_day,last_day);
  foreach key in array array['requests','punchDecisions'] loop
    if jsonb_typeof(result->key) is distinct from 'array' then
      raise check_violation using message='Incomplete request history.';
    end if;
    if personal or result->>'canReviewAdjustments' is distinct from 'true' then
      select coalesce(jsonb_agg(item order by n),'[]'::jsonb) into scoped
      from jsonb_array_elements(result->key) with ordinality r(item,n)
      where (item->>'employeeId')::uuid=actor;
    else
      scoped := private.payroll_account_scope(result->key,training);
    end if;
    result := jsonb_set(result,array[key],scoped);
  end loop;
  if personal then result := result || '{"canReviewAdjustments":false}'::jsonb; end if;
  if training then result := result || jsonb_build_object('scope','training','posts','[]'::jsonb); end if;
  return result;
end
$$;
revoke all on function private.scoped_missing_time_requests(date,date,boolean,boolean) from public,anon,authenticated,service_role;

create function public.get_missing_time_request_workspace(
  target_from_date date default current_date - 14,target_through_date date default current_date + 14
) returns jsonb language sql stable security definer set search_path='' as $$
  select private.scoped_missing_time_requests($1,$2,false,false)
$$;
create function public.get_my_missing_time_request_workspace(target_from_date date,target_through_date date)
returns jsonb language sql stable security definer set search_path='' as $$
  select private.scoped_missing_time_requests($1,$2,false,true)
$$;
create function public.get_training_missing_time_request_workspace(target_from_date date,target_through_date date)
returns jsonb language sql stable security definer set search_path='' as $$
  select private.scoped_missing_time_requests($1,$2,true,false)
$$;

create function public.get_pending_time_event_corrections(target_from_date date,target_through_date date)
returns jsonb language sql stable security definer set search_path='' as $$
  select private.payroll_account_scope(private.get_pending_time_event_corrections($1,$2),false)
$$;
create function public.get_training_pending_time_event_corrections(target_from_date date,target_through_date date)
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
  perform private.require_training_request_review();
  return private.payroll_account_scope(private.get_pending_time_event_corrections($1,$2),true);
end
$$;

-- The generic operations reader also contains missing shifts and free-form
-- requests. Actions have requestId, not employeeId; scope them by their parent.
create function private.scoped_time_operations(first_day date,last_day date,training boolean)
returns jsonb language plpgsql stable security invoker set search_path='' as $$
declare
  result jsonb;
  requests jsonb;
  actions jsonb;
begin
  if training then perform private.require_training_request_review(); end if;
  result := private.get_timekeeping_operations_workspace(first_day,last_day);
  requests := private.payroll_account_scope(result->'adjustmentRequests',training);
  select coalesce(jsonb_agg(a.item order by a.n),'[]'::jsonb) into actions
  from jsonb_array_elements(result->'adjustmentRequestActions') with ordinality a(item,n)
  where a.item->>'requestId' in (select r->>'id' from jsonb_array_elements(requests) r);
  if training then
    -- The test queue never returns real staffing, alerts or manual time.
    result := jsonb_build_object('scope','training','serverTimestamp',result->'serverTimestamp',
      'canReviewAdjustments',true,'canViewOperations',false,'canReportCallOff',false,
      'canCreateManualEntry',false,'canResolveExceptions',false,
      'employees','[]'::jsonb,'shifts','[]'::jsonb,'exceptions','[]'::jsonb,'alerts','[]'::jsonb);
  else
    result := result || jsonb_build_object(
      'exceptions',private.payroll_account_scope(result->'exceptions',false),
      'alerts',private.payroll_account_scope(result->'alerts',false));
  end if;
  return result || jsonb_build_object('adjustmentRequests',requests,'adjustmentRequestActions',actions);
end
$$;
revoke all on function private.scoped_time_operations(date,date,boolean) from public,anon,authenticated,service_role;
create function public.get_timekeeping_operations_workspace(
  target_from_date date default current_date - 14,target_through_date date default current_date + 14
) returns jsonb language sql stable security definer set search_path='' as $$
  select private.scoped_time_operations($1,$2,false)
$$;
create function public.get_training_timekeeping_operations_workspace(target_from_date date,target_through_date date)
returns jsonb language sql stable security definer set search_path='' as $$
  select private.scoped_time_operations($1,$2,true)
$$;

revoke all on function public.get_missing_time_request_workspace(date,date),
  public.get_my_missing_time_request_workspace(date,date),
  public.get_training_missing_time_request_workspace(date,date),
  public.get_pending_time_event_corrections(date,date),
  public.get_training_pending_time_event_corrections(date,date),
  public.get_timekeeping_operations_workspace(date,date),
  public.get_training_timekeeping_operations_workspace(date,date) from public,anon,authenticated,service_role;
grant execute on function public.get_missing_time_request_workspace(date,date),
  public.get_my_missing_time_request_workspace(date,date),
  public.get_training_missing_time_request_workspace(date,date),
  public.get_pending_time_event_corrections(date,date),
  public.get_training_pending_time_event_corrections(date,date),
  public.get_timekeeping_operations_workspace(date,date),
  public.get_training_timekeeping_operations_workspace(date,date) to authenticated;

-- A URL, cached selection, or known request ID is never authorization to
-- cross account boundaries. Preserve the existing audited writers, including
-- their locking, warnings, documented decisions and pending-state checks.
alter function public.review_time_event_correction(uuid,boolean,text) set schema private;
alter function public.review_missing_time_request(uuid,text,text,boolean) set schema private;
alter function public.review_time_adjustment_request(uuid,text,text,boolean) set schema private;
revoke all on function private.review_time_event_correction(uuid,boolean,text),
  private.review_missing_time_request(uuid,text,text,boolean),
  private.review_time_adjustment_request(uuid,text,text,boolean) from public,anon,authenticated,service_role;

create function private.require_time_request_scope(request_id uuid,punch boolean,training boolean)
returns void language plpgsql volatile security invoker set search_path='' as $$
declare
  actor uuid := private.timekeeping_require_permission(case when punch then 'time.manage' else 'time.adjustments.review' end);
  employee uuid;
  requester uuid;
begin
  if training and public.has_effective_permission('time.export_payroll') is not true then
    raise insufficient_privilege using message='Test account review access required.';
  end if;
  if punch then
    select e.employee_id,c.requested_by into employee,requester
    from public.time_event_corrections c join public.time_events e on e.id=c.time_event_id
    where c.id=request_id;
  else
    select r.employee_id,r.submitted_by into employee,requester
    from public.time_adjustment_requests r where r.id=request_id for update;
  end if;
  if employee is null or employee=actor or requester=actor
     or training is distinct from exists(select from private.training_accounts t where t.employee_id=employee) then
    raise insufficient_privilege using message='This request cannot be reviewed in the selected account scope.';
  end if;
end
$$;
revoke all on function private.require_time_request_scope(uuid,boolean,boolean) from public,anon,authenticated,service_role;
create function public.review_time_event_correction(
  target_correction_id uuid,target_approved boolean,target_decision_note text default null,target_training boolean default false
) returns jsonb language plpgsql volatile security definer set search_path='' as $$
begin
  perform private.require_time_request_scope(target_correction_id,true,target_training);
  return private.review_time_event_correction($1,$2,$3);
end
$$;
create function public.review_missing_time_request(
  target_request_id uuid,target_decision text,target_decision_note text,
  target_confirm_warnings boolean default false,target_training boolean default false
) returns jsonb language plpgsql volatile security definer set search_path='' as $$
begin
  perform private.require_time_request_scope(target_request_id,false,target_training);
  return private.review_missing_time_request($1,$2,$3,$4);
end
$$;
create function public.review_time_adjustment_request(
  target_request_id uuid,target_decision text,target_decision_note text,
  target_confirm_warnings boolean default false,target_training boolean default false
) returns jsonb language plpgsql volatile security definer set search_path='' as $$
begin
  perform private.require_time_request_scope(target_request_id,false,target_training);
  -- Posted missing work includes site and break semantics. The generic
  -- adjustment writer cannot represent them, even for an authorized reviewer.
  if exists(select from public.time_adjustment_requests r where r.id=target_request_id
       and r.issue_type='missing_shift' and r.requested_post_id is not null) then
    raise check_violation using message='Review this request in Missing time to preserve its site and break.';
  end if;
  return private.review_time_adjustment_request($1,$2,$3,$4);
end
$$;
revoke all on function public.review_time_event_correction(uuid,boolean,text,boolean),
  public.review_missing_time_request(uuid,text,text,boolean,boolean),
  public.review_time_adjustment_request(uuid,text,text,boolean,boolean) from public,anon,authenticated,service_role;
grant execute on function public.review_time_event_correction(uuid,boolean,text,boolean),
  public.review_missing_time_request(uuid,text,text,boolean,boolean),
  public.review_time_adjustment_request(uuid,text,text,boolean,boolean) to authenticated;

-- Every reviewer notification, including a re-opened request, goes through
-- this boundary after normal reviewer and supervisor-assignment checks.
-- Re-derive the scope, ID and day from the evidence, not the sender.
do $route$
declare
  definition text := pg_get_functiondef('private.create_workflow_notification(uuid,text,uuid,text,text,text,text,text,uuid)'::regprocedure);
  anchor text := 'if not private.employee_can_receive_notification(target_recipient_employee_id) then';
begin
  if cardinality(string_to_array(definition,anchor))<>2 then
    raise exception 'Unexpected reviewer notification contract.';
  end if;
  execute replace(definition,anchor,$guard$
  if target_source_type in ('time_adjustment_request','time_correction_request') then
    declare
      subject uuid;
      work_day date;
      training boolean;
      grants text[] := coalesce(private.employee_effective_permissions(target_recipient_employee_id),array[]::text[]);
    begin
      if target_source_type='time_correction_request' then
        select e.employee_id,(e.recorded_at at time zone 'America/Denver')::date into subject,work_day
        from public.time_event_corrections c join public.time_events e on e.id=c.time_event_id
        where c.id=target_source_id;
        if not ('time.manage'=any(grants)) then return null; end if;
      else
        select r.employee_id,r.work_date into subject,work_day
        from public.time_adjustment_requests r where r.id=target_source_id;
      end if;
      if subject is null or work_day is null or subject=target_recipient_employee_id
         or not ('time.adjustments.review'=any(grants)) then return null; end if;
      training := exists(select from private.training_accounts t where t.employee_id=subject);
      if training and not ('time.export_payroll'=any(grants)) then return null; end if;
      target_action_path := concat('/time/operations?request=',target_source_id,
        '&from=',to_char(work_day-1,'YYYY-MM-DD'),'&through=',to_char(work_day+1,'YYYY-MM-DD'),
        case when training then '&scope=training' else '' end);
      if training then
        target_title := 'Test account request needs review';
        target_action_label := 'Review test request';
      end if;
    end;
  end if;
  $guard$ || anchor);
end
$route$;
notify pgrst,'reload schema';
commit;
