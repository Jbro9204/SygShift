begin;

-- The schedule reconciler changes an overdue obligation to "missed" as
-- soon as the workspace opens. Keep that service decision intact. A Guard
-- still on the assigned shift can file the first late observation only.
create function private.patrol_late_filing_open_v1(slot uuid, officer uuid)
returns boolean language sql security invoker set search_path='' as $eligible$
  select exists (
    select from public.patrol_hit_obligations o
    join public.patrol_assignments a on a.id=o.assignment_id and a.status='active' and a.employee_id=officer
    join public.shifts s on s.id=private.patrol_effective_shift_id_v1(a.id)
      and s.canceled_at is null and s.starts_at<=clock_timestamp() and s.ends_at>clock_timestamp()
    join public.schedules sc on sc.id=s.schedule_id and sc.status='published'
    join public.shift_assignments sa on sa.shift_id=s.id and sa.employee_id=officer
      and sa.canceled_at is null and sa.status in ('assigned','confirmed')
    where o.id=slot and o.status='missed' and o.completed_hit_id is null
      and o.source='route_plan' and o.recovery_hit_window_id is null
      and isfinite(o.due_end_at) and o.due_end_at<clock_timestamp()
      and private.patrol_assignment_needs_schedule_review_v1(a.id) is false
      and not exists(select from public.patrol_makeup_assignments m
        where m.obligation_id=o.id and m.status in ('assigned','completed'))
      and not exists(select from public.patrol_hits h
        where h.obligation_id=o.id and h.status='submitted' and h.invalidated_at is null)
  )
$eligible$;
revoke all on function private.patrol_late_filing_open_v1(uuid,uuid) from public,anon,authenticated,service_role;

-- Preserve the exact installed writer, its ACLs and the route/shift projection.
-- Fail closed if an anchor changed. Validate after locking the obligation and
-- again on final submission; even an on-time draft filed after reconciliation
-- stays missed, never credited or counted as vacancy recovery.
do $late$
declare
  writer regprocedure := 'private.save_patrol_hit_before_continuity_v1(uuid,uuid,uuid,uuid,uuid,text,text,text,text,text,numeric,numeric,numeric,timestamptz,uuid,boolean)'::regprocedure;
  reader regprocedure := 'private.get_patrol_workspace_before_continuity_v1()'::regprocedure;
  save_body text:=pg_get_functiondef(writer);
  read_body text:=pg_get_functiondef(reader);
  lock_anchor constant text:=$lock$and o.status in ('scheduled','due','late') and o.completed_hit_id is null
      for update;
    if not found then$lock$;
  late_anchor constant text:='if target_client_recorded_at > obligation_record.due_end_at then';
  read_anchor constant text:=$read$'completedHitId', obligation.completed_hit_id,$read$;
  owner_anchor constant text:=$owner$'status', hit.status,$owner$;
  note_anchor constant text:='private.patrol_note_is_meaningful(target_note)';
begin
  if cardinality(string_to_array(save_body,lock_anchor))<>2
    or cardinality(string_to_array(save_body,late_anchor))<>2
    or cardinality(string_to_array(save_body,note_anchor))<>2
    or cardinality(string_to_array(read_body,owner_anchor))<>2
    or cardinality(string_to_array(read_body,read_anchor))<>2 then
    raise check_violation using message='Unexpected patrol visit or workspace definition.';
  end if;
  save_body:=replace(save_body,lock_anchor,$lock$and o.status in ('scheduled','due','late','missed') and o.completed_hit_id is null
      for update;
    if not found or (exists(select from public.patrol_hit_obligations o where o.id=target_obligation_id and o.status='missed')
      and not private.patrol_late_filing_open_v1(target_obligation_id,actor_id)) then$lock$);
  save_body:=replace(save_body,note_anchor,$note$private.patrol_note_is_meaningful(case
    when target_note ~ '^(Checked|Attempted access): ' and strpos(target_note,E'\nFound: ')>0
      then split_part(split_part(target_note,E'\nFound: ',2),E'\nAction: ',1)
    else target_note end)$note$);
  execute replace(save_body,late_anchor,
    $condition$if obligation_record.status='missed' or target_client_recorded_at > obligation_record.due_end_at then$condition$);
  read_body:=replace(read_body,owner_anchor,owner_anchor || $owner$
            'officerFiled', hit.submitted_by=assignment.employee_id and hit.invalidated_at is null,$owner$);
  execute replace(read_body,read_anchor,read_anchor || $read$
            'lateFilingAllowed', case when obligation.status='missed' and assignment.employee_id=actor_id
              then private.patrol_late_filing_open_v1(obligation.id,actor_id) else false end,$read$);
end
$late$;

