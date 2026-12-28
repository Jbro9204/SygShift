-- Synthetic contracts extending the standard session, MFA and effective-permission fixture.
alter table public.employees
  alter column id set default gen_random_uuid(),
  add column middle_name text, add column preferred_name text, add column employee_number text unique,
  add column photo_path text, add column hired_on date, add column separated_on date,
  add column updated_at timestamptz default now(), add column time_zone text default 'America/Denver';
alter table public.employee_access_roles
  add primary key (employee_id,role_id), add column assigned_by uuid references public.employees(id);
alter table public.access_roles
  add column mfa_required boolean not null default true, add column protected boolean default false,
  add column name text, add column description text;
alter table public.permission_catalog
  add column name text, add column description text, add column category text, add column risk_level text,
  add column locked boolean default false;
alter table public.employee_permission_overrides
  add column id uuid default gen_random_uuid(), add column created_at timestamptz default now();
alter table private.employee_accounts
  add unique(auth_user_id), add column invited_at timestamptz, add column last_sign_in_at timestamptz,
  add column updated_at timestamptz, add column current_emergency_revocation_id uuid,
  add column must_change_password boolean default true, add column password_changed_at timestamptz,
  add column mfa_enrolled_at timestamptz, add column is_bootstrap_admin boolean default false;
alter table auth.users add column raw_app_meta_data jsonb, add column raw_user_meta_data jsonb,
  add column last_sign_in_at timestamptz, add column banned_until timestamptz, add column deleted_at timestamptz,
  add column email_confirmed_at timestamptz default now();
create table private.trusted_devices(employee_id uuid,revoked_at timestamptz,expires_at timestamptz);
create table private.removed_employee_records(employee_id uuid primary key references public.employees);
create table private.payroll_export_rows(employee_id uuid references public.employees);
grant usage on schema auth to authenticated,service_role;
-- Fixture boundary

insert into public.access_roles(code,base_app_role,system_role)
  select 'system_'||r::text,r,true from unnest(enum_range(null::public.app_role)) r where r<>'admin';
update public.access_roles set mfa_required=false where code='system_guard';
insert into public.access_roles(code) values('shift_assistant');
insert into public.permission_catalog(code) values
  ('admin.users.manage'),('admin.roles.manage'),('schedule.manage'),('additional.access');
-- The two launch grants exercise the existing password-only Guard exception.
create temporary table guard_grants(code text primary key);
insert into guard_grants values
  ('actions.self.view'),('announcements.view'),('apps.sygilant.access'),('apps.sygshift.access'),
  ('availability.view'),('documents.signatures.sign_own'),('events.view'),('expenses.receipts.submit'),
  ('operations.view'),('patrol.evidence.upload'),('patrol.hits.complete'),('patrol.hits.extra'),
  ('patrol.self.view'),('reports.submit'),('requests.view'),('schedule.self.view'),('shift_pool.view'),
  ('sygsphere.comms.call.receive'),('sygsphere.comms.call.start'),('sygsphere.comms.ptt.listen'),
  ('sygsphere.comms.ptt.transmit'),('sygsphere.comms.use'),('tasks.view'),('time.punch'),('time.self.view'),('training.view');
insert into public.permission_catalog(code,requires_mfa)
  select code,code in ('apps.sygilant.access','apps.sygshift.access') from guard_grants;
insert into public.access_role_permissions(role_id,permission_code)
  select r.id,p.code from public.access_roles r cross join public.permission_catalog p
  where (r.code='system_admin' and p.code like 'admin.%')
     or (r.code='system_scheduler' and p.code='schedule.manage')
     or (r.code='system_guard' and p.code in (select code from guard_grants))
     or (r.code='shift_assistant' and p.code='additional.access');
insert into public.employees(first_name,last_name,role,status,employment_type) values
  ('A','One','admin','active','hourly'),('B','Two','admin','active','hourly'),
  ('G','Manager','guard','active','hourly'),('N','Control','guard','active','hourly'),
  ('T','Prior','guard','active','hourly');
