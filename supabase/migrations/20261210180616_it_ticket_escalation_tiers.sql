begin;
set local lock_timeout = '5s';

-- Catalog only: deliberately no employee overrides, role defaults, or grants.
insert into public.permission_catalog
  (code, category, name, description, risk_level, requires_mfa, locked, active)
values
  ('support.tickets.tier.tech1', 'IT Ticketing', 'IT Tickets: Tech 1',
    'Escalate authorized IT tickets to Tech 2, or to Senior if no eligible Tech 2 exists. Does not grant ticket or workspace access.', 'sensitive', true, false, true),
  ('support.tickets.tier.tech2', 'IT Ticketing', 'IT Tickets: Tech 2',
    'Claim Tech 2 escalations and escalate authorized IT tickets to Senior. Does not grant ticket or workspace access.', 'sensitive', true, false, true),
  ('support.tickets.tier.senior', 'IT Ticketing', 'IT Tickets: Senior',
    'Claim Senior IT escalations. Does not grant ticket or workspace access.', 'sensitive', true, false, true);

create table private.sygilant_it_ticket_escalations (
  id uuid primary key default gen_random_uuid(),
  ticket_id uuid not null references public.support_tickets(id) on delete restrict,
  requested_by uuid not null references public.employees(id) on delete restrict,
  source_tier text not null check (source_tier in ('tech1','tech2')),
  target_tier text not null check (target_tier in ('tech2','senior')),
  reason text not null check (char_length(reason) between 10 and 500),
  requested_at timestamptz not null default clock_timestamp(),
  ended_at timestamptz,
  claimed_by uuid references public.employees(id) on delete restrict,
  check (source_tier = 'tech1' or target_tier = 'senior'),
  check (claimed_by is null or (ended_at is not null and claimed_by <> requested_by)),
  check (ended_at is null or ended_at >= requested_at)
);

create unique index sygilant_it_ticket_escalation_one_pending_idx
  on private.sygilant_it_ticket_escalations(ticket_id) where ended_at is null;
create index sygilant_it_ticket_escalation_pending_tier_idx
  on private.sygilant_it_ticket_escalations(target_tier, requested_at, ticket_id) where ended_at is null;
create index sygilant_it_ticket_escalation_history_idx
  on private.sygilant_it_ticket_escalations(ticket_id, requested_at desc, id desc);

create table private.sygilant_it_ticket_escalation_receipts (
  actor_id uuid not null references public.employees(id) on delete restrict,
  request_id uuid not null,
  escalation_id uuid not null references private.sygilant_it_ticket_escalations(id) on delete restrict,
  ticket_id uuid not null references public.support_tickets(id) on delete restrict,
  request_hash bytea not null check (octet_length(request_hash) = 32),
  action text not null check (action in ('escalate','claim')),
  destination_tier text not null check (destination_tier in ('tech2','senior')),
  created_at timestamptz not null default clock_timestamp(),
  primary key(actor_id, request_id)
);

alter table private.sygilant_it_ticket_escalations enable row level security;
alter table private.sygilant_it_ticket_escalations force row level security;
alter table private.sygilant_it_ticket_escalation_receipts enable row level security;
alter table private.sygilant_it_ticket_escalation_receipts force row level security;
revoke all on table private.sygilant_it_ticket_escalations, private.sygilant_it_ticket_escalation_receipts
  from public, anon, authenticated, service_role;

create function private.sygilant_it_ticket_tier_v1(grants text[])
returns text language sql immutable set search_path = '' as $$
  select case
    when 'support.tickets.tier.senior' = any(grants) then 'senior'
    when 'support.tickets.tier.tech2' = any(grants) then 'tech2'
    when 'support.tickets.tier.tech1' = any(grants) then 'tech1'
    else null
  end
$$;

create function private.sygilant_it_ticket_escalation_account_ready_v1(target_employee uuid)
returns boolean language sql stable set search_path = '' as $$
  select exists (
    select 1 from public.employees employee
    join private.employee_accounts account on account.employee_id = employee.id
    join auth.users provider on provider.id = account.auth_user_id
    where employee.id = target_employee and employee.status = 'active'
      and account.disabled_at is null and not account.must_change_password
      and provider.deleted_at is null and (provider.banned_until is null or provider.banned_until <= statement_timestamp())
      and not exists (select 1 from private.emergency_access_authority authority
        where authority.employee_id = employee.id and authority.access_state <> 'active')
      and not exists (select 1 from private.password_change_requirements requirement
        where requirement.employee_id = employee.id and requirement.status = 'pending'
          and requirement.starts_at <= statement_timestamp())
  )
