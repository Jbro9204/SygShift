begin;
set local lock_timeout = '4s';
set local statement_timeout = '30s';

-- Only a system punch attached to the same, policy-resolved exception may
-- clear this alert automatically. The lifecycle trigger retains the source,
-- reason and null actor. Never relabel a prior decision or close a real gap.
create or replace function private.clear_routine_automatic_clock_out_alert()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.alert_type = 'automatic_clock_out'
    and new.related_record_type = 'timekeeping_operational_exception' and new.active then
    update public.operational_alerts a
    set active = false, cleared_at = clock_timestamp(), cleared_by = null,
        clear_source = 'automatic_resolution',
        cleared_reason = 'Automatic clock-out recorded by the system at the scheduled shift end.'
    from public.timekeeping_operational_exceptions x
    join public.time_events e on e.id = x.source_time_event_id
    where a.id = new.id and a.active and a.cleared_by is null
      and x.id = new.related_record_id and x.exception_code = 'automatic_clock_out'
      and x.resolution_method = 'automatic_policy' and x.status = 'resolved'
      and e.source = 'system' and e.kind = 'clock_out' and e.recorded_at = x.scheduled_end_at
      and e.shift_id = x.shift_id and x.shift_id = a.shift_id
      and e.employee_id = x.employee_id and x.employee_id = a.employee_id;
  end if;
  return new;
end
$$;
revoke all on function private.clear_routine_automatic_clock_out_alert()
  from public, anon, authenticated, service_role;

-- Discovery is indexed by scheduled window and original or explicitly
-- corrected occurrence. A display-only Site/Post label cannot move time.
-- Do not join a prior shift simply because it shares a name or a date.
create function private.daily_attendance_sources(target_shift_id uuid)
returns table(shift_id uuid, employee_id uuid, ambiguous boolean)
language sql stable security invoker set search_path = '' rows 4 as $$
with anchor as materialized (
  select s.*, w.week_starts_on, w.revision
  from public.shifts s join public.schedules w on w.id = s.schedule_id
  where s.id = target_shift_id and s.canceled_at is null and w.status = 'published'
), equivalent as materialized (
  select s.id, s.schedule_id, a.employee_id, s.schedule_id = t.schedule_id as is_current,
    count(*) over (partition by s.schedule_id, a.employee_id) as candidate_count
  from anchor t
  join public.shifts s on s.starts_at = t.starts_at and s.ends_at = t.ends_at
    and s.post_id is not distinct from t.post_id and s.event_id is not distinct from t.event_id
    and s.assignment_type = t.assignment_type and s.requires_armed = t.requires_armed
    and coalesce(s.time_zone,'America/Denver') = coalesce(t.time_zone,'America/Denver')
    and s.canceled_at is null
  join public.schedules w on w.id = s.schedule_id and w.week_starts_on = t.week_starts_on
  join public.shift_assignments a on a.shift_id = s.id
    and a.status in ('assigned','confirmed','completed') and a.canceled_at is null
  where s.schedule_id = t.schedule_id or
    (w.revision < t.revision and w.status in ('archived','superseded')
     and private.timecard_same_assignment(s.id,t.id))
)
-- An exact link still shows unplanned/replacement workers. Only inherited
-- links require a unique active assignment on both sides of the revision.
select id, null::uuid, false from anchor
union all
select distinct prior.id, prior.employee_id, prior.candidate_count <> 1 or current_slot.candidate_count <> 1
from equivalent current_slot
join equivalent prior on prior.employee_id = current_slot.employee_id and not prior.is_current
where current_slot.id = target_shift_id
$$;
revoke all on function private.daily_attendance_sources(uuid) from public, anon, authenticated, service_role;

-- Use the same projection and occurrence override precedence as the punch
-- write guard. The two predicates below are mutually exclusive by design.
create function private.daily_attendance_events(target_shift_id uuid)
returns table(punch private.timekeeping_effective_event_projection, ambiguous boolean)
language sql stable security invoker set search_path = '' rows 8 as $$
  with sources as materialized (
    select * from private.daily_attendance_sources(target_shift_id)
  ), direct as materialized (
    select p as punch, source.ambiguous
    from sources source
    join private.timekeeping_effective_event_projection p
      on (p.explicit_occurrence_shift_id = source.shift_id
        or (p.explicit_occurrence_shift_id is null and p.stored_shift_id = source.shift_id))
      and not p.voided and (source.employee_id is null or p.employee_id = source.employee_id)
  ), needs_session as materialized (
    -- Only resolve a session when a raw break or closing punch lacks a
    -- link. Never assume proximity alone means a punch belongs here.
    select distinct (d.punch).employee_id, s.starts_at, s.ends_at
    from direct d join public.shifts s on s.id=target_shift_id
    where (d.punch).effective_kind='clock_in'
      and exists (
        select 1 from private.timekeeping_effective_event_projection p
        where p.employee_id=(d.punch).employee_id and not p.voided
          and p.stored_shift_id is null and p.explicit_occurrence_shift_id is null
          and p.manual_entry_id is null and p.effective_kind <> 'clock_in'
          and p.effective_at between (d.punch).effective_at and s.ends_at + interval '4 hours'
      )
  )
  select * from direct
  union all
  select p, source.ambiguous
  from needs_session n
  cross join lateral private.get_effective_time_events_bounded(n.employee_id,n.starts_at,n.ends_at) event
  join sources source on source.shift_id=event.original_shift_id
    and (source.employee_id is null or source.employee_id=event.employee_id)
  join private.timekeeping_effective_event_projection p on p.event_id=event.id and not p.voided
    and p.stored_shift_id is null and p.explicit_occurrence_shift_id is null
    and p.manual_entry_id is null and p.effective_kind <> 'clock_in'
