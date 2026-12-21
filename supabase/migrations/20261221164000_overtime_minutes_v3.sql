-- One occurrence / ledger key. Partition the elapsed work only, never the punches.
-- Call with a single employee's intervals. Repeated item = one allocation target;
-- sessionKey spans unpaid meal intervals but never an out/in separation.
create or replace function private.overtime_minutes_v3(p_intervals jsonb)
returns table(item text, work_date date, week_start date, paid_minutes int,
  daily_minutes int, consecutive_minutes int, weekly_minutes int)
language sql stable set search_path='' set jit=off as $ot$
with inputs as (
  select seq, x->>'item' as id, x->>'sessionKey' as session_key,
    (x->>'startsAt')::timestamptz as a, (x->>'endsAt')::timestamptz as b,
    (x->>'paidMinutes')::int as target,(x->>'weekStart')::date as corrected_week,
    r.time_zone as tz, r.payroll_week_start_time as cutoff,r.week_starts_on as dow,
    r.daily_overtime_minutes as dlim,r.weekly_overtime_minutes as wlim
  from jsonb_array_elements(p_intervals) with ordinality k(x,seq)
  cross join private.payroll_rules r where r.id
), days as (
  select i.*, ((a at time zone tz) - (cutoff - time '00:00'))::date as first_day,
    (((b - interval '1 microsecond') at time zone tz) - (cutoff - time '00:00'))::date as last_day
  from inputs i where a<b
), pieces as (
  select d.*, first_day+n as dt,
    greatest(a,((first_day+n)+cutoff) at time zone tz) as lo,
    least(b,((first_day+n+1)+cutoff) at time zone tz) as hi
  from days d cross join lateral generate_series(0,last_day-first_day) g(n)
), portions as (
  select *, extract(epoch from hi-lo)/60 as exact_minutes,
    coalesce(corrected_week,dt-mod(extract(dow from dt)::int-dow+7,7)) as wk
  from pieces where hi>lo
), ranked as (
  select *, floor(exact_minutes)::int as base,
    row_number() over(partition by id order by exact_minutes-floor(exact_minutes) desc,lo,seq) as priority,
    target - sum(floor(exact_minutes)::int) over(partition by id) as extra
  from portions
), sequenced as (
  select *, (base + (priority<=extra)::int)::int as mins,
    case when lag(hi) over t = lo or lag(session_key) over t = session_key then 0 else 1 end as restart
  from ranked window t as (order by lo,hi,id,seq)
), chains as (
  select *, sum(restart) over(order by lo,hi,id,seq rows unbounded preceding) as run
  from sequenced
), accrued as (
  select *,
    least(mins, greatest(0,sum(mins) over(partition by dt order by lo,hi,id,seq rows unbounded preceding)-dlim))::int as day_ot,
    least(mins, greatest(0,sum(mins) over(partition by run order by lo,hi,id,seq rows unbounded preceding)-dlim))::int as run_ot
  from chains
), comparison as (
  select *, sum(day_ot) over(partition by wk)>=sum(run_ot) over(partition by wk) as by_day
  from accrued
), classified as (
  select *, mins-case when by_day then day_ot else run_ot end as remaining
  from comparison
)
select id,dt,wk,mins,case when by_day then day_ot else 0 end,
  case when not by_day then run_ot else 0 end,
  least(remaining,greatest(0,sum(remaining) over(partition by wk order by lo,hi,id,seq rows unbounded preceding)-wlim))::int
from classified
$ot$;
revoke all on function private.overtime_minutes_v3(jsonb) from public,anon,authenticated,service_role;

-- Do not infer work from elapsed wall time. Replay only the same paid event pairs
-- as get_payroll_boundary_minute_slices. A gap between two sessions is not work.
create or replace function private.overtime_worked_v3(p_rows jsonb)
returns table(row_number int, slice_number int, week_starts_on date, week_ends_on date,
 slice_starts_at timestamptz, in_requested_range boolean, gross_minutes int,
 break_minutes int, unpaid_gap_minutes int, paid_minutes int, daily_overtime_slice int,
 consecutive_overtime_slice int, weekly_overtime_slice int, evidence_ok boolean)
language sql stable set search_path='' set jit=off as $worked$
with src as materialized (
  select ord::int as rn,v->>'employeeId' as emp,v
  from jsonb_array_elements(p_rows) with ordinality r(v,ord)
  where v->>'rowKind'='time_event'
), slices as materialized (
  select rn,emp,rn::text||':'||i as id,i::int as sn,b,
    (b->>'startsAt')::timestamptz as a,(b->>'endsAtExclusive')::timestamptz as z,
    (b->>'paidMinutes')::int as paid
  from src cross join lateral jsonb_array_elements(v->'_payrollBoundarySlices') with ordinality t(b,i)
), events as (
  select rn,ord,ev->>'kind' as kind,(ev->>'effectiveAt')::timestamptz as at_time
  from src cross join lateral jsonb_array_elements(v->'eventTimeline') with ordinality t(ev,ord)
  where not coalesce((ev->>'voided')::boolean,false) and nullif(ev->>'effectiveAt','') is not null
), pairs as (
  select *,lead(kind) over w as next_kind,lead(at_time) over w as until_time,
    count(*) filter(where kind='clock_in') over w as session_no
  from events window w as (partition by rn order by at_time,ord)
), by_employee as (
  select emp,jsonb_agg(jsonb_build_object('item',s.id,'sessionKey',s.rn::text||':'||session_no,
    'startsAt',greatest(s.a,p.at_time),'endsAt',least(s.z,p.until_time),
    'paidMinutes',s.paid,'weekStart',s.b->>'weekStartsOn') order by p.at_time,p.ord,s.rn,s.sn) as intervals
  from slices s join pairs p using(rn)
  where p.kind in ('clock_in','break_end') and p.next_kind in ('break_start','clock_out')
    and greatest(s.a,p.at_time)<least(s.z,p.until_time)
  group by emp
), calculated as (
  select c.item,sum(c.paid_minutes)::int as checked,sum(c.daily_minutes)::int as d,
    sum(c.consecutive_minutes)::int as r,sum(c.weekly_minutes)::int as w
  from by_employee e cross join lateral private.overtime_minutes_v3(e.intervals) c
  group by c.item
)
select rn,sn,(b->>'weekStartsOn')::date,(b->>'weekEndsOn')::date,a,
  (b->>'inRequestedRange')::boolean,(b->>'grossMinutes')::int,(b->>'breakMinutes')::int,
  (b->>'unpaidGapMinutes')::int,s.paid,coalesce(d,0),coalesce(r,0),coalesce(w,0),
  s.emp is not null and coalesce(c.checked,0)=s.paid
  and coalesce(d+r+w,0) between 0 and s.paid
from slices s left join calculated c on c.item=s.id
$worked$;
revoke all on function private.overtime_worked_v3(jsonb) from public,anon,authenticated,service_role;

-- Preserve all grants, security definer properties, and existing occurrence keys.
do $preflight$
begin
  if (select md5(prosrc) from pg_proc where oid='public.get_team_attendance_totals(date,date)'::regprocedure) is distinct from 'fb7ba008a08ff8acb1f24e96dc13cbc0' then
    raise exception 'Unexpected get_team_attendance_totals predecessor. Reconcile before deploying.';
  end if;
  if (select md5(prosrc) from pg_proc where oid='public.get_timekeeping_review(date,date)'::regprocedure) is distinct from '8a420e2495fa2958777bc1f659bd35d8' then
    raise exception 'Unexpected get_timekeeping_review predecessor. Reconcile before deploying.';
  end if;
  if (select md5(prosrc) from pg_proc where oid='private.get_timekeeping_review_base(date,date)'::regprocedure) is distinct from 'cbc44c0deb9a5049ab4bb4a2b7263b2b' then
    raise exception 'Unexpected get_timekeeping_review_base predecessor. Reconcile before deploying.';
  end if;
  if (select md5(prosrc) from pg_proc where oid='private.get_timekeeping_review_partitioned_sources(date,date,date)'::regprocedure) is distinct from 'f8117686eabb887c401f05ff1b3568ac' then
    raise exception 'Unexpected get_timekeeping_review_partitioned_sources predecessor. Reconcile before deploying.';
  end if;
end;
$preflight$;

CREATE OR REPLACE FUNCTION public.get_team_attendance_totals(target_from_date date, target_through_date date)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  actor_id uuid := private.current_employee_id();
  operational_time_zone text := 'America/Denver';
  rules private.payroll_rules%rowtype;
  context_from_date date;
  range_starts_at timestamptz;
  range_ends_at_exclusive timestamptz;
  rows_payload jsonb;
