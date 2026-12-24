-- Used only by tools/timecard-write-postgres-regression.mjs in one rollback.
do $$
begin
  if current_database() <> 'sygshift_timecard_write_fixture'
     or inet_server_addr() is distinct from inet '127.0.0.1' or inet_server_port() = 5432
     or current_setting('sygshift.test_fixture',true) is distinct from 'time_correction_permission_isolated'
  then raise exception 'Disposable timecard fixture required.'; end if;
end
$$;
alter table public.employees add column employee_number text, add column middle_name text, add column preferred_name text;
alter table public.schedules add column revision integer;
alter table public.sites add column code text;
alter table public.shifts add column requires_armed boolean, add column is_overtime boolean,
  add column notes text, add column payroll_category text default 'regular';
create table public.time_off_requests(id uuid,employee_id uuid,status text,starts_on date,ends_on date,
  partial_day_start time,partial_day_end time);
create table public.time_event_work_type_corrections(id uuid,time_event_id uuid,work_type text,corrected_at timestamptz);
create table private.payroll_pay_codes(work_type text,label text,pay_code text,paid boolean,overtime_eligible boolean,rate_source text);
insert into public.permission_catalog(code) values('time.export_payroll');
insert into public.access_role_permissions(role_id,permission_code)
  select id,'time.export_payroll' from public.access_roles where code='system_admin';

-- One synthetic training account, one ordinary hourly fixture. Identical names
-- and time evidence: registration, not the name, selects the payroll path.
create temp table incidents (
  employee uuid primary key, training boolean unique,
  patrol uuid default gen_random_uuid(), rev3 uuid default gen_random_uuid(),
  rev14 uuid default gen_random_uuid(), rev17 uuid default gen_random_uuid(),
  patrol_in uuid default gen_random_uuid(), patrol_out uuid default gen_random_uuid(),
  opening uuid default gen_random_uuid(), auto_out uuid, moved_out uuid default gen_random_uuid(), extra_out uuid
);
-- Exercise both possible UUID tie orders for simultaneous recorded departures.
insert into incidents(employee,training,auto_out,extra_out) values
  ('46962e9c-1111-4111-8111-111111111111',true,'aa000000-0000-4000-8000-000000000001','aa000000-0000-4000-8000-000000000002'),
  (gen_random_uuid(),false,'aa000000-0000-4000-8000-000000000004','aa000000-0000-4000-8000-000000000003');
insert into public.employees(id,employee_number,username,first_name,last_name,role,employment_type,status)
  select employee,case when training then 'SYG-1104' else 'TEST-ONLY' end,
    case when training then 'tmctester' else 'review-fixture' end,'Test','McTester','guard','hourly','active'
  from incidents;

do $history$
declare
  i incidents;
  actor uuid := private.current_employee_id();
  site uuid := gen_random_uuid();
  night_post uuid := gen_random_uuid();
  cliff_post uuid := gen_random_uuid();
  prior_week uuid := gen_random_uuid();
  s3 uuid := gen_random_uuid();
  s14 uuid := gen_random_uuid();
  s17 uuid := gen_random_uuid();
  patrol_end timestamptz := '2026-12-20 02:00 America/Denver';
  start_at timestamptz := '2026-12-20 18:00 America/Denver';
  end_at timestamptz := '2026-12-21 07:00 America/Denver';
  resolved uuid;
