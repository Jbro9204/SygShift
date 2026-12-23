-- Reduce repeated authorization reads. Same private signatures, definer,
-- empty search path and existing ACLs; no changes to approvals or history.
begin;
set local lock_timeout = '3s';
set local statement_timeout = '30s';

-- Keep expansion parameterized by a single indexed shift on each hop.
CREATE OR REPLACE FUNCTION private.floating_patrol_schedule_ancestors_v1(p_shift_id uuid)
 RETURNS TABLE(shift_id uuid)
 ROWS 65
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  with recursive ancestors(id, depth) as (
    select p_shift_id, 0
    union
    select link.source_shift_id, ancestors.depth + 1
    from ancestors
    cross join lateral (
      select l.source_shift_id, l.draft_shift_id, l.source_schedule_id, l.draft_schedule_id
      from private.schedule_shift_revision_links l where l.draft_shift_id = ancestors.id offset 0
    ) link
    join public.shifts parent on parent.id = link.source_shift_id and parent.schedule_id = link.source_schedule_id
    join public.shifts child on child.id = link.draft_shift_id and child.schedule_id = link.draft_schedule_id
    join public.schedules parent_schedule on parent_schedule.id = parent.schedule_id
    join public.schedules child_schedule on child_schedule.id = child.schedule_id
    where parent_schedule.week_starts_on = child_schedule.week_starts_on
      and link.source_shift_id <> link.draft_shift_id and ancestors.depth < 64
  )
  select distinct id from ancestors;
$function$;

