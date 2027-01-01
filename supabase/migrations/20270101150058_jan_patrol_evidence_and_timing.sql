begin;

-- Server-verified ownership; PAT snapshots stay immutable. Lock in the same
-- assignment -> visit order used by signing, filing and PAT submission.
create function private.lock_patrol_media_v1(officer uuid, hit uuid)
returns void language plpgsql security definer set search_path='' as $lock$
declare
  assigned uuid;
begin
  select a.id into assigned from public.patrol_assignments a join public.patrol_hits h on h.assignment_id=a.id
    where h.id=hit and a.employee_id=officer and a.status='active' for no key update of a;
  perform 1 from public.patrol_hits h where h.id=hit and h.assignment_id=assigned and h.submitted_by=officer
    and h.invalidated_at is null and h.status in ('draft','submitted')
    and not exists(select from private.patrol_assignment_submissions r where r.assignment_id=assigned and hit=any(r.hit_ids))
    for update;
  if not found or ('patrol.evidence.upload'=any(private.employee_effective_permissions(officer))) is not true then
    raise insufficient_privilege using message='Only your own visit before patrol submission can accept evidence.';
  end if;
end
$lock$;
revoke all on function private.lock_patrol_media_v1(uuid,uuid) from public,anon,authenticated,service_role;

-- An authorized but interrupted upload is not evidence. Invalidate the old
-- signature only on transition to stored, retaining the signed revision.
do $patch$
declare
  src text;
  anchor text;
begin
  src:=pg_get_functiondef('public.service_begin_patrol_evidence_upload(uuid,uuid,text,text,text,bigint,integer,uuid,text)'::regprocedure);
  anchor:='select h.outcome, s.allow_photos';
  if cardinality(string_to_array(src,anchor))<>2 or cardinality(string_to_array(src,'h.status = ''draft'''))<>2 then
    raise check_violation using message='Patrol upload authorization changed.';
  end if;
  src:=replace(src,anchor,'perform private.lock_patrol_media_v1(target_actor_id,target_hit_id); '||anchor);
  execute replace(src,'h.status = ''draft''','h.status in (''draft'',''submitted'')');
  src:=pg_get_functiondef('public.service_complete_patrol_evidence_upload(uuid,uuid,bigint,text,text)'::regprocedure);
  anchor:='select * into evidence_record from public.patrol_hit_evidence where id = target_evidence_id for update;';
  if cardinality(string_to_array(src,anchor))<>2 or cardinality(string_to_array(src,'update public.patrol_hit_evidence'))<>2 then
    raise check_violation using message='Patrol upload completion changed.';
  end if;
  src:=replace(src,anchor,$guard$
  select * into evidence_record from public.patrol_hit_evidence where id=target_evidence_id and uploaded_by=target_actor_id;
  if found and evidence_record.status='pending_upload' then
    perform private.lock_patrol_media_v1(target_actor_id,evidence_record.hit_id);
  end if;
  $guard$||anchor);
  execute replace(src,'update public.patrol_hit_evidence',$clear$
  with removed as (
    delete from private.patrol_visit_signatures sig where sig.hit_id=evidence_record.hit_id and sig.officer_id=target_actor_id
      returning to_jsonb(sig) as signature
  ), current_hit as (
    select jsonb_build_object('outcome',h.outcome,'note',h.note,'extraReason',h.extra_reason) as snapshot
      from public.patrol_hits h where h.id=evidence_record.hit_id and h.status='submitted'
  )
  insert into private.patrol_visit_revisions(request_id,hit_id,officer_id,prior_observation,observation,prior_signature)
    select gen_random_uuid(),evidence_record.hit_id,target_actor_id,snapshot,
      snapshot||jsonb_build_object('addedEvidenceId',target_evidence_id),signature
    from current_hit left join removed on true;
  update public.patrol_hit_evidence$clear$);
end
$patch$;

