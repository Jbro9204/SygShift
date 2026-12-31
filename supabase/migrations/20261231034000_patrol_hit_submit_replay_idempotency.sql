begin;

-- Make public.save_patrol_hit idempotent when the same guard replays an already-submitted
-- checkpoint (by same target_hit_id or same target_idempotency_key with matching payload).
-- Conflicting payloads, different guards, and new submits against closed/waived obligations
-- continue to be rejected.
-- Forward-only and idempotent.

CREATE OR REPLACE FUNCTION public.save_patrol_hit(
  target_hit_id uuid,
  target_assignment_id uuid,
  target_stop_id uuid,
  target_obligation_id uuid,
  target_makeup_assignment_id uuid,
  target_classification text,
  target_outcome text,
  target_note text,
  target_extra_reason text,
  target_location_status text,
  target_latitude numeric,
  target_longitude numeric,
  target_accuracy_meters numeric,
  target_client_recorded_at timestamp with time zone,
  target_idempotency_key uuid,
  target_submit boolean DEFAULT false
)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  actor_id uuid := private.current_employee_id();
  can_manage boolean;
  assignment_record public.patrol_assignments%rowtype;
  prior public.patrol_hits%rowtype;
  stop_record public.patrol_route_stops%rowtype;
  expected_location text;
  norm_outcome text := nullif(target_outcome, '');
  norm_note text := nullif(btrim(coalesce(target_note, '')), '');
  norm_extra_reason text := nullif(btrim(coalesce(target_extra_reason, '')), '');
begin
  can_manage := coalesce(private.patrol_can_manage() or public.has_effective_permission('patrol.exceptions.manage'), false);
  if actor_id is null or (public.has_effective_permission('patrol.hits.complete') or can_manage) is not true
    or (target_classification = 'extra' and (public.has_effective_permission('patrol.hits.extra') or can_manage) is not true) then
    raise insufficient_privilege using message = 'Patrol Hit Completion permission is required.';
  end if;

  -- Serialize the receipt lookup with saves on this assignment, including
  -- different obligations sharing one spacing rule. A shared lock permits
  -- both sessions to observe a missing receipt before one closes the visit.
  select * into assignment_record from public.patrol_assignments
    where id = target_assignment_id and status = 'active' and (employee_id = actor_id or can_manage) for no key update;
  if not found then
    raise insufficient_privilege using message = 'This active patrol assignment is not available to you.';
  end if;

  if target_hit_id is not null and exists (
    select from public.patrol_hits h where h.submitted_by=actor_id and h.idempotency_key=target_idempotency_key
      and h.id<>target_hit_id
  ) then
    raise invalid_parameter_value using message='The checkpoint request key belongs to another visit.';
  end if;
  if target_submit then
    select * into prior from public.patrol_hits h
    where h.submitted_by=actor_id and h.status='submitted' and h.invalidated_at is null
      and ((target_hit_id is not null and h.id=target_hit_id)
        or (target_hit_id is null and h.idempotency_key=target_idempotency_key))
    for share;
    if found then
      select * into stop_record from public.patrol_route_stops
        where id=target_stop_id and route_version_id=assignment_record.route_version_id;
      if not found or row(prior.assignment_id, prior.stop_id, prior.obligation_id, prior.makeup_assignment_id,
          prior.classification, prior.outcome, prior.note, prior.extra_reason)
        is distinct from row(target_assignment_id, target_stop_id, target_obligation_id, target_makeup_assignment_id,
          target_classification, norm_outcome, norm_note, norm_extra_reason) then
        raise invalid_parameter_value using message='This checkpoint request differs from the saved record. Reopen the original checkpoint.';
      end if;

      -- A reopened draft does not expose GPS coordinates and may omit its
      -- observation time. For an explicit hit only, omitted immutable facts
      -- still belong to that visit. Never accept changed facts or round time.
      if target_hit_id is not null then
        target_client_recorded_at := coalesce(target_client_recorded_at, prior.client_recorded_at);
        if num_nonnulls(target_latitude, target_longitude, target_accuracy_meters)=0
            and target_location_status='unavailable' then
          target_latitude := prior.latitude;
          target_longitude := prior.longitude;
          target_accuracy_meters := prior.accuracy_meters;
          target_location_status := prior.location_status;
        end if;
      end if;
      expected_location := case when stop_record.latitude is null then 'not_configured'
        when target_latitude is null or target_longitude is null then
          case when target_location_status='declined' then 'declined' else 'unavailable' end
        else prior.location_status end;
      -- Match PostgreSQL's persisted numeric(9,6) and numeric(8,2), not the
      -- full precision of the browser's geolocation sample.
      if row(prior.location_status, prior.latitude, prior.longitude, prior.accuracy_meters, prior.client_recorded_at)
          is distinct from row(expected_location, round(target_latitude,6), round(target_longitude,6),
            round(target_accuracy_meters,2), target_client_recorded_at) then
        raise invalid_parameter_value using message='This checkpoint request differs from the saved record. Reopen the original checkpoint.';
      end if;
      return prior.id;
    end if;
  end if;

  return private.save_patrol_hit_before_continuity_v1(
    target_hit_id, target_assignment_id, target_stop_id, target_obligation_id,
    target_makeup_assignment_id, target_classification, target_outcome, target_note, target_extra_reason,
    target_location_status, target_latitude, target_longitude, target_accuracy_meters,
    target_client_recorded_at, target_idempotency_key, target_submit
  );
end;
$function$;

revoke all on function public.save_patrol_hit(
  uuid, uuid, uuid, uuid, uuid, text, text, text, text, text, numeric, numeric, numeric, timestamptz, uuid, boolean
) from public, anon;
grant execute on function public.save_patrol_hit(
  uuid, uuid, uuid, uuid, uuid, text, text, text, text, text, numeric, numeric, numeric, timestamptz, uuid, boolean
) to authenticated;

commit;