begin
  insert into public.sites(id,active,name,code) values(site,true,'Synthetic training site','QA');
  insert into public.posts(id,site_id,active,name) values
    (night_post,site,true,'Night Patrol'),(cliff_post,site,true,'Stone Cliff');
  insert into public.schedules(id,week_starts_on,status,revision) values
    (prior_week,'2026-12-13','published',1),
    (s3,'2026-12-20','superseded',3),(s14,'2026-12-20','superseded',14),(s17,'2026-12-20','published',17);
  for i in select * from incidents loop
    insert into public.shifts(id,schedule_id,starts_at,ends_at,post_id) values
      (i.patrol,prior_week,start_at-interval '1 day',patrol_end,night_post),
      (i.rev3,s3,start_at,end_at,cliff_post),(i.rev14,s14,start_at,end_at,cliff_post),
      (i.rev17,s17,start_at,end_at,cliff_post);
    insert into public.shift_assignments(employee_id,shift_id,status)
      select i.employee,x,'assigned' from unnest(array[i.patrol,i.rev3,i.rev14,i.rev17]) x;
    insert into public.time_events(id,employee_id,shift_id,kind,recorded_at,source,idempotency_key,created_by) values
      (i.patrol_in,i.employee,i.patrol,'clock_in','2026-12-19 17:57:45 America/Denver','web',i.patrol_in::text,i.employee),
      (i.patrol_out,i.employee,i.patrol,'clock_out',patrol_end,'system',i.patrol_out::text,null),
      (i.opening,i.employee,i.rev3,'clock_in','2026-12-20 18:02:30 America/Denver','web',i.opening::text,i.employee),
      (i.auto_out,i.employee,i.rev3,'clock_out',end_at,'system',i.auto_out::text,null),
      (i.moved_out,i.employee,i.rev14,'clock_out',end_at,'supervisor',i.moved_out::text,actor),
      (i.extra_out,i.employee,i.rev14,'clock_out',end_at,'supervisor',i.extra_out::text,actor);
    insert into public.time_event_corrections(time_event_id,voided,replacement_time,reason,requested_by,approved_by,approved_at) values
      (i.patrol_out,false,'2026-12-20 06:00 America/Denver','Historical departure adjustment',actor,actor,end_at),
      (i.patrol_out,true,null,'Historical void',actor,actor,end_at+interval '1 minute'),
      (i.opening,false,start_at,'Historical first adjustment',actor,actor,end_at+interval '2 minutes'),
      (i.opening,false,'2026-12-20 07:00 America/Denver','Historical second adjustment',actor,actor,end_at+interval '3 minutes'),
      (i.moved_out,false,start_at,'Historical time-only adjustment',actor,actor,end_at+interval '4 minutes');
    insert into public.timekeeping_operational_exceptions(employee_id,shift_id,exception_code,status,source_time_event_id,
      scheduled_start_at,scheduled_end_at,resolution_method,resolved_at)
      values(i.employee,i.rev3,'automatic_clock_out','resolved',i.auto_out,start_at,end_at,'automatic_policy',end_at+interval '5 minutes')
      returning id into resolved;
    insert into public.operational_alerts(related_record_type,related_record_id,active,lifecycle_state,clear_source)
      values('timekeeping_operational_exception',resolved,false,'resolved','automatic_resolution');
  end loop;
end
$history$;

-- Separate period: three individually complete, positive-minute sessions
-- overlap in a chain. The fourth touches the third without any overlap.
do $chain$
declare
  subject uuid := (select id from public.employees where username='fixture2');
  week uuid := gen_random_uuid();
  slot uuid;
  span record;
  day_start timestamptz := '2027-01-03 00:00 America/Denver';
begin
  insert into public.schedules(id,week_starts_on,status,revision) values(week,'2027-01-03','published',1);
  for span in select * from (values(8,12),(10,14),(13,16),(16,20)) t(a,b) loop
    insert into public.shifts(id,schedule_id,starts_at,ends_at,post_id)
      select gen_random_uuid(),week,day_start+make_interval(hours=>span.a),day_start+make_interval(hours=>span.b),id
      from public.posts where name='Stone Cliff' returning id into strict slot;
    insert into public.shift_assignments(employee_id,shift_id,status) values(subject,slot,'assigned');
    insert into public.time_events(employee_id,shift_id,kind,recorded_at,source,idempotency_key) values
      (subject,slot,'clock_in',day_start+make_interval(hours=>span.a),'web',slot||'-in'),
      (subject,slot,'clock_out',day_start+make_interval(hours=>span.b),'web',slot||'-out');
  end loop;
end
$chain$;

-- Install payroll guards here.
-- Production runs PostgreSQL 17 without JIT. Match it on Linux builders
-- with LLVM, where repeated compilation of the per-punch boundary query
-- can dominate this multi-review transaction. Keep both time limits.
set local jit = off;
do $review$
declare
  i incidents;
  official jsonb := public.get_timekeeping_review_v2('2026-12-20','2026-12-26');
  training_preview jsonb := public.preview_training_payroll('2026-12-20','2026-12-26');
  payload jsonb;
  start_at timestamptz := '2026-12-20 18:00 America/Denver';
  end_at timestamptz := '2026-12-21 07:00 America/Denver';
  locked jsonb;