insert into private.training_accounts(employee_id,purpose)
  select id,'Previously enrolled' from public.employees where username='tprior';
insert into auth.users(id,email)
  select gen_random_uuid(),username||'@accounts.sygshift.invalid' from public.employees
  where username in ('aone','btwo','gmanager');
insert into auth.users(id,email) values(gen_random_uuid(),'COLLISION@accounts.sygshift.invalid');
insert into auth.sessions(id,user_id) select gen_random_uuid(),id from auth.users;
insert into private.employee_accounts(employee_id,auth_user_id,activated_at,must_change_password)
  select e.id,u.id,now(),false from public.employees e join auth.users u on u.email=e.username||'@accounts.sygshift.invalid';
insert into public.employee_permission_overrides(employee_id,permission_code,effect)
  select e.id,p.code,'grant' from public.employees e cross join public.permission_catalog p where e.username='gmanager';
insert into private.employee_contacts(employee_id,personal_email)
  select id,'control@example.invalid' from public.employees where username='ncontrol';
create function pg_temp.claims(login text,assurance text default 'aal2') returns text language sql stable as $$
  select jsonb_build_object('role','authenticated','aal',assurance,'sub',a.auth_user_id,'session_id',s.id)::text
    from public.employees e join private.employee_accounts a on a.employee_id=e.id
    join auth.sessions s on s.user_id=a.auth_user_id where e.username=login
$$;
create temporary table prior_employees as select * from public.employees;
-- Fixture boundary

do $checks$
declare
  actor uuid := (select id from public.employees where username='aone');
  manager uuid := (select id from public.employees where username='gmanager');
  control uuid := (select id from public.employees where username='ncontrol');
  admin_role uuid := (select id from public.access_roles where code='system_admin');
  custom_role uuid := (select id from public.access_roles where code='shift_assistant');
  scheduler_role uuid := (select id from public.access_roles where code='system_scheduler');
  roles uuid[] := array[custom_role,scheduler_role];
  request uuid := gen_random_uuid();
  prepared jsonb;
  employee uuid;
  provider uuid := gen_random_uuid();
  claims text := pg_temp.claims('aone');
  service_claims text := '{"role":"service_role"}';
  metadata jsonb;
  answer jsonb;
  items jsonb;
  normal jsonb;
  chosen_role public.app_role;
  work_type public.employment_type;
  login text;
  privilege_role text;
  privilege_name text;
  setup_rpc regprocedure := 'public.admin_prepare_training_account(uuid,text,text,text,public.app_role,public.employment_type,text,uuid[])'::regprocedure;
  finish_rpc regprocedure := 'public.service_finish_training_account(uuid,uuid,uuid,uuid)'::regprocedure;
