begin;

set local lock_timeout = '4s';
set local statement_timeout = '30s';

-- An occurrence can keep its identity across publication, but not across two
-- independently staffed slots in the same revision. A label is never an ID.
create function private.timecard_same_assignment(a uuid, b uuid)
returns boolean language sql stable security invoker set search_path = '' as $$
  select a is not null and b is not null and (a = b or exists (
    select 1
    from public.shifts x
    join public.schedules sx on sx.id = x.schedule_id
    join public.shifts y on y.id = b and y.schedule_id <> x.schedule_id
    join public.schedules sy on sy.id = y.schedule_id and sy.week_starts_on = sx.week_starts_on
    where x.id = a
      and x.post_id is not distinct from y.post_id
      and x.event_id is not distinct from y.event_id
      and x.assignment_type = y.assignment_type
      and x.starts_at = y.starts_at and x.ends_at = y.ends_at
  ))
$$;
revoke all on function private.timecard_same_assignment(uuid,uuid) from public,anon,authenticated;

-- The exporter holds the exclusive counterpart. Serialize employee mutations
-- with the existing web clock, then re-read effective state under that lock.
create function private.timecard_write_lock(target_employee_id uuid)
returns void language plpgsql volatile security invoker set search_path = '' as $$
begin
  if target_employee_id is null then
    raise check_violation using message = 'The time record is unavailable. Refresh the timecard.';
  end if;
  perform pg_advisory_xact_lock_shared(hashtextextended('sygshift.timecard.export',0));
  perform pg_advisory_xact_lock(hashtextextended(target_employee_id::text,0));
end
$$;
revoke all on function private.timecard_write_lock(uuid) from public,anon,authenticated;

create function private.timecard_require_unlocked(
  employee uuid, event_id uuid, shift_id uuid, from_at timestamptz, through_at timestamptz
) returns void language plpgsql volatile security invoker set search_path = '' as $$
declare
  occurrence text;
begin
  perform private.timecard_write_lock(employee);
  if from_at is null or through_at is null then
    raise check_violation using message = 'Check both times before saving this punch.';
  end if;
  if shift_id is not null then
    occurrence := 'shift:' || shift_id::text || ':employee:' || employee::text;
  end if;
  if private.payroll_assignment_is_locked(occurrence, employee, shift_id, from_at)
     or exists (
       select 1 from private.payroll_export_rows r
       join private.payroll_export_batches b on b.id = r.batch_id
       where r.employee_id = employee and (
         daterange(b.from_date, b.through_date, '[]') &&
           daterange((least(from_at,through_at) at time zone 'America/Denver')::date,
                     (greatest(from_at,through_at) at time zone 'America/Denver')::date,'[]')
         or private.timecard_same_assignment(r.shift_id, $3)
         or ($2 is not null and r.row_payload->'eventTimeline' @>
             jsonb_build_array(jsonb_build_object('id',$2::text)))
       )
     ) then
    raise check_violation using message = 'Locked payroll covers this time. Ask Payroll to reconcile it before making a change.';
  end if;
end
$$;
revoke all on function private.timecard_require_unlocked(uuid,uuid,uuid,timestamptz,timestamptz) from public,anon,authenticated;

-- Check the indexed effective ledger, never the original kind of an amended
-- punch. Separate sessions can touch at an endpoint. A break does not close a
-- shift. For a pair, also reject enclosing an existing session, or a pair
-- wholly inside one (neither endpoint alone proves there is no overlap).
create function private.timecard_check_punch(
  target_employee uuid, target_shift uuid, target_kind public.time_event_kind,
  target_at timestamptz, excluded uuid[] default '{}', pair_end timestamptz default null
) returns void language plpgsql volatile security invoker set search_path = '' as $$
declare
  previous_boundary record;
  next_boundary record;
