begin;
set local lock_timeout = '5s';
set local statement_timeout = '30s';

create function private.patrol_report_credit_v1(slot uuid, assigned uuid)
returns boolean language sql stable security definer set search_path='' as $credit$
  select exists(select from public.patrol_hit_obligations o join public.patrol_hits h on h.id=o.completed_hit_id
    where o.id=slot and o.assignment_id=assigned and o.status='completed'
      and h.status='submitted' and h.invalidated_at is null)
$credit$;
revoke all on function private.patrol_report_credit_v1(uuid,uuid) from public,anon,authenticated,service_role;

-- The report register and the activity export share the signed PAT -> visit
-- association. A receipt is not proof of service credit. Reading historical
-- activity must not reconcile, reopen or otherwise mutate live obligations.
create function public.patrol_activity_index_v1(
  target_training boolean, target_actor_employee_id uuid default null,
  target_search text default '', target_from date default null, target_through date default null
) returns jsonb language plpgsql stable security definer set search_path='' as $activity$
declare
  service boolean := auth.role() is not distinct from 'service_role';
  actor uuid := case when service then target_actor_employee_id else private.current_employee_id() end;
  catalog boolean := target_from is null and target_through is null;
  term text := upper(btrim(target_search));
  management boolean;
  supervisor boolean;
  reviewer boolean;
  inspect boolean;
  result jsonb;
