-- Injected only into a single rollback-only transaction by the native runner.
do $safety$
begin
  if current_database() <> 'attendance_revision_fixture'
    or inet_server_addr() is distinct from inet '127.0.0.1' or inet_server_port() = 5432 then
    raise exception 'A disposable attendance fixture is required.';
  end if;
end
$safety$;
set local plpgsql.check_asserts=on;
set local jit=off;
create role anon;
create role authenticated;
create role service_role;
create schema private;
create schema extensions;
create extension pgcrypto with schema extensions;
create function private.current_employee_id() returns uuid language sql stable as $$select md5('Supervisor')::uuid$$;
create function public.has_mfa() returns boolean language sql stable as $$select current_setting('qa.mfa')='yes'$$;
create function public.is_supervisor_or_admin() returns boolean language sql stable as $$select false$$;
create function public.has_effective_permission(text) returns boolean language sql stable as $$
  select $1=current_setting('qa.permission')
$$;
set local qa.permission='time.manage';
set local qa.mfa='yes';
create type public.time_event_kind as enum('clock_in','break_start','break_end','clock_out');
create table public.employees(id uuid primary key,username text,first_name text,last_name text,preferred_name text,
  role text default 'guard',employment_type text default 'hourly',status text default 'active');
create table public.schedules(id uuid primary key,status text,week_starts_on date,revision integer);
create table public.shifts(id uuid primary key,schedule_id uuid,post_id uuid,starts_at timestamptz,ends_at timestamptz,
  time_zone text default 'America/Denver', assignment_type text default 'standard',requires_armed boolean default false,
  event_id uuid,canceled_at timestamptz,headcount_required int default 1);
create index fixture_slots on public.shifts(starts_at,ends_at);
create table public.shift_assignments(shift_id uuid,employee_id uuid,status text default 'assigned',canceled_at timestamptz);
create index fixture_assignments on public.shift_assignments(shift_id);
create table public.sites(id uuid primary key,code text,name text);
create table public.posts(id uuid primary key,site_id uuid,name text);
create table public.events(id uuid primary key,name text,location_name text);
create table public.time_events(id uuid primary key default gen_random_uuid(),employee_id uuid,shift_id uuid,
  kind public.time_event_kind,recorded_at timestamptz,source text default 'web');
create index fixture_shift on public.time_events(shift_id);
create table public.time_event_corrections(id uuid default gen_random_uuid(),time_event_id uuid,
  voided boolean default false,replacement_time timestamptz,replacement_kind public.time_event_kind,
  approved_at timestamptz,declined_at timestamptz,created_at timestamptz default clock_timestamp());
create table public.time_event_shift_overrides(id uuid default gen_random_uuid(),time_event_id uuid,
  shift_id uuid,created_at timestamptz default clock_timestamp());
create table public.time_event_occurrence_overrides(id uuid default gen_random_uuid(),time_event_id uuid,
  replacement_shift_id uuid,created_at timestamptz default clock_timestamp());
create table public.time_event_location_overrides(id uuid,time_event_id uuid,location_name text,time_zone text,created_at timestamptz);
create table public.manual_time_entries(id uuid,clock_in_event_id uuid,clock_out_event_id uuid,clock_in_at timestamptz,created_at timestamptz);
create table public.attendance_accountability_events(id uuid,shift_id uuid,employee_id uuid,event_type text,status text,
  note text,created_at timestamptz,call_off_report_id uuid);
create table public.call_off_reports(id uuid,shift_id uuid,employee_id uuid,reason text,reported_at timestamptz,
  acknowledged_at timestamptz,canceled_at timestamptz,resolved_at timestamptz,duplicate_of_call_off_report_id uuid,
  replacement_needed boolean,resolution_outcome text);
create table public.timekeeping_operational_exceptions(id uuid primary key,employee_id uuid,shift_id uuid,exception_code text,
  source_time_event_id uuid,scheduled_end_at timestamptz,occurrence_key text,status text default 'unresolved',
  resolution_method text,resolution_note text,resolved_at timestamptz,updated_at timestamptz);