$$;
revoke all on function private.daily_attendance_events(uuid) from public, anon, authenticated, service_role;

-- Keep the exact ordered sequence, break, gap, paid-minute and fingerprint
-- calculators. Supply one set of effective events per employee instead of
-- rebuilding their entire history once per assignment. Payroll and historical
-- Accountability keep their own occurrence readers.
do $attendance$
declare
  timeline text := (select prosrc from pg_proc
    where oid = 'private.get_timekeeping_occurrence_context(uuid,uuid,date)'::regprocedure);
  src text := pg_get_functiondef('private.get_attendance_reconciliation_snapshot(uuid)'::regprocedure);
  first_pos integer := strpos(src, 'latest_correction as (');
  last_pos integer := strpos(src, 'actual_rollup as (');
  ordered_pos integer := strpos(timeline, 'ordered_events as (');
begin
  if first_pos = 0 or last_pos <= first_pos or ordered_pos = 0
     or strpos(timeline, 'from scoped_events event') = 0 or strpos(timeline, 'occurrenceFingerprint') = 0
     or strpos(src, 'private.get_timekeeping_occurrence_context(') = 0 then
    raise exception 'Unexpected attendance context. Reconcile the source before applying.';
  end if;
  execute format($ddl$
    create function private.daily_attendance_context(target_employee_id uuid, target_shift_id uuid,
      target_operational_date date, evidence private.timekeeping_effective_event_projection[])
    returns jsonb language sql stable security invoker set search_path = '' as %L
  $ddl$, $scope$
    with scoped_events as (
      select p.event_id as id, p.employee_id,
        coalesce(p.display_shift_override_id,p.explicit_occurrence_shift_id,p.stored_shift_id) as shift_id,
        p.effective_kind as kind, p.recorded_at, p.effective_at, p.has_approved_correction, p.voided
      from unnest(evidence) p where p.employee_id = target_employee_id and not p.voided
    ),
  $scope$ || substr(timeline,ordered_pos));
  execute left(src,first_pos-1) || $new$
actual_employee_ids as materialized (
  select (e.punch).employee_id, array_agg(e.punch) as evidence
  from private.daily_attendance_events(target_shift_id) e
  cross join shift_record s
  where not e.ambiguous
    and (e.punch).effective_at between s.starts_at - interval '4 hours' and s.ends_at + interval '4 hours'
  group by (e.punch).employee_id
),
actual_employee_contexts as materialized (
  select employee.id as employee_id,
    btrim(coalesce(employee.preferred_name, employee.first_name) || ' ' || employee.last_name) as employee_name,
    employee.username,
    private.daily_attendance_context(employee.id, target_shift_id,
      shift_record.operational_date, actual.evidence) as context
  from actual_employee_ids actual
  join public.employees employee on employee.id = actual.employee_id
  cross join shift_record
),
$new$ || substr(src,last_pos);
end
$attendance$;
revoke all on function private.daily_attendance_context(uuid,uuid,date,private.timekeeping_effective_event_projection[])
  from public, anon, authenticated, service_role;

-- Detect ambiguous slots and implausible times without allocating their
-- minutes, silently certifying an uncovered shift or discarding the evidence.
-- Fast and detailed paths share this check, as does the decision writer.
do $group$
declare
  src text := pg_get_functiondef('private.get_attendance_reconciliation_group_snapshot(uuid)'::regprocedure);
  start_at integer := strpos(src, '  select exists (');
  stop_at integer := strpos(src, '  if has_recorded_activity then');
  writer text := pg_get_functiondef('public.resolve_daily_attendance_review(uuid,text,text,text,text)'::regprocedure);
  marker text := '  select decision.action';