begin
  if actor_id is null then
    raise insufficient_privilege using message = 'An active employee account is required.';
  end if;

  if not public.has_mfa()
    or not (
      public.is_supervisor_or_admin()
      or public.has_effective_permission('time.view')
      or public.has_effective_permission('time.manage')
      or public.has_effective_permission('time.export_payroll')
    )
  then
    raise insufficient_privilege using message = 'Team Attendance permission with MFA is required.';
  end if;

  if target_from_date is null
    or target_through_date is null
    or target_through_date < target_from_date
  then
    raise check_violation using message = 'A valid date range is required.';
  end if;

  if target_through_date - target_from_date > 45 then
    raise check_violation using message = 'Team Attendance ranges are limited to 46 days.';
  end if;

  select * into rules
  from private.payroll_rules
  where id = true;

  -- Resolve prior carry and complete the week even for partial views.
  context_from_date := target_from_date - mod(
    extract(dow from target_from_date)::integer - rules.week_starts_on + 7,
    7
  ) - 8;
  range_starts_at := (target_from_date::timestamp + rules.payroll_week_start_time)
    at time zone rules.time_zone;
  range_ends_at_exclusive := ((target_through_date + 1)::timestamp + rules.payroll_week_start_time)
    at time zone rules.time_zone;

  with corrected_occurrence_keys as materialized (
    select assignment.occurrence_key
    from private.payroll_batch_assignments assignment
    where assignment.assignment_status = 'corrected'
      and assignment.assigned_week_start <= target_through_date
      and assignment.assigned_week_start + 6 >= target_from_date
  ), effective_events as materialized (
    select
      event.*,
      (event.assignment_anchor at time zone operational_time_zone)::date as operational_date
    from private.get_effective_time_events_with_occurrence(null) event
    where not event.voided
      and (
        (event.assignment_anchor at time zone operational_time_zone)::date
          between context_from_date and target_through_date + 7 - extract(dow from target_through_date)::int
        or exists (
          select 1
          from corrected_occurrence_keys corrected
          where corrected.occurrence_key = event.occurrence_key
        )
      )
  ), sequenced_events as materialized (
    select
      event.*,
      row_number() over (
        partition by event.employee_id, event.occurrence_key
        order by event.effective_at, event.recorded_at, event.id
      )::integer as sequence_number,
      lag(event.kind) over (
        partition by event.employee_id, event.occurrence_key
        order by event.effective_at, event.recorded_at, event.id
      ) as previous_kind,
      lead(event.kind) over (
        partition by event.employee_id, event.occurrence_key
        order by event.effective_at, event.recorded_at, event.id
      ) as next_kind,
      lead(event.effective_at) over (
        partition by event.employee_id, event.occurrence_key
        order by event.effective_at, event.recorded_at, event.id
      ) as next_effective_at,
      sum(case when event.kind = 'clock_in' then 1 else 0 end) over (
        partition by event.employee_id, event.occurrence_key
        order by event.effective_at, event.recorded_at, event.id
        rows between unbounded preceding and current row
      )::integer as segment_number
    from effective_events event
  ), occurrence_summary as materialized (
    select
      event.employee_id,
      event.occurrence_key,
      min(event.operational_date) as operational_date,
      (array_agg(event.shift_id order by event.effective_at, event.recorded_at, event.id))[1]
        as shift_id,
      min(event.assignment_anchor) as assignment_anchor,
      (array_agg(event.kind order by event.effective_at, event.recorded_at, event.id))[1]
        as first_kind,
      (array_agg(event.kind order by event.effective_at desc, event.recorded_at desc, event.id desc))[1]
        as last_kind,
      min(event.effective_at) filter (where event.kind = 'clock_in') as first_clock_in,
      max(event.effective_at) filter (where event.kind = 'clock_out') as last_clock_out,
      coalesce(bool_and(
        (event.previous_kind is null and event.kind = 'clock_in')
        or (event.previous_kind = 'clock_in' and event.kind in ('break_start', 'clock_out'))
        or (event.previous_kind = 'break_start' and event.kind = 'break_end')
        or (event.previous_kind = 'break_end' and event.kind in ('break_start', 'clock_out'))
        or (event.previous_kind = 'clock_out' and event.kind = 'clock_in')
      ), false) as valid_sequence,
      coalesce(sum(
        case
          when event.kind in ('clock_in', 'break_end')
            and event.next_kind in ('break_start', 'clock_out')
            and event.next_effective_at > event.effective_at
          then extract(epoch from (event.next_effective_at - event.effective_at)) / 60
          else 0
        end
      ), 0)::integer as paid_minutes,
      coalesce(sum(
        case
          when event.kind = 'break_start'
            and event.next_kind = 'break_end'
            and event.next_effective_at > event.effective_at
          then extract(epoch from (event.next_effective_at - event.effective_at)) / 60
          else 0
        end
      ), 0)::integer as break_minutes,
      coalesce(sum(
        case
          when event.kind = 'clock_out'
            and event.next_kind = 'clock_in'
            and event.next_effective_at > event.effective_at
          then extract(epoch from (event.next_effective_at - event.effective_at)) / 60
          else 0
        end
      ), 0)::integer as unpaid_gap_minutes,
      jsonb_agg(jsonb_build_object(
        'id', event.id,
        'employeeId', event.employee_id,
        'shiftId', event.shift_id,
        'kind', event.kind,
        'recordedAt', event.recorded_at,
        'effectiveAt', event.effective_at,
        'hasApprovedCorrection', event.has_approved_correction,
        'voided', event.voided
      ) order by event.effective_at, event.recorded_at, event.id) as event_timeline
    from sequenced_events event
    group by event.employee_id, event.occurrence_key
  ), segment_summary as materialized (
    select
      segment.employee_id,
      segment.occurrence_key,
      count(*) filter (
        where segment.starts_at is not null
          and segment.ends_at is not null
          and segment.ends_at > segment.starts_at
      )::integer as completed_segment_count
    from (
      select
        event.employee_id,
        event.occurrence_key,
        event.segment_number,
        min(event.effective_at) filter (where event.kind = 'clock_in') as starts_at,
        max(event.effective_at) filter (where event.kind = 'clock_out') as ends_at
      from sequenced_events event
      where event.segment_number > 0
      group by event.employee_id, event.occurrence_key, event.segment_number
    ) segment
    group by segment.employee_id, segment.occurrence_key
  ), occurrence_base as materialized (
    select
      occurrence.*,
      coalesce(segment.completed_segment_count, 0) as completed_segment_count,
      occurrence.valid_sequence
        and occurrence.first_kind = 'clock_in'
        and occurrence.last_kind = 'clock_out' as sequence_complete,
      case
        when occurrence.first_clock_in is not null
          and occurrence.last_clock_out > occurrence.first_clock_in
        then (extract(epoch from (occurrence.last_clock_out - occurrence.first_clock_in)) / 60)::integer
        else 0
      end as gross_minutes
    from occurrence_summary occurrence
    left join segment_summary segment
      on segment.employee_id = occurrence.employee_id
     and segment.occurrence_key = occurrence.occurrence_key
  ), occurrence_fingerprinted as materialized (
    select
      occurrence.*,
      encode(extensions.digest(convert_to(jsonb_build_object(
        'occurrenceKey', occurrence.occurrence_key,
        'employeeId', occurrence.employee_id::text,
        'shiftId', occurrence.shift_id::text,
        'firstClockIn', to_jsonb(occurrence.first_clock_in) #>> '{}',
        'lastClockOut', to_jsonb(occurrence.last_clock_out) #>> '{}',
        'paidMinutes', occurrence.paid_minutes::text,
        'events', occurrence.event_timeline
      )::text, 'UTF8'), 'sha256'), 'hex') as occurrence_fingerprint
    from occurrence_base occurrence
  ), occurrence_scoped as materialized (
    select
      occurrence.*,
      case
        when assignment.assignment_status = 'corrected' then 'corrected'
        else 'derived'
      end as payroll_assignment_status,
      case
        when assignment.assignment_status = 'corrected' then assignment.assigned_week_start
        else null
      end as corrected_week_start
    from occurrence_fingerprinted occurrence
    left join private.payroll_batch_assignments assignment
      on assignment.occurrence_key = occurrence.occurrence_key
     and assignment.occurrence_fingerprint = occurrence.occurrence_fingerprint
     and assignment.assignment_status = 'corrected'
    where occurrence.operational_date between context_from_date and target_through_date + 7 - extract(dow from target_through_date)::int
      or (
        assignment.assignment_status = 'corrected'
        and assignment.assigned_week_start <= target_through_date
        and assignment.assigned_week_start + 6 >= target_from_date
      )
  ), occurrence_rows as materialized (
    select
      occurrence.*,
      jsonb_build_object(
        'firstClockIn', occurrence.first_clock_in,
        'lastClockOut', occurrence.last_clock_out,
        'grossMinutes', occurrence.gross_minutes,
        'paidMinutes', occurrence.paid_minutes,
        'breakMinutes', occurrence.break_minutes,
        'unpaidGapMinutes', occurrence.unpaid_gap_minutes,
        'eventTimeline', occurrence.event_timeline,
        'payrollAssignmentStatus', occurrence.payroll_assignment_status,
        'payrollBatchWeekStartsOn', occurrence.corrected_week_start
      ) as boundary_row
    from occurrence_scoped occurrence
  ), source_rows as materialized (
    select jsonb_agg(o.boundary_row || jsonb_build_object('rowKind','time_event',
      'employeeId',o.employee_id,'payrollOccurrenceKey',o.occurrence_key,
      '_payrollBoundarySlices',private.get_payroll_boundary_minute_slices(
        o.boundary_row,range_starts_at,range_ends_at_exclusive)) order by o.employee_id,o.occurrence_key) as rows
    from occurrence_rows o
  ), occurrence_overtime as materialized (
    select (r.rows->(s.row_number-1)->>'employeeId')::uuid as employee_id,
      r.rows->(s.row_number-1)->>'payrollOccurrenceKey' as occurrence_key,
      sum(s.daily_overtime_slice+s.consecutive_overtime_slice+s.weekly_overtime_slice)::int as overtime_minutes
    from source_rows r cross join lateral private.overtime_worked_v3(r.rows) s
    group by 1,2
  ), selected_occurrence_rollup as materialized (
    select
      occurrence.employee_id,
      sum(occurrence.paid_minutes)::integer as paid_minutes,
      sum(occurrence.break_minutes)::integer as break_minutes,
      sum(occurrence.completed_segment_count)::integer as worked_segment_count,
      sum(coalesce(overtime.overtime_minutes, 0))::integer as overtime_minutes,
      count(*) filter (where not occurrence.sequence_complete)::integer as incomplete_punch_count
    from occurrence_scoped occurrence
    left join occurrence_overtime overtime
      on overtime.employee_id = occurrence.employee_id
     and overtime.occurrence_key = occurrence.occurrence_key
    where occurrence.operational_date between target_from_date and target_through_date
    group by occurrence.employee_id
  ), pending_rollup as materialized (
    select
      event.employee_id,
      count(*)::integer as pending_correction_count
    from public.time_event_corrections correction
    join effective_events event on event.id = correction.time_event_id
    where event.operational_date between target_from_date and target_through_date
      and correction.approved_at is null
      and correction.declined_at is null
    group by event.employee_id
  ), employees_in_scope as (
    select employee_id from selected_occurrence_rollup
    union
    select employee_id from pending_rollup
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'employeeId', scope.employee_id,
    'paidMinutes', coalesce(occurrence.paid_minutes, 0),
    'breakMinutes', coalesce(occurrence.break_minutes, 0),
    'overtimeMinutes', coalesce(occurrence.overtime_minutes, 0),
    'workedSegmentCount', coalesce(occurrence.worked_segment_count, 0),
    'pendingCorrectionCount', coalesce(pending.pending_correction_count, 0),
    'incompletePunchCount', coalesce(occurrence.incomplete_punch_count, 0)
  ) order by scope.employee_id), '[]'::jsonb)
  into rows_payload
  from employees_in_scope scope
  left join selected_occurrence_rollup occurrence
    on occurrence.employee_id = scope.employee_id
  left join pending_rollup pending
    on pending.employee_id = scope.employee_id;

  return jsonb_build_object(
    'serverTimestamp', clock_timestamp(),
    'fromDate', target_from_date,
    'throughDate', target_through_date,
    'operationalTimeZone', operational_time_zone,
    'rows', rows_payload
  );
end
$function$;

CREATE OR REPLACE FUNCTION public.get_timekeeping_review(target_from_date date, target_through_date date)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  rules private.payroll_rules%rowtype;
  payload jsonb;
  context_payload jsonb := '{}'::jsonb;
  corrected_payload jsonb := '{}'::jsonb;
  corrected_rows jsonb := '[]'::jsonb;
  corrected_pending_corrections jsonb := '[]'::jsonb;
  corrected_exception_history jsonb := '[]'::jsonb;
  context_from_date date;
  corrected_operational_date date;
  range_starts_at timestamptz;
  range_ends_at_exclusive timestamptz;
  combined_rows jsonb := '[]'::jsonb;
  working_rows jsonb := '[]'::jsonb;
  final_rows jsonb := '[]'::jsonb;
  pending_corrections jsonb := '[]'::jsonb;
  exception_history jsonb := '[]'::jsonb;
  row_count integer := 0;
  ready_count integer := 0;
  exception_count integer := 0;
  gross_minutes integer := 0;
  paid_minutes integer := 0;
  regular_minutes integer := 0;
  overtime_minutes integer := 0;
  regular_category_minutes integer := 0;
  ep_minutes integer := 0;
  truep_minutes integer := 0;
  unclassified_category_minutes integer := 0;
  time_off_minutes integer := 0;
  salary_default_minutes integer := 0;
  worked_time_paid_minutes integer := 0;
  unique_occurrences integer := 0;
  unresolved_assignments integer := 0;
  allocation_gross_minutes integer := 0;
  allocation_paid_minutes integer := 0;
  allocation_break_minutes integer := 0;
  allocation_unpaid_gap_minutes integer := 0;
  allocation_regular_minutes integer := 0;
  allocation_overtime_minutes integer := 0;
  allocation_regular_category_minutes integer := 0;
  allocation_ep_minutes integer := 0;
  allocation_truep_minutes integer := 0;
  allocation_unclassified_category_minutes integer := 0;
  allocation_count integer := 0;
  allocation_blocked_row_count integer := 0;
  overtime_evidence_verified boolean := false;
  allocations_match boolean := false;
  reconciliation_passed boolean := false;