-- The operational obligation remains a service-credit decision. A filed visit
-- is the existing officer-submitted hit, never a second completion write.
-- Only the officer's original actions count for timing. Neither shift start,
-- completed uploads nor later edits/retries are an arrival or departure.
create table private.patrol_hit_timing (
  hit_id uuid primary key references public.patrol_hits(id),
  started_at timestamptz,
  ended_at timestamptz,
  duration_seconds integer,
  schedule_relation text not null check (schedule_relation in ('early','late','on_time','unknown','unscheduled')),
  recorded_at timestamptz not null default clock_timestamp()
);
create table private.patrol_visit_revisions (
  request_id uuid primary key,
  hit_id uuid not null references public.patrol_hits(id),
  officer_id uuid not null references public.employees(id),
  prior_observation jsonb not null,
  observation jsonb not null,
  prior_signature jsonb,
  revised_at timestamptz not null default clock_timestamp()
);
create index patrol_visit_revisions_hit_idx on private.patrol_visit_revisions(hit_id);
alter table private.patrol_hit_timing enable row level security;
alter table private.patrol_hit_timing force row level security;
alter table private.patrol_visit_revisions enable row level security;
alter table private.patrol_visit_revisions force row level security;
revoke all on private.patrol_hit_timing, private.patrol_visit_revisions from public,anon,authenticated,service_role;

-- The Guard saves a draft, uploads any proof, then files that exact draft.
-- Reuse the installed writer's idempotency, continuity, GPS and evidence
-- checks. Photo counts are advisory and are evaluated AFTER service credit.
create function public.file_patrol_visit_v1(
  target_assignment_id uuid, target_hit_id uuid, target_idempotency_key uuid,
  target_outcome text, target_note text, target_extra_reason text,
  target_finished_at timestamptz, target_continuous boolean
) returns uuid language plpgsql security definer set search_path='' as $file$
declare
  actor uuid:=private.current_employee_id();
  visit public.patrol_hits%rowtype;
  saved uuid;
  photos integer;
  started timestamptz;
  finished timestamptz;
  relation text;
  shift uuid;
begin
  if actor is null or target_idempotency_key is null or public.has_effective_permission('patrol.hits.complete') is not true then
    raise insufficient_privilege using message='Patrol hit completion access required.';
  end if;
  select a.shift_id into shift from public.patrol_assignments a where a.id=target_assignment_id
    and a.employee_id=actor and a.status='active' for no key update;
  if not found then raise insufficient_privilege using message='This patrol is not available.'; end if;
  select * into visit from public.patrol_hits h where h.id=target_hit_id and h.assignment_id=target_assignment_id
    and h.submitted_by=actor and h.status in ('draft','submitted') and h.invalidated_at is null for update;
  if not found or row(visit.outcome,visit.note,visit.extra_reason) is distinct from
    row(target_outcome,nullif(btrim(target_note),''),nullif(btrim(target_extra_reason),'')) then
    raise invalid_parameter_value using message='This visit changed. Reopen My Patrol and review the saved details.';
  end if;
  saved:=public.save_patrol_hit(visit.id,visit.assignment_id,visit.stop_id,visit.obligation_id,visit.makeup_assignment_id,
    visit.classification,visit.outcome,visit.note,visit.extra_reason,visit.location_status,visit.latitude,
    visit.longitude,visit.accuracy_meters,visit.client_recorded_at,target_idempotency_key,true);
  if saved is distinct from visit.id then raise check_violation using message='Unexpected checkpoint receipt.'; end if;
  if visit.status='submitted' then return saved; end if;

  if isfinite(visit.client_recorded_at) and visit.client_recorded_at between '2000-01-01'::timestamptz and clock_timestamp() then
    started:=visit.client_recorded_at;
  end if;
  if isfinite(target_finished_at) and target_finished_at between started and clock_timestamp() then
    finished:=target_finished_at;
  end if;
  if visit.classification='required' then
    select case when started is null or o.due_start_at is null or o.due_end_at is null then 'unknown'
      when started<o.due_start_at then 'early' when started>o.due_end_at then 'late' else 'on_time' end
      into relation from public.patrol_hit_obligations o where o.id=visit.obligation_id and o.assignment_id=visit.assignment_id;
  else
    relation:='unscheduled';
  end if;
  insert into private.patrol_hit_timing(hit_id,started_at,ended_at,duration_seconds,schedule_relation)
  values (saved,started,finished,case when target_continuous and finished-started between interval '0' and interval '24 hours'
      then floor(extract(epoch from finished-started))::integer end,coalesce(relation,'unknown'));
  select count(*) into photos from public.patrol_hit_evidence e where e.hit_id=saved and e.uploaded_by=actor
    and e.media_kind='photo' and e.status='stored' and e.deleted_at is null;
  if photos<2 and exists(select from public.patrol_route_stops where id=visit.stop_id and allow_photos) then
    perform private.record_guard_workflow_exception_v1(actor,shift,visit.assignment_id,saved,
      'fewer_than_two_photos',jsonb_build_object('photoCount',photos));
  end if;
  return saved;
