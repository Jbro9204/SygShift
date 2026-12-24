begin;
set local lock_timeout = '4s';
set local statement_timeout = '30s';

-- The editor uses the same bounded effective ledger as payroll. Preserve the
-- original schedule revision and the actual owner of each amended punch.
create function public.get_shift_time_editor(
  target_employee_id uuid, target_operational_date date, target_shift_id uuid,
  target_event_id uuid default null
) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare
  actor uuid := private.current_employee_id();
  day_start timestamptz := target_operational_date::timestamp at time zone 'America/Denver';
  plan public.shifts;
  plan_revision integer;
  eligible uuid[];
  matching_slots uuid[];
  source_events uuid[];
  sessions jsonb;
  punches jsonb;
  result jsonb;
  open_until timestamptz;
  block_reason text;
begin
  if actor is null or public.has_mfa() is not true or public.has_effective_permission('time.manage') is not true then
    raise insufficient_privilege using message = 'Verify your time management access to review shift times.';
  end if;
  if target_employee_id is null or day_start is null or not isfinite(day_start) then
    raise check_violation using message = 'Choose an employee and workday.';
  end if;
  if target_shift_id is not null then
    if target_event_id is not null then
      raise check_violation using message = 'Choose one shift or unscheduled occurrence.';
    end if;
    select * into plan from public.shifts where id = target_shift_id;
    -- A detached punch can belong to the prior day's review bucket. Its
    -- immutable shift and event IDs, not that bucket, select the evidence.
    if not found or abs((plan.starts_at at time zone 'America/Denver')::date - target_operational_date) > 1 then
      raise check_violation using message = 'This shift does not match the selected workday. Reload the review.';
    end if;
    select revision into plan_revision from public.schedules where id = plan.schedule_id;
    -- Daily review combines parallel slots. Derive the employee's own slot
    -- from the same published schedule, post, event, work type and window.
    -- Never treat that canonical display ID as the punch or assignment owner.
    select array_agg(distinct s.id) into matching_slots
    from public.shifts s join public.schedules sc on sc.id = s.schedule_id
    where sc.id = plan.schedule_id and sc.status::text = 'published'
      and plan.canceled_at is null and s.canceled_at is null
      and s.post_id is not distinct from plan.post_id and s.event_id is not distinct from plan.event_id
      and s.starts_at = plan.starts_at and s.ends_at = plan.ends_at
      and coalesce(s.time_zone,'America/Denver') = coalesce(plan.time_zone,'America/Denver')
      and s.assignment_type = plan.assignment_type and s.requires_armed is not distinct from plan.requires_armed
      and (exists(select from public.shift_assignments a where a.shift_id=s.id and a.employee_id=target_employee_id
          and a.canceled_at is null and a.status::text in ('assigned','confirmed','completed'))
        or exists(select from private.timekeeping_effective_event_projection ep
          where ep.employee_id=target_employee_id and coalesce(ep.explicit_occurrence_shift_id,ep.stored_shift_id)=s.id
            and not ep.voided));
    if cardinality(matching_slots) > 1 then
      raise check_violation using message = 'This employee has more than one matching shift. Review the individual assignments before correcting time.';
    elsif cardinality(matching_slots) = 1 then
      select * into strict plan from public.shifts where id = matching_slots[1];
    end if;
    select array_agg(distinct s.id) into eligible
    from public.shift_assignments a join public.shifts s on s.id = a.shift_id
    join public.schedules sc on sc.id = s.schedule_id
    where a.employee_id = target_employee_id and a.canceled_at is null and s.canceled_at is null
      and a.status::text in ('assigned','confirmed','completed') and sc.status::text = 'published'
      and s.starts_at = plan.starts_at and s.ends_at = plan.ends_at
      and private.timecard_same_assignment(s.id, plan.id)
      and coalesce(s.time_zone,'America/Denver') = coalesce(plan.time_zone,'America/Denver')
      and s.requires_armed is not distinct from plan.requires_armed;
  else
    -- Use payroll occurrence anchors, not each event's local date: an
    -- overnight clock-out belongs to the preceding clock-in. Distinct
    -- same-day visits must never become one editable pair.
    select jsonb_agg(jsonb_build_object('eventIds', ids, 'start', first_at, 'end', last_at)
      order by first_at,ids) into sessions
    from (
      select array_agg(o.id order by o.effective_at,o.id) ids,
             min(o.effective_at) first_at,max(o.effective_at) last_at
      from private.get_effective_time_events_with_occurrence(target_employee_id) o
      where o.employee_id=target_employee_id and o.original_shift_id is null and o.shift_id is null
        and (o.assignment_anchor at time zone 'America/Denver')::date=target_operational_date
      group by o.occurrence_key
      having target_event_id is null or bool_or(o.id=target_event_id)
    ) choices;
    if jsonb_array_length(sessions)>1 then
      return jsonb_build_object('employeeId',target_employee_id,'shiftId',null,
        'operationalDate',target_operational_date,'sessions',sessions,'timeZone','America/Denver');
    end if;
    select array_agg(id::uuid) into source_events from jsonb_array_elements_text(sessions->0->'eventIds') id;
  end if;

  with scoped as materialized (
    select p.*, e.kind recorded_kind, e.source, e.shift_id recorded_shift, e.created_by,
      coalesce(p.original_shift_id, p.shift_id) owner_id
    from private.get_effective_time_events_bounded(target_employee_id,day_start - interval '2 days',day_start + interval '3 days') p
    join public.time_events e on e.id = p.id and e.employee_id = target_employee_id
    where p.employee_id = target_employee_id and (
      (target_shift_id is not null and private.timecard_same_assignment(
        coalesce(p.original_shift_id,p.shift_id),plan.id))
      or (target_shift_id is null and p.original_shift_id is null and p.shift_id is null
        and p.id = any(source_events))
    )
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', p.id, 'shiftId', p.owner_id, 'displayShiftId', p.shift_id, 'recordedShiftId', p.recorded_shift,
    'revision', sched.revision, 'source', p.source, 'recordedAt', p.recorded_at,
    'recordedKind', p.recorded_kind, 'effectiveAt', case when p.voided
      then (select prior.effective_at from private.current_effective_time_event(p.id) prior)
      else p.effective_at end, 'kind', p.kind,
    'recordedBy', nullif(btrim(concat_ws(' ',author.first_name,author.last_name)),''),
    'pending', p.pending_correction, 'voided', p.voided, 'manualId', p.manual_entry_id,
    'manualEditedAt', m.last_edited_at, 'zone', coalesce(p.location_override_time_zone,plan.time_zone,'America/Denver'),
    'history', coalesce((
      select jsonb_agg(jsonb_build_object(
        'at', c.approved_at, 'reason', c.reason, 'time', c.replacement_time,
        'kind', c.replacement_kind, 'voided', c.voided,
        'by', nullif(btrim(concat_ws(' ',signer.first_name,signer.last_name)),'')
      ) order by c.approved_at, c.id)
      from public.time_event_corrections c left join public.employees signer on signer.id = c.approved_by
      where c.time_event_id = p.id and c.approved_at is not null
    ),'[]'::jsonb),
    'notes', coalesce((
      select jsonb_agg(jsonb_build_object('at', n.created_at, 'action', n.action, 'reason', n.note,
        'by', nullif(btrim(concat_ws(' ',signer.first_name,signer.last_name)),'')
      ) order by n.created_at,n.id)
      from public.time_event_maintenance_notes n left join public.employees signer on signer.id=n.created_by
      where n.time_event_id=p.id and n.action not in ('time_adjust','punch_type_update','void')
    ),'[]'::jsonb)
  ) order by p.effective_at,p.recorded_at,p.id),'[]'::jsonb)
  into punches from scoped p
    left join public.shifts s on s.id = coalesce(p.recorded_shift,p.owner_id)
    left join public.schedules sched on sched.id = s.schedule_id
    left join public.employees author on author.id = p.created_by
    left join public.manual_time_entries m on m.id = p.manual_entry_id;
  if punches = '[]'::jsonb and (not coalesce(plan.id = any(eligible),false)
    or (plan.starts_at at time zone 'America/Denver')::date <> target_operational_date) then
    raise no_data_found using message = 'This employee and shift no longer match. Reload the review.';
  end if;

  select greatest(max((v->>'effectiveAt')::timestamptz) filter (where v->>'kind'='clock_in') + interval '14 hours',
                  plan.ends_at + interval '2 hours')
  into open_until from jsonb_array_elements(punches) v where not (v->>'voided')::boolean
  having count(*) filter (where v->>'kind'='clock_in') > count(*) filter (where v->>'kind'='clock_out');
  if actor = target_employee_id then
    block_reason := 'Another time manager must correct your own shift.';
  elsif punches = '[]'::jsonb and public.has_effective_permission('time.manual_entry.create') is not true then
    block_reason := 'A manager with manual entry permission must verify both missing punches.';
  elsif punches = '[]'::jsonb and plan.ends_at > clock_timestamp() then
    block_reason := 'This shift has not ended. Refresh after clock-out.';
  elsif open_until > clock_timestamp() then
    block_reason := 'This shift may still be in progress. Refresh after clock-out.';
  elsif exists (select 1 from private.payroll_export_rows r
      join private.payroll_export_batches b on b.id=r.batch_id
      where r.employee_id=target_employee_id and (target_operational_date between b.from_date and b.through_date
        or private.timecard_same_assignment(r.shift_id,plan.id))) then
    block_reason := 'Payroll has locked this time. Contact Payroll to review the exported period.';
  elsif exists (select from jsonb_array_elements(punches) v where (v->>'pending')::boolean) then
    block_reason := 'Review the employee’s pending correction request first.';
  elsif exists (select from jsonb_array_elements(punches) v where v->>'manualId' is not null)
      and public.has_effective_permission('time.manual_entry.edit') is not true then
    block_reason := 'A manual time editor must review this pair.';
  end if;
  result := jsonb_build_object('employeeId',target_employee_id,'shiftId',target_shift_id,
    'operationalDate',target_operational_date,'revision',plan_revision,'startsAt',plan.starts_at,'endsAt',plan.ends_at,
    'timeZone',coalesce(plan.time_zone,punches->0->>'zone','America/Denver'),
    'assignedShiftId',case when cardinality(eligible)=1 then eligible[1] end,
    'blocked',block_reason,'events',punches);
  return result || jsonb_build_object('version',md5(result::text),'asOf',clock_timestamp());