begin
  assert has_function_privilege('authenticated',setup_rpc,'EXECUTE')
    and has_function_privilege('service_role',finish_rpc,'EXECUTE');
  foreach privilege_role in array array['anon','authenticated','service_role'] loop
    assert has_function_privilege(privilege_role,setup_rpc,'EXECUTE')=(privilege_role='authenticated');
    assert has_function_privilege(privilege_role,finish_rpc,'EXECUTE')=(privilege_role='service_role');
    foreach privilege_name in array array['SELECT','INSERT','UPDATE','DELETE','TRUNCATE'] loop
      assert not has_table_privilege(privilege_role,'private.training_accounts',privilege_name);
      assert not has_table_privilege(privilege_role,'private.training_account_setups',privilege_name);
    end loop;
  end loop;
  foreach login in array array[pg_temp.claims('aone','aal1'),pg_temp.claims('gmanager'), '{}'] loop
    perform set_config('request.jwt.claims',login,true);
    begin
      perform public.admin_prepare_training_account(request,'Test','Operator','toperator','guard','hourly','America/Denver','{}');
      raise exception 'Missing MFA, non-admin or unauthenticated request accepted';
    exception when insufficient_privilege then null;
    end;
  end loop;
  perform set_config('request.jwt.claims',claims,true);
  foreach privilege_name in array array['admin.users.manage','admin.roles.manage'] loop
    insert into public.employee_permission_overrides(employee_id,permission_code,effect) values(actor,privilege_name,'deny');
    begin
      perform public.admin_prepare_training_account(request,'Test','Operator','toperator','guard','hourly','America/Denver',array[custom_role]);
      raise exception 'Direct denial ignored';
    exception when insufficient_privilege then null;
    end;
    delete from public.employee_permission_overrides where employee_id=actor;
  end loop;
  insert into private.training_accounts(employee_id,purpose) values(actor,'Synthetic admin exclusion');
  begin
    perform public.admin_prepare_training_account(request,'Test','Operator','toperator','guard','hourly','America/Denver','{}');
    raise exception 'Enrolled admin accepted';
  exception when insufficient_privilege then null;
  end;
  delete from private.training_accounts where employee_id=actor;
  begin
    perform public.admin_prepare_training_account(request,'Test','Operator','toperator','admin','salary','America/Denver','{}');
    raise exception 'Admin role accepted';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.admin_prepare_training_account(request,'Test','Operator','toperator','guard','hourly','America/Denver',array[admin_role]);
    raise exception 'Additional admin role accepted';
  exception when insufficient_privilege then null;
  end;
  foreach login in array array['ncontrol','collision','a','bad.user',repeat('a',64)] loop
    begin
      perform public.admin_prepare_training_account(request,'Test','Operator',login,'guard','hourly','America/Denver','{}');
      raise exception 'Invalid or occupied username accepted: %',login;
    exception when unique_violation or check_violation then null;
    end;
  end loop;
  begin
    perform public.admin_prepare_training_account(request,'Test','Operator','playone','guard','hourly','America/Denver',array[custom_role,custom_role]);
    raise exception 'Duplicate roles accepted';
  exception when check_violation then null;
  end;
  begin
    perform public.admin_prepare_training_account(request,'Test','Operator','playone','guard','hourly','Missing zone','{}');
    raise exception 'Invalid time zone accepted';
  exception when check_violation then null;
  end;
  begin
    perform public.admin_prepare_training_account(request,'Test','Operator','playone','guard','hourly','America/Denver',array[gen_random_uuid()]);
    raise exception 'Nonexistent role accepted';
  exception when check_violation then null;
  end;
  assert not exists(select from private.training_account_setups) and not exists(select from private.username_registry where username='playone');
  assert (select count(*) from public.employees)=5 and (select count(*) from private.training_accounts)=1;
  set local role authenticated;
  prepared := public.admin_prepare_training_account(request,'Test','Operator','playone','scheduler','salary','America/Chicago',roles);
  reset role;
  employee := (prepared->>'employeeId')::uuid;
  assert employee is not null and prepared->>'employeeNumber' ~ '^SYG-[0-9]{4,}$'
    and prepared->>'authEmail'='playone@accounts.sygshift.invalid'
    and prepared->>'username'='playone' and (prepared->>'requestId')::uuid=request and prepared->'ready'='false'::jsonb;
  assert exists(select from public.employees where id=employee and username='playone' and status='active'
    and role='scheduler' and employment_type='salary' and time_zone='America/Chicago');
  assert exists(select from private.training_accounts where employee_id=employee and purpose='Operational testing');
  assert not exists(select from private.employee_contacts where employee_id=employee);
  assert (select array_agg(role_id) from public.employee_access_roles where employee_id=employee)=array[custom_role];
  assert prepared=public.admin_prepare_training_account(gen_random_uuid(),'Test','Operator','playone','scheduler','salary','America/Chicago',roles);
  begin
    perform public.admin_prepare_training_account(request,'Test','Different','playone','scheduler','salary','America/Chicago',roles);
    raise exception 'Changed payload reused';
  exception when unique_violation then null;
  end;
  perform set_config('request.jwt.claims',pg_temp.claims('btwo'),true);
  begin
    perform public.admin_prepare_training_account(request,'Test','Operator','playone','scheduler','salary','America/Chicago',roles);
    raise exception 'Different admin reused request';
  exception when unique_violation then null;
  end;
  perform set_config('request.jwt.claims',service_claims,true);
  begin
    perform public.service_get_employee_auth_target(employee);
    raise exception 'Pending account reached ordinary provisioning';
  exception when no_data_found then null;
  end;
  assert not public.service_get_employee_auth_targets(false) @> jsonb_build_array(jsonb_build_object('employeeId',employee));
  assert public.service_get_employee_auth_targets(false) @> jsonb_build_array(jsonb_build_object('employeeId',control));
  assert public.service_get_employee_login_email_target(employee) is null;
  assert not public.service_get_employee_login_email_targets(true) @> jsonb_build_array(jsonb_build_object('employeeId',employee));
  assert public.service_get_employee_login_email_target(control)->>'contactEmail'='control@example.invalid';
  begin
    perform public.service_finish_training_account(request,employee,manager);
    raise exception 'Different finalizing actor accepted';
  exception when insufficient_privilege then null;
  end;
  assert public.service_finish_training_account(request,employee,actor)=prepared;
  update private.employee_accounts set disabled_at=now() where employee_id=actor;
  begin
    perform public.service_finish_training_account(request,employee,actor);
    raise exception 'Disabled actor finalized a pending request';
  exception when insufficient_privilege then null;
  end;
  update private.employee_accounts set disabled_at=null where employee_id=actor;
  update public.employees set role='guard' where id=employee;
  begin
    perform public.service_finish_training_account(request,employee,actor);
    raise exception 'Profile drift before linking was ignored';
  exception when check_violation then null;
  end;
  update public.employees set role='scheduler' where id=employee;
  metadata := jsonb_build_object('training_request_id',request,'training_employee_id',employee);
  insert into auth.users(id,email,raw_user_meta_data) values(provider,prepared->>'authEmail',metadata);
  begin
    perform public.service_link_employee_auth_account(employee,provider,true);
    raise exception 'Generic linker claimed pending identity';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.service_finish_training_account(request,employee,actor,provider);
    raise exception 'User-supplied metadata accepted';
  exception when check_violation then null;
  end;
  update auth.users set raw_app_meta_data=metadata where id=provider;
  begin
    insert into auth.users(id,email,raw_app_meta_data) values(gen_random_uuid(),upper(prepared->>'authEmail'),metadata);
    perform public.service_finish_training_account(request,employee,actor);
    raise exception 'Ambiguous provider identities accepted';
  exception when unique_violation then null;
  end;
  begin
    update auth.users set email_confirmed_at=null where id=provider;
    perform public.service_finish_training_account(request,employee,actor);
    raise exception 'Unconfirmed login accepted';
  exception when check_violation then null;
  end;
  begin
    update auth.users set raw_app_meta_data=metadata||jsonb_build_object('training_employee_id',control) where id=provider;
    perform public.service_finish_training_account(request,employee,actor);
    raise exception 'Wrong employee metadata accepted';
  exception when check_violation then null;
  end;
  begin
    perform public.service_finish_training_account(request,employee,actor,gen_random_uuid());
    raise exception 'Wrong provider accepted';
  exception when check_violation then null;
  end;
  set local role service_role;
  answer := public.service_finish_training_account(request,employee,actor);
  reset role;
  assert answer=prepared||'{"ready":true}'::jsonb;
  assert answer=public.service_finish_training_account(request,employee,actor,provider);
  begin
    update private.employee_accounts set disabled_at=now() where employee_id=employee;
    perform public.service_finish_training_account(request,employee,actor,provider);
    raise exception 'A stale receipt reopened a disabled account';
  exception when check_violation then null;
  end;
  assert (public.service_get_employee_auth_target(employee)->>'existingAuthUserId')::uuid=provider;
  assert exists(select from private.employee_accounts where employee_id=employee and auth_user_id=provider and not must_change_password);
  insert into auth.sessions(id,user_id) values(gen_random_uuid(),provider);
  perform set_config('request.jwt.claims',pg_temp.claims('playone'),true);
  assert private.current_employee_id()=employee and public.has_effective_permission('schedule.manage')
    and public.has_effective_permission('additional.access') and not public.has_effective_permission('admin.users.manage');
  perform set_config('request.jwt.claims',claims,true);
  assert public.admin_prepare_training_account(request,'Test','Operator','playone','scheduler','salary','America/Chicago',roles)=answer;
  begin
    perform public.admin_prepare_training_account(gen_random_uuid(),'Test','Operator','playone','scheduler','salary','America/Chicago',roles);
    raise exception 'A new request claimed a ready account';
  exception when unique_violation then null;
  end;
  begin
    update public.employees set role='admin' where id=employee;
    raise exception 'Admin promotion succeeded';
  exception when insufficient_privilege then null;
  end;
  begin
    perform private.replace_employee_additional_access_roles(actor,employee,array[admin_role]);
    raise exception 'Additional admin assignment succeeded';
  exception when insufficient_privilege then null;
  end;
  begin
    insert into private.employee_contacts(employee_id,personal_email) values(employee,'test@example.invalid');
    raise exception 'Email accepted';
  exception when check_violation then null;
  end;
  begin
    update public.employees set username='playtwo' where id=employee;
    raise check_violation using message='Reserved login changed';
  exception when raise_exception then
    assert sqlerrm='Usernames are immutable.';
  end;
  items := jsonb_build_array(jsonb_build_object('employeeId',employee),jsonb_build_object('employeeId',control));
  assert private.payroll_account_scope(items,false)=jsonb_build_array(items->1)
      and private.payroll_account_scope(items,true)=jsonb_build_array(items->0);
  insert into private.payroll_export_rows(employee_id) values(control);
  begin
    insert into private.payroll_export_rows(employee_id) values(employee);
    raise exception 'Training employee exported';
  exception when check_violation then null;
  end;
  begin
    update private.payroll_export_rows set employee_id=employee;
    raise exception 'Payroll row reassigned to a training employee';
  exception when check_violation then null;
  end;
  assert (select count(*) from private.payroll_export_rows where employee_id=control)=1;
  assert not exists(select from private.audit_events where table_name='training_accounts'
      and (employee_id<>actor or new_record->>'reason' is distinct from 'Operational testing'));
  assert (select count(*) from private.audit_events where table_name='training_accounts' and row_id=employee::text)=2;

  -- Ordinary creation retains generation, suffixes, normal contacts and provisioning.
  normal := public.admin_create_employee_with_time_zone(target_first_name=>'N',target_last_name=>'Control',
    target_personal_email=>'other@example.invalid',target_time_zone=>'America/Denver');
  assert normal->>'username'='ncontrol2' and normal->>'personalEmail'='other@example.invalid';
  assert not exists(select from private.training_accounts where employee_id=(normal->>'id')::uuid);
  perform set_config('request.jwt.claims',service_claims,true);
  assert public.service_get_employee_login_email_target((normal->>'id')::uuid)->>'contactEmail'='other@example.invalid';
  assert public.service_get_employee_auth_target((normal->>'id')::uuid)->>'authEmail'='ncontrol2@accounts.sygshift.invalid';
  provider := gen_random_uuid();
  insert into auth.users(id,email) values(provider,'ncontrol2@accounts.sygshift.invalid');
  perform public.service_link_employee_auth_account((normal->>'id')::uuid,provider,true);
  assert exists(select from private.employee_accounts where auth_user_id=provider and must_change_password and activated_at is null);

  for i in 1..128 loop
    chosen_role := (array['guard','supervisor','scheduler','dispatcher','recruiting_licensing']::public.app_role[])[1+(i-1)%5];
    work_type := (array['hourly','salary','flex']::public.employment_type[])[1+(i-1)%3];
    login := 'load'||i::text;
    request := gen_random_uuid();
    provider := gen_random_uuid();
    perform set_config('request.jwt.claims',claims,true);
    prepared := public.admin_prepare_training_account(request,'Same','Name',login,chosen_role,work_type,'America/Denver','{}');
    assert prepared=public.admin_prepare_training_account(request,'Same','Name',login,chosen_role,work_type,'America/Denver','{}');
    employee := (prepared->>'employeeId')::uuid;
    insert into auth.users(id,email,raw_app_meta_data) values(provider,prepared->>'authEmail',
      jsonb_build_object('training_request_id',request,'training_employee_id',employee));
    perform set_config('request.jwt.claims',service_claims,true);
    answer := public.service_finish_training_account(request,employee,actor,provider);
    assert answer=prepared||'{"ready":true}'::jsonb;
    assert answer=public.service_finish_training_account(request,employee,actor);
    assert exists(select from private.employee_accounts a join public.employees e on e.id=a.employee_id
      where e.id=employee and e.role=chosen_role and e.employment_type=work_type and e.username=login and a.auth_user_id=provider
        and not a.must_change_password and a.activated_at is not null and a.disabled_at is null
        and a.last_sign_in_at is null and a.password_changed_at is null and a.mfa_enrolled_at is null);
    assert private.payroll_account_scope(jsonb_build_array(jsonb_build_object('employeeId',employee)),false)='[]'::jsonb;
  end loop;
  assert (select count(*) from private.training_account_setups where finished_at is not null)=129;
  assert (select count(*) from private.training_accounts)=130;
  assert (select count(*) from private.audit_events where table_name='training_accounts')=258;
  assert not exists(select * from prior_employees except select * from public.employees);
  assert not exists(select from private.training_account_setups s join private.employee_contacts c on s.employee_id=c.employee_id);
  assert not exists(select from private.training_account_setups s where s.employee_id is null or s.finished_at is null);