begin
  if target_from_date is null
    or target_through_date is null
    or target_through_date < target_from_date then
    raise check_violation using message = 'A valid date range is required.';
  end if;

  if target_through_date - target_from_date > 45 then
    raise check_violation using message = 'Time review ranges are limited to 46 days.';
  end if;

  select * into rules from private.payroll_rules where id = true;
  range_starts_at := (target_from_date::timestamp + rules.payroll_week_start_time)
    at time zone rules.time_zone;
  range_ends_at_exclusive := ((target_through_date + 1)::timestamp + rules.payroll_week_start_time)
    at time zone rules.time_zone;

  -- Load prior workweek for full occurrence totals without including carry twice.
  context_from_date := target_from_date - mod(
    extract(dow from target_from_date)::integer - rules.week_starts_on + 7,
    7
  ) - 8;

  corrected_payload := private.get_timekeeping_review_partitioned_sources(
    target_from_date,
    target_through_date,
    context_from_date
  );
  payload := corrected_payload -> 'mainPayload';
  context_payload := corrected_payload -> 'contextPayload';
  corrected_payload := '{}'::jsonb;

  -- A pre-v2 authorized correction remains an explicit whole-occurrence week
  -- override. Pull corrected occurrences whose authorized week intersects this
  -- request even when their operational date is outside the normal prefix.
  for corrected_operational_date in
    select distinct coalesce(
      (assignment.assignment_anchor at time zone rules.time_zone)::date,
      (shift.starts_at at time zone rules.time_zone)::date
    )
    from private.payroll_batch_assignments assignment
    left join public.shifts shift on shift.id = assignment.shift_id
    where assignment.assignment_status = 'corrected'
      and assignment.assigned_week_start <= target_through_date
      and assignment.assigned_week_start + 6 >= target_from_date
      and coalesce(
        (assignment.assignment_anchor at time zone rules.time_zone)::date,
        (shift.starts_at at time zone rules.time_zone)::date
      ) is not null
      and not (
        coalesce(
          (assignment.assignment_anchor at time zone rules.time_zone)::date,
          (shift.starts_at at time zone rules.time_zone)::date
        ) between context_from_date and target_through_date + 7 - extract(dow from target_through_date)::int
      )
  loop
    corrected_payload := private.get_timekeeping_review_pre_payroll_week_allocation(
      corrected_operational_date,
      corrected_operational_date
    );

    select corrected_rows || coalesce(jsonb_agg(item.value), '[]'::jsonb)
    into corrected_rows
    from jsonb_array_elements(coalesce(corrected_payload -> 'rows', '[]'::jsonb)) item(value)
    where item.value ->> 'rowKind' = 'time_event'
      and item.value ->> 'payrollAssignmentStatus' = 'corrected'
      and (item.value ->> 'payrollBatchWeekStartsOn')::date <= target_through_date
      and (item.value ->> 'payrollBatchWeekStartsOn')::date + 6 >= target_from_date;

    corrected_pending_corrections := corrected_pending_corrections
      || coalesce(corrected_payload -> 'pendingCorrections', '[]'::jsonb);
    corrected_exception_history := corrected_exception_history
      || coalesce(corrected_payload -> 'exceptionResolutionHistory', '[]'::jsonb);
  end loop;

  -- Main rows win if a key appears in more than one source. Prefix and
  -- corrected-week context contribute only worked occurrences; salary
  -- defaults remain scoped exactly as before.
  select coalesce(jsonb_agg(source.row_value order by source.source_rank, source.row_number), '[]'::jsonb)
  into combined_rows
  from (
    select
      main.row_value || jsonb_build_object('_payrollRangeSource', 'main') as row_value,
      0::integer as source_rank,
      main.row_number::integer as row_number
    from jsonb_array_elements(coalesce(payload -> 'rows', '[]'::jsonb))
      with ordinality as main(row_value, row_number)

    union all

    select
      context.row_value || jsonb_build_object('_payrollRangeSource', 'context') as row_value,
      1::integer as source_rank,
      context.row_number::integer as row_number
    from jsonb_array_elements(coalesce(context_payload -> 'rows', '[]'::jsonb))
      with ordinality as context(row_value, row_number)
    where context.row_value ->> 'rowKind' = 'time_event'
      and not exists (
        select 1
        from jsonb_array_elements(coalesce(payload -> 'rows', '[]'::jsonb)) main(row_value)
        where nullif(main.row_value ->> 'payrollOccurrenceKey', '') is not null
          and main.row_value ->> 'payrollOccurrenceKey'
            = context.row_value ->> 'payrollOccurrenceKey'
      )

    union all

    select
      corrected.row_value || jsonb_build_object('_payrollRangeSource', 'corrected') as row_value,
      2::integer as source_rank,
      corrected.row_number::integer as row_number
    from jsonb_array_elements(corrected_rows)
      with ordinality as corrected(row_value, row_number)
    where not exists (
        select 1
        from jsonb_array_elements(coalesce(payload -> 'rows', '[]'::jsonb)) main(row_value)
        where nullif(main.row_value ->> 'payrollOccurrenceKey', '') is not null
          and main.row_value ->> 'payrollOccurrenceKey'
            = corrected.row_value ->> 'payrollOccurrenceKey'
      )
      and not exists (
        select 1
        from jsonb_array_elements(coalesce(context_payload -> 'rows', '[]'::jsonb)) context(row_value)
        where nullif(context.row_value ->> 'payrollOccurrenceKey', '') is not null
          and context.row_value ->> 'payrollOccurrenceKey'
            = corrected.row_value ->> 'payrollOccurrenceKey'
      )
  ) source;

  -- Keep full occurrence facts alongside the private minute buckets. These
  -- fields are later retained on the public row even when top-level minutes
  -- are clipped to the requested payroll range.
  select coalesce(jsonb_agg(
    case
      when source.row_value ->> 'rowKind' <> 'time_event' then source.row_value
      else source.row_value || jsonb_build_object(
        '_payrollBoundarySlices', private.get_payroll_boundary_minute_slices(
          source.row_value,
          range_starts_at,
          range_ends_at_exclusive
        ),
        'occurrenceGrossMinutes', coalesce((source.row_value ->> 'grossMinutes')::integer, 0),
        'occurrenceBreakMinutes', coalesce((source.row_value ->> 'breakMinutes')::integer, 0),
        'occurrenceUnpaidGapMinutes', coalesce((source.row_value ->> 'unpaidGapMinutes')::integer, 0),
        'occurrencePaidMinutes', coalesce((source.row_value ->> 'paidMinutes')::integer, 0),
        'occurrenceRegularCategoryMinutes', coalesce((source.row_value ->> 'regularCategoryMinutes')::integer, 0),
        'occurrenceEpMinutes', coalesce((source.row_value ->> 'epMinutes')::integer, 0),
        'occurrenceTruepMinutes', coalesce((source.row_value ->> 'truepMinutes')::integer, 0),
        'occurrenceUnclassifiedCategoryMinutes', coalesce((source.row_value ->> 'unclassifiedCategoryMinutes')::integer, 0)
      )
    end
    order by source.row_number
  ), '[]'::jsonb)
  into working_rows
  from jsonb_array_elements(combined_rows) with ordinality as source(row_value, row_number);

  -- Calculate elapsed work independent of the operational label or view range.
  with row_source as (
    select
      row_item.ordinality::integer as row_number,
      row_item.value as row_value,
      row_item.value ->> 'rowKind' as row_kind,
      row_item.value ->> 'employeeId' as employee_id,
      row_item.value ->> 'payrollOccurrenceKey' as occurrence_key,
      (row_item.value ->> 'operationalDate')::date as operational_date,
      nullif(row_item.value ->> 'firstClockIn', '')::timestamptz as first_clock_in,
      coalesce((row_item.value ->> 'occurrencePaidMinutes')::integer, 0) as occurrence_paid_minutes
    from jsonb_array_elements(working_rows) with ordinality as row_item(value, ordinality)
  ), finalized_slices as materialized (
    select s.*,r.occurrence_key from private.overtime_worked_v3(working_rows) s
      join row_source r using(row_number)
  ), classified_slices as (
    select
      slice.*,
      (slice.daily_overtime_slice + slice.consecutive_overtime_slice + slice.weekly_overtime_slice)::integer as overtime_minutes,
      greatest(
        0,
        slice.paid_minutes - slice.daily_overtime_slice - slice.consecutive_overtime_slice - slice.weekly_overtime_slice
      )::integer as regular_minutes,
      case
        when coalesce((source.row_value ->> 'payrollCategoryResolved')::boolean, false)
          and not coalesce((source.row_value ->> 'mixedPayrollCategories')::boolean, false)
          and source.row_value ->> 'payrollCategory' = 'regular'
        then slice.paid_minutes else 0 end::integer as regular_category_minutes,
      case
        when coalesce((source.row_value ->> 'payrollCategoryResolved')::boolean, false)
          and not coalesce((source.row_value ->> 'mixedPayrollCategories')::boolean, false)
          and source.row_value ->> 'payrollCategory' = 'ep'
        then slice.paid_minutes else 0 end::integer as ep_minutes,
      case
        when coalesce((source.row_value ->> 'payrollCategoryResolved')::boolean, false)
          and not coalesce((source.row_value ->> 'mixedPayrollCategories')::boolean, false)
          and source.row_value ->> 'payrollCategory' = 'truep'
        then slice.paid_minutes else 0 end::integer as truep_minutes,
      case
        when not coalesce((source.row_value ->> 'payrollCategoryResolved')::boolean, false)
          or coalesce((source.row_value ->> 'mixedPayrollCategories')::boolean, false)
        then slice.paid_minutes else 0 end::integer as unclassified_category_minutes
    from finalized_slices slice
    join row_source source on source.row_number = slice.row_number
  ), occurrence_totals as (
    select
      slice.row_number,
      coalesce(sum(slice.regular_minutes), 0)::integer as occurrence_regular_minutes,
      coalesce(sum(slice.overtime_minutes), 0)::integer as occurrence_overtime_minutes
    from classified_slices slice
    group by slice.row_number
  ), in_range_week_totals as (
    select
      slice.row_number,
      slice.occurrence_key,
      slice.week_starts_on,
      slice.week_ends_on,
      min(slice.slice_starts_at) as first_slice_starts_at,
      sum(slice.gross_minutes)::integer as gross_minutes,
      sum(slice.break_minutes)::integer as break_minutes,
      sum(slice.unpaid_gap_minutes)::integer as unpaid_gap_minutes,
      sum(slice.paid_minutes)::integer as paid_minutes,
      sum(slice.regular_minutes)::integer as regular_minutes,
      sum(slice.daily_overtime_slice)::integer as daily_overtime_slice,
      sum(slice.consecutive_overtime_slice)::integer as consecutive_overtime_slice,
      sum(slice.weekly_overtime_slice)::integer as weekly_overtime_slice,
      bool_and(slice.evidence_ok) as verified,
      sum(slice.overtime_minutes)::integer as overtime_minutes,
      sum(slice.regular_category_minutes)::integer as regular_category_minutes,
      sum(slice.ep_minutes)::integer as ep_minutes,
      sum(slice.truep_minutes)::integer as truep_minutes,
      sum(slice.unclassified_category_minutes)::integer as unclassified_category_minutes
    from classified_slices slice
    where slice.in_requested_range
    group by
      slice.row_number,
      slice.occurrence_key,
      slice.week_starts_on,
      slice.week_ends_on
  ), row_allocations as (
    select
      allocation.row_number,
      jsonb_agg(jsonb_build_object(
        'allocationKey', allocation.occurrence_key || '|' || allocation.week_starts_on::text,
        'weekStartsOn', allocation.week_starts_on,
        'weekEndsOn', allocation.week_ends_on,
        'grossMinutes', allocation.gross_minutes,
        'breakMinutes', allocation.break_minutes,
        'unpaidGapMinutes', allocation.unpaid_gap_minutes,
        'paidMinutes', allocation.paid_minutes,
        'regularMinutes', allocation.regular_minutes,
        'dailyOvertimeMinutes', allocation.daily_overtime_slice,
        'consecutiveOvertimeMinutes', allocation.consecutive_overtime_slice,
        'weeklyOvertimeMinutes', allocation.weekly_overtime_slice,
        'overtimeEvidenceVerified', allocation.verified,
        'overtimeMinutes', allocation.overtime_minutes,
        'regularCategoryMinutes', allocation.regular_category_minutes,
        'epMinutes', allocation.ep_minutes,
        'truepMinutes', allocation.truep_minutes,
        'unclassifiedCategoryMinutes', allocation.unclassified_category_minutes
      ) order by allocation.week_starts_on, allocation.first_slice_starts_at) as allocations,
      sum(allocation.gross_minutes)::integer as gross_minutes,
      sum(allocation.break_minutes)::integer as break_minutes,
      sum(allocation.unpaid_gap_minutes)::integer as unpaid_gap_minutes,
      sum(allocation.paid_minutes)::integer as paid_minutes,
      sum(allocation.regular_minutes)::integer as regular_minutes,
      sum(allocation.daily_overtime_slice)::integer as daily_overtime_slice,
      sum(allocation.consecutive_overtime_slice)::integer as consecutive_overtime_slice,
      sum(allocation.weekly_overtime_slice)::integer as weekly_overtime_slice,
      bool_and(allocation.verified) as verified,
      sum(allocation.overtime_minutes)::integer as overtime_minutes,
      sum(allocation.regular_category_minutes)::integer as regular_category_minutes,
      sum(allocation.ep_minutes)::integer as ep_minutes,
      sum(allocation.truep_minutes)::integer as truep_minutes,
      sum(allocation.unclassified_category_minutes)::integer as unclassified_category_minutes
    from in_range_week_totals allocation
    group by allocation.row_number
  ), rebuilt_rows as (
    select
      source.row_number,
      case
        when source.row_kind <> 'time_event' then source.row_value - '_payrollRangeSource'
        when allocation.row_number is null
          and not coalesce((source.row_value ->> 'payrollReady')::boolean, false)
          and (
            source.row_value ->> '_payrollRangeSource' = 'main'
            or (
              source.row_value ->> '_payrollRangeSource' = 'context'
              and source.operational_date in (target_from_date - 1,target_through_date + 1)
              and source.first_clock_in < range_ends_at_exclusive
              and nullif(source.row_value ->> 'lastClockOut', '') is null
            )
          )
        then (
          source.row_value
          - '_payrollRangeSource'
          - '_payrollBoundarySlices'
        ) || jsonb_build_object(
          'occurrenceRegularMinutes', coalesce(
            (source.row_value ->> 'regularMinutes')::integer,
            0
          ),
          'occurrenceOvertimeMinutes', coalesce(
            (source.row_value ->> 'overtimeMinutes')::integer,
            0
          ),
          'grossMinutes', 0,
          'breakMinutes', 0,
          'unpaidGapMinutes', 0,
          'paidMinutes', 0,
          'regularMinutes', 0,
          'dailyOvertimeMinutes', 0, 'consecutiveOvertimeMinutes', 0, 'weeklyOvertimeMinutes', 0,
          'isOvertime', false, 'overtimeEvidenceVerified', false,
          'payrollNotes', (select coalesce(jsonb_agg(note order by i),'[]'::jsonb)
            from jsonb_array_elements_text(source.row_value->'payrollNotes') with ordinality t(note,i)
            where note !~ '^(Daily|Weekly|Consecutive) OT:'),
          'overtimeMinutes', 0,
          'regularCategoryMinutes', 0,
          'epMinutes', 0,
          'truepMinutes', 0,
          'unclassifiedCategoryMinutes', 0,
          'payrollWeekAllocations', '[]'::jsonb,
          'payrollAssignmentExplanation',
            'No completed elapsed-time interval is available for payroll-week allocation.',
          'payrollGroupingPolicy', policy.cross_boundary_grouping_policy,
          'payrollPolicyVersion', policy.payroll_calculation_policy_version,
          'payrollConfigurationVersion', policy.payroll_configuration_version
        )
        when allocation.row_number is null then null
        else (
          source.row_value
          - '_payrollRangeSource'
          - '_payrollBoundarySlices'
        ) || jsonb_build_object(
          'occurrenceRegularMinutes', coalesce(occurrence.occurrence_regular_minutes, 0),
          'occurrenceOvertimeMinutes', coalesce(occurrence.occurrence_overtime_minutes, 0),
          'grossMinutes', allocation.gross_minutes,
          'breakMinutes', allocation.break_minutes,
          'unpaidGapMinutes', allocation.unpaid_gap_minutes,
          'paidMinutes', allocation.paid_minutes,
          'regularMinutes', allocation.regular_minutes,
          'dailyOvertimeMinutes', allocation.daily_overtime_slice,
          'consecutiveOvertimeMinutes', allocation.consecutive_overtime_slice,
          'weeklyOvertimeMinutes', allocation.weekly_overtime_slice,
          'isOvertime', allocation.overtime_minutes>0,
          'overtimeEvidenceVerified', allocation.verified,
          'payrollNotes', (select coalesce(jsonb_agg(note order by i),'[]'::jsonb)
            from jsonb_array_elements_text(source.row_value->'payrollNotes') with ordinality t(note,i)
            where note !~ '^(Daily|Weekly|Consecutive) OT:')
            || to_jsonb(array_remove(array[
              case when allocation.daily_overtime_slice>0 then 'Daily OT: over the workday threshold.' end,
              case when allocation.consecutive_overtime_slice>0 then 'Consecutive OT: continuous work across the day boundary.' end,
              case when allocation.weekly_overtime_slice>0 then 'Weekly OT: additional minutes over the workweek threshold.' end
            ], null)),
          'overtimeMinutes', allocation.overtime_minutes,
          'regularCategoryMinutes', allocation.regular_category_minutes,
          'epMinutes', allocation.ep_minutes,
          'truepMinutes', allocation.truep_minutes,
          'unclassifiedCategoryMinutes', allocation.unclassified_category_minutes,
          'payrollWeekAllocations', allocation.allocations,
          'payrollAssignmentExplanation',
            'Worked minutes are allocated at Sunday 12:00 AM America/Denver without splitting the canonical timekeeping occurrence.',
          'payrollGroupingPolicy', policy.cross_boundary_grouping_policy,
          'payrollPolicyVersion', policy.payroll_calculation_policy_version,
          'payrollConfigurationVersion', policy.payroll_configuration_version
        )
      end as row_value
    from row_source source
    left join row_allocations allocation on allocation.row_number = source.row_number
    left join occurrence_totals occurrence on occurrence.row_number = source.row_number
    cross join (
      select
        rules.cross_boundary_grouping_policy,
        rules.payroll_calculation_policy_version,
        rules.payroll_configuration_version
    ) policy
    where source.row_kind <> 'time_event'
      or allocation.paid_minutes > 0
      or (
        not coalesce((source.row_value ->> 'payrollReady')::boolean, false)
        and (
          source.row_value ->> '_payrollRangeSource' = 'main'
          or (
            source.row_value ->> '_payrollRangeSource' = 'context'
            and source.operational_date in (target_from_date - 1,target_through_date + 1)
            and source.first_clock_in < range_ends_at_exclusive
            and nullif(source.row_value ->> 'lastClockOut', '') is null
          )
        )
      )
  )
  select coalesce(jsonb_agg(rebuilt.row_value order by rebuilt.row_number), '[]'::jsonb)
  into final_rows
  from rebuilt_rows rebuilt
  where rebuilt.row_value is not null;

  -- Keep the main range's pending corrections. Add only prefix corrections that
  -- belong to an event on a returned cross-boundary occurrence.
  select coalesce(jsonb_agg(correction.value order by correction.requested_at, correction.id), '[]'::jsonb)
  into pending_corrections
  from (
    select distinct on (candidate.value ->> 'id')
      candidate.value,
      candidate.value ->> 'requestedAt' as requested_at,
      candidate.value ->> 'id' as id,
      candidate.priority
    from (
      select item.value, 0::integer as priority
      from jsonb_array_elements(coalesce(payload -> 'pendingCorrections', '[]'::jsonb)) item(value)
      union all
      select item.value, 1::integer as priority
      from jsonb_array_elements(coalesce(context_payload -> 'pendingCorrections', '[]'::jsonb)) item(value)
      where exists (
        select 1
        from jsonb_array_elements(final_rows) returned(row_value)
        cross join lateral jsonb_array_elements(
          coalesce(returned.row_value -> 'eventTimeline', '[]'::jsonb)
        ) timeline(event_value)
        where timeline.event_value ->> 'id' = item.value ->> 'timeEventId'
      )
      union all
      select item.value, 2::integer as priority
      from jsonb_array_elements(corrected_pending_corrections) item(value)
      where exists (
        select 1
        from jsonb_array_elements(final_rows) returned(row_value)
        cross join lateral jsonb_array_elements(
          coalesce(returned.row_value -> 'eventTimeline', '[]'::jsonb)
        ) timeline(event_value)
        where timeline.event_value ->> 'id' = item.value ->> 'timeEventId'
      )
    ) candidate
    order by candidate.value ->> 'id', candidate.priority
  ) correction;

  select coalesce(jsonb_agg(history.value order by history.resolved_at, history.id), '[]'::jsonb)
  into exception_history
  from (
    select distinct on (candidate.value ->> 'id')
      candidate.value,
      candidate.value ->> 'resolvedAt' as resolved_at,
      candidate.value ->> 'id' as id,
      candidate.priority
    from (
      select item.value, 0::integer as priority
      from jsonb_array_elements(coalesce(payload -> 'exceptionResolutionHistory', '[]'::jsonb)) item(value)
      union all
      select item.value, 1::integer as priority
      from jsonb_array_elements(coalesce(context_payload -> 'exceptionResolutionHistory', '[]'::jsonb)) item(value)
      where exists (
        select 1
        from jsonb_array_elements(final_rows) returned(row_value)
        where returned.row_value ->> 'rowKind' = 'time_event'
          and returned.row_value ->> 'employeeId' = item.value ->> 'employeeId'
          and returned.row_value ->> 'operationalDate' = item.value ->> 'operationalDate'
          and nullif(returned.row_value ->> 'shiftId', '') is not distinct from
            nullif(item.value ->> 'shiftId', '')
      )
      union all
      select item.value, 2::integer as priority
      from jsonb_array_elements(corrected_exception_history) item(value)
      where exists (
        select 1
        from jsonb_array_elements(final_rows) returned(row_value)
        where returned.row_value ->> 'rowKind' = 'time_event'
          and returned.row_value ->> 'employeeId' = item.value ->> 'employeeId'
          and returned.row_value ->> 'operationalDate' = item.value ->> 'operationalDate'
          and nullif(returned.row_value ->> 'shiftId', '') is not distinct from
            nullif(item.value ->> 'shiftId', '')
      )
    ) candidate
    order by candidate.value ->> 'id', candidate.priority
  ) history;

  select
    count(*)::integer,
    count(*) filter (
      where coalesce((row_item.value ->> 'payrollReady')::boolean, false)
    )::integer,
    count(*) filter (
      where not coalesce((row_item.value ->> 'payrollReady')::boolean, false)
    )::integer,
    coalesce(sum((row_item.value ->> 'grossMinutes')::integer), 0)::integer,
    coalesce(sum((row_item.value ->> 'paidMinutes')::integer), 0)::integer,
    coalesce(sum((row_item.value ->> 'regularMinutes')::integer), 0)::integer,
    coalesce(sum((row_item.value ->> 'overtimeMinutes')::integer), 0)::integer,
    coalesce(sum((row_item.value ->> 'regularCategoryMinutes')::integer), 0)::integer,
    coalesce(sum((row_item.value ->> 'epMinutes')::integer), 0)::integer,
    coalesce(sum((row_item.value ->> 'truepMinutes')::integer), 0)::integer,
    coalesce(sum((row_item.value ->> 'unclassifiedCategoryMinutes')::integer), 0)::integer,
    coalesce(sum((row_item.value ->> 'timeOffMinutes')::integer), 0)::integer,
    coalesce(sum((row_item.value ->> 'salaryDefaultMinutes')::integer), 0)::integer,
    count(distinct nullif(row_item.value ->> 'payrollOccurrenceKey', ''))::integer,
    count(*) filter (
      where row_item.value ->> 'payrollAssignmentStatus' = 'unresolved'
    )::integer
  into
    row_count,
    ready_count,
    exception_count,
    gross_minutes,
    paid_minutes,
    regular_minutes,
    overtime_minutes,
    regular_category_minutes,
    ep_minutes,
    truep_minutes,
    unclassified_category_minutes,
    time_off_minutes,
    salary_default_minutes,
    unique_occurrences,
    unresolved_assignments
  from jsonb_array_elements(final_rows) row_item(value);

  select
    coalesce(sum((row_item.value ->> 'paidMinutes')::integer), 0)::integer,
    count(*) filter (
      where not coalesce((row_item.value ->> 'payrollReady')::boolean, false)
    )::integer
  into worked_time_paid_minutes, allocation_blocked_row_count
  from jsonb_array_elements(final_rows) row_item(value)
  where row_item.value ->> 'rowKind' = 'time_event';

  select
    coalesce(sum((allocation.value ->> 'grossMinutes')::integer), 0)::integer,
    coalesce(sum((allocation.value ->> 'paidMinutes')::integer), 0)::integer,
    coalesce(sum((allocation.value ->> 'breakMinutes')::integer), 0)::integer,
    coalesce(sum((allocation.value ->> 'unpaidGapMinutes')::integer), 0)::integer,
    coalesce(sum((allocation.value ->> 'regularMinutes')::integer), 0)::integer,
    coalesce(sum((allocation.value ->> 'overtimeMinutes')::integer), 0)::integer,
    coalesce(sum((allocation.value ->> 'regularCategoryMinutes')::integer), 0)::integer,
    coalesce(sum((allocation.value ->> 'epMinutes')::integer), 0)::integer,
    coalesce(sum((allocation.value ->> 'truepMinutes')::integer), 0)::integer,
    coalesce(sum((allocation.value ->> 'unclassifiedCategoryMinutes')::integer), 0)::integer,
    count(*)::integer
  into
    allocation_gross_minutes,
    allocation_paid_minutes,
    allocation_break_minutes,
    allocation_unpaid_gap_minutes,
    allocation_regular_minutes,
    allocation_overtime_minutes,
    allocation_regular_category_minutes,
    allocation_ep_minutes,
    allocation_truep_minutes,
    allocation_unclassified_category_minutes,
    allocation_count
  from jsonb_array_elements(final_rows) row_item(value)
  cross join lateral jsonb_array_elements(
    coalesce(row_item.value -> 'payrollWeekAllocations', '[]'::jsonb)
  ) allocation(value);

  allocations_match := not exists (
    select 1
    from jsonb_array_elements(final_rows) row_item(value)
    where row_item.value ->> 'rowKind' = 'time_event'
      and (
        coalesce((row_item.value ->> 'grossMinutes')::integer, 0) is distinct from coalesce((
          select sum((allocation.value ->> 'grossMinutes')::integer)
          from jsonb_array_elements(
            coalesce(row_item.value -> 'payrollWeekAllocations', '[]'::jsonb)
          ) allocation(value)
        ), 0)
        or coalesce((row_item.value ->> 'paidMinutes')::integer, 0) is distinct from coalesce((
          select sum((allocation.value ->> 'paidMinutes')::integer)
          from jsonb_array_elements(
            coalesce(row_item.value -> 'payrollWeekAllocations', '[]'::jsonb)
          ) allocation(value)
        ), 0)
        or coalesce((row_item.value ->> 'breakMinutes')::integer, 0) is distinct from coalesce((
          select sum((allocation.value ->> 'breakMinutes')::integer)
          from jsonb_array_elements(
            coalesce(row_item.value -> 'payrollWeekAllocations', '[]'::jsonb)
          ) allocation(value)
        ), 0)
        or coalesce((row_item.value ->> 'unpaidGapMinutes')::integer, 0) is distinct from coalesce((
          select sum((allocation.value ->> 'unpaidGapMinutes')::integer)
          from jsonb_array_elements(
            coalesce(row_item.value -> 'payrollWeekAllocations', '[]'::jsonb)
          ) allocation(value)
        ), 0)
        or coalesce((row_item.value ->> 'regularMinutes')::integer, 0) is distinct from coalesce((
          select sum((allocation.value ->> 'regularMinutes')::integer)
          from jsonb_array_elements(
            coalesce(row_item.value -> 'payrollWeekAllocations', '[]'::jsonb)
          ) allocation(value)
        ), 0)
        or coalesce((row_item.value ->> 'overtimeMinutes')::integer, 0) is distinct from coalesce((
          select sum((allocation.value ->> 'overtimeMinutes')::integer)
          from jsonb_array_elements(
            coalesce(row_item.value -> 'payrollWeekAllocations', '[]'::jsonb)
          ) allocation(value)
        ), 0)
        or coalesce((row_item.value ->> 'regularCategoryMinutes')::integer, 0) is distinct from coalesce((
          select sum((allocation.value ->> 'regularCategoryMinutes')::integer)
          from jsonb_array_elements(
            coalesce(row_item.value -> 'payrollWeekAllocations', '[]'::jsonb)
          ) allocation(value)
        ), 0)
        or coalesce((row_item.value ->> 'epMinutes')::integer, 0) is distinct from coalesce((
          select sum((allocation.value ->> 'epMinutes')::integer)
          from jsonb_array_elements(
            coalesce(row_item.value -> 'payrollWeekAllocations', '[]'::jsonb)
          ) allocation(value)
        ), 0)
        or coalesce((row_item.value ->> 'truepMinutes')::integer, 0) is distinct from coalesce((
          select sum((allocation.value ->> 'truepMinutes')::integer)
          from jsonb_array_elements(
            coalesce(row_item.value -> 'payrollWeekAllocations', '[]'::jsonb)
          ) allocation(value)
        ), 0)
        or coalesce((row_item.value ->> 'unclassifiedCategoryMinutes')::integer, 0) is distinct from coalesce((
          select sum((allocation.value ->> 'unclassifiedCategoryMinutes')::integer)
          from jsonb_array_elements(
            coalesce(row_item.value -> 'payrollWeekAllocations', '[]'::jsonb)
          ) allocation(value)
        ), 0)
        or coalesce((row_item.value ->> 'regularMinutes')::integer, 0)
          + coalesce((row_item.value ->> 'overtimeMinutes')::integer, 0)
          <> coalesce((row_item.value ->> 'paidMinutes')::integer, 0)
        or coalesce((row_item.value ->> 'regularCategoryMinutes')::integer, 0)
          + coalesce((row_item.value ->> 'epMinutes')::integer, 0)
          + coalesce((row_item.value ->> 'truepMinutes')::integer, 0)
          + coalesce((row_item.value ->> 'unclassifiedCategoryMinutes')::integer, 0)
          <> coalesce((row_item.value ->> 'paidMinutes')::integer, 0)
      )
  );

  select not exists (
    select 1 from jsonb_array_elements(final_rows) r(v)
    left join lateral jsonb_array_elements(v->'payrollWeekAllocations') a(b) on true
    where v->>'rowKind'='time_event'
    and (b is not null or (v->>'paidMinutes')::int<>0 or (v->>'payrollReady')::boolean) and (
      not coalesce((b->>'overtimeEvidenceVerified')::boolean,false)
      or (b->>'paidMinutes')::int is distinct from (b->>'regularMinutes')::int+(b->>'overtimeMinutes')::int
      or (b->>'overtimeMinutes')::int is distinct from
        (b->>'dailyOvertimeMinutes')::int+(b->>'consecutiveOvertimeMinutes')::int+(b->>'weeklyOvertimeMinutes')::int
    )
  ) into overtime_evidence_verified;

  reconciliation_passed := paid_minutes = regular_minutes + overtime_minutes
    and overtime_evidence_verified
    and worked_time_paid_minutes = regular_category_minutes + ep_minutes + truep_minutes
      + unclassified_category_minutes
    and row_count = unique_occurrences
    and unresolved_assignments = 0
    and allocation_paid_minutes = worked_time_paid_minutes
    and allocation_regular_minutes + allocation_overtime_minutes = allocation_paid_minutes
    and allocation_regular_category_minutes + allocation_ep_minutes
      + allocation_truep_minutes + allocation_unclassified_category_minutes
      = allocation_paid_minutes
    and not exists (
      select 1
      from jsonb_array_elements(final_rows) row_item(value)
      where row_item.value ->> 'rowKind' = 'time_event'
        and (
          coalesce((row_item.value ->> 'mixedPayrollCategories')::boolean, false)
          or not coalesce((row_item.value ->> 'payrollCategoryResolved')::boolean, false)
          or coalesce((row_item.value ->> 'unclassifiedCategoryMinutes')::integer, 0) > 0
        )
    )
    and allocations_match;

  return payload || jsonb_build_object(
    'fromDate', target_from_date,
    'throughDate', target_through_date,
    'payrollRules', coalesce(payload -> 'payrollRules', '{}'::jsonb) || jsonb_build_object(
      'crossBoundaryGroupingPolicy', rules.cross_boundary_grouping_policy,
      'payrollPolicyEffectiveFrom', rules.payroll_policy_effective_from,
      'payrollConfigurationVersion', rules.payroll_configuration_version,
      'payrollCalculationPolicyVersion', rules.payroll_calculation_policy_version
    ),
    'summary', coalesce(payload -> 'summary', '{}'::jsonb) || jsonb_build_object(
      'rowCount', row_count,
      'readyCount', ready_count,
      'exceptionCount', exception_count,
      'pendingCorrectionCount', jsonb_array_length(pending_corrections),
      'grossMinutes', gross_minutes,
      'paidMinutes', paid_minutes,
      'regularMinutes', regular_minutes,
      'overtimeMinutes', overtime_minutes,
      'regularCategoryMinutes', regular_category_minutes,
      'epMinutes', ep_minutes,
      'truepMinutes', truep_minutes,
      'unclassifiedCategoryMinutes', unclassified_category_minutes,
      'timeOffMinutes', time_off_minutes,
      'salaryDefaultMinutes', salary_default_minutes
    ),
    'rows', final_rows,
    'pendingCorrections', pending_corrections,
    'exceptionResolutionHistory', exception_history,
    'reconciliation', coalesce(payload -> 'reconciliation', '{}'::jsonb) || jsonb_build_object(
      'overtimeEvidenceVerified', overtime_evidence_verified,
      'overtimePolicyVersion', 'elapsed-work-v3',
      'passed', reconciliation_passed,
      'paidMinutes', paid_minutes,
      'regularMinutes', regular_minutes,
      'overtimeMinutes', overtime_minutes,
      'regularPlusOvertimeMatchesPaid', paid_minutes = regular_minutes + overtime_minutes,
      'regularCategoryMinutes', regular_category_minutes,
      'epMinutes', ep_minutes,
      'truepMinutes', truep_minutes,
      'unclassifiedCategoryMinutes', unclassified_category_minutes,
      'categoryMinutesMatchPaid', worked_time_paid_minutes = regular_category_minutes + ep_minutes
        + truep_minutes + unclassified_category_minutes,
      'payrollWeekAllocationGrossMinutes', allocation_gross_minutes,
      'payrollWeekAllocationPaidMinutes', allocation_paid_minutes,
      'payrollWeekAllocationBreakMinutes', allocation_break_minutes,
      'payrollWeekAllocationUnpaidGapMinutes', allocation_unpaid_gap_minutes,
      'payrollWeekAllocationRegularMinutes', allocation_regular_minutes,
      'payrollWeekAllocationOvertimeMinutes', allocation_overtime_minutes,
      'payrollWeekAllocationRegularCategoryMinutes', allocation_regular_category_minutes,
      'payrollWeekAllocationEpMinutes', allocation_ep_minutes,
      'payrollWeekAllocationTruepMinutes', allocation_truep_minutes,
      'payrollWeekAllocationUnclassifiedCategoryMinutes', allocation_unclassified_category_minutes,
      'payrollWeekAllocationCount', allocation_count,
      'payrollWeekAllocationBlockedRowCount', allocation_blocked_row_count,
      'payrollWeekAllocationsReadyForLock', allocation_blocked_row_count = 0,
      'payrollWeekAllocationsMatchPaid', allocations_match,
      'rowCount', row_count,
      'uniqueOccurrenceCount', unique_occurrences,
      'duplicateOccurrenceCount', greatest(0, row_count - unique_occurrences),
      'unresolvedAssignmentCount', unresolved_assignments,
      'policyVersion', rules.payroll_calculation_policy_version,
      'configurationVersion', rules.payroll_configuration_version
    )
  );