end $$;
revoke all on function public.get_shift_time_editor(uuid,date,uuid,uuid) from public, anon, service_role;
grant execute on function public.get_shift_time_editor(uuid,date,uuid,uuid) to authenticated;

-- One transaction, no direct writes to the punch ledger. The employee lock
-- also serializes the web clock, payroll export and old maintenance screens.
create function public.save_shift_time_edits(
  target_employee_id uuid, target_operational_date date, target_shift_id uuid,
  target_version text, target_edits jsonb, target_reason text, target_confirmed boolean,
  target_event_id uuid default null
) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare
  actor uuid := private.current_employee_id();
  reason text := btrim(target_reason);
  snapshot jsonb;
  events jsonb;
  change jsonb;
  original jsonb;
  pair public.manual_time_entries;
  assigned uuid;
  proposed timestamptz;
  next_kind public.time_event_kind;
  is_void boolean;
  restoring boolean;
  before_count integer;
  added integer := 0;
  start_time timestamptz;
  end_time timestamptz;
  start_id uuid;
  end_id uuid;
  manual_id uuid;
  requires_check boolean := false;
  kinds text;
  original_kinds text;
  original_ids uuid[];
  proposed_ids uuid[];
  distinct_times boolean;
  sequence_pattern constant text := '^clock_in(,break_start,break_end)*,clock_out(,clock_in(,break_start,break_end)*,clock_out)*$';
