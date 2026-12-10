create temporary table technology_support_triage_checks (name text, passed boolean not null);
create function pg_temp.check_technology_support_triage(name text, result boolean)
returns void
language sql
as $$
  insert into technology_support_triage_checks values (name, coalesce(result, false))
$$;

do $triage_checks$
declare
  requester constant uuid := '10000000-0000-4000-8000-000000000001';
  manager constant uuid := '10000000-0000-4000-8000-000000000003';
  viewer constant uuid := '10000000-0000-4000-8000-000000000004';
  handler constant uuid := '10000000-0000-4000-8000-000000000011';
  fixed_now timestamptz := statement_timestamp();
  response jsonb;
  first_page jsonb;
  second_page jsonb;
  third_page jsonb;
  combined jsonb;
  selected_work text;
  expected_total integer;
  reminder_was_present boolean;
begin
  perform set_config('fixture.actor', manager::text, true);
  perform set_config('fixture.aal2', 'true', true);

  insert into public.support_tickets(
    submitted_by, subject, category, subcategory, description, route_permission,
    status, priority, assigned_to, created_at, updated_at
  ) values
    (requester, 'Open recent request', 'technical', 'Application',
      'Synthetic open request for isolated IT triage regression coverage.', 'admin.maintenance.manage',
      'new', 'normal', null, fixed_now - interval '1 day', fixed_now - interval '1 hour'),
    (requester, 'Mine assigned request', 'technical', 'Application',
      'Synthetic assigned request for isolated IT triage regression coverage.', 'admin.maintenance.manage',
      'assigned', 'normal', manager, fixed_now - interval '2 days', fixed_now - interval '2 hours'),
    (requester, 'Other assigned request', 'technical', 'Application',
      'Synthetic other-owner request for isolated IT triage regression coverage.', 'admin.maintenance.manage',
      'assigned', 'normal', handler, fixed_now - interval '3 days', fixed_now - interval '3 hours'),
    (requester, 'Waiting mine high request', 'technical', 'Application',
      'Synthetic high waiting request for isolated IT triage regression coverage.', 'admin.maintenance.manage',
      'waiting_on_employee', 'high', manager, fixed_now - interval '4 days', fixed_now - interval '4 days'),
    (requester, 'Urgent unassigned request', 'technical', 'Application',
      'Synthetic urgent request for isolated IT triage regression coverage.', 'admin.maintenance.manage',
      'new', 'urgent', null, fixed_now - interval '5 days', fixed_now - interval '1 hour'),
    (requester, 'High mine request', 'technical', 'Application',
      'Synthetic high-priority request for isolated IT triage regression coverage.', 'admin.maintenance.manage',
      'in_progress', 'high', manager, fixed_now - interval '6 days', fixed_now - interval '2 hours'),
    (requester, 'Aged other request', 'technical', 'Application',
      'Synthetic aged request for isolated IT triage regression coverage.', 'admin.maintenance.manage',
      'in_progress', 'normal', handler, fixed_now - interval '8 days', fixed_now - interval '2 hours'),
    (requester, 'Stale unassigned request', 'technical', 'Application',
      'Synthetic stale request for isolated IT triage regression coverage.', 'admin.maintenance.manage',
      'new', 'normal', null, fixed_now - interval '5 days', fixed_now - interval '4 days'),
    (requester, 'Reopened mine request', 'technical', 'Application',
      'Synthetic reopened request for isolated IT triage regression coverage.', 'admin.maintenance.manage',
      'reopened', 'normal', manager, fixed_now - interval '3 days', fixed_now - interval '1 hour');

  insert into public.support_tickets(
    submitted_by, subject, category, subcategory, description, route_permission,
    status, priority, assigned_to, first_response_at, resolved_at, closed_at, created_at, updated_at
  ) values (
    requester, 'Resolved old legacy request', 'technical', 'Application',
    'Synthetic old completion for isolated IT triage regression coverage.', 'admin.maintenance.manage',
    'closed', 'normal', manager, fixed_now - interval '49 days', fixed_now - interval '40 days',
    fixed_now - interval '40 days', fixed_now - interval '50 days', fixed_now - interval '40 days'
  );

  insert into public.support_tickets(
    submitted_by, subject, category, subcategory, description, route_permission,
    confidential, status, priority, resolved_at, created_at, updated_at
  ) values
    (requester, 'Hidden confidential technical request', 'technical', 'Application',
      'Synthetic confidential request that must never enter IT triage totals.', 'hr.people.manage',
      true, 'resolved', 'urgent', fixed_now - interval '1 day', fixed_now - interval '2 days', fixed_now - interval '1 day'),
    (requester, 'Hidden cybersecurity request', 'account_access', 'Access',
      'Synthetic cybersecurity request that must never enter IT triage totals.', 'admin.users.manage',
      false, 'resolved', 'urgent', fixed_now - interval '1 day', fixed_now - interval '2 days', fixed_now - interval '1 day'),
    (requester, 'Hidden malformed route request', 'technical', 'Application',
      'Synthetic route-mismatch request that must never enter IT triage totals.', 'notifications.manage',
      false, 'resolved', 'urgent', fixed_now - interval '1 day', fixed_now - interval '2 days', fixed_now - interval '1 day');

  response := public.get_sygilant_technology_ticket_triage_v1(
    jsonb_build_object('work', 'all', 'page', 1, 'pageSize', 20, 'search', '', 'order', 'source')
  );
  perform pg_temp.check_technology_support_triage(
    'empty performance samples return null medians',
    response #>> '{triage,performance,created}' = '9'
      and response #>> '{triage,performance,responded}' = '0'
      and response #>> '{triage,performance,resolved}' = '0'
      and response #> '{triage,performance,medianFirstResponseMinutes}' = 'null'::jsonb
      and response #> '{triage,performance,medianResolutionMinutes}' = 'null'::jsonb
  );

  insert into public.support_tickets(
    submitted_by, subject, category, subcategory, description, route_permission,
    status, priority, assigned_to, first_response_at, resolved_at, closed_at, created_at, updated_at
  ) values
    (requester, 'Resolved recent legacy request', 'technical', 'Application',
      'Synthetic recent legacy completion for IT triage performance coverage.', 'admin.maintenance.manage',
      'closed', 'normal', manager, fixed_now - interval '10 days' + interval '1 hour',
      fixed_now - interval '6 days', fixed_now - interval '5 days',
      fixed_now - interval '10 days', fixed_now - interval '5 days'),
    (requester, 'Resolved recent request', 'technical', 'Application',
      'Synthetic recent completion for IT triage performance coverage.', 'admin.maintenance.manage',
      'resolved', 'normal', handler, fixed_now - interval '20 days' + interval '3 hours',
      fixed_now - interval '5 days', null,
      fixed_now - interval '20 days', fixed_now - interval '5 days'),
    (requester, 'Resolved invalid duration request', 'technical', 'Application',
      'Synthetic malformed historic duration that analytics must exclude.', 'admin.maintenance.manage',
      'resolved', 'normal', handler, fixed_now - interval '5 days',
      fixed_now - interval '5 days', null,
      fixed_now - interval '4 days', fixed_now - interval '4 days');

  response := public.get_sygilant_technology_ticket_triage_v1(
    jsonb_build_object('work', 'all', 'page', 1, 'pageSize', 20, 'search', '', 'order', 'source')
  );
  perform pg_temp.check_technology_support_triage(
    'counts are scoped before search page and work filters',
    response #> '{triage,counts}' = jsonb_build_object(
      'open', 9, 'unassigned', 3, 'mine', 4, 'waiting', 1, 'attention', 4,
      'resolved', 4, 'all', 13, 'priority', 3, 'aged', 1, 'reopened', 1, 'mineAttention', 2
    )
  );
  perform pg_temp.check_technology_support_triage(
    'high waiting tickets remain priority and attention work',
    response #>> '{triage,counts,waiting}' = '1'
      and response #>> '{triage,counts,priority}' = '3'
      and response #>> '{triage,counts,attention}' = '4'
      and response #>> '{triage,counts,mineAttention}' = '2'
  );
  perform pg_temp.check_technology_support_triage(
    'rolling performance excludes hidden and invalid-duration records',
    response #> '{triage,performance}' = jsonb_build_object(
      'days', 30, 'created', 12, 'responded', 2, 'medianFirstResponseMinutes', 120,
      'resolved', 2, 'medianResolutionMinutes', 14400
    )
  );
  perform pg_temp.check_technology_support_triage(
    'workspace v1 envelope and ticket projection remain compatible',
    response ?& array['tickets', 'page', 'permissions', 'triage']
      and (response -> 'tickets' -> 0) ?& array[
        'id', 'ticketNumber', 'subject', 'category', 'subcategory', 'status', 'priority',
        'confidential', 'routePermission', 'submittedBy', 'assignedTo', 'createdAt', 'updatedAt'
      ]
      and not (response -> 'tickets' -> 0 ? 'description')
      and response #>> '{permissions,staffAccess}' = 'true'
      and response #>> '{permissions,canManage}' = 'true'
      and response #>> '{permissions,isAdmin}' = 'false'
  );
  perform pg_temp.check_technology_support_triage(
    'legacy closed rows are presented as resolved',
    not exists (
      select 1 from jsonb_array_elements(response -> 'tickets') item
      where item ->> 'status' = 'closed'
    ) and exists (
      select 1 from jsonb_array_elements(response -> 'tickets') item
      where item ->> 'subject' = 'Resolved old legacy request' and item ->> 'status' = 'resolved'
    )
  );
  perform pg_temp.check_technology_support_triage(
    'one statement timestamp anchors every threshold',
    (response #>> '{triage,asOf}')::timestamptz = fixed_now
  );
  perform pg_temp.check_technology_support_triage(
    'reminder readiness is always a boolean and starts false without the reminder RPC',
    jsonb_typeof(response #> '{triage,remindersReady}') = 'boolean'
      and response #>> '{triage,remindersReady}' = 'false'
  );

  for selected_work, expected_total in
    select * from (values
      ('open', 9), ('unassigned', 3), ('mine', 4), ('waiting', 1), ('attention', 4),
      ('resolved', 4), ('all', 13), ('priority', 3), ('aged', 1), ('reopened', 1),
      ('mine-attention', 2)
    ) expected(work_name, total)
  loop
    response := public.get_sygilant_technology_ticket_triage_v1(
      jsonb_build_object('work', selected_work, 'page', 1, 'pageSize', 20, 'search', '', 'order', 'source')
    );
    perform pg_temp.check_technology_support_triage(
      'work bucket total: ' || selected_work,
      (response #>> '{page,total}')::integer = expected_total
        and (response #>> '{triage,counts,all}')::integer = 13
    );
  end loop;

  response := public.get_sygilant_technology_ticket_triage_v1(
    jsonb_build_object('work', 'all', 'page', 1, 'pageSize', 5, 'search', 'urgent', 'order', 'source')
  );
  perform pg_temp.check_technology_support_triage(
    'search is literal and leaves global counts untouched',
    response #>> '{page,total}' = '1'
      and response #>> '{tickets,0,subject}' = 'Urgent unassigned request'
      and response #>> '{triage,counts,all}' = '13'
      and response #>> '{triage,performance,created}' = '12'
  );
  response := public.get_sygilant_technology_ticket_triage_v1(
    jsonb_build_object('work', 'all', 'page', 1, 'pageSize', 5, 'search', '%', 'order', 'source')
  );
  perform pg_temp.check_technology_support_triage(
    'search metacharacters have no wildcard meaning',
    response #>> '{page,total}' = '0' and response #>> '{triage,counts,all}' = '13'
  );

  first_page := public.get_sygilant_technology_ticket_triage_v1(
    jsonb_build_object('work', 'all', 'page', 1, 'pageSize', 5, 'search', '', 'order', 'source')
  );
  second_page := public.get_sygilant_technology_ticket_triage_v1(
    jsonb_build_object('work', 'all', 'page', 2, 'pageSize', 5, 'search', '', 'order', 'source')
  );
  third_page := public.get_sygilant_technology_ticket_triage_v1(
    jsonb_build_object('work', 'all', 'page', 3, 'pageSize', 5, 'search', '', 'order', 'source')
  );
  combined := (first_page -> 'tickets') || (second_page -> 'tickets') || (third_page -> 'tickets');
  perform pg_temp.check_technology_support_triage(
    'pagination over more than ten rows is complete stable and duplicate free',
    first_page #>> '{page,total}' = '13'
      and first_page #>> '{page,totalPages}' = '3'
      and jsonb_array_length(combined) = 13
      and (select count(distinct item ->> 'id') from jsonb_array_elements(combined) item) = 13
  );

  response := public.get_sygilant_technology_ticket_triage_v1(
    jsonb_build_object('work', 'all', 'page', 1, 'pageSize', 5, 'search', '', 'order', 'oldest')
  );
  perform pg_temp.check_technology_support_triage(
    'oldest ordering is applied before pagination',
    response #>> '{tickets,0,subject}' = 'Resolved old legacy request'
  );
  response := public.get_sygilant_technology_ticket_triage_v1(
    jsonb_build_object('work', 'all', 'page', 1, 'pageSize', 5, 'search', '', 'order', 'priority')
  );
  perform pg_temp.check_technology_support_triage(
    'priority ordering is applied before pagination',
    response #>> '{tickets,0,subject}' = 'Urgent unassigned request'
      and response #>> '{tickets,1,subject}' = 'High mine request'
  );

  perform set_config('fixture.actor', viewer::text, true);
  response := public.get_sygilant_technology_ticket_triage_v1(
    jsonb_build_object('work', 'all', 'page', 1, 'pageSize', 20, 'search', '', 'order', 'source')
  );
  perform pg_temp.check_technology_support_triage(
    'IT reader can inspect the queue but cannot manage it',
    response #>> '{page,total}' = '13'
      and response #>> '{permissions,canManage}' = 'false'
      and response #>> '{triage,counts,mine}' = '0'
  );

  update public.employees
  set permissions = array_remove(permissions, 'admin.maintenance.manage')
  where id = viewer;
  response := public.get_sygilant_technology_ticket_triage_v1(
    jsonb_build_object('work', 'all', 'page', 1, 'pageSize', 20, 'search', '', 'order', 'source')
  );
  perform pg_temp.check_technology_support_triage(
    'canonical support_can_view is applied before aggregates',
    response #>> '{page,total}' = '0'
      and response #>> '{triage,counts,all}' = '0'
      and response #>> '{triage,performance,created}' = '0'
  );
  update public.employees
  set permissions = permissions || array['admin.maintenance.manage']::text[]
  where id = viewer;

  perform set_config('fixture.actor', requester::text, true);
  begin
    perform public.get_sygilant_technology_ticket_triage_v1('{}'::jsonb);
    perform pg_temp.check_technology_support_triage('non-staff employee is denied the IT workbench', false);
  exception when insufficient_privilege then
    perform pg_temp.check_technology_support_triage('non-staff employee is denied the IT workbench', true);
  end;

  perform set_config('fixture.actor', manager::text, true);
  perform set_config('fixture.aal2', 'false', true);
  begin
    perform public.get_sygilant_technology_ticket_triage_v1('{}'::jsonb);
    perform pg_temp.check_technology_support_triage('IT workbench requires current MFA assurance', false);
  exception when insufficient_privilege then
    perform pg_temp.check_technology_support_triage('IT workbench requires current MFA assurance', true);
  end;
  perform set_config('fixture.aal2', 'true', true);

  begin
    perform public.get_sygilant_technology_ticket_triage_v1('{"view":"it"}'::jsonb);
    perform pg_temp.check_technology_support_triage('unknown input keys are rejected', false);
  exception when invalid_parameter_value then
    perform pg_temp.check_technology_support_triage('unknown input keys are rejected', true);
  end;
  begin
    perform public.get_sygilant_technology_ticket_triage_v1('{"work":"not-a-bucket"}'::jsonb);
    perform pg_temp.check_technology_support_triage('unknown work buckets are rejected', false);
  exception when invalid_parameter_value then
    perform pg_temp.check_technology_support_triage('unknown work buckets are rejected', true);
  end;

  perform pg_temp.check_technology_support_triage(
    'RPC is exposed only to authenticated application sessions',
    has_function_privilege('authenticated', 'public.get_sygilant_technology_ticket_triage_v1(jsonb)', 'EXECUTE')
      and not has_function_privilege('anon', 'public.get_sygilant_technology_ticket_triage_v1(jsonb)', 'EXECUTE')
      and not has_function_privilege('service_role', 'public.get_sygilant_technology_ticket_triage_v1(jsonb)', 'EXECUTE')
  );

  reminder_was_present := pg_catalog.to_regprocedure(
    'public.remind_sygilant_it_ticket_assignee_v1(jsonb)'
  ) is not null;
  if not reminder_was_present then
    execute $stub$
      create function public.remind_sygilant_it_ticket_assignee_v1(target_input jsonb)
      returns jsonb language sql set search_path = '' as 'select jsonb_build_object()'
    $stub$;
    execute 'revoke all on function public.remind_sygilant_it_ticket_assignee_v1(jsonb) from public, anon, authenticated, service_role';
  end if;
  response := public.get_sygilant_technology_ticket_triage_v1('{}'::jsonb);
  perform pg_temp.check_technology_support_triage(
    'an installed but revoked reminder RPC keeps reminders hidden',
    response #>> '{triage,remindersReady}' = 'false'
  );
  execute 'grant execute on function public.remind_sygilant_it_ticket_assignee_v1(jsonb) to authenticated';
  response := public.get_sygilant_technology_ticket_triage_v1('{}'::jsonb);
  perform pg_temp.check_technology_support_triage(
    'reminder readiness requires authenticated execute and never invokes the RPC',
    response #>> '{triage,remindersReady}' = 'true'
  );
  if not reminder_was_present then
    execute 'drop function public.remind_sygilant_it_ticket_assignee_v1(jsonb)';
  end if;
end
$triage_checks$;

select json_build_object(
  'triageChecks', count(*),
  'triagePassed', bool_and(passed),
  'triageFailed', coalesce(json_agg(name) filter (where not passed), '[]'::json)
) from technology_support_triage_checks;
