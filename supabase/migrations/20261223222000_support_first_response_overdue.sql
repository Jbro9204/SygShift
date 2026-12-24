begin;

set local lock_timeout = '3s';
set local statement_timeout = '15s';

-- First-response windows by ticket priority. Notices are in-app only.
create function private.support_first_response_limit(target_priority text)
returns interval
language sql
immutable
set search_path = ''
as $$
  select case target_priority
    when 'urgent' then interval '4 hours'
    when 'high' then interval '24 hours'
    when 'normal' then interval '72 hours'
    when 'low' then interval '168 hours'
    else interval '72 hours'
  end
$$;
revoke all on function private.support_first_response_limit(text) from public, anon, authenticated, service_role;

-- Cut over once, without enrolling the existing queue or changing any ticket.
-- The worker may restart or roll back without moving this boundary.
create table private.support_first_response_activation (
  singleton boolean primary key default true check (singleton),
  starts_at timestamptz not null default clock_timestamp()
);
alter table private.support_first_response_activation enable row level security;
alter table private.support_first_response_activation force row level security;
revoke all on table private.support_first_response_activation from public, anon, authenticated, service_role;
insert into private.support_first_response_activation default values;

create table private.support_first_response_overdue_receipts (
  ticket_id uuid not null references public.support_tickets(id) on delete restrict,
  recipient_employee_id uuid not null references public.employees(id) on delete restrict,
  created_at timestamptz not null default clock_timestamp(),
  primary key (ticket_id, recipient_employee_id)
);
alter table private.support_first_response_overdue_receipts enable row level security;
alter table private.support_first_response_overdue_receipts force row level security;
revoke all on table private.support_first_response_overdue_receipts from public, anon, authenticated, service_role;

create function public.service_queue_support_first_response_overdue()
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  pending record;
  starts_at timestamptz;
  as_of timestamptz := statement_timestamp();
  queued integer := 0;
  skipped integer := 0;
  ticket_label text;
  notification_id uuid;
begin
  select config.starts_at into strict starts_at from private.support_first_response_activation config;

  -- Limit pending deliveries rather than repeatedly scanning the same first
  -- hundred tickets. Even one large route cannot overrun the delivery budget.
  for pending in
    select ticket.id, ticket.ticket_number, ticket.priority, recipient.employee_id
    from public.support_tickets ticket
    cross join lateral (
      select ticket.assigned_to as employee_id where ticket.assigned_to is not null
      union
      select handler.employee_id
      from private.support_notification_recipients(ticket.route_permission) handler
      where ticket.assigned_to is null
    ) recipient
    where ticket.first_response_at is null
      and ticket.status not in ('resolved', 'closed')
      and ticket.created_at >= starts_at
      and ticket.created_at + private.support_first_response_limit(ticket.priority) <= as_of
      and not exists (
        select 1 from private.support_first_response_overdue_receipts receipt
        where receipt.ticket_id = ticket.id and receipt.recipient_employee_id = recipient.employee_id
      )
      and private.support_employee_can_view(recipient.employee_id, ticket)
    order by ticket.created_at, ticket.id, recipient.employee_id
    limit 100
    for no key update of ticket skip locked
  loop
    -- Claim and deliver in the same transaction. A competing worker cannot
    -- create a second notice and a failed insert rolls back the claim.
    insert into private.support_first_response_overdue_receipts(ticket_id, recipient_employee_id)
    values (pending.id, pending.employee_id)
    on conflict (ticket_id, recipient_employee_id) do nothing;
    if not found then
      skipped := skipped + 1;
      continue;
    end if;

    ticket_label := concat('TKT-', lpad(pending.ticket_number::text, greatest(6, length(pending.ticket_number::text)), '0'));
    notification_id := private.create_employee_notification(
      pending.employee_id,
      'support_ticket_first_response_overdue',
      pending.id,
      concat('support-first-response-overdue:', pending.id, ':', pending.employee_id),
      concat(ticket_label, ' · First response overdue'),
      concat(ticket_label, ' is still waiting for a first staff reply.'),
      case when pending.priority in ('high', 'urgent') then 'urgent' else 'important' end,
      false,
      concat('/support?ticket=', pending.id),
      'Open ticket',
      null,
      null,
      as_of + interval '7 days'
    );
    if notification_id is null then
      skipped := skipped + 1;
    else
      queued := queued + 1;
    end if;
  end loop;

  return jsonb_build_object('queuedCount', queued, 'skippedCount', skipped);
end
$$;

revoke all on function public.service_queue_support_first_response_overdue() from public, anon, authenticated;
grant execute on function public.service_queue_support_first_response_overdue() to service_role;

-- Keep these overdue notices in the personal inbox only. Device push stays
-- excluded for the existing IT assignee reminder source as well.
create or replace trigger employee_notification_push
after insert on public.employee_notifications
for each row
when (new.source_type not in ('support_ticket_assignee_reminder', 'support_ticket_first_response_overdue'))
execute function private.queue_employee_push();

commit;
