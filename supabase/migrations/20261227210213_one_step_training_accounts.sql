begin;
set local lock_timeout = '5s';

-- Only these two RPCs own setup receipts. No credential or contact data is
-- accepted. A completed enrollment is always tied to the payroll exclusion.
create table private.training_account_setups (
  request_id uuid primary key,
  actor_id uuid not null references public.employees(id),
  actor_auth_user_id uuid not null,
  username text not null unique check (username ~ '^[a-z][a-z0-9]{1,62}$'),
  profile jsonb not null,
  employee_id uuid unique references private.training_accounts(employee_id),
  auth_user_id uuid unique,
  prepared_at timestamptz not null default clock_timestamp(),
  finished_at timestamptz,
  check ((auth_user_id is null) = (finished_at is null)),
  check (employee_id is not null or auth_user_id is null)
);
create index training_account_setups_actor_idx on private.training_account_setups(actor_id);
-- This state exists only within the authorized creation transaction. A second
-- session cannot see an uncommitted reservation or supply a username override.
create unique index training_account_in_creation on private.training_account_setups(actor_auth_user_id)
  where employee_id is null;
alter table private.training_account_setups enable row level security;
alter table private.training_account_setups force row level security;
revoke all on private.training_account_setups from public, anon, authenticated, service_role;
revoke all on private.training_accounts from public, anon, authenticated, service_role;

-- Retain the standard username generator, reservation and immutability rules
-- for all other inserts, including imports that supply their own username.
do $username$
declare
  signature regprocedure := 'private.assign_username()'::regprocedure;
  definition text := pg_get_functiondef(signature);
  marker text := '  base_username := regexp_replace(';
begin
  if (select md5(replace(prosrc,E'\r\n',E'\n')) from pg_proc where oid=signature)
      is distinct from '38e29da708cb1159acf72013c0896bf8'
      or cardinality(string_to_array(definition,marker))<>2 then
    raise exception 'Unexpected username assignment definition';
  end if;
  execute replace(definition,marker,$branch$  select s.username into candidate from private.training_account_setups s
    where s.actor_auth_user_id = auth.uid() and s.employee_id is null;
  if found then
    new.username := candidate;
    insert into private.username_registry(username,employee_id) values(candidate,new.id);
    return new;
  end if;

$branch$ || marker);
end $username$;

-- Enforce the test-account boundary on ordinary profile, role assignment
-- and provisioning paths too. No role grants or login controls are skipped.
create function private.guard_training_account_changes()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  if tg_table_name='employees' then
    if new.role='admin' and exists(select from private.training_accounts t where t.employee_id=new.id) then
      raise insufficient_privilege using message='Test accounts cannot be System Admins.';
    end if;
  elsif tg_table_name='employee_access_roles' then
    if exists(select from private.training_accounts t where t.employee_id=new.employee_id)
       and exists(select from public.access_roles r where r.id=new.role_id
                  and (r.code='system_admin' or r.base_app_role='admin')) then
      raise insufficient_privilege using message='Test accounts cannot receive the System Admin role.';
    end if;
  elsif tg_table_name='employee_accounts' then
    if exists(select from private.training_account_setups s where s.employee_id=new.employee_id
              and s.auth_user_id is distinct from new.auth_user_id) then
      raise insufficient_privilege using message='Use the original Test Account setup to create this login.';
    end if;
  elsif tg_table_name='employee_contacts' then
    if (nullif(btrim(new.personal_email),'') is not null or nullif(btrim(new.company_email),'') is not null)
       and exists(select from private.training_account_setups s where s.employee_id=new.employee_id) then
      raise check_violation using message='Test accounts do not use email.';
    end if;
  end if;
  return new;
end;
$$;
revoke all on function private.guard_training_account_changes() from public,anon,authenticated,service_role;
create trigger training_primary_role before update of role on public.employees
  for each row execute function private.guard_training_account_changes();
create trigger training_additional_role before insert or update of employee_id,role_id on public.employee_access_roles
  for each row execute function private.guard_training_account_changes();
create trigger training_login_link before insert or update of employee_id,auth_user_id on private.employee_accounts
  for each row execute function private.guard_training_account_changes();
create trigger training_no_email before insert or update of employee_id,personal_email,company_email on private.employee_contacts
  for each row execute function private.guard_training_account_changes();

-- Do not let generic single or bulk provisioning reach Auth before this
-- workflow has verified its provider receipt. Keep completed logins visible
-- for the normal MFA and recovery flows. Preserve the installed RPC grants.
do $targets$
declare
  item record;
  definition text;