begin
  if start_at = 0 or stop_at <= start_at
    or strpos(src,'has_recorded_activity boolean') = 0
    or array_length(string_to_array(writer, marker),1) <> 2 then
    raise exception 'Unexpected attendance grouping or decision writer.';
  end if;
  src := replace(src, 'has_recorded_activity boolean := false;', $vars$has_recorded_activity boolean := false;
  conflicts jsonb;
  result jsonb;$vars$);
  if strpos(src,'conflicts jsonb;') = 0 then raise exception 'Unknown attendance group state.'; end if;
  execute left(src, strpos(src, '  select exists (')-1) || $new$
  , evidence as materialized (
    select e.punch, e.ambiguous or (e.punch).effective_at not between
      a.starts_at - interval '4 hours' and a.ends_at + interval '4 hours' as needs_check
    from member_shifts m cross join anchor_shift a
    cross join lateral private.daily_attendance_events(m.id) e
  )
  select case when exists(select 1 from anchor_shift) then exists(select 1 from evidence)
      or exists(select 1 from member_shifts m join public.attendance_accountability_events a on a.shift_id=m.id)
      or exists(select 1 from member_shifts m join public.call_off_reports c on c.shift_id=m.id)
      or exists(select 1 from member_shifts m join public.time_events e on e.shift_id=m.id)
      or exists(select 1 from member_shifts m join public.time_event_shift_overrides o on o.shift_id=m.id) end,
      (select jsonb_agg(distinct (punch).source_fingerprint order by (punch).source_fingerprint)
       from evidence where needs_check)
  into has_recorded_activity, conflicts;
  if has_recorded_activity is null then return null; end if;
  if conflicts is not null then
    result := private.get_attendance_reconciliation_group_snapshot_detailed(target_shift_id) - 'occurrenceFingerprint';
    result := result || jsonb_build_object('requiresTimeCorrection', true, 'assignmentReviewRequired', true,
      'discrepancyCodes', ((result->'discrepancyCodes') - 'missing_recorded_time' - 'understaffed_or_uncovered'
        - 'incomplete_punch_sequence') || '["incomplete_punch_sequence"]'::jsonb);
    return result || jsonb_build_object('occurrenceFingerprint',
      encode(extensions.digest(convert_to(jsonb_build_array(result,conflicts)::text,'UTF8'),'sha256'),'hex'));
  end if;
$new$ || substr(src, strpos(src, '  if has_recorded_activity then'));
  execute replace(writer, marker, $block$
  if (current_snapshot ->> 'assignmentReviewRequired')::boolean and clean_action <> 'reopened' then
    raise check_violation using message = 'Verify ambiguous assignment or punch times before deciding coverage.';
  end if;
$block$ || marker);
end
$group$;

-- One snapshot per authoritative group; include overnight work that
-- overlaps the date filter, without changing the start-day identity.
do $daily$
declare
  src text := pg_get_functiondef('public.get_daily_attendance_review(date,date,boolean)'::regprocedure);
  old_range text := $r$(shift.starts_at at time zone coalesce(shift.time_zone, 'America/Denver'))::date between target_from_date and target_through_date$r$;
  old_scope text := $s$from canonical_shifts shift
    cross join lateral (
      select private.get_attendance_reconciliation_group_snapshot(shift.id) as value
    ) snapshot$s$;
