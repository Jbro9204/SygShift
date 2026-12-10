create function pg_temp.escalation_ticket(requester uuid, assignee uuid, category text default 'technical',
  confidential boolean default false, route_permission text default 'admin.maintenance.manage')
returns uuid language sql set search_path = '' as $$
  insert into public.support_tickets(submitted_by, assigned_to, subject, category, subcategory, description,
    status, priority, confidential, route_permission, updated_at)
  values (requester, assignee, 'Synthetic escalation test', category, 'Application',
    'Synthetic data in a rolled-back local database', 'in_progress', 'high', confidential, route_permission, clock_timestamp())
  returning id
$$;

create function pg_temp.escalation_input(ticket_id uuid, action text, reason text default null)
returns jsonb language sql set search_path = '' as $$
  select jsonb_build_object('ticketId', ticket.id, 'operation', action, 'requestId', gen_random_uuid(),
    'expectedUpdatedAt', ticket.updated_at) || case when reason is null then '{}'::jsonb else jsonb_build_object('reason', reason) end
  from public.support_tickets ticket where ticket.id = ticket_id
$$;

create function pg_temp.require_it_exception(rpc text, payload jsonb, sql_code text, sql_message text)
returns boolean language plpgsql set search_path = '' as $$
begin
  if rpc = 'apply' then perform public.apply_sygilant_it_ticket_escalation_v1(payload);
  elsif rpc = 'detail' then perform public.get_sygilant_it_ticket_escalation_v1(payload);
  elsif rpc = 'queue' then perform public.get_sygilant_it_ticket_escalation_queue_v1(payload);
  else raise exception 'Unknown fixture RPC';
  end if;
  return false;
exception when others then
  return sqlstate = sql_code and (sql_message is null or sqlerrm = sql_message);
end
$$;

do $checks$
declare
  tech1 uuid := '10000000-0000-4000-8000-000000000003';
  viewer uuid := '10000000-0000-4000-8000-000000000004';
  admin_without_route uuid := '10000000-0000-4000-8000-000000000005';
  disabled uuid := '10000000-0000-4000-8000-000000000006';
  tech2 uuid := '10000000-0000-4000-8000-000000000011';
  senior uuid := '10000000-0000-4000-8000-000000000012';
  other_tech2 uuid := '10000000-0000-4000-8000-000000000013';
  requester uuid := '10000000-0000-4000-8000-000000000001';
  hidden_ticket uuid;
  other_ticket uuid;
  self_ticket uuid;
  fallback_ticket uuid;
  legacy_ticket uuid;
  legacy_assigned uuid;
  target_ticket uuid;
  focus jsonb;
  mutation jsonb;
  response jsonb;
  claim_payload jsonb;
  list_page jsonb := '{"page":1,"pageSize":10}'::jsonb;
  private_reason text := 'Pending device authentication diagnostics';
  job_count bigint;
  event_count bigint;