begin
  if actor is null or target_training is null or (not service and target_actor_employee_id is not null)
    or not exists(select from public.employees e where e.id=actor and e.status='active')
    or exists(select from private.training_accounts t where t.employee_id=actor) then
    raise insufficient_privilege using message='Verified patrol access required.';
  end if;
  if term is null or length(term)>80 or (not catalog and (target_from is null or target_through is null
    or target_through-target_from not between 0 and 365 or term<>'')) then
    raise invalid_parameter_value using message='Choose a valid patrol search or date range.';
  end if;
  with roles(code) as (
    select 'system_'||e.role::text from public.employees e where e.id=actor
    union all
    select r.code from public.employee_access_roles m join public.access_roles r on r.id=m.role_id and r.active
      where m.employee_id=actor
  )
  select exists(select from roles where code in ('system_admin','operations_manager','custom_chief')),
    exists(select from roles where code in ('system_supervisor','supervisor')) into management,supervisor;
  if service then
    -- Sygilant verifies the employee session and MFA at the Worker. No file,
    -- note or private timing data is exposed by this service-only catalog.
    if not catalog or not coalesce('reports.review'=any(private.sygilant_service_employee_effective_permissions_v1(actor)),false) then
      raise insufficient_privilege using message='Report review access required.';
    end if;
    reviewer := management or supervisor;
    inspect := false;
  else
    reviewer := (management or supervisor) and public.has_mfa() is true
      and coalesce(private.patrol_can_manage() or
        (public.has_effective_permission('patrol.operations.view') and public.has_effective_permission('patrol.exceptions.manage')),false)
      and coalesce(public.has_effective_permission('patrol.view') or public.has_effective_permission('patrol.manage')
        or public.has_effective_permission('patrol.self.view'),false);
    if not catalog and not coalesce(private.patrol_can_manage() or public.has_effective_permission('patrol.reports.view')
      or public.has_effective_permission('reports.view'),false) then
      raise insufficient_privilege using message='Patrol report access required.';
    end if;
    inspect := reviewer and coalesce(private.patrol_can_manage() or public.has_effective_permission('patrol.evidence.view'),false);
  end if;
  if (catalog or target_training) and not reviewer then
    raise insufficient_privilege using message='Verified patrol review required.';
  end if;

  with assignments as materialized (
    select a.id,a.employee_id,a.shift_id,a.route_version_id,a.service_date,r.name as route_name,r.time_zone,r.requires_armed,
      concat_ws(' ',e.first_name,e.last_name) employee_name,e.employee_number,
      private.patrol_service_group_v1(a.id) shared_patrol_id,
      case when management then '-infinity'::timestamptz else (
        select min(sa.assigned_at) from private.employee_supervisor_assignments sa
        where sa.employee_id=a.employee_id and sa.supervisor_employee_id=actor
          and isfinite(sa.assigned_at) and sa.assigned_at<=statement_timestamp()) end supervised_since
    from public.patrol_assignments a join public.patrol_routes r on r.id=a.route_id
    join public.employees e on e.id=a.employee_id
    where a.status in ('active','completed') and (catalog or a.service_date between target_from and target_through)
      and target_training=exists(select from private.training_accounts t where t.employee_id=a.employee_id)
      and (not (catalog or target_training) or a.employee_id<>actor)
  ), scoped as materialized (
    select a.* from assignments a where not (catalog or target_training) or a.supervised_since is not null
  ), filings as materialized (
    select a.id as assignment_id,h.id as hit_id,r.report_number,r.submitted_at,r.status,r.revision
    from scoped a join public.patrol_hits h on h.assignment_id=a.id and h.submitted_by=a.employee_id
    join public.patrol_route_stops s on s.id=h.stop_id and s.route_version_id=a.route_version_id
    join private.patrol_visit_signatures sig on sig.hit_id=h.id and sig.assignment_id=a.id and sig.officer_id=a.employee_id
    join private.patrol_assignment_submissions r on r.assignment_id=a.id and r.officer_id=a.employee_id and sig.hit_id=any(r.hit_ids)
    where reviewer and a.employee_id<>actor and a.supervised_since<=h.created_at
      and h.status='submitted' and h.invalidated_at is null and s.site_id is not null
      and target_training=private.training_site_visible_v1(s.site_id)
  ), obligations as materialized (
    select o.*,row_number() over(partition by o.assignment_id,o.stop_id order by o.due_start_at,o.due_end_at,o.hit_number,o.requirement_id,o.id) visit,
      case when o.status='completed' and not private.patrol_report_credit_v1(o.id,o.assignment_id)
        then 'not_credited' else o.status end credit_status
    from scoped a join public.patrol_hit_obligations o on o.assignment_id=a.id
    join public.patrol_route_stops s on s.id=o.stop_id and s.route_version_id=a.route_version_id
    where target_training=private.training_site_visible_v1(s.site_id)
  ), connections as (
    select a.*,counts.required,counts.completed,entries.reports,entries.matched
    from scoped a cross join lateral (
      select count(*) as required,count(*) filter (where o.credit_status='completed') as completed
      from obligations o where o.assignment_id=a.id
    ) counts cross join lateral (
      select jsonb_agg(jsonb_build_object('reportNumber',f.report_number,'revision',f.revision,
        'status',f.status,'submittedAt',f.submitted_at,'visitCount',f.visits) order by f.revision) reports,
        bool_or(case when term ~ '^PAT-[0-9]{8}-[0-9]+(-S[0-9]+)?$' then f.report_number=term
          or starts_with(f.report_number,term||'-S') else starts_with(f.report_number,term) end) matched
      from (select report_number,revision,status,submitted_at,count(*) visits from filings
        where assignment_id=a.id group by report_number,revision,status,submitted_at) f
    ) entries
    where catalog and (entries.reports is not null or (management and counts.required>0))
  ), matches as (
    select c.* from connections c
    where term='' or c.matched or position(term in upper(c.route_name||' '||c.employee_name))>0
  ), register as (
    select c.* from connections c where c.id in (select id from matches)
      or c.shared_patrol_id in (select shared_patrol_id from matches)
    order by c.service_date desc,c.shared_patrol_id,c.id limit 201
  ), activity as (
    select o.assignment_id,o.id record_id,o.id obligation_id,o.stop_id,o.requirement_id,o.visit,
      o.due_start_at,o.due_end_at,o.credit_status as status,'required'::text classification,o.completed_hit_id
    from obligations o where not catalog
    union all
    select m.assigned_patrol_assignment_id,m.id,o.id,o.stop_id,o.requirement_id,o.hit_number,
      o.due_start_at,o.due_end_at,m.status,'makeup',m.completed_hit_id
    from public.patrol_makeup_assignments m join public.patrol_hit_obligations o on o.id=m.obligation_id
    join scoped a on a.id=m.assigned_patrol_assignment_id and a.employee_id=m.assigned_to where not catalog
    union all
    select a.id,h.id,null,h.stop_id,null,null,h.submitted_at,h.submitted_at,'completed','extra',h.id
    from scoped a join public.patrol_hits h on h.assignment_id=a.id
    where not catalog and h.classification='extra' and h.status='submitted' and h.invalidated_at is null
  )
  select case when catalog then jsonb_build_object('training',target_training,'connections',coalesce((
    select jsonb_agg(jsonb_build_object('assignmentId',c.id,'employeeId',c.employee_id,'employeeName',c.employee_name,
      'shiftId',c.shift_id,'routeVersionId',c.route_version_id,'serviceDate',c.service_date,'routeName',c.route_name,
      'sharedPatrolId',case when management then c.shared_patrol_id end,
      'sharedCompleted',case when management and c.shared_patrol_id is not null then private.patrol_shared_completed_v1(c.id) end,
      'required',c.required,'completed',c.completed,'reports',coalesce(c.reports,'[]'::jsonb))
      order by c.service_date desc,c.shared_patrol_id,c.id) from register c),'[]'::jsonb))
  else jsonb_build_object('generatedAt',statement_timestamp(),'training',target_training,
    'canExport',coalesce(private.patrol_can_manage() or public.has_effective_permission('patrol.reports.export'),false),
    'rows',coalesce((select jsonb_agg(jsonb_build_object(
      'assignmentId',a.id,'employeeId',a.employee_id,'employeeName',a.employee_name,'employeeNumber',a.employee_number,
      'shiftId',a.shift_id,'routeVersionId',a.route_version_id,'serviceDate',a.service_date,'routeName',a.route_name,
      'sharedPatrolId',a.shared_patrol_id,'armed',a.requires_armed,'recordId',v.record_id,'obligationId',v.obligation_id,
      'stopId',v.stop_id,'timeZone',coalesce(site.time_zone,a.time_zone),'locationLabel',s.location_label,
      'classification',v.classification,'requirementLabel',coalesce(req.requirement_label,'Extra hit'),'hitNumber',v.visit,
      'dueStartAt',v.due_start_at,'dueEndAt',v.due_end_at,'status',case when v.status in ('due','scheduled','late') and v.due_end_at<now() then 'missed'
        when v.status='scheduled' and v.due_start_at<=now() then 'due' else v.status end,
      'completedAt',case when v.status='completed' then h.submitted_at end,'reportNumber',f.report_number,
      'outcome',h.outcome,'note',h.note,'locationStatus',h.location_status,
      'evidenceCount',media.total,'photoIds',coalesce(media.photos,'[]'::jsonb))
      order by a.service_date desc,a.route_name,s.sequence_number,v.visit,v.record_id)
    from activity v join scoped a on a.id=v.assignment_id
    join public.patrol_route_stops s on s.id=v.stop_id
    left join public.sites site on site.id=s.site_id
    left join public.patrol_stop_requirements req on req.id=v.requirement_id
    left join lateral (
      select hit.* from public.patrol_hits hit where hit.assignment_id=a.id and hit.stop_id=v.stop_id
        and hit.status='submitted' and hit.invalidated_at is null
        and (hit.id=v.completed_hit_id or (v.classification='required' and v.completed_hit_id is null
          and hit.obligation_id=v.obligation_id and hit.classification='required'
          and exists(select from filings x where x.hit_id=hit.id)))
      order by hit.submitted_at desc,hit.id limit 1
    ) h on true
    left join filings f on f.assignment_id=a.id and f.hit_id=h.id
    cross join lateral (
      select count(*) total,jsonb_agg(e.id order by e.created_at,e.id)
        filter(where inspect and f.report_number is not null and e.uploaded_by=a.employee_id and e.media_kind='photo') photos
      from public.patrol_hit_evidence e where e.hit_id=h.id and e.status='stored' and e.deleted_at is null
    ) media
    where target_training=private.training_site_visible_v1(s.site_id)
      and (not target_training or management or a.supervised_since<=h.created_at)
    ),'[]'::jsonb)) end into result;
  return result;
end
$activity$;
revoke all on function public.patrol_activity_index_v1(boolean,uuid,text,date,date) from public,anon,authenticated,service_role;
grant execute on function public.patrol_activity_index_v1(boolean,uuid,text,date,date) to authenticated,service_role;
commit;