end
$file$;
revoke all on function public.file_patrol_visit_v1(uuid,uuid,uuid,text,text,text,timestamptz,boolean) from public,anon,authenticated,service_role;
grant execute on function public.file_patrol_visit_v1(uuid,uuid,uuid,text,text,text,timestamptz,boolean) to authenticated;

-- Filed edits never reopen a credited obligation or replace its GPS,
-- evidence, timing or receipt. Signing, filing, editing and PAT submission
-- all serialize on the assignment before inspecting the visit.
create function public.revise_patrol_visit_v1(
  target_hit_id uuid, expected_observation jsonb, target_outcome text,
  target_note text, target_extra_reason text, target_request_id uuid
) returns uuid language plpgsql security definer set search_path='' as $edit$
declare
  actor uuid:=private.current_employee_id();
  assignment public.patrol_assignments%rowtype;
  visit public.patrol_hits%rowtype;
  previous private.patrol_visit_revisions%rowtype;
  original jsonb;
  revised jsonb;
  signature jsonb;
begin
  if actor is null or target_request_id is null or public.has_effective_permission('patrol.hits.complete') is not true then
    raise insufficient_privilege using message='Patrol hit completion access required.';
  end if;
  select a.* into assignment from public.patrol_assignments a join public.patrol_hits h on h.assignment_id=a.id
    where h.id=target_hit_id and h.submitted_by=actor and a.employee_id=actor and a.status='active'
    for no key update of a;
  select * into visit from public.patrol_hits h where h.id=target_hit_id and h.assignment_id=assignment.id
    and h.submitted_by=actor and h.invalidated_at is null and h.status='submitted' for update;
  if not found or (visit.classification='extra' and public.has_effective_permission('patrol.hits.extra') is not true) then
    raise insufficient_privilege using message='Only your own active filed visit can be revised.';
  end if;
  target_note:=nullif(btrim(target_note),'');
  target_extra_reason:=nullif(btrim(target_extra_reason),'');
  if target_outcome is null or target_outcome not in ('secure','attention_needed','incident','unable_to_access','other')
    or (visit.classification<>'extra' and target_extra_reason is not null) then
    raise invalid_parameter_value using message='Check the outcome and extra visit reason.';
  end if;
  original:=jsonb_build_object('outcome',visit.outcome,'note',visit.note,'extraReason',visit.extra_reason);
  revised:=jsonb_build_object('outcome',target_outcome,'note',target_note,'extraReason',target_extra_reason);
  select * into previous from private.patrol_visit_revisions where request_id=target_request_id;
  if found then
    if previous.hit_id<>target_hit_id or previous.officer_id<>actor or previous.observation<>revised
      or previous.prior_observation is distinct from expected_observation then
      raise invalid_parameter_value using message='This edit request belongs to another revision.';
    end if;
    return visit.id;
  end if;
  if exists(select from private.patrol_assignment_submissions r where r.assignment_id=assignment.id
      and visit.id=any(r.hit_ids)) then
    raise invalid_parameter_value using message='This visit is part of a submitted patrol and cannot be changed.';
  end if;
  if original is distinct from expected_observation then
    raise invalid_parameter_value using message='This visit changed. Reopen My Patrol and review the saved details.';
  end if;
  if original=revised then return visit.id; end if;
  delete from private.patrol_visit_signatures s where s.hit_id=visit.id returning to_jsonb(s) into signature;
  insert into private.patrol_visit_revisions(request_id,hit_id,officer_id,prior_observation,observation,prior_signature)
    values(target_request_id,visit.id,actor,original,revised,signature);
  update public.patrol_hits set note=target_note,outcome=target_outcome,extra_reason=target_extra_reason,updated_at=clock_timestamp()
    where id=visit.id;
  if private.patrol_note_is_meaningful(target_note) is not true then
    perform private.record_guard_workflow_exception_v1(actor,assignment.shift_id,assignment.id,visit.id,
      'short_observation_note',jsonb_build_object('noteLength',length(coalesce(target_note,''))));
  end if;
  if visit.classification='extra' and length(coalesce(target_extra_reason,''))<12 then
    perform private.record_guard_workflow_exception_v1(actor,assignment.shift_id,assignment.id,visit.id,
      'short_extra_reason',jsonb_build_object('reasonLength',length(coalesce(target_extra_reason,''))));
  end if;
  insert into private.audit_events(auth_user_id,employee_id,schema_name,table_name,operation,row_id,new_record)
    values(auth.uid(),actor,'private','patrol_visit_revisions','revise',target_request_id::text,
      jsonb_build_object('hitId',visit.id,'assignmentId',assignment.id,'signatureArchived',signature is not null));
  return visit.id;
