begin;

-- One logical PAT and service obligation, distinct, immutable receipts
-- for each author's independently signed contribution. No schedule writes.
create table private.patrol_shared_credit_decisions (
  id uuid primary key default gen_random_uuid(),
  assignment_ids uuid[] not null,
  claim_ids uuid[] not null unique check(cardinality(claim_ids)>1),
  chosen_hit_id uuid not null references public.patrol_hits(id),
  decided_by uuid not null references public.employees(id),
  reason text not null check(length(btrim(reason)) between 10 and 500),
  decided_at timestamptz not null default clock_timestamp(),
  check(chosen_hit_id=any(claim_ids))
);
alter table private.patrol_shared_credit_decisions enable row level security;
alter table private.patrol_shared_credit_decisions force row level security;
revoke all on private.patrol_shared_credit_decisions from public,anon,authenticated,service_role;

-- Freeze the service identity when a team first records work. A later
-- schedule review must not resurrect competing credits. This is never
-- authority to read, sign, edit, or retrieve another officer's evidence.
create table private.patrol_service_members (
  assignment_id uuid primary key references public.patrol_assignments(id),
  service_id uuid not null,
  recorded_at timestamptz not null default clock_timestamp(),
  unique(service_id,assignment_id)
);
alter table private.patrol_service_members enable row level security;
alter table private.patrol_service_members force row level security;
revoke all on private.patrol_service_members from public,anon,authenticated,service_role;

create function private.patrol_credit_team_v1(assigned uuid)
returns uuid[] language sql stable security definer set search_path='' as $creditteam$
  with live as materialized (select private.patrol_team_ids_v1(assigned) ids),
  pinned as materialized (
    select distinct m.service_id from private.patrol_service_members m,live
      where m.assignment_id=assigned or m.assignment_id=any(live.ids)
  )
  select case
    when (select count(*) from pinned)>1 then (
      select array_agg(m.assignment_id order by m.assignment_id) from private.patrol_service_members m
        where m.service_id=(select service_id from private.patrol_service_members where assignment_id=assigned))
    when exists(select from pinned) then array(
      select assignment_id from private.patrol_service_members where service_id in (select service_id from pinned)
      union select unnest(live.ids) order by 1)
    else live.ids end from live
$creditteam$;
revoke all on function private.patrol_credit_team_v1(uuid) from public,anon,authenticated,service_role;

create or replace function private.patrol_service_group_v1(target_assignment_id uuid)
returns uuid language sql stable security definer set search_path='' as $group$
  select (private.patrol_credit_team_v1(target_assignment_id))[1]
$group$;

create function private.patrol_slot_claims_v1(slot uuid, members uuid[])
returns table(filed uuid[], credited uuid[], selected_hit uuid)
language sql stable security definer set search_path='' as $claims$
  with facts as (
    select array_agg(h.id order by h.id) filed,
      array_agg(h.id order by h.id) filter(where sibling.completed_hit_id=h.id and sibling.status='completed') credited
    from public.patrol_hit_obligations o
      join public.patrol_hit_obligations sibling on sibling.assignment_id=any(members)
        and sibling.requirement_id=o.requirement_id and sibling.stop_id=o.stop_id and sibling.hit_number=o.hit_number
        and sibling.due_start_at=o.due_start_at and sibling.due_end_at=o.due_end_at and sibling.source='route_plan'
      join public.patrol_assignments a on a.id=sibling.assignment_id
      join public.patrol_hits h on h.assignment_id=a.id and h.obligation_id=sibling.id and h.submitted_by=a.employee_id
        and h.classification='required' and h.status='submitted' and h.invalidated_at is null
    where o.id=slot and o.source='route_plan' and o.assignment_id=any(members)
  )
  select f.filed,f.credited,case when cardinality(f.credited)=1 then f.credited[1] else d.chosen_hit_id end
  from facts f left join private.patrol_shared_credit_decisions d on d.claim_ids=f.credited
$claims$;
revoke all on function private.patrol_slot_claims_v1(uuid,uuid[]) from public,anon,authenticated,service_role;

-- One lock namespace even when a previously solo assignment gains a guard.
-- Keep it independent of the changing set of participant ids.
create function private.patrol_service_lock_v1(assigned uuid)
returns void language plpgsql volatile security definer set search_path='' as $lock$
declare
  members uuid[];
  service_key uuid;