begin
  if exists (
    select 1 from private.timekeeping_effective_event_projection p
    where p.employee_id = target_employee and not p.voided
      and not (p.event_id = any(excluded))
      and p.effective_at >= date_trunc('minute',target_at)
      and p.effective_at < date_trunc('minute',coalesce(pair_end,target_at)) + interval '1 minute'
      and (
        (date_trunc('minute',p.effective_at) = date_trunc('minute',target_at) and p.effective_kind = target_kind)
        or (pair_end is not null and (
          (p.effective_at > target_at and p.effective_at < pair_end)
          or (date_trunc('minute',p.effective_at) = date_trunc('minute',pair_end) and p.effective_kind = 'clock_out')
        ))
      )
  ) then
    raise check_violation using message = 'This punch already exists or overlaps other time. Refresh the timecard and correct the existing punch.';
  end if;
  if target_kind not in ('clock_in','clock_out') then return; end if;

  select p.effective_kind as kind, p.effective_at as stamp,
         coalesce(p.explicit_occurrence_shift_id, p.stored_shift_id) as shift_id
    into previous_boundary
  from private.timekeeping_effective_event_projection p
  where p.employee_id = target_employee and not p.voided
    and p.effective_kind in ('clock_in','clock_out')
    and not (p.event_id = any(excluded)) and p.effective_at <= target_at
  order by p.effective_at desc, p.recorded_at desc, p.event_id desc limit 1;

  select p.effective_kind as kind, p.effective_at as stamp,
         coalesce(p.explicit_occurrence_shift_id, p.stored_shift_id) as shift_id
    into next_boundary
  from private.timekeeping_effective_event_projection p
  where p.employee_id = target_employee and not p.voided
    and p.effective_kind in ('clock_in','clock_out')
    and not (p.event_id = any(excluded)) and p.effective_at > target_at
  order by p.effective_at, p.recorded_at, p.event_id limit 1;

  if (previous_boundary.kind = 'clock_in' and target_kind = 'clock_in'
        and (previous_boundary.stamp >= target_at - interval '24 hours'
          or private.timecard_same_assignment(previous_boundary.shift_id,target_shift)
          or next_boundary.kind = 'clock_out'))
    or (next_boundary.kind = 'clock_out' and target_kind = 'clock_out'
        and not coalesce(previous_boundary.stamp = target_at and previous_boundary.kind = 'clock_in'
          and not private.timecard_same_assignment(previous_boundary.shift_id,target_shift),false)
        and (next_boundary.stamp <= coalesce(pair_end,target_at) + interval '24 hours'
          or private.timecard_same_assignment(next_boundary.shift_id,target_shift)))
    or (pair_end is null and next_boundary.kind = 'clock_in' and target_kind = 'clock_in'
        and (private.timecard_same_assignment(next_boundary.shift_id,target_shift)
          or (next_boundary.shift_id is null and target_shift is null
            and next_boundary.stamp < target_at + interval '24 hours')))
    or (pair_end is null and previous_boundary.kind = 'clock_out' and target_kind = 'clock_out'
        and (private.timecard_same_assignment(previous_boundary.shift_id,target_shift)
          or (previous_boundary.shift_id is null and target_shift is null
            and previous_boundary.stamp > target_at - interval '24 hours')))
  then
    raise check_violation using message = 'This would duplicate or overlap existing time. Review the clock-in and clock-out before adding another punch.';
  end if;
end
$$;
revoke all on function private.timecard_check_punch(uuid,uuid,public.time_event_kind,timestamptz,uuid[],timestamptz)
  from public,anon,authenticated;

-- The only eligible missing-start is the corrected employee's specific
-- scheduled occurrence. An automatic close is a different review item:
-- resolving it requires an approved change to that very clock-out.
create function private.timecard_resolve_event(target_event_id uuid, target_actor_id uuid)
returns void language plpgsql volatile security invoker set search_path = '' as $$
declare
  punch private.timekeeping_effective_event_projection;
  linked_shift uuid;
  reason text;
  changed public.timekeeping_operational_exceptions;
begin
  select * into strict punch from private.timekeeping_effective_event_projection where event_id = target_event_id;
  linked_shift := coalesce(punch.explicit_occurrence_shift_id, punch.stored_shift_id);
  if linked_shift is null or punch.voided or punch.effective_kind not in ('clock_in','clock_out') then return; end if;
  reason := case when punch.effective_kind = 'clock_in' then 'A verified clock-in was recorded for this scheduled assignment.'
                 else 'The automatic clock-out was corrected by an authorized reviewer.' end;
  for changed in
    update public.timekeeping_operational_exceptions x
    set status = 'resolved', resolved_by = target_actor_id, resolved_at = clock_timestamp(),
        updated_at = clock_timestamp(), resolution_note = reason,
        resolution_method = case when x.exception_code = 'missing_clock_in' then 'clock_in_received' else 'resolved_adjustment' end
    where x.employee_id = punch.employee_id and x.status = 'unresolved'
      and private.timecard_same_assignment(x.shift_id,linked_shift)
      and punch.effective_at between x.scheduled_start_at - interval '4 hours' and x.scheduled_end_at + interval '4 hours'
      and ((x.exception_code = 'missing_clock_in' and punch.effective_kind = 'clock_in')
        or (x.exception_code = 'automatic_clock_out' and x.source_time_event_id = target_event_id
            and punch.effective_kind = 'clock_out' and punch.has_approved_correction))
    returning x.*
  loop
    insert into public.timekeeping_operational_exception_actions (exception_id,action,reason,actor_id,snapshot)
    values (changed.id, case when changed.exception_code = 'missing_clock_in'
              then 'resolved_clock_in_received' else 'resolved_adjustment' end,
            reason,target_actor_id,to_jsonb(changed) || jsonb_build_object('evidenceEventId',target_event_id));
    update public.operational_alerts a
    set active = false, lifecycle_state = 'resolved', cleared_at = coalesce(a.cleared_at,clock_timestamp()),
        cleared_by = target_actor_id, clear_source = 'automatic_resolution',
        cleared_reason = reason, lifecycle_evaluated_at = clock_timestamp()
    where a.related_record_type = 'timekeeping_operational_exception'
      and a.related_record_id = changed.id and (a.active or a.lifecycle_state <> 'resolved');
  end loop;
