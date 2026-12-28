-- Start with all previously enrolled accounts closed, including approved
-- mixed-role identities, partially linked setups and a direct grant.
do $transition$
declare
  snapshot jsonb; account record; info jsonb; setup record; original_users jsonb;
  admin_claims text:=pg_temp.claims('aone');
  guard_id uuid:=(select id from public.employees where username='load1');
  check_action text;
begin
  perform set_config('request.jwt.claims',admin_claims,true);
  snapshot:=public.admin_training_access('list',null,null,null,null);
  assert snapshot->>'revision'='0' and jsonb_array_length(snapshot->'accounts')=136;
  assert not exists(select from private.training_access_windows);
  assert not exists(select from private.training_access_events);
  original_users:=public.get_access_control_center()->'users';
  assert jsonb_array_length(original_users)=(select count(*) from prior_access_users);
  for account in select username,item from prior_access_users loop
    select value into strict info from jsonb_array_elements(original_users) where value->>'username'=account.username;
    assert info-'isTraining'=account.item;
    assert info->'isTraining'=to_jsonb(exists(select from prior_test_records where username=account.username));
  end loop;
  for account in select * from prior_test_records where auth_user_id is not null loop
    perform set_config('request.jwt.claims',pg_temp.claims(account.username,'aal1'),true);
    assert private.current_employee_id() is null and cardinality(public.get_effective_permissions())=0;
    assert private.payroll_account_scope(jsonb_build_array(jsonb_build_object('employeeId',account.id)),false)='[]'::jsonb;
    select value into strict info from jsonb_array_elements(snapshot->'accounts') where value->>'employeeId'=account.id::text;
    if account.role='guard' and account.username not like 'testadditional%' and account.username<>'load6' then
      assert info @> '{"guardEligible":true,"state":"inactive","expiresAt":null}';
    else
      assert info @> '{"guardEligible":false,"state":"blocked","expiresAt":null}';
      perform set_config('request.jwt.claims',admin_claims,true);
      foreach check_action in array array['activate','extend'] loop
        begin
          perform public.admin_training_access(check_action,account.id,12,0,gen_random_uuid());
          raise exception 'Legacy role opened: %',account.username;
        exception when sqlstate 'PT409' then null;
        end;
      end loop;
    end if;
  end loop;
  select * into strict setup from private.training_account_setups where username='pendingdispatch';
  perform set_config('request.jwt.claims','{"role":"service_role"}',true);
  begin
    perform public.service_finish_training_account(setup.request_id,setup.employee_id,setup.actor_id);
    raise exception 'Non-Guard finished a prior setup';
  exception when insufficient_privilege then null;
  end;
  assert not exists(select from private.employee_accounts where employee_id=setup.employee_id);
  assert not exists(select from private.training_access_events);
  -- A prior Guard may be reopened only by an authorized admin; the existing
  -- session still cannot be reused after activation.
  perform set_config('request.jwt.claims',admin_claims,true);
  snapshot:=public.admin_training_access('activate',guard_id,12,0,gen_random_uuid());
  perform set_config('request.jwt.claims',pg_temp.claims('load1','aal1'),true);
  assert private.current_employee_id() is null;
  perform set_config('request.jwt.claims',admin_claims,true);
  perform public.admin_training_access('deactivate',guard_id,null,(snapshot->>'revision')::bigint,gen_random_uuid());
end $transition$;

-- Every non-Guard primary role and every secondary assignment is refused by
-- both creation RPCs. The ordinary employee editor still accepts staff roles.
do $denials$
declare
  candidate record; proposed_role public.app_role; assignments uuid[];
  subject uuid:=(select id from public.employees where username='load1');
  normal uuid:=(select id from public.employees where username='ncontrol2');
  duration integer;
