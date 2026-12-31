begin;

-- Convert remaining My Patrol checkpoint submit blockers to save-and-flag.
-- Rebased on top of 20261231012853_patrol_supplemental_video.sql and 20261231013141_checkpoint_review.sql.
-- Missing required proof saves the guard's hit and flags supervisors, but never grants obligation credit.

CREATE OR REPLACE FUNCTION private.save_patrol_hit_before_continuity_v1(target_hit_id uuid, target_assignment_id uuid, target_stop_id uuid, target_obligation_id uuid, target_makeup_assignment_id uuid, target_classification text, target_outcome text, target_note text, target_extra_reason text, target_location_status text, target_latitude numeric, target_longitude numeric, target_accuracy_meters numeric, target_client_recorded_at timestamp with time zone, target_idempotency_key uuid, target_submit boolean DEFAULT false)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  actor_id uuid := private.current_employee_id();
  can_manage boolean;
  saved_hit_id uuid;
  assignment_record public.patrol_assignments%rowtype;
  stop_record public.patrol_route_stops%rowtype;
  stored_evidence_count integer;
  resolved_location_status text;
  distance_meters numeric;
  obligation_record record;
  previous_submitted_at timestamptz;
  credit_eligible boolean;
begin
  if actor_id is null then raise insufficient_privilege using message = 'An active SygShift account is required.'; end if;
  can_manage := coalesce(private.patrol_can_manage() or public.has_effective_permission('patrol.exceptions.manage'), false);
  if (public.has_effective_permission('patrol.hits.complete') or can_manage) is not true then
    raise insufficient_privilege using message = 'Patrol Hit Completion permission is required.';
  end if;
  if target_classification = 'extra' and (public.has_effective_permission('patrol.hits.extra') or can_manage) is not true then
    raise insufficient_privilege using message = 'Extra Patrol Hit permission is required.';
  end if;

  select * into assignment_record from public.patrol_assignments where id = target_assignment_id and status = 'active';
  if not found or (assignment_record.employee_id <> actor_id and not can_manage) then
    raise insufficient_privilege using message = 'This active patrol assignment is not available to you.';
  end if;
  select * into stop_record from public.patrol_route_stops where id = target_stop_id and route_version_id = assignment_record.route_version_id;
  if not found then raise exception using errcode = '22023', message = 'Choose a stop from this patrol route.'; end if;

  if target_hit_id is not null then
    select h.location_status, h.latitude, h.longitude, h.accuracy_meters, h.client_recorded_at
    into target_location_status, target_latitude, target_longitude, target_accuracy_meters, target_client_recorded_at
    from public.patrol_hits h
    where h.id = target_hit_id and h.status = 'draft' and (h.submitted_by = actor_id or can_manage)
      and row(h.assignment_id,h.stop_id,h.obligation_id,h.makeup_assignment_id,h.classification)
        is not distinct from row(target_assignment_id,target_stop_id,target_obligation_id,target_makeup_assignment_id,target_classification)
    for update;
    if not found then
      raise exception using errcode = '22023', message = 'The patrol hit draft is no longer editable.';
    end if;
  end if;

  if target_classification='required' then
    perform 1 from public.patrol_hit_obligations o where o.id=target_obligation_id
      and o.stop_id=target_stop_id and o.assignment_id=target_assignment_id
      and o.status in ('scheduled','due','late') and o.completed_hit_id is null
      for update;
    if not found then
      raise invalid_parameter_value using message='This checkpoint is waived, closed or no longer assigned. Refresh My Patrol or contact Dispatch.';
    end if;
  elsif target_classification='makeup' then
    perform 1 from public.patrol_makeup_assignments m
      join public.patrol_hit_obligations o on o.id=m.obligation_id and o.stop_id=target_stop_id
      where m.id=target_makeup_assignment_id and m.assigned_to=actor_id
      and m.assigned_patrol_assignment_id=target_assignment_id and m.obligation_id=target_obligation_id
      and m.status='assigned' and o.status='missed' and o.completed_hit_id is null
      for update of o,m;
    if not found then
      raise invalid_parameter_value using message='This makeup visit no longer matches the assigned stop. Ask Operations to review it.';
    end if;
  elsif target_classification='extra' then
    if length(regexp_replace(coalesce(target_extra_reason,''),'^[[:space:]]+|[[:space:]]+$','','g'))<12 then
      raise invalid_parameter_value using message='Explain the extra visit in at least 12 characters, excluding surrounding spaces.';
    end if;
  end if;

  -- A reopened draft already has an immutable GPS decision. Do not sample
  -- again or substitute the current position for its original observation.
  if target_hit_id is null and (target_latitude is not null or target_longitude is not null or target_accuracy_meters is not null) then
    declare duty jsonb;
    begin
      if stop_record.latitude is null or stop_record.longitude is null
        or target_latitude is null or target_latitude not between -90 and 90
        or target_longitude is null or target_longitude not between -180 and 180
        or target_accuracy_meters is null or target_accuracy_meters<=0 or target_accuracy_meters>100000 then
        raise invalid_parameter_value using message='The checkpoint position is unavailable. Retry GPS or record it as unavailable.';
      end if;
      duty := public.get_timekeeping_dashboard(null::date);
      if (assignment_record.employee_id=actor_id and duty #>> '{employee,id}'=actor_id::text
        and duty #>> '{lastEvent,kind}' in ('clock_in','break_end')
        and duty #>> '{lastEvent,shiftId}'=assignment_record.shift_id::text
        and coalesce(duty #>> '{lastEvent,voided}','false')='false'
        and exists(select from jsonb_array_elements(duty->'eligibleShifts') s
          where s->>'shiftId'=assignment_record.shift_id::text and s->>'status' in ('assigned','confirmed'))) is not true then
        raise insufficient_privilege using message='GPS requires active duty on this shift. Refresh your status or record location as unavailable.';
      end if;
    end;
  end if;
  if stop_record.latitude is null then
    resolved_location_status := 'not_configured';
  elsif target_latitude is null or target_longitude is null then
    resolved_location_status := case when target_location_status = 'declined' then 'declined' else 'unavailable' end;
  else
    distance_meters := 6371000 * 2 * asin(sqrt(
      power(sin(radians((target_latitude - stop_record.latitude)::double precision) / 2), 2)
      + cos(radians(stop_record.latitude::double precision)) * cos(radians(target_latitude::double precision))
      * power(sin(radians((target_longitude - stop_record.longitude)::double precision) / 2), 2)
    ));
    resolved_location_status := case when distance_meters <= coalesce(stop_record.geofence_radius_meters, 250) then 'verified' else 'outside_geofence' end;
  end if;
  if target_classification = 'required' then
    select obligation.*, requirement.minimum_spacing_minutes, requirement.sequence_required, stop.sequence_number
    into obligation_record
    from public.patrol_hit_obligations obligation
    join public.patrol_stop_requirements requirement on requirement.id = obligation.requirement_id
    join public.patrol_route_stops stop on stop.id = obligation.stop_id
    where obligation.id = target_obligation_id
      and obligation.assignment_id = assignment_record.id
      and obligation.stop_id = stop_record.id
      and obligation.status <> 'completed';
    if not found then raise exception using errcode = '22023', message = 'Choose an incomplete required patrol hit.'; end if;
  end if;
  if target_classification = 'makeup' and not exists (
    select 1 from public.patrol_makeup_assignments makeup where makeup.id = target_makeup_assignment_id and makeup.obligation_id = target_obligation_id and makeup.assigned_patrol_assignment_id = assignment_record.id and makeup.assigned_to = actor_id and makeup.status = 'assigned'
  ) then raise exception using errcode = '22023', message = 'Choose an active makeup assignment.'; end if;

  if target_hit_id is null then
    insert into public.patrol_hits(
      assignment_id, stop_id, obligation_id, makeup_assignment_id, classification, outcome, note, extra_reason,
      location_status, latitude, longitude, accuracy_meters, client_recorded_at, submitted_by, idempotency_key
    ) values (
      assignment_record.id, stop_record.id, target_obligation_id, target_makeup_assignment_id, target_classification,
      nullif(target_outcome, ''), nullif(btrim(coalesce(target_note, '')), ''), nullif(btrim(coalesce(target_extra_reason, '')), ''),
      resolved_location_status,
      target_latitude, target_longitude, target_accuracy_meters, target_client_recorded_at, actor_id, target_idempotency_key
    ) on conflict (submitted_by, idempotency_key) do update set updated_at = now()
    where patrol_hits.status = 'draft' and not target_submit
      and row(patrol_hits.assignment_id,patrol_hits.stop_id,patrol_hits.obligation_id,patrol_hits.makeup_assignment_id,patrol_hits.classification,
              patrol_hits.outcome,patrol_hits.note,patrol_hits.extra_reason,patrol_hits.client_recorded_at,patrol_hits.location_status,
              patrol_hits.latitude,patrol_hits.longitude,patrol_hits.accuracy_meters)
          is not distinct from row(excluded.assignment_id,excluded.stop_id,excluded.obligation_id,excluded.makeup_assignment_id,excluded.classification,
              excluded.outcome,excluded.note,excluded.extra_reason,excluded.client_recorded_at,excluded.location_status,
              excluded.latitude,excluded.longitude,excluded.accuracy_meters)

    returning id into saved_hit_id;
    if not found then
      raise exception using errcode = '22023', message = 'This checkpoint request differs from the saved record. Reopen the original checkpoint.';
    end if;
  else
    select id into saved_hit_id from public.patrol_hits where id = target_hit_id and status = 'draft' and (submitted_by = actor_id or can_manage) for update;
    if saved_hit_id is null then raise exception using errcode = '22023', message = 'The patrol hit draft is no longer editable.'; end if;
    update public.patrol_hits
    set outcome = nullif(target_outcome, ''), note = nullif(btrim(coalesce(target_note, '')), ''),
        extra_reason = nullif(btrim(coalesce(target_extra_reason, '')), ''),
        location_status = resolved_location_status,
        latitude = target_latitude, longitude = target_longitude, accuracy_meters = target_accuracy_meters,
        client_recorded_at = target_client_recorded_at, updated_at = now()
    where id = saved_hit_id;
  end if;

  -- Bind the hold to this visit, including drafts reopened after a schedule revision.
  if private.patrol_assignment_needs_schedule_review_v1(target_assignment_id) is not false then
    perform private.record_guard_workflow_exception_v1(
      actor_id, assignment_record.shift_id, assignment_record.id, saved_hit_id,
      'patrol_schedule_reconciliation',
      jsonb_build_object('stopId', target_stop_id, 'obligationId', target_obligation_id, 'classification', target_classification)
    );
  end if;

  if target_submit then
    if private.patrol_note_is_meaningful(target_note) is not true then
      raise exception using errcode = '22023', message = 'Add a meaningful patrol note with at least 20 characters and four words.';
    end if;
    if target_outcome is null or target_outcome not in ('secure', 'attention_needed', 'incident', 'unable_to_access', 'other') then
      raise exception using errcode = '22023', message = 'Choose the patrol outcome.';
    end if;
    if target_client_recorded_at > clock_timestamp() then
      perform private.record_guard_workflow_exception_v1(
        actor_id, assignment_record.shift_id, assignment_record.id, saved_hit_id,
        'checkpoint_future_observation',
        jsonb_build_object('obligationId', target_obligation_id, 'clientRecordedAt', target_client_recorded_at)
      );
    end if;
    if target_classification = 'required' then
      if not coalesce(isfinite(obligation_record.due_start_at),false)
         or now() < obligation_record.due_start_at then
        perform private.record_guard_workflow_exception_v1(
          actor_id, assignment_record.shift_id, assignment_record.id, saved_hit_id,
          'checkpoint_not_open_yet',
          jsonb_build_object('obligationId', target_obligation_id, 'dueStartAt', obligation_record.due_start_at)
        );
      end if;
      if not coalesce(isfinite(target_client_recorded_at),false)
         or target_client_recorded_at < obligation_record.due_start_at then
        perform private.record_guard_workflow_exception_v1(
          actor_id, assignment_record.shift_id, assignment_record.id, saved_hit_id,
          'checkpoint_early_observation',
          jsonb_build_object('obligationId', target_obligation_id, 'clientRecordedAt', target_client_recorded_at, 'dueStartAt', obligation_record.due_start_at)
        );
      end if;
      if obligation_record.minimum_spacing_minutes is not null then
        select max(prior_hit.submitted_at) into previous_submitted_at
        from public.patrol_hits prior_hit
        join public.patrol_hit_obligations prior_obligation on prior_obligation.id = prior_hit.obligation_id
        where prior_obligation.assignment_id = assignment_record.id
          and prior_obligation.requirement_id = obligation_record.requirement_id
          and prior_obligation.completed_hit_id = prior_hit.id
          and prior_hit.status = 'submitted';
        if previous_submitted_at is not null and now() < previous_submitted_at + make_interval(mins => obligation_record.minimum_spacing_minutes) then
          perform private.record_guard_workflow_exception_v1(
            actor_id, assignment_record.shift_id, assignment_record.id, saved_hit_id,
            'checkpoint_spacing',
            jsonb_build_object('obligationId', target_obligation_id, 'minimumSpacingMinutes', obligation_record.minimum_spacing_minutes, 'previousSubmittedAt', previous_submitted_at)
          );
        end if;
      end if;
      if obligation_record.sequence_required and exists (
        select 1
        from public.patrol_hit_obligations earlier
        join public.patrol_route_stops earlier_stop on earlier_stop.id = earlier.stop_id
        where earlier.assignment_id = assignment_record.id
          and earlier_stop.sequence_number < obligation_record.sequence_number
          and earlier.status not in ('completed', 'waived')
      ) then
        perform private.record_guard_workflow_exception_v1(
          actor_id, assignment_record.shift_id, assignment_record.id, saved_hit_id,
          'checkpoint_sequence',
          jsonb_build_object('obligationId', target_obligation_id, 'sequenceNumber', obligation_record.sequence_number)
        );
      end if;
    end if;
    select count(*) into stored_evidence_count from public.patrol_hit_evidence evidence where evidence.hit_id = saved_hit_id and evidence.status = 'stored' and (evidence.media_kind = 'photo' or (evidence.media_kind = 'video' and evidence.duration_seconds between 1 and 3600));
    if stop_record.require_evidence and stored_evidence_count = 0 then
      perform private.record_guard_workflow_exception_v1(
        actor_id, assignment_record.shift_id, assignment_record.id, saved_hit_id,
        'required_media_missing',
        jsonb_build_object('stopId', stop_record.id, 'requiredMediaMissing', true, 'creditGranted', false)
      );
    end if;
    update public.patrol_hits set status = 'submitted', submitted_at = now(), updated_at = now() where id = saved_hit_id;
    -- A filed observation is not service credit. Neither a review hold nor a missing
    -- proof, timing, spacing or sequence exception can satisfy an obligation.
    credit_eligible := target_classification in ('required','makeup')
      and (stop_record.require_evidence is false or stored_evidence_count > 0)
      and not exists (select from private.guard_workflow_exceptions where hit_id = saved_hit_id);
    if credit_eligible then
      if target_classification = 'required' then
        update public.patrol_hit_obligations set status = 'completed', completed_hit_id = saved_hit_id, reconciled_at = now() where id = target_obligation_id;
      elsif target_classification = 'makeup' then
        update public.patrol_makeup_assignments set status = 'completed', completed_hit_id = saved_hit_id, completed_at = now() where id = target_makeup_assignment_id;
      end if;
    end if;
    insert into private.audit_events(auth_user_id, employee_id, schema_name, table_name, operation, row_id, new_record)
    values ((select auth.uid()), actor_id, 'public', 'patrol_hits', 'submit', saved_hit_id::text,
      jsonb_build_object('assignmentId', assignment_record.id, 'stopId', stop_record.id, 'classification', target_classification, 'outcome', target_outcome, 'locationStatus', resolved_location_status, 'distanceMeters', distance_meters, 'evidenceCount', stored_evidence_count, 'creditGranted', credit_eligible));
  end if;
  return saved_hit_id;
end
$function$;

revoke all on function private.save_patrol_hit_before_continuity_v1(
  uuid, uuid, uuid, uuid, uuid, text, text, text, text, text, numeric, numeric, numeric, timestamptz, uuid, boolean
) from public, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.save_patrol_hit(target_hit_id uuid, target_assignment_id uuid, target_stop_id uuid, target_obligation_id uuid, target_makeup_assignment_id uuid, target_classification text, target_outcome text, target_note text, target_extra_reason text, target_location_status text, target_latitude numeric, target_longitude numeric, target_accuracy_meters numeric, target_client_recorded_at timestamp with time zone, target_idempotency_key uuid, target_submit boolean DEFAULT false)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare actor_id uuid:=private.current_employee_id(); can_manage boolean;
  assignment_record public.patrol_assignments%rowtype;
begin
  can_manage:=coalesce(private.patrol_can_manage() or public.has_effective_permission('patrol.exceptions.manage'), false);
  if actor_id is null or (public.has_effective_permission('patrol.hits.complete') or can_manage) is not true
    or (target_classification='extra' and (public.has_effective_permission('patrol.hits.extra') or can_manage) is not true) then
    raise insufficient_privilege using message='Patrol Hit Completion permission is required.';
  end if;
  select * into assignment_record from public.patrol_assignments
    where id=target_assignment_id and status='active' and (employee_id=actor_id or can_manage) for no key update;
  if not found then raise insufficient_privilege using message='This active patrol assignment is not available to you.'; end if;
  return private.save_patrol_hit_before_continuity_v1(target_hit_id,target_assignment_id,target_stop_id,target_obligation_id,
    target_makeup_assignment_id,target_classification,target_outcome,target_note,target_extra_reason,target_location_status,
    target_latitude,target_longitude,target_accuracy_meters,target_client_recorded_at,target_idempotency_key,target_submit);
end;
$function$;

revoke all on function public.save_patrol_hit(
  uuid, uuid, uuid, uuid, uuid, text, text, text, text, text, numeric, numeric, numeric, timestamptz, uuid, boolean
) from public, anon;
grant execute on function public.save_patrol_hit(
  uuid, uuid, uuid, uuid, uuid, text, text, text, text, text, numeric, numeric, numeric, timestamptz, uuid, boolean
) to authenticated;

commit;
