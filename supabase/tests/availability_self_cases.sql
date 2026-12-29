begin;
set local plpgsql.check_asserts = on;
set local role authenticated;
set local fixture.actor = '11111111-1111-4111-8111-111111111111';
do $roles$
declare
  guard_id constant uuid := '11111111-1111-4111-8111-111111111111';
  training_id constant uuid := '22222222-2222-4222-8222-222222222222';
  manager_id constant uuid := '33333333-3333-4333-8333-333333333333';
  first_id uuid;
  second_id uuid;
  third_id uuid;
  visible jsonb;
begin
  visible := public.get_availability_workspace();
  assert not (visible->'permissions'->>'canManage')::boolean;
  assert jsonb_array_length(visible->'availability')=4;
  first_id := (select (entry->>'id')::uuid from jsonb_array_elements(visible->'availability') entry
    where entry->>'approvalStatus'='pending' and entry->>'note'='Original');
  assert first_id is not null;
  assert public.fixture_attempt(7,'Different note',true)='23505';
  begin
    perform public.submit_availability_request(training_id,current_date+7,current_date+14);
    raise exception 'Cross-employee write accepted';
  exception when insufficient_privilege then null; end;
  begin
    perform public.decide_availability_request(first_id,'approved');
    raise exception 'Employee permitted to approve';
  exception when insufficient_privilege then null; end;
  perform set_config('fixture.actor','',true);
  begin
    perform public.submit_availability_request(null,current_date+7,current_date+14);
    raise exception 'Inactive actor accepted';
  exception when insufficient_privilege then null; end;
  perform set_config('fixture.actor',manager_id::text,true);
  begin
    perform public.submit_availability_request(guard_id,current_date+7,current_date+14);
    raise exception 'Manager without MFA accepted';
  exception when insufficient_privilege then null; end;
  perform set_config('fixture.mfa','on',true);
  assert public.decide_availability_request(first_id,'approved');
  perform set_config('fixture.actor',guard_id::text,true);
  assert public.fixture_attempt(7,'After approval',false)='23505';
  perform set_config('fixture.actor',manager_id::text,true);
  perform public.cancel_employee_availability(first_id,'Canceled by reviewer');
  perform set_config('fixture.actor',guard_id::text,true);
  second_id := public.submit_availability_request(null,current_date+7,current_date+14,target_note=>'After cancellation');
  perform set_config('fixture.actor',manager_id::text,true);
  assert public.decide_availability_request(second_id,'declined','Declined by reviewer');
  perform set_config('fixture.actor',guard_id::text,true);
  third_id := public.submit_availability_request(null,current_date+7,current_date+14,target_note=>'After decline');
  assert first_id<>second_id and first_id<>third_id and second_id<>third_id;
  perform set_config('fixture.actor',training_id::text,true);
  assert jsonb_array_length(public.get_availability_workspace()->'availability')=0;
  perform public.submit_availability_request(null,current_date+7,current_date+14);
  perform set_config('fixture.actor',manager_id::text,true);
  perform public.submit_availability_request(guard_id,current_date+7,current_date+14,target_note=>'Manager A');
  perform public.submit_availability_request(guard_id,current_date+7,current_date+14,target_note=>'Manager B');
  perform public.submit_availability_request(null,current_date+7,current_date+14);
  assert public.fixture_attempt(7,'Duplicate manager self',false)='23505';
end
$roles$;
reset role;
do $checks$
begin
  assert exists(select from public.employee_availability where note='Original' and decision_note='Canceled by reviewer' and approval_status='canceled');
  assert exists(select from public.employee_availability where note='After cancellation' and decision_note='Declined by reviewer' and approval_status='declined');
  assert (select count(*)=2 from public.employee_availability where submitted_by<>employee_id and approval_status='approved');
  assert (select count(*)=1 from public.employee_availability where submitted_by=employee_id and approval_status='approved');
  assert not exists(select from private.fixture_deliveries d join public.employee_availability a on a.id=d.request_id
    join private.training_accounts t on t.employee_id=a.employee_id);
  assert (select count(*)=1 from public.employee_availability a join private.training_accounts t on t.employee_id=a.employee_id);
end
$checks$;

-- The key includes the exact nullable bounds, weekday and kind. A noted
-- preference conflicts with an unnoted one but not a distinct preference.
set local fixture.actor = '11111111-1111-4111-8111-111111111111';
set local role authenticated;
do $cases$
declare
  entry record;
  index_name text;
begin
  for entry in select * from (values
    (7,14,0,null::time,null::time,'unavailable'),
    (7,14,1,null,null,'unavailable'),
    (7,14,null,'00:00',null,'unavailable'),
    (7,14,null,null,'00:00','unavailable'),
    (7,14,null,'08:00','16:00','unavailable'),
    (7,14,null,'08:00:01','16:00','unavailable'),
    (7,14,null,'08:00','16:00:01','unavailable'),
    (7,14,null,null,null,'available'),
    (8,14,null,null,null,'unavailable'),
    (7,15,null,null,null,'unavailable')
  ) v(starts,ends,dow,st,et,kind)
  loop
    perform public.submit_availability_request(null,current_date+entry.starts,current_date+entry.ends,entry.dow,entry.st,entry.et,entry.kind);
    begin
      perform public.submit_availability_request(null,current_date+entry.starts,current_date+entry.ends,entry.dow,entry.st,entry.et,entry.kind,'Changed');
      raise exception 'Missed conflict';
    exception when unique_violation then
      get stacked diagnostics index_name=constraint_name;
      assert index_name='employee_availability_self_active_preference_uq';
    end;
  end loop;
end
$cases$;
reset role;
do $historical$
begin
  insert into public.employee_availability (employee_id,starts_on,ends_on)
  select '11111111-1111-4111-8111-111111111111'::uuid,current_date+7,current_date+14 from generate_series(1,2);
  assert (select count(*)=2 from public.employee_availability where submitted_by is null);
end
$historical$;

-- Freeze only the clock inside this disposable rollback transaction. Check
-- Denver evenings when UTC is on tomorrow, then each side of local midnight.
set local timezone='UTC';
set local fixture.actor='22222222-2222-4222-8222-222222222222';
do $evening$
declare
  source constant text := pg_get_functiondef('public.submit_availability_request(uuid,date,date,integer,time,time,text,text)'::regprocedure);
  sample record;
  submitted uuid;
begin
  assert cardinality(string_to_array(source,'statement_timestamp()'))=2;
  for sample in select * from (values
    ('2026-01-07 01:00+00'::timestamptz,'2026-01-06'::date),
    ('2026-01-08 06:59:59+00','2026-01-07'),
    ('2026-01-08 07:00+00','2026-01-08'),
    ('2026-07-07 01:00+00','2026-07-06'),
    ('2026-07-08 05:59:59+00','2026-07-07'),
    ('2026-07-08 06:00+00','2026-07-08')
  ) v(instant,denver_date)
  loop
    execute replace(source,'statement_timestamp()',format('%L::timestamptz',sample.instant));
    submitted:=public.submit_availability_request(null,sample.denver_date,sample.denver_date);
    assert exists(select from public.employee_availability where id=submitted and approval_status='pending');
    assert not exists(select from private.fixture_deliveries where request_id=submitted);
    begin
      perform public.submit_availability_request(null,sample.denver_date-1,sample.denver_date-1,
        target_availability_status=>'available');
      raise exception 'Past Denver date accepted';
    exception when check_violation then assert sqlerrm like 'Availability cannot be submitted%'; end;
  end loop;
end
$evening$;
rollback;
