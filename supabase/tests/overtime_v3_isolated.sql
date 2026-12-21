-- Synthetic-only bootstrap; for tools/overtime-v3-postgres-regression.mjs, never hosted.
do $$ begin if current_database()<>'sygshift_overtime_v3_fixture' then raise exception 'disposable test database required'; end if; end $$;
create role anon;
create role authenticated;
create role service_role;
create schema private;
create table private.payroll_rules(id boolean primary key,time_zone text,week_starts_on int,
  payroll_week_start_time time,daily_overtime_minutes int,weekly_overtime_minutes int,
  cross_boundary_grouping_policy text,payroll_calculation_policy_version text,
  payroll_configuration_version text,payroll_policy_effective_from date);
insert into private.payroll_rules values(true,'America/Denver',0,'00:00',720,2400,'elapsed','v2','test','2026-01-01');
create table private.payroll_batch_assignments(assignment_anchor timestamptz,assigned_week_start date,
  shift_id uuid,assignment_status text);
create table public.shifts(id uuid,starts_at timestamptz,time_zone text);
create temp table sample(row_value jsonb);
create function private.get_timekeeping_review_pre_payroll_week_allocation(a date,b date) returns jsonb language sql as $$
  select jsonb_build_object('rows',coalesce(jsonb_agg(row_value order by row_value->>'firstClockIn'),'[]'::jsonb))
  from sample where (row_value->>'operationalDate')::date between a and b
$$;
alter table private.payroll_batch_assignments add column occurrence_key text,add column occurrence_fingerprint text;
create schema extensions;
create extension pgcrypto with schema extensions;
create table public.time_event_corrections(time_event_id uuid,approved_at timestamptz,declined_at timestamptz);
create function private.current_employee_id() returns uuid language sql as $$select '00000000-0000-0000-0000-000000000001'::uuid$$;
create function public.has_mfa() returns boolean language sql as $$select current_setting('test.mfa')::boolean$$;
create function public.is_supervisor_or_admin() returns boolean language sql as $$select true$$;
create function public.has_effective_permission(text) returns boolean language sql as $$select false$$;
create function private.get_effective_time_events_with_occurrence(uuid) returns table(
  id uuid,employee_id uuid,occurrence_key text,assignment_anchor timestamptz,shift_id uuid,
  recorded_at timestamptz,effective_at timestamptz,kind text,has_approved_correction boolean,voided boolean)
language sql as $$
  select gen_random_uuid(),private.current_employee_id(),'a:sat','2026-12-12 18:00'::timestamptz,null::uuid,t,t,k,false,false
  from (values ('2026-12-12 18:00-07'::timestamptz,'clock_in'),('2026-12-13 08:00-07'::timestamptz,'clock_out')) v(t,k)
$$;
-- RUN ENGINE
set local time zone 'America/Denver';
create function pg_temp.punch(who text, k text, a timestamptz, z timestamptz, anchor_date date default null) returns jsonb language sql as $$
  select jsonb_build_object('rowKind','time_event','employeeId',who,'payrollOccurrenceKey',k,
    'firstClockIn',a,'lastClockOut',z,'grossMinutes',m,'paidMinutes',m,
    'operationalDate',coalesce(anchor_date,a::date),'payrollCategoryResolved',true,
    'payrollCategory','regular','payrollReady',true,'payrollAssignmentStatus','derived',
    'payrollNotes',jsonb_build_array('Keep this.','Daily OT: old','Weekly OT: old'),
    'eventTimeline',jsonb_build_array(jsonb_build_object('kind','clock_in','effectiveAt',a),
      jsonb_build_object('kind','clock_out','effectiveAt',z)))
  from (select round(extract(epoch from z-a)/60)::int m) duration
$$;