create table public.timekeeping_operational_exception_actions(exception_id uuid,action text,reason text,actor_id uuid,snapshot jsonb);
create table public.operational_alerts(id uuid primary key,employee_id uuid,shift_id uuid,alert_type text,active boolean default true,
  related_record_type text,related_record_id uuid,cleared_by uuid,cleared_at timestamptz,clear_source text,cleared_reason text,
  lifecycle_state text,occurrence_key text,live_until_at timestamptz,lifecycle_evaluated_at timestamptz);
create table private.payroll_rules(id boolean primary key,time_zone text,payroll_week_start_time time,week_starts_on int,
  daily_overtime_minutes int,weekly_overtime_minutes int,cross_boundary_grouping_policy text,
  payroll_calculation_policy_version text,payroll_configuration_version text,payroll_policy_effective_from date);
insert into private.payroll_rules values(true,'America/Denver','00:00',0,720,2400,'weekly','3','3','2020-01-01');
create table private.payroll_batch_assignments(occurrence_key text,occurrence_fingerprint text,assigned_week_start date,assignment_status text);

-- Install reviewed readers here.
set local statement_timeout='8s';
insert into public.employees(id,username,first_name,last_name) values
  (md5('Supervisor')::uuid,'reviewer','Test','Manager'),
  (md5('McTester')::uuid,'tmctester','Test','McTester'),
  (md5('Second')::uuid,'fixture2','Second','Tester');
insert into public.sites values(md5('Site T')::uuid,'T','Site T');
insert into public.posts values(md5('post')::uuid,md5('Site T')::uuid,'Test post');

do $night$
declare
  guard uuid := md5('McTester')::uuid;
  second_guard uuid := md5('Second')::uuid;
  slot uuid := md5('slot19')::uuid;
  prior uuid := md5('slot3')::uuid;
  opening uuid := gen_random_uuid();
  closing uuid := gen_random_uuid();
  twin uuid := gen_random_uuid();
  alert uuid := gen_random_uuid();
  start_time timestamptz := '2024-12-20 18:00 America/Denver';
  end_time timestamptz := '2024-12-21 07:00 America/Denver';
  snapshot jsonb;
  reviewed jsonb;
  result jsonb;
  revision int;