begin
  if actor is null or public.has_mfa() is not true or public.has_effective_permission('time.manage') is not true
      or actor = target_employee_id then
    raise insufficient_privilege using message = 'A different time manager with verification must correct this shift.';
  end if;
  if reason is null or length(reason) not between 12 and 700 or length(regexp_replace(reason,'[[:space:]]','','g')) < 4
      or jsonb_typeof(target_edits) is distinct from 'array' or jsonb_array_length(target_edits) not between 1 and 2 then
    raise check_violation using message = 'Enter the verified change and a reason of 12 to 700 characters.';
  end if;
  perform private.timecard_write_lock(target_employee_id);
  snapshot := public.get_shift_time_editor(target_employee_id,target_operational_date,target_shift_id,target_event_id);
  if target_version is null or target_version is distinct from snapshot->>'version' then
    raise check_violation using message = 'These punches changed. Reload the shift and verify the latest times.';
  end if;
  if snapshot->>'blocked' is not null then
    raise check_violation using message = snapshot->>'blocked';
  end if;
  events := snapshot->'events';
  assigned := (snapshot->>'assignedShiftId')::uuid;
  select count(*), string_agg(e->>'kind',',' order by n), array_agg((e->>'id')::uuid order by n)
    into before_count, original_kinds, original_ids
    from jsonb_array_elements(events) with ordinality as t(e,n) where not (e->>'voided')::boolean;
  if exists (select 1 from jsonb_array_elements(target_edits) d group by coalesce(d->>'id',d->>'kind') having count(*) > 1) then
    raise check_violation using message = 'Each punch can be changed only once.';
  end if;
  for change in select value from jsonb_array_elements(target_edits) loop
    proposed := (change->>'effectiveAt')::timestamptz;
    next_kind := (change->>'kind')::public.time_event_kind;
    is_void := (change->>'voided')::boolean;
    if jsonb_typeof(change->'voided') is distinct from 'boolean' or next_kind is null or proposed is null
        or not isfinite(proposed) or (not is_void and proposed > clock_timestamp()) then
      raise check_violation using message = 'Check the punch type and actual time. Future entries cannot be saved.';
    end if;
    restoring := coalesce((change->>'restore')::boolean,false);
    select e into original from jsonb_array_elements(events) e
      where e->>'id' = change->>'id' and (e->>'voided')::boolean = restoring;
    if restoring and (original is null or is_void or jsonb_array_length(target_edits) <> 1
      or original->>'manualId' is not null or next_kind::text <> original->>'kind'
      or target_confirmed is not true) then
      raise check_violation using message = 'Confirm the exact voided punch and verified replacement time with Dispatch.';
    end if;
    if change->>'id' is null then
      if is_void or assigned is null or next_kind not in ('clock_in','clock_out') or
          exists (select 1 from jsonb_array_elements(events) e where e->>'kind'=next_kind::text and not (e->>'voided')::boolean) then
        raise check_violation using message = 'Only add missing punches for a single assigned shift. Correct the existing punch instead.';
      end if;
      added := added + 1;
    elsif original is null then
      raise check_violation using message = 'This punch does not belong to the selected shift or is void.';
    elsif not restoring and not is_void and (proposed,next_kind::text) is not distinct from
          ((original->>'effectiveAt')::timestamptz,original->>'kind') then
      raise check_violation using message = 'No change to this punch. Keep the original or enter a new time.';
    end if;
    if is_void and (jsonb_array_length(target_edits) <> 1 or original->>'manualId' is not null
        or next_kind::text <> original->>'kind' or proposed <> (original->>'effectiveAt')::timestamptz) then
      raise check_violation using message = 'Void one specific punch without changing its details.';
    end if;
    if is_void or original->>'source' = 'system' or (original is not null and next_kind::text <> original->>'kind') then
      requires_check := true;
    end if;
  end loop;

  -- Enforce event order on the resulting ledger, independently of the client.
  -- A void is the one permitted incremental repair for a duplicate.
  with proposed_rows as (
    select e from jsonb_array_elements(events) e
      where not (e->>'voided')::boolean and not exists (
        select 1 from jsonb_array_elements(target_edits) c where c->>'id'=e->>'id')
    union all select c from jsonb_array_elements(target_edits) c where not (c->>'voided')::boolean
  ), timed as (
    select e->>'kind' kind,(e->>'effectiveAt')::timestamptz stamp,(e->>'id')::uuid id from proposed_rows
  )
  select string_agg(kind,',' order by stamp,id),
         array_agg(id order by stamp,id),count(*)=count(distinct stamp),
         min(stamp) filter (where kind='clock_in'), max(stamp) filter (where kind='clock_out'),
         (array_agg(id order by stamp) filter (where kind='clock_in'))[1],
         (array_agg(id order by stamp desc) filter (where kind='clock_out'))[1]
  into kinds,proposed_ids,distinct_times,start_time,end_time,start_id,end_id from timed;
  -- A verified departure followed by a fresh arrival is a split shift,
  -- not a duplicate. Preserve the sequence and ownership of all its segments.
  if original_kinds ~ sequence_pattern and original_kinds like '%,clock_out,clock_in,%'
      and (original_kinds,original_ids) is distinct from (kinds,proposed_ids) then
    raise check_violation using message = 'Keep each work period in its original order. Verify each arrival and departure.';
  end if;
  if not is_void and (kinds is null or kinds !~ sequence_pattern or not distinct_times or start_time >= end_time) then
    raise check_violation using message = 'Verify arrival and departure for each work period and keep breaks inside worked time.';
  end if;
  if is_void and not exists (
    select from (
      select e->>'id' id, lag(e->>'kind') over(order by n) previous_kind, lead(e->>'kind') over(order by n) next_type
      from jsonb_array_elements(events) with ordinality as t(e,n) where not (e->>'voided')::boolean
    ) adjacent where adjacent.id=original->>'id' and next_kind::text in (adjacent.previous_kind,adjacent.next_type)
  ) then
    raise check_violation using message = 'Only a confirmed consecutive duplicate can be voided here.';
  end if;
  if (requires_check or end_time - start_time > interval '14 hours'
      or start_time < (snapshot->>'startsAt')::timestamptz or end_time > (snapshot->>'endsAt')::timestamptz)
      and target_confirmed is not true then
    raise check_violation using message = 'Confirm the exception with Dispatch before saving.';
  end if;

  select (e->>'manualId')::uuid into manual_id from jsonb_array_elements(events) e
    where e->>'manualId' is not null and not (e->>'voided')::boolean limit 1;
  if restoring then
    perform public.restore_timecard_punch((original->>'id')::uuid,(original->>'effectiveAt')::timestamptz,
      (original->>'displayShiftId')::uuid,proposed,reason);
  elsif manual_id is not null then
    select * into strict pair from public.manual_time_entries where id=manual_id and employee_id=target_employee_id;
    if is_void or before_count <> 2 or (pair.clock_in_event_id,pair.clock_out_event_id) is distinct from (start_id,end_id) then
      raise check_violation using message = 'Keep the original manual entry pair together.';
    end if;
    perform public.edit_manual_time_entry_checked(pair.id,start_time,end_time,pair.post_id,pair.shift_id,reason,pair.notes,
      target_confirmed,pair.clock_in_at,pair.clock_out_at,pair.last_edited_at);
  elsif before_count = 0 then
    if added <> 2 or assigned is null or target_confirmed is not true then
      raise check_violation using message = 'Verify and confirm both missing punches with Dispatch.';
    end if;
    perform public.create_manual_time_entry(target_employee_id,target_operational_date,start_time,end_time,
      null,assigned,reason,null,null,true);
  else
    -- Apply checked amendments before filling a missing endpoint. An error
    -- on the second operation rolls back the first, including its notes.
    for change in select value from jsonb_array_elements(target_edits)
      order by (value->>'id' is null), (value->>'kind'='clock_out') desc loop
      select e into original from jsonb_array_elements(events) e where e->>'id'=change->>'id';
      if original is null then
        perform public.supervisor_record_time_event_with_location(target_employee_id,
          (change->>'kind')::public.time_event_kind,(change->>'effectiveAt')::timestamptz,
          assigned,null,snapshot->>'timeZone',reason,'shift-time:'||target_employee_id::text||':'||target_version);
      else
        perform public.supervisor_correct_time_event_checked((original->>'id')::uuid,
          case when not is_void then (change->>'effectiveAt')::timestamptz end,
          case when not is_void then (change->>'kind')::public.time_event_kind end,is_void,reason,
          (original->>'effectiveAt')::timestamptz,(original->>'kind')::public.time_event_kind);
      end if;
    end loop;
  end if;
  return jsonb_build_object('saved',true,'changed',jsonb_array_length(target_edits));
end $$;
revoke all on function public.save_shift_time_edits(uuid,date,uuid,text,jsonb,text,boolean,uuid) from public, anon, service_role;
grant execute on function public.save_shift_time_edits(uuid,date,uuid,text,jsonb,text,boolean,uuid) to authenticated;

notify pgrst, 'reload schema';
commit;