end;
$function$;

CREATE OR REPLACE FUNCTION private.get_timekeeping_review_base(target_from_date date, target_through_date date)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  reviewer_id uuid := private.current_employee_id();
  rules private.payroll_rules%rowtype;
  can_view_team_time boolean := false;
  review_rows jsonb;
  pending_corrections jsonb;
  rows_total integer;
  ready_total integer;
  exception_total integer;
  pending_correction_total integer;
  gross_minutes_total integer;
  paid_minutes_total integer;
  regular_minutes_total integer;
  overtime_minutes_total integer;
  time_off_minutes_total integer;
  salary_default_minutes_total integer;
begin
  if reviewer_id is null then
    raise insufficient_privilege using message = 'An active employee account is required.';
  end if;

  can_view_team_time := public.has_mfa()
    and (
      public.has_effective_permission('time.view')
      or public.has_effective_permission('time.manage')
      or public.has_effective_permission('time.export_payroll')
      or public.has_effective_permission('time.resolve_exceptions')
    );

  if target_from_date is null or target_through_date is null or target_through_date < target_from_date then
    raise check_violation using message = 'A valid date range is required.';
  end if;

  if target_through_date - target_from_date > 45 then
    raise check_violation using message = 'Time review ranges are limited to 46 days.';
  end if;

  select * into rules from private.payroll_rules where id = true;

  with effective_events as materialized (
    select event.*
    from private.get_effective_time_events_bounded(
      null,
      target_from_date::timestamp at time zone rules.time_zone,
      (target_through_date + 1)::timestamp at time zone rules.time_zone
    ) event
    where can_view_team_time or event.employee_id = reviewer_id
  ),
  session_membership as materialized (
    select
      event.id,
      event.employee_id,
      coalesce(sum(case when event.kind = 'clock_out' then 1 else 0 end) over (
        partition by event.employee_id
        order by event.effective_at, event.recorded_at, event.id
        rows between unbounded preceding and 1 preceding
      ), 0)::bigint as session_number
    from effective_events event
    where not event.voided
  ),
  session_candidates as materialized (
    select
      membership.id,
      (array_agg(candidate.id order by candidate.effective_at, candidate.recorded_at, candidate.id)
        filter (where candidate.kind = 'clock_in'))[1] as session_event_id,
      min(candidate.effective_at) filter (where candidate.kind = 'clock_in') as session_started_at
    from session_membership membership
    join effective_events target on target.id = membership.id
    left join session_membership candidate_membership
      on candidate_membership.employee_id = membership.employee_id
     and candidate_membership.session_number = membership.session_number
    left join effective_events candidate
      on candidate.id = candidate_membership.id
     and candidate.kind = 'clock_in'
     and candidate.effective_at <= target.effective_at
     and candidate.effective_at >= target.effective_at - interval '24 hours'
    group by membership.id
  ),
  identified_events as materialized (
    select
      event.*,
      case
        when event.manual_entry_id is not null
          then 'manual:' || event.manual_entry_id::text || ':employee:' || event.employee_id::text
        when event.original_shift_id is not null
          then 'shift:' || event.original_shift_id::text || ':employee:' || event.employee_id::text
        when session.session_event_id is not null
          then 'unscheduled-session:' || session.session_event_id::text || ':employee:' || event.employee_id::text
        else 'unscheduled:' || event.employee_id::text || ':' || (event.effective_at at time zone rules.time_zone)::date::text
      end as group_key,
      coalesce(
        event.manual_clock_in_at,
        event.original_shift_starts_at,
        session.session_started_at,
        event.effective_at
      ) as assignment_anchor
    from effective_events event
    left join session_membership membership on membership.id = event.id
    left join session_candidates session on session.id = event.id
    where not event.voided
  ),
  active_events as materialized (
    select event.*
    from identified_events event
    where (event.assignment_anchor at time zone rules.time_zone)::date between target_from_date and target_through_date
  ),
  sequenced as (
    select
      event.*,
      (event.assignment_anchor at time zone rules.time_zone)::date as operational_date,
      (((event.assignment_anchor at time zone rules.time_zone)::date - extract(dow from (event.assignment_anchor at time zone rules.time_zone)::date)::integer)::date) as week_starts_on,
      (((event.assignment_anchor at time zone rules.time_zone)::date - extract(dow from (event.assignment_anchor at time zone rules.time_zone)::date)::integer + 6)::date) as week_ends_on,
      lag(event.kind) over (
        partition by event.employee_id, event.group_key
        order by event.effective_at, event.recorded_at, event.id
      ) as previous_kind,
      lead(event.kind) over (
        partition by event.employee_id, event.group_key
        order by event.effective_at, event.recorded_at, event.id
      ) as next_kind,
      lead(event.effective_at) over (
        partition by event.employee_id, event.group_key
        order by event.effective_at, event.recorded_at, event.id
      ) as next_effective_at,
      sum(case when event.kind = 'clock_in' then 1 else 0 end) over (
        partition by event.employee_id, event.group_key
        order by event.effective_at, event.recorded_at, event.id
        rows between unbounded preceding and current row
      )::integer as segment_number
    from active_events event
  ),
  grouped as (
    select
      event.employee_id,
      (array_remove(array_agg(event.shift_id order by event.effective_at, event.recorded_at, event.id), null))[1] as shift_id,
      event.group_key,
      min(event.assignment_anchor) as assignment_anchor,
      (array_remove(array_agg(event.location_override_name order by event.effective_at desc, event.recorded_at desc, event.id desc), null))[1] as location_override_name,
      (array_remove(array_agg(event.location_override_time_zone order by event.effective_at desc, event.recorded_at desc, event.id desc), null))[1] as location_override_time_zone,
      min(event.operational_date) as operational_date,
      min(event.week_starts_on) as week_starts_on,
      min(event.week_ends_on) as week_ends_on,
      min(event.effective_at) filter (where event.kind = 'clock_in') as first_clock_in,
      max(event.effective_at) filter (where event.kind = 'clock_out') as last_clock_out,
      count(*)::integer as event_count,
      bool_or(event.shift_id is null) as unscheduled,
      bool_or(event.pending_correction) as has_pending_correction,
      bool_or(
        not (
          (event.previous_kind is null and event.kind = 'clock_in')
          or (event.previous_kind = 'clock_in' and event.kind in ('break_start', 'clock_out'))
          or (event.previous_kind = 'break_start' and event.kind = 'break_end')
          or (event.previous_kind = 'break_end' and event.kind in ('break_start', 'clock_out'))
          or (event.previous_kind = 'clock_out' and event.kind = 'clock_in')
        )
      ) as invalid_sequence,
      (array_agg(event.kind order by event.effective_at, event.recorded_at, event.id))[1] as first_kind,
      (array_agg(event.kind order by event.effective_at desc, event.recorded_at desc, event.id desc))[1] as last_kind,
      coalesce(sum(
        case
          when event.kind in ('clock_in', 'break_end')
            and event.next_kind in ('break_start', 'clock_out')
            and event.next_effective_at > event.effective_at
          then extract(epoch from event.next_effective_at - event.effective_at) / 60
          else 0
        end
      ), 0)::integer as paid_minutes,
      coalesce(sum(
        case
          when event.kind = 'break_start'
            and event.next_kind = 'break_end'
            and event.next_effective_at > event.effective_at
          then extract(epoch from event.next_effective_at - event.effective_at) / 60
          else 0
        end
      ), 0)::integer as break_minutes
    from sequenced event
    group by event.employee_id, event.group_key
),
  occurrence_segment_rows as (
    select
      event.employee_id,
      event.group_key,
      event.segment_number,
      min(event.effective_at) filter (where event.kind = 'clock_in') as starts_at,
      max(event.effective_at) filter (where event.kind = 'clock_out') as ends_at,
      coalesce(sum(case
        when event.kind in ('clock_in', 'break_end')
          and event.next_kind in ('break_start', 'clock_out')
          and event.next_effective_at > event.effective_at
        then extract(epoch from event.next_effective_at - event.effective_at) / 60
        else 0
      end), 0)::integer as paid_minutes,
      coalesce(sum(case
        when event.kind = 'break_start'
          and event.next_kind = 'break_end'
          and event.next_effective_at > event.effective_at
        then extract(epoch from event.next_effective_at - event.effective_at) / 60
        else 0
      end), 0)::integer as break_minutes
    from sequenced event
    where event.segment_number > 0
    group by event.employee_id, event.group_key, event.segment_number
  ),
  occurrence_segments as (
    select
      segment.employee_id,
      segment.group_key,
      jsonb_agg(jsonb_build_object(
        'segmentNumber', segment.segment_number,
        'startsAt', segment.starts_at,
        'endsAt', segment.ends_at,
        'paidMinutes', segment.paid_minutes,
        'breakMinutes', segment.break_minutes
      ) order by segment.segment_number) as segments
    from occurrence_segment_rows segment
    group by segment.employee_id, segment.group_key
  ),
  occurrence_gaps as materialized (
    select
      event.employee_id,
      event.group_key,
      coalesce(sum(extract(epoch from event.next_effective_at - event.effective_at) / 60), 0)::integer as unpaid_gap_minutes,
      jsonb_agg(jsonb_build_object(
        'startsAt', event.effective_at,
        'endsAt', event.next_effective_at,
        'minutes', (extract(epoch from event.next_effective_at - event.effective_at) / 60)::integer
      ) order by event.effective_at) as unpaid_gaps
    from sequenced event
    where event.kind = 'clock_out'
      and event.next_kind = 'clock_in'
      and event.next_effective_at > event.effective_at
    group by event.employee_id, event.group_key
  ),
  occurrence_contexts as (
    select
      event.employee_id,
      event.group_key,
      jsonb_build_object(
        'eventCount', count(*)::integer,
        'segmentCount', count(*) filter (where event.kind = 'clock_in')::integer,
        'validSequence', coalesce(bool_and(
          (event.previous_kind is null and event.kind = 'clock_in')
          or (event.previous_kind = 'clock_in' and event.kind in ('break_start', 'clock_out'))
          or (event.previous_kind = 'break_start' and event.kind = 'break_end')
          or (event.previous_kind = 'break_end' and event.kind in ('break_start', 'clock_out'))
          or (event.previous_kind = 'clock_out' and event.kind = 'clock_in')
        ), false),
        'sequenceComplete', coalesce(bool_and(
          (event.previous_kind is null and event.kind = 'clock_in')
          or (event.previous_kind = 'clock_in' and event.kind in ('break_start', 'clock_out'))
          or (event.previous_kind = 'break_start' and event.kind = 'break_end')
          or (event.previous_kind = 'break_end' and event.kind in ('break_start', 'clock_out'))
          or (event.previous_kind = 'clock_out' and event.kind = 'clock_in')
        ), false)
          and (array_agg(event.kind order by event.effective_at, event.recorded_at, event.id))[1] = 'clock_in'
          and (array_agg(event.kind order by event.effective_at desc, event.recorded_at desc, event.id desc))[1] = 'clock_out',
        'firstClockIn', min(event.effective_at) filter (where event.kind = 'clock_in'),
        'lastClockOut', max(event.effective_at) filter (where event.kind = 'clock_out'),
        'paidMinutes', coalesce(sum(case
          when event.kind in ('clock_in', 'break_end')
            and event.next_kind in ('break_start', 'clock_out')
            and event.next_effective_at > event.effective_at
          then extract(epoch from event.next_effective_at - event.effective_at) / 60
          else 0
        end), 0)::integer,
        'breakMinutes', coalesce(sum(case
          when event.kind = 'break_start'
            and event.next_kind = 'break_end'
            and event.next_effective_at > event.effective_at
          then extract(epoch from event.next_effective_at - event.effective_at) / 60
          else 0
        end), 0)::integer,
        'unpaidGapMinutes', coalesce(gap.unpaid_gap_minutes, 0),
        'hasApprovedCorrection', bool_or(event.has_approved_correction),
        'events', jsonb_agg(jsonb_build_object(
          'id', event.id,
          'employeeId', event.employee_id,
          'shiftId', event.shift_id,
          'kind', event.kind,
          'recordedAt', event.recorded_at,
          'effectiveAt', event.effective_at,
          'hasApprovedCorrection', event.has_approved_correction,
          'voided', false
        ) order by event.effective_at, event.recorded_at, event.id),
        'segments', coalesce(segment.segments, '[]'::jsonb),
        'unpaidGaps', coalesce(gap.unpaid_gaps, '[]'::jsonb),
        'occurrenceFingerprint', encode(extensions.digest(convert_to(jsonb_build_object(
          'employeeId', event.employee_id,
          'shiftId', grouped.shift_id,
          'operationalDate', grouped.operational_date,
          'events', jsonb_agg(jsonb_build_object(
            'id', event.id,
            'kind', event.kind,
            'recordedAt', event.recorded_at,
            'effectiveAt', event.effective_at,
            'shiftId', event.shift_id
          ) order by event.effective_at, event.recorded_at, event.id)
        )::text, 'UTF8'), 'sha256'), 'hex'),
        'occurrenceKey', event.group_key,
        'assignmentAnchor', min(event.assignment_anchor)
      ) as occurrence_context
    from sequenced event
    join grouped
      on grouped.employee_id = event.employee_id
     and grouped.group_key = event.group_key
    left join occurrence_segments segment
      on segment.employee_id = event.employee_id
     and segment.group_key = event.group_key
    left join occurrence_gaps gap
      on gap.employee_id = event.employee_id
     and gap.group_key = event.group_key
    group by event.employee_id, event.group_key, grouped.shift_id, grouped.operational_date,
      segment.segments, gap.unpaid_gap_minutes, gap.unpaid_gaps
  ),
  decorated as (
    select
      'time_event'::text as row_kind,
      grouped.employee_id,
      grouped.shift_id,
      grouped.group_key,
      grouped.operational_date,
      grouped.week_starts_on,
      grouped.week_ends_on,
      employee.username,
      btrim(coalesce(employee.preferred_name, employee.first_name) || ' ' || employee.last_name) as employee_name,
      employee.role,
      employee.employment_type,
      shift.starts_at as scheduled_starts_at,
      shift.ends_at as scheduled_ends_at,
      coalesce(grouped.location_override_time_zone, shift.time_zone, rules.time_zone) as time_zone,
      shift.requires_armed,
      shift.is_overtime,
      post.name as post_name,
      site.name as site_name,
      site.code as site_code,
      schedule_event.name as event_name,
      coalesce(grouped.location_override_name, schedule_event.location_name, site.name, post.name, schedule_event.name, 'Unscheduled Location') as location_name,
      grouped.first_clock_in,
      grouped.last_clock_out,
      grouped.event_count,
      grouped.unscheduled,
      grouped.has_pending_correction,
      grouped.invalid_sequence,
      grouped.first_kind,
      grouped.last_kind,
      grouped.paid_minutes,
      grouped.break_minutes,
      context.occurrence_context,
      case
        when grouped.first_clock_in is not null and grouped.last_clock_out is not null and grouped.last_clock_out > grouped.first_clock_in
        then (extract(epoch from grouped.last_clock_out - grouped.first_clock_in) / 60)::integer
        else 0
      end as gross_minutes,
      0::integer as salary_default_minutes,
      0::integer as time_off_minutes,
      array_remove(array[
        case when grouped.unscheduled then 'unscheduled' end,
        case when grouped.first_kind is distinct from 'clock_in' then 'missing_clock_in' end,
        case when grouped.last_kind is distinct from 'clock_out' then 'missing_clock_out' end,
        case when grouped.invalid_sequence then 'invalid_sequence' end,
        case when grouped.has_pending_correction then 'pending_correction' end,
        case when grouped.paid_minutes = 0 then 'zero_paid_minutes' end
      ], null) as exception_codes,
      array_remove(array[
        case when grouped.unscheduled then 'Unscheduled time requires supervisor review.' end,
        case when grouped.break_minutes > 0 then 'Break minutes are unpaid.' end
      ], null) as payroll_notes
    from grouped
    join occurrence_contexts context
      on context.employee_id = grouped.employee_id
     and context.group_key = grouped.group_key
    join public.employees employee on employee.id = grouped.employee_id
    left join public.shifts shift on shift.id = grouped.shift_id
    left join public.posts post on post.id = shift.post_id
    left join public.sites site on site.id = post.site_id
    left join public.events schedule_event on schedule_event.id = shift.event_id
  ),
  week_span as (
    select generate_series(
      (target_from_date - extract(dow from target_from_date)::integer)::date,
      (target_through_date - extract(dow from target_through_date)::integer)::date,
      interval '7 days'
    )::date as week_starts_on
  ),
  salary_time_off as (
    select
      employee.id as employee_id,
      week_span.week_starts_on,
      least(
        rules.salary_weekly_default_minutes,
        coalesce(sum(
          case
            when request.id is null then 0
            when request.partial_day_start is not null and request.partial_day_end is not null
              then greatest(0, extract(epoch from (request.partial_day_end - request.partial_day_start)) / 60)::integer
            else 480
          end
        ), 0)::integer
      ) as time_off_minutes
    from week_span
    join public.employees employee
      on employee.employment_type = 'salary'
     and employee.status in ('active', 'leave')
     and (can_view_team_time or employee.id = reviewer_id)
    left join public.time_off_requests request
      on request.employee_id = employee.id
     and request.status = 'approved'
     and request.starts_on <= week_span.week_starts_on + 6
     and request.ends_on >= week_span.week_starts_on
    left join lateral generate_series(
      greatest(request.starts_on, week_span.week_starts_on),
      least(request.ends_on, week_span.week_starts_on + 6),
      interval '1 day'
    ) as request_day(day_on) on request.id is not null
    group by employee.id, week_span.week_starts_on
  ),
  salary_rows as (
    select
      'salary_default'::text as row_kind,
      employee.id as employee_id,
      null::uuid as shift_id,
      'salary-default:' || employee.id::text || ':' || week_span.week_starts_on::text as group_key,
      week_span.week_starts_on as operational_date,
      week_span.week_starts_on,
      (week_span.week_starts_on + 6)::date as week_ends_on,
      employee.username,
      btrim(coalesce(employee.preferred_name, employee.first_name) || ' ' || employee.last_name) as employee_name,
      employee.role,
      employee.employment_type,
      null::timestamptz as scheduled_starts_at,
      null::timestamptz as scheduled_ends_at,
      rules.time_zone as time_zone,
      false as requires_armed,
      false as is_overtime,
      null::text as post_name,
      null::text as site_name,
      null::text as site_code,
      null::text as event_name,
      'Salary default'::text as location_name,
      null::timestamptz as first_clock_in,
      null::timestamptz as last_clock_out,
      0::integer as event_count,
      false as unscheduled,
      false as has_pending_correction,
      false as invalid_sequence,
      null::public.time_event_kind as first_kind,
      null::public.time_event_kind as last_kind,
      greatest(0, rules.salary_weekly_default_minutes - case when rules.salary_time_off_reduces_default then coalesce(salary_time_off.time_off_minutes, 0) else 0 end)::integer as paid_minutes,
      0::integer as break_minutes,
      '{}'::jsonb as occurrence_context,
      greatest(0, rules.salary_weekly_default_minutes - case when rules.salary_time_off_reduces_default then coalesce(salary_time_off.time_off_minutes, 0) else 0 end)::integer as gross_minutes,
      rules.salary_weekly_default_minutes as salary_default_minutes,
      case when rules.salary_time_off_reduces_default then coalesce(salary_time_off.time_off_minutes, 0) else 0 end::integer as time_off_minutes,
      '{}'::text[] as exception_codes,
      array_remove(array[
        'Salary payroll default: ' || (rules.salary_weekly_default_minutes / 60.0)::numeric(10, 2)::text || ' hours for the Sunday-Saturday payroll week.',
        case when coalesce(salary_time_off.time_off_minutes, 0) > 0 and rules.salary_time_off_reduces_default
          then 'Approved time off reduced the salary default by ' || (salary_time_off.time_off_minutes / 60.0)::numeric(10, 2)::text || ' hours.'
        end
      ], null) as payroll_notes
    from week_span
    join public.employees employee
      on employee.employment_type = 'salary'
     and employee.status in ('active', 'leave')
     and (can_view_team_time or employee.id = reviewer_id)
    left join salary_time_off
      on salary_time_off.employee_id = employee.id
     and salary_time_off.week_starts_on = week_span.week_starts_on
  ),
  combined as (
    select * from decorated
    union all
    select * from salary_rows
  ),
  readiness as (
    select
      combined.*,
      case
        when combined.row_kind = 'salary_default' then true
        else (
          combined.first_kind = 'clock_in'
          and combined.last_kind = 'clock_out'
          and not combined.invalid_sequence
          and not combined.has_pending_correction
          and combined.paid_minutes > 0
        )
      end as payroll_ready
    from combined
  ),
  daily_allocated as (
    select
      readiness.*,
      coalesce(sum(readiness.paid_minutes) over (
        partition by readiness.employee_id, readiness.operational_date
        order by readiness.operational_date, readiness.first_clock_in nulls last, readiness.group_key
        rows between unbounded preceding and 1 preceding
      ), 0)::integer as prior_day_paid,
      sum(readiness.paid_minutes) over (
        partition by readiness.employee_id, readiness.operational_date
        order by readiness.operational_date, readiness.first_clock_in nulls last, readiness.group_key
        rows between unbounded preceding and current row
      )::integer as cumulative_day_paid
    from readiness
  ),
  daily_overtime as (
    select
      daily_allocated.*,
      case
        when daily_allocated.row_kind = 'salary_default' then 0
        else (
          greatest(0, daily_allocated.cumulative_day_paid - rules.daily_overtime_minutes)
          - greatest(0, daily_allocated.prior_day_paid - rules.daily_overtime_minutes)
        )::integer
      end as daily_overtime_minutes
    from daily_allocated
  ),
  weekly_allocated as (
    select
      daily_overtime.*,
      greatest(0, daily_overtime.paid_minutes - daily_overtime.daily_overtime_minutes)::integer as weekly_candidate_minutes,
      coalesce(sum(greatest(0, daily_overtime.paid_minutes - daily_overtime.daily_overtime_minutes)) over (
        partition by daily_overtime.employee_id, daily_overtime.week_starts_on
        order by daily_overtime.operational_date, daily_overtime.first_clock_in nulls last, daily_overtime.group_key
        rows between unbounded preceding and 1 preceding
      ), 0)::integer as prior_week_candidate,
      sum(greatest(0, daily_overtime.paid_minutes - daily_overtime.daily_overtime_minutes)) over (
        partition by daily_overtime.employee_id, daily_overtime.week_starts_on
        order by daily_overtime.operational_date, daily_overtime.first_clock_in nulls last, daily_overtime.group_key
        rows between unbounded preceding and current row
      )::integer as cumulative_week_candidate
    from daily_overtime
  ),
  final_rows as (
    select
      weekly_allocated.*,
      case
        when weekly_allocated.row_kind = 'salary_default' then 0
        else (
          greatest(0, weekly_allocated.cumulative_week_candidate - rules.weekly_overtime_minutes)
          - greatest(0, weekly_allocated.prior_week_candidate - rules.weekly_overtime_minutes)
        )::integer
      end as weekly_overtime_minutes
    from weekly_allocated
  ),
  output_rows as (
    select
      *,
      case
        when row_kind = 'salary_default' then paid_minutes
        else greatest(0, paid_minutes - daily_overtime_minutes - weekly_overtime_minutes)
      end::integer as regular_minutes,
      case
        when row_kind = 'salary_default' then 0
        else (daily_overtime_minutes + weekly_overtime_minutes)
      end::integer as overtime_minutes,
      array_remove(payroll_notes || array[
        case when daily_overtime_minutes > 0 then 'Daily OT: over 12 paid hours in one day.' end,
        case when weekly_overtime_minutes > 0 then 'Weekly OT: over 40 non-daily-OT paid hours in the Sunday-Saturday payroll week.' end
      ], null) as final_payroll_notes
    from final_rows
  )
  select
    coalesce(jsonb_agg(jsonb_build_object(
      'rowKind', row_kind,
      'employeeId', employee_id,
      'username', username,
      'employeeName', employee_name,
      'role', role,
      'employmentType', employment_type,
      'shiftId', shift_id,
      'operationalDate', operational_date,
      'weekStartsOn', week_starts_on,
      'weekEndsOn', week_ends_on,
      'siteName', site_name,
      'siteCode', site_code,
      'postName', post_name,
      'eventName', event_name,
      'locationName', location_name,
      'scheduledStartsAt', scheduled_starts_at,
      'scheduledEndsAt', scheduled_ends_at,
      'timeZone', coalesce(time_zone, rules.time_zone),
      'firstClockIn', first_clock_in,
      'lastClockOut', last_clock_out,
      'grossMinutes', gross_minutes,
      'breakMinutes', break_minutes,
      'paidMinutes', paid_minutes,
      'regularMinutes', regular_minutes,
      'overtimeMinutes', overtime_minutes,
      'salaryDefaultMinutes', salary_default_minutes,
      'timeOffMinutes', time_off_minutes,
      'eventCount', event_count,
      'eventTimeline', coalesce(occurrence_context -> 'events', '[]'::jsonb),
      'workedSegments', coalesce(occurrence_context -> 'segments', '[]'::jsonb),
      'unpaidGaps', coalesce(occurrence_context -> 'unpaidGaps', '[]'::jsonb),
      'unpaidGapMinutes', coalesce((occurrence_context ->> 'unpaidGapMinutes')::integer, 0),
      'validSequence', coalesce((occurrence_context ->> 'validSequence')::boolean, row_kind = 'salary_default'),
      'sequenceComplete', coalesce((occurrence_context ->> 'sequenceComplete')::boolean, row_kind = 'salary_default'),
      'occurrenceFingerprintSeed', occurrence_context ->> 'occurrenceFingerprint',
      'payrollOccurrenceKeySeed', occurrence_context ->> 'occurrenceKey',
      'payrollAssignmentAnchorSeed', occurrence_context ->> 'assignmentAnchor',
      'requiresArmed', coalesce(requires_armed, false),
      'isOvertime', coalesce(is_overtime, false) or overtime_minutes > 0,
      'payrollReady', payroll_ready,
      'exceptionCodes', to_jsonb(exception_codes),
      'payrollNotes', to_jsonb(final_payroll_notes)
    ) order by week_starts_on, operational_date, employee_name, first_clock_in nulls first, row_kind), '[]'::jsonb),
    count(*)::integer,
    count(*) filter (where payroll_ready)::integer,
    count(*) filter (where not payroll_ready)::integer,
    coalesce(sum(gross_minutes), 0)::integer,
    coalesce(sum(paid_minutes), 0)::integer,
    coalesce(sum(regular_minutes), 0)::integer,
    coalesce(sum(overtime_minutes), 0)::integer,
    coalesce(sum(time_off_minutes), 0)::integer,
    coalesce(sum(salary_default_minutes), 0)::integer
  into
    review_rows,
    rows_total,
    ready_total,
    exception_total,
    gross_minutes_total,
    paid_minutes_total,
    regular_minutes_total,
    overtime_minutes_total,
    time_off_minutes_total,
    salary_default_minutes_total
  from output_rows;

  select coalesce(jsonb_agg(jsonb_build_object(
    'id', correction.id,
    'timeEventId', correction.time_event_id,
    'employeeId', event.employee_id,
    'employeeName', btrim(coalesce(employee.preferred_name, employee.first_name) || ' ' || employee.last_name),
    'username', employee.username,
    'kind', event.kind,
    'recordedAt', event.recorded_at,
    'replacementTime', correction.replacement_time,
    'voided', correction.voided,
    'reason', correction.reason,
    'requestedBy', correction.requested_by,
    'requestedAt', correction.created_at,
    'shiftId', coalesce((
      select shift_override.shift_id
      from public.time_event_shift_overrides shift_override
      where shift_override.time_event_id = event.id
      order by shift_override.created_at desc, shift_override.id desc
      limit 1
    ), event.shift_id)
  ) order by correction.created_at), '[]'::jsonb)
  into pending_corrections
  from public.time_event_corrections correction
  join public.time_events event on event.id = correction.time_event_id
  join public.employees employee on employee.id = event.employee_id
  where correction.approved_at is null
    and correction.declined_at is null
    and (can_view_team_time or event.employee_id = reviewer_id)
    and (event.recorded_at at time zone rules.time_zone)::date between target_from_date and target_through_date;

  pending_correction_total := jsonb_array_length(pending_corrections);

  return jsonb_build_object(
    'serverTimestamp', clock_timestamp(),
    'fromDate', target_from_date,
    'throughDate', target_through_date,
    'operationalTimeZone', rules.time_zone,
    'payrollRules', jsonb_build_object(
      'timeZone', rules.time_zone,
      'weekStartsOn', rules.week_starts_on,
      'weekStartsOnLabel', 'Sunday',
      'payFrequency', rules.pay_frequency,
      'payDateAnchor', rules.pay_date_anchor,
      'dailyOvertimeMinutes', rules.daily_overtime_minutes,
      'weeklyOvertimeMinutes', rules.weekly_overtime_minutes,
      'unpaidBreaks', rules.unpaid_breaks,
      'defaultBreakMinutes', rules.default_break_minutes,
      'salaryWeeklyDefaultMinutes', rules.salary_weekly_default_minutes,
      'salaryTimeOffReducesDefault', rules.salary_time_off_reduces_default
    ),
    'summary', jsonb_build_object(
      'rowCount', rows_total,
      'readyCount', ready_total,
      'exceptionCount', exception_total,
      'pendingCorrectionCount', pending_correction_total,
      'grossMinutes', gross_minutes_total,
      'paidMinutes', paid_minutes_total,
      'regularMinutes', regular_minutes_total,
      'overtimeMinutes', overtime_minutes_total,
      'timeOffMinutes', time_off_minutes_total,
      'salaryDefaultMinutes', salary_default_minutes_total
    ),
    'rows', review_rows,
    'pendingCorrections', pending_corrections
  );