end $checks$;

-- Capture the original reader's ACL and exact invite-only view, including
-- ordering, after the setup and load checks have created the test population.
insert into public.permission_catalog(code) values ('admin.users.invite');
delete from public.employee_permission_overrides
  where employee_id=(select id from public.employees where username='gmanager');
insert into public.employee_permission_overrides(employee_id,permission_code,effect)
  select id,'admin.users.invite','grant' from public.employees where username='gmanager';
insert into private.removed_employee_records select id from public.employees where username='btwo';
do $delegate$
begin
  perform set_config('request.jwt.claims',pg_temp.claims('gmanager'),true);
  assert public.has_effective_permission('admin.users.invite')
    and not public.has_any_effective_permission(array['admin.users.view','admin.users.basic','admin.users.manage',
                                                     'admin.users.separate','admin.users.delete']);
end $delegate$;
create temporary table prior_directory as
  select oid,proowner,proacl,public.get_admin_user_directory()->'users' as users
  from pg_proc where oid='public.get_admin_user_directory()'::regprocedure;
-- Fixture boundary

do $labels$
declare
  delegate uuid := (select id from public.employees where username='gmanager');
  directory jsonb;
  records jsonb;
  login text;
begin
  assert exists(select from pg_proc p join prior_directory d on p.oid=d.oid
    where p.proowner=d.proowner and p.proacl=d.proacl and p.prosecdef);
  assert not has_function_privilege('anon','public.get_admin_user_directory()','EXECUTE');
  set local role authenticated;
  directory := public.get_admin_user_directory();
  reset role;
  records := directory->'users';
  assert (directory->>'currentEmployeeId')::uuid=delegate;
  assert (select jsonb_agg(item - 'isTraining' order by n)
          from jsonb_array_elements(records) with ordinality as rows(item,n))=(select users from prior_directory);
  assert not records @> '[{"username":"btwo"}]'::jsonb;
  assert records @> '[{"username":"tprior","isTraining":true},{"username":"playone","isTraining":true},
                      {"username":"ncontrol","isTraining":false},{"username":"ncontrol2","isTraining":false}]'::jsonb;
  assert not exists(select from jsonb_array_elements(records) as item
    where item->'isTraining' is distinct from to_jsonb(exists (
      select from private.training_accounts t where t.employee_id=(item->>'id')::uuid
    )));
  perform set_config('request.jwt.claims',pg_temp.claims('aone'),true);
  assert public.get_admin_user_directory()->'users'=records;
  foreach login in array array[pg_temp.claims('gmanager','aal1'),pg_temp.claims('playone'),'{}'] loop
    perform set_config('request.jwt.claims',login,true);
    set local role authenticated;
    begin
      perform public.get_admin_user_directory();
      raise exception 'Directory returned without permission, MFA or a session';
    exception when insufficient_privilege then null;
    end;
    reset role;
  end loop;
