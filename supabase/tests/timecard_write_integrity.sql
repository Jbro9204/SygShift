-- Run only through tools/timecard-write-postgres-regression.mjs, which verifies
-- the isolated cluster and supplies one outer BEGIN/final ROLLBACK.
do $$
begin
  if current_database() <> 'sygshift_timecard_write_fixture'
     or inet_server_addr() is distinct from inet '127.0.0.1' or inet_server_port() = 5432
     or current_setting('sygshift.test_fixture',true) is distinct from 'time_correction_permission_isolated'
  then raise exception 'Requires the isolated timecard write regression runner.'; end if;
end
$$;
set local plpgsql.check_asserts = on;
alter table public.time_events add column client_recorded_at timestamptz;
create table public.schedules(id uuid primary key, week_starts_on date, status text);
create table public.shifts(id uuid primary key, schedule_id uuid, starts_at timestamptz, ends_at timestamptz, post_id uuid, event_id uuid,
  time_zone text default 'America/Denver', canceled_at timestamptz, assignment_type text default 'standard');
create table public.sites(id uuid primary key,active boolean);
create table public.posts(id uuid primary key,site_id uuid,active boolean);
create table public.time_event_location_overrides(id uuid default gen_random_uuid(), time_event_id uuid,location_name text,time_zone text,reason text,created_by uuid,created_at timestamptz default clock_timestamp());
create table public.time_event_shift_overrides(id uuid default gen_random_uuid(),time_event_id uuid,shift_id uuid,created_at timestamptz default clock_timestamp());
create table public.time_event_occurrence_overrides(id uuid default gen_random_uuid(),time_event_id uuid,replacement_shift_id uuid,created_at timestamptz default clock_timestamp());
create table public.manual_time_entries(id uuid primary key default gen_random_uuid(),employee_id uuid, shift_id uuid,post_id uuid,clock_in_event_id uuid,clock_out_event_id uuid,
  clock_in_at timestamptz,clock_out_at timestamptz,work_date date,reason text,notes text,warning_codes text[],warning_confirmation text,created_by uuid,
  approval_status text default 'approved',created_at timestamptz default clock_timestamp(),last_edited_by uuid,last_edited_at timestamptz);
create table public.manual_time_entry_history(manual_entry_id uuid,action text,before_values jsonb,after_values jsonb,reason text,actor_id uuid);
create table public.timekeeping_operational_exceptions(id uuid primary key default gen_random_uuid(),employee_id uuid,shift_id uuid,exception_code text,
  status text default 'unresolved',severity text,scheduled_start_at timestamptz,scheduled_end_at timestamptz,source_time_event_id uuid,job_run_id uuid,
  resolution_method text,resolution_note text,resolved_by uuid,resolved_at timestamptz,updated_at timestamptz,unique(employee_id,shift_id,exception_code));
create table public.timekeeping_operational_exception_actions(exception_id uuid,action text,reason text,actor_id uuid,snapshot jsonb);
create table public.operational_alerts(related_record_type text,related_record_id uuid,active boolean default true,
  lifecycle_state text default 'active_operations',cleared_at timestamptz,cleared_by uuid,clear_source text,cleared_reason text,lifecycle_evaluated_at timestamptz);
create table private.notification_outbox(message_type text,aggregate_type text,aggregate_id uuid,recipient_employee_id uuid,payload jsonb,idempotency_key text unique);
create table private.payroll_export_rows(employee_id uuid,shift_id uuid,batch_id uuid,row_payload jsonb);
create table private.payroll_export_batches(id uuid primary key,from_date date,through_date date);
create table private.system_settings(setting_key text,setting_value jsonb);

-- Install reviewed functions here.

insert into public.permission_catalog(code) values('time.manual_entry.create');
insert into public.access_role_permissions(role_id,permission_code)
  select id,'time.manual_entry.create' from public.access_roles where code = 'system_admin';
insert into public.employees(id,username,role,employment_type,status)
  select ('10000000-0000-4000-8000-' || lpad(n::text,12,'0'))::uuid, 'fixture'||n,
    case when n = 1 then 'admin' else 'guard' end::public.app_role,'hourly','active' from generate_series(1,9) n;