end
$function$;

CREATE OR REPLACE FUNCTION private.get_timekeeping_review_partitioned_sources(target_from_date date, target_through_date date, target_context_from_date date)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  source_payload jsonb;
  suffix jsonb;
  context_end date := target_through_date + 7 - extract(dow from target_through_date)::int;
  main_source_payload jsonb;
  context_source_payload jsonb;
  main_rows jsonb := '[]'::jsonb;
  context_rows jsonb := '[]'::jsonb;
  main_pending_corrections jsonb := '[]'::jsonb;
  context_pending_corrections jsonb := '[]'::jsonb;
  main_exception_history jsonb := '[]'::jsonb;
  context_exception_history jsonb := '[]'::jsonb;
begin
  if target_from_date is null
    or target_through_date is null
    or target_context_from_date is null
    or target_context_from_date > target_from_date
    or target_through_date < target_from_date
  then
    raise check_violation using message = 'A valid time-review source range is required.';
  end if;

  -- Include the remainder of the workweek and next Sunday's early starts.
  -- Keep every underlying call inside the existing 46-day cap.
  if context_end - target_context_from_date > 45 then
    main_source_payload := private.get_timekeeping_review_pre_payroll_week_allocation(
      target_from_date,
      target_through_date
    );
    context_source_payload := private.get_timekeeping_review_pre_payroll_week_allocation(
      target_context_from_date,
      target_from_date - 1
    );
    suffix := private.get_timekeeping_review_pre_payroll_week_allocation(target_through_date+1,context_end);
    context_source_payload := context_source_payload || jsonb_build_object(
      'rows',coalesce(context_source_payload->'rows','[]'::jsonb)||coalesce(suffix->'rows','[]'::jsonb),
      'pendingCorrections',coalesce(context_source_payload->'pendingCorrections','[]'::jsonb)||coalesce(suffix->'pendingCorrections','[]'::jsonb),
      'exceptionResolutionHistory',coalesce(context_source_payload->'exceptionResolutionHistory','[]'::jsonb)||coalesce(suffix->'exceptionResolutionHistory','[]'::jsonb));

    select coalesce(jsonb_agg(item.value order by item.ordinality), '[]'::jsonb)
    into context_rows
    from jsonb_array_elements(coalesce(context_source_payload -> 'rows', '[]'::jsonb))
      with ordinality as item(value, ordinality)
    where item.value ->> 'rowKind' = 'time_event';

    return jsonb_build_object(
      'mainPayload', main_source_payload,
      'contextPayload', context_source_payload || jsonb_build_object(
        'rows', context_rows
      )
    );
  end if;

  source_payload := private.get_timekeeping_review_pre_payroll_week_allocation(
    target_context_from_date,
    context_end
  );

  select coalesce(jsonb_agg(item.value order by item.ordinality), '[]'::jsonb)
  into main_rows
  from jsonb_array_elements(coalesce(source_payload -> 'rows', '[]'::jsonb))
    with ordinality as item(value, ordinality)
  where (
      item.value ->> 'rowKind' = 'salary_default'
      and coalesce(
        nullif(item.value ->> 'weekStartsOn', '')::date,
        nullif(item.value ->> 'operationalDate', '')::date
      ) <= target_through_date
      and coalesce(
        nullif(item.value ->> 'weekEndsOn', '')::date,
        nullif(item.value ->> 'operationalDate', '')::date
      ) >= target_from_date
    )
    or (
      item.value ->> 'rowKind' <> 'salary_default'
      and (item.value ->> 'operationalDate')::date
        between target_from_date and target_through_date
    );

  select coalesce(jsonb_agg(item.value order by item.ordinality), '[]'::jsonb)
  into context_rows
  from jsonb_array_elements(coalesce(source_payload -> 'rows', '[]'::jsonb))
    with ordinality as item(value, ordinality)
  where item.value ->> 'rowKind' = 'time_event'
    and (item.value ->> 'operationalDate')::date not between target_from_date and target_through_date;

  select coalesce(jsonb_agg(item.value order by item.ordinality), '[]'::jsonb)
  into main_pending_corrections
  from jsonb_array_elements(coalesce(source_payload -> 'pendingCorrections', '[]'::jsonb))
    with ordinality as item(value, ordinality)
  where exists (
    select 1
    from jsonb_array_elements(main_rows) returned(row_value)
    cross join lateral jsonb_array_elements(
      coalesce(returned.row_value -> 'eventTimeline', '[]'::jsonb)
    ) timeline(event_value)
    where timeline.event_value ->> 'id' = item.value ->> 'timeEventId'
  );

  select coalesce(jsonb_agg(item.value order by item.ordinality), '[]'::jsonb)
  into context_pending_corrections
  from jsonb_array_elements(coalesce(source_payload -> 'pendingCorrections', '[]'::jsonb))
    with ordinality as item(value, ordinality)
  where exists (
    select 1
    from jsonb_array_elements(context_rows) returned(row_value)
    cross join lateral jsonb_array_elements(
      coalesce(returned.row_value -> 'eventTimeline', '[]'::jsonb)
    ) timeline(event_value)
    where timeline.event_value ->> 'id' = item.value ->> 'timeEventId'
  );

  select coalesce(jsonb_agg(item.value order by item.ordinality), '[]'::jsonb)
  into main_exception_history
  from jsonb_array_elements(coalesce(source_payload -> 'exceptionResolutionHistory', '[]'::jsonb))
    with ordinality as item(value, ordinality)
  where exists (
    select 1
    from jsonb_array_elements(main_rows) returned(row_value)
    where returned.row_value ->> 'rowKind' = 'time_event'
      and returned.row_value ->> 'employeeId' = item.value ->> 'employeeId'
      and returned.row_value ->> 'operationalDate' = item.value ->> 'operationalDate'
      and nullif(returned.row_value ->> 'shiftId', '') is not distinct from
        nullif(item.value ->> 'shiftId', '')
  );

  select coalesce(jsonb_agg(item.value order by item.ordinality), '[]'::jsonb)
  into context_exception_history
  from jsonb_array_elements(coalesce(source_payload -> 'exceptionResolutionHistory', '[]'::jsonb))
    with ordinality as item(value, ordinality)
  where exists (
    select 1
    from jsonb_array_elements(context_rows) returned(row_value)
    where returned.row_value ->> 'rowKind' = 'time_event'
      and returned.row_value ->> 'employeeId' = item.value ->> 'employeeId'
      and returned.row_value ->> 'operationalDate' = item.value ->> 'operationalDate'
      and nullif(returned.row_value ->> 'shiftId', '') is not distinct from
        nullif(item.value ->> 'shiftId', '')
  );

  return jsonb_build_object(
    'mainPayload', source_payload || jsonb_build_object(
      'fromDate', target_from_date,
      'throughDate', target_through_date,
      'rows', main_rows,
      'pendingCorrections', main_pending_corrections,
      'exceptionResolutionHistory', main_exception_history
    ),
    'contextPayload', source_payload || jsonb_build_object(
      'fromDate', target_context_from_date,
      'throughDate', target_from_date - 1,
      'rows', context_rows,
      'pendingCorrections', context_pending_corrections,
      'exceptionResolutionHistory', context_exception_history
    )
  );
end;
$function$;