insert into sample values
(pg_temp.punch('a','sat','2026-12-12 18:00','2026-12-13 08:00')),
(pg_temp.punch('a','mon','2026-12-14 09:00','2026-12-14 16:00')),
(pg_temp.punch('a','tue','2026-12-15 09:00','2026-12-15 16:00')),
(pg_temp.punch('a','wed','2026-12-16 09:00','2026-12-16 16:00')),
(pg_temp.punch('b','mid','2026-12-13 18:00','2026-12-14 08:00')),
(pg_temp.punch('b','wed','2026-12-16 09:00','2026-12-16 16:00')),
(pg_temp.punch('b','thu','2026-12-17 09:00','2026-12-17 16:00')),
(pg_temp.punch('b','fri','2026-12-18 09:00','2026-12-18 16:00')),
(pg_temp.punch('c','late','2026-12-14 01:00','2026-12-14 06:33','2026-12-13')),
(pg_temp.punch('c','second','2026-12-14 21:04','2026-12-15 07:00')),
(pg_temp.punch('d','early','2026-12-19 23:50','2026-12-20 08:00','2026-12-20')),
(pg_temp.punch('e','split1','2026-12-15 00:00','2026-12-15 07:00')),
(pg_temp.punch('e','split2','2026-12-15 17:00','2026-12-15 23:00')),
(pg_temp.punch('f','break','2026-12-17 16:00','2026-12-18 06:00') || jsonb_build_object(
  'paidMinutes',810,'breakMinutes',30,'eventTimeline',
  '[{"kind":"clock_in","effectiveAt":"2026-12-17 16:00"},{"kind":"break_start","effectiveAt":"2026-12-17 23:45"},
    {"kind":"break_end","effectiveAt":"2026-12-18 00:15"},{"kind":"clock_out","effectiveAt":"2026-12-18 06:00"}]'::jsonb));
update sample set row_value=jsonb_set(row_value,'{payrollOccurrenceKey}',to_jsonb((row_value->>'employeeId')||':'||(row_value->>'payrollOccurrenceKey')));
do $$
declare r jsonb; p jsonb; reg int; ot int;
begin
  r:=public.get_timekeeping_review('2026-12-13','2026-12-19');
  if r#>>'{reconciliation,passed}' is distinct from 'true' then raise exception 'Reconciliation: %',r->'reconciliation'; end if;
  select sum((v->>'regularMinutes')::int),sum((v->>'overtimeMinutes')::int) into reg,ot
    from jsonb_array_elements(r->'rows') t(v) where v->>'employeeId'='b';
  assert reg=1980 and ot=120 and (reg*24+ot*36)/60=864,'35h of which 14 overnight';
  select v into strict p from jsonb_array_elements(r->'rows') t(v) where v->>'payrollOccurrenceKey'='a:sat';
  assert (p->>'paidMinutes')::int=480 and (p->>'occurrencePaidMinutes')::int=840 and
    (p->>'consecutiveOvertimeMinutes')::int=120 and (p->>'weeklyOvertimeMinutes')::int=0,'carry in';
  select v into strict p from jsonb_array_elements(r->'rows') t(v) where v->>'payrollOccurrenceKey'='c:second';
  assert p->>'overtimeMinutes'='0' and p->>'isOvertime'='false' and p->'payrollNotes'='["Keep this."]'::jsonb,'different nights';
  select v into strict p from jsonb_array_elements(r->'rows') t(v) where v->>'payrollOccurrenceKey'='d:early';
  assert p->>'paidMinutes'='10','early punch next assignment';
  select v into strict p from jsonb_array_elements(r->'rows') t(v) where v->>'payrollOccurrenceKey'='e:split2';
  assert p->>'dailyOvertimeMinutes'='60','two separated shifts same day';
  select v into strict p from jsonb_array_elements(r->'rows') t(v) where v->>'payrollOccurrenceKey'='f:break';
  assert p->>'consecutiveOvertimeMinutes'='90','unpaid break does not restart consecutive clock';
  r:=public.get_timekeeping_review('2026-12-06','2026-12-19');
  select v into strict p from jsonb_array_elements(r->'rows') t(v) where v->>'payrollOccurrenceKey'='a:sat';
  assert jsonb_array_length(p->'payrollWeekAllocations')=2 and p->>'paidMinutes'='840' and p->>'overtimeMinutes'='120','one row/two weeks';
  r:=public.get_timekeeping_review('2026-11-04','2026-12-19');
  assert r#>>'{reconciliation,passed}'='true','46-day fallback';
end $$;
-- Independent expected totals over 2,000 full weeks and 14,000 work intervals.
-- One isolated daytime tour per day, varied lengths, no adjacent tours.
do $$
declare fails int;
begin
  with fixtures as (
    select emp, jsonb_agg(jsonb_build_object('item',d,'startsAt',a,'endsAt',a+make_interval(mins=>n),'paidMinutes',n)
      order by d desc) input, sum(n) paid, greatest(sum(n)-2400,sum(greatest(0,n-720))) expected
    from generate_series(1,2000) g(emp) cross join generate_series(0,6) h(d)
    cross join lateral (select 1+(emp*89+d*51)%953 n,'2026-12-13 03:00'::timestamptz+d*interval '1 day' a) k
    group by emp
  )
  select count(*) into fails from fixtures f cross join lateral (
    select sum(paid_minutes) m,sum(daily_minutes+consecutive_minutes+weekly_minutes) ot
    from private.overtime_minutes_v3(f.input)
  ) engine where m is distinct from paid or ot is distinct from expected;
  assert fails=0, 'stress mismatch';
end $$;
set local test.mfa='off';
do $$
declare r jsonb;
begin
  begin
    perform public.get_team_attendance_totals('2026-12-12','2026-12-12');
    raise exception 'MFA required';
  exception when insufficient_privilege then null; end;
  perform set_config('test.mfa','on',true);
  r:=public.get_team_attendance_totals('2026-12-12','2026-12-12');
  assert r#>>'{rows,0,paidMinutes}'='840' and r#>>'{rows,0,overtimeMinutes}'='120' and jsonb_array_length(r->'rows')=1,'full Saturday occurrence';
  r:=public.get_team_attendance_totals('2026-12-13','2026-12-13');
  assert jsonb_array_length(r->'rows')=0,'no duplicate Sunday shift';
end $$;
insert into public.shifts values('00000000-0000-0000-0000-000000000011','2026-11-22 00:30-05','America/New_York');
insert into private.payroll_batch_assignments(assignment_anchor,assigned_week_start,shift_id,assignment_status)
  select starts_at,'2026-12-13',id,'corrected' from public.shifts;
insert into sample values(pg_temp.punch('z','moved','2026-11-21 22:30-07','2026-11-22 04:30-07')
  ||'{"payrollAssignmentStatus":"corrected","payrollBatchWeekStartsOn":"2026-12-13"}'::jsonb);
do $$
declare p jsonb;
begin
  select v into strict p from jsonb_array_elements(public.get_timekeeping_review('2026-12-13','2026-12-19')->'rows') t(v)
    where v->>'payrollOccurrenceKey'='moved';
  assert p->>'paidMinutes'='360' and p->>'operationalDate'='2026-11-21','honor correction even across time zones';
end $$;
select 'OT_TESTS_PASSED';