$$;

create function private.sygilant_it_ticket_escalation_actor_tier_v1(actor_id uuid, actor_grants text[])
returns text language sql stable set search_path = '' as $$
  select case
    when private.sygilant_it_ticket_tier_v1(actor_grants) is not null
      and actor_grants @> array['admin.maintenance.manage','support.tickets.manage']::text[]
      and private.sygilant_it_ticket_escalation_account_ready_v1(actor_id)
      and private.sygilant_technology_ticket_handler_v1(
        actor_id, private.support_route_permission('technical', false), 'it')
    then private.sygilant_it_ticket_tier_v1(actor_grants)
    else null
  end
$$;

create function private.sygilant_it_ticket_escalation_recipients_v1(actor_id uuid, ticket_requester uuid, actor_tier text)
returns table(employee_id uuid, tier text) language sql stable set search_path = '' as $$
  with candidates as materialized (
    select employee.id, private.sygilant_it_ticket_tier_v1(private.employee_effective_permissions(employee.id)) as rank
    from public.employees employee
    where actor_tier in ('tech1','tech2') and employee.status = 'active'
      and employee.id <> actor_id and employee.id <> ticket_requester
  ), eligible as materialized (
    select candidate.id, candidate.rank from candidates candidate
    where (candidate.rank = 'senior' or (actor_tier = 'tech1' and candidate.rank = 'tech2'))
      and private.sygilant_it_ticket_escalation_account_ready_v1(candidate.id)
      and private.sygilant_technology_ticket_handler_v1(
        candidate.id, private.support_route_permission('technical', false), 'it')
  )
  select eligible.id, eligible.rank from eligible
  where eligible.rank = case when actor_tier = 'tech1' and exists (
    select 1 from eligible tech2 where tech2.rank = 'tech2') then 'tech2' else 'senior' end
  order by eligible.id
$$;

-- The existing legacy assignment/resolve/transfer operations remain authoritative.
-- If they take the ticket out of a tier queue, retire that pending marker once;
-- a later reopen/unassignment must not resurrect an obsolete handoff.
create function private.sygilant_it_ticket_escalation_observer_v1()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from private.sygilant_it_ticket_escalations
      where ticket_id = new.id and ended_at is null) then
    update private.sygilant_it_ticket_escalations set ended_at = clock_timestamp()
    where ticket_id = new.id and ended_at is null;
  end if;
  return new;
end
$$;

create trigger sygilant_it_ticket_escalation_observer
after update of assigned_to, status, category, confidential, route_permission on public.support_tickets
for each row when (
  (old.assigned_to is distinct from new.assigned_to and new.assigned_to is not null)
  or (old.status is distinct from new.status and new.status in ('resolved','closed'))
  or old.category is distinct from new.category
  or old.confidential is distinct from new.confidential
  or old.route_permission is distinct from new.route_permission
)
execute function private.sygilant_it_ticket_escalation_observer_v1();

revoke all on function private.sygilant_it_ticket_tier_v1(text[]),
  private.sygilant_it_ticket_escalation_account_ready_v1(uuid),
  private.sygilant_it_ticket_escalation_actor_tier_v1(uuid,text[]),
  private.sygilant_it_ticket_escalation_recipients_v1(uuid,uuid,text),
  private.sygilant_it_ticket_escalation_observer_v1()
  from public, anon, authenticated, service_role;

create function public.get_sygilant_it_ticket_escalation_v1(target_input jsonb)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  actor_id uuid := private.current_employee_id();
  actor_grants text[] := coalesce(public.get_effective_permissions(), '{}'::text[]);
  view_categories text[];
  ticket public.support_tickets%rowtype;
  actor_tier text;
  pending private.sygilant_it_ticket_escalations%rowtype;
  last_reason text;
  recommended_tier text;
  can_manage boolean;