begin
  foreach revision in array array[3,14,19] loop
    insert into public.schedules values(md5(revision::text)::uuid,
      case when revision=19 then 'published' else 'superseded' end,'2024-12-15',revision);
    insert into public.shifts(id,schedule_id,post_id,starts_at,ends_at)
      values(md5('slot'||revision)::uuid,md5(revision::text)::uuid,md5('post')::uuid,start_time,end_time);
    insert into public.shift_assignments(shift_id,employee_id) values(md5('slot'||revision)::uuid,guard);
  end loop;
  assert not has_function_privilege('authenticated','private.daily_attendance_events(uuid)','execute');
  assert not has_function_privilege('anon','private.daily_attendance_sources(uuid)','execute');
  assert not has_function_privilege('authenticated','private.attendance_occurrences(uuid,timestamptz,timestamptz)','execute');
  snapshot := private.get_attendance_reconciliation_group_snapshot(slot);
  assert snapshot->'discrepancyCodes' ? 'missing_recorded_time';
  insert into public.time_events values(opening,guard,md5('slot14')::uuid,'clock_in',start_time,'web'),
    (closing,guard,prior,'clock_out',end_time,'system');
  result := private.get_attendance_reconciliation_group_snapshot(slot);
  assert result->>'actualPaidMinutes'='780' and result->'discrepancyCodes'='[]'::jsonb, result::text;
  assert result#>>'{actualEmployees,0,eventCount}'='2' and result#>>'{actualEmployees,0,employeeId}'=guard::text;
  assert public.get_daily_attendance_review('2024-12-20','2024-12-21',false)->'rows'='[]'::jsonb;
  assert private.get_attendance_reconciliation_group_snapshot(prior) is null;
  result := public.get_team_attendance_totals('2024-12-20','2024-12-20');
  assert result#>>'{rows,0,incompletePunchCount}'='0' and result#>>'{rows,0,paidMinutes}'='780'
    and result#>>'{rows,0,overtimeMinutes}'='60',result::text;
  assert public.get_team_attendance_summary('2024-12-20','2024-12-20')#>>'{rows,0,eventCount}'='2';
  insert into public.timekeeping_operational_exceptions(id,employee_id,shift_id,exception_code,source_time_event_id,scheduled_end_at)
    values(alert,guard,prior,'automatic_clock_out',closing,end_time);
  insert into public.operational_alerts(id,employee_id,shift_id,alert_type,related_record_type,related_record_id)
    values(alert,guard,prior,'automatic_clock_out','timekeeping_operational_exception',alert);
  assert exists(select 1 from public.operational_alerts where id=alert and not active and cleared_by is null
    and clear_source='automatic_resolution' and lifecycle_state='resolved' and cleared_reason like 'Automatic clock-out%');
  assert exists(select 1 from public.timekeeping_operational_exception_actions where exception_id=alert and actor_id is null);
  insert into public.operational_alerts(id,employee_id,shift_id,alert_type,related_record_type,related_record_id)
    values(gen_random_uuid(),second_guard,prior,'automatic_clock_out','timekeeping_operational_exception',alert);
  assert exists(select 1 from public.operational_alerts where employee_id=second_guard and active and clear_source is null);
  insert into public.time_event_corrections(time_event_id,replacement_time,approved_at) values(opening,start_time+interval '30 min',now());
  result := public.get_daily_attendance_review('2024-12-21','2024-12-21',false);
  reviewed := result#>'{rows,0}';
  assert reviewed->>'operationalDate'='2024-12-20' and reviewed->>'timeZone'='America/Denver'
    and reviewed->>'actualPaidMinutes'='750' and reviewed#>>'{actualEmployees,0,employeeName}'='Test McTester',result::text;
  assert jsonb_array_length(public.get_daily_attendance_review('2024-12-20','2024-12-21',false)->'rows')=1;
  assert jsonb_array_length(public.get_daily_attendance_review('2024-12-22','2024-12-22',false)->'rows')=0;
  begin
    perform public.resolve_daily_attendance_review(slot,snapshot->>'occurrenceFingerprint','approved_variance','not_required','Stale decision');
    raise exception 'Stale decision was accepted.';
  exception when check_violation then null; end;
  perform public.resolve_daily_attendance_review(slot,reviewed->>'occurrenceFingerprint','approved_variance','not_required','Verified fixture');
  assert public.get_daily_attendance_review('2024-12-21','2024-12-21',false)->'rows'='[]'::jsonb;
  assert public.get_daily_attendance_review('2024-12-21','2024-12-21',true)#>>'{rows,0,reviewStatus}'='approved_variance';
  insert into public.shifts(id,schedule_id,post_id,starts_at,ends_at)
    values(twin,md5('19')::uuid,md5('post')::uuid,start_time,end_time);
  insert into public.shift_assignments(shift_id,employee_id) values(twin,second_guard);
  result := private.get_attendance_reconciliation_group_snapshot(slot);
  assert result->>'actualPaidMinutes'='750' and result->>'actualEmployeeCount'='1' and result->>'scheduledEmployeeCount'='2';
  insert into public.shift_assignments(shift_id,employee_id) values(twin,guard);
  result := private.get_attendance_reconciliation_group_snapshot(slot);
  assert result->>'assignmentReviewRequired'='true' and result->>'actualPaidMinutes'='0';
  assert result->'discrepancyCodes' ? 'incomplete_punch_sequence' and not (result->'discrepancyCodes' ? 'missing_recorded_time');
  begin
    perform public.resolve_daily_attendance_review((result->>'shiftId')::uuid,result->>'occurrenceFingerprint',
      'confirmed_uncovered','review_required','Ambiguous assignment');
    raise exception 'Ambiguous slot treated as uncovered.';
  exception when check_violation then null; end;
  update public.shifts set canceled_at=now() where id=twin;
  update public.shifts set ends_at=end_time+interval '1 hour' where id=slot;
  assert private.get_attendance_reconciliation_group_snapshot(slot)->>'actualPaidMinutes'='0';
  update public.shifts set ends_at=end_time where id=slot;
  insert into public.time_event_shift_overrides(time_event_id,shift_id) values(opening,twin);
  assert private.get_attendance_reconciliation_group_snapshot(slot)->>'actualPaidMinutes'='750';
  insert into public.time_event_occurrence_overrides(time_event_id,replacement_shift_id) values(opening,twin);
  result := private.get_attendance_reconciliation_group_snapshot(slot);
  assert result->>'actualPaidMinutes'='0' and result->>'requiresTimeCorrection'='true',result::text;
  insert into public.time_event_corrections(time_event_id,voided,approved_at) values(closing,true,now());
  assert private.get_attendance_reconciliation_group_snapshot(slot)->>'actualEmployeeCount'='0';
  assert (select count(*) from public.attendance_reconciliation_decisions)=1;