end
$$;
revoke all on function private.timecard_resolve_event(uuid,uuid) from public,anon,authenticated;

create function private.timecard_supervisor_insert_guard()
returns trigger language plpgsql volatile security invoker set search_path = '' as $$
begin
  perform private.timecard_require_unlocked(new.employee_id,new.id,new.shift_id,new.recorded_at,new.recorded_at);
  -- A paired entry was validated as a whole, including both endpoints.
  -- Its opening row alone cannot prove that it closes before a later session.
  -- Both caller-keyed RPCs below reserve these server-only key namespaces.
  if new.source = 'supervisor' and new.idempotency_key not like 'manual-pair-%' then
    perform private.timecard_check_punch(new.employee_id,new.shift_id,new.kind,new.recorded_at);
  end if;
  return new;
end
$$;
revoke all on function private.timecard_supervisor_insert_guard() from public,anon,authenticated;

-- Run before the revision lock, using the same ordering as the web clock.
-- Check the payroll window of the paired historical automatic close, too.
-- Normal web punches and unattended clock automation remain untouched.
create trigger time_events_guard_supervisor_insert before insert on public.time_events
  for each row when (new.source = 'supervisor'
    or (new.source = 'system' and new.idempotency_key like 'automatic-clock-out:supervisor:%'))
  execute function private.timecard_supervisor_insert_guard();

create function private.timecard_guard_amendment()
returns trigger language plpgsql volatile security invoker set search_path = '' as $$
declare
  punch private.timekeeping_effective_event_projection;
  linked_shift uuid;
  proposed_kind public.time_event_kind;
  proposed_time timestamptz;
begin
  if new.declined_at is not null then return new; end if;
  perform private.timecard_write_lock((select e.employee_id from public.time_events e where e.id = new.time_event_id));
  select * into strict punch from private.timekeeping_effective_event_projection p where p.event_id = new.time_event_id;
  -- The authoritative direct correction also approves an identical outstanding
  -- request at its exact decision instant. This is one decision, not a replay.
  if tg_op = 'UPDATE' and exists (
    select 1 from public.time_event_corrections c
    where c.time_event_id = new.time_event_id and c.id <> new.id
      and c.approved_at = new.approved_at and c.approved_by = new.approved_by
      and c.decision_note = 'Operations maintenance correction.' and c.voided = new.voided
      and (new.replacement_time is null or new.replacement_time = c.replacement_time)
      and (new.replacement_kind is null or new.replacement_kind = c.replacement_kind)
  ) then return new; end if;

  if punch.voided then
    raise check_violation using message = 'This punch was voided. Refresh the timecard before deciding another request.';
  end if;
  if new.voided and (new.replacement_time is not null or new.replacement_kind is not null) then
    raise check_violation using message = 'Choose either a correction or a void, not both.';
  end if;
  if new.approved_at is null then
    if exists (
      select 1 from public.time_event_corrections c where c.time_event_id = new.time_event_id
        and c.approved_at is null and c.declined_at is null
    ) then
      raise check_violation using message = 'A correction is already pending for this punch. Review that request first.';
    end if;
    return new;
  end if;
  if tg_op = 'UPDATE' and exists (
    select 1 from public.time_event_corrections c where c.time_event_id = new.time_event_id
      and c.id <> new.id and c.approved_at > old.created_at
  ) then
    raise check_violation using message = 'The punch changed after this request was submitted. Refresh the timecard and review the current punch.';
  end if;
  linked_shift := coalesce(punch.explicit_occurrence_shift_id,punch.stored_shift_id);
  proposed_time := coalesce(new.replacement_time,punch.effective_at);
  proposed_kind := coalesce(new.replacement_kind,punch.effective_kind);
  perform private.timecard_require_unlocked(punch.employee_id,punch.event_id,linked_shift,punch.effective_at,proposed_time);
  if not new.voided and linked_shift is not null and not exists (
    select 1 from public.shifts s where s.id = linked_shift
      and proposed_time between s.starts_at - interval '4 hours' and s.ends_at + interval '4 hours'
  ) then
    raise check_violation using message = 'This time is outside the linked shift. Select the correct assignment before changing the punch.';
  end if;
  if not new.voided and (proposed_time,proposed_kind) is distinct from (punch.effective_at,punch.effective_kind) then
    perform private.timecard_check_punch(punch.employee_id,linked_shift,proposed_kind,proposed_time,array[punch.event_id]);
  end if;
  return new;