begin
  perform set_config('request.jwt.claims',pg_temp.claims('aone'),true);
  for candidate in select * from public.access_roles where code<>'system_guard' loop
    proposed_role:=coalesce(candidate.base_app_role,'guard');
    assignments:=case when candidate.system_role then '{}'::uuid[] else array[candidate.id] end;
    begin
      perform public.admin_prepare_training_account(gen_random_uuid(),'Test','Denied','notaguard',
        proposed_role,'hourly','America/Denver',assignments);
      raise exception 'Legacy setup accepted %',candidate.code;
    exception when insufficient_privilege then null;
    end;
    begin
      perform public.admin_prepare_timed_training_account(gen_random_uuid(),'Test','Denied','notaguard',
        proposed_role,'hourly','America/Denver',assignments,12);
      raise exception 'Timed setup accepted %',candidate.code;
    exception when insufficient_privilege then null;
    end;
    if candidate.system_role then
      begin
        update public.employees set role=candidate.base_app_role where id=subject;
        raise exception 'Test role changed to %',candidate.code;
      exception when insufficient_privilege then null;
      end;
      update public.employees set role=candidate.base_app_role where id=normal;
    end if;
    begin
      insert into public.employee_access_roles(employee_id,role_id) values(subject,candidate.id);
      raise exception 'Assignment accepted %',candidate.code;
    exception when insufficient_privilege then null;
    end;
    insert into public.employee_access_roles(employee_id,role_id) values(normal,candidate.id);
    delete from public.employee_access_roles where employee_id=normal and role_id=candidate.id;
  end loop;
  update public.employees set role='guard' where id=normal;
  begin
    insert into public.employee_permission_overrides(employee_id,permission_code,effect)
      values(subject,'additional.access','grant');
    raise exception 'Direct grant accepted';
  exception when insufficient_privilege then null;
  end;
  insert into public.employee_permission_overrides(employee_id,permission_code,effect,active)
    values(subject,'time.punch','deny',true),(normal,'additional.access','grant',true);
  begin
    update public.employee_permission_overrides set effect='grant' where employee_id=subject;
    raise exception 'Reversed denial accepted';
  exception when insufficient_privilege then null;
  end;
  assert not ('time.punch'=any(private.employee_effective_permissions(subject)));
  assert 'additional.access'=any(private.employee_effective_permissions(normal));
  delete from public.employee_permission_overrides where employee_id in (subject,normal);
  foreach duration in array array[0,169,null::integer] loop
    begin
      perform public.admin_prepare_timed_training_account(gen_random_uuid(),'Test','Denied','notaguard',
        'guard','hourly','America/Denver','{}',duration);
      raise exception 'Invalid activation period accepted';
    exception when check_violation then null;
    end;
  end loop;
  assert not exists(select from private.username_registry where username='notaguard');
  assert not exists(select from private.training_account_setups where username='notaguard');
end $denials$;

do $guards$
declare
  chosen_type public.employment_type;
  employee uuid; provider uuid; request uuid; setup jsonb; duration integer;
  actor uuid:=(select id from public.employees where username='aone');
  admin_claims text:=pg_temp.claims('aone');
  login text;
begin
  foreach login in array array[pg_temp.claims('aone','aal1'),pg_temp.claims('gmanager'),'{}'] loop
    perform set_config('request.jwt.claims',login,true);
    begin
      perform public.admin_prepare_timed_training_account(gen_random_uuid(),'Test','Guard','notadmin',
        'guard','hourly','America/Denver','{}',12);
      raise exception 'Unverified or unauthorized Guard setup accepted';
    exception when insufficient_privilege then null;
    end;
  end loop;
  for i in 1..128 loop
    perform set_config('request.jwt.claims',admin_claims,true);
    chosen_type:=(array['hourly','salary','flex']::public.employment_type[])[1+(i-1)%3];
    login:='guardload'||i;
    request:=gen_random_uuid();
    provider:=gen_random_uuid();
    duration:=case i when 2 then 1 when 3 then 167 else 12 end;
    if i=1 then
      -- Cached callers of the original RPC receive the default deadline.
      setup:=public.admin_prepare_training_account(request,'Test','Guard',login,'guard',chosen_type,'America/Denver','{}');
    else
      setup:=public.admin_prepare_timed_training_account(request,'Test','Guard',login,
        'guard',chosen_type,'America/Denver','{}',duration);
      assert setup=public.admin_prepare_timed_training_account(request,'Test','Guard',login,
        'guard',chosen_type,'America/Denver','{}',duration);
      begin
        perform public.admin_prepare_timed_training_account(request,'Test','Guard',login,
          'guard',chosen_type,'America/Denver','{}',duration+1);
        raise exception 'Retry changed initial access window';
      exception when unique_violation then null;
      end;
    end if;
    employee:=(setup->>'employeeId')::uuid;
    assert not exists(select from private.training_access_windows where employee_id=employee);
    insert into auth.users(id,email,raw_app_meta_data) values(provider,setup->>'authEmail',
      jsonb_build_object('training_request_id',request,'training_employee_id',employee));
    perform set_config('request.jwt.claims','{"role":"service_role"}',true);
    assert public.service_finish_training_account(request,employee,actor,provider)=setup||'{"ready":true}'::jsonb;
    assert public.service_finish_training_account(request,employee,actor)=setup||'{"ready":true}'::jsonb;
    assert (select ends_at-opened_at=make_interval(hours=>duration) from private.training_access_windows where employee_id=employee);
    assert exists(select from public.employees e join private.employee_accounts a on a.employee_id=e.id
      where e.id=employee and e.role='guard' and e.employment_type=chosen_type and a.auth_user_id=provider
        and not a.must_change_password and a.activated_at is not null and a.disabled_at is null
        and a.mfa_enrolled_at is null and a.last_sign_in_at is null);
    assert private.payroll_account_scope(jsonb_build_array(jsonb_build_object('employeeId',employee)),false)='[]'::jsonb;
    assert public.service_get_employee_login_email_target(employee) is null;
  end loop;
  assert not exists(select from private.employee_contacts c join private.training_accounts t using(employee_id));
  assert not exists(select * from prior_test_records except
    select e.*,s.profile,s.auth_user_id,s.finished_at from public.employees e
      join private.training_accounts t on t.employee_id=e.id
      left join private.training_account_setups s on s.employee_id=e.id);