begin
  src := replace(src,chr(13),'');
  old_scope := replace(old_scope,chr(13),'');
  if strpos(src,'newer_schedule.revision > schedule.revision')=0
    or strpos(src,old_range)=0 or strpos(src,old_scope)=0 or strpos(src,'review_rows as (')=0
    or strpos(src,'decision.shift_id = shift.id')=0 then
    raise exception 'Unexpected daily review scope. Verify the latest published reader.';
  end if;
  src := replace(src, old_range, $range$
        shift.starts_at < ((target_through_date+1)::timestamp at time zone coalesce(shift.time_zone,'America/Denver'))
    and shift.ends_at > (target_from_date::timestamp at time zone coalesce(shift.time_zone,'America/Denver'))$range$);
  src := replace(src, 'review_rows as (', $scope$daily_snapshots as materialized (
    select s.id, private.get_attendance_reconciliation_group_snapshot(s.id) as value
    from canonical_shifts s
  ), review_rows as materialized ($scope$);
  src := replace(src, old_scope, 'from daily_snapshots snapshot');
  execute replace(src, 'decision.shift_id = shift.id','decision.shift_id = snapshot.id');
end
$daily$;

-- Use the installed occurrence identity calculation, substituting the
-- existing bounded payroll reader for its unbounded historical input.
-- The reader expands to session boundaries and retains manual pairs,
-- overrides and cross-midnight clock-outs. Keep original full history for
-- a corrected payroll-week assignment that might come from outside range.
do $bounded$
declare
  f regprocedure := 'private.get_effective_time_events_with_occurrence(uuid)'::regprocedure;
  src text := (select prosrc from pg_proc where oid=f);
  marker text := 'from private.get_effective_time_events(target_employee_id) event';
  team text := pg_get_functiondef('public.get_team_attendance_summary(date,date)'::regprocedure);
  totals text := pg_get_functiondef('public.get_team_attendance_totals(date,date)'::regprocedure);
  reader text := 'from private.get_effective_time_events_with_occurrence(null) event';
  old_count text := 'count(*) filter (where not occurrence.sequence_complete)::integer as incomplete_punch_count';
  old_from text := 'from occurrence_scoped occurrence
    left join occurrence_overtime overtime';
  old_output text := $key$'incompletePunchCount', coalesce(occurrence.incomplete_punch_count, 0)$key$;
begin
  totals := replace(totals,chr(13),'');
  old_from := replace(old_from,chr(13),'');
  if array_length(string_to_array(src,marker),1)<>2
    or array_length(string_to_array(team,reader),1)<>2
    or array_length(string_to_array(totals,reader),1)<>2
    or strpos(totals,old_count)=0 or strpos(totals,old_from)=0 or strpos(totals,old_output)=0
    or strpos(totals,'private.overtime_worked_v3(')=0 then
    raise exception 'Unexpected Team Attendance reader. Reconcile before applying.';
  end if;
  execute format($fn$create function private.attendance_occurrences(
    target_employee_id uuid, lower_bound timestamptz, upper_bound timestamptz)
    returns %s language sql stable security invoker set search_path='' as %L$fn$,
    pg_get_function_result(f), replace(src,marker,
      'from private.get_effective_time_events_bounded(target_employee_id, lower_bound, upper_bound) event'));
  execute replace(team,reader,$scope$from private.attendance_occurrences(null,
      target_from_date::timestamp at time zone operational_time_zone,
      (target_through_date+1)::timestamp at time zone operational_time_zone) event$scope$);
  totals := replace(totals,reader,$scope$from (
      select * from private.attendance_occurrences(null,
        context_from_date::timestamp at time zone operational_time_zone,
        (target_through_date+8-extract(dow from target_through_date)::int)::timestamp at time zone operational_time_zone)
      where not exists(select 1 from corrected_occurrence_keys)
      union all
      select * from private.get_effective_time_events_with_occurrence(null)
      where exists(select 1 from corrected_occurrence_keys)
    ) event$scope$);
  -- Only the current, valid open sequence may be in progress. Exclude it
  -- from the Team error count, never from payroll or the lock safeguards.
  totals := replace(totals,old_from,$scope$from occurrence_scoped occurrence
    left join public.shifts duty on duty.id = (select p.original_shift_id from effective_events p
      where p.id = (occurrence.event_timeline->0->>'id')::uuid)
    cross join lateral (select (
      occurrence.valid_sequence and occurrence.first_kind='clock_in'
      and occurrence.last_kind in ('clock_in','break_start','break_end')
      and occurrence.last_clock_out is null and occurrence.first_clock_in <= statement_timestamp()
      and statement_timestamp() < greatest(occurrence.first_clock_in + interval '14 hours', duty.ends_at + interval '2 hours')
      and (occurrence.event_timeline->-1->>'effectiveAt')::timestamptz <= statement_timestamp()
      and not exists (
        select 1 from private.timekeeping_effective_event_projection p
        where not p.voided and p.employee_id = occurrence.employee_id
          and p.effective_at >= occurrence.first_clock_in
          and not exists(select 1 from jsonb_array_elements(occurrence.event_timeline) ev
            where (ev->>'id')::uuid=p.event_id)
      )
    ) is true as in_progress) live
    left join occurrence_overtime overtime$scope$);
  totals := replace(totals,old_count,$rollup$count(*) filter (
        where not occurrence.sequence_complete and not live.in_progress
      )::integer as incomplete_punch_count,
      (jsonb_agg(jsonb_build_object(
        'clockedInAt',occurrence.first_clock_in,'clockInId',occurrence.event_timeline->0->>'id',
        'operationalDate', occurrence.operational_date,'shiftId',duty.id,
        'scheduledEndsAt',duty.ends_at,'timeZone',coalesce(duty.time_zone,operational_time_zone)
      )) filter (where live.in_progress))->0 as active_shift$rollup$);
  execute replace(totals,old_output,old_output || $key$, 'activeShift', occurrence.active_shift$key$);
end
$bounded$;
revoke all on function private.attendance_occurrences(uuid,timestamptz,timestamptz)
  from public, anon, authenticated, service_role;

notify pgrst, 'reload schema';
commit;