begin
  for item in select * from (values
    ('public.service_get_employee_auth_target(uuid)'::regprocedure,
      'if employee_record.id is null then',
      'if employee_record.id is null or exists(select from private.training_account_setups s where s.employee_id=employee_record.id and s.finished_at is null) then'),
    ('public.service_get_employee_auth_targets(boolean)'::regprocedure,
      'where employee.status = ''active''',
      'where employee.status = ''active'' and not exists(select from private.training_account_setups s where s.employee_id=employee.id and s.finished_at is null)'),
    ('public.service_get_employee_login_email_target(uuid)'::regprocedure,
      'where employee.id = target_employee_id',
      'where employee.id = target_employee_id and not exists(select from private.training_account_setups s where s.employee_id=employee.id)'),
    ('public.service_get_employee_login_email_targets(boolean)'::regprocedure,
      'where employee.status = ''active''',
      'where employee.status = ''active'' and not exists(select from private.training_account_setups s where s.employee_id=employee.id)')
  ) changes(signature,marker,replacement)
  loop
    definition := pg_get_functiondef(item.signature);
    if cardinality(string_to_array(definition,item.marker)) <> 2 then
      raise exception 'Unexpected provisioning definition: %',item.signature;
    end if;
    execute replace(definition,item.marker,item.replacement);
  end loop;
end $targets$;

-- Recheck the actual actor and current rights at both transaction boundaries.
create function private.training_setup_actor_allowed(actor uuid,actor_auth uuid,needs_roles boolean)
returns boolean language sql stable security invoker set search_path='' as $$
  select exists (
    select from public.employees e
    join private.employee_accounts a on a.employee_id=e.id
    join public.access_roles r on r.base_app_role=e.role and r.system_role and r.active
    where e.id=actor and e.status='active' and e.role='admin' and r.code='system_admin'
      and a.auth_user_id=actor_auth and a.disabled_at is null and a.activated_at is not null
      and a.current_emergency_revocation_id is null
      and not exists(select from private.training_accounts t where t.employee_id=e.id)
      and case when needs_roles then array['admin.users.manage','admin.roles.manage']
               else array['admin.users.manage'] end <@ private.employee_effective_permissions(e.id)
  )
$$;
revoke all on function private.training_setup_actor_allowed(uuid,uuid,boolean) from public,anon,authenticated,service_role;

create function private.training_setup_result(setup private.training_account_setups)
returns jsonb language plpgsql stable security invoker set search_path='' as $$
declare
  number text;
begin
  select e.employee_number into number from public.employees e
    where e.id=setup.employee_id and e.username=setup.username and e.status='active'
      and (setup.finished_at is null or exists (
        select from private.employee_accounts a where a.employee_id=e.id and a.auth_user_id=setup.auth_user_id
          and a.disabled_at is null and a.current_emergency_revocation_id is null
      ));
  if nullif(btrim(number),'') is null then
    raise check_violation using message='The Test Account is unavailable. Review the existing profile.';
  end if;
  return jsonb_build_object('employeeId',setup.employee_id,'employeeNumber',number,'username',setup.username,
    'authEmail',setup.username || '@accounts.sygshift.invalid','ready',setup.finished_at is not null,'requestId',setup.request_id);
end;
$$;
revoke all on function private.training_setup_result(private.training_account_setups) from public,anon,authenticated,service_role;

create function public.admin_prepare_training_account(
  target_request_id uuid,target_first_name text,target_last_name text,target_username text,
  target_role public.app_role,target_employment_type public.employment_type,target_time_zone text,
  target_access_role_ids uuid[]
) returns jsonb language plpgsql volatile security definer set search_path='' as $$
declare
  actor uuid := private.require_user_admin_permission('admin.users.manage');
  actor_auth uuid := auth.uid();
  needs_roles boolean := target_role <> 'guard' or cardinality(target_access_role_ids)>0;
  setup private.training_account_setups%rowtype;
  wanted_profile jsonb;
  created jsonb;
  employee uuid;