end $guards$;

-- An interactive operation sends one request per action. Bound each test
-- statement to 16 lifecycles while retaining the ordinary statement deadline.
create procedure pg_temp.guard_batch(batch_number integer) language plpgsql as $test$
declare
  admin_claims text:=pg_temp.claims('aone');
  account record;
  sid uuid;
  claims text;
  snapshot jsonb;
  guard_permissions text[]:=(select array_agg(code order by code) from guard_grants);
  request uuid;
  context record;
  rev bigint;
begin
  perform set_config('request.jwt.claims',admin_claims,true);
  snapshot:=public.admin_training_access('list',null,null,null,null);
  assert jsonb_array_length(snapshot->'accounts')=264;
  assert cardinality(guard_permissions)=26;
  if batch_number=0 then
    assert (select count(*) from private.training_access_windows where ends_at-opened_at=interval '12 hours' and closed_at is null)=126;
    assert (select count(*) from private.training_access_events)=130;
  end if;
  assert not has_function_privilege('anon','public.admin_training_access(text,uuid,integer,bigint,uuid)','execute');
  assert not has_table_privilege('authenticated','private.training_access_windows','update');
  for account in select * from private.training_access_windows where closed_at is null
      order by employee_id limit 16 offset batch_number*16 loop
    assert snapshot->'accounts' @> jsonb_build_array(jsonb_build_object('employeeId',account.employee_id,
      'state','active','guardEligible',true));
    insert into auth.sessions(id,user_id) values(gen_random_uuid(),account.auth_user_id) returning id into sid;
    claims:=jsonb_build_object('sub',account.auth_user_id,'session_id',sid,'aal','aal1','role','authenticated')::text;
    perform set_config('request.jwt.claims',claims,true);
    assert private.current_employee_id()=account.employee_id;
    assert public.has_mfa() is false;
    select * into strict context from public.get_session_context();
    assert context.employee_id=account.employee_id and context.role='guard'
      and context.mfa_required is false and context.has_mfa is false and context.must_change_password is false;
    assert context.permissions=guard_permissions;
    assert public.get_effective_permissions()=private.employee_effective_permissions(account.employee_id);
    begin
      perform public.get_access_control_center();
      raise exception 'Guard viewed Access Control';
    exception when insufficient_privilege then null;
    end;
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
end $test$;
call pg_temp.guard_batch(0);
call pg_temp.guard_batch(1);
call pg_temp.guard_batch(2);
call pg_temp.guard_batch(3);
call pg_temp.guard_batch(4);
call pg_temp.guard_batch(5);
call pg_temp.guard_batch(6);
call pg_temp.guard_batch(7);

do $finish$
declare
  snapshot jsonb;
  rev bigint;
begin
  assert (select count(distinct target_id) from private.training_access_events where action='extend')=128;
  assert (select count(*) from private.training_access_events)=130+128*3;
  -- The last password-only session remains open. A real policy change
  -- must take effect immediately, not wait until its current deadline.
  assert private.current_employee_id() is not null;
  update public.access_roles set mfa_required=true where code='system_guard';
  assert private.current_employee_id() is null and cardinality(public.get_effective_permissions())=0;
  update public.access_roles set mfa_required=false where code='system_guard';
  assert private.current_employee_id() is not null;
  begin
    insert into private.payroll_export_rows(employee_id) values(private.current_employee_id());
    raise exception 'Guard Test Account included in payroll';
  exception when check_violation then null;
  end;
  update private.training_access_windows set opened_at=clock_timestamp()-interval '2 hours',
    ends_at=clock_timestamp()-interval '1 second' where auth_user_id=auth.uid();
  assert private.current_employee_id() is null,'Expired login remained active';
  perform set_config('request.jwt.claims',pg_temp.claims('aone'),true);
  snapshot:=public.admin_training_access('list',null,null,null,null);
  rev:=(snapshot->>'revision')::bigint;
  begin
    perform public.admin_training_access('activate',private.current_employee_id(),12,rev,gen_random_uuid());
    raise exception 'Ordinary employee eligible';
  exception when sqlstate 'PT409' then null;
  end;
  snapshot:=public.admin_training_access('deactivate_all',null,null,rev,gen_random_uuid());
  assert not exists(select from private.training_window_status(clock_timestamp()) where state='active');
  assert (select count(*) from private.training_accounts)=264;
  assert not exists(select * from prior_employees except select * from public.employees);
end $finish$;
select 'training_windows_passed';
