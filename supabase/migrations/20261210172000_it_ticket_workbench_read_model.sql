begin;

set local lock_timeout = '5s';

create function public.get_sygilant_technology_ticket_triage_v1(target_input jsonb)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  actor_id uuid := private.current_employee_id();
  actor_grants text[] := coalesce(public.get_effective_permissions(), '{}'::text[]);
  view_categories text[];
  clean_page integer;
  clean_size integer;
  clean_work text := coalesce(target_input ->> 'work', 'open');
  clean_search text := lower(btrim(coalesce(target_input ->> 'search', '')));
  clean_order text := coalesce(target_input ->> 'order', 'source');
  as_of timestamptz := statement_timestamp();
begin
  if jsonb_typeof(target_input) is distinct from 'object'
    or target_input - array['work', 'page', 'pageSize', 'search', 'order']::text[] <> '{}'::jsonb
    or coalesce(target_input ->> 'page', '1') !~ '^[1-9][0-9]{0,5}$'
    or coalesce(target_input ->> 'pageSize', '10') not in ('5', '10', '20')
    or clean_work not in (
      'open', 'unassigned', 'mine', 'waiting', 'attention', 'resolved', 'all',
      'priority', 'aged', 'reopened', 'mine-attention'
    )
    or clean_order not in ('source', 'priority', 'oldest')
    or (target_input ? 'search' and jsonb_typeof(target_input -> 'search') is distinct from 'string')
    or length(clean_search) > 120 then
    raise invalid_parameter_value using message = 'invalid_ticket_query';
  end if;

  -- This helper is the canonical MFA, application-access and IT-staff gate.
  -- It is intentionally called independently of the older workspace endpoint.
  view_categories := private.sygilant_technology_ticket_categories_v1('it');
  clean_page := least(coalesce((target_input ->> 'page')::integer, 1), 100000);
  clean_size := coalesce((target_input ->> 'pageSize')::integer, 10);

  return (
    with scoped as materialized (
      select
        ticket.id, ticket.ticket_number, ticket.subject, ticket.category, ticket.subcategory,
        case when ticket.status = 'closed' then 'resolved' else ticket.status end as status,
        ticket.priority, ticket.confidential, ticket.route_permission, ticket.submitted_by, ticket.assigned_to,
        ticket.first_response_at, ticket.resolved_at, ticket.closed_at, ticket.created_at, ticket.updated_at,
        coalesce(greatest(ticket.resolved_at, ticket.closed_at), ticket.resolved_at, ticket.closed_at) as last_resolution_at,
        ticket.status not in ('resolved', 'closed') as is_open,
        case ticket.priority when 'urgent' then 1 when 'high' then 2 when 'normal' then 3 else 4 end as priority_rank
      from public.support_tickets ticket
      where ticket.category = any(view_categories)
        and ticket.route_permission = private.support_route_permission(ticket.category, false)
        and private.sygilant_technology_ticket_matches_view_v1(
          ticket, 'it', view_categories, actor_id, actor_grants
        )
        and private.support_can_view(ticket)
    ), bucketed as materialized (
      select
        scoped.*,
        scoped.is_open and scoped.assigned_to is null as is_unassigned,
        scoped.is_open and scoped.assigned_to = actor_id as is_mine,
        scoped.is_open and scoped.status = 'waiting_on_employee' as is_waiting,
        scoped.is_open and scoped.priority in ('high', 'urgent') as is_priority,
        scoped.is_open and scoped.created_at <= as_of - interval '7 days' as is_aged,
        scoped.is_open and scoped.status = 'reopened' as is_reopened,
        scoped.is_open and (
          scoped.priority in ('high', 'urgent')
          or (scoped.status <> 'waiting_on_employee' and scoped.updated_at <= as_of - interval '72 hours')
        ) as is_attention
      from scoped
    ), triage_counts as (
      select
        count(*) filter (where is_open)::integer as open_count,
        count(*) filter (where is_unassigned)::integer as unassigned_count,
        count(*) filter (where is_mine)::integer as mine_count,
        count(*) filter (where is_waiting)::integer as waiting_count,
        count(*) filter (where is_attention)::integer as attention_count,
        count(*) filter (where not is_open)::integer as resolved_count,
        count(*)::integer as all_count,
        count(*) filter (where is_priority)::integer as priority_count,
        count(*) filter (where is_aged)::integer as aged_count,
        count(*) filter (where is_reopened)::integer as reopened_count,
        count(*) filter (where is_attention and assigned_to = actor_id)::integer as mine_attention_count
      from bucketed
    ), performance as (
      select
        count(*) filter (
          where created_at >= as_of - interval '30 days' and created_at <= as_of
        )::integer as created_count,
        count(*) filter (
          where first_response_at >= as_of - interval '30 days'
            and first_response_at <= as_of
            and first_response_at >= created_at
        )::integer as responded_count,
        round(percentile_cont(0.5) within group (
          order by extract(epoch from (first_response_at - created_at)) / 60.0
        ) filter (
          where first_response_at >= as_of - interval '30 days'
            and first_response_at <= as_of
            and first_response_at >= created_at
        ))::integer as median_first_response_minutes,
        count(*) filter (
          where not is_open
            and last_resolution_at >= as_of - interval '30 days'
            and last_resolution_at <= as_of
            and last_resolution_at >= created_at
        )::integer as resolved_count,
        round(percentile_cont(0.5) within group (
          order by extract(epoch from (last_resolution_at - created_at)) / 60.0
        ) filter (
          where not is_open
            and last_resolution_at >= as_of - interval '30 days'
            and last_resolution_at <= as_of
            and last_resolution_at >= created_at
        ))::integer as median_resolution_minutes
      from bucketed
    ), filtered as materialized (
      select candidate.*
      from bucketed candidate
      where case clean_work
        when 'open' then candidate.is_open
        when 'unassigned' then candidate.is_unassigned
        when 'mine' then candidate.is_mine
        when 'waiting' then candidate.is_waiting
        when 'attention' then candidate.is_attention
        when 'resolved' then not candidate.is_open
        when 'all' then true
        when 'priority' then candidate.is_priority
        when 'aged' then candidate.is_aged
        when 'reopened' then candidate.is_reopened
        when 'mine-attention' then candidate.is_attention and candidate.assigned_to = actor_id
        else false
      end
        and (clean_search = '' or strpos(lower(candidate.subject), clean_search) > 0
          or strpos(lower(concat('TKT-', lpad(candidate.ticket_number::text, 6, '0'))), clean_search) > 0)
    ), page_items as (
      select candidate.*,
        case when clean_order = 'oldest' then candidate.updated_at end as oldest_first,
        case when clean_order <> 'oldest' then candidate.priority_rank end as rank_first
      from filtered candidate
      order by oldest_first asc nulls last, rank_first asc nulls last, candidate.updated_at desc, candidate.id
      limit clean_size offset (clean_page - 1) * clean_size
    ), totals as (
      select count(*)::integer as total from filtered
    )
    select jsonb_build_object(
      'tickets', coalesce((
        select jsonb_agg(jsonb_build_object(
          'id', item.id, 'ticketNumber', concat('TKT-', lpad(item.ticket_number::text, 6, '0')),
          'subject', item.subject, 'category', item.category, 'subcategory', item.subcategory,
          'status', item.status, 'priority', item.priority, 'confidential', item.confidential,
          'routePermission', item.route_permission,
          'submittedBy', jsonb_build_object(
            'id', submitter.id,
            'name', concat(coalesce(nullif(submitter.preferred_name, ''), submitter.first_name), ' ', submitter.last_name)
          ),
          'assignedTo', case when assignee.id is null then null else jsonb_build_object(
            'id', assignee.id,
            'name', concat(coalesce(nullif(assignee.preferred_name, ''), assignee.first_name), ' ', assignee.last_name)
          ) end,
          'createdAt', item.created_at, 'updatedAt', item.updated_at
        ) order by item.oldest_first asc nulls last, item.rank_first asc nulls last, item.updated_at desc, item.id)
        from page_items item
        join public.employees submitter on submitter.id = item.submitted_by
        left join public.employees assignee on assignee.id = item.assigned_to
      ), '[]'::jsonb),
      'page', jsonb_build_object(
        'number', clean_page, 'size', clean_size, 'total', totals.total,
        'totalPages', greatest(1, ceil(totals.total::numeric / clean_size)::integer)
      ),
      'permissions', jsonb_build_object(
        'staffAccess', true,
        'canManage', 'support.tickets.manage' = any(actor_grants),
        'isAdmin', public.current_app_role() = 'admin'
      ),
      'triage', jsonb_build_object(
        'asOf', as_of,
        'remindersReady', coalesce(pg_catalog.has_function_privilege(
          'authenticated',
          pg_catalog.to_regprocedure('public.remind_sygilant_it_ticket_assignee_v1(jsonb)'),
          'EXECUTE'
        ), false),
        'counts', jsonb_build_object(
          'open', triage_counts.open_count,
          'unassigned', triage_counts.unassigned_count,
          'mine', triage_counts.mine_count,
          'waiting', triage_counts.waiting_count,
          'attention', triage_counts.attention_count,
          'resolved', triage_counts.resolved_count,
          'all', triage_counts.all_count,
          'priority', triage_counts.priority_count,
          'aged', triage_counts.aged_count,
          'reopened', triage_counts.reopened_count,
          'mineAttention', triage_counts.mine_attention_count
        ),
        'performance', jsonb_build_object(
          'days', 30,
          'created', performance.created_count,
          'responded', performance.responded_count,
          'medianFirstResponseMinutes', performance.median_first_response_minutes,
          'resolved', performance.resolved_count,
          'medianResolutionMinutes', performance.median_resolution_minutes
        )
      )
    )
    from totals cross join triage_counts cross join performance
  );
end
$$;

revoke all on function public.get_sygilant_technology_ticket_triage_v1(jsonb)
  from public, anon, authenticated, service_role;
grant execute on function public.get_sygilant_technology_ticket_triage_v1(jsonb) to authenticated;
comment on function public.get_sygilant_technology_ticket_triage_v1(jsonb) is
  'Provides an MFA-gated IT queue workbench with scoped work buckets, paging and rolling performance totals.';

notify pgrst, 'reload schema';

commit;