insert into auth.users(id) select id from public.employees where username='fixture1';
insert into auth.sessions(id,user_id,not_after) select id,id,now()+interval '1 day' from auth.users;
insert into private.employee_accounts(employee_id,auth_user_id,activated_at) select id,id,now() from auth.users;
select set_config('request.jwt.claims',jsonb_build_object('role','authenticated','aal','aal2','sub',id,'session_id',id,
  'iat',floor(extract(epoch from clock_timestamp())))::text,true) from auth.users;
insert into public.schedules values
  ('20000000-0000-4000-8000-000000000001','2026-08-16','superseded'),
  ('20000000-0000-4000-8000-000000000002','2026-08-16','published');
insert into public.shifts(id,schedule_id,post_id,starts_at,ends_at)
select ('30000000-0000-4000-8000-00000000000'||n)::uuid,
       ('20000000-0000-4000-8000-00000000000'||least(n,2))::uuid,'40000000-0000-4000-8000-000000000001',
       '2026-08-17 22:00-06','2026-08-18 06:00-06' from generate_series(1,3) n;
-- Deliberately seed pre-existing opposite requests: the migration must never
-- modify either one until a reviewer takes an explicit action.
insert into public.time_events(id,employee_id,kind,recorded_at,source,idempotency_key)
select id,id,'clock_in','2026-08-17 22:00-06','web',id::text from public.employees where username in ('fixture2','fixture3');
insert into public.time_event_corrections(time_event_id,voided,replacement_time,reason,requested_by)
select id,v,case when not v then '2026-08-17 22:05-06'::timestamptz end,'Synthetic request',id
from public.time_events cross join (values(true),(false)) choices(v);

-- Install reviewed functions here.

do $tests$
declare
  manager uuid := '10000000-0000-4000-8000-000000000001';
  employee uuid := '10000000-0000-4000-8000-000000000004';
  person uuid;
  prior_shift uuid := '30000000-0000-4000-8000-000000000001';
  published uuid := '30000000-0000-4000-8000-000000000002';
  other_slot uuid := '30000000-0000-4000-8000-000000000003';
  t timestamptz := '2026-08-17 22:00-06';
  finish timestamptz := '2026-08-18 06:00-06';
  missing uuid := gen_random_uuid();
  other_missing uuid := gen_random_uuid();
  approved_id uuid;
  opposite_id uuid;
  result jsonb;
  event_id uuid;
  pair uuid;
  batch uuid := gen_random_uuid();
  claims jsonb := auth.jwt();
