-- Optional reporting counts belong to an immutable site/client approval.
-- NULL keeps the property's template. No report, schedule or approval backfill.
begin;
set local lock_timeout = '3s';
set local statement_timeout = '30s';

-- Installing this before continuity would not preserve approved counts.
do $preflight$
begin
  if not exists (
    select 1 from pg_trigger where tgrelid = 'public.schedules'::regclass
      and tgname = 'schedules_reconcile_patrol_continuity_floating'
      and tgfoid = 'private.preserve_floating_patrol_schedule_publication_v1()'::regprocedure
      and tgenabled in ('O', 'A')
  ) then
    raise exception 'Floating patrol schedule continuity must be active before installing hit counts.';
  end if;
end;
$preflight$;

alter table private.floating_patrol_post_policy_properties
  add column hit_count smallint check (hit_count between 1 and 48);
alter table private.floating_patrol_scope_properties
  add column hit_count smallint check (hit_count between 1 and 48);

-- Market uses timed rounds, not an editable numeric requirement. Tell the
-- authorized editor which controls to disable without trusting that editor.
create function private.floating_patrol_managed_sites_v1()
returns uuid[] language sql immutable set search_path = '' as $$
  select array['265223eb-2db8-4cfd-b7cf-70e705fe6182'::uuid];
$$;
revoke all on function private.floating_patrol_managed_sites_v1() from public, anon, authenticated, service_role;

create function private.validate_floating_patrol_hit_counts_v1(p_site_ids uuid[], p_counts jsonb)
returns void language plpgsql immutable set search_path = '' as $$
begin
  if jsonb_typeof(p_counts) is distinct from 'object' or octet_length(p_counts::text) > 8192 then
    raise invalid_parameter_value using message = 'Supply hit counts only for selected patrol properties.';
  end if;
  if exists (
    select 1 from jsonb_each(p_counts) entry
    where not (entry.key = any(p_site_ids::text[]))
      or entry.key = any(private.floating_patrol_managed_sites_v1()::text[])
      or jsonb_typeof(entry.value) <> 'number' or entry.value::text !~ '^([1-9]|[1-3][0-9]|4[0-8])$'
  ) then
    raise invalid_parameter_value using message = 'Use whole hit counts from 1 to 48 only for selected properties without managed rounds.';
  end if;
end;
$$;
revoke all on function private.validate_floating_patrol_hit_counts_v1(uuid[], jsonb) from public, anon, authenticated, service_role;

-- For a completed occurrence use the policy in force before it ended. A
-- later edit cannot rewrite the required count for a pending report.
create function private.floating_patrol_post_revision_v1(p_shift_id uuid)
returns integer language sql stable set search_path = '' as $$
  select policy.revision
  from public.shifts shift join private.floating_patrol_post_policies policy
    on policy.post_id = shift.post_id and policy.approved_at < shift.ends_at
  where shift.id = p_shift_id order by policy.revision desc limit 1;
$$;
revoke all on function private.floating_patrol_post_revision_v1(uuid) from public, anon, authenticated, service_role;

-- The caller derives the permitted site set and exact revision from the
-- authoritative scope state. Only managers may include inactive approvals.
create function private.floating_patrol_hit_counts_v1(
  p_employee_id uuid, p_shift_id uuid, p_revision integer, p_site_ids uuid[]
)
returns jsonb language sql stable set search_path = '' as $$
  select coalesce(jsonb_object_agg(binding.site_id, binding.hit_count), '{}'::jsonb)
  from (
    select exact.site_id, exact.hit_count from private.floating_patrol_scope_properties exact
    where exact.shift_id = p_shift_id and exact.employee_id = p_employee_id and exact.revision = p_revision
    union all
    select inherited.site_id, inherited.hit_count
    from public.shifts shift join private.floating_patrol_post_policy_properties inherited
      on inherited.post_id = shift.post_id and inherited.revision = private.floating_patrol_post_revision_v1(p_shift_id)
    where p_revision is null and shift.id = p_shift_id
  ) binding
  where binding.site_id = any(p_site_ids) and binding.hit_count is not null;
$$;
revoke all on function private.floating_patrol_hit_counts_v1(uuid, uuid, integer, uuid[]) from public, anon, authenticated, service_role;

