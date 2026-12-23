-- Used exclusively by the disposable, single-transaction timecard runner.
do $$
begin
  if current_database() <> 'sygshift_timecard_write_fixture' or inet_server_addr() is distinct from inet '127.0.0.1'
    or current_setting('sygshift.test_fixture',true) is distinct from 'time_correction_permission_isolated' then
    raise exception 'Disposable timecard fixture required.';
  end if;
end
$$;
alter table public.shift_assignments add column id uuid default gen_random_uuid();
alter table public.schedules add column revision integer default 1;
alter table public.employees add column preferred_name text;
create table public.call_off_reports(employee_id uuid,shift_id uuid,canceled_at timestamptz);
alter table public.timekeeping_operational_exceptions add column occurrence_key text,
  add column detected_at timestamptz default clock_timestamp();
alter table public.timekeeping_operational_exception_actions add column id uuid default gen_random_uuid();
alter table public.operational_alerts add column id uuid default gen_random_uuid(),add column alert_type text,
  add column priority text,add column title text,add column summary text,add column employee_id uuid,add column shift_id uuid,
  add column audience_roles public.app_role[],add column direct_path text,add column deduplication_key text unique;
alter table private.notification_outbox add column id uuid default gen_random_uuid();
create table private.timekeeping_job_runs(id uuid primary key,job_name text,completed_at timestamptz,status text,
  automatic_clock_out_count integer,missing_clock_in_count integer,alert_count integer,error_text text);

do $jobs$
declare
  schedule uuid := gen_random_uuid();
  prior_schedule uuid := gen_random_uuid();
  site uuid := gen_random_uuid();
  shift_a uuid := gen_random_uuid();
  shift_b uuid := gen_random_uuid();
  previous_a uuid := gen_random_uuid();
  start_a timestamptz := date_trunc('minute',clock_timestamp()) - interval '18 hours';
  end_a timestamptz := start_a + interval '8 hours';
  seen uuid;
  job uuid := gen_random_uuid();
  workers uuid[] := array[gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),gen_random_uuid()];
  actor uuid := private.current_employee_id();
  original_claims text := current_setting('request.jwt.claims');
