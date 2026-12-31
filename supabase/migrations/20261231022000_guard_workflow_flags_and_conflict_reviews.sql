begin;

-- Guard workflow review flags, schedule conflict review records, and checkpoint photo metadata.
-- Forward-only and idempotent. Preserves existing scheduler diagnostics and checkpoint review RPCs.

create table if not exists private.schedule_conflict_reviews (
  id uuid primary key default gen_random_uuid(),
  employee_id uuid not null references public.employees(id),
  shift_id uuid not null references public.shifts(id),
  assignment_id uuid,
  reason text not null check (char_length(btrim(reason)) between 1 and 2000),
  conflict jsonb not null,
  reviewed_by uuid references public.employees(id),
  created_at timestamptz not null default clock_timestamp()
);

create table if not exists private.guard_workflow_exceptions (
  id uuid primary key default gen_random_uuid(),
  employee_id uuid not null references public.employees(id),
  shift_id uuid,
  assignment_id uuid not null,
  hit_id uuid not null,
  exception_code text not null,
  detail jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default clock_timestamp()
);

alter table private.schedule_conflict_reviews enable row level security;
alter table private.schedule_conflict_reviews force row level security;
alter table private.guard_workflow_exceptions enable row level security;
alter table private.guard_workflow_exceptions force row level security;

revoke all on table private.schedule_conflict_reviews from public, anon, authenticated, service_role;
revoke all on table private.guard_workflow_exceptions from public, anon, authenticated, service_role;
grant select, insert on table private.schedule_conflict_reviews to service_role;
grant select, insert on table private.guard_workflow_exceptions to service_role;

create index if not exists guard_workflow_exceptions_employee_created_idx
  on private.guard_workflow_exceptions (employee_id, created_at desc);

create unique index if not exists guard_workflow_exceptions_hit_code_idx
  on private.guard_workflow_exceptions (hit_id, exception_code);

-- Optional checkpoint evidence metadata (capture time, source, origin).
-- Unknown or missing metadata never blocks a guard; upload time is already recorded in created_at/stored_at.
alter table public.patrol_hit_evidence
  add column if not exists captured_at timestamptz,
  add column if not exists media_source text,
  add column if not exists media_origin jsonb;

create or replace function private.record_guard_workflow_exception_v1(
  target_employee_id uuid,
  target_shift_id uuid,
  target_assignment_id uuid,
  target_hit_id uuid,
  target_code text,
  target_detail jsonb
) returns void
language plpgsql
security invoker
set search_path to ''
as $function$
begin
  if target_employee_id is null or nullif(btrim(coalesce(target_code, '')), '') is null then
    return;
  end if;
  insert into private.guard_workflow_exceptions (
    employee_id, shift_id, assignment_id, hit_id, exception_code, detail
  ) values (
    target_employee_id,
    target_shift_id,
    target_assignment_id,
    target_hit_id,
    target_code,
    coalesce(target_detail, '{}'::jsonb)
  ) on conflict (hit_id, exception_code) do nothing;
end
$function$;

revoke all on function private.record_guard_workflow_exception_v1(uuid, uuid, uuid, uuid, text, jsonb)
  from public, anon, authenticated, service_role;

create or replace function public.get_guard_workflow_exceptions(
  target_employee_id uuid default null
) returns jsonb
language plpgsql
stable
security definer
set search_path to ''
as $function$
declare
  actor uuid := private.current_employee_id();
  management boolean;
  supervisor boolean;
begin
  if actor is null or public.has_mfa() is not true or exists(select from private.training_accounts where employee_id = actor)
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
    select jsonb_agg(jsonb_build_object(
      'id', flag.id, 'employeeId', flag.employee_id, 'shiftId', flag.shift_id,
      'assignmentId', flag.assignment_id, 'hitId', flag.hit_id, 'code', flag.exception_code,
      'detail', flag.detail, 'createdAt', flag.created_at
    ) order by flag.created_at desc, flag.id desc)
    from (
      -- The general list is production-only. Training is explicit and page-scoped in checkpoint review.
      select f.* from private.guard_workflow_exceptions f
      join public.patrol_assignments a on a.id=f.assignment_id and a.employee_id=f.employee_id
      join public.patrol_hits h on h.id=f.hit_id and h.assignment_id=a.id and h.submitted_by=a.employee_id
      join public.patrol_route_stops s on s.id=h.stop_id and s.route_version_id=a.route_version_id and s.site_id is not null
      where (target_employee_id is null or f.employee_id=target_employee_id)
        and a.status in ('active','completed')
      and a.employee_id <> actor and h.invalidated_at is null and h.status in ('draft','submitted')
      and false = exists(select from private.training_accounts t where t.employee_id = a.employee_id)
      and false = private.training_site_visible_v1(s.site_id)
      and (management or (s.site_id is not null and exists(
        select from private.employee_supervisor_assignments p
        where p.employee_id = a.employee_id and p.supervisor_employee_id = actor
          and isfinite(p.assigned_at) and p.assigned_at <= statement_timestamp()
          and p.assigned_at <= h.created_at)))
      order by f.created_at desc, f.id desc
      limit 200
    ) flag
  ), '[]'::jsonb);
end
$function$;

revoke all on function public.get_guard_workflow_exceptions(uuid) from public, anon, authenticated, service_role;
grant execute on function public.get_guard_workflow_exceptions(uuid) to authenticated;

-- Keep the page-scoped, opt-in training and production reviewer boundary.
create or replace function public.patrol_checkpoint_review_v1(target_assignment_ids uuid[], training_scope boolean)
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
      ]::text[],null) || array(
        select f.exception_code from private.guard_workflow_exceptions f
        where f.hit_id=h.id and f.employee_id=a.employee_id and f.assignment_id=a.id
          and f.exception_code in ('checkpoint_not_open_yet','checkpoint_early_observation','checkpoint_spacing',
            'checkpoint_sequence','checkpoint_future_observation','patrol_schedule_reconciliation','required_media_missing')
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
      and cardinality(flags.issues) > 0
  ), '[]'::jsonb);
end
$review$;
revoke all on function public.patrol_checkpoint_review_v1(uuid[],boolean) from public,anon,authenticated,service_role;
grant execute on function public.patrol_checkpoint_review_v1(uuid[],boolean) to authenticated;

commit;