end
$edit$;
revoke all on function public.revise_patrol_visit_v1(uuid,jsonb,text,text,text,uuid) from public,anon,authenticated,service_role;
grant execute on function public.revise_patrol_visit_v1(uuid,jsonb,text,text,text,uuid) to authenticated;

-- Bind the signature to exactly what was displayed. Older apps may sign
-- unedited visits but cannot reinstate a signature on changed content.
create function public.sign_patrol_visit_v2(target_hit_id uuid, target_signed_name text, target_request_id uuid, expected_observation jsonb)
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
  if exists(select from private.patrol_visit_revisions r where r.officer_id=actor
       and (r.prior_signature->>'request_id'=target_request_id::text or (expected_observation is null and r.hit_id=target_hit_id)))
     or (expected_observation is not null and not exists(
       select from public.patrol_hits h where h.id=target_hit_id and
       jsonb_build_object('outcome',h.outcome,'note',h.note,'extraReason',h.extra_reason)=expected_observation)) then
    raise invalid_parameter_value using message='This visit was revised. Refresh My Patrol before signing again.';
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
revoke all on function public.sign_patrol_visit_v2(uuid,text,uuid,jsonb) from public,anon,authenticated,service_role;
grant execute on function public.sign_patrol_visit_v2(uuid,text,uuid,jsonb) to authenticated;
create or replace function public.sign_patrol_visit(target_hit_id uuid,target_signed_name text,target_request_id uuid)
returns jsonb language sql security definer set search_path='' as $legacy$
  select public.sign_patrol_visit_v2(target_hit_id,target_signed_name,target_request_id,null)
$legacy$;
revoke all on function public.sign_patrol_visit(uuid,text,uuid) from public,anon,authenticated,service_role;
grant execute on function public.sign_patrol_visit(uuid,text,uuid) to authenticated;

-- Keep one scoped reviewer: PAT receipts, evidence, timing, and flags use
-- the same permission, training/site, supervisor-history and validity filters.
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
      'timing',case when t.hit_id is not null then jsonb_build_object('startedAt',t.started_at,
        'endedAt',t.ended_at,'durationSeconds',t.duration_seconds,'scheduleRelation',t.schedule_relation) end,
      'report', case when r.report_number is not null then jsonb_build_object(
        'reportNumber',r.report_number,'revision',r.revision,'submittedAt',r.submitted_at,'status',r.status,
        'signedName',sig.signed_name,'signedAt',sig.signed_at) end,
      'evidence',coalesce(evidence.details,'[]'::jsonb))
                     order by a.id,h.id)
    from public.patrol_assignments a
    join public.patrol_hits h on h.assignment_id = a.id and h.submitted_by = a.employee_id
    join public.patrol_route_stops s on s.id = h.stop_id and s.route_version_id = a.route_version_id and s.site_id is not null
    left join public.patrol_hit_obligations o on o.id = h.obligation_id and o.assignment_id = a.id and o.stop_id = h.stop_id
    left join private.patrol_hit_timing t on t.hit_id=h.id and h.status='submitted'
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
        case when h.classification = 'required' and (h.client_recorded_at > o.due_end_at or
          exists(select from private.guard_workflow_exceptions f where f.hit_id=h.id and f.exception_code='late')) then 'late' end,
        case when h.location_status = 'outside_geofence' then 'location' end,
        -- The other Guard client formats notes as Checked/Found/Action.
        -- Do not count the site name or canned response as officer detail.
        case when private.patrol_note_is_meaningful(case
          when h.note ~ '^(Checked|Attempted access): ' and strpos(h.note,E'\nFound: ')>0
            then split_part(split_part(h.note,E'\nFound: ',2),E'\nAction: ',1)
          else h.note end) is not true then 'short_observation_note' end,
        case when h.classification='extra' and length(btrim(coalesce(h.extra_reason,'')))<12 then 'short_extra_reason' end,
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
            'fewer_than_two_photos')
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
      and (cardinality(flags.issues)>0 or r.report_number is not null or evidence.details is not null or t.hit_id is not null)
  ), '[]'::jsonb);
end
$review$;
revoke all on function public.patrol_checkpoint_review_v1(uuid[],boolean) from public,anon,authenticated,service_role;
grant execute on function public.patrol_checkpoint_review_v1(uuid[],boolean) to authenticated;

commit;
