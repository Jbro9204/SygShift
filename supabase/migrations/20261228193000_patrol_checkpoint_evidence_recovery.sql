begin;

-- One authorization per officer/request, bound to the exact draft and file.
-- No changes to existing evidence, assignments, obligations or storage policies.
create or replace function public.service_begin_patrol_evidence_upload(
  target_actor_id uuid, target_hit_id uuid, target_media_kind text,
  target_original_filename text, target_mime_type text, target_byte_size bigint,
  target_duration_seconds integer, target_idempotency_key uuid, target_request_id text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  checkpoint record;
  receipt public.patrol_hit_evidence%rowtype;
  new_id uuid := gen_random_uuid();
  max_seconds integer;
  replay boolean;
begin
  if (select auth.role()) is distinct from 'service_role' then
    raise insufficient_privilege using message = 'Service role required.';
  end if;
  select h.outcome, s.allow_photos, s.allow_videos, s.standard_video_limit_seconds, s.incident_video_limit_seconds
  into checkpoint
  from public.patrol_hits h
  join public.patrol_assignments a on a.id = h.assignment_id
  join public.patrol_route_stops s on s.id = h.stop_id
  where h.id = target_hit_id and h.status = 'draft' and a.status = 'active'
    and a.employee_id = target_actor_id and h.submitted_by = target_actor_id
  for share of h, a;
  if not found or ('patrol.evidence.upload' = any(private.employee_effective_permissions(target_actor_id))) is not true then
    raise insufficient_privilege using message = 'This checkpoint draft is not available for evidence.';
  end if;
  if target_idempotency_key is null or nullif(btrim(target_original_filename), '') is null
       or length(target_original_filename) > 255 or coalesce(target_byte_size, 0) < 1 then
    raise exception using errcode = '22023', message = 'Select a named, nonempty file for this checkpoint.';
  end if;
  if target_media_kind = 'photo' then
    if checkpoint.allow_photos is not true then
      raise exception using errcode = '22023', message = 'This stop does not allow photos.';
    elsif target_mime_type is null or target_mime_type not in ('image/jpeg', 'image/png', 'image/webp') or target_duration_seconds is not null then
      raise exception using errcode = '22023', message = 'Choose a JPEG, PNG or WebP checkpoint photo.';
    elsif target_byte_size > 26214400 then
      raise exception using errcode = '22023', message = 'Checkpoint photos must be 25 MiB or smaller.';
    end if;
  elsif target_media_kind = 'video' then
    max_seconds := case when checkpoint.outcome = 'incident' then checkpoint.incident_video_limit_seconds else checkpoint.standard_video_limit_seconds end;
    if checkpoint.allow_videos is not true or target_mime_type is null or target_mime_type not in ('video/mp4', 'video/webm', 'video/quicktime')
       or target_byte_size > 524288000 or max_seconds is null or target_duration_seconds is null or target_duration_seconds not between 1 and max_seconds then
      raise exception using errcode = '22023', message = 'Check the allowed video type, duration and 500 MiB size limit for this stop.';
    end if;
  else
    raise exception using errcode = '22023', message = 'Choose an approved photo or video.';
  end if;
  insert into public.patrol_hit_evidence(id, hit_id, media_kind, object_key, original_filename, mime_type, byte_size, duration_seconds, idempotency_key, uploaded_by)
  values (new_id, target_hit_id, target_media_kind,
    concat(target_actor_id, '/', target_hit_id, '/', new_id, '-', regexp_replace(regexp_replace(lower(target_original_filename), '[^a-z0-9._-]+', '-', 'g'), '[.]{2,}', '-', 'g')),
    target_original_filename, target_mime_type, target_byte_size, target_duration_seconds, target_idempotency_key, target_actor_id)
  on conflict (uploaded_by, idempotency_key) do nothing
  returning * into receipt;
  replay := not found;
  if replay then
    select * into receipt from public.patrol_hit_evidence
    where uploaded_by = target_actor_id and idempotency_key = target_idempotency_key for share;
    if not found or receipt.status not in ('pending_upload', 'stored')
       or row(receipt.hit_id, receipt.media_kind, receipt.original_filename, receipt.mime_type, receipt.byte_size, receipt.duration_seconds)
          is distinct from row(target_hit_id, target_media_kind, target_original_filename, target_mime_type, target_byte_size, target_duration_seconds) then
      raise exception using errcode = '22023', message = 'This upload request does not match the original checkpoint file.';
    end if;
  else
    insert into private.audit_events(employee_id, request_id, schema_name, table_name, operation, row_id, new_record)
    values (target_actor_id, target_request_id, 'public', 'patrol_hit_evidence', 'authorize_upload', receipt.id::text,
      jsonb_build_object('hitId', target_hit_id, 'kind', target_media_kind, 'mimeType', target_mime_type, 'byteSize', target_byte_size, 'durationSeconds', target_duration_seconds));
  end if;
  return jsonb_build_object('evidenceId', receipt.id, 'bucket', receipt.bucket_name, 'objectKey', receipt.object_key, 'replay', replay, 'status', receipt.status);
end
$$;
revoke all on function public.service_begin_patrol_evidence_upload(uuid,uuid,text,text,text,bigint,integer,uuid,text) from public,anon,authenticated;
grant execute on function public.service_begin_patrol_evidence_upload(uuid,uuid,text,text,text,bigint,integer,uuid,text) to service_role;

-- On reopening, the browser has no copy of protected coordinates. Restore the
-- observation inside the existing private save routine *before* it computes
-- distance, updates the row and writes the audit. Do not alter the public
-- continuity checks, historical observations, permissions or assignment data.
do $retain_observation$
declare
  routine regprocedure := 'private.save_patrol_hit_before_continuity_v1(uuid,uuid,uuid,uuid,uuid,text,text,text,text,text,numeric,numeric,numeric,timestamptz,uuid,boolean)'::regprocedure;
  definition text;
  anchor constant text := '  if stop_record.latitude is null then';
  replay_anchor constant text := '    ) on conflict (submitted_by, idempotency_key) do update set updated_at = now()';
begin
  select replace(pg_get_functiondef(p.oid), E'\r\n', E'\n') into definition
  from pg_proc p where p.oid = routine and p.prosecdef and p.provolatile = 'v'
    and p.proconfig = array['search_path=""']::text[]
    and encode(sha256(convert_to(replace(p.prosrc, E'\r\n', E'\n'), 'UTF8')), 'hex')
      = '2d723fb69e943a9e86398b26bf15dc3f535f7f6ddf6ca065d5fb98068d323458';
  if definition is null or position(anchor in definition) = 0 or position(replay_anchor in definition) = 0 then
    raise check_violation using message = 'The reviewed checkpoint observation source changed.';
  end if;
  definition := replace(definition, anchor, $restore$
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
$restore$ || anchor);
  definition := replace(definition, replay_anchor, replay_anchor || $replay$
    where patrol_hits.status = 'draft' and not target_submit
      and row(patrol_hits.assignment_id,patrol_hits.stop_id,patrol_hits.obligation_id,patrol_hits.makeup_assignment_id,patrol_hits.classification,
              patrol_hits.outcome,patrol_hits.note,patrol_hits.extra_reason,patrol_hits.client_recorded_at,patrol_hits.location_status,
              patrol_hits.latitude,patrol_hits.longitude,patrol_hits.accuracy_meters)
          is not distinct from row(excluded.assignment_id,excluded.stop_id,excluded.obligation_id,excluded.makeup_assignment_id,excluded.classification,
              excluded.outcome,excluded.note,excluded.extra_reason,excluded.client_recorded_at,excluded.location_status,
              excluded.latitude,excluded.longitude,excluded.accuracy_meters)$replay$);
  definition := replace(definition, '    returning id into saved_hit_id;', $guard$
    returning id into saved_hit_id;
    if not found then
      raise exception using errcode = '22023', message = 'This checkpoint request differs from the saved record. Reopen the original checkpoint.';
    end if;$guard$);
  if position('This checkpoint request differs' in definition) = 0 then
    raise check_violation using message = 'The reviewed checkpoint retry source changed.';
  end if;
  -- Only required visits populate obligation_record. PL/pgSQL can try to
  -- resolve its fields before evaluating an AND for extra and makeup visits.
  definition := replace(definition, '    if target_classification = ''required'' and obligation_record.minimum_spacing_minutes',
    E'    if target_classification = ''required'' then\n    if obligation_record.minimum_spacing_minutes');
  definition := replace(definition, '    if target_classification = ''required'' and obligation_record.sequence_required',
    '    if obligation_record.sequence_required');
  definition := replace(definition, '    select count(*) into stored_evidence_count',
    E'    end if;\n    select count(*) into stored_evidence_count');
  execute definition;
end
$retain_observation$;

commit;