end
$night$;

-- A break and clock-out can lack a stored shift link. The matching payroll
-- session, not a nearby timestamp, decides their assignment.
do $unlinked$
declare
  guard uuid := md5('McTester')::uuid;
  slot uuid := gen_random_uuid();
  prior uuid := gen_random_uuid();
  start_time timestamptz := '2024-12-18 19:00 America/Denver';
  result jsonb;
begin
  insert into public.shifts(id,schedule_id,post_id,starts_at,ends_at) values
    (prior,md5('3')::uuid,md5('post')::uuid,start_time,start_time+interval '10 hours'),
    (slot,md5('19')::uuid,md5('post')::uuid,start_time,start_time+interval '10 hours');
  insert into public.shift_assignments(shift_id,employee_id) values(prior,guard),(slot,guard);
  insert into public.time_events(employee_id,shift_id,kind,recorded_at) values
    (guard,prior,'clock_in',start_time),
    (guard,null,'break_start',start_time+interval '5 hours'),
    (guard,null,'break_end',start_time+interval '5 hours 30 minutes'),
    (guard,null,'clock_out',start_time+interval '10 hours'),
    (guard,null,'clock_in',start_time+interval '11 hours'),
    (guard,null,'clock_out',start_time+interval '13 hours');
  result := private.get_attendance_reconciliation_group_snapshot(slot);
  assert result->>'actualPaidMinutes'='570' and result#>>'{actualEmployees,0,eventCount}'='4',result::text;
  assert (select count(*)=4 from private.daily_attendance_events(slot));
end
$unlinked$;

do $active$
declare
  who uuid := md5('Second')::uuid;
  week uuid := gen_random_uuid();
  duty uuid := gen_random_uuid();
  opening uuid := gen_random_uuid();
  a timestamptz := now()-interval '1 hour';
  d date := (a at time zone 'America/Denver')::date;
  result jsonb;