CREATE OR REPLACE FUNCTION private.floating_patrol_predecessor_exists_v1(p_employee_id uuid, p_shift_id uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  with recursive previous_shifts(id, depth) as (
    select link.source_shift_id, 1 from private.schedule_shift_revision_links link where link.draft_shift_id = p_shift_id
    union
    select link.source_shift_id, previous_shifts.depth + 1
    from previous_shifts cross join lateral (
      select l.source_shift_id from private.schedule_shift_revision_links l
      where l.draft_shift_id = previous_shifts.id offset 0
    ) link
    where previous_shifts.depth < 64
  ), family(id, depth) as (
    -- A predecessor shares a validated ancestor with this shift. Traverse
    -- the same edges in reverse from that set once, not up from every
    -- approval in the week. Keep the original 64-hop limit on each leg.
    select root.shift_id, 0 from private.floating_patrol_schedule_ancestors_v1(p_shift_id) root
    union
    select link.draft_shift_id, family.depth + 1
    from family
    cross join lateral (
      select l.source_shift_id, l.draft_shift_id, l.source_schedule_id, l.draft_schedule_id
      from private.schedule_shift_revision_links l where l.source_shift_id = family.id offset 0
    ) link
    join public.shifts parent on parent.id = link.source_shift_id and parent.schedule_id = link.source_schedule_id
    join public.shifts child on child.id = link.draft_shift_id and child.schedule_id = link.draft_schedule_id
    join public.schedules parent_schedule on parent_schedule.id = parent.schedule_id
    join public.schedules child_schedule on child_schedule.id = child.schedule_id
    where parent_schedule.week_starts_on = child_schedule.week_starts_on
      and link.source_shift_id <> link.draft_shift_id and family.depth < 64
  ), relevant as materialized (
    -- Preserve the more conservative unverified direct-link rule too.
    select a.employee_id from previous_shifts p
    join private.floating_patrol_scope_approvals a on a.shift_id = p.id
    union
    select approval.employee_id
    from public.shifts target
    join public.schedules current_week on current_week.id = target.schedule_id
    join public.schedules prior_week on prior_week.week_starts_on = current_week.week_starts_on
      and prior_week.revision < current_week.revision and prior_week.published_at is not null
      and prior_week.status = 'superseded'
    join private.floating_patrol_scope_approvals approval on approval.schedule_id = prior_week.id
    where target.id = p_shift_id and approval.shift_id <> p_shift_id
      and approval.shift_id in (select family.id from family)
  )
  select exists (select 1 from previous_shifts where depth = 64)
    or exists (select 1 from relevant r where r.employee_id = p_employee_id or not exists (
      select 1 from private.floating_patrol_shift_v1(r.employee_id, p_shift_id)));
$function$;

-- Avoid evaluating the same precedence and lineage facts for every
-- projected status/flag. No result is cached beyond this invocation.
CREATE OR REPLACE FUNCTION private.floating_patrol_scope_state_v1(p_employee_id uuid, p_shift_id uuid)
 RETURNS TABLE(revision integer, configured boolean, eligible boolean, status text, approved_site_ids uuid[], site_ids uuid[])
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  with latest as (
    select a.* from private.floating_patrol_scope_approvals a
    where a.shift_id = p_shift_id and a.employee_id = p_employee_id
    order by a.revision desc limit 1
  ), facts as materialized (
    select latest.revision,
      latest.revision is not null
        or exists (select 1 from private.floating_patrol_scope_approvals prior where prior.shift_id = p_shift_id
          and prior.employee_id <> p_employee_id and not exists (
            select 1 from private.floating_patrol_shift_v1(prior.employee_id, p_shift_id)))
        or private.floating_patrol_predecessor_exists_v1(p_employee_id, p_shift_id) as exact_configured,
      current_shift.assignment_id is not null as current_assignment,
      coalesce(current_shift.ends_at > statement_timestamp(), false) as shift_bookable,
      private.floating_patrol_native_precedence_v1(p_employee_id, p_shift_id) as native_route,
      latest.revision is not null and current_shift.assignment_id is not null
        and row(latest.shift_assignment_id, latest.shift_assigned_at, latest.schedule_id, latest.post_id,
          latest.starts_at, latest.ends_at, latest.time_zone, latest.requires_armed)
          is not distinct from row(current_shift.assignment_id, current_shift.assigned_at, current_shift.schedule_id,
            current_shift.post_id, current_shift.starts_at, current_shift.ends_at, current_shift.time_zone, current_shift.requires_armed) as exact_approval,
      property_lists.approved_site_ids, property_lists.effective_site_ids,
      inherited.configured as inherited_configured, inherited.site_ids as inherited_site_ids
    from (values (true)) as seed(ignored)
    left join latest on true
    left join lateral private.floating_patrol_shift_v1(p_employee_id, p_shift_id) current_shift on true
    cross join lateral (
      select coalesce(array_agg(a.site_id order by a.site_id), '{}'::uuid[]) as approved_site_ids,
        coalesce(array_agg(a.site_id order by a.site_id) filter (where c.id is not null), '{}'::uuid[]) as effective_site_ids
      from private.floating_patrol_scope_properties a
      left join public.sites s on s.id = a.site_id and s.active and s.client_id = a.client_id
      left join public.clients c on c.id = s.client_id and c.status = 'active' and c.archived_at is null
      where a.shift_id = p_shift_id and a.employee_id = p_employee_id and a.revision = latest.revision
    ) as property_lists
    cross join lateral private.floating_patrol_post_assignment_v1(current_shift.post_id, current_shift.ends_at, current_shift.requires_armed) inherited
  )
  select facts.revision, facts.exact_configured or facts.inherited_configured,
    (facts.current_assignment and facts.shift_bookable and not facts.native_route),
    case when facts.native_route then 'native_route'
      when not facts.current_assignment then 'ineligible'
      when facts.exact_approval and cardinality(facts.effective_site_ids) > 0 then 'ready'
      when facts.exact_approval then 'blocked'
      when facts.exact_configured then 'review_required'
      when facts.inherited_configured and cardinality(facts.inherited_site_ids) > 0 then 'ready'
      when facts.inherited_configured then 'blocked'
      when not facts.shift_bookable then 'ended'
      else 'not_configured' end,
    facts.approved_site_ids,
    case when facts.native_route then '{}'::uuid[]
      when facts.exact_approval then facts.effective_site_ids
      when not facts.exact_configured then facts.inherited_site_ids
      else '{}'::uuid[] end
  from facts;
$function$;

commit;
