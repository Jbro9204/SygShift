do $counts$
declare
  value jsonb;
  search jsonb := '{"search":"Boundary","status":"all"}'::jsonb;
begin
  perform set_config('fixture.staff','yes',true);
  value := public.get_operations_report()->'people';
  assert value = '{"activeBreakdown":true,"total":4,"active":3,"hourly":1,"salary":1,"flex":1,"admins":0,"guards":2,"supervisors":1}'::jsonb, value::text;
  value := public.get_support_workspace(search)->'tickets';
  assert jsonb_array_length(value)=6;
  assert exists(select from jsonb_array_elements(value) row_data where row_data->>'subject'='Boundary overdue' and row_data#>>'{responseTarget,state}'='overdue');
  assert exists(select from jsonb_array_elements(value) row_data where row_data->>'subject'='Boundary due'
    and row_data#>>'{responseTarget,state}'='pending' and (row_data#>>'{responseTarget,dueAt}')::timestamptz = now()+interval '4 hours');
  assert exists(select from jsonb_array_elements(value) row_data where row_data->>'subject'='Boundary answered' and row_data#>>'{responseTarget,state}'='answered');
  assert not exists(select from jsonb_array_elements(value) row_data where row_data->>'subject' in ('Boundary resolved','Boundary historical') and row_data->>'responseTarget' is not null);
  perform set_config('fixture.staff','no',true);
  value := public.get_support_workspace(search)->'tickets';
  assert jsonb_array_length(value)=5;
  assert not exists(select from jsonb_array_elements(value) row_data where row_data->>'responseTarget' is not null);
  begin
    perform public.get_operations_report();
    raise exception 'Unprivileged headcount access';
  exception when insufficient_privilege then null;
  end;
  assert (select count(*) from private.support_first_response_overdue_receipts)=203;
  assert not exists(select from public.employee_notification_email_deliveries);
end
$counts$;
