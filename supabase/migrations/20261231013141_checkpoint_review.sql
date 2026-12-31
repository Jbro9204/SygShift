begin;
-- Live, read-only review of the current evidence. No queue writes, messages,
-- staff details, object names, notes or coordinates. Ids are joined in the
-- already authorized Operations workspace. Never grant credit from this view.
create function public.patrol_checkpoint_review_v1(target_assignment_ids uuid[], training_scope boolean)
returns jsonb language plpgsql stable security definer set search_path = '' as $review$
declare
  actor uuid := private.current_employee_id();
  management boolean;
  supervisor boolean;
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
  return coalesce((
    select jsonb_agg(jsonb_build_object('assignmentId', a.id, 'hitId', h.id, 'issues', flags.issues)
                     order by a.id,h.id)
    from public.patrol_assignments a
    join public.patrol_hits h on h.assignment_id = a.id and h.submitted_by = a.employee_id
    join public.patrol_route_stops s on s.id = h.stop_id and s.route_version_id = a.route_version_id and s.site_id is not null
    left join public.patrol_hit_obligations o on o.id = h.obligation_id and o.assignment_id = a.id and o.stop_id = h.stop_id
    cross join lateral (
      select bool_or(e.status = 'pending_upload') pending,
        bool_or(e.status = 'stored' and e.media_kind = 'video' and e.duration_seconds is null) unknown_length,
        bool_or(e.status = 'stored' and (e.media_kind = 'photo' or e.duration_seconds between 1 and 3600)) verified
      from public.patrol_hit_evidence e where e.hit_id = h.id
    ) evidence
    cross join lateral (
      select array_remove(array[
        case when h.client_recorded_at is null then 'missing_time' end,
        case when h.classification = 'required' and h.client_recorded_at < o.due_start_at then 'early' end,
        case when h.classification = 'required' and h.client_recorded_at > o.due_end_at then 'late' end,
        case when h.location_status = 'outside_geofence' then 'location' end,
        case when s.latitude is not null and h.location_status in ('unavailable','declined') then 'location_unverified' end,
        case when s.require_evidence and evidence.verified is not true then 'missing_media' end,
        case when evidence.pending then 'pending_upload' end,
        case when evidence.unknown_length then 'video_length' end
      ]::text[],null) issues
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
      and cardinality(flags.issues) > 0
  ), '[]'::jsonb);
end
$review$;
revoke all on function public.patrol_checkpoint_review_v1(uuid[],boolean) from public,anon,authenticated,service_role;
grant execute on function public.patrol_checkpoint_review_v1(uuid[],boolean) to authenticated;
commit;
