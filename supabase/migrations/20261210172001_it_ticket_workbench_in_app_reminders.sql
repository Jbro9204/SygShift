begin;
set local lock_timeout = '5s';

create table private.sygilant_it_ticket_reminder_receipts (
  actor_id uuid not null references public.employees(id) on delete restrict,
  request_id uuid not null,
  ticket_id uuid not null references public.support_tickets(id) on delete restrict,
  recipient_employee_id uuid not null references public.employees(id) on delete restrict,
  request_hash bytea not null check (octet_length(request_hash) = 32),
  expected_updated_at timestamptz not null,
  notification_id uuid not null unique references public.employee_notifications(id) on delete restrict,
  created_at timestamptz not null default clock_timestamp(),
  primary key (actor_id, request_id)
);

create index sygilant_it_ticket_reminder_cooldown_idx
  on private.sygilant_it_ticket_reminder_receipts(ticket_id, recipient_employee_id, created_at desc);

alter table private.sygilant_it_ticket_reminder_receipts enable row level security;
alter table private.sygilant_it_ticket_reminder_receipts force row level security;
revoke all on table private.sygilant_it_ticket_reminder_receipts from public, anon, authenticated, service_role;

comment on table private.sygilant_it_ticket_reminder_receipts is
  'One private audit and replay receipt for each manual in-app IT assignee reminder. No email delivery is created.';

do $$
declare
  predecessor record;
begin
  select
    trigger.oid,
    trigger.tgtype,
    trigger.tgenabled,
    trigger.tgqual,
    trigger.tgisinternal,
    trigger.tgfoid
  into predecessor
  from pg_catalog.pg_trigger trigger
  where trigger.tgrelid = 'public.employee_notifications'::regclass
    and trigger.tgname = 'employee_notification_push';

  if predecessor.oid is null
    or predecessor.tgtype <> 5
    or predecessor.tgenabled <> 'O'
    or predecessor.tgqual is not null
    or predecessor.tgisinternal
    or predecessor.tgfoid <> 'private.queue_employee_push()'::regprocedure then
    raise exception 'Unexpected employee_notification_push predecessor; refusing to change notification delivery.';
  end if;
end
$$;

create or replace trigger employee_notification_push
after insert on public.employee_notifications
for each row
when (new.source_type <> 'support_ticket_assignee_reminder')
execute function private.queue_employee_push();