begin
  insert into public.schedules values(week,'published',d,1);
  insert into public.shifts(id,schedule_id,post_id,starts_at,ends_at)
    values(duty,week,md5('post')::uuid,a,a+interval '8 hours');
  insert into public.shift_assignments(shift_id,employee_id) values(duty,who);
  insert into public.time_events(id,employee_id,shift_id,kind,recorded_at) values(opening,who,duty,'clock_in',a);
  result := public.get_team_attendance_totals(d,d)#>'{rows,0}';
  assert result->>'incompletePunchCount'='0' and result#>>'{activeShift,shiftId}'=duty::text
    and result#>>'{activeShift,clockInId}'=opening::text and result#>>'{activeShift,timeZone}'='America/Denver'
    and (result#>>'{activeShift,clockedInAt}')::timestamptz=a, result::text;
  insert into public.time_events(employee_id,shift_id,kind,recorded_at) values(who,duty,'break_start',a+interval '20 min');
  result := public.get_team_attendance_totals(d,d)#>'{rows,0}';
  assert result->>'incompletePunchCount'='0' and result#>>'{activeShift,clockInId}'=opening::text;
  insert into public.time_events(employee_id,shift_id,kind,recorded_at)
    values(who,duty,'break_end',a+interval '30 min'),(who,duty,'clock_out',a+interval '50 min');
  result := public.get_team_attendance_totals(d,d)#>'{rows,0}';
  assert result->>'incompletePunchCount'='0' and result->'activeShift'='null'::jsonb
    and result->>'paidMinutes'='40' and result->>'breakMinutes'='10', result::text;
  insert into public.time_events(employee_id,shift_id,kind,recorded_at) values(who,duty,'clock_out',a+interval '55 min');
  result := public.get_team_attendance_totals(d,d)#>'{rows,0}';
  assert result->>'incompletePunchCount'='1' and result->'activeShift'='null'::jsonb, result::text;
  insert into public.time_events(employee_id,kind,recorded_at) values(who,'clock_in',a-interval '48 hours');
  result := public.get_team_attendance_totals(d-2,d-2)#>'{rows,0}';
  assert result->>'incompletePunchCount'='1' and result->'activeShift'='null'::jsonb, result::text;
  set local qa.mfa='no';
  begin
    perform public.get_team_attendance_totals(d,d);
    raise exception 'Team data without MFA';
  exception when insufficient_privilege then null; end;
  begin
    perform public.get_daily_attendance_review(d,d,false);
    raise exception 'Review without MFA';
  exception when insufficient_privilege then null; end;
  set local qa.mfa='yes';
  set local qa.permission='unrelated';
  begin
    perform public.get_team_attendance_summary(d,d);
    raise exception 'Team data without permission';
  exception when insufficient_privilege then null; end;
  begin
    perform public.get_daily_attendance_review(d,d,false);
    raise exception 'Review without permission';
  exception when insufficient_privilege then null; end;
  set local qa.permission='time.view';
  begin
    perform public.resolve_daily_attendance_review(duty,repeat('0',64),'approved_variance','not_required','Unauthorized');
    raise exception 'Review write with read-only permission';
  exception when insufficient_privilege then null; end;
end
$active$;

-- Match a month of prior-only Site T shifts in the authenticated 8s
-- statement budget. Background history is outside the visible week.
set local statement_timeout='30s';
insert into public.employees(id,username,first_name,last_name)
  select md5('crew'||n)::uuid,'crew'||n,'Test','Guard '||n from generate_series(1,24) n;
insert into public.schedules(id,status,week_starts_on,revision)
  select md5('duty'||w||':'||r)::uuid,
    case when r=2 then 'published' else 'superseded' end,
    date '2025-01-05'+7*w,r
  from generate_series(0,3) w, generate_series(1,2) r;
insert into public.posts(id,name,site_id)
  select md5('post'||n)::uuid,'Synthetic post '||n,md5('Site T')::uuid from generate_series(1,24) n;
insert into public.shifts(id,schedule_id,post_id,starts_at,ends_at)
  select md5('duty'||d||':'||n||':'||r)::uuid,md5('duty'||(d/7)||':'||r)::uuid,md5('post'||n)::uuid,
    timestamptz '2025-01-05 20:00 America/Denver'+d*interval '1 day',
    timestamptz '2025-01-06 04:00 America/Denver'+d*interval '1 day'
  from generate_series(0,27) d, generate_series(1,24) n, generate_series(1,2) r;
insert into public.shift_assignments(shift_id,employee_id)
  select md5('duty'||d||':'||n||':'||r)::uuid,md5('crew'||n)::uuid
  from generate_series(0,27) d, generate_series(1,24) n, generate_series(1,2) r;
insert into public.time_events(employee_id,shift_id,kind,recorded_at)
  select a.employee_id,case when p.kind='clock_in' or extract(day from s.starts_at)::int%5<>0
         then a.shift_id end,p.kind::public.time_event_kind,p.stamp
  from public.shifts s join public.schedules w on w.id=s.schedule_id
  join public.shift_assignments a on a.shift_id=s.id
  cross join lateral (values ('clock_in',s.starts_at),('clock_out',s.ends_at)) p(kind,stamp)
  where w.week_starts_on between '2025-01-05' and '2025-01-26' and w.revision=1;
analyze public.shifts;
analyze public.shift_assignments;
analyze private.timekeeping_effective_event_projection;
analyze public.time_events;
set local statement_timeout='8s';
do $volume$
declare
  review jsonb := public.get_daily_attendance_review('2025-01-05','2025-02-02',false);
begin
  assert jsonb_array_length(review->'rows')=0, 'False uncovered shifts in the monthly review';
  assert (select count(*) from public.shifts where starts_at between '2025-01-05' and '2025-02-03')=1344;
end
$volume$;
do $week$
declare
  team jsonb := public.get_team_attendance_totals('2025-01-05','2025-01-11');
begin
  assert jsonb_array_length(team->'rows')=24;
  assert not exists(select 1 from jsonb_array_elements(team->'rows') x
    where x->>'paidMinutes'<>'3360' or x->>'incompletePunchCount'<>'0' or x->>'workedSegmentCount'<>'7');
end
$week$;