begin
  perform pg_advisory_xact_lock(hashtextextended('patrol_service:'||a.route_version_id::text||':'||
    to_char(a.service_date,'YYYYMMDD'),0)) from public.patrol_assignments a where a.id=assigned;
  members:=private.patrol_team_ids_v1(assigned);
  if members is null then return; end if;
  -- Never merge two existing service histories on a later reassignment.
  select (array_agg(distinct service_id))[1] into service_key from private.patrol_service_members
    where assignment_id=any(members) having count(distinct service_id)<=1;
  if not found then return; end if;
  service_key:=coalesce(service_key,members[1]);
  insert into private.patrol_service_members(assignment_id,service_id)
    select id,service_key from unnest(members) id on conflict(assignment_id) do nothing;
end
$lock$;
revoke all on function private.patrol_service_lock_v1(uuid) from public,anon,authenticated,service_role;

create function private.patrol_service_credit_v1(slot uuid)
returns uuid language sql stable security definer set search_path='' as $effective$
  select case when team.ids is null then o.completed_hit_id else claims.selected_hit end
  from public.patrol_hit_obligations o
  cross join lateral (select private.patrol_credit_team_v1(o.assignment_id) ids offset 0) team
  cross join lateral private.patrol_slot_claims_v1(o.id,team.ids) claims
  where o.id=slot
$effective$;
revoke all on function private.patrol_service_credit_v1(uuid) from public,anon,authenticated,service_role;

create function private.patrol_makeup_needed_v1(slot uuid)
returns boolean language sql stable security definer set search_path='' as $need$
  select case when team.ids is null then true else o.assignment_id=team.ids[1]
    and c.credited is null and not exists(
      select from public.patrol_hit_obligations other join public.patrol_makeup_assignments m on m.obligation_id=other.id
      where other.assignment_id=any(team.ids) and other.requirement_id=o.requirement_id and other.hit_number=o.hit_number
        and m.status in ('assigned','completed')) end
  from public.patrol_hit_obligations o
  cross join lateral (select private.patrol_credit_team_v1(o.assignment_id) ids offset 0) team
  cross join lateral private.patrol_slot_claims_v1(o.id,team.ids) c
  where o.id=slot
$need$;
revoke all on function private.patrol_makeup_needed_v1(uuid) from public,anon,authenticated,service_role;

-- Assisted End of Shift may project service status only. No teammate
-- attribution, identifiers, narrative, timing, or evidence is transferred.
create function public.patrol_checkpoint_credit_v1(target_employee_id uuid, target_assignment_ids uuid[])
returns table(obligation_id uuid,shared_credited boolean,shared_disputed boolean,shared_own_credit boolean,shared_filed boolean,shared_exception boolean)
language plpgsql stable security definer set search_path='' as $credit$
begin
  if (select auth.role()) is distinct from 'service_role' or target_employee_id is null
      or not coalesce(cardinality(target_assignment_ids) between 1 and 50,false)
      or exists(select from unnest(target_assignment_ids) i where not exists(
         select from public.patrol_assignments a where a.id=i and a.employee_id=target_employee_id)) then
    raise insufficient_privilege using message='Only an authorized assignment set is available.';
  end if;
  return query
    with teams as materialized (
      select a.id,private.patrol_credit_team_v1(a.id) ids from public.patrol_assignments a
      where a.id=any(target_assignment_ids) and a.employee_id=target_employee_id
    )
    select o.id,c.selected_hit is not null,coalesce(cardinality(c.credited)>1 and c.selected_hit is null,false),
      coalesce(c.selected_hit=o.completed_hit_id,false),
      exists(select from public.patrol_hits h where h.id=any(c.filed) and h.assignment_id<>o.assignment_id),
      exists(select from public.patrol_hits h where h.id=any(c.filed) and h.outcome is distinct from 'secure')
    from teams t join public.patrol_hit_obligations o on o.assignment_id=t.id and o.source='route_plan'
    cross join lateral private.patrol_slot_claims_v1(o.id,t.ids) c where t.ids is not null;
end
$credit$;
revoke all on function public.patrol_checkpoint_credit_v1(uuid,uuid[]) from public,anon,authenticated,service_role;
grant execute on function public.patrol_checkpoint_credit_v1(uuid,uuid[]) to service_role;

do $service$
declare
  patch record;
  src text;
