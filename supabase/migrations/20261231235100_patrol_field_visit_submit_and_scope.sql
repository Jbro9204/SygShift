begin;
set local lock_timeout = '4s';
set local statement_timeout = '30s';

-- Field fixes for patrol evidence metadata, soft observation flags, visit
-- signatures, patrol submit, and Guard Action Center site scope.
-- Forward-only. Does not rewrite punches, payroll, or published history.

-- The original table also enforced five characters on draft inserts.
alter table public.patrol_hits drop constraint patrol_hits_extra_reason_check;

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
      perform private.record_guard_workflow_exception_v1(
        actor_id, assignment_record.shift_id, assignment_record.id, saved_hit_id,
        'short_observation_note',
        jsonb_build_object('noteLength', length(btrim(coalesce(target_note, ''))), 'creditGranted', false)
      );
    end if;
    if target_outcome is null or target_outcome not in ('secure', 'attention_needed', 'incident', 'unable_to_access', 'other') then
      raise exception using errcode = '22023', message = 'Choose the patrol outcome.';
    end if;
    if not coalesce(isfinite(target_client_recorded_at), false) then
      perform private.record_guard_workflow_exception_v1(
        actor_id, assignment_record.shift_id, assignment_record.id, saved_hit_id,
        'missing_time', jsonb_build_object('creditGranted', false)
      );
    elsif target_client_recorded_at > clock_timestamp() then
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
      if target_client_recorded_at > obligation_record.due_end_at then
        perform private.record_guard_workflow_exception_v1(
          actor_id, assignment_record.shift_id, assignment_record.id, saved_hit_id,
          'late', jsonb_build_object('obligationId',target_obligation_id,'creditGranted',false)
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
    if resolved_location_status = 'not_configured' then
      perform private.record_guard_workflow_exception_v1(
        actor_id, assignment_record.shift_id, assignment_record.id, saved_hit_id,
        'location_not_configured',
        jsonb_build_object('stopId', stop_record.id, 'locationConfigured', false)
      );
    elsif resolved_location_status <> 'verified' then
      perform private.record_guard_workflow_exception_v1(
        actor_id, assignment_record.shift_id, assignment_record.id, saved_hit_id,
        case when resolved_location_status = 'outside_geofence' then 'location' else 'location_unverified' end,
        jsonb_build_object('stopId', stop_record.id, 'locationStatus', resolved_location_status, 'creditGranted', false)
      );
    end if;
    if target_classification = 'extra' and length(regexp_replace(coalesce(target_extra_reason,''),'^[[:space:]]+|[[:space:]]+$','','g'))<12 then
      perform private.record_guard_workflow_exception_v1(
        actor_id, assignment_record.shift_id, assignment_record.id, saved_hit_id,
        'short_extra_reason',
        jsonb_build_object('reasonLength', length(btrim(coalesce(target_extra_reason, ''))))
      );
    end if;
    update public.patrol_hits set status = 'submitted', submitted_at = now(), updated_at = now() where id = saved_hit_id;
    -- A filed observation is not service credit. Neither a review hold nor a missing
    -- proof, timing, spacing or sequence exception can satisfy an obligation.
    credit_eligible := target_classification in ('required','makeup')
      and (stop_record.require_evidence is false or stored_evidence_count > 0)
      and not exists (
        select from private.guard_workflow_exceptions
        where hit_id = saved_hit_id
          and exception_code is distinct from 'location_not_configured'
      );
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

-- Only the owner-facing receipts RPC and the existing scoped checkpoint review
-- may project this ledger. Neither the browser nor a service client has table access.
create table private.patrol_visit_signatures (
  hit_id uuid primary key references public.patrol_hits(id),
  assignment_id uuid not null references public.patrol_assignments(id),
  officer_id uuid not null references public.employees(id),
  signed_name text not null check (char_length(btrim(signed_name)) between 1 and 200),
  signed_at timestamptz not null default clock_timestamp(),
  request_id uuid not null,
  unique (officer_id, request_id)
);

create sequence private.patrol_report_serial;
revoke all on sequence private.patrol_report_serial from public, anon, authenticated, service_role;
create table private.patrol_assignment_submissions (
  assignment_id uuid not null references public.patrol_assignments(id),
  revision integer not null check (revision > 0),
  officer_id uuid not null references public.employees(id),
  report_number text not null unique,
  submitted_at timestamptz not null default clock_timestamp(),
  request_id uuid not null,
  status text not null default 'in_review' check (status in ('in_review','returned','approved')),
  -- Sorted, nonempty and exact. Later work is a supplement, never added to a signed report.
  hit_ids uuid[] not null check (cardinality(hit_ids)>0),
  primary key (assignment_id,revision),
  unique (officer_id, request_id)
);

alter table private.patrol_visit_signatures enable row level security;
alter table private.patrol_visit_signatures force row level security;
alter table private.patrol_assignment_submissions enable row level security;
alter table private.patrol_assignment_submissions force row level security;
revoke all on private.patrol_visit_signatures, private.patrol_assignment_submissions from public, anon, authenticated, service_role;

create function private.patrol_signer_v1(target_officer_id uuid)
returns text language sql stable security invoker set search_path='' as $name$
  select btrim(concat_ws(' ', coalesce(nullif(btrim(e.preferred_name), ''), e.first_name), e.last_name))
  from public.employees e where e.id = target_officer_id
$name$;
revoke all on function private.patrol_signer_v1(uuid) from public,anon,authenticated,service_role;

create function public.sign_patrol_visit(target_hit_id uuid, target_signed_name text, target_request_id uuid)
returns jsonb language plpgsql security definer set search_path='' as $sign$
declare
  actor uuid := private.current_employee_id();
  assignment uuid;
  signed private.patrol_visit_signatures%rowtype;
  officer_name text;
  replay boolean;
begin
  if actor is null or target_request_id is null or public.has_effective_permission('patrol.hits.complete') is not true then
    raise insufficient_privilege using message='Patrol hit completion access is required to sign.';
  end if;
  -- Match save_patrol_hit's lock order. Re-read and lock the filed hit after
  -- serializing this assignment with concurrent sign and submit requests.
  select a.id into assignment from public.patrol_assignments a
  join public.patrol_hits h on h.assignment_id=a.id
  where h.id=target_hit_id and h.submitted_by=actor and a.employee_id=actor and a.status in ('active','completed')
  for no key update of a;
  perform 1 from public.patrol_hits h where h.id=target_hit_id and h.assignment_id=assignment
    and h.submitted_by=actor and h.status='submitted' and h.invalidated_at is null for share;
  if not found then
    raise invalid_parameter_value using message='Only your own filed visits are available to sign.';
  end if;
  officer_name := private.patrol_signer_v1(actor);
  if nullif(btrim(target_signed_name),'') is null or btrim(target_signed_name) is distinct from officer_name then
    raise invalid_parameter_value using message='Type your name exactly as shown to sign this visit.';
  end if;
  if exists(select from private.patrol_visit_signatures s where s.officer_id=actor
      and s.request_id=target_request_id and s.hit_id<>target_hit_id) then
    raise invalid_parameter_value using message='This signature request belongs to another visit.';
  end if;
  select * into signed from private.patrol_visit_signatures s where s.hit_id=target_hit_id;
  replay := found;
  if replay and (signed.officer_id<>actor or signed.assignment_id<>assignment or signed.signed_name<>officer_name) then
    raise invalid_parameter_value using message='The existing signature has different details. Refresh My Patrol.';
  elsif not replay then
    insert into private.patrol_visit_signatures(hit_id, assignment_id, officer_id, signed_name, request_id)
    values (target_hit_id,assignment,actor,officer_name,target_request_id) returning * into signed;
    insert into private.audit_events(auth_user_id, employee_id, schema_name, table_name, operation, row_id, new_record)
    values (auth.uid(),actor,'private','patrol_visit_signatures','sign',target_hit_id::text,
      jsonb_build_object('assignmentId',assignment,'requestId',target_request_id,'signedAt',signed.signed_at));
  end if;
  return jsonb_build_object('hitId',signed.hit_id,'signedAt',signed.signed_at,'signedName',signed.signed_name,'replay',replay);
end
$sign$;

create function public.submit_patrol_assignment(target_assignment_id uuid, target_request_id uuid, target_hit_ids uuid[])
returns jsonb language plpgsql security definer set search_path='' as $submit$
declare
  actor uuid := private.current_employee_id();
  receipt private.patrol_assignment_submissions%rowtype;
  pending uuid[];
  requested uuid[];
  next_revision integer;
  report_no text;
  replay boolean;
begin
  if actor is null or target_request_id is null or public.has_effective_permission('patrol.hits.complete') is not true then
    raise insufficient_privilege using message='Patrol hit completion access is required to submit.';
  end if;
  perform 1 from public.patrol_assignments a where a.id=target_assignment_id and a.employee_id=actor
    and a.status in ('active','completed') for no key update;
  if not found then raise insufficient_privilege using message='This patrol is not available to submit.'; end if;
  requested := array(select unnest(target_hit_ids) order by 1);
  if cardinality(requested)=0 then raise invalid_parameter_value using message='File a visit first.'; end if;
  select * into receipt from private.patrol_assignment_submissions r
    where r.officer_id=actor and r.request_id=target_request_id;
  if found and (receipt.assignment_id<>target_assignment_id or receipt.hit_ids<>requested) then
    raise invalid_parameter_value using message='This request does not match the original report.';
  end if;
  select * into receipt from private.patrol_assignment_submissions r
    where r.assignment_id=target_assignment_id and r.officer_id=actor and r.hit_ids=requested;
  replay := found;
  if not replay then
    pending := array(select h.id from public.patrol_hits h
      where h.assignment_id=target_assignment_id and h.submitted_by=actor
        and h.status='submitted' and h.invalidated_at is null
        and not exists (select from private.patrol_assignment_submissions r
          where r.assignment_id=target_assignment_id and h.id=any(r.hit_ids))
      order by h.id for share of h);
    if requested is distinct from pending then
      raise invalid_parameter_value using message='Filed visits changed. Refresh My Patrol and review them again.';
    end if;
    if (select count(*) from private.patrol_visit_signatures s where s.hit_id=any(pending)
        and s.assignment_id=target_assignment_id and s.officer_id=actor)<>cardinality(pending) then
      raise invalid_parameter_value using message='Sign each filed visit before submitting. Unfinished stops can stay open.';
    end if;
    select coalesce(max(r.revision),0)+1,max(r.report_number) filter (where r.revision=1)
    into next_revision,report_no from private.patrol_assignment_submissions r where r.assignment_id=target_assignment_id;
    if next_revision=1 then
      report_no := 'PAT-' || to_char(clock_timestamp() at time zone 'America/Denver','YYYYMMDD') || '-'
        || nextval('private.patrol_report_serial'::regclass)::text;
    else
      report_no := report_no || '-S' || (next_revision-1)::text;
    end if;
    insert into private.patrol_assignment_submissions(assignment_id,revision,officer_id,report_number,request_id,hit_ids)
    values (target_assignment_id,next_revision,actor,report_no,target_request_id,pending) returning * into receipt;
    insert into private.audit_events(auth_user_id, employee_id, schema_name, table_name, operation, row_id, new_record)
    values (auth.uid(),actor,'private','patrol_assignment_submissions','submit',report_no,
      jsonb_build_object('assignmentId',target_assignment_id,'revision',next_revision,'hitIds',pending,'requestId',target_request_id));
  end if;
  return jsonb_build_object('assignmentId',receipt.assignment_id,'reportNumber',receipt.report_number,
    'status',receipt.status,'revision',receipt.revision,'submittedAt',receipt.submitted_at,'replay',replay);
end
$submit$;

create function public.get_patrol_visit_receipts(target_assignment_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $receipts$
declare actor uuid := private.current_employee_id();
begin
  if actor is null or public.has_effective_permission('patrol.hits.complete') is not true
    or not exists(select from public.patrol_assignments a where a.id=target_assignment_id
      and a.employee_id=actor and a.status in ('active','completed')) then
    raise insufficient_privilege using message='Your patrol is not available.';
  end if;
  return jsonb_build_object(
    'assignmentId',target_assignment_id,'officerName',private.patrol_signer_v1(actor),
    'reports',coalesce((select jsonb_agg(jsonb_build_object(
      'reportNumber',r.report_number,'revision',r.revision,'status',r.status,
      'submittedAt',r.submitted_at,'hitIds',r.hit_ids) order by r.revision)
      from private.patrol_assignment_submissions r where r.assignment_id=target_assignment_id and r.officer_id=actor),'[]'::jsonb),
    'visits',coalesce((select jsonb_agg(jsonb_build_object('hitId',h.id,'signedAt',s.signed_at)
      order by h.created_at,h.id) from public.patrol_hits h
      left join private.patrol_visit_signatures s on s.hit_id=h.id and s.officer_id=actor
      where h.assignment_id=target_assignment_id and h.submitted_by=actor and h.status='submitted'
        and h.invalidated_at is null),'[]'::jsonb));
end
$receipts$;

revoke all on function public.sign_patrol_visit(uuid,text,uuid),public.submit_patrol_assignment(uuid,uuid,uuid[]),
  public.get_patrol_visit_receipts(uuid) from public,anon,authenticated,service_role;
grant execute on function public.sign_patrol_visit(uuid,text,uuid),public.submit_patrol_assignment(uuid,uuid,uuid[]),
  public.get_patrol_visit_receipts(uuid) to authenticated;

create or replace function public.service_complete_patrol_evidence_upload(
  target_actor_id uuid, target_evidence_id uuid, target_observed_byte_size bigint,
  target_observed_mime_type text, target_request_id text
) returns jsonb
language plpgsql
security definer
set search_path = ''
as $complete$
declare evidence_record public.patrol_hit_evidence%rowtype;
begin
  if (select auth.role()) is distinct from 'service_role' then raise insufficient_privilege using message = 'Service role required.'; end if;
  select * into evidence_record from public.patrol_hit_evidence where id = target_evidence_id for update;
  if not found or evidence_record.uploaded_by is distinct from target_actor_id
    or evidence_record.status not in ('pending_upload','stored') or evidence_record.deleted_at is not null then
    raise insufficient_privilege using message = 'This evidence upload is not available to you.';
  end if;
  if evidence_record.status = 'stored' then return jsonb_build_object('evidenceId', evidence_record.id, 'status', 'stored'); end if;
  if target_observed_byte_size is distinct from evidence_record.byte_size
      or lower(split_part(target_observed_mime_type, ';', 1)) is distinct from evidence_record.mime_type then
    raise exception using errcode = '22023', message = 'The stored evidence does not match the authorized file.';
  end if;
  update public.patrol_hit_evidence
    set status = 'stored', stored_at = now(),
        media_source = coalesce(media_source, 'unknown')
    where id = target_evidence_id;
  insert into private.audit_events(employee_id, request_id, schema_name, table_name, operation, row_id, new_record)
  values (target_actor_id, target_request_id, 'public', 'patrol_hit_evidence', 'store', target_evidence_id::text,
    jsonb_build_object('hitId', evidence_record.hit_id, 'kind', evidence_record.media_kind, 'byteSize', evidence_record.byte_size));
  return jsonb_build_object('evidenceId', target_evidence_id, 'status', 'stored');
end
$complete$;
revoke all on function public.service_complete_patrol_evidence_upload(uuid, uuid, bigint, text, text) from public, anon, authenticated;
grant execute on function public.service_complete_patrol_evidence_upload(uuid, uuid, bigint, text, text) to service_role;

-- Keep the Guard site rule identical in all employee projections. Work from the
-- employee passed to the mandatory-action gate, never from its service caller.
-- Helpers deliberately do not call effective permissions (that evaluates this gate).
create function private.guard_notice_visible_v1(viewer uuid, notice_id uuid)
returns boolean language sql stable security invoker set search_path='' as $scope$
  with current_sites as (
    select distinct coalesce(p.site_id,e.site_id) as site_id
    from public.shift_assignments own
    join public.shifts s on s.id=own.shift_id and s.canceled_at is null and s.ends_at>statement_timestamp()
    join public.schedules sc on sc.id=s.schedule_id and sc.status='published'
    left join public.posts p on p.id=s.post_id
    left join public.events e on e.id=s.event_id
    where own.employee_id=viewer and own.canceled_at is null and own.status in ('assigned','confirmed')
  )
  select exists (
    select from public.employees actor join public.announcements n on n.id=notice_id
    where actor.id=viewer and (
      actor.role::text<>'guard'
      or (
        (n.shift_id is null or exists (
          select from public.shifts offered
          join public.schedules sc on sc.id=offered.schedule_id and sc.status='published'
          left join public.posts p on p.id=offered.post_id
          left join public.events e on e.id=offered.event_id
          where offered.id=n.shift_id and offered.canceled_at is null and offered.ends_at>statement_timestamp()
            and coalesce(p.site_id,e.site_id) in (select site_id from current_sites)
        ))
        and (n.event_id is null or exists (
          select from public.events e where e.id=n.event_id and e.active and e.ends_at>statement_timestamp()
            and e.site_id in (select site_id from current_sites)
        ))
        and (n.audience_mode<>'sites' or exists (
          select from public.announcement_work_items w join public.posts p on p.id=any(w.audience_post_ids)
          where w.id=n.work_item_id and p.site_id in (select site_id from current_sites)
        ))
        and (n.kind::text not in ('open_shift','overtime','event') or n.shift_id is not null
          or n.event_id is not null or n.audience_mode='sites')
      )
    )
  )
$scope$;

create function private.guard_schedule_snapshot_v1(viewer uuid, snapshot jsonb)
returns jsonb language sql stable security invoker set search_path='' as $scope$
  select case when actor.role::text<>'guard' then snapshot else (
    select jsonb_agg(item.value order by item.ordinality)
    from jsonb_array_elements(snapshot) with ordinality item
    where exists (
      select from public.shift_assignments own
      join public.shifts s on s.id=own.shift_id and s.canceled_at is null
      join public.schedules sc on sc.id=s.schedule_id and sc.status in ('published','superseded','archived')
      where own.shift_id::text=item.value->>'shiftId' and own.employee_id=viewer
        and own.canceled_at is null and own.status in ('assigned','confirmed','completed')
    )
  ) end from public.employees actor where actor.id=viewer
$scope$;
revoke all on function private.guard_notice_visible_v1(uuid,uuid),private.guard_schedule_snapshot_v1(uuid,jsonb)
  from public,anon,authenticated,service_role;

-- Keep the installed learning, notice copy, HR and team-history behavior. Replace
-- only the two acknowledgment sources; refuse to migrate an unexpected reader.
do $scope_readers$
declare
  target regprocedure;
  body text;
  viewer text;
  notices constant text := 'from public.announcement_acknowledgments acknowledgment';
  schedules constant text := 'from public.schedule_acknowledgments acknowledgment';
  anchor constant text := 'where employee.id = private.current_employee_id()';
begin
  foreach target in array array[
    'public.get_employee_action_center()'::regprocedure,
    'public.get_employee_action_history(integer,integer,text,text,text,date,date,text)'::regprocedure,
    'private.employee_required_action_checkpoint_base_rows(uuid)'::regprocedure
  ] loop
    viewer := case when target='private.employee_required_action_checkpoint_base_rows(uuid)'::regprocedure
      then 'target_employee_id' else 'actor_id' end;
    body := pg_get_functiondef(target);
    if not (select prosecdef from pg_proc where oid=target)
      or cardinality(string_to_array(body,notices))<>2 or cardinality(string_to_array(body,schedules))<>2
      or position('acknowledgment.shifts_snapshot' in body)=0 then
      raise check_violation using message='Unexpected Guard acknowledgment reader definition.';
    end if;
    body := replace(body,'acknowledgment.shifts_snapshot','guard_projection.items');
    body := replace(body,notices,'from (select ack.* from public.announcement_acknowledgments ack'
      || ' where private.guard_notice_visible_v1(' || viewer || ',ack.announcement_id)) acknowledgment');
    body := replace(body,schedules,schedules || ' join lateral (select private.guard_schedule_snapshot_v1('
      || viewer || ',acknowledgment.shifts_snapshot) as items) guard_projection on guard_projection.items is not null');
    execute body;
  end loop;
  target := 'private.announcement_visible_to_current_user(public.announcements)'::regprocedure;
  body := pg_get_functiondef(target);
  if not (select prosecdef from pg_proc where oid=target) or cardinality(string_to_array(body,anchor))<>2 then
    raise check_violation using message='Unexpected Guard banner reader definition.';
  end if;
  execute replace(body,anchor,anchor || ' and private.guard_notice_visible_v1(employee.id,announcement.id)');
end
$scope_readers$;

create or replace function public.patrol_checkpoint_review_v1(target_assignment_ids uuid[], training_scope boolean)
returns jsonb language plpgsql stable security definer set search_path = '' as $review$
declare
  actor uuid := private.current_employee_id();
  management boolean;
  supervisor boolean;
  can_inspect boolean;
begin
  if actor is null or public.has_mfa() is not true or training_scope is null
     or not coalesce(cardinality(target_assignment_ids) between 1 and 50,false)
     or exists(select from private.training_accounts where employee_id = actor)
     or not coalesce(private.patrol_can_manage() or
       (public.has_effective_permission('patrol.operations.view') and public.has_effective_permission('patrol.exceptions.manage')),false)
     or not coalesce(public.has_effective_permission('patrol.view') or public.has_effective_permission('patrol.manage')
       or public.has_effective_permission('patrol.self.view'),false) then
    raise insufficient_privilege using message = 'Verified patrol review access required.';
  end if;
  with roles(code) as (
    select 'system_' || role::text from public.employees where id = actor
    union all
    select r.code from public.employee_access_roles m join public.access_roles r on r.id = m.role_id and r.active
      where m.employee_id = actor
  )
  select exists(select from roles where code in ('system_admin','operations_manager','custom_chief')),
    exists(select from roles where code in ('system_supervisor','supervisor'))
  into management, supervisor;
  if not (management or supervisor) then
    raise insufficient_privilege using message = 'Verified patrol reviewer required.';
  end if;
  can_inspect := coalesce(private.patrol_can_manage() or public.has_effective_permission('patrol.evidence.view'),false);
  -- PAT numbers, signatures and evidence never have their own weaker reader.
  -- The same actor, employee, site, training and historical supervisor predicates
  -- apply to each visit, even inside a report spanning more than one site.
  return coalesce((
    select jsonb_agg(jsonb_build_object('assignmentId', a.id, 'hitId', h.id, 'issues', flags.issues,
      'report', case when r.report_number is not null then jsonb_build_object(
        'reportNumber',r.report_number,'revision',r.revision,'submittedAt',r.submitted_at,'status',r.status,
        'signedName',sig.signed_name,'signedAt',sig.signed_at) end,
      'evidence',coalesce(evidence.details,'[]'::jsonb))
                     order by a.id,h.id)
    from public.patrol_assignments a
    join public.patrol_hits h on h.assignment_id = a.id and h.submitted_by = a.employee_id
    join public.patrol_route_stops s on s.id = h.stop_id and s.route_version_id = a.route_version_id and s.site_id is not null
    left join public.patrol_hit_obligations o on o.id = h.obligation_id and o.assignment_id = a.id and o.stop_id = h.stop_id
    left join private.patrol_visit_signatures sig on sig.hit_id=h.id and sig.assignment_id=a.id and sig.officer_id=a.employee_id
    left join private.patrol_assignment_submissions r on r.assignment_id=a.id and r.officer_id=a.employee_id and sig.hit_id=any(r.hit_ids)
    cross join lateral (
      select bool_or(e.status = 'pending_upload') pending,
        bool_or(e.status = 'stored' and e.media_kind = 'video' and e.duration_seconds is null) unknown_length,
        bool_or(e.status = 'stored' and (e.media_kind = 'photo' or e.duration_seconds between 1 and 3600)) verified,
        jsonb_agg(jsonb_build_object('evidenceId',e.id,'uploadedAt',e.stored_at,
          'capturedAt',e.captured_at,'mediaSource',coalesce(e.media_source,'unknown')) order by e.created_at,e.id)
          filter (where can_inspect and e.status='stored' and e.deleted_at is null and e.uploaded_by=a.employee_id) details
      from public.patrol_hit_evidence e where e.hit_id = h.id
    ) evidence
    cross join lateral (
      select array_remove(array[
        case when h.client_recorded_at is null then 'missing_time' end,
        case when h.classification = 'required' and h.client_recorded_at < o.due_start_at then 'early' end,
        case when h.classification = 'required' and h.client_recorded_at > o.due_end_at then 'late' end,
        case when h.location_status = 'outside_geofence' then 'location' end,
        case when s.latitude is null or h.location_status = 'not_configured' then 'location_not_configured' end,
        case when s.latitude is not null and h.location_status in ('unavailable','declined') then 'location_unverified' end,
        case when s.require_evidence and evidence.verified is not true then 'missing_media' end,
        case when evidence.pending then 'pending_upload' end,
        case when evidence.unknown_length then 'video_length' end
      ]::text[],null) || array(
        select f.exception_code from private.guard_workflow_exceptions f
        where f.hit_id=h.id and f.employee_id=a.employee_id and f.assignment_id=a.id
          and f.exception_code in ('checkpoint_not_open_yet','checkpoint_early_observation','checkpoint_spacing',
            'checkpoint_sequence','checkpoint_future_observation','patrol_schedule_reconciliation','required_media_missing',
            'short_observation_note','short_extra_reason')
        order by f.exception_code
      ) issues
    ) flags
    where a.id = any(target_assignment_ids) and a.status in ('active','completed')
      and a.employee_id <> actor and h.invalidated_at is null and h.status in ('draft','submitted')
      and training_scope = exists(select from private.training_accounts t where t.employee_id = a.employee_id)
      and training_scope = private.training_site_visible_v1(s.site_id)
      and (management or (s.site_id is not null and exists(
        select from private.employee_supervisor_assignments p
        where p.employee_id = a.employee_id and p.supervisor_employee_id = actor
          and isfinite(p.assigned_at) and p.assigned_at <= statement_timestamp()
          and p.assigned_at <= h.created_at)))
      and (cardinality(flags.issues)>0 or r.report_number is not null or evidence.details is not null)
  ), '[]'::jsonb);
end
$review$;
revoke all on function public.patrol_checkpoint_review_v1(uuid[],boolean) from public,anon,authenticated,service_role;
grant execute on function public.patrol_checkpoint_review_v1(uuid[],boolean) to authenticated;

create or replace function public.service_record_patrol_evidence_metadata(
  target_actor_id uuid,
  target_evidence_id uuid,
  target_captured_at timestamptz,
  target_media_source text
) returns void
language plpgsql
security definer
set search_path = ''
as $meta$
declare
  source_value text := nullif(btrim(coalesce(target_media_source, '')), '');
begin
  if (select auth.role()) is distinct from 'service_role' then
    raise insufficient_privilege using message = 'Service role required.';
  end if;
  update public.patrol_hit_evidence
    set captured_at = case when isfinite(target_captured_at) and target_captured_at<=clock_timestamp()
        then target_captured_at end,
        media_source = case when source_value in ('camera','library') then source_value else 'unknown' end
    where id = target_evidence_id and uploaded_by = target_actor_id and status='pending_upload'
      and captured_at is null and media_source is null and deleted_at is null;
end
$meta$;
revoke all on function public.service_record_patrol_evidence_metadata(uuid, uuid, timestamptz, text) from public, anon, authenticated;
grant execute on function public.service_record_patrol_evidence_metadata(uuid, uuid, timestamptz, text) to service_role;

commit;