end
$$;
revoke all on function private.timecard_guard_amendment() from public,anon,authenticated;
create trigger timecard_guard_amendment before insert or update on public.time_event_corrections
  for each row execute function private.timecard_guard_amendment();

create function private.timecard_finish_amendment()
returns trigger language plpgsql volatile security invoker set search_path = '' as $$
begin
  if tg_table_name = 'time_events' then
    perform private.timecard_resolve_event(new.id,new.created_by);
  else
    perform private.timecard_resolve_event(new.time_event_id,new.approved_by);
    -- The existing direct manager routine reviews its matching requests and
    -- reports the counts itself. Other immediate approvals supersede requests.
    if tg_op = 'INSERT' and new.decision_note is distinct from 'Operations maintenance correction.' then
      update public.time_event_corrections c
      set declined_at = new.approved_at, declined_by = new.approved_by,
          decision_note = 'Superseded by an authorized correction to this punch.'
      where c.time_event_id = new.time_event_id and c.approved_at is null and c.declined_at is null;
    end if;
  end if;
  return null;
end
$$;
revoke all on function private.timecard_finish_amendment() from public,anon,authenticated;

-- Must follow zzz_refresh_timekeeping_effective_projection.
create trigger zzzz_timecard_finish_supervisor after insert on public.time_events
  for each row when (new.source = 'supervisor' and new.kind = 'clock_in' and new.shift_id is not null)
  execute function private.timecard_finish_amendment();
create trigger zzzz_timecard_finish_amendment after insert or update on public.time_event_corrections
  for each row when (new.approved_at is not null)
  execute function private.timecard_finish_amendment();

-- A new review must lock the employee before touching any individual pending
-- row. Opposite requests on the same punch then have one serial decision.
create or replace function public.review_time_event_correction(
  target_correction_id uuid, target_approved boolean, target_decision_note text default null
) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare
  reviewer_id uuid := private.timekeeping_require_permission('time.manage');
  employee uuid;
  decision public.time_event_corrections;
  note text := nullif(btrim(coalesce(target_decision_note,'')),'');
begin
  if target_approved is null or (not target_approved and note is null) then
    raise check_violation using message = 'Choose a decision and include a reason for declining.';
  end if;
  select e.employee_id into employee
  from public.time_event_corrections c join public.time_events e on e.id = c.time_event_id
  where c.id = target_correction_id;
  perform private.timecard_write_lock(employee);
  update public.time_event_corrections c
  set approved_by = case when target_approved then reviewer_id end,
      approved_at = case when target_approved then clock_timestamp() end,
      declined_by = case when not target_approved then reviewer_id end,
      declined_at = case when not target_approved then clock_timestamp() end,
      decision_note = note
  where c.id = target_correction_id and c.approved_at is null and c.declined_at is null
  returning c.* into decision;
  if not found then
    raise no_data_found using message = 'The correction is no longer pending review. Refresh the timecard.';
  end if;
  if target_approved then
    update public.time_event_corrections c
    set declined_by = reviewer_id, declined_at = decision.approved_at,
        decision_note = 'Superseded by another approved request on this punch.'
    where c.time_event_id = decision.time_event_id and c.id <> decision.id
      and c.approved_at is null and c.declined_at is null;
  end if;
  return jsonb_build_object(
    'id',decision.id,'timeEventId',decision.time_event_id,'approved',target_approved,
    'approvedAt',decision.approved_at,'declinedAt',decision.declined_at,'decisionNote',decision.decision_note
  );
end
$$;
revoke all on function public.review_time_event_correction(uuid,boolean,text) from public,anon;
grant execute on function public.review_time_event_correction(uuid,boolean,text) to authenticated;