create function public.remind_sygilant_it_ticket_assignee_v1(target_input jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  current_actor_id uuid := private.current_employee_id();
  actor_grants text[] := coalesce(public.get_effective_permissions(), '{}'::text[]);
  view_categories text[];
  action_ticket_id uuid;
  action_request_id uuid;
  expected_at timestamptz;
  action_hash bytea;
  ticket public.support_tickets%rowtype;
  recorded private.sygilant_it_ticket_reminder_receipts%rowtype;
  reminder_notification_id uuid;
  ticket_label text;
  replayed boolean := false;
begin
  if jsonb_typeof(target_input) is distinct from 'object'
    or target_input - array['ticketId', 'requestId', 'expectedUpdatedAt']::text[] <> '{}'::jsonb
    or not coalesce((target_input ->> 'ticketId') ~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$', false)
    or not coalesce((target_input ->> 'requestId') ~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$', false)
    or not coalesce((target_input ->> 'expectedUpdatedAt') ~ '^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,6})?(Z|[+-]\d{2}:\d{2})$', false) then
    raise invalid_parameter_value using message = 'invalid_ticket_reminder';
  end if;

  view_categories := private.sygilant_technology_ticket_categories_v1('it');
  if current_actor_id is null
    or public.has_mfa() is not true
    or not ('support.tickets.manage' = any(actor_grants)) then
    raise insufficient_privilege using message = 'ticket_not_available';
  end if;

  action_ticket_id := (target_input ->> 'ticketId')::uuid;
  action_request_id := (target_input ->> 'requestId')::uuid;
  begin
    expected_at := (target_input ->> 'expectedUpdatedAt')::timestamptz;
  exception when invalid_datetime_format or datetime_field_overflow then
    raise invalid_parameter_value using message = 'invalid_ticket_reminder';
  end;

  if not pg_try_advisory_xact_lock(hashtextextended(
    concat('sygilant-it-ticket-reminder:', current_actor_id, ':', action_request_id), 0
  )) then
    raise sqlstate 'PT409' using message = 'ticket_request_busy';
  end if;

  action_hash := sha256(convert_to(jsonb_build_object(
    'ticketId', action_ticket_id,
    'expectedUnixTime', extract(epoch from expected_at)
  )::text, 'UTF8'));

  select receipt.*
  into recorded
  from private.sygilant_it_ticket_reminder_receipts receipt
  where receipt.actor_id = current_actor_id
    and receipt.request_id = action_request_id;
  replayed := found;

  if replayed and recorded.request_hash <> action_hash then
    raise sqlstate 'PT409' using message = 'ticket_request_conflict';
  end if;

  begin
    select candidate.*
    into ticket
    from public.support_tickets candidate
    where candidate.id = action_ticket_id
      and candidate.category = 'technical'
      and not candidate.confidential
      and candidate.route_permission = private.support_route_permission('technical', false)
      and private.sygilant_technology_ticket_matches_view_v1(
        candidate, 'it', view_categories, current_actor_id, actor_grants
      )
      and private.support_can_view(candidate)
      and private.support_can_manage(candidate)
    for update nowait;
  exception when lock_not_available then
    raise sqlstate 'PT409' using message = 'ticket_request_busy';
  end;

  if not found then
    raise insufficient_privilege using message = 'ticket_not_available';
  end if;

  if replayed then
    return jsonb_build_object('ticketId', ticket.id, 'operation', 'remind');
  end if;

  if ticket.updated_at is distinct from expected_at then
    raise sqlstate 'PT409' using message = 'ticket_changed';
  end if;

  if ticket.status in ('waiting_on_employee', 'resolved', 'closed') then
    raise sqlstate 'PT409' using message = 'ticket_reminder_unavailable';
  end if;

  if ticket.assigned_to is null
    or ticket.assigned_to = current_actor_id
    or not private.sygilant_technology_ticket_handler_v1(
      ticket.assigned_to, ticket.route_permission, 'it'
    ) then
    raise insufficient_privilege using message = 'ticket_not_available';
  end if;

  if exists (
    select 1
    from private.sygilant_it_ticket_reminder_receipts receipt
    where receipt.ticket_id = ticket.id
      and receipt.recipient_employee_id = ticket.assigned_to
      and receipt.created_at > clock_timestamp() - interval '15 minutes'
  ) then
    raise sqlstate 'PT409' using message = 'ticket_reminder_recent';
  end if;

  ticket_label := concat('TKT-', lpad(ticket.ticket_number::text, 6, '0'));
  reminder_notification_id := private.create_employee_notification(
    ticket.assigned_to,
    'support_ticket_assignee_reminder',
    ticket.id,
    concat(
      'support-assignee-reminder:', ticket.id,
      ':actor:', current_actor_id,
      ':request:', action_request_id
    ),
    concat(ticket_label, ' · Assignment reminder'),
    concat(ticket_label, ' is assigned to you and is waiting for your review. Open the ticket to review the current details and next step.'),
    'important',
    false,
    concat('/support?ticket=', ticket.id, '&it-workbench=1'),
    'Open ticket',
    current_actor_id,
    null,
    clock_timestamp() + interval '24 hours'
  );

  if reminder_notification_id is null then
    raise sqlstate 'PT409' using message = 'ticket_request_conflict';
  end if;

  insert into private.sygilant_it_ticket_reminder_receipts (
    actor_id,
    request_id,
    ticket_id,
    recipient_employee_id,
    request_hash,
    expected_updated_at,
    notification_id
  ) values (
    current_actor_id,
    action_request_id,
    ticket.id,
    ticket.assigned_to,
    action_hash,
    expected_at,
    reminder_notification_id
  );

  insert into private.audit_events (
    auth_user_id,
    employee_id,
    schema_name,
    table_name,
    operation,
    row_id,
    new_record
  ) values (
    (select auth.uid()),
    current_actor_id,
    'public',
    'support_tickets',
    'REMIND_ASSIGNEE',
    ticket.id::text,
    jsonb_build_object(
      'requestId', action_request_id,
      'recipientEmployeeId', ticket.assigned_to,
      'notificationId', reminder_notification_id,
      'ticketUpdatedAt', ticket.updated_at,
      'delivery', 'in_app_only'
    )
  );

  return jsonb_build_object('ticketId', ticket.id, 'operation', 'remind');
end
$$;

revoke all on function public.remind_sygilant_it_ticket_assignee_v1(jsonb)
  from public, anon, authenticated, service_role;
grant execute on function public.remind_sygilant_it_ticket_assignee_v1(jsonb) to authenticated;

comment on function public.remind_sygilant_it_ticket_assignee_v1(jsonb) is
  'Sends one audited, cooldown-bound in-app reminder to the current eligible assignee of an active non-confidential IT ticket.';

notify pgrst, 'reload schema';
commit;