begin
  for patch in select * from (values
    ('public.get_patrol_report(date,date)'::regprocedure,
      'perform private.reconcile_patrol_obligations();','-- Activity reads must not write service records.'),
    ('public.get_patrol_report(date,date)'::regprocedure,
      'count(*) filter (where obligation.id is not null)',
      'count(distinct (coalesce(private.patrol_service_group_v1(assignment.id),assignment.id),obligation.requirement_id,obligation.stop_id,obligation.hit_number,obligation.due_start_at,obligation.due_end_at)) filter (where obligation.id is not null)'),
    ('public.get_patrol_report(date,date)'::regprocedure,
      'count(*) filter (where obligation.status = ''completed'')',
      'count(*) filter (where obligation.status = ''completed'' and private.patrol_report_credit_v1(obligation.id,assignment.id))'),
    ('public.get_patrol_report(date,date)'::regprocedure,
      'count(*) filter (where obligation.status = ''missed'')',
      'count(distinct (coalesce(private.patrol_service_group_v1(assignment.id),assignment.id),obligation.requirement_id,obligation.stop_id,obligation.hit_number,obligation.due_start_at,obligation.due_end_at)) filter (where obligation.status = ''missed'' and private.patrol_service_credit_v1(obligation.id) is null)'),
    ('public.get_patrol_report(date,date)'::regprocedure,
      '''status'', obligation.status,',
      '''status'', case when obligation.status=''completed'' and not private.patrol_report_credit_v1(obligation.id,assignment.id) then ''not_credited'' else obligation.status::text end,'),
    ('public.get_patrol_report(date,date)'::regprocedure,
      '''completedAt'', hit.submitted_at,',
      '''completedAt'', case when private.patrol_report_credit_v1(obligation.id,assignment.id) then hit.submitted_at end,'),
    ('private.save_patrol_hit_before_continuity_v1(uuid,uuid,uuid,uuid,uuid,text,text,text,text,text,numeric,numeric,numeric,timestamptz,uuid,boolean)'::regprocedure,
     'if target_submit then','if target_submit then perform private.patrol_service_lock_v1(assignment_record.id);'),
    ('private.save_patrol_hit_before_continuity_v1(uuid,uuid,uuid,uuid,uuid,text,text,text,text,text,numeric,numeric,numeric,timestamptz,uuid,boolean)'::regprocedure,
      'prior_obligation.assignment_id = assignment_record.id',
      'prior_obligation.assignment_id=any(coalesce(private.patrol_team_ids_v1(assignment_record.id),array[assignment_record.id]))'),
    ('private.save_patrol_hit_before_continuity_v1(uuid,uuid,uuid,uuid,uuid,text,text,text,text,text,numeric,numeric,numeric,timestamptz,uuid,boolean)'::regprocedure,
      'and prior_obligation.completed_hit_id = prior_hit.id',
      'and prior_obligation.completed_hit_id = prior_hit.id and private.patrol_service_credit_v1(prior_obligation.id)=prior_hit.id'),
    ('private.save_patrol_hit_before_continuity_v1(uuid,uuid,uuid,uuid,uuid,text,text,text,text,text,numeric,numeric,numeric,timestamptz,uuid,boolean)'::regprocedure,
      'and earlier.status not in (''completed'', ''waived'')',
      'and earlier.status<>''waived'' and private.patrol_service_credit_v1(earlier.id) is null'),
    ('public.assign_patrol_makeup(uuid,uuid,text)'::regprocedure,
      'select original_assignment.route_version_id into original_route_version_id',
      'perform private.patrol_service_lock_v1((select o.assignment_id from public.patrol_hit_obligations o where o.id=target_obligation_id));
       select original_assignment.route_version_id into original_route_version_id'),
    ('public.assign_patrol_makeup(uuid,uuid,text)'::regprocedure,
      'where obligation.id = target_obligation_id and obligation.status = ''missed'';',
      'where obligation.id = target_obligation_id and obligation.status = ''missed'' and private.patrol_makeup_needed_v1(obligation.id);'),
    ('private.get_patrol_workspace_before_continuity_v1()'::regprocedure,
      'where can_operate and obligation.status = ''missed''',
      'where can_operate and obligation.status = ''missed'' and private.patrol_makeup_needed_v1(obligation.id)')
  ) reviewed(routine,anchor,replacement) loop
    select replace(pg_get_functiondef(oid),E'\r\n',E'\n') into strict src from pg_proc
      where oid=patch.routine and prosecdef and proconfig=array['search_path=""'];
    if cardinality(string_to_array(src,patch.anchor))<>2 then
      raise check_violation using message='Shared service predicate changed: '||patch.routine::text;
    end if;
    execute replace(src,patch.anchor,patch.replacement);
  end loop;
end
$service$;

-- Preserve every signed visit in both report registers, but attribute service
-- credit only to the selected claim. An unresolved duplicate earns no credit.
create or replace function private.patrol_report_credit_v1(slot uuid, assigned uuid)
returns boolean language sql stable security definer set search_path='' as $credit$
  with members as materialized (select private.patrol_credit_team_v1(assigned) ids)
  select exists(select from public.patrol_hit_obligations o join public.patrol_hits h on h.id=o.completed_hit_id
    cross join members m
    where o.id=slot and o.assignment_id=assigned and o.status='completed'
      and h.status='submitted' and h.invalidated_at is null
      and (m.ids is null or o.source<>'route_plan'
        or h.id=(select selected_hit from private.patrol_slot_claims_v1(slot,m.ids))))
$credit$;
revoke all on function private.patrol_report_credit_v1(uuid,uuid) from public,anon,authenticated,service_role;

create or replace function private.patrol_shared_completed_v1(target_assignment_id uuid)
returns integer language sql stable security definer set search_path='' as $completed$
  with members as materialized (select private.patrol_credit_team_v1(target_assignment_id) ids)
  select case when ids is not null then (
    select count(*)::int from public.patrol_hit_obligations o
    cross join lateral private.patrol_slot_claims_v1(o.id,ids) c
    where o.assignment_id=target_assignment_id and o.source='route_plan' and c.selected_hit is not null
  ) end from members
$completed$;

create function private.patrol_team_projection_v1(item jsonb)
returns jsonb language plpgsql stable security definer set search_path='' as $project$
declare
  members uuid[]:=private.patrol_team_ids_v1((item->>'id')::uuid);
  slots jsonb;
begin
  if members is null then return item; end if;
  select jsonb_agg(v.value||jsonb_build_object(
    'sharedFiled',exists(select from public.patrol_hits h where h.id=any(c.filed) and h.assignment_id<>(item->>'id')::uuid),
    'sharedCredited',c.selected_hit is not null,
    'sharedOwnCredit',exists(select from public.patrol_hits h where h.id=c.selected_hit and h.assignment_id=(item->>'id')::uuid),
    'sharedException',exists(select from public.patrol_hits h where h.id=any(c.filed) and h.outcome is distinct from 'secure'),
    'sharedDisputed',coalesce(cardinality(c.credited)>1 and c.selected_hit is null,false)
  ) order by v.ordinality) into slots
    from jsonb_array_elements(item->'obligations') with ordinality v(value,ordinality)
    cross join lateral private.patrol_slot_claims_v1((v.value->>'id')::uuid,members) c;
  return item||jsonb_build_object('sharedPatrolId',members[1],'obligations',coalesce(slots,'[]'::jsonb));
end
$project$;
revoke all on function private.patrol_team_projection_v1(jsonb) from public,anon,authenticated,service_role;

create function private.patrol_team_decision_state_v1(slot uuid, assigned uuid, reviewer uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $state$
declare
  members uuid[]:=private.patrol_credit_team_v1(assigned);
  claims record;
begin
  if members is null or slot is null then return null; end if;
  select * into claims from private.patrol_slot_claims_v1(slot,members);
  if coalesce(cardinality(claims.credited),0)<2 then return null; end if;
  return jsonb_build_object('selected',claims.selected_hit,
    'canDecide',claims.selected_hit is null
      and not exists(select from public.patrol_assignments a where a.id=any(members) and a.employee_id=reviewer)
      and exists(select from public.employee_access_roles m join public.access_roles r on r.id=m.role_id and r.active
        where m.employee_id=reviewer and r.code='operations_manager')
      and not exists(select from public.patrol_hits h where h.id=any(claims.credited) and not exists(
        select from private.patrol_assignment_submissions r where h.assignment_id=r.assignment_id and h.id=any(r.hit_ids))),
    'choices',claims.credited);
end
$state$;
revoke all on function private.patrol_team_decision_state_v1(uuid,uuid,uuid) from public,anon,authenticated,service_role;

create function public.resolve_patrol_shared_credit_v1(target_hit_id uuid, expected_claim_ids uuid[], training_scope boolean, target_reason text)
returns uuid language plpgsql security definer set search_path='' as $decide$
declare
  reviewer uuid:=private.current_employee_id();
  assigned uuid;
  slot uuid;
  members uuid[];
  state jsonb;
  authorized jsonb;
  saved uuid;
begin
  select assignment_id,obligation_id into assigned,slot from public.patrol_hits where id=target_hit_id;
  members:=private.patrol_credit_team_v1(assigned);
  if reviewer is null or members is null or public.has_mfa() is not true or training_scope is null
      or cardinality(members)>50 or coalesce(length(btrim(target_reason)),0) not between 10 and 500 then
    raise insufficient_privilege using message='Independent Operations review and a reason are required.';
  end if;
  perform 1 from public.patrol_assignments where id=any(members) order by id for no key update;
  state:=private.patrol_team_decision_state_v1(slot,assigned,reviewer);
  authorized:=public.patrol_checkpoint_review_v1(members,training_scope);
  if private.patrol_credit_team_v1(assigned) is distinct from members or (state->>'canDecide')::boolean is not true
    or state->'choices' is distinct from to_jsonb(expected_claim_ids) or not (target_hit_id=any(expected_claim_ids))
    or exists(select from unnest(expected_claim_ids) c where not exists(select from jsonb_array_elements(authorized) r
      where r->>'hitId'=c::text and r->'report'->>'reportNumber' is not null)) then
    raise insufficient_privilege using message='Review all current signed contributions as an independent Operations Manager.';
  end if;
  insert into private.patrol_shared_credit_decisions(assignment_ids,claim_ids,chosen_hit_id,decided_by,reason)
    values(members,expected_claim_ids,target_hit_id,reviewer,btrim(target_reason)) returning id into saved;
  insert into private.audit_events(auth_user_id,employee_id,schema_name,table_name,operation,row_id,new_record)
    values(auth.uid(),reviewer,'private','patrol_shared_credit_decisions','resolve',saved::text,jsonb_build_object('chosen',target_hit_id));
  return saved;
end
$decide$;
revoke all on function public.resolve_patrol_shared_credit_v1(uuid,uuid[],boolean,text) from public,anon,authenticated,service_role;
grant execute on function public.resolve_patrol_shared_credit_v1(uuid,uuid[],boolean,text) to authenticated;

do $apply$
declare
  body text;
  marker text;
begin
  body:=pg_get_functiondef('public.get_patrol_workspace()'::regprocedure);
  marker:='item.value || jsonb_build_object(''shiftId''';
  if cardinality(string_to_array(body,marker))<>2 then raise check_violation using message='Patrol workspace changed.'; end if;
  execute replace(body,marker,'private.patrol_team_projection_v1(item.value) || jsonb_build_object(''shiftId''');
  body:=pg_get_functiondef('public.patrol_checkpoint_review_v1(uuid[],boolean)'::regprocedure);
  marker:='''issues'', flags.issues,';
  if cardinality(string_to_array(body,marker))<>2 then raise check_violation using message='Patrol reviewer changed.'; end if;
  execute replace(body,marker,marker||' ''creditDecision'',case when management then private.patrol_team_decision_state_v1(o.id,a.id,actor) end,');
  body:=replace(pg_get_functiondef('public.submit_patrol_assignment(uuid,uuid,uuid[])'::regprocedure),E'\r\n',E'\n');
  marker:='    if next_revision=1 then';
  if cardinality(string_to_array(body,marker))<>2 then raise check_violation using message='Patrol receipt writer changed.'; end if;
  body:=replace(body,'  replay boolean;', '  replay boolean; members uuid[]; base_number text; supplement integer;');
  body:=replace(body,marker,$serial$
    perform private.patrol_service_lock_v1(target_assignment_id);
    members:=private.patrol_credit_team_v1(target_assignment_id);
    if members is not null then
      perform pg_advisory_xact_lock(hashtextextended('patrol_team:'||members[1]::text,0));
      if members is distinct from private.patrol_credit_team_v1(target_assignment_id) then
        raise invalid_parameter_value using message='The patrol team changed. Refresh your visits first.';
      end if;
    end if;
    select split_part(r.report_number,'-S',1) into base_number from private.patrol_assignment_submissions r
      where r.assignment_id=any(coalesce(members,array[target_assignment_id]))
      order by r.submitted_at,r.report_number limit 1;
    if base_number is not null then
      perform pg_advisory_xact_lock(hashtextextended('patrol_receipt:'||base_number,0));
      select coalesce(max(nullif(split_part(r.report_number,'-S',2),'')::integer),0)+1 into supplement
        from private.patrol_assignment_submissions r where starts_with(r.report_number,base_number||'-S');
      report_no:=base_number||'-S'||supplement::text;
    elsif next_revision=1 then$serial$);
  execute body;
end
$apply$;

commit;