create function public.supervisor_correct_time_event_checked(
  target_time_event_id uuid, target_replacement_time timestamptz,
  target_replacement_kind public.time_event_kind, target_voided boolean, target_reason text,
  target_expected_time timestamptz, target_expected_kind public.time_event_kind
) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
begin
  if private.current_employee_id() is null or public.has_mfa() is not true
    or public.has_any_effective_permission(array['time.manage','time.manual_entry.edit']) is not true then
    raise insufficient_privilege using message = 'Time correction permission with MFA is required to maintain employee time.';
  end if;
  perform private.timecard_write_lock((select e.employee_id from public.time_events e where e.id = target_time_event_id));
  if not exists (
    select 1 from private.timekeeping_effective_event_projection p
    where p.event_id = target_time_event_id and not p.voided
      and p.effective_at = target_expected_time and p.effective_kind = target_expected_kind
  ) then
    raise check_violation using message = 'This punch changed. Refresh the timecard before correcting it.';
  end if;
  return public.supervisor_correct_time_event_details(target_time_event_id,target_replacement_time,
    target_replacement_kind,target_voided,target_reason);
end
$$;
revoke all on function public.supervisor_correct_time_event_checked(uuid,timestamptz,public.time_event_kind,boolean,text,timestamptz,public.time_event_kind)
  from public,anon,service_role;
grant execute on function public.supervisor_correct_time_event_checked(uuid,timestamptz,public.time_event_kind,boolean,text,timestamptz,public.time_event_kind)
  to authenticated;

-- Insert preconditions into the installed RPCs instead of replacing their
-- access rules, warning policy, audit payloads or automatic close receipts.
-- Refuse drift: every anchor below must exist exactly once.
do $integrity$
declare
  patch record;
  before_definition text;
