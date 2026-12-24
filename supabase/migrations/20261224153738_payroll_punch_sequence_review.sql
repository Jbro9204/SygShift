begin;
set local lock_timeout = '4s';
set local statement_timeout = '30s';

-- The bounded, corrected occurrence is the source of the paid minutes. An
-- older lookup by employee and opening timestamp can find a different row
-- (even a voided opening at that instant). Never let that substitute a clean
-- timeline or remove a hard exception from the actual occurrence.
do $anchor$
declare
  src text := pg_get_functiondef('private.get_timekeeping_review_operations_base(date,date)'::regprocedure);
  lookup text := $sql$if nullif(base_row ->> 'firstClockIn','') is not null$sql$;
  fallback text := $sql$    else
      occurrence_context := jsonb_build_object($sql$;
begin
  if array_length(string_to_array(src, lookup), 1) <> 2
    or array_length(string_to_array(src, fallback), 1) <> 2 then
    raise exception 'Unexpected timekeeping occurrence context. Reconcile before applying.';
  end if;
  src := replace(src, lookup, E'occurrence_context := null;\n    ' || lookup);
  execute replace(src, fallback, $sql$    end if;
    if occurrence_context is null
      or jsonb_path_query_array(occurrence_context -> 'events', '$[*].id')
         is distinct from jsonb_path_query_array(base_row -> 'eventTimeline', '$[*].id') then
      occurrence_context := jsonb_build_object($sql$);
end
$anchor$;

-- Read only the already authorized account's bounded, effective timelines.
-- A republish, manual pair, location correction or Sunday boundary can put
-- related evidence on different rows. Check both each row's sequence and
-- the employee's actual order before dropping zero-minute context rows.
-- Keep all original occurrence identities, timelines, amounts and decisions.
create function private.guard_payroll_punch_sequences(
  items jsonb, range_start timestamptz, range_end timestamptz
) returns jsonb language sql stable security invoker set search_path = '' as $guard$
with source as materialized (
  select n, v from jsonb_array_elements(items) with ordinality t(v,n)
), events as (
  select s.n, e.i, s.v ->> 'employeeId' as employee, e.v ->> 'id' as id,
    e.v ->> 'kind' as kind, (e.v ->> 'effectiveAt')::timestamptz as stamp,
    (e.v ->> 'recordedAt')::timestamptz as recorded,
    (s.v ->> 'sequenceComplete')::boolean as complete,
    (s.v ->> 'shiftId')::uuid as shift_id,
    case when e.v ->> 'kind' = 'clock_out' then 0 else 1 end as tie_order
  from source s
  cross join lateral jsonb_array_elements(s.v -> 'eventTimeline') with ordinality e(v,i)
  where s.v ->> 'rowKind' = 'time_event' and not coalesce((e.v ->> 'voided')::boolean, false)
), ordered as (
  select e.*,
    lag(kind) over occurrence as prior_kind, lag(stamp) over occurrence as prior_stamp,
    lag(kind) over person as previous_kind, lag(stamp) over person as previous_stamp,
    lag(shift_id) over person as previous_shift, lag(n) over person as previous_row,
    lag(complete) over person as previous_complete,
    min(stamp) filter (where kind = 'clock_out') over (
      occurrence rows between current row and unbounded following
    ) as next_close
  from events e
  window occurrence as (partition by n order by i),
    person as (partition by employee order by stamp, tie_order, recorded, id, n, i)
), spans as (
  -- A later start can still be inside an earlier session after an intervening
  -- clock-out (A overlaps B, B overlaps C). Follow each row's own close.
  select o.*, max(next_close) filter (where kind = 'clock_in') over (
    partition by employee order by stamp, tie_order, recorded, id, n, i
    rows between unbounded preceding and 1 preceding
  ) as open_until
  from ordered o
), runs as (
  select o.*,
    -- An out and the next in may touch, even when the out was entered later.
    -- Do not bind an old unclosed day to an unrelated later assignment.
    sum(case
      when stamp < open_until or (stamp = open_until and kind = 'clock_out') then 0
      when previous_kind = 'clock_out' and kind = 'clock_in' then 1
      when previous_row <> n and (complete or previous_complete)
        and date_trunc('minute', stamp) <> date_trunc('minute', previous_stamp)
        and not private.timecard_same_assignment(previous_shift, shift_id) then 1
      when stamp > previous_stamp + interval '24 hours'
        and not private.timecard_same_assignment(previous_shift, shift_id) then 1
      else 0 end) over (
        partition by employee order by stamp, tie_order, recorded, id, n, i
        rows unbounded preceding
      ) as run,
    case
      when stamp is null or stamp < prior_stamp then true
      when prior_kind is null then kind <> 'clock_in'
      when prior_kind in ('clock_in','break_end') then kind not in ('break_start','clock_out')
      when prior_kind = 'break_start' then kind <> 'break_end'
      when prior_kind = 'clock_out' then kind <> 'clock_in'
      else true
    end as bad_order
  from spans o
), grouped as (
  select employee, run, array_agg(distinct n) as row_ids, array_agg(id) as event_ids,
    count(*) filter (where kind = 'clock_in') > 1 as extra_start,
    count(*) filter (where kind = 'clock_out') > 1 as extra_end,
    bool_or(bad_order) as invalid,
    min(stamp) < range_end and max(stamp) >= range_start as in_range
  from runs
  group by employee, run
), conflicts as (
  select r.n, array_agg(distinct event_id order by event_id) filter (where event_id is not null) as ids,
    bool_or(g.in_range) as in_range,
    array_remove(array[
      case when bool_or(g.extra_end) then 'duplicate_clock_out' end,
      case when bool_or(g.extra_start) then 'duplicate_clock_in' end,
      case when bool_or(g.extra_start and g.extra_end and cardinality(g.row_ids)>1) then 'overlap' end,
      case when bool_or(g.invalid) then 'invalid_sequence' end
    ], null) as reasons
  from grouped g
  cross join lateral unnest(g.row_ids) r(n)
  cross join lateral unnest(g.event_ids) e(event_id)
  where g.extra_start or g.extra_end or g.invalid
  group by r.n
)
select coalesce(jsonb_agg(case when c.n is null then s.v else
  s.v || jsonb_build_object(
    '_payrollRangeSource', case when c.in_range then 'main' else s.v ->> '_payrollRangeSource' end,
    'payrollReady', false, 'reviewStatus', 'unresolved',
    'validSequence', false, 'sequenceComplete', false,
    'punchConflictReasons', c.reasons,
    'punchConflictEventIds', coalesce(c.ids, '{}'::text[]),
    'exceptionCodes', (coalesce(s.v -> 'exceptionCodes','[]'::jsonb) - 'invalid_sequence')
      || '["invalid_sequence"]'::jsonb,
    'detectedExceptionCodes', (coalesce(s.v -> 'detectedExceptionCodes','[]'::jsonb) - 'invalid_sequence')
      || '["invalid_sequence"]'::jsonb,
    'exceptionDetails', coalesce((
        select jsonb_agg(d order by i) from jsonb_array_elements(s.v -> 'exceptionDetails') with ordinality t(d,i)
        where d ->> 'code' is distinct from 'invalid_sequence'
      ),'[]'::jsonb) || jsonb_build_array(jsonb_build_object(
        'code','invalid_sequence','policy','hard','status','unresolved',
        'fingerprint',encode(extensions.digest(convert_to(jsonb_build_array(
          s.v ->> 'payrollOccurrenceFingerprint', c.ids, c.reasons
        )::text, 'UTF8'),'sha256'),'hex')
      )),
    'payrollNotes', coalesce(s.v -> 'payrollNotes','[]'::jsonb) || jsonb_build_array(case
      when 'overlap' = any(c.reasons) then 'Check overlapping shifts and duplicate clock-ins or clock-outs before locking payroll.'
      when 'duplicate_clock_out' = any(c.reasons) then 'Multiple clock-outs without another clock-in. Verify the correct departure and correct the extra punches.'
      when 'duplicate_clock_in' = any(c.reasons) then 'Multiple clock-ins without a clock-out. Check the previous shift and correct the punches.'
      else 'Check the order of clock-ins, breaks and clock-outs. Correct the punches before locking payroll.'
    end)
  ) end order by s.n),'[]'::jsonb)
from source s left join conflicts c on c.n = s.n
$guard$;
revoke all on function private.guard_payroll_punch_sequences(jsonb,timestamptz,timestamptz)
  from public, anon, authenticated, service_role;

-- The two previews and the official export share this calculation. Keep
-- training isolation before validation, and use the existing non-payable
-- main-row path for conflicts touching the requested window. That path strips
-- the internal range flag and recomputes summaries and allocation readiness.
do $review$
declare
  src text := pg_get_functiondef('private.account_payroll_review(date,date,boolean)'::regprocedure);
  scoped text := 'private.payroll_account_scope(combined_rows,training_only)';
begin
  if array_length(string_to_array(src, scoped), 1) <> 2
    or array_length(string_to_array(src, $sql$source.row_value ->> '_payrollRangeSource' = 'main'$sql$), 1) <> 3 then
    raise exception 'Unexpected payroll account or allocation boundary. Reconcile before applying.';
  end if;
  execute replace(src, scoped, 'private.guard_payroll_punch_sequences(' || scoped ||
    ',range_starts_at,range_ends_at_exclusive)');
end
$review$;

-- Fail before batch creation, after the existing locks and second server
-- review. The underlying writer still performs its own independent checks.
do $export$
declare
  src text := pg_get_functiondef('public.create_payroll_export_batch(date,date,text)'::regprocedure);
  marker text := $sql$  review_payload := public.get_timekeeping_review(target_from_date, target_through_date);

  if exists ($sql$;
begin
  if array_length(string_to_array(src, marker), 1) <> 2
    or position('sygshift.timecard.export' in src) = 0
    or position('private.lock_payroll_category_occurrence' in src) = 0 then
    raise exception 'Unexpected payroll export lock boundary. Reconcile before applying.';
  end if;
  execute replace(src, marker, marker || $sql$
    select 1 from jsonb_array_elements(review_payload -> 'rows') t(v)
    where v ->> 'rowKind' = 'time_event' and (
      v ? 'punchConflictReasons' or v -> 'exceptionCodes' ? 'invalid_sequence'
    )
  ) then
    raise check_violation using message = 'Payroll cannot be locked until conflicting punches are corrected.';
  end if;

  if exists ($sql$);
end
$export$;

commit;