begin
  assert current_setting('jit') = 'off' and current_setting('statement_timeout') = '30s';
  assert public.has_mfa() and public.has_effective_permission('time.export_payroll');
  assert not has_function_privilege('authenticated','private.guard_payroll_punch_sequences(jsonb,timestamptz,timestamptz)','execute');
  assert not exists (select from public.timekeeping_operational_exceptions where status <> 'resolved')
    and not exists (select from public.operational_alerts where active);
  for i in select * from incidents loop
    assert (exists(select from private.training_accounts where employee_id=i.employee)) = i.training;
    assert private.timecard_same_assignment(i.rev3,i.rev14) and private.timecard_same_assignment(i.rev14,i.rev17);
    assert (select count(*)=1 from public.timekeeping_operational_exceptions where employee_id=i.employee
      and source_time_event_id=i.auto_out and resolution_method='automatic_policy');
    assert (select count(*)=5
      and count(*) filter(where id=i.opening and kind='clock_in' and effective_at='2026-12-20 07:00 America/Denver')=1
      and count(*) filter(where id=i.moved_out and kind='clock_out' and effective_at=start_at)=1
      and count(*) filter(where id in (i.auto_out,i.extra_out) and kind='clock_out' and effective_at=end_at)=2
      and count(*) filter(where id=i.patrol_in and kind='clock_in')=1
      from private.get_effective_time_events(i.employee) where not voided), 'Unexpected effective evidence';
    payload := case when i.training then training_preview else official end;
    assert payload->>'reviewContractVersion'='timekeeping-review-v2';
    assert (select (e->>'shiftId')::uuid=i.rev3 and e->>'operationalDate'='2026-12-20'
      from jsonb_array_elements(public.get_time_maintenance('2026-12-19','2026-12-21',i.employee)->'events') e
      where (e->>'id')::uuid=i.opening), 'Opening in maintenance must retain its actual punch date and revision';
    -- The opening moved 11 hours before the assignment. The bounded reader
    -- detaches it from the shift, so both prior-date rows must survive too.
    assert payload->'summary' @> '{"readyCount":0,"exceptionCount":4,"pendingCorrectionCount":0}';
    assert (select (r->>'shiftId')::uuid=i.rev3 and r->>'operationalDate'='2026-12-19'
      from jsonb_array_elements(payload->'rows') r
      where r->'eventTimeline' @> jsonb_build_array(jsonb_build_object('id',i.opening))),
      'Detached IN review scope changed';
    assert (select count(*)=4 and count(distinct r->>'payrollOccurrenceKey')=4
      and bool_and(r->>'employeeId'=i.employee::text
        and r @> '{"payrollReady":false,"reviewStatus":"unresolved",
          "exceptionCodes":["invalid_sequence"],"detectedExceptionCodes":["invalid_sequence"],
          "exceptionDetails":[{"code":"invalid_sequence","policy":"hard","status":"unresolved"}],
          "punchConflictReasons":["duplicate_clock_out","duplicate_clock_in","overlap"]}'
        and r->'punchConflictEventIds' @> jsonb_build_array(i.patrol_in,i.opening,i.auto_out,i.extra_out,i.moved_out))
      from jsonb_array_elements(payload->'rows') r), 'Revised or carry-in occurrence escaped a hard blocker';
    assert (select count(*)=5 and count(distinct e->>'id')=5
      and bool_and((e->>'id')::uuid in (i.patrol_in,i.opening,i.auto_out,i.moved_out,i.extra_out))
      from jsonb_array_elements(payload->'rows') r cross join lateral jsonb_array_elements(r->'eventTimeline') e),
      'Review substituted or dropped original event evidence';
  end loop;
  -- Even when only Monday is selected, the 07:00 departures connect
  -- the conflict to this range. No contested row may disappear at midnight.
  payload := public.get_timekeeping_review_v2('2026-12-21','2026-12-21');
  assert payload->'summary' @> '{"readyCount":0,"exceptionCount":4}', (payload->'summary')::text;
  begin
    perform public.create_payroll_export_batch('2026-12-20','2026-12-26','Synthetic conflicting sequence');
    raise exception 'Locked contradictory punches';
  exception when check_violation then
    assert sqlerrm = 'Payroll cannot be locked until conflicting punches are corrected.', sqlerrm;
  end;
  assert not exists(select from private.payroll_export_batches) and not exists(select from private.payroll_export_rows);

  -- Correct only the ordinary synthetic twin. Keep the training punches
  -- contradictory so any leakage into the official lock fails this control.
  select * into strict i from incidents where not training;
  perform public.supervisor_correct_time_event_checked(i.moved_out,null,null,true,'Duplicate departure',start_at,'clock_out');
  perform public.supervisor_correct_time_event_checked(i.extra_out,null,null,true,'Duplicate departure',end_at,'clock_out');
  assert public.restore_timecard_punch(i.patrol_out,'2026-12-20 02:00 America/Denver',i.patrol,
    '2026-12-20 06:00 America/Denver','Confirmed prior departure');
  perform public.supervisor_correct_time_event_checked(i.opening,start_at,'clock_in',false,'Verified arrival',
    '2026-12-20 07:00 America/Denver','clock_in');
  official := public.get_timekeeping_review_v2('2026-12-20','2026-12-26');
  assert (select count(*)=1 and bool_and(r @> '{"payrollReady":true,"paidMinutes":780}' and
    r->'exceptionCodes'='[]'::jsonb and not (r ? 'punchConflictReasons')
    and r->'eventTimeline' @> jsonb_build_array(jsonb_build_object('id',i.opening),jsonb_build_object('id',i.auto_out)))
    from jsonb_array_elements(official->'rows') r where r->>'operationalDate'='2026-12-20'),
    'A verified corrected overnight shift must be ready once';
  locked := public.create_payroll_export_batch('2026-12-20','2026-12-26','Corrected synthetic overnight shifts');
  assert locked @> '{"rowCount":2,"paidMinutes":1140,"duplicate":false}';
  assert (select count(*)=2 and bool_and(employee_id=i.employee and payroll_ready)
    and count(*) filter(where shift_id=i.rev3 and paid_minutes=780)=1
    and count(*) filter(where shift_id=i.patrol and paid_minutes=360)=1
    from private.payroll_export_rows where batch_id=(locked->>'id')::uuid),
    'Sunday carry-in and revised shift must lock once each without training evidence';