begin
  insert into public.employees(id,username,role,employment_type,status)
    select w,'synthetic-'||w,'guard','hourly','active' from unnest(workers) w;
  insert into public.schedules(id,week_starts_on,status)
    values(schedule,current_date,'published'),(prior_schedule,current_date,'superseded');
  insert into public.shifts(id,schedule_id,starts_at,ends_at,post_id) values
    (shift_a,schedule,start_a,end_a,site),(previous_a,prior_schedule,start_a,end_a,site),
    (shift_b,schedule,start_a,end_a,gen_random_uuid());
  insert into public.shift_assignments(employee_id,shift_id,status)
    select w,shift_a,'assigned' from unnest(workers) w;
  insert into public.shift_assignments(employee_id,shift_id,status)
    values(workers[2],previous_a,'assigned'),(workers[4],shift_b,'assigned');
  -- A historical start must not auto-close across work with a different post.
  insert into public.time_events(employee_id,shift_id,kind,recorded_at,source,idempotency_key) values
    (workers[6],shift_b,'clock_in',start_a+interval '2 hours','web','other-in'),
    (workers[6],shift_b,'clock_out',start_a+interval '3 hours','web','other-out');
  begin
    perform public.supervisor_record_time_event_with_location(workers[6],'clock_in',start_a,shift_a,null,null,'Test overlap','enclosing');
    raise exception 'Historical automatic close enveloped another shift.';
  exception when check_violation then assert sqlerrm like '%overlap%'; end;
  assert not exists(select 1 from public.time_events where idempotency_key = 'enclosing');
  -- Corrected OUT must not be interpreted as an opening, even if originally IN.
  insert into public.time_events(employee_id,shift_id,kind,recorded_at,source,idempotency_key)
    values(workers[1],shift_a,'clock_in',end_a,'web','wrong-in') returning id into seen;
  perform public.supervisor_correct_time_event_checked(seen,end_a,'clock_out',false,'Actual departure',end_a,'clock_in');
  -- An equivalent published OUT already closes the original opening.
  insert into public.time_events(employee_id,shift_id,kind,recorded_at,source,idempotency_key) values
    (workers[2],previous_a,'clock_in',start_a,'web','revision-in'),
    (workers[2],shift_a,'clock_out',end_a,'web','revision-out');
  -- Explicitly re-linked time satisfies its new shift, not the original.
  insert into public.time_events(employee_id,shift_id,kind,recorded_at,source,idempotency_key)
    values(workers[3],null,'clock_in',start_a,'web','custom-in') returning id into seen;
  insert into public.time_event_occurrence_overrides(time_event_id,replacement_shift_id,created_by)
    values(seen,shift_a,actor);
  insert into public.time_events(employee_id,shift_id,kind,recorded_at,source,idempotency_key)
    values(workers[4],previous_a,'clock_in',start_a,'web','relinked-in') returning id into seen;
  insert into public.time_event_occurrence_overrides(time_event_id,replacement_shift_id,created_by)
    values(seen,shift_b,actor);
  -- Actual correction of an OUT to an IN warrants one automatic close.
  insert into public.time_events(employee_id,shift_id,kind,recorded_at,source,idempotency_key)
    values(workers[5],shift_a,'clock_out',start_a,'web','wrong-out') returning id into seen;
  perform public.supervisor_correct_time_event_checked(seen,start_a,'clock_in',false,'Actual arrival',start_a,'clock_out');
  insert into public.timekeeping_operational_exceptions(employee_id,shift_id,exception_code,scheduled_start_at,scheduled_end_at)
    values(workers[5],shift_a,'missing_clock_in',start_a,end_a);
  assert not has_function_privilege('authenticated','public.service_run_timekeeping_automation(uuid)','execute');
  perform set_config('request.jwt.claims','{"role":"service_role"}',true);
  assert public.service_run_timekeeping_automation(job)->>'status' = 'completed';
  assert public.service_run_timekeeping_automation(job)->>'status' = 'duplicate';
  perform public.service_run_timekeeping_automation(gen_random_uuid());
  perform private.refresh_attendance_alert_schedule_state(current_date,null,true);
  perform private.service_reconcile_operational_alert_lifecycle_pre_call_off(true);
  assert (select count(*) from public.time_events where employee_id=any(workers) and source='system') = 3;
  assert (select count(*) from public.time_events where employee_id=workers[4] and source='system' and shift_id=shift_b) = 1;
  assert (select count(*) from public.timekeeping_operational_exceptions where employee_id=any(workers)
    and status='unresolved' and exception_code='missing_clock_in') = 3;
  assert (select count(*) from public.timekeeping_operational_exceptions where employee_id in (workers[1],workers[4],workers[6])
    and shift_id=shift_a and status='unresolved' and exception_code='missing_clock_in') = 3;
  assert (select status='resolved' from public.timekeeping_operational_exceptions where employee_id=workers[5] and exception_code='missing_clock_in');
  perform set_config('request.jwt.claims',original_claims,true);
  -- A->B does not permanently claim a spot on A or its newer revision.
  -- This verified start follows B's close; it must not duplicate B's time.
  perform public.supervisor_record_time_event_with_location(workers[4],'clock_in',
    end_a + interval '1 minute',shift_a,null,null,'Verified late start','verified-late');
  assert (select status='resolved' from public.timekeeping_operational_exceptions
    where employee_id=workers[4] and shift_id=shift_a and exception_code='missing_clock_in');
  assert (select count(*)=1 from public.time_events where idempotency_key='verified-late');
  begin
    insert into public.time_events(employee_id,shift_id,kind,recorded_at,source,idempotency_key)
      values(workers[4],previous_a,'clock_in',end_a + interval '2 minutes','web','double-start');
    raise exception 'A duplicate clock-in on an equivalent revision was accepted.';
  exception when check_violation then assert sqlerrm like '%earlier schedule revision%'; end;
end
$jobs$;