begin
  if public.has_mfa() is not true or private.training_setup_actor_allowed(actor,actor_auth,needs_roles) is not true then
    raise insufficient_privilege using message='A verified System Admin is required to set up Test Accounts.';
  end if;
  if target_request_id is null or target_request_id::text !~ '^[a-f0-9]{8}-[a-f0-9]{4}-[1-5][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$'
     or target_first_name is null or target_last_name is null
     or target_first_name <> btrim(target_first_name) or target_last_name <> btrim(target_last_name)
     or length(target_first_name) not between 1 and 80 or length(target_last_name) not between 1 and 80
     or target_first_name ~ '[[:cntrl:]]' or target_last_name ~ '[[:cntrl:]]'
     or target_username is null or target_username collate "C" !~ '^[a-z][a-z0-9]{1,62}$'
     or target_role is null or target_employment_type is null or target_access_role_ids is null
     or coalesce(array_ndims(target_access_role_ids),1)<>1 or cardinality(target_access_role_ids)>30
     or cardinality(target_access_role_ids)<>(select count(distinct role_id) from unnest(target_access_role_ids) ids(role_id)) then
    raise check_violation using message='Check the Test Account name, username, and roles.';
  end if;
  if target_role='admin' or exists(select from public.access_roles r where r.id=any(target_access_role_ids)
      and (r.code='system_admin' or r.base_app_role='admin')) then
    raise insufficient_privilege using message='Test accounts cannot be System Admins.';
  end if;
  wanted_profile := jsonb_build_object('firstName',target_first_name,'lastName',target_last_name,'role',target_role,
    'employmentType',target_employment_type,'timeZone',target_time_zone,'accessRoleIds',target_access_role_ids);
  perform pg_advisory_xact_lock(hashtextextended('sygshift.training.'||target_request_id::text,0));
  perform pg_advisory_xact_lock(hashtext(target_username));
  select * into setup from private.training_account_setups s where s.request_id=target_request_id for update;
  if not found then
    -- Recover a pending setup after a reload, retaining its original provider key.
    select * into setup from private.training_account_setups s
      where s.username=target_username and s.finished_at is null for update;
  end if;
  if found then
    if setup.actor_id<>actor or setup.actor_auth_user_id<>actor_auth
       or setup.username<>target_username or setup.profile is distinct from wanted_profile then
      raise unique_violation using message='This request or username is already in use.';
    end if;
    return private.training_setup_result(setup);
  end if;
  if exists(select from private.username_registry u where u.username=target_username)
     or exists(select from auth.users u where lower(u.email)=target_username||'@accounts.sygshift.invalid') then
    raise unique_violation using message='This username is already in use.';
  end if;

  insert into private.training_account_setups(request_id,actor_id,actor_auth_user_id,username,profile)
    values(target_request_id,actor,actor_auth,target_username,wanted_profile);
  created := public.admin_create_employee_with_time_zone(
    target_first_name=>target_first_name,target_last_name=>target_last_name,target_role=>target_role,
    target_employment_type=>target_employment_type,target_status=>'active',target_time_zone=>target_time_zone);
  employee := (created->>'id')::uuid;
  if employee is null or created->>'username' is distinct from target_username then
    raise check_violation using message='The username could not be reserved.';
  end if;
  insert into private.training_accounts(employee_id,purpose) values(employee,'Operational testing');
  update private.training_account_setups s set employee_id=employee where s.request_id=target_request_id
    returning * into strict setup;
  if cardinality(target_access_role_ids)>0 then
    perform private.require_access_control_admin();
    perform private.replace_employee_additional_access_roles(actor,employee,target_access_role_ids);
  end if;
  insert into private.audit_events(auth_user_id,employee_id,request_id,schema_name,table_name,operation,row_id,new_record)
    values(actor_auth,actor,target_request_id::text,'private','training_accounts','TEST_ACCOUNT_PREPARED',
      employee::text,jsonb_build_object('reason','Operational testing','role',target_role,'accessRoleIds',target_access_role_ids));
  return private.training_setup_result(setup);
end;
$$;
revoke all on function public.admin_prepare_training_account(uuid,text,text,text,public.app_role,public.employment_type,text,uuid[])
  from public,anon,authenticated,service_role;
grant execute on function public.admin_prepare_training_account(uuid,text,text,text,public.app_role,public.employment_type,text,uuid[])
  to authenticated;

create function public.service_finish_training_account(
  target_request_id uuid,target_employee_id uuid,target_actor_id uuid,target_auth_user_id uuid default null
) returns jsonb language plpgsql volatile security definer set search_path='' as $$
declare
  setup private.training_account_setups%rowtype;
  provider record;
  employee public.employees%rowtype;
  primary_id uuid;
  requested_roles uuid[];
  actual_roles uuid[];