end
$review$;

do $overlap$
declare
  source_rows jsonb := private.get_timekeeping_review_pre_payroll_week_allocation('2027-01-03','2027-01-03')->'rows';
  reviewed jsonb := public.get_timekeeping_review_v2('2027-01-03','2027-01-03');
begin
  assert (select count(*)=4 and bool_and(r @> '{"payrollReady":true}' and (r->>'paidMinutes')::integer>0)
    from jsonb_array_elements(source_rows) r), 'Expected independently valid pairs before cross-occurrence review';
  assert reviewed->'summary' @> '{"exceptionCount":3,"readyCount":1}';
  assert (select count(*)=4 and bool_and(case when (r->>'firstClockIn')::timestamptz='2027-01-03 16:00 America/Denver'
    then r @> '{"payrollReady":true}' and not (r ? 'punchConflictReasons')
    else r @> '{"payrollReady":false,"punchConflictReasons":["overlap"],"exceptionCodes":["invalid_sequence"]}'
    end) from jsonb_array_elements(reviewed->'rows') r), 'Distinguish chained overlaps from touching shifts';
  begin
    perform public.create_payroll_export_batch('2027-01-03','2027-01-03','Synthetic overlapping paid hours');
    raise exception 'Locked overlapping positive-minute shifts';
  exception when check_violation then
    assert sqlerrm='Payroll cannot be locked until conflicting punches are corrected.', sqlerrm;
  end;
  assert (select count(*)=1 from private.payroll_export_batches), 'Only the corrected control may lock';
end
$overlap$;