begin
  perform pg_temp.check_technology_support_reminder('exact active sensitive IT catalog, zero auto-grants', (
    select count(*) = 3 and bool_and(category = 'IT Ticketing' and risk_level = 'sensitive' and requires_mfa and not locked and active
      and case code when 'support.tickets.tier.tech1' then name = 'IT Tickets: Tech 1'
                    when 'support.tickets.tier.tech2' then name = 'IT Tickets: Tech 2'
                    when 'support.tickets.tier.senior' then name = 'IT Tickets: Senior' else false end)
    from public.permission_catalog where code like 'support.tickets.tier.%')
      and not exists (select 1 from public.access_role_permissions)
      and not exists (select 1 from public.employee_permission_overrides)
      and not exists (select 1 from public.employees e, unnest(e.permissions) p where p like 'support.tickets.tier.%'));
  perform pg_temp.check_technology_support_reminder('anonymous and service roles have no RPC or raw table privileges',
    not has_function_privilege('anon','public.apply_sygilant_it_ticket_escalation_v1(jsonb)','EXECUTE')
    and not has_function_privilege('service_role','public.get_sygilant_it_ticket_escalation_queue_v1(jsonb)','EXECUTE')
    and not has_table_privilege('authenticated','private.sygilant_it_ticket_escalations','SELECT')
    and not has_table_privilege('service_role','private.sygilant_it_ticket_escalation_receipts','SELECT')
    and (select bool_and(relrowsecurity and relforcerowsecurity) from pg_class where oid in (
      'private.sygilant_it_ticket_escalations'::regclass, 'private.sygilant_it_ticket_escalation_receipts'::regclass)));

  update public.employees set permissions = permissions || array['support.tickets.tier.tech1'] where id = tech1;
  update public.employees set permissions = permissions || array['support.tickets.tier.tech2'] where id in (tech2, other_tech2, viewer);
  update public.employees set permissions = permissions || array['support.tickets.tier.tech2','support.tickets.tier.senior']
    where id in (senior, admin_without_route);
  update public.employees e set permissions = src.permissions
    from public.employees src where e.id = disabled and src.id = tech2;
  update public.employees set status = 'inactive' where id = other_tech2;

  target_ticket := pg_temp.escalation_ticket(requester, tech1);
  focus := jsonb_build_object('ticketId', target_ticket);
  mutation := pg_temp.escalation_input(target_ticket, 'escalate', '   ' || private_reason || '   ');
  hidden_ticket := pg_temp.escalation_ticket(requester, tech1, 'technical', true);
  other_ticket := pg_temp.escalation_ticket(requester, tech1, 'account_access', false, 'admin.users.manage');
  self_ticket := pg_temp.escalation_ticket(tech1, tech1);

  perform set_config('fixture.actor', tech1::text, true);
  perform set_config('fixture.aal2', 'false', true);
  perform pg_temp.check_technology_support_reminder('unverified MFA denied before revealing or mutating',
    pg_temp.require_it_exception('apply',mutation,'42501',null)
    and pg_temp.require_it_exception('detail',focus,'42501',null));
  perform set_config('fixture.aal2', 'true', true);

  perform pg_temp.check_technology_support_reminder('IT route excludes confidential and cross-category tickets',
    pg_temp.require_it_exception('detail',jsonb_build_object('ticketId',hidden_ticket),'42501',null)
    and pg_temp.require_it_exception('apply',pg_temp.escalation_input(other_ticket,'escalate',private_reason),'42501',null)
    and pg_temp.require_it_exception('apply',pg_temp.escalation_input(self_ticket,'escalate',private_reason),'42501',null));
  perform pg_temp.check_technology_support_reminder('bad revisions, reason, queue paging and injected fields are rejected',
    pg_temp.require_it_exception('apply',mutation || '{"expectedUpdatedAt":"2000-01-01T00:00:00Z"}','PT409','ticket_changed')
    and pg_temp.require_it_exception('apply',mutation || '{"reason":"short"}','22023','invalid_ticket_escalation')
    and pg_temp.require_it_exception('apply',mutation || jsonb_build_object('reason',repeat('x',501)),'22023','invalid_ticket_escalation')
    and pg_temp.require_it_exception('apply',mutation || '{"destinationTier":"senior"}','22023','invalid_ticket_escalation')
    and pg_temp.require_it_exception('queue','{"page":1,"pageSize":100}','22023','invalid_ticket_query'));

  response := public.get_sygilant_it_ticket_escalation_v1(focus);
  perform pg_temp.check_technology_support_reminder('Tech 1 recommends eligible Tech 2 ahead of Senior',
    response @> '{"actorTier":"tech1","recipientTier":null,"recommendedTier":"tech2","canEscalate":true,"canClaim":false,
                   "reason":null,"confidential":false,"category":"technical","routePermission":"admin.maintenance.manage"}');
  select count(*) into job_count from public.support_ticket_notifications;
  select count(*) into event_count from public.support_ticket_events;
  response := public.apply_sygilant_it_ticket_escalation_v1(mutation);
  perform pg_temp.check_technology_support_reminder('same ticket retains status and priority, releases prior assignee to exact tier',
    response = jsonb_build_object('ticketId',target_ticket,'operation','escalate','destinationTier','tech2')
    and (select status = 'in_progress' and priority = 'high' and assigned_to is null
      from public.support_tickets where id = target_ticket)
    and (select count(*) = 1 and bool_and(requested_by = tech1 and source_tier = 'tech1' and target_tier = 'tech2'
      and reason = private_reason and ended_at is null and claimed_by is null)
      from private.sygilant_it_ticket_escalations where ticket_id = target_ticket));
  perform pg_temp.check_technology_support_reminder('exact replay does not duplicate effects; changed input conflicts',
    public.apply_sygilant_it_ticket_escalation_v1(mutation) = response
    and pg_temp.require_it_exception('apply',mutation || '{"reason":"Altering the same request"}','PT409','ticket_request_conflict')
    and (select count(*) = 1 from private.sygilant_it_ticket_escalation_receipts where ticket_id = target_ticket));
  perform pg_temp.check_technology_support_reminder('only eligible Tech 2 gets generic private in-app alert, no email or push',
    (select count(*) = 1 and bool_and(recipient_employee_id = tech2
      and source_type = 'support_ticket_assignee_reminder'
      and source_key like 'support-it-escalation:%'
      and action_path = concat('/support?ticket=',target_ticket,'&it-workbench=1')
      and position(private_reason in body) = 0)
      from public.employee_notifications where source_id = target_ticket)
    and (select count(*) from public.support_ticket_notifications) = job_count
    and (select count(*) from public.support_ticket_events) = event_count
    and not exists (select 1 from private.employee_push_delivery_fixture));

  claim_payload := pg_temp.escalation_input(target_ticket,'claim');
  perform set_config('fixture.actor', senior::text, true);
  response := public.get_sygilant_it_ticket_escalation_queue_v1(list_page);
  perform pg_temp.check_technology_support_reminder('highest granted tier wins; Senior cannot claim Tech 2 queue',
    response @> '{"actorTier":"senior","tickets":[],"page":{"total":0}}'
    and pg_temp.require_it_exception('apply',claim_payload,'PT409','ticket_escalation_not_claimable'));
  perform set_config('fixture.actor', admin_without_route::text, true);
  perform pg_temp.check_technology_support_reminder('admin lacking exact named route cannot inspect or act via tier',
    pg_temp.require_it_exception('apply',claim_payload,'42501',null)
    and pg_temp.require_it_exception('detail',focus,'42501',null));
  perform set_config('fixture.actor', viewer::text, true);
  perform pg_temp.check_technology_support_reminder('ticket view plus tier does not grant management or private reason',
    pg_temp.require_it_exception('apply',claim_payload,'42501',null)
    and pg_temp.require_it_exception('detail',focus,'42501',null));
  perform set_config('fixture.actor', requester::text, true);
  perform pg_temp.check_technology_support_reminder('requester cannot read private reason through escalation RPC',
    pg_temp.require_it_exception('detail',focus,'42501',null)
    and pg_temp.require_it_exception('apply',claim_payload,'42501',null));

  perform set_config('fixture.actor', tech2::text, true);
  response := public.get_sygilant_it_ticket_escalation_queue_v1(list_page);
  perform pg_temp.check_technology_support_reminder('exact target queue sees one canonical scoped ticket and no reason',
    response @> jsonb_build_object('actorTier','tech2','page','{"total":1,"totalPages":1}'::jsonb)
    and (response -> 'tickets' -> 0) @> jsonb_build_object('id',target_ticket,'fromTier','tech1','targetTier','tech2',
      'category','technical','routePermission','admin.maintenance.manage','confidential',false)
    and not ((response -> 'tickets' -> 0) ? 'reason'));
  response := public.get_sygilant_it_ticket_escalation_v1(focus);
  perform pg_temp.check_technology_support_reminder('authorized IT manager sees private reason and pending exact claim',
    response @> jsonb_build_object('recipientTier','tech2','recommendedTier',null,'canEscalate',false,'canClaim',true,'reason',private_reason));
  response := public.apply_sygilant_it_ticket_escalation_v1(claim_payload);
  perform pg_temp.check_technology_support_reminder('claim assigns exact actor and exact retry stays idempotent and off queue',
    response = jsonb_build_object('ticketId',target_ticket,'operation','claim','destinationTier','tech2')
    and public.apply_sygilant_it_ticket_escalation_v1(claim_payload) = response
    and (select assigned_to = tech2 and status = 'in_progress' from public.support_tickets where id = target_ticket)
    and (select claimed_by = tech2 and ended_at is not null from private.sygilant_it_ticket_escalations where ticket_id = target_ticket)
    and public.get_sygilant_it_ticket_escalation_queue_v1(list_page) @> '{"tickets":[],"page":{"total":0}}');
  perform set_config('fixture.actor', tech1::text, true);
  perform pg_temp.check_technology_support_reminder('Tech 1 cannot send someone else''s assigned record',
    public.get_sygilant_it_ticket_escalation_v1(focus) @> '{"canEscalate":false,"recommendedTier":null}'
    and pg_temp.require_it_exception('apply',pg_temp.escalation_input(target_ticket,'escalate',private_reason),
      'PT409','ticket_escalation_unavailable'));
  perform set_config('fixture.actor', tech2::text, true);
  response := public.apply_sygilant_it_ticket_escalation_v1(pg_temp.escalation_input(target_ticket,'escalate','Senior device diagnostics needed'));
  perform pg_temp.check_technology_support_reminder('Tech 2 sends to Senior, records remain on same ticket',
    response @> '{"destinationTier":"senior"}'
    and (select count(*) = 2 from private.sygilant_it_ticket_escalations where ticket_id = target_ticket));
  perform set_config('fixture.actor', senior::text, true);
  response := public.apply_sygilant_it_ticket_escalation_v1(pg_temp.escalation_input(target_ticket,'claim'));
  perform pg_temp.check_technology_support_reminder('Senior claims and is terminal; exact actor audit survives both handoffs',
    response @> '{"destinationTier":"senior"}'
    and public.get_sygilant_it_ticket_escalation_v1(focus) @> '{"actorTier":"senior","canEscalate":false,"recommendedTier":null,"recipientTier":null}'
    and pg_temp.require_it_exception('apply',pg_temp.escalation_input(target_ticket,'escalate',private_reason),
      'PT409','ticket_escalation_unavailable')
    and (select count(*) = 4 and count(distinct employee_id) = 3
      and count(*) filter (where operation = 'IT_ESCALATE') = 2
      and count(*) filter (where operation = 'IT_CLAIM_ESCALATION') = 2
      from private.audit_events where table_name = 'support_tickets' and row_id = target_ticket::text));

  perform set_config('fixture.actor', tech1::text, true);
  fallback_ticket := pg_temp.escalation_ticket(requester, tech1);
  insert into private.emergency_access_authority values (tech2,'recovery_pending');
  response := public.get_sygilant_it_ticket_escalation_v1(jsonb_build_object('ticketId',fallback_ticket));
  perform pg_temp.check_technology_support_reminder('inactive or recovering Tech 2 excluded, uses eligible Senior',
    response @> '{"actorTier":"tech1","canEscalate":true,"recommendedTier":"senior"}');
  delete from private.emergency_access_authority where employee_id = tech2;
  insert into private.password_change_requirements values (tech2,'pending',statement_timestamp() - interval '1 minute');
  update private.employee_accounts set must_change_password = true where employee_id = senior;
  perform pg_temp.check_technology_support_reminder('when higher tiers need recovery or password change, do not mutate or notify',
    public.get_sygilant_it_ticket_escalation_v1(jsonb_build_object('ticketId',fallback_ticket))
      @> '{"canEscalate":false,"recommendedTier":null}'
    and pg_temp.require_it_exception('apply',pg_temp.escalation_input(fallback_ticket,'escalate',private_reason),
      'PT409','ticket_escalation_unavailable')
    and not exists (select 1 from private.sygilant_it_ticket_escalations where ticket_id = fallback_ticket)
    and not exists (select 1 from public.employee_notifications where source_id = fallback_ticket));
  update private.employee_accounts set must_change_password = false where employee_id = senior;
  response := public.apply_sygilant_it_ticket_escalation_v1(pg_temp.escalation_input(fallback_ticket,'escalate',private_reason));
  perform pg_temp.check_technology_support_reminder('fallback routes only to Senior and will not reroute for later Tech 2 activation',
    response @> '{"destinationTier":"senior"}');
  delete from private.password_change_requirements where employee_id = tech2;
  perform pg_temp.check_technology_support_reminder('pending Senior retained after Tech 2 becomes eligible',
    public.get_sygilant_it_ticket_escalation_v1(jsonb_build_object('ticketId',fallback_ticket))
      @> '{"canEscalate":false,"recipientTier":"senior","recommendedTier":null}');

  legacy_ticket := pg_temp.escalation_ticket(requester,tech1);
  legacy_assigned := pg_temp.escalation_ticket(requester,tech1);
  perform public.apply_sygilant_it_ticket_escalation_v1(pg_temp.escalation_input(legacy_ticket,'escalate',private_reason));
  perform public.apply_sygilant_it_ticket_escalation_v1(pg_temp.escalation_input(legacy_assigned,'escalate',private_reason));
  perform public.update_support_ticket(legacy_ticket, '{"status":"resolved"}');
  perform public.update_support_ticket(legacy_ticket, '{"status":"reopened"}');
  perform public.update_support_ticket(legacy_assigned, jsonb_build_object('assignedTo',tech2));
  perform public.update_support_ticket(legacy_assigned, '{"assignedTo":null}');
  perform pg_temp.check_technology_support_reminder('real legacy resolve/reopen and assign/unassign retire pending without resurrecting',
    (select count(*) = 2 and bool_and(ended_at is not null and claimed_by is null)
      from private.sygilant_it_ticket_escalations where ticket_id in (legacy_ticket,legacy_assigned))
    and (select status = 'reopened' and assigned_to is null from public.support_tickets where id = legacy_ticket)
    and (select status = 'in_progress' and assigned_to is null from public.support_tickets where id = legacy_assigned)
    and (select count(*) = 4 from public.support_ticket_events where ticket_id in (legacy_ticket,legacy_assigned)));
end
$checks$;

select json_build_object(
  'checks',count(*),
  'passed',bool_and(passed),
  'failed',coalesce(json_agg(name order by name) filter (where not passed),'[]'::json)
)::text from technology_support_reminder_checks;
