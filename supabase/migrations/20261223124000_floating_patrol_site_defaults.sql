-- Display only. Resolve the fixed patrol mode from the same active catalog
-- used for new Sygilant runs. Never manufacture a default, grant a site,
-- change a saved approval, or recalculate a draft or run already in progress.
begin;
set local lock_timeout = '3s';
set local statement_timeout = '30s';

create function private.floating_patrol_site_defaults_v1(p_sites jsonb, p_shift_id uuid)
returns jsonb language plpgsql stable security invoker set search_path = '' as $defaults$
declare result jsonb;
begin
  -- SygShift can be replayed without Sygilant. No template means unknown.
  if p_sites = '[]'::jsonb
    or to_regclass('public.sygilant_document_templates') is null
    or to_regclass('public.sygilant_document_template_versions') is null then
    return '{}'::jsonb;
  end if;
  with properties as (
    select site.id, site.client_id,
      (coalesce(shift.starts_at, statement_timestamp()) at time zone
        coalesce(nullif(site.time_zone,''), nullif(shift.time_zone,''), 'America/Denver'))::date as service_date
    from jsonb_array_elements_text(p_sites) allowed(id)
    join public.sites site on site.id = allowed.id::uuid and site.active
    join public.clients client on client.id = site.client_id and client.status = 'active' and client.archived_at is null
    left join public.shifts shift on shift.id = p_shift_id
    where (p_shift_id is null or shift.starts_at is not null)
      and not (site.id = any(private.floating_patrol_managed_sites_v1()))
  ), candidates as (
    select site.id, template.scope, template.effective_from <= site.service_date
        and (template.effective_until is null or template.effective_until >= site.service_date) as effective,
      version.content_definition #> '{patrolTemplate,controls,availableModes}' as modes,
      bool_or(template.scope = 'site') over (partition by site.id) as has_site_template
    from properties site
    join public.sygilant_document_templates template on template.document_type = 'patrol_shift_log'
      and template.status = 'active' and template.current_version_id = template.active_version_id
      and ((template.scope = 'site' and template.site_id = site.id and template.client_id = site.client_id)
        or (template.scope = 'company' and template.site_id is null and template.client_id is null
          and template.template_key = 'system_standard_patrol_shift_log'))
    left join public.sygilant_document_template_versions version
      on version.id = template.active_version_id and version.template_id = template.id
  ), applicable as (
    -- Do not substitute a company count for a site plan outside its dates.
    select id, modes, count(*) over (partition by id) as plan_count
    from candidates where effective and (scope = 'site' or not has_site_template)
  ), patrol_modes as (
    select plan.id, mode.value, count(*) over (partition by plan.id) as mode_count
    from applicable plan
    cross join lateral jsonb_array_elements(case when jsonb_typeof(plan.modes) = 'array' then plan.modes else '[]'::jsonb end) mode(value)
    where plan.plan_count = 1 and mode.value->>'key' = 'patrol'
  )
  select coalesce(jsonb_object_agg(id, value->'hitCount'), '{}'::jsonb) into result
  from patrol_modes where mode_count = 1 and value->>'kind' = 'fixed'
    and jsonb_typeof(value->'hitCount') = 'number' and value->>'hitCount' ~ '^([1-9]|[1-3][0-9]|4[0-8])$';
  return result;
end;
$defaults$;
revoke all on function private.floating_patrol_site_defaults_v1(jsonb,uuid) from public, anon, authenticated, service_role;

-- Preserve each reader's existing grants, v1 authorization and override
-- semantics. Only eligible siteIds can be used to look up a template.
create or replace function public.get_floating_patrol_post_scope_v2(target_post_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $post$
declare scope jsonb := public.get_floating_patrol_post_scope_v1(target_post_id);
begin
  return scope || jsonb_build_object(
    'managedSiteIds', private.floating_patrol_managed_sites_v1(),
    'siteDefaultHitCounts', private.floating_patrol_site_defaults_v1(scope->'siteIds', null),
    'hitCounts', (select coalesce(jsonb_object_agg(p.site_id, p.hit_count), '{}'::jsonb)
      from private.floating_patrol_post_policy_properties p
      where p.post_id = target_post_id and p.revision = (scope->>'revision')::integer and p.hit_count is not null));
end;
$post$;

create or replace function public.get_floating_patrol_scope_v2(target_shift_id uuid, target_employee_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $shift$
declare
  scope jsonb := public.get_floating_patrol_scope_v1(target_shift_id, target_employee_id);
  exact_revision integer := (scope->>'revision')::integer;
  sites jsonb := case when exact_revision is null then scope->'siteIds' else scope->'approvedSiteIds' end;
begin
  return scope || jsonb_build_object(
    'managedSiteIds', private.floating_patrol_managed_sites_v1(),
    'siteDefaultHitCounts', private.floating_patrol_site_defaults_v1(scope->'siteIds', target_shift_id),
    'postRevision', case when exact_revision is null and (scope->>'eligible')::boolean
      then private.floating_patrol_post_revision_v1(target_shift_id) end,
    'hitCounts', private.floating_patrol_hit_counts_v1(target_employee_id, target_shift_id, exact_revision,
      array(select value::uuid from jsonb_array_elements_text(sites))));
end;
$shift$;
commit;