begin
  if jsonb_typeof(target_input) is distinct from 'object'
    or target_input - 'ticketId' <> '{}'::jsonb
    or not coalesce((target_input ->> 'ticketId') ~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$', false) then
    raise invalid_parameter_value using message = 'invalid_ticket_escalation';
  end if;
  view_categories := private.sygilant_technology_ticket_categories_v1('it');
  if not (actor_grants @> array['admin.maintenance.manage','support.tickets.manage']::text[]) then
    raise insufficient_privilege using message = 'ticket_not_available';
  end if;
  select candidate.* into ticket from public.support_tickets candidate
  where candidate.id = (target_input ->> 'ticketId')::uuid
    and private.sygilant_technology_ticket_matches_view_v1(candidate, 'it', view_categories, actor_id, actor_grants)
    and private.support_can_view(candidate);
  if not found then
    raise insufficient_privilege using message = 'ticket_not_available';
  end if;

  can_manage := 'support.tickets.manage' = any(actor_grants)
    and private.support_can_manage(ticket);
  actor_tier := private.sygilant_it_ticket_escalation_actor_tier_v1(actor_id, actor_grants);

  if ticket.status not in ('resolved','closed') and ticket.assigned_to is null then
    select route.* into pending from private.sygilant_it_ticket_escalations route
    where route.ticket_id = ticket.id and route.ended_at is null;
  end if;
  if can_manage then
    select route.reason into last_reason from private.sygilant_it_ticket_escalations route
    where route.ticket_id = ticket.id order by route.requested_at desc, route.id desc limit 1;
  end if;
  if can_manage and actor_tier in ('tech1','tech2') and pending.id is null
    and ticket.status not in ('resolved','closed') and ticket.submitted_by <> actor_id
    and (ticket.assigned_to is null or ticket.assigned_to = actor_id) then
    select min(recipient.tier) into recommended_tier
    from private.sygilant_it_ticket_escalation_recipients_v1(actor_id, ticket.submitted_by, actor_tier) recipient;
  end if;

  return jsonb_build_object(
    'ticketId', ticket.id,
    'category', ticket.category, 'confidential', ticket.confidential, 'routePermission', ticket.route_permission,
    'actorTier', actor_tier, 'recipientTier', pending.target_tier, 'recommendedTier', recommended_tier,
    'canEscalate', recommended_tier is not null,
    'canClaim', coalesce(can_manage and actor_tier = pending.target_tier
      and actor_id <> pending.requested_by and actor_id <> ticket.submitted_by, false),
    'reason', last_reason
  );
end
$$;

create function public.get_sygilant_it_ticket_escalation_queue_v1(target_input jsonb)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  actor_id uuid := private.current_employee_id();
  actor_grants text[] := coalesce(public.get_effective_permissions(), '{}'::text[]);
  view_categories text[];
  actor_tier text;
  page_number integer;
  page_size constant integer := 10;
  result jsonb;
begin
  if jsonb_typeof(target_input) is distinct from 'object'
    or target_input - array['page','pageSize']::text[] <> '{}'::jsonb
    or not coalesce((target_input ->> 'page') ~ '^[1-9][0-9]{0,4}$', false)
    or target_input ->> 'pageSize' is distinct from '10' then
    raise invalid_parameter_value using message = 'invalid_ticket_query';
  end if;
  page_number := (target_input ->> 'page')::integer;
  view_categories := private.sygilant_technology_ticket_categories_v1('it');
  actor_tier := private.sygilant_it_ticket_escalation_actor_tier_v1(actor_id, actor_grants);

  with routed as materialized (
    select ticket.id, ticket.ticket_number, ticket.subject, ticket.status, ticket.priority,
      ticket.category, ticket.confidential, ticket.route_permission, route.requested_at,
      route.source_tier, route.target_tier,
      case ticket.priority when 'urgent' then 1 when 'high' then 2 when 'normal' then 3 else 4 end as priority_order
    from private.sygilant_it_ticket_escalations route
    join public.support_tickets ticket on ticket.id = route.ticket_id
    where route.target_tier = actor_tier and route.ended_at is null
      and route.requested_by <> actor_id and ticket.submitted_by <> actor_id and ticket.assigned_to is null
      and ticket.status not in ('resolved','closed')
      and private.sygilant_technology_ticket_matches_view_v1(ticket, 'it', view_categories, actor_id, actor_grants)
      and private.support_can_view(ticket) and private.support_can_manage(ticket)
  ), page as (
    select * from routed order by priority_order, requested_at, id
    limit page_size offset (page_number - 1) * page_size
  ), totals as (select count(*) as total from routed)
  select jsonb_build_object(
    'actorTier', actor_tier,
    'tickets', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', page.id, 'ticketNumber', concat('TKT-', lpad(page.ticket_number::text, greatest(6,length(page.ticket_number::text)), '0')),
        'subject', page.subject, 'status', page.status, 'priority', page.priority,
        'category', page.category, 'confidential', page.confidential, 'routePermission', page.route_permission,
        'requestedAt', page.requested_at, 'fromTier', page.source_tier, 'targetTier', page.target_tier
      ) order by page.priority_order, page.requested_at, page.id) from page
    ), '[]'::jsonb),
    'page', jsonb_build_object('number', page_number, 'size', page_size,
      'total', totals.total, 'totalPages', greatest(1, ceil(totals.total::numeric / page_size)))
  ) into result from totals;
  return result;