begin
  if auth.role() is distinct from 'service_role' then
    raise insufficient_privilege using message='Service role required.';
  end if;
  select * into setup from private.training_account_setups s
    where s.request_id=target_request_id and s.employee_id=target_employee_id and s.actor_id=target_actor_id for update;
  if not found or private.training_setup_actor_allowed(setup.actor_id,setup.actor_auth_user_id,
      setup.profile->>'role'<>'guard' or jsonb_array_length(setup.profile->'accessRoleIds')>0) is not true then
    raise insufficient_privilege using message='A verified System Admin setup is required.';
  end if;
  if setup.finished_at is not null then
    if target_auth_user_id is not null and target_auth_user_id<>setup.auth_user_id then
      raise check_violation using message='The verified login does not match this setup.';
    end if;
    return private.training_setup_result(setup);
  end if;
  select * into strict employee from public.employees e where e.id=setup.employee_id for update;
  primary_id := private.canonical_system_access_role_id(employee.role);
  select coalesce(array_agg(distinct r.id order by r.id),'{}'::uuid[]) into requested_roles
    from (select value::uuid id from jsonb_array_elements_text(setup.profile->'accessRoleIds')) r
    where r.id <> primary_id;
  select coalesce(array_agg(r.role_id order by r.role_id),'{}'::uuid[]) into actual_roles
    from public.employee_access_roles r where r.employee_id=setup.employee_id;
  if employee.status<>'active' or employee.username<>setup.username or employee.role='admin'
     or employee.role::text<>setup.profile->>'role' or employee.employment_type::text<>setup.profile->>'employmentType'
     or employee.first_name<>setup.profile->>'firstName' or employee.last_name<>setup.profile->>'lastName'
     or employee.time_zone is distinct from setup.profile->>'timeZone' or actual_roles<>requested_roles
     or exists(select from public.access_roles r where r.id=any(actual_roles)
               and (not r.active or r.code='system_admin' or r.base_app_role='admin'))
     or exists(select from private.employee_accounts a where a.employee_id=setup.employee_id) then
    raise check_violation using message='The Test Account changed during setup. Review the profile.';
  end if;

  -- Do not match by email alone, by editable metadata, or by a caller-
  -- supplied Auth ID. Recover an uncertain create only from a unique match.
  begin
    select u.id,u.raw_app_meta_data,u.deleted_at,u.banned_until,u.email_confirmed_at into strict provider
      from auth.users u where lower(u.email)=setup.username || '@accounts.sygshift.invalid' for share;
  exception
    when no_data_found then
      if target_auth_user_id is null then
        return private.training_setup_result(setup);
      end if;
      raise check_violation using message='The Test Account login has not been verified.';
    when too_many_rows then
      raise unique_violation using message='This login address is not unique.';
  end;
  if provider.raw_app_meta_data->>'training_request_id' is distinct from setup.request_id::text
     or provider.raw_app_meta_data->>'training_employee_id' is distinct from setup.employee_id::text
     or (target_auth_user_id is not null and provider.id<>target_auth_user_id)
     or provider.deleted_at is not null or provider.banned_until>clock_timestamp() or provider.email_confirmed_at is null
     or exists(select from private.employee_accounts a where a.auth_user_id=provider.id) then
    raise check_violation using message='The login is not available for this Test Account.';
  end if;
  -- Both changes roll back if the canonical account linker rejects the login.
  update private.training_account_setups s set auth_user_id=provider.id,finished_at=clock_timestamp()
    where s.request_id=target_request_id returning * into strict setup;
  perform public.service_link_employee_auth_account(setup.employee_id,provider.id,false);
  -- With no invitation/first-password step, this is the activation boundary.
  -- Never fabricate a sign-in, password change, or MFA enrollment.
  update private.employee_accounts a
    set activated_at=coalesce(a.activated_at,setup.finished_at),updated_at=clock_timestamp()
    where a.employee_id=setup.employee_id and a.auth_user_id=provider.id
      and a.disabled_at is null and a.current_emergency_revocation_id is null and not a.must_change_password;
  if not found then
    raise check_violation using message='The Test Account login could not be activated.';
  end if;
  insert into private.audit_events(auth_user_id,employee_id,request_id,schema_name,table_name,operation,row_id,new_record)
    values(setup.actor_auth_user_id,setup.actor_id,setup.request_id::text,'private','training_accounts','TEST_ACCOUNT_READY',
      setup.employee_id::text,jsonb_build_object('reason','Operational testing'));
  return private.training_setup_result(setup);
end;
$$;
revoke all on function public.service_finish_training_account(uuid,uuid,uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function public.service_finish_training_account(uuid,uuid,uuid,uuid) to service_role;
notify pgrst,'reload schema';
commit;
