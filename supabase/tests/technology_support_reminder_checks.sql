do $checks$
declare
  manager uuid := '10000000-0000-4000-8000-000000000003';
  viewer uuid := '10000000-0000-4000-8000-000000000004';
  handler uuid := '10000000-0000-4000-8000-000000000011';
  requester uuid := '10000000-0000-4000-8000-000000000001';
  target_ticket_id uuid;
  stale_ticket_id uuid;
  self_ticket_id uuid;
  ineligible_ticket_id uuid;
  waiting_ticket_id uuid;
  resolved_ticket_id uuid;
  target_ticket_stamp timestamptz;
  stale_stamp timestamptz;
  ticket_before jsonb;
  reminder_input jsonb;
  response jsonb;
  reminder_request_id uuid := gen_random_uuid();
  support_jobs_before bigint;
  events_before bigint;
begin
  perform set_config('fixture.actor', manager::text, true);
  perform set_config('fixture.aal2', 'true', true);

  insert into public.support_tickets (
    submitted_by, subject, category, subcategory, description, status, priority,
    route_permission, assigned_to, updated_at
  ) values (
    requester, 'Synthetic reminder target', 'technical', 'Application',
    'Synthetic ticket used only inside the rolled-back reminder regression.',
    'assigned', 'normal', 'admin.maintenance.manage', handler, clock_timestamp()
  ) returning id, updated_at into target_ticket_id, target_ticket_stamp;

  select to_jsonb(ticket.*) into ticket_before
  from public.support_tickets ticket where ticket.id = target_ticket_id;
  select count(*) into support_jobs_before from public.support_ticket_notifications;
  select count(*) into events_before
  from public.support_ticket_events event
  where event.ticket_id = target_ticket_id;

  reminder_input := jsonb_build_object(
    'ticketId', target_ticket_id,
    'requestId', reminder_request_id,
    'expectedUpdatedAt', target_ticket_stamp
  );
  response := public.remind_sygilant_it_ticket_assignee_v1(reminder_input);

  perform pg_temp.check_technology_support_reminder(
    'fixed success receipt reveals no recipient',
    response = jsonb_build_object('ticketId', target_ticket_id, 'operation', 'remind')
      and not (response ? 'recipientEmployeeId')
      and not (response ? 'notificationId')
  );
  perform pg_temp.check_technology_support_reminder(
    'one direct in-app reminder uses fixed bland ticket copy',
    (select count(*) = 1
      and bool_and(notification.recipient_employee_id = handler)
      and bool_and(notification.sender_employee_id = manager)
      and bool_and(notification.source_type = 'support_ticket_assignee_reminder')
      and bool_and(notification.source_id = target_ticket_id)
      and bool_and(notification.title = concat('TKT-', lpad(ticket.ticket_number::text, 6, '0'), ' · Assignment reminder'))
      and bool_and(notification.body = concat('TKT-', lpad(ticket.ticket_number::text, 6, '0'), ' is assigned to you and is waiting for your review. Open the ticket to review the current details and next step.'))
      and bool_and(notification.priority = 'important')
      and bool_and(not notification.requires_acknowledgement)
      and bool_and(not notification.action_required)
      and bool_and(notification.action_path = concat('/support?ticket=', target_ticket_id, '&it-workbench=1'))
      and bool_and(notification.action_label = 'Open ticket')
      and bool_and(notification.expires_at > clock_timestamp() + interval '23 hours 59 minutes')
      and bool_and(notification.expires_at <= clock_timestamp() + interval '24 hours 1 minute')
    from public.employee_notifications notification
    join public.support_tickets ticket on ticket.id = notification.source_id
    where notification.source_id = target_ticket_id)
  );
  perform pg_temp.check_technology_support_reminder(
    'manual reminder creates no email job or public ticket event',
    (select count(*) from public.support_ticket_notifications) = support_jobs_before
      and (select count(*) from public.support_ticket_events event where event.ticket_id = target_ticket_id) = events_before
  );
  perform pg_temp.check_technology_support_reminder(
    'manual reminder is excluded from push delivery',
    not exists (
      select 1
      from private.employee_push_delivery_fixture delivery
      join public.employee_notifications notification on notification.id = delivery.notification_id
      where notification.source_id = target_ticket_id
    )
  );
  insert into public.employee_notifications (
    recipient_employee_id, source_type, source_id, source_key, title, body
  ) values (
    handler, 'fixture_existing_source', null, concat('fixture-existing-source:', gen_random_uuid()),
    'Existing source', 'Existing notification sources retain push behavior.'
  );
  perform pg_temp.check_technology_support_reminder(
    'all existing notification sources retain push delivery',
    (select count(*) = 1
      from private.employee_push_delivery_fixture delivery
      join public.employee_notifications notification on notification.id = delivery.notification_id
      where notification.source_type = 'fixture_existing_source')
  );
  perform pg_temp.check_technology_support_reminder(
    'push trigger predicate is limited to the reminder source',
    (select trigger.tgtype = 5
      and trigger.tgenabled = 'O'
      and not trigger.tgisinternal
      and trigger.tgfoid = 'private.queue_employee_push()'::regprocedure
      and trigger.tgqual is not null
      and pg_get_triggerdef(trigger.oid, true) like '%support_ticket_assignee_reminder%'
    from pg_trigger trigger
    where trigger.tgrelid = 'public.employee_notifications'::regclass
      and trigger.tgname = 'employee_notification_push')
  );
  perform pg_temp.check_technology_support_reminder(
    'private receipt and existing audit ledger retain the action',
    (select count(*) = 1 from private.sygilant_it_ticket_reminder_receipts receipt
      where receipt.actor_id = manager and receipt.request_id = reminder_request_id
        and receipt.ticket_id = target_ticket_id and receipt.recipient_employee_id = handler)
      and (select count(*) = 1 from private.audit_events event
        where event.employee_id = manager and event.operation = 'REMIND_ASSIGNEE'
          and event.row_id = target_ticket_id::text and event.new_record ->> 'delivery' = 'in_app_only')
  );
  perform pg_temp.check_technology_support_reminder(
    'ticket state and version remain unchanged',
    (select to_jsonb(ticket.*) from public.support_tickets ticket where ticket.id = target_ticket_id) = ticket_before
  );

  response := public.remind_sygilant_it_ticket_assignee_v1(reminder_input);
  perform pg_temp.check_technology_support_reminder(
    'exact retry replays without another notification receipt or audit row',
    response = jsonb_build_object('ticketId', target_ticket_id, 'operation', 'remind')
      and (select count(*) = 1 from public.employee_notifications notification where notification.source_id = target_ticket_id)
      and (select count(*) = 1 from private.sygilant_it_ticket_reminder_receipts receipt where receipt.ticket_id = target_ticket_id)
      and (select count(*) = 1 from private.audit_events event where event.operation = 'REMIND_ASSIGNEE' and event.row_id = target_ticket_id::text)
  );

  begin
    perform public.remind_sygilant_it_ticket_assignee_v1(
      reminder_input || jsonb_build_object('expectedUpdatedAt', target_ticket_stamp + interval '1 second')
    );
    perform pg_temp.check_technology_support_reminder('request key cannot be reused for changed input', false);
  exception when sqlstate 'PT409' then
    perform pg_temp.check_technology_support_reminder(
      'request key cannot be reused for changed input', sqlerrm = 'ticket_request_conflict'
    );
  end;

  begin
    perform public.remind_sygilant_it_ticket_assignee_v1(
      reminder_input || jsonb_build_object('requestId', gen_random_uuid())
    );
    perform pg_temp.check_technology_support_reminder('active cooldown prevents reminder spam', false);
  exception when sqlstate 'PT409' then
    perform pg_temp.check_technology_support_reminder(
      'active cooldown prevents reminder spam', sqlerrm = 'ticket_reminder_recent'
    );
  end;

  update private.sygilant_it_ticket_reminder_receipts receipt
  set created_at = clock_timestamp() - interval '16 minutes'
  where receipt.actor_id = manager and receipt.request_id = reminder_request_id;
  response := public.remind_sygilant_it_ticket_assignee_v1(
    reminder_input || jsonb_build_object('requestId', gen_random_uuid())
  );
  perform pg_temp.check_technology_support_reminder(
    'bounded cooldown permits a later deliberate reminder',
    response = jsonb_build_object('ticketId', target_ticket_id, 'operation', 'remind')
      and (select count(*) = 2 from public.employee_notifications notification where notification.source_id = target_ticket_id)
  );

  update public.support_tickets
  set status = 'in_progress', updated_at = clock_timestamp() + interval '1 second'
  where id = target_ticket_id;
  response := public.remind_sygilant_it_ticket_assignee_v1(reminder_input);
  perform pg_temp.check_technology_support_reminder(
    'exact replay remains fixed after a later ticket version',
    response = jsonb_build_object('ticketId', target_ticket_id, 'operation', 'remind')
      and (select count(*) = 2 from public.employee_notifications notification where notification.source_id = target_ticket_id)
  );

  insert into public.support_tickets (
    submitted_by, subject, category, subcategory, description, status, priority,
    route_permission, assigned_to, updated_at
  ) values (
    requester, 'Synthetic stale reminder target', 'technical', 'Application',
    'Synthetic ticket used only inside the rolled-back stale reminder regression.',
    'assigned', 'normal', 'admin.maintenance.manage', handler, clock_timestamp()
  ) returning id, updated_at into stale_ticket_id, stale_stamp;
  update public.support_tickets
  set assigned_to = viewer, updated_at = clock_timestamp() + interval '1 second'
  where id = stale_ticket_id;
  begin
    perform public.remind_sygilant_it_ticket_assignee_v1(jsonb_build_object(
      'ticketId', stale_ticket_id, 'requestId', gen_random_uuid(), 'expectedUpdatedAt', stale_stamp
    ));
    perform pg_temp.check_technology_support_reminder('stale assignment and version fail before delivery', false);
  exception when sqlstate 'PT409' then
    perform pg_temp.check_technology_support_reminder(
      'stale assignment and version fail before delivery', sqlerrm = 'ticket_changed'
    );
  end;

  insert into public.support_tickets (
    submitted_by, subject, category, subcategory, description, status, priority,
    route_permission, assigned_to, updated_at, resolved_at
  ) values
    (requester, 'Synthetic self reminder', 'technical', 'Application', 'Synthetic self reminder denial.',
      'assigned', 'normal', 'admin.maintenance.manage', manager, clock_timestamp(), null),
    (requester, 'Synthetic ineligible reminder', 'technical', 'Application', 'Synthetic ineligible recipient denial.',
      'assigned', 'normal', 'admin.maintenance.manage', viewer, clock_timestamp(), null),
    (requester, 'Synthetic waiting reminder', 'technical', 'Application', 'Synthetic waiting-state denial.',
      'waiting_on_employee', 'normal', 'admin.maintenance.manage', handler, clock_timestamp(), null),
    (requester, 'Synthetic resolved reminder', 'technical', 'Application', 'Synthetic completed-state denial.',
      'resolved', 'normal', 'admin.maintenance.manage', handler, clock_timestamp(), clock_timestamp());
  select id into self_ticket_id from public.support_tickets where subject = 'Synthetic self reminder';
  select id into ineligible_ticket_id from public.support_tickets where subject = 'Synthetic ineligible reminder';
  select id into waiting_ticket_id from public.support_tickets where subject = 'Synthetic waiting reminder';
  select id into resolved_ticket_id from public.support_tickets where subject = 'Synthetic resolved reminder';

  begin
    perform public.remind_sygilant_it_ticket_assignee_v1(jsonb_build_object(
      'ticketId', self_ticket_id, 'requestId', gen_random_uuid(),
      'expectedUpdatedAt', (select updated_at from public.support_tickets where id = self_ticket_id)
    ));
    perform pg_temp.check_technology_support_reminder('self reminder denied', false);
  exception when insufficient_privilege then
    perform pg_temp.check_technology_support_reminder('self reminder denied', sqlerrm = 'ticket_not_available');
  end;

  begin
    perform public.remind_sygilant_it_ticket_assignee_v1(jsonb_build_object(
      'ticketId', ineligible_ticket_id, 'requestId', gen_random_uuid(),
      'expectedUpdatedAt', (select updated_at from public.support_tickets where id = ineligible_ticket_id)
    ));
    perform pg_temp.check_technology_support_reminder('ineligible assignee denied', false);
  exception when insufficient_privilege then
    perform pg_temp.check_technology_support_reminder('ineligible assignee denied', sqlerrm = 'ticket_not_available');
  end;

  begin
    perform public.remind_sygilant_it_ticket_assignee_v1(jsonb_build_object(
      'ticketId', waiting_ticket_id, 'requestId', gen_random_uuid(),
      'expectedUpdatedAt', (select updated_at from public.support_tickets where id = waiting_ticket_id)
    ));
    perform pg_temp.check_technology_support_reminder('waiting reminder is blocked', false);
  exception when sqlstate 'PT409' then
    perform pg_temp.check_technology_support_reminder(
      'waiting reminder is blocked', sqlerrm = 'ticket_reminder_unavailable'
    );
  end;
  begin
    perform public.remind_sygilant_it_ticket_assignee_v1(jsonb_build_object(
      'ticketId', resolved_ticket_id, 'requestId', gen_random_uuid(),
      'expectedUpdatedAt', (select updated_at from public.support_tickets where id = resolved_ticket_id)
    ));
    perform pg_temp.check_technology_support_reminder('completed reminder is blocked', false);
  exception when sqlstate 'PT409' then
    perform pg_temp.check_technology_support_reminder(
      'completed reminder is blocked', sqlerrm = 'ticket_reminder_unavailable'
    );
  end;

  begin
    perform public.remind_sygilant_it_ticket_assignee_v1(
      reminder_input || jsonb_build_object('recipientEmployeeId', handler)
    );
    perform pg_temp.check_technology_support_reminder('caller cannot select a recipient', false);
  exception when invalid_parameter_value then
    perform pg_temp.check_technology_support_reminder('caller cannot select a recipient', sqlerrm = 'invalid_ticket_reminder');
  end;

  perform set_config('fixture.aal2', 'false', true);
  begin
    perform public.remind_sygilant_it_ticket_assignee_v1(
      reminder_input || jsonb_build_object('requestId', gen_random_uuid())
    );
    perform pg_temp.check_technology_support_reminder('recent MFA is required', false);
  exception when insufficient_privilege then
    perform pg_temp.check_technology_support_reminder('recent MFA is required', true);
  end;

  perform set_config('fixture.actor', viewer::text, true);
  perform set_config('fixture.aal2', 'true', true);
  begin
    perform public.remind_sygilant_it_ticket_assignee_v1(
      reminder_input || jsonb_build_object('requestId', gen_random_uuid())
    );
    perform pg_temp.check_technology_support_reminder('read-only IT access cannot remind', false);
  exception when insufficient_privilege then
    perform pg_temp.check_technology_support_reminder('read-only IT access cannot remind', true);
  end;

  perform pg_temp.check_technology_support_reminder(
    'entry point and private receipt grants are exact',
    has_function_privilege('authenticated', 'public.remind_sygilant_it_ticket_assignee_v1(jsonb)', 'execute')
      and not has_function_privilege('anon', 'public.remind_sygilant_it_ticket_assignee_v1(jsonb)', 'execute')
      and not has_function_privilege('service_role', 'public.remind_sygilant_it_ticket_assignee_v1(jsonb)', 'execute')
      and not has_table_privilege('authenticated', 'private.sygilant_it_ticket_reminder_receipts', 'select')
      and not has_table_privilege('anon', 'private.sygilant_it_ticket_reminder_receipts', 'select')
      and (select relrowsecurity and relforcerowsecurity from pg_class
        where oid = 'private.sygilant_it_ticket_reminder_receipts'::regclass)
  );
end
$checks$;

select jsonb_build_object(
  'checks', count(*),
  'passed', bool_and(passed),
  'failed', coalesce(jsonb_agg(name order by name) filter (where not passed), '[]'::jsonb)
) from technology_support_reminder_checks;