begin
  assert private.current_employee_id() = manager and public.has_mfa();
  assert not has_function_privilege('anon','public.supervisor_correct_time_event_checked(uuid,timestamptz,public.time_event_kind,boolean,text,timestamptz,public.time_event_kind)','execute');
  assert not has_function_privilege('authenticated','private.timecard_resolve_event(uuid,uuid)','execute');
  assert private.timecard_same_assignment(prior_shift,published) and not private.timecard_same_assignment(published,other_slot);
  assert (select count(*) from public.time_event_corrections where approved_at is null and declined_at is null) = 4;
  for person in select id from public.employees where username in ('fixture2','fixture3') loop
    select id into strict approved_id from public.time_event_corrections
      where time_event_id = person and voided = (person::text like '%2');
    select id into strict opposite_id from public.time_event_corrections where time_event_id = person and id <> approved_id;
    perform public.review_time_event_correction(approved_id,true,'Verified');
    assert (select declined_at is not null and approved_at is null from public.time_event_corrections where id = opposite_id);
    begin
      perform public.review_time_event_correction(opposite_id,true,'Stale');
      raise exception 'Conflicting review was allowed';
    exception when no_data_found then null; end;
    assert (select count(*) from public.time_event_corrections where time_event_id = person and approved_at is not null) = 1;
  end loop;

  -- The next confirmed shift cannot disappear inside an extended clock-out.
  begin
    insert into public.time_events(employee_id,shift_id,kind,recorded_at,source,idempotency_key)
    values(employee,published,'clock_in',t,'web','edge-in');
    insert into public.time_events(employee_id,shift_id,kind,recorded_at,source,idempotency_key)
    values(employee,published,'clock_out',finish,'web','edge-out') returning id into event_id;
    insert into public.time_events(employee_id,shift_id,kind,recorded_at,source,idempotency_key) values
      (employee,null,'clock_in',finish+interval '1 hour','web','other-in'),
      (employee,null,'clock_out',finish+interval '2 hours','web','other-out');
    perform public.supervisor_correct_time_event_checked(event_id,finish+interval '3 hours','clock_out',false,'Correction',finish,'clock_out');
    raise exception 'A single clock-out extension enclosed another session';
  exception when check_violation then assert sqlerrm like '%overlap%',sqlerrm; end;
  insert into public.timekeeping_operational_exceptions(id,employee_id,shift_id,exception_code,scheduled_start_at,scheduled_end_at)
  values (missing,employee,prior_shift,'missing_clock_in',t,finish),(other_missing,employee,other_slot,'missing_clock_in',t,finish);
  insert into public.operational_alerts(related_record_type,related_record_id)
  values ('timekeeping_operational_exception',missing),('timekeeping_operational_exception',other_missing);
  result := public.supervisor_record_time_event_with_location(employee,'clock_in',t,published,null,'America/Denver','Paper log','scheduled-1');
  event_id := (result->>'id')::uuid;
  assert (result->>'automaticClockOutEventId') is not null;
  begin
    perform public.supervisor_correct_time_event_checked(event_id,t-interval '5 hours','clock_in',false,'Wrong workday',t,'clock_in');
    raise exception 'Detached effective time accepted';
  exception when check_violation then assert sqlerrm like '%outside the linked shift%'; end;
  assert (select status = 'resolved' from public.timekeeping_operational_exceptions where id = missing);
  assert (select status = 'unresolved' from public.timekeeping_operational_exceptions where id = other_missing);
  assert (select not active from public.operational_alerts where related_record_id = missing);
  assert (select active from public.operational_alerts where related_record_id = other_missing);
  assert (select count(*) from public.timekeeping_operational_exception_actions where exception_id = missing) = 1;
  assert (select status = 'unresolved' from public.timekeeping_operational_exceptions where source_time_event_id = (result->>'automaticClockOutEventId')::uuid);
  assert public.supervisor_record_time_event_with_location(employee,'clock_in',t,published,null,'America/Denver','Paper log','scheduled-1')->>'id' = event_id::text;
  begin
    perform public.supervisor_record_time_event_with_location(employee,'clock_in',t+interval '4 min',published,null,'America/Denver','Retry','scheduled-2');
    raise exception 'Second start was accepted';
  exception when check_violation then assert sqlerrm like '%duplicate%'; end;
  perform public.supervisor_correct_time_event_checked((result->>'automaticClockOutEventId')::uuid,
    finish-interval '2 minutes','clock_out',false,'Verified',finish,'clock_out');
  assert (select status = 'resolved' from public.timekeeping_operational_exceptions where source_time_event_id = (result->>'automaticClockOutEventId')::uuid);

  select id into employee from public.employees where username='fixture5';
  result := public.supervisor_record_time_event_with_location(employee,'clock_in',t,null,'Synthetic location','America/Denver','Unscheduled','unscheduled-1');
  event_id := (result->>'id')::uuid;
  begin
    perform public.supervisor_record_time_event_with_location(employee,'clock_in',t,null,'Synthetic location','America/Denver','Retry','unscheduled-2');
    raise exception 'Location-only retry was accepted';
  exception when check_violation then assert sqlerrm like '%already exists%'; end;
  begin
    perform public.supervisor_record_time_event_with_location(employee,'clock_in',t,null,'Synthetic location','America/Denver','Reused','scheduled-1');
    raise exception 'Alien receipt was accepted';
  exception when check_violation then assert sqlerrm like '%different punch%'; end;
  perform public.supervisor_correct_time_event_checked(event_id,t+interval '1 minute','clock_in',false,'Verified',t,'clock_in');
  begin
    perform public.supervisor_correct_time_event_checked(event_id,null,null,true,'Stale form',t,'clock_in');
    raise exception 'A stale correction was applied';
  exception when check_violation then assert sqlerrm like '%changed%'; end;
  perform public.supervisor_correct_time_event_checked(event_id,null,null,true,'Duplicate',t+interval '1 minute','clock_in');
  assert (select count(*) from public.time_events where employee_id = employee) = 1;
  begin
    perform public.supervisor_record_time_event_with_location(employee,'clock_in',t,null,'Synthetic location','America/Denver','Unscheduled','unscheduled-1');
    raise exception 'Voided receipt was replayed as a valid punch';
  exception when check_violation then assert sqlerrm like '%different punch%'; end;
  assert public.supervisor_record_time_event_with_location(employee,'clock_in',t,null,'Synthetic location','America/Denver','Verified replacement','replacement-1')->>'id' <> event_id::text;

  select id into employee from public.employees where username='fixture6';
  result := public.create_manual_time_entry(employee,'2026-08-17',t,finish,null,published,'Paper timecard',null,null,true);
  pair := (result->>'id')::uuid;
  begin
    perform public.create_manual_time_entry(employee,'2026-08-17',t+interval '2 hours',finish-interval '2 hours',null,published,'Enclosed',null,null,true);
    raise exception 'Enclosed pair was accepted';
  exception when check_violation then assert sqlerrm like '%overlap%'; end;
  begin
    perform public.create_manual_time_entry(employee,'2026-08-17',t-interval '2 hours',finish+interval '2 hours',null,published,'Enclosing',null,null,true);
    raise exception 'Enclosing pair was accepted';
  exception when check_violation then assert sqlerrm like '%overlap%'; end;
  begin
    perform public.supervisor_correct_time_event_checked((result->>'clockOutEventId')::uuid,null,null,true,'Partial void',finish,'clock_out');
    raise exception 'Unpaired manual endpoint accepted';
  exception when check_violation then assert sqlerrm like '%manual pair%',sqlerrm; end;
  perform public.edit_manual_time_entry_checked(pair,t+interval '2 minutes',finish,null,published,'Correction',null,true,t,finish,null);
  begin
    perform public.edit_manual_time_entry_checked(pair,t,finish,null,published,'Stale entry',null,true,t,finish,null);
    raise exception 'Stale pair overwrote newer time';
  exception when check_violation then assert sqlerrm like '%manual entry changed%',sqlerrm; end;
  begin
    perform public.edit_manual_time_entry_checked(pair,t,finish,null,published,'Stale version',null,true,t+interval '2 minutes',finish,null);
    raise exception 'Stale edit version accepted';
  exception when check_violation then assert sqlerrm like '%manual entry changed%',sqlerrm; end;
  begin
    perform public.edit_manual_time_entry(pair,t+interval '2 minutes',finish,null,other_slot,'Wrong move',null,true);
    raise exception 'Transfer of manual row without punches accepted';
  exception when check_violation then assert sqlerrm like '%original linked shift%'; end;
  assert (select count(*) from public.manual_time_entry_history where manual_entry_id = pair) = 2;
  insert into private.payroll_export_batches values(batch,'2026-08-16','2026-08-22');
  insert into private.payroll_export_rows values(employee,published,batch,'{}');
  begin
    perform public.edit_manual_time_entry(pair,t,finish,null,published,'Locked',null,true);
    raise exception 'Locked pair edit accepted';
  exception when check_violation then assert sqlerrm like '%Locked payroll%'; end;
  begin
    perform public.supervisor_correct_time_event_checked((result->>'clockOutEventId')::uuid,null,null,true,'Locked',finish,'clock_out');
    raise exception 'Locked punch void accepted';
  exception when check_violation then assert sqlerrm like '%Locked payroll%'; end;
  assert (select count(*) from public.time_events where employee_id = employee) = 2;

  -- Reverse-order and touching sessions are not overlaps. The earlier one
  -- ends where the second starts; both are genuine unscheduled work.
  select id into employee from public.employees where username='fixture7';
  insert into public.sites values(manager,true);
  insert into public.posts values(manager,manager,true);
  perform public.create_manual_time_entry(employee,'2026-08-18',finish,finish+interval '1 hour',manager,null,'Later',null,null,true);
  perform public.create_manual_time_entry(employee,'2026-08-17',t,finish,manager,null,'Earlier',null,null,true);
  assert (select count(*) from public.time_events where employee_id = employee) = 4;
  begin
    perform public.create_manual_time_entry(employee,'2026-08-17',t,finish,manager,null,'Retry',null,null,true);
    raise exception 'Confirmed duplicate manual pair was accepted';
  exception when check_violation then assert sqlerrm like '%overlap%'; end;
  begin
    perform public.supervisor_record_time_event_with_location(employee,'clock_in',t,null,'Location',null,'Reserved','manual-pair-in:12345');
    raise exception 'A caller-supplied reserved pair key was accepted';
  exception when check_violation then assert sqlerrm like '%different punch%'; end;
  select id into employee from public.employees where username='fixture8';
  begin
    perform public.create_manual_time_entry(employee,'2026-08-17',t,finish,null,published,'Wrong employee',null,other_missing,true);
    raise exception 'Wrong exception was accepted';
  exception when check_violation then assert sqlerrm like '%open missing clock-in%'; end;
  assert not exists(select 1 from public.time_events where employee_id = employee);
  insert into public.time_events(employee_id,shift_id,kind,recorded_at,source,idempotency_key)
    values(employee,prior_shift,'clock_out',finish,'web','prior-close');
  result := public.supervisor_record_time_event_with_location(employee,'clock_in',t,published,null,null,'Published shift','republished');
  assert (result->>'automaticClockOutEventId') is null;
  assert (select count(*) from public.time_events where employee_id = employee) = 2;
  begin
    perform public.supervisor_record_time_event_with_location(employee,'clock_out',finish+interval '1 min',published,null,null,'Retry','republished-out');
    raise exception 'Duplicate clock-out on equivalent revision was accepted';
  exception when check_violation then assert sqlerrm like '%duplicate%'; end;

  -- Preserve the direct supervisor's matching-request decision and counts.
  select id into employee from public.employees where username='fixture9';
  insert into public.time_events(employee_id,shift_id,kind,recorded_at,source,idempotency_key)
    values(employee,published,'clock_out',t,'web','wrong-kind') returning id into event_id;
  insert into public.timekeeping_operational_exceptions(employee_id,shift_id,exception_code,scheduled_start_at,scheduled_end_at)
    values(employee,published,'missing_clock_in',t,finish) returning id into missing;
  insert into public.time_event_corrections(time_event_id,replacement_kind,reason,requested_by)
    values(event_id,'clock_in','Fix the kind',employee) returning id into approved_id;
  begin
    insert into public.time_event_corrections(time_event_id,voided,reason,requested_by)
      values(event_id,true,'Opposite request',employee);
    raise exception 'Conflicting pending request accepted';
  exception when check_violation then assert sqlerrm like '%already pending%'; end;
  result := public.supervisor_correct_time_event_checked(event_id,t,'clock_in',false,'Verified start',t,'clock_out');
  assert (result->>'approvedPendingRequestCount')::integer = 1;
  assert (select approved_at is not null from public.time_event_corrections where id = approved_id);
  assert (select status = 'resolved' from public.timekeeping_operational_exceptions where id = missing);
  assert (select kind='clock_out' from public.time_events where id=event_id);
  assert (select effective_kind='clock_in' from private.timekeeping_effective_event_projection p where p.employee_id=employee);

  perform set_config('request.jwt.claims',(claims || '{"aal":"aal1"}')::text,true);
  begin
    perform public.supervisor_correct_time_event_checked(event_id,null,null,true,'Denied',t,'clock_in');
    raise exception 'AAL1 accepted';
  exception when insufficient_privilege then null; end;
  perform set_config('request.jwt.claims',claims::text,true);
end
$tests$;