do $bind$
declare
  src text:=pg_get_functiondef('public.sign_patrol_visit_v2(uuid,text,uuid,jsonb)'::regprocedure);
  anchor text:='if exists(select from private.patrol_visit_revisions r where r.officer_id=actor';
begin
  if cardinality(string_to_array(src,anchor))<>2 then raise check_violation using message='Signature boundary changed.'; end if;
  execute replace(src,anchor,$expected$
  if coalesce(expected_observation ? 'evidenceIds',false) or exists(
      select from private.patrol_visit_revisions r where r.hit_id=target_hit_id and r.observation ? 'addedEvidenceId') then
    if expected_observation->'evidenceIds' is distinct from (
        select coalesce(jsonb_agg(e.id order by e.id),'[]'::jsonb)
        from public.patrol_hit_evidence e where e.hit_id=target_hit_id and e.uploaded_by=actor
          and e.status='stored' and e.deleted_at is null) then
      raise invalid_parameter_value using message='This visit was revised. Review its evidence before signing.';
    end if;
    expected_observation:=expected_observation-'evidenceIds';
  end if;
  $expected$||anchor);
end
$bind$;

-- Short notes are review hints, never a rejection or denial of credit.
create function private.patrol_detail_sufficient_v1(note text)
returns boolean language sql immutable set search_path='' as $detail$
  select length(regexp_replace(coalesce(note,''),'[[:space:]]+','','g'))>=30
    and private.patrol_note_is_meaningful(note) is true
$detail$;
revoke all on function private.patrol_detail_sufficient_v1(text) from public,anon,authenticated,service_role;

-- For equal windows spread only the advisory target across the window.
-- Distinct configured windows remain authoritative; no opening/closing,
-- entitlement or actual service credit is moved.
create function private.patrol_suggested_at_v1(obligation uuid)
returns timestamptz language sql stable security definer set search_path='' as $slot$
  select cur.due_start_at + (cur.due_end_at-cur.due_start_at) *
    (count(*) filter(where (sib.hit_number,sib.requirement_id,sib.id)<(cur.hit_number,cur.requirement_id,cur.id))::double precision
      / greatest(count(*),1))
  from public.patrol_hit_obligations cur join public.patrol_hit_obligations sib
    on sib.assignment_id=cur.assignment_id and sib.stop_id=cur.stop_id
    and sib.due_start_at=cur.due_start_at and sib.due_end_at=cur.due_end_at
    and sib.source='route_plan' and sib.status not in ('waived','canceled')
  where cur.id=obligation and cur.source='route_plan'
  group by cur.id
$slot$;
revoke all on function private.patrol_suggested_at_v1(uuid) from public,anon,authenticated,service_role;

do $advice$
declare
  routine regprocedure;
  src text;
begin
  foreach routine in array array[
    'public.revise_patrol_visit_v1(uuid,jsonb,text,text,text,uuid)'::regprocedure,
    'public.patrol_checkpoint_review_v1(uuid[],boolean)'::regprocedure
  ] loop
    src:=pg_get_functiondef(routine);
    if cardinality(string_to_array(src,'private.patrol_note_is_meaningful('))<>2 then
      raise check_violation using message='Patrol observation hint changed.';
    end if;
    src:=replace(src,'private.patrol_note_is_meaningful(','private.patrol_detail_sufficient_v1(');
    if routine='public.patrol_checkpoint_review_v1(uuid[],boolean)'::regprocedure then
      if position('h.client_recorded_at < o.due_start_at' in src)=0 or position('''scheduleRelation'',t.schedule_relation' in src)=0 then
        raise check_violation using message='Patrol observation review changed.';
      end if;
      src:=replace(src,'h.client_recorded_at < o.due_start_at','h.client_recorded_at < coalesce(private.patrol_suggested_at_v1(o.id),o.due_start_at)');
      src:=replace(src,'''scheduleRelation'',t.schedule_relation',$relation$'scheduleRelation',case
        when t.schedule_relation='on_time' and t.started_at<private.patrol_suggested_at_v1(o.id) then 'early'
        else t.schedule_relation end$relation$);
    end if;
    execute src;
  end loop;
  src:=pg_get_functiondef('public.file_patrol_visit_v1(uuid,uuid,uuid,text,text,text,timestamptz,boolean)'::regprocedure);
  if cardinality(string_to_array(src,'started<o.due_start_at'))<>2 then raise check_violation using message='Visit timing changed.'; end if;
  execute replace(src,'started<o.due_start_at','started<coalesce(private.patrol_suggested_at_v1(o.id),o.due_start_at)');