end $labels$;

-- All of these identities predate the Guard-only rule. Keep the evidence
-- intact so the new policy must handle each shape without rewriting it.
do $legacy$
declare
  actor uuid:=(select id from public.employees where username='aone');
  role_code text; grant_id uuid; employee uuid; provider uuid;
  request uuid; setup jsonb; sequence_no integer:=0;
begin
  foreach role_code in array array['salesperson','human_resources_employee','human_resources','operations_manager','custom_chief'] loop
    sequence_no:=sequence_no+1;
    perform set_config('request.jwt.claims',pg_temp.claims('aone'),true);
    request:=gen_random_uuid();
    provider:=gen_random_uuid();
    insert into public.access_roles(code) values(role_code) returning id into grant_id;
    insert into public.access_role_permissions(role_id,permission_code) values(grant_id,'additional.access');
    setup:=public.admin_prepare_training_account(request,'Test','Additional','testadditional'||sequence_no,
      'guard','hourly','America/Denver',array[grant_id]);
    employee:=(setup->>'employeeId')::uuid;
    insert into auth.users(id,email,raw_app_meta_data) values(provider,setup->>'authEmail',
      jsonb_build_object('training_request_id',request,'training_employee_id',employee));
    perform set_config('request.jwt.claims','{"role":"service_role"}',true);
    perform public.service_finish_training_account(request,employee,actor,provider);
    assert exists(select from public.employee_access_roles where employee_id=employee and role_id=grant_id);
    assert 'additional.access'=any(private.employee_effective_permissions(employee));
  end loop;
  perform set_config('request.jwt.claims',pg_temp.claims('aone'),true);
  setup:=public.admin_prepare_training_account(gen_random_uuid(),'Test','Pending','pendingdispatch',
    'dispatcher','hourly','America/Denver','{}');
  insert into auth.users(id,email,raw_app_meta_data) values(gen_random_uuid(),setup->>'authEmail',
    jsonb_build_object('training_request_id',setup->>'requestId','training_employee_id',setup->>'employeeId'));
  insert into public.employee_permission_overrides(employee_id,permission_code,effect)
    select id,'additional.access','grant' from public.employees where username='load6';
  insert into auth.sessions(id,user_id)
    select gen_random_uuid(),a.auth_user_id from private.employee_accounts a join private.training_accounts t using(employee_id);
end $legacy$;
create temporary table prior_test_records as
  select e.*,s.profile,s.auth_user_id,s.finished_at from public.employees e
    join private.training_accounts t on t.employee_id=e.id
    left join private.training_account_setups s on s.employee_id=e.id;
create temporary table prior_access_users as
  select item->>'username' as username,item from jsonb_array_elements(public.get_access_control_center()->'users') item;
select 'training_setup_passed';
