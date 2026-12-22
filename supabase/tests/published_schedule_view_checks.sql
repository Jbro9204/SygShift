-- Validate the exact grants and exercise the invoker as a real browser role,
-- not the owner of the synthetic database.
do $checks$
declare
  signature regprocedure;
begin
  foreach signature in array array[
    'public.get_published_weekly_schedule_payload(date)'::regprocedure,
    'private.published_weekly_schedule_payload(date)'::regprocedure
  ] loop
    if has_function_privilege('anon', signature, 'execute')
       or has_function_privilege('service_role', signature, 'execute')
       or not has_function_privilege('authenticated', signature, 'execute')
       or not exists (
         select 1 from pg_catalog.pg_proc p
         where p.oid = signature and p.provolatile = 's' and 'search_path=""' = any(p.proconfig)
           and p.prosecdef = (p.pronamespace = 'private'::regnamespace)
       ) then
      raise exception 'Unexpected access to %', signature;
    end if;
  end loop;
  if has_schema_privilege('authenticated', 'private', 'usage') then
    raise exception 'Private schema exposed to application users';
  end if;
end
$checks$;

set local role authenticated;
do $checks$
declare
  payload jsonb;
  shifts jsonb;
  permission text;
begin
  perform set_config('fixture.permissions', 'scheduler.manage', true);
  begin
    perform public.get_published_weekly_schedule_payload('2099-11-01');
    raise exception 'Inactive account reached the schedule';
  exception when insufficient_privilege then
    if sqlerrm <> 'An active SygShift account is required to view the schedule.' then raise; end if;
  end;
  perform set_config('fixture.employee', test_id(3)::text, true);
  perform set_config('fixture.permissions', 'other', true);
  begin
    perform public.get_published_weekly_schedule_payload('2099-11-01');
    raise exception 'Viewer without permission reached the schedule';
  exception when insufficient_privilege then
    if sqlerrm <> 'Schedule access is required.' then raise; end if;
  end;

  foreach permission in array array[
    'schedule.view', 'scheduler.view', 'scheduler.manage', 'schedule.manage',
    'schedule.publish', 'schedule.delete_shift', 'schedule.override_warnings'
  ] loop
    perform set_config('fixture.permissions', permission, true);
    payload := public.get_published_weekly_schedule_payload('2099-11-01');
    shifts := payload -> 'shifts';
    if payload ->> 'id' is distinct from test_id(11)::text
       or payload ->> 'status' is distinct from 'published'
       or payload ->> 'revision' is distinct from '2'
       or jsonb_array_length(shifts) is distinct from 4
       or shifts #>> '{0,id}' is distinct from test_id(21)::text
       or shifts #>> '{1,id}' is distinct from test_id(23)::text
       or shifts #>> '{2,id}' is distinct from test_id(25)::text
       or shifts #>> '{3,id}' is distinct from test_id(26)::text then
      raise exception 'Wrong published revision, visibility or ordering for %', permission;
    end if;
    if shifts #>> '{0,notes}' is distinct from 'Published'
       or shifts #>> '{0,work_type}' is distinct from 'training'
       or shifts #>> '{0,payrollCategory}' is distinct from 'ep'
       or shifts #>> '{0,time_zone_employee_id}' is distinct from test_id(2)::text
       or shifts #>> '{0,assignments,0,overrides,0,note}' is distinct from 'Approved for test'
       or shifts #>> '{0,assignments,0,employee,employee_number}' is distinct from '02'
       or shifts #>> '{1,assignment_type}' is distinct from 'dispatch_phone_duty'
       or shifts #>> '{1,event,site,code}' is distinct from 'DSP'
       or jsonb_array_length(shifts #> '{1,assignments}') is distinct from 1
       or shifts #> '{1,coverage}' is distinct from 'null'::jsonb
       or shifts #> '{2,is_open}' is distinct from 'false'::jsonb
       or shifts #> '{3,is_open}' is distinct from 'true'::jsonb
       or (shifts #>> '{0,versionToken}') like test_id(11)::text || ':2:published:%' is not true then
      raise exception 'Published shift metadata was lost, mixed or mislabeled for %', permission;
    end if;
    if permission in ('schedule.view', 'scheduler.view', 'scheduler.manage', 'schedule.manage') then
      if shifts #>> '{0,assignment_type}' is distinct from 'dispatch_primary'
         or shifts #>> '{0,coverage,marker}' is distinct from 'call_off'
         or shifts #>> '{0,coverage,coverageCaseId}' is distinct from test_id(40)::text
         or shifts #>> '{0,coverage,absentEmployeeName}' is distinct from 'Bea Other'
         or shifts #>> '{2,coverage,marker}' is distinct from 'coverage'
         or shifts #>> '{2,coverage,shiftId}' is distinct from test_id(25)::text then
        raise exception 'Lost Dispatch classification or published coverage for %', permission;
      end if;
    elsif shifts #> '{0,coverage}' is distinct from 'null'::jsonb then
      raise exception 'Team coverage exposed to %', permission;
    end if;
  end loop;

  perform set_config('fixture.permissions', 'scheduler.manage', true);
  if public.get_weekly_schedule_payload('2099-11-01') ->> 'id' is distinct from test_id(12)::text then
    raise exception 'Scheduler no longer returns the working draft';
  end if;
  if public.get_published_weekly_schedule_payload('2099-11-08') is not null
     or public.get_published_weekly_schedule_payload('2099-11-15') is not null
     or public.get_published_weekly_schedule_payload('2099-11-22') is not null
     or public.get_published_weekly_schedule_payload('2099-10-25') -> 'shifts' is distinct from '[]'::jsonb then
    raise exception 'Draft-only, archived, missing or empty historical week mishandled';
  end if;

  perform set_config('fixture.permissions', 'schedule.self.view', true);
  if public.get_published_weekly_schedule_payload('2099-11-01') -> 'shifts' is distinct from '[]'::jsonb then
    raise exception 'Unassigned personal viewer received another employee schedule';
  end if;
  perform set_config('fixture.employee', test_id(1)::text, true);
  shifts := public.get_published_weekly_schedule_payload('2099-11-01') -> 'shifts';
  if jsonb_array_length(shifts) is distinct from 1
     or shifts #>> '{0,id}' is distinct from test_id(21)::text
     or shifts #>> '{0,coverage,coverageCaseId}' is distinct from test_id(40)::text
     or shifts #>> '{0,assignment_type}' is distinct from 'dispatch_primary'
     or shifts #> '{0,time_zone_employee_id}' is distinct from 'null'::jsonb
     or shifts #> '{0,assignments,0,employee,employee_number}' is distinct from 'null'::jsonb
     or shifts #> '{0,assignments,0,overrides}' is distinct from '[]'::jsonb
     or shifts #>> '{0,assignments,1,employee,employee_number}' is distinct from '01' then
    raise exception 'Assignment scope, coverage, classification or coworker privacy failed';
  end if;
end
$checks$;
reset role;
