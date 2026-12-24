-- Exercise the final installed definitions, not the first match in migration text.
set local plpgsql.check_asserts = on;
do $announcements$
declare
  due timestamptz := clock_timestamp() + interval '1 day';
  draft jsonb;
  invalid timestamptz;
begin
  foreach invalid in array array[due, due-interval '1 minute'] loop
    begin
      perform public.save_announcement_work_item(null,'fixture','{}','scheduled',due,invalid,false,
        null,null,null,null,array['employee_home']);
      raise exception 'Accepted invalid scheduled expiration';
    exception when check_violation then
      assert sqlerrm='Visible until must be after the publish time.';
    end;
  end loop;
  begin
    perform public.save_announcement_work_item(null,'fixture','{}','draft',null,now()-interval '1 day',false,
      null,null,null,null,array['employee_home']);
    raise exception 'Accepted expired draft';
  exception when check_violation then
    assert sqlerrm='Visible until must be after the publish time.';
  end;
  assert not exists(select from public.announcement_work_items);
  draft := public.save_announcement_work_item(null,'fixture','{}','draft',null,null,false,
    null,null,null,null,array['employee_home']);
  assert draft->>'status'='draft';
  draft := public.save_announcement_work_item((draft->>'id')::uuid,'fixture','{}','scheduled',due,due+interval '1 hour',
    false,null,null,null,null,array['employee_home']);
  assert draft->>'status'='scheduled';
  -- Simulate a delayed service waking up after the delivery window ended.
  update public.announcement_work_items set expires_at=now()-interval '1 hour';
  begin
    perform private.publish_announcement_work_item_internal((draft->>'id')::uuid,private.current_employee_id());
    raise exception 'Published stale announcement';
  exception when check_violation then
    assert sqlerrm='Visible until must be after the publish time.';
  end;
end
$announcements$;

do $sla$
declare
  guard uuid := private.current_employee_id();
  inactive uuid := (select id from public.employees where not active);
  routed uuid;
  answer jsonb;
begin
  assert not has_function_privilege('authenticated', 'public.service_queue_support_first_response_overdue()', 'execute');
  assert has_function_privilege('service_role', 'public.service_queue_support_first_response_overdue()', 'execute');
  answer := public.service_queue_support_first_response_overdue();
  assert answer->>'queuedCount'='0', 'The pre-existing ticket was included';
  -- Simulate elapsed service time only in this disposable database.
  update private.support_first_response_activation set starts_at=now()-interval '10 days';
  insert into public.support_tickets(created_at,assigned_to)
    select now()-interval '8 days',inactive from generate_series(1,103);
  insert into public.support_tickets(created_at,assigned_to)
    select now()-interval '7 days',guard from generate_series(1,201);
  insert into public.support_tickets(created_at) values (now()-interval '6 days') returning id into routed;
  insert into public.support_tickets(created_at,assigned_to,priority,status,first_response_at) values
    (now()-interval '3 hours',guard,'urgent','new',null),
    (now()-interval '23 hours',guard,'high','new',null),
    (now()-interval '71 hours',guard,'normal','new',null),
    (now()-interval '167 hours',guard,'low','new',null),
    (now()-interval '9 days',guard,'urgent','resolved',null),
    (now()-interval '9 days',guard,'urgent','closed',null),
    (now()-interval '9 days',guard,'urgent','in_progress',now());
  answer := public.service_queue_support_first_response_overdue();
  assert answer->>'queuedCount'='100', 'First pending batch';
  answer := public.service_queue_support_first_response_overdue();
  assert answer->>'queuedCount'='100', 'Already notified tickets starved the next batch';
  answer := public.service_queue_support_first_response_overdue();
  assert answer->>'queuedCount'='3', 'Final batch and authorized unassigned route';
  answer := public.service_queue_support_first_response_overdue();
  assert answer->>'queuedCount'='0', 'A repeat run replayed notices';
  assert (select count(*) from public.employee_notifications)=203;
  assert (select count(*) from private.support_first_response_overdue_receipts)=203;
  assert (select count(*) from public.employee_notifications where source_id=routed)=2;
  assert not exists(select from public.employee_notifications where recipient_employee_id=inactive
    or source_type<>'support_ticket_first_response_overdue' or action_path<>'/support?ticket='||source_id::text);
  assert not exists(select from public.employee_notification_email_deliveries);
end
$sla$;