-- The v1 readers remain the Operations authorization and MFA gate.
create function public.get_floating_patrol_post_scope_v2(target_post_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare scope jsonb := public.get_floating_patrol_post_scope_v1(target_post_id);
begin
  return scope || jsonb_build_object(
    'managedSiteIds', private.floating_patrol_managed_sites_v1(),
    'hitCounts', (select coalesce(jsonb_object_agg(p.site_id, p.hit_count), '{}'::jsonb)
      from private.floating_patrol_post_policy_properties p
      where p.post_id = target_post_id and p.revision = (scope->>'revision')::integer and p.hit_count is not null));
end;
$$;
revoke all on function public.get_floating_patrol_post_scope_v2(uuid) from public, anon, authenticated, service_role;
grant execute on function public.get_floating_patrol_post_scope_v2(uuid) to authenticated;

create function public.get_floating_patrol_scope_v2(target_shift_id uuid, target_employee_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  scope jsonb := public.get_floating_patrol_scope_v1(target_shift_id, target_employee_id);
  exact_revision integer := (scope->>'revision')::integer;
  sites jsonb := case when exact_revision is null then scope->'siteIds' else scope->'approvedSiteIds' end;
begin
  return scope || jsonb_build_object(
    'managedSiteIds', private.floating_patrol_managed_sites_v1(),
    'postRevision', case when exact_revision is null and (scope->>'eligible')::boolean
      then private.floating_patrol_post_revision_v1(target_shift_id) end,
    'hitCounts', private.floating_patrol_hit_counts_v1(target_employee_id, target_shift_id, exact_revision,
      array(select value::uuid from jsonb_array_elements_text(sites))));
end;
$$;
revoke all on function public.get_floating_patrol_scope_v2(uuid, uuid) from public, anon, authenticated, service_role;
grant execute on function public.get_floating_patrol_scope_v2(uuid, uuid) to authenticated;

create function public.save_floating_patrol_post_scope_v2(
  target_post_id uuid, target_site_ids uuid[], target_expected_revision integer, target_reason text, target_hit_counts jsonb
)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare
  actor_id uuid := private.current_employee_id();
  clean_reason text := btrim(coalesce(target_reason, ''));
  current_post record;
  previous private.floating_patrol_post_policies%rowtype;
  selected_ids uuid[];
  eligible_count integer;
  next_revision integer;
begin
  if actor_id is null or private.patrol_can_manage() is not true then
    raise insufficient_privilege using message = 'Patrol Route Management with verified MFA is required.';
  end if;
  if target_post_id is null or target_site_ids is null
    or coalesce(array_ndims(target_site_ids), 1) <> 1 or cardinality(target_site_ids) > 100
    or array_position(target_site_ids, null) is not null or char_length(clean_reason) not between 8 and 500 then
    raise invalid_parameter_value using message = 'Choose a post and up to 100 distinct properties, and enter a reason of 8 to 500 characters.';
  end if;
  select coalesce(array_agg(distinct site_id order by site_id), '{}'::uuid[]) into selected_ids
    from unnest(target_site_ids) as picked(site_id);
  if cardinality(selected_ids) <> cardinality(target_site_ids) then
    raise invalid_parameter_value using message = 'Choose each patrol property at most once.';
  end if;

  perform private.validate_floating_patrol_hit_counts_v1(selected_ids, target_hit_counts);

  -- The same per-post fence is acquired for shared report mutations, even
  -- before the first approval. A busy write never exposes a fixed fallback.
  if not pg_try_advisory_xact_lock(hashtextextended('patrol:floating-post:' || target_post_id::text, 0)) then
    raise sqlstate 'PT409' using message = 'This post is being updated. Reload its approved properties before retrying.', detail = 'floating_patrol_post_busy';
  end if;
  select p.* into previous from private.floating_patrol_post_policies p where p.post_id = target_post_id order by p.revision desc limit 1;
  if previous.revision is distinct from target_expected_revision then
    raise sqlstate 'PT409' using message = 'The saved post policy changed. Reload and review before saving.', detail = 'floating_patrol_post_revision_changed';
  end if;
  if cardinality(selected_ids) = 0 and previous.revision is null then
    raise invalid_parameter_value using message = 'Select at least one approved property before setting up this post.';
  end if;
  if cardinality(selected_ids) > 0 then
    begin
      select p.site_id, site.client_id, p.requires_armed into current_post
      from public.posts p join public.sites site on site.id = p.site_id and site.active
      join public.clients client on client.id = site.client_id and client.status = 'active' and client.archived_at is null
      where p.id = target_post_id and p.active for share of p, site, client nowait;
      if not found then
        raise invalid_parameter_value using message = 'Choose an active post on an active property with an active client.';
      end if;
      perform 1 from public.sites site join public.clients client on client.id = site.client_id
      where site.id = any(selected_ids) and site.active and client.status = 'active' and client.archived_at is null
      order by site.id for share of site, client nowait;
      get diagnostics eligible_count = row_count;
    exception when lock_not_available then
      raise sqlstate 'PT409' using message = 'The post or a selected property is being updated. Reload before saving.', detail = 'floating_patrol_post_record_busy';
    end;
    if eligible_count <> cardinality(selected_ids) then
      raise invalid_parameter_value using message = 'Each selected property must be active and linked to an active client.';
    end if;
    if exists (
      select 1 from private.floating_patrol_post_policy_properties old
      join public.sites site on site.id = old.site_id
      where old.post_id = target_post_id and old.revision = previous.revision and old.site_id = any(selected_ids)
        and site.client_id is distinct from old.client_id
    ) then
      raise sqlstate 'PT409' using message = 'A selected property changed clients. Remove it and save before approving it for the new client.',
        detail = 'floating_patrol_property_client_changed';
    end if;
  else
    -- Revocation must still work if the post or client has been deactivated.
    select previous.anchor_site_id as site_id, previous.anchor_client_id as client_id, previous.requires_armed
      into current_post;
  end if;
  next_revision := coalesce(previous.revision, 0) + 1;
  insert into private.floating_patrol_post_policies (post_id, revision, anchor_site_id, anchor_client_id, requires_armed, approved_by, reason)
    values (target_post_id, next_revision, current_post.site_id, current_post.client_id, current_post.requires_armed, actor_id, clean_reason);
  insert into private.floating_patrol_post_policy_properties (post_id, revision, site_id, client_id, hit_count)
    select target_post_id, next_revision, site.id, site.client_id, (target_hit_counts->>site.id::text)::smallint
    from public.sites site where site.id = any(selected_ids);
  insert into private.audit_events (auth_user_id, employee_id, schema_name, table_name, operation, row_id, old_record, new_record)
  values ((select auth.uid()), actor_id, 'private', 'floating_patrol_post_policies', case when cardinality(selected_ids) = 0 then 'revoke' else 'approve' end,
    target_post_id::text, jsonb_build_object('revision', previous.revision),
    jsonb_build_object('revision', next_revision, 'postId', target_post_id, 'siteIds', selected_ids, 'hitCounts', target_hit_counts, 'reason', clean_reason));
  return public.get_floating_patrol_post_scope_v2(target_post_id);
end;
$$;
revoke all on function public.save_floating_patrol_post_scope_v2(uuid, uuid[], integer, text, jsonb) from public, anon, authenticated, service_role;
grant execute on function public.save_floating_patrol_post_scope_v2(uuid, uuid[], integer, text, jsonb) to authenticated;

create function public.save_floating_patrol_scope_v2(
  target_shift_id uuid, target_employee_id uuid, target_site_ids uuid[], target_expected_revision integer, target_reason text,
  target_hit_counts jsonb, target_expected_post_revision integer
)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare
  actor_id uuid := private.current_employee_id();
  clean_reason text := btrim(coalesce(target_reason, ''));
  current_shift record;
  observed_revision integer;
  site_ids uuid[];
  eligible_site_count integer;
begin
  if actor_id is null or (private.patrol_can_manage() or public.has_effective_permission('patrol.assignments.manage')) is not true then
    raise insufficient_privilege using message = 'Patrol Assignment Management permission is required.';
  end if;
  if target_shift_id is null or target_employee_id is null or target_site_ids is null
    or coalesce(array_ndims(target_site_ids), 1) <> 1 or cardinality(target_site_ids) > 100
    or array_position(target_site_ids, null) is not null or char_length(clean_reason) not between 8 and 500 then
    raise invalid_parameter_value using message = 'Choose the exact shift, employee and up to 100 properties, and enter a reason of 8 to 500 characters.';
  end if;
  select coalesce(array_agg(distinct site_id order by site_id), '{}'::uuid[]) into site_ids from unnest(target_site_ids) as picked(site_id);
  if cardinality(site_ids) <> cardinality(target_site_ids) then
    raise invalid_parameter_value using message = 'Choose each patrol property at most once.';
  end if;

  perform private.validate_floating_patrol_hit_counts_v1(site_ids, target_hit_counts);

  if not pg_try_advisory_xact_lock(hashtextextended('patrol:route-link:' || target_shift_id::text || ':' || target_employee_id::text, 0)) then
    raise sqlstate 'PT409' using message = 'This patrol shift is being updated. Refresh and try again.', detail = 'floating_patrol_shift_busy';
  end if;
  perform private.floating_patrol_lock_post_v1(target_shift_id);
  perform private.floating_patrol_lock_week_v1(target_shift_id);
  -- Fence row-level edits that do not use the schedule-publication lock.
  begin
    perform 1 from public.shifts s join public.shift_assignments a on a.shift_id = s.id and a.employee_id = target_employee_id
      join public.posts p on p.id = s.post_id join public.employees e on e.id = a.employee_id
      where s.id = target_shift_id for share of s, a, p, e nowait;
    perform 1 from public.sites s join public.clients c on c.id = s.client_id
      where s.id = any(site_ids) and s.active and c.status = 'active' and c.archived_at is null
      order by s.id for share of s, c nowait;
    get diagnostics eligible_site_count = row_count;
  exception when lock_not_available then
    raise sqlstate 'PT409' using message = 'The shift or a selected property is being updated. Refresh and try again.', detail = 'floating_patrol_record_busy';
  end;

  select f.* into current_shift from private.floating_patrol_shift_v1(target_employee_id, target_shift_id) f;
  if not found then
    raise invalid_parameter_value using message = 'Choose a current, published post shift assigned to this active employee.';
  end if;
  if cardinality(site_ids) > 0 and current_shift.ends_at <= statement_timestamp() then
    raise invalid_parameter_value using message = 'This shift has already ended. New properties cannot be added retroactively.';
  end if;
  if private.floating_patrol_native_precedence_v1(target_employee_id, target_shift_id) and cardinality(site_ids) > 0 then
    raise sqlstate 'PT409' using message = 'This shift already has a patrol route or a route awaiting review. Use its existing property rules.', detail = 'floating_patrol_native_route_conflict';
  end if;
  if eligible_site_count <> cardinality(site_ids) then
    raise invalid_parameter_value using message = 'Each selected property must be active and linked to an active client.';
  end if;
  select a.revision into observed_revision from private.floating_patrol_scope_approvals a
    where a.shift_id = target_shift_id and a.employee_id = target_employee_id order by a.revision desc limit 1;
  if observed_revision is distinct from target_expected_revision then
    raise sqlstate 'PT409' using message = 'Another update changed these properties. Refresh and review the current selection before saving.', detail = 'floating_patrol_revision_changed';
  end if;
  -- Once an exact decision exists, subsequent recurring edits cannot change it.
  -- Compare the reviewed inherited revision while holding the shared post lock.
  if observed_revision is null and current_shift.ends_at > statement_timestamp()
    and private.floating_patrol_post_revision_v1(target_shift_id) is distinct from target_expected_post_revision then
    raise sqlstate 'PT409' using message = 'The inherited property list changed. Refresh and review before saving.',
      detail = 'floating_patrol_post_revision_changed';
  end if;
  if observed_revision is null and exists (
    select 1 from private.floating_patrol_post_policy_properties inherited
    join public.sites site on site.id = inherited.site_id
    where inherited.post_id = current_shift.post_id and inherited.revision = target_expected_post_revision
      and inherited.site_id = any(site_ids) and inherited.client_id is distinct from site.client_id
  ) then
    raise sqlstate 'PT409' using message = 'An inherited property changed clients. Review its post approval before saving.',
      detail = 'floating_patrol_property_client_changed';
  end if;
  if observed_revision is null and cardinality(site_ids) = 0 and not exists (
    select 1 from private.floating_patrol_scope_state_v1(target_employee_id, target_shift_id) state
    where state.eligible and state.status = 'ready' and cardinality(state.site_ids) > 0
  ) then
    raise invalid_parameter_value using message = 'Select a property, or block a currently inherited property list for this shift.';
  end if;
  if exists (select 1 from private.floating_patrol_scope_properties prior
    join public.sites site on site.id = prior.site_id
    where prior.shift_id = target_shift_id and prior.employee_id = target_employee_id
      and prior.revision = observed_revision and prior.site_id = any(site_ids)
      and prior.client_id is distinct from site.client_id) then
    raise sqlstate 'PT409' using message = 'A selected property changed clients. Remove it and save before deliberately approving it for the new client.',
      detail = 'floating_patrol_property_client_changed';
  end if;

  insert into private.floating_patrol_scope_approvals (shift_id, employee_id, revision, shift_assignment_id, shift_assigned_at,
    schedule_id, post_id, starts_at, ends_at, time_zone, requires_armed, reason, approved_by)
  values (target_shift_id, target_employee_id, coalesce(observed_revision, 0) + 1, current_shift.assignment_id,
    current_shift.assigned_at, current_shift.schedule_id, current_shift.post_id, current_shift.starts_at,
    current_shift.ends_at, current_shift.time_zone, current_shift.requires_armed,
    clean_reason, actor_id);
  insert into private.floating_patrol_scope_properties (shift_id, employee_id, revision, site_id, client_id, hit_count)
  select target_shift_id, target_employee_id, coalesce(observed_revision, 0) + 1, s.id, s.client_id, (target_hit_counts->>s.id::text)::smallint
  from public.sites s where s.id = any(site_ids);
  insert into private.audit_events (auth_user_id, employee_id, schema_name, table_name, operation, row_id, old_record, new_record)
  values ((select auth.uid()), actor_id, 'private', 'floating_patrol_scope_approvals',
    case when cardinality(site_ids) = 0 then 'revoke' else 'approve' end,
    target_shift_id::text || ':' || target_employee_id::text,
    jsonb_build_object('revision', observed_revision), jsonb_build_object('revision', coalesce(observed_revision, 0) + 1,
      'shiftId', target_shift_id, 'employeeId', target_employee_id, 'siteIds', site_ids,
      'hitCounts', target_hit_counts, 'reason', clean_reason));
  return public.get_floating_patrol_scope_v2(target_shift_id, target_employee_id);
end;
$$;
revoke all on function public.save_floating_patrol_scope_v2(uuid, uuid, uuid[], integer, text, jsonb, integer) from public, anon, authenticated, service_role;
grant execute on function public.save_floating_patrol_scope_v2(uuid, uuid, uuid[], integer, text, jsonb, integer) to authenticated;

-- Legacy clients can still change selections. Keep any explicit counts on
-- retained sites, and require the normal reviewed revision even on this path.
create or replace function public.save_floating_patrol_post_scope_v1(
  target_post_id uuid, target_site_ids uuid[], target_expected_revision integer, target_reason text
)
returns jsonb language plpgsql volatile security invoker set search_path = '' as $$
declare
  previous jsonb := public.get_floating_patrol_post_scope_v2(target_post_id);
  retained jsonb;
begin
  select coalesce(jsonb_object_agg(entry.key, entry.value), '{}'::jsonb) into retained
    from jsonb_each(previous->'hitCounts') entry where entry.key::uuid = any(target_site_ids);
  return public.save_floating_patrol_post_scope_v2(target_post_id, target_site_ids, target_expected_revision,
    target_reason, retained) - 'hitCounts' - 'managedSiteIds';
end;
$$;

create or replace function public.save_floating_patrol_scope_v1(
  target_shift_id uuid, target_employee_id uuid, target_site_ids uuid[], target_expected_revision integer, target_reason text
)
returns jsonb language plpgsql volatile security invoker set search_path = '' as $$
declare
  previous jsonb := public.get_floating_patrol_scope_v2(target_shift_id, target_employee_id);
  retained jsonb;
begin
  select coalesce(jsonb_object_agg(entry.key, entry.value), '{}'::jsonb) into retained
    from jsonb_each(previous->'hitCounts') entry where entry.key::uuid = any(target_site_ids);
  return public.save_floating_patrol_scope_v2(target_shift_id, target_employee_id, target_site_ids,
    target_expected_revision, target_reason, retained, (previous->>'postRevision')::integer)
    - 'hitCounts' - 'managedSiteIds' - 'postRevision';
end;
$$;

-- An enrolled shared run keeps its approved snapshot. Sygilant owns the
-- optional resolver, and calls the unpinned helper for other sites. The
-- editor always shows the actual policy, not the run snapshot.
create function private.floating_patrol_report_hit_counts_v1(
  p_employee_id uuid, p_shift_id uuid, p_revision integer, p_site_ids uuid[]
)
returns jsonb language plpgsql stable security invoker set search_path = '' as $$
declare counts jsonb;
begin
  if coalesce(cardinality(p_site_ids), 0) = 0 then return '{}'::jsonb; end if;
  if to_regprocedure('private.sygilant_floating_run_counts_v1(uuid,uuid,integer,uuid[])') is null then
    return private.floating_patrol_hit_counts_v1(p_employee_id, p_shift_id, p_revision, p_site_ids);
  end if;
  execute 'select private.sygilant_floating_run_counts_v1($1, $2, $3, $4)'
    into strict counts using p_employee_id, p_shift_id, p_revision, p_site_ids;
  perform private.validate_floating_patrol_hit_counts_v1(p_site_ids, counts);
  return counts;
end;
$$;
revoke all on function private.floating_patrol_report_hit_counts_v1(uuid, uuid, integer, uuid[]) from public, anon, authenticated, service_role;

-- No site IDs or overrides outside the same canonical guard scope.
create function public.service_get_floating_patrol_scopes_v2(target_employee_id uuid, target_shift_ids uuid[])
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare result jsonb;
begin
  if (select auth.role()) is distinct from 'service_role' then
    raise insufficient_privilege using message = 'Service role required.';
  end if;
  if target_employee_id is null or target_shift_ids is null or coalesce(array_ndims(target_shift_ids), 1) <> 1
    or cardinality(target_shift_ids) > 100 or array_position(target_shift_ids, null) is not null then
    raise invalid_parameter_value using message = 'Choose a bounded employee shift set.';
  end if;
  select coalesce(jsonb_agg(jsonb_build_object('shift_id', requested.shift_id, 'employee_id', target_employee_id,
    'site_ids', s.site_ids, 'hit_counts',
    private.floating_patrol_report_hit_counts_v1(target_employee_id, requested.shift_id, s.revision, s.site_ids))
    order by requested.shift_id), '[]'::jsonb) into result
  from (select distinct unnest(target_shift_ids) as shift_id) requested
  cross join lateral private.floating_patrol_scope_state_v1(target_employee_id, requested.shift_id) s
  where s.configured and s.status <> 'native_route';
  return result;
end;
$$;
revoke all on function public.service_get_floating_patrol_scopes_v2(uuid, uuid[]) from public, anon, authenticated, service_role;
grant execute on function public.service_get_floating_patrol_scopes_v2(uuid, uuid[]) to service_role;

-- Reuse the authorization guard and transaction-scoped route/post/week
-- fences before resolving the count for a new report. NULL is a default,
-- never evidence that the site is authorized.
create function private.floating_patrol_site_hit_count_v1(
  target_employee_id uuid, target_shift_id uuid, target_site_id uuid
)
returns integer language plpgsql volatile security definer set search_path = '' as $$
declare resolved integer;
begin
  -- Fixed sites, native routes and unrelated assignments have no override.
  -- Avoid taking additional write fences when no floating site is in scope.
  if not exists (select 1 from private.floating_patrol_scope_state_v1(target_employee_id, target_shift_id) s
      where s.status = 'ready' and target_site_id = any(s.site_ids)) then
    return null;
  end if;
  if private.floating_patrol_site_authorized_v1(target_employee_id, target_shift_id, target_site_id) is not true then
    return null;
  end if;
  select (private.floating_patrol_report_hit_counts_v1(target_employee_id, target_shift_id, s.revision,
      array[target_site_id])->>target_site_id::text)::integer into resolved
    from private.floating_patrol_scope_state_v1(target_employee_id, target_shift_id) s
    where s.status = 'ready' and target_site_id = any(s.site_ids);
  return resolved;
end;
$$;
revoke all on function private.floating_patrol_site_hit_count_v1(uuid, uuid, uuid) from public, anon, authenticated, service_role;
grant execute on function private.floating_patrol_site_hit_count_v1(uuid, uuid, uuid) to service_role;

-- Retain the original unique lineage, original approval snapshot and exact
-- assignment checks. Copy the count together with its approved client binding.
create or replace function private.preserve_floating_patrol_schedule_publication_v1()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  carried record;
  publisher uuid := coalesce(private.current_employee_id(), new.published_by);
begin
  if new.previous_revision_id is null or not exists (
    select 1 from public.schedules prior
    where prior.id = new.previous_revision_id and prior.status = 'superseded'
      and prior.week_starts_on = new.week_starts_on and prior.revision < new.revision
      and prior.revision = (
        select max(latest.revision) from public.schedules latest
        where latest.week_starts_on = new.week_starts_on and latest.status = 'superseded'
          and latest.published_at is not null and latest.revision < new.revision
      )
  ) then return new; end if;

  -- Both publication paths hold the same week lock used by the approval RPC.
  for carried in
    with source_approvals as (
      select distinct on (approval.shift_id, approval.employee_id) approval.*
      from private.floating_patrol_scope_approvals approval
      where approval.schedule_id = new.previous_revision_id
      order by approval.shift_id, approval.employee_id, approval.revision desc
    ), matches as (
      select approval.*, target.id as next_shift_id, next_assignment.assignment_id as next_assignment_id
      from source_approvals approval
      join public.shifts source on source.id = approval.shift_id and source.schedule_id = approval.schedule_id
      join public.shift_assignments assignment on assignment.id = approval.shift_assignment_id
        and assignment.shift_id = source.id and assignment.employee_id = approval.employee_id
        and assignment.status in ('assigned', 'confirmed', 'completed') and assignment.canceled_at is null
      -- Bound the lookup before per-occurrence authorization; the full predicate below still governs.
      join public.shifts target on target.schedule_id = new.id and target.canceled_at is null
        and target.post_id = source.post_id and target.starts_at = source.starts_at and target.ends_at = source.ends_at
      cross join lateral private.floating_patrol_shift_v1(approval.employee_id, target.id) next_assignment
      where row(approval.shift_assigned_at, approval.post_id, approval.starts_at, approval.ends_at, approval.time_zone, approval.requires_armed)
        is not distinct from row(assignment.assigned_at, source.post_id, source.starts_at, source.ends_at, source.time_zone, source.requires_armed)
        and next_assignment.assigned_at = assignment.assigned_at
        and private.patrol_same_schedule_occurrence_v1(source.id, target.id)
        and not private.floating_patrol_native_precedence_v1(approval.employee_id, target.id)
        and exists (
          select 1
          from private.floating_patrol_schedule_ancestors_v1(target.id) target_root
          join private.floating_patrol_schedule_ancestors_v1(source.id) source_root using (shift_id)
        )
    ), unambiguous as (
      select matches.*,
        count(*) over (partition by shift_id, employee_id) as target_count,
        count(*) over (partition by next_shift_id, employee_id) as source_count
      from matches
    )
    select * from unambiguous where target_count = 1 and source_count = 1
  loop
    if publisher is null then
      raise insufficient_privilege using message = 'A recorded publisher is required to retain floating patrol approvals.';
    end if;
    insert into private.floating_patrol_scope_approvals
      (shift_id, employee_id, revision, shift_assignment_id, shift_assigned_at, schedule_id, post_id, starts_at,
       ends_at, time_zone, requires_armed, reason, approved_by, approved_at)
    values (carried.next_shift_id, carried.employee_id, 1, carried.next_assignment_id, carried.shift_assigned_at,
      new.id, carried.post_id, carried.starts_at, carried.ends_at, carried.time_zone, carried.requires_armed,
      carried.reason, carried.approved_by, carried.approved_at);

    -- A revocation produces an empty new approval. Keep all original client
    -- bindings so the existing live filters still govern the effective list.
    insert into private.floating_patrol_scope_properties (shift_id, employee_id, revision, site_id, client_id, hit_count)
    select carried.next_shift_id, carried.employee_id, 1, property.site_id, property.client_id, property.hit_count
    from private.floating_patrol_scope_properties property
    where property.shift_id = carried.shift_id and property.employee_id = carried.employee_id
      and property.revision = carried.revision;

    insert into private.audit_events (auth_user_id, employee_id, schema_name, table_name, operation, row_id, old_record, new_record)
    values (auth.uid(), publisher, 'private', 'floating_patrol_scope_approvals', 'preserve_schedule_revision',
      carried.next_shift_id::text,
      jsonb_build_object('shiftId', carried.shift_id, 'scheduleId', carried.schedule_id, 'revision', carried.revision),
      jsonb_build_object('shiftId', carried.next_shift_id, 'scheduleId', new.id, 'revision', 1, 'employeeId', carried.employee_id,
        'hitCounts', (select coalesce(jsonb_object_agg(property.site_id, property.hit_count), '{}'::jsonb)
          from private.floating_patrol_scope_properties property
          where property.shift_id = carried.next_shift_id and property.employee_id = carried.employee_id
            and property.revision = 1 and property.hit_count is not null)));
  end loop;
  return new;
end;
$$;

select pg_notify('pgrst', 'reload schema');
commit;