end
$$;

create function public.apply_sygilant_it_ticket_escalation_v1(target_input jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
<<escalation>>
declare
  actor_id uuid := private.current_employee_id();
  actor_grants text[] := coalesce(public.get_effective_permissions(), '{}'::text[]);
  view_categories text[];
  ticket_id_value uuid;
  request_id_value uuid;
  action text := target_input ->> 'operation';
  action_reason text;
  expected_at timestamptz;
  request_hash_value bytea;
  ticket public.support_tickets%rowtype;
  pending private.sygilant_it_ticket_escalations%rowtype;
  receipt private.sygilant_it_ticket_escalation_receipts%rowtype;
  actor_tier text;
  destination_tier text;
  recipients uuid[];
  recipient_id uuid;
  ticket_label text;
  new_route uuid;
  next_assignee uuid;
begin
  if jsonb_typeof(target_input) is distinct from 'object'
    or target_input - array['ticketId','requestId','expectedUpdatedAt','operation','reason']::text[] <> '{}'::jsonb
    or action is null or action not in ('escalate','claim')
    or not coalesce((target_input ->> 'ticketId') ~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$', false)
    or not coalesce((target_input ->> 'requestId') ~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$', false)
    or not coalesce((target_input ->> 'expectedUpdatedAt') ~ '^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,6})?(Z|[+-]\d{2}:\d{2})$', false)
    or (action = 'claim' and target_input ? 'reason')
    or (action = 'escalate' and jsonb_typeof(target_input -> 'reason') is distinct from 'string') then
    raise invalid_parameter_value using message = 'invalid_ticket_escalation';
  end if;
  if action = 'escalate' then
    action_reason := regexp_replace(target_input ->> 'reason', '^[[:space:]]+|[[:space:]]+$', '', 'g');
    if char_length(action_reason) not between 10 and 500 then
      raise invalid_parameter_value using message = 'invalid_ticket_escalation';
    end if;
  end if;

  view_categories := private.sygilant_technology_ticket_categories_v1('it');
  actor_tier := private.sygilant_it_ticket_escalation_actor_tier_v1(actor_id, actor_grants);
  if actor_tier is null then
    raise insufficient_privilege using message = 'ticket_not_available';
  end if;

  ticket_id_value := (target_input ->> 'ticketId')::uuid;
  request_id_value := (target_input ->> 'requestId')::uuid;
  begin
    expected_at := (target_input ->> 'expectedUpdatedAt')::timestamptz;
  exception when invalid_datetime_format or datetime_field_overflow then
    raise invalid_parameter_value using message = 'invalid_ticket_escalation';
  end;
  request_hash_value := sha256(convert_to(jsonb_build_object(
    'ticketId', ticket_id_value, 'operation', action, 'reason', action_reason,
    'expectedUnixTime', extract(epoch from expected_at)
  )::text, 'UTF8'));

  if not pg_try_advisory_xact_lock(hashtextextended(
    concat('sygilant-it-ticket-escalation:', actor_id, ':', request_id_value), 0)) then
    raise sqlstate 'PT409' using message = 'ticket_request_busy';
  end if;

  begin
    select candidate.* into ticket from public.support_tickets candidate
    where candidate.id = ticket_id_value
      and private.sygilant_technology_ticket_matches_view_v1(candidate, 'it', view_categories, actor_id, actor_grants)
      and private.support_can_view(candidate) and private.support_can_manage(candidate)
      and candidate.submitted_by <> actor_id
    for update nowait;
  exception when lock_not_available then
    raise sqlstate 'PT409' using message = 'ticket_request_busy';
  end;
  if not found then
    raise insufficient_privilege using message = 'ticket_not_available';
  end if;

  select saved.* into receipt from private.sygilant_it_ticket_escalation_receipts saved
  where saved.actor_id = escalation.actor_id and saved.request_id = request_id_value;
  if found then
    if receipt.request_hash <> request_hash_value then
      raise sqlstate 'PT409' using message = 'ticket_request_conflict';
    end if;
    return jsonb_build_object('ticketId', ticket.id, 'operation', receipt.action, 'destinationTier', receipt.destination_tier);
  end if;

  if ticket.updated_at is distinct from expected_at then
    raise sqlstate 'PT409' using message = 'ticket_changed';
  end if;
  select route.* into pending from private.sygilant_it_ticket_escalations route
  where route.ticket_id = ticket.id and route.ended_at is null;

  if action = 'escalate' then
    if actor_tier not in ('tech1','tech2') or ticket.status in ('resolved','closed') or pending.id is not null
      or (ticket.assigned_to is not null and ticket.assigned_to <> actor_id) then
      raise sqlstate 'PT409' using message = 'ticket_escalation_unavailable';
    end if;
    select min(recipient.tier), array_agg(recipient.employee_id order by recipient.employee_id)
      into destination_tier, recipients
    from private.sygilant_it_ticket_escalation_recipients_v1(actor_id, ticket.submitted_by, actor_tier) recipient;
    if destination_tier is null then
      raise sqlstate 'PT409' using message = 'ticket_escalation_unavailable';
    end if;

    update public.support_tickets set assigned_to = null, updated_at = clock_timestamp()
    where id = ticket.id;
    insert into private.sygilant_it_ticket_escalations(ticket_id, requested_by, source_tier, target_tier, reason)
    values (ticket.id, actor_id, actor_tier, destination_tier, action_reason) returning id into new_route;

    ticket_label := concat('TKT-', lpad(ticket.ticket_number::text, greatest(6,length(ticket.ticket_number::text)), '0'));
    foreach recipient_id in array recipients loop
      -- This exact existing source is in-app only, including its no-device-push boundary.
      perform private.create_employee_notification(
        recipient_id, 'support_ticket_assignee_reminder', ticket.id,
        concat('support-it-escalation:', new_route, ':', recipient_id),
        concat(ticket_label, ' · IT escalation'),
        concat(ticket_label, ' reached your IT support tier. Open the ticket to review and claim the escalation.'),
        'important', false, concat('/support?ticket=', ticket.id, '&it-workbench=1'),
        'Open ticket', actor_id, null, clock_timestamp() + interval '24 hours'
      );
    end loop;
  else
    if pending.id is null or pending.target_tier is distinct from actor_tier
      or pending.requested_by = actor_id or ticket.assigned_to is not null
      or ticket.status in ('resolved','closed') then
      raise sqlstate 'PT409' using message = 'ticket_escalation_not_claimable';
    end if;
    destination_tier := pending.target_tier;
    new_route := pending.id;
    next_assignee := actor_id;
    -- End the pending record before assigning; the legacy observer then sees no active marker.
    update private.sygilant_it_ticket_escalations set ended_at = clock_timestamp(), claimed_by = actor_id
    where id = pending.id;
    update public.support_tickets set assigned_to = actor_id, updated_at = clock_timestamp()
    where id = ticket.id;
  end if;

  insert into private.sygilant_it_ticket_escalation_receipts
    (actor_id, request_id, escalation_id, ticket_id, request_hash, action, destination_tier)
  values (actor_id, request_id_value, new_route, ticket.id, request_hash_value, action, destination_tier);

  insert into private.audit_events
    (auth_user_id, employee_id, schema_name, table_name, operation, row_id, old_record, new_record)
  values (
    (select auth.uid()), actor_id, 'public', 'support_tickets',
    case when action = 'escalate' then 'IT_ESCALATE' else 'IT_CLAIM_ESCALATION' end, ticket.id::text,
    jsonb_build_object('assignedTo', ticket.assigned_to),
    jsonb_build_object('assignedTo', next_assignee, 'escalationId', new_route, 'requestId', request_id_value,
      'actorTier', actor_tier, 'destinationTier', destination_tier)
  );
  return jsonb_build_object('ticketId', ticket.id, 'operation', action, 'destinationTier', destination_tier);
end
$$;

revoke all on function public.get_sygilant_it_ticket_escalation_v1(jsonb),
  public.get_sygilant_it_ticket_escalation_queue_v1(jsonb),
  public.apply_sygilant_it_ticket_escalation_v1(jsonb)
  from public, anon, authenticated, service_role;
grant execute on function public.get_sygilant_it_ticket_escalation_v1(jsonb),
  public.get_sygilant_it_ticket_escalation_queue_v1(jsonb),
  public.apply_sygilant_it_ticket_escalation_v1(jsonb)
  to authenticated;

comment on table private.sygilant_it_ticket_escalations is
  'Private IT handoff history; only a single pending group may hold a ticket, with exact claim or legacy retirement.';

notify pgrst, 'reload schema';
commit;
