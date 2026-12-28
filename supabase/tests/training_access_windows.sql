do $test$
declare
  admin_claims text:=pg_temp.claims('aone');
  account record;
  sid uuid;
  claims text;
  snapshot jsonb;
  prior_end timestamptz;
  request uuid;
  subject uuid;
  rev bigint;
begin
  perform set_config('request.jwt.claims',admin_claims,true);
  snapshot:=public.admin_training_access('list',null,null,null,null);
  assert jsonb_array_length(snapshot->'accounts')=130;
  assert (select count(*) from private.training_access_windows where ends_at-opened_at=interval '12 hours')=129;
  assert (select count(*) from private.training_access_events)=129;
  assert not has_function_privilege('anon','public.admin_training_access(text,uuid,integer,bigint,uuid)','execute');
  assert not has_table_privilege('authenticated','private.training_access_windows','update');
  for account in select * from private.training_access_windows loop
    insert into auth.sessions(id,user_id) values(gen_random_uuid(),account.auth_user_id) returning id into sid;
    claims:=jsonb_build_object('sub',account.auth_user_id,'session_id',sid,'aal','aal1','role','authenticated')::text;
    perform set_config('request.jwt.claims',claims,true);
    assert private.current_employee_id()=account.employee_id;
    assert public.has_mfa() is false;
    begin
      perform public.admin_training_access('list',null,null,null,null);
      raise exception 'Test identity admitted as system admin';
    exception when insufficient_privilege then null;
    end;
    perform set_config('request.jwt.claims',admin_claims,true);
    rev:=(snapshot->>'revision')::bigint;
    request:=gen_random_uuid();
    snapshot:=public.admin_training_access('extend',account.employee_id,1,rev,request);
    assert (select ends_at from private.training_access_windows where employee_id=account.employee_id)=account.ends_at+interval '1 hour';
    assert public.admin_training_access('extend',account.employee_id,1,rev,request)->>'revision'=snapshot->>'revision';
    begin
      perform public.admin_training_access('deactivate_all',null,null,rev,gen_random_uuid());
      raise exception 'Stale bulk action accepted';
    exception when sqlstate 'PT409' then null;
    end;
    snapshot:=public.admin_training_access('deactivate',account.employee_id,null,(snapshot->>'revision')::bigint,gen_random_uuid());
    perform set_config('request.jwt.claims',claims,true);
    assert private.current_employee_id() is null;
    perform set_config('request.jwt.claims',admin_claims,true);
    snapshot:=public.admin_training_access('activate',account.employee_id,2,(snapshot->>'revision')::bigint,gen_random_uuid());
    perform set_config('request.jwt.claims',claims,true);
    assert private.current_employee_id() is null,'Old session restored';
    insert into auth.sessions(id,user_id) values(gen_random_uuid(),account.auth_user_id) returning id into sid;
    perform set_config('request.jwt.claims',(claims::jsonb||jsonb_build_object('session_id',sid))::text,true);
    assert private.current_employee_id()=account.employee_id;
  end loop;
  update private.training_access_windows set opened_at=clock_timestamp()-interval '2 hours',
    ends_at=clock_timestamp()-interval '1 second' where auth_user_id=auth.uid();
  assert private.current_employee_id() is null,'Expired login remained active';
  perform set_config('request.jwt.claims',admin_claims,true);
  rev:=(snapshot->>'revision')::bigint;
  begin
    perform public.admin_training_access('activate',private.current_employee_id(),12,rev,gen_random_uuid());
    raise exception 'Ordinary employee eligible';
  exception when sqlstate 'PT409' then null;
  end;
  snapshot:=public.admin_training_access('deactivate_all',null,null,rev,gen_random_uuid());
  assert not exists(select from private.training_window_status(clock_timestamp()) where state='active');
  assert (select count(*) from private.training_accounts)=130;
  assert not exists(select * from prior_employees except select * from public.employees);
end $test$;
-- Exercise real creation and binding for each additional role, not just
-- the five primary roles in the bulk population.
do $roles$
declare
  role_code text; grant_id uuid; actor uuid; employee uuid; provider uuid;
  request uuid; setup jsonb; window_hours integer:=1; username_value text; sid uuid;
begin
  foreach role_code in array array['salesperson','human_resources_employee','human_resources','operations_manager','custom_chief'] loop
    perform set_config('request.jwt.claims',pg_temp.claims('aone'),true);
    actor:=private.current_employee_id();
    request:=gen_random_uuid();
    provider:=gen_random_uuid();
    username_value:='testadditional'||window_hours;
    insert into public.access_roles(code) values(role_code) returning id into grant_id;
    insert into public.access_role_permissions(role_id,permission_code) values(grant_id,'additional.access');
    setup:=public.admin_prepare_timed_training_account(request,'Test','Additional',username_value,
      'guard','hourly','America/Denver',array[grant_id],window_hours);
    employee:=(setup->>'employeeId')::uuid;
    assert not exists(select from private.training_access_windows where employee_id=employee);
    begin
      perform public.admin_prepare_timed_training_account(request,'Test','Additional',username_value,
        'guard','hourly','America/Denver',array[grant_id],12);
      raise exception 'Retry changed initial access window';
    exception when unique_violation then null;
    end;
    insert into auth.users(id,email,raw_app_meta_data) values(provider,setup->>'authEmail',
       jsonb_build_object('training_request_id',request,'training_employee_id',employee));
    perform set_config('request.jwt.claims','{"role":"service_role"}',true);
    perform public.service_finish_training_account(request,employee,actor,provider);
    assert (select ends_at-opened_at=make_interval(hours=>window_hours)
      from private.training_access_windows where employee_id=employee);
    insert into auth.sessions(id,user_id) values(gen_random_uuid(),provider) returning id into sid;
    perform set_config('request.jwt.claims',pg_temp.claims(username_value,'aal1'),true);
    assert private.current_employee_id()=employee and public.has_mfa() is false;
    assert exists(select from public.employee_access_roles where employee_id=employee and role_id=grant_id);
    assert 'additional.access'=any(private.employee_effective_permissions(employee));
    assert private.payroll_account_scope(jsonb_build_array(jsonb_build_object('employeeId',employee)),false)='[]'::jsonb;
    begin
      perform public.admin_training_access('deactivate_all',null,null,1,gen_random_uuid());
      raise exception 'Test account changed fleet state';
    exception when insufficient_privilege then null;
    end;
    window_hours:=window_hours+1;
  end loop;
  assert not exists(select from private.employee_contacts c join private.training_accounts t using(employee_id));
end $roles$;
select 'training_windows_passed';