end
$advice$;

-- A joint patrol is a projection of employee-owned ledgers, not a new
-- assignment or a change to scheduling. Only current, authorized members
-- of the same published occurrence and identical stop plan participate.
create function private.patrol_team_ids_v1(target_assignment_id uuid)
returns uuid[] language sql stable security definer set search_path='' as $members$
  with base as (
    select a.*,private.patrol_effective_shift_id_v1(a.id) shift_key
    from public.patrol_assignments a where a.id=target_assignment_id and a.status in ('active','completed')
  ), eligible as (
    select a.id,a.employee_id,b.shift_key from base b
      join public.patrol_assignments a on a.route_version_id=b.route_version_id
        and a.route_id=b.route_id and a.service_date=b.service_date and a.status in ('active','completed')
        and private.patrol_effective_shift_id_v1(a.id)=b.shift_key
      join public.shifts sh on sh.id=b.shift_key and sh.canceled_at is null
      join public.schedules sc on sc.id=sh.schedule_id and sc.status='published'
    where private.patrol_assignment_needs_schedule_review_v1(a.id) is false
      and private.patrol_assignment_shift_is_authorized_v1(a.id,b.shift_key,a.employee_id)
      and exists(select from public.shift_assignments sa where sa.shift_id=sh.id and sa.employee_id=a.employee_id
        and sa.status in ('assigned','confirmed','completed') and sa.canceled_at is null)
      and exists(select from private.training_accounts t where t.employee_id=b.employee_id)
          =exists(select from private.training_accounts t where t.employee_id=a.employee_id)
  ), plans as (
    select e.id,e.employee_id,jsonb_agg(jsonb_build_array(s.site_id,o.stop_id,o.requirement_id,o.hit_number,o.due_start_at,o.due_end_at)
      order by o.stop_id,o.requirement_id,o.hit_number) plan
    from eligible e join public.patrol_hit_obligations o on o.assignment_id=e.id and o.source='route_plan'
      join public.patrol_route_stops s on s.id=o.stop_id
    group by e.id,e.employee_id
    having bool_and(s.site_id is not null and o.hit_number is not null and o.status not in ('waived','canceled'))
  )
  select array_agg(p.id order by p.id) from plans p where p.plan=(select plan from plans where id=target_assignment_id)
  having count(*)>1 and count(*)=count(distinct p.employee_id)
$members$;
revoke all on function private.patrol_team_ids_v1(uuid) from public,anon,authenticated,service_role;

create function private.patrol_service_group_v1(target_assignment_id uuid)
returns uuid language sql stable security definer set search_path='' as $group$
  select (private.patrol_team_ids_v1(target_assignment_id))[1]
$group$;
revoke all on function private.patrol_service_group_v1(uuid) from public,anon,authenticated,service_role;

create function private.patrol_shared_completed_v1(target_assignment_id uuid)
returns integer language sql stable security definer set search_path='' as $completed$
  with members as materialized (select private.patrol_team_ids_v1(target_assignment_id) ids)
  select case when ids is not null then (
    select count(distinct(o.requirement_id,o.hit_number))::int
    from public.patrol_hit_obligations o join public.patrol_hits h on h.id=o.completed_hit_id
    where o.assignment_id=any(ids) and o.status='completed' and o.source='route_plan'
      and h.status='submitted' and h.invalidated_at is null
  ) end from members
$completed$;
revoke all on function private.patrol_shared_completed_v1(uuid) from public,anon,authenticated,service_role;

commit;