begin
  for patch in select * from (values
    ('public.supervisor_record_time_event(uuid,public.time_event_kind,timestamptz,uuid,text,text)'::regprocedure,
      $find$  select * into target_employee$find$,
      $put$  perform private.timecard_write_lock(target_employee_id);
  if safe_key like 'manual-pair-%' or safe_key like 'timecard-restore:%' or exists (
    select 1 from public.time_events e where e.idempotency_key = safe_key
    and (e.employee_id is distinct from target_employee_id or e.created_by is distinct from actor_id
      or e.source <> 'supervisor' or e.shift_id is distinct from target_shift_id
      or e.kind <> target_kind or e.recorded_at <> target_effective_at
      or exists (select 1 from private.timekeeping_effective_event_projection p
        where p.event_id = e.id and (p.voided or p.has_approved_correction or p.explicit_occurrence_shift_id is not null)))
  ) then
    raise check_violation using message = 'This save belongs to a different punch. Refresh the timecard.';
  end if;
  select * into target_employee$put$),
    ('public.supervisor_record_time_event_with_location(uuid,public.time_event_kind,timestamptz,uuid,text,text,text,text)'::regprocedure,
      $find$  select employee.* into target_employee$find$,
      $put$  perform private.timecard_write_lock(target_employee_id);
  if safe_key like 'manual-pair-%' or safe_key like 'timecard-restore:%' or exists (
    select 1 from public.time_events e where e.idempotency_key = safe_key
    and (e.employee_id is distinct from target_employee_id or e.created_by is distinct from actor_id
      or e.source <> 'supervisor' or e.shift_id is distinct from target_shift_id
      or e.kind <> target_kind or e.recorded_at <> target_effective_at
      or exists (select 1 from private.timekeeping_effective_event_projection p
        where p.event_id = e.id and (p.voided or p.has_approved_correction or p.explicit_occurrence_shift_id is not null))
      or (e.shift_id is null and not exists (
        select 1 from public.time_event_location_overrides l
        where l.time_event_id = e.id and l.location_name = clean_location and l.time_zone = clean_time_zone
      )))
  ) then
    raise check_violation using message = 'This save belongs to a different punch. Refresh the timecard.';
  end if;
  select employee.* into target_employee$put$),
    ('public.supervisor_record_time_event_with_location(uuid,public.time_event_kind,timestamptz,uuid,text,text,text,text)'::regprocedure,
      $find$    and target_effective_at <= target_shift.ends_at$find$,
      $put$    and existing_event.id is null
    and target_effective_at <= target_shift.ends_at$put$),
    ('public.supervisor_record_time_event_with_location(uuid,public.time_event_kind,timestamptz,uuid,text,text,text,text)'::regprocedure,
      $find$        and later_event.shift_id = target_shift_id$find$,
      $put$        and private.timecard_same_assignment(coalesce((
          select p.explicit_occurrence_shift_id from private.timekeeping_effective_event_projection p
          where p.event_id = later_event.id
        ),later_event.shift_id),target_shift_id)$put$),
    ('public.supervisor_record_time_event_with_location(uuid,public.time_event_kind,timestamptz,uuid,text,text,text,text)'::regprocedure,
      $find$        and effective.effective_at <= target_shift.ends_at + interval '4 hours'
    ) then
    insert into public.time_events ($find$,
      $put$        and effective.effective_at <= target_shift.ends_at + interval '4 hours'
    ) then
    if exists (
      select 1 from private.timekeeping_effective_event_projection p
      where p.employee_id = target_employee_id and p.event_id <> inserted_event.id and not p.voided
        and p.effective_kind in ('clock_in','clock_out')
        and p.effective_at > target_effective_at and p.effective_at < target_shift.ends_at
    ) then
      raise check_violation using message = 'The scheduled automatic close would overlap existing time. Review both shifts before saving.';
    end if;
    insert into public.time_events ($put$),
    ('public.supervisor_correct_time_event_details(uuid,timestamptz,public.time_event_kind,boolean,text)'::regprocedure,
      $find$  select * into target_event$find$,
      $put$  perform private.timecard_write_lock((select e.employee_id from public.time_events e where e.id = target_time_event_id));
  select * into target_event$put$),
    ('public.create_manual_time_entry(uuid,date,timestamptz,timestamptz,uuid,uuid,text,text,uuid,boolean)'::regprocedure,
      $find$  perform pg_advisory_xact_lock(hashtext('manual-time-entry:' || target_employee_id::text));$find$,
      $put$  perform private.timecard_write_lock(target_employee_id);
  perform pg_advisory_xact_lock(hashtext('manual-time-entry:' || target_employee_id::text));$put$),
    ('public.create_manual_time_entry(uuid,date,timestamptz,timestamptz,uuid,uuid,text,text,uuid,boolean)'::regprocedure,
      $find$  select exists ($find$,
      $put$  perform private.timecard_require_unlocked(target_employee_id,null,target_shift_id,target_clock_in_at,target_clock_out_at);
  perform private.timecard_check_punch(target_employee_id,target_shift_id,'clock_in',target_clock_in_at,'{}',target_clock_out_at);
  if target_shift_id is not null and (target_clock_in_at < selected_shift.starts_at - interval '4 hours'
    or target_clock_out_at > selected_shift.ends_at + interval '4 hours') then
    raise check_violation using message = 'This time is outside the linked shift. Select the correct assignment before saving the pair.';
  end if;
  if target_exception_id is not null then
    perform 1 from public.timekeeping_operational_exceptions x
    where x.id = target_exception_id and x.employee_id = target_employee_id and x.status = 'unresolved'
      and x.exception_code = 'missing_clock_in' and private.timecard_same_assignment(x.shift_id,target_shift_id)
      and target_clock_in_at between x.scheduled_start_at - interval '4 hours' and x.scheduled_end_at + interval '4 hours'
    for update;
    if not found then
      raise check_violation using message = 'Choose the open missing clock-in for this employee and shift. Refresh the exception list.';
    end if;
  end if;
  select exists ($put$),
    ('public.edit_manual_time_entry(uuid,timestamptz,timestamptz,uuid,uuid,text,text,boolean)'::regprocedure,
      $find$  before_values := to_jsonb(entry);$find$,
      $put$  if target_shift_id is distinct from entry.shift_id then
    raise check_violation using message = 'Keep the original linked shift when editing a manual pair. Ask Payroll to review a move to another assignment.';
  end if;
  perform private.timecard_require_unlocked(entry.employee_id,entry.clock_in_event_id,entry.shift_id,entry.clock_in_at,entry.clock_out_at);
  perform private.timecard_require_unlocked(entry.employee_id,entry.clock_out_event_id,target_shift_id,target_clock_in_at,target_clock_out_at);
  perform private.timecard_check_punch(entry.employee_id,target_shift_id,'clock_in',target_clock_in_at,
    array[entry.clock_in_event_id,entry.clock_out_event_id],target_clock_out_at);
  if not exists (
    select 1 from private.timekeeping_effective_event_projection i
    join private.timekeeping_effective_event_projection o on o.event_id = entry.clock_out_event_id
    where i.event_id = entry.clock_in_event_id and not i.voided and not o.voided
      and i.effective_kind = 'clock_in' and o.effective_kind = 'clock_out'
      and i.effective_at = entry.clock_in_at and o.effective_at = entry.clock_out_at
  ) then
    raise check_violation using message = 'The original punches have changed. Review the current timecard before editing this pair.';
  end if;
  before_values := to_jsonb(entry);$put$)
  ) as edits(signature,anchor,replacement)
  loop
    before_definition := pg_get_functiondef(patch.signature);
    if (length(before_definition) - length(replace(before_definition,patch.anchor,''))) <> length(patch.anchor) then
      raise exception 'Timecard integrity: unexpected RPC definition for %',patch.signature;
    end if;
    execute replace(before_definition,patch.anchor,patch.replacement);
  end loop;
end
$integrity$;

-- Preserve the original lock and revision safeguard for the web clock.
-- Explicitly moved punches belong to their destination, not both shifts.
create or replace function private.prevent_duplicate_revision_clock_in()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.kind <> 'clock_in' or new.shift_id is null then return new; end if;
  perform pg_advisory_xact_lock(hashtextextended('revision-time-entry:' || new.employee_id::text, 0));
  if exists (
    select 1 from private.timekeeping_effective_event_projection p
    join public.time_events existing on existing.id = p.event_id
    where p.employee_id = new.employee_id and p.effective_kind = 'clock_in' and not p.voided
      and existing.idempotency_key is distinct from new.idempotency_key
      and coalesce(p.explicit_occurrence_shift_id,p.stored_shift_id) <> new.shift_id
      and private.timecard_same_assignment(coalesce(p.explicit_occurrence_shift_id,p.stored_shift_id),new.shift_id)
  ) then
    raise check_violation using message = 'This shift already has a clock-in on an earlier schedule revision. Open the existing timecard and correct that punch; do not add a second paid shift.';
  end if;
  return new;
end
$$;

do $supervisor_links$
declare
  signature constant regprocedure := 'public.supervisor_record_time_event_with_location(uuid,public.time_event_kind,timestamptz,uuid,text,text,text,text)'::regprocedure;
  src text := pg_get_functiondef(signature);
  anchor text := 'cross join lateral private.current_effective_time_event(event.id) effective';
  predicate text := 'and event.shift_id = target_shift_id';
begin
  if array_length(string_to_array(src,anchor),1) <> 5 or array_length(string_to_array(src,predicate),1) <> 5 then
    raise exception 'Unexpected supervisor punch lookup shape.';
  end if;
  src := replace(src,anchor,'join private.timekeeping_effective_event_projection effective on effective.event_id = event.id');
  src := replace(src,predicate,'and private.timecard_same_assignment(coalesce(effective.explicit_occurrence_shift_id,effective.stored_shift_id),target_shift_id)');
  execute src;
end
$supervisor_links$;

-- Keep the existing bounded job, call-off rules, service-only privileges,
-- audit and idempotency receipts. Read the indexed effective ledger instead
-- of the immutable kind/shift. Only an explicit occurrence override can move
-- evidence. The opening owns its automatic close even after republication.
do $effective_automation$
declare
  signature constant regprocedure := 'public.service_run_timekeeping_automation(uuid)'::regprocedure;
  src text := pg_get_functiondef(signature);
  original_metadata jsonb;
begin
  if md5(rtrim(src,E'\n\r\t ')) <> '7f8db4a2f740df5f81467150fb4cf96a' then
    raise exception 'Unexpected scheduled timekeeping definition. Verify the installed job before changing it.';
  end if;
  select to_jsonb(p) - 'prosrc' into strict original_metadata from pg_proc p where p.oid = signature;
  src := replace(src,$old$      select event.id, event.kind, effective.effective_at
      from public.time_events event
      cross join lateral private.current_effective_time_event(event.id) effective
      where event.employee_id = assignment.employee_id
        and event.shift_id = shift.id
        and not effective.voided
      order by effective.effective_at desc, event.recorded_at desc, event.id desc$old$,
    $new$      select event.event_id as id, event.effective_kind as kind, event.effective_at
      from private.timekeeping_effective_event_projection event
      where event.employee_id = assignment.employee_id
        and (event.explicit_occurrence_shift_id = shift.id
          or (event.explicit_occurrence_shift_id is null and event.stored_shift_id = shift.id))
        and not event.voided
      order by event.effective_at desc, event.recorded_at desc, event.event_id desc$new$);
  src := replace(src,$old$      from public.time_events existing
      cross join lateral private.current_effective_time_event(existing.id) effective
      where existing.employee_id = candidate.employee_id
        and existing.shift_id = candidate.shift_id
        and existing.kind = 'clock_out'
        and not effective.voided
        and effective.effective_at >= candidate.latest_effective_at$old$,
    $new$      from private.timekeeping_effective_event_projection existing
      where existing.employee_id = candidate.employee_id
        and existing.effective_kind = 'clock_out' and not existing.voided
        and existing.effective_at >= candidate.latest_effective_at
        and private.timecard_same_assignment(coalesce(existing.explicit_occurrence_shift_id,
          existing.stored_shift_id),candidate.shift_id)$new$);
  -- Both the no-show detector and the outstanding-exception resolver retain
  -- the indexed exact-or-equivalent occurrence joins of the bounded job.
  src := replace(src,'join public.time_events event','join private.timekeeping_effective_event_projection event');
  src := replace(src,$old$and event.shift_id = occurrence_shift.id$old$,
    $new$and (event.explicit_occurrence_shift_id = occurrence_shift.id
           or (event.explicit_occurrence_shift_id is null and event.stored_shift_id = occurrence_shift.id))$new$);
  src := replace(src,'cross join lateral private.current_effective_time_event(event.id) effective','');
  src := replace(src,'private.current_effective_time_event_kind(event.id) = ''clock_in''','event.effective_kind = ''clock_in''');
  src := replace(src,'event.kind = ''clock_in''','event.effective_kind = ''clock_in''');
  src := replace(src,'and not effective.voided','and not event.voided');
  src := replace(src,'shift.schedule_id,','shift.schedule_id, shift.assignment_type,');
  src := replace(src,'occurrence_shift.schedule_id <> shift.schedule_id',
    'occurrence_shift.schedule_id <> shift.schedule_id and occurrence_shift.assignment_type = shift.assignment_type');
  if src like '%current_effective_time_event(%' or src like '%and event.kind =%'
    or array_length(string_to_array(src,'private.timekeeping_effective_event_projection'),1) <> 5
    or array_length(string_to_array(src,'event.effective_kind = ''clock_in'''),1) <> 3 then
    raise exception 'Incomplete timekeeping evidence patch.';
  end if;
  execute src;
  if (select to_jsonb(p) - 'prosrc' from pg_proc p where p.oid = signature) is distinct from original_metadata then
    raise exception 'Scheduled job security or metadata changed unexpectedly.';
  end if;
end
$effective_automation$;

-- The secondary alert readers must not subsequently clear a genuine absence
-- on the old assignment or reopen a resolved one on the new assignment.
do $effective_alerts$
declare
  item record;
  src text;
  original_metadata jsonb;
begin
  for item in select * from (values
    ('private.refresh_attendance_alert_schedule_state(date,uuid,boolean)'::regprocedure,
      'f9e0acdeb8092743627094af39cff7f4',2),
    ('private.service_reconcile_operational_alert_lifecycle_pre_call_off(boolean)'::regprocedure,
      'a61de2383c5396df37924dda7f978be9',1)
  ) as checks(signature,expected,fragments)
  loop
    select pg_get_functiondef(p.oid),to_jsonb(p) - 'prosrc' into strict src,original_metadata
      from pg_proc p where p.oid = item.signature;
    if md5(rtrim(src,E'\n\r\t ')) <> item.expected then
      raise exception 'Unexpected alert definition for %',item.signature;
    end if;
    src := replace(src,'from public.time_events event','from private.timekeeping_effective_event_projection event');
    src := replace(src,'cross join lateral private.current_effective_time_event(event.id) effective','');
    src := replace(src,'private.current_effective_time_event_kind(event.id)','event.effective_kind');
    src := replace(src,'and not effective.voided','and not event.voided');
    src := replace(src,'private.same_scheduled_occurrence(event.shift_id, exception.shift_id)',
      'private.timecard_same_assignment(coalesce(event.explicit_occurrence_shift_id,event.stored_shift_id),exception.shift_id)');
    src := replace(src,'event_shift.id = event.shift_id',
      'event_shift.id = coalesce(event.explicit_occurrence_shift_id,event.stored_shift_id)
            and private.timecard_same_assignment(event_shift.id,exception.shift_id)');
    if src like '%event.shift_id%' or src like '%current_effective_time_event(%'
       or array_length(string_to_array(src,'private.timecard_same_assignment('),1) <> item.fragments + 1 then
      raise exception 'Incomplete alert evidence patch for %',item.signature;
    end if;
    execute src;
    if (select to_jsonb(p) - 'prosrc' from pg_proc p where p.oid = item.signature) is distinct from original_metadata then
      raise exception 'Alert security or metadata changed unexpectedly for %',item.signature;
    end if;
  end loop;
end
$effective_alerts$;

commit;
