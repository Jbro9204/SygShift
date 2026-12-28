begin;
set local lock_timeout='3s';
set local statement_timeout='12s';

-- Membership is permanent, access is not. Existing test identities start closed;
-- ordinary accounts have no window and continue through their existing policy.
alter table private.training_account_setups add column activation_hours integer
  check (activation_hours between 1 and 168);
create table private.training_access_windows (
  employee_id uuid primary key references private.training_accounts(employee_id),
  auth_user_id uuid not null unique,
  opened_at timestamptz not null,
  ends_at timestamptz not null check(ends_at>opened_at),
  closed_at timestamptz
);
create table private.training_access_events (
  revision bigint generated always as identity primary key,
  request_id uuid unique not null,
  actor_id uuid not null,
  target_id uuid references private.training_accounts(employee_id),
  action text not null check(action in ('activate','extend','deactivate','deactivate_all')),
  hours integer check(hours between 1 and 168),
  recorded_at timestamptz not null default clock_timestamp(),
  affected uuid[] not null
);
alter table private.training_access_windows enable row level security;
alter table private.training_access_events enable row level security;
revoke all on private.training_access_windows,private.training_access_events from public,anon,authenticated,service_role;

-- Keep historical accounts registered for audit and payroll exclusion. A
-- mixed-role setup is never silently converted by removing an assignment.
create function private.training_guard_eligible(subject uuid)
returns boolean language sql stable security invoker set search_path='' as $$
  select exists(
    select from private.training_accounts t
    join public.employees e on e.id=t.employee_id and e.role='guard'
    left join private.training_account_setups s on s.employee_id=e.id
    where t.employee_id=subject
      and (s.request_id is null or (s.profile->>'role'='guard' and s.profile->'accessRoleIds'='[]'::jsonb))
      and (select array_agg(r.code::text) from public.access_roles r
        where r.system_role and r.base_app_role='guard' and r.active)=array['system_guard']
      and not exists(select from public.employee_access_roles a
        where a.employee_id=e.id and not exists(select from public.access_roles r
          where r.id=a.role_id and r.code='system_guard' and r.system_role and r.base_app_role='guard' and r.active))
      and not exists(select from public.employee_permission_overrides o
        where o.employee_id=e.id and o.active and o.effect='grant')
      and private.employee_requires_mfa(e.id) is false
  )
$$;
revoke all on function private.training_guard_eligible(uuid) from public,anon,authenticated,service_role;

-- Both the original Admin endpoint and the timed form share this preparation
-- function. Keep all identity, role management, replay and provider checks.
do $setup$
declare
  prepare_fn regprocedure:='public.admin_prepare_training_account(uuid,text,text,text,public.app_role,public.employment_type,text,uuid[])'::regprocedure;
  finish_fn regprocedure:='public.service_finish_training_account(uuid,uuid,uuid,uuid)'::regprocedure;
  directory_fn regprocedure:='public.get_access_control_center()'::regprocedure;
  prepare_anchor text:='if target_request_id is null or target_request_id::text';
  finish_anchor text:='if setup.finished_at is not null then';
  directory_anchor text:='''primaryRole'', employee.role,';
begin
  if not exists(select from pg_proc where oid=prepare_fn and prosecdef
       and md5(replace(prosrc,chr(13),''))='47e0f85cf9f49a792ef29330ac9dad6f'
       and cardinality(string_to_array(prosrc,prepare_anchor))=2)
     or not exists(select from pg_proc where oid=finish_fn and prosecdef
       and md5(replace(prosrc,chr(13),''))='6378b4dba5cffd4513a8d50ff2886189'
       and cardinality(string_to_array(prosrc,finish_anchor))=2)
     or not exists(select from pg_proc where oid=directory_fn and prosecdef
       and md5(replace(prosrc,chr(13),''))='58226f440f7054bc3018aca5328effd9'
       and cardinality(string_to_array(prosrc,directory_anchor))=2) then
    raise exception 'Review the current Test Account setup and access directory definitions.';
  end if;
  execute replace(pg_get_functiondef(prepare_fn),prepare_anchor,$guard$
    if target_role is distinct from 'guard' or cardinality(target_access_role_ids) is distinct from 0 then
      raise insufficient_privilege using message='Test Accounts are limited to Guard without additional roles.';
    end if;
    $guard$||prepare_anchor);
  execute replace(pg_get_functiondef(finish_fn),finish_anchor,$guard$
    if not private.training_guard_eligible(setup.employee_id) then
      raise insufficient_privilege using message='Only Guard Test Accounts can finish setup.';
    end if;
    $guard$||finish_anchor);
  execute replace(pg_get_functiondef(directory_fn),directory_anchor,directory_anchor||$row$
    'isTraining', exists(select from private.training_accounts t where t.employee_id=employee.id),$row$);
end $setup$;

-- Ordinary employee editing paths must obey the same limit as provisioning.
-- Retain the existing independent login-link and no-contact-email triggers.
create function private.require_guard_training_access()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  if tg_table_name='employees' then
    if new.role is distinct from old.role and exists(select from private.training_accounts where employee_id=old.id) then
      raise insufficient_privilege using message='A Test Account cannot change roles.';
    end if;
  elsif tg_table_name='employee_access_roles' then
    if exists(select from private.training_accounts where employee_id=new.employee_id)
       and not exists(select from public.access_roles r where r.id=new.role_id and r.active
         and r.system_role and r.base_app_role='guard' and r.code='system_guard') then
      raise insufficient_privilege using message='A Test Account cannot have additional roles.';
    end if;
  elsif new.active and new.effect='grant' and exists(select from private.training_accounts where employee_id=new.employee_id) then
    raise insufficient_privilege using message='Individual permission grants are not available for Test Accounts.';
  end if;
  return new;
end $$;
revoke all on function private.require_guard_training_access() from public,anon,authenticated,service_role;
create trigger training_guard_primary before update of role on public.employees
  for each row execute function private.require_guard_training_access();
create trigger training_guard_assignment before insert or update of employee_id,role_id on public.employee_access_roles
  for each row execute function private.require_guard_training_access();
create trigger training_guard_grants before insert or update of employee_id,active,effect,permission_code on public.employee_permission_overrides
  for each row execute function private.require_guard_training_access();

-- auth.sessions.created_at is the original login instant, not the time of a
-- token refresh. Reopening a window never reauthorizes a previous session.
create function private.training_window_end(subject uuid, login uuid, sid uuid)
returns timestamptz language sql stable security invoker set search_path='' as $$
  select w.ends_at from private.training_access_windows w
    join auth.sessions s on s.id=sid and s.user_id=w.auth_user_id
    join public.employees e on e.id=w.employee_id and e.status='active' and e.role='guard'
    join private.employee_accounts a on a.employee_id=e.id and a.auth_user_id=w.auth_user_id
    where w.employee_id=subject and w.auth_user_id=login and w.closed_at is null
      and private.training_guard_eligible(subject)
      and w.opened_at<=s.created_at and s.created_at<=clock_timestamp()
      and w.ends_at>clock_timestamp() and (s.not_after is null or s.not_after>clock_timestamp())
      and a.disabled_at is null and a.current_emergency_revocation_id is null
      and not exists(select from private.emergency_revoked_auth_sessions r
        where r.auth_session_id=sid and r.auth_user_id=login)
$$;
revoke all on function private.training_window_end(uuid,uuid,uuid) from public,anon,authenticated,service_role;

do $guard$
declare
  f regprocedure:='private.current_employee_id()'::regprocedure;
  def text:=pg_get_functiondef(f);
  anchor text:='return resolved_employee_id;';
begin
  if (select md5(replace(prosrc,chr(13),'')) from pg_proc where oid=f)<>'2496bab9a5df8b0a2d70f93721cad831'
      or strpos(def,anchor)=0 then
    raise exception 'Review changed employee identity authority before installing time limits.';
  end if;
  execute replace(def,anchor,$code$
    if exists(select from private.training_accounts t where t.employee_id=resolved_employee_id)
       and private.training_window_end(resolved_employee_id,auth.uid(),jwt_session_id) is null then
      return null;
    end if;
    return resolved_employee_id;$code$);
end $guard$;

-- Bind the duration before provider work. The existing verified preparation
-- owns validation, recovery, payroll exclusion, role and username checks.
create function public.admin_prepare_timed_training_account(
  target_request_id uuid,target_first_name text,target_last_name text,target_username text,
  target_role public.app_role,target_employment_type public.employment_type,target_time_zone text,
  target_access_role_ids uuid[],target_activation_hours integer
) returns jsonb language plpgsql security definer set search_path='' as $$
declare receipt jsonb;
begin
  if target_activation_hours is null or target_activation_hours not between 1 and 168 then
    raise check_violation using message='Choose between 1 and 168 hours.';
  end if;
  receipt:=public.admin_prepare_training_account(target_request_id,target_first_name,target_last_name,
    target_username,target_role,target_employment_type,target_time_zone,target_access_role_ids);
  update private.training_account_setups set activation_hours=target_activation_hours
    where request_id=(receipt->>'requestId')::uuid and actor_auth_user_id=auth.uid()
      and activation_hours is null and finished_at is null;
  if not exists(select from private.training_account_setups
     where request_id=(receipt->>'requestId')::uuid and actor_auth_user_id=auth.uid()
       and coalesce(activation_hours,12)=target_activation_hours) then
    raise unique_violation using message='Resume with the original access period.';
  end if;
  return receipt;
end $$;
revoke all on function public.admin_prepare_timed_training_account(uuid,text,text,text,public.app_role,public.employment_type,text,uuid[],integer) from public,anon,authenticated,service_role;
grant execute on function public.admin_prepare_timed_training_account(uuid,text,text,text,public.app_role,public.employment_type,text,uuid[],integer) to authenticated;

-- Serialize the fleet snapshot with provisioning so a stale confirmation
-- cannot close a newly created account. No employment or notification writes.
create function private.record_training_window(actor uuid,login uuid,request uuid,subject uuid,
  event text,duration integer,targets uuid[],deadline timestamptz)
returns void language plpgsql security invoker set search_path='' as $$
begin
  insert into private.training_access_events(request_id,actor_id,target_id,action,hours,affected)
    values(request,actor,subject,event,duration,targets);
  insert into private.audit_events(auth_user_id,employee_id,request_id,schema_name,table_name,operation,row_id,new_record)
    values(login,actor,request::text,'private','training_access_windows',
      case event when 'activate' then 'TEST_ACCOUNT_ACTIVATED' when 'extend' then 'TEST_ACCOUNT_EXTENDED'
        when 'deactivate' then 'TEST_ACCOUNT_DEACTIVATED' else 'TEST_ACCOUNTS_DEACTIVATED' end,
      coalesce(subject::text,request::text),
      jsonb_build_object('hours',duration,'end',deadline,'count',cardinality(targets)));
end $$;
revoke all on function private.record_training_window(uuid,uuid,uuid,uuid,text,integer,uuid[],timestamptz) from public,anon,authenticated,service_role;

create function private.open_new_training_window()
returns trigger language plpgsql security definer set search_path='' as $$
declare opened timestamptz; deadline timestamptz; duration integer:=coalesce(new.activation_hours,12);
begin
  if not private.training_guard_eligible(new.employee_id) then
    raise insufficient_privilege using message='Only Guard Test Accounts can be activated.';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('sygshift.training.windows',0));
  opened:=clock_timestamp();
  deadline:=opened+make_interval(hours=>duration);
  insert into private.training_access_windows(employee_id,auth_user_id,opened_at,ends_at)
    values(new.employee_id,new.auth_user_id,opened,deadline);
  perform private.record_training_window(new.actor_id,new.actor_auth_user_id,new.request_id,
    new.employee_id,'activate',duration,array[new.employee_id],deadline);
  return new;
end $$;
revoke all on function private.open_new_training_window() from public,anon,authenticated,service_role;
create trigger start_finished_training_access after update of finished_at on private.training_account_setups
  for each row when (old.finished_at is null and new.finished_at is not null)
  execute function private.open_new_training_window();

create function private.training_window_status(at_time timestamptz,focus_employee uuid default null)
returns table(employee_id uuid,login_id uuid,state text,expires_at timestamptz,guard_eligible boolean)
language sql stable security invoker set search_path='' as $$
  with data as materialized (
    select t.employee_id,a.auth_user_id,w.ends_at,w.closed_at,
      private.training_guard_eligible(t.employee_id) as guard_eligible,
      (e.status='active' and a.disabled_at is null and a.activated_at is not null
        and a.current_emergency_revocation_id is null and a.auth_user_id is not null
        and u.deleted_at is null and u.id is not null and (u.banned_until is null or u.banned_until<=at_time)
        and (s.request_id is null or (s.finished_at is not null and s.auth_user_id=a.auth_user_id))
        and not exists(select from private.emergency_access_authority x where x.employee_id=e.id and x.access_state<>'active')) as eligible
    from private.training_accounts t join public.employees e on e.id=t.employee_id
    left join private.employee_accounts a on a.employee_id=t.employee_id
    left join auth.users u on u.id=a.auth_user_id
    left join private.training_account_setups s on s.employee_id=t.employee_id
    left join private.training_access_windows w on w.employee_id=t.employee_id and w.auth_user_id=a.auth_user_id
    where focus_employee is null or t.employee_id=focus_employee
  )
  select d.employee_id,d.auth_user_id,
    case when not d.guard_eligible or d.eligible is not true then 'blocked' when d.ends_at is null or d.closed_at is not null then 'inactive'
      when d.ends_at<=at_time then 'expired' else 'active' end,
    case when d.eligible and d.guard_eligible and d.closed_at is null then d.ends_at end,d.guard_eligible
  from data d
$$;
revoke all on function private.training_window_status(timestamptz,uuid) from public,anon,authenticated,service_role;

create function public.admin_training_access(
  target_action text,target_employee_id uuid,target_hours integer,target_revision bigint,target_request_id uuid
) returns jsonb language plpgsql volatile security definer set search_path='' as $$
declare
  actor uuid:=private.current_employee_id(); login uuid:=auth.uid(); at_time timestamptz;
  affected uuid[]; selected record; deadline timestamptz; revision bigint; roster jsonb;
  prior private.training_access_events;
begin
  if public.has_mfa() is not true or private.training_setup_actor_allowed(actor,login,false) is not true then
    raise insufficient_privilege using message='A verified System Admin is required.';
  end if;
  if target_action is null or target_action not in ('list','activate','extend','deactivate','deactivate_all')
     or (target_action='list')<>(target_request_id is null)
     or (target_action='list')<>(target_revision is null)
     or (target_action in ('list','deactivate_all'))<>(target_employee_id is null)
     or (target_action in ('activate','extend'))<>(target_hours is not null)
     or target_hours not between 1 and 168 then
    raise check_violation using message='Invalid access request.';
  end if;
  if target_action in ('activate','extend')
     and private.training_setup_actor_allowed(actor,login,true) is not true then
    raise insufficient_privilege using message='Role management is required to open test access.';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('sygshift.training.windows',0));
  at_time:=clock_timestamp();
  select coalesce(max(e.revision),0) into revision from private.training_access_events e;
  select * into prior from private.training_access_events e where e.request_id=target_request_id;
  if found then
    if prior.actor_id<>actor or prior.action<>target_action or prior.target_id is distinct from target_employee_id
       or prior.hours is distinct from target_hours or prior.revision<>revision then
      raise sqlstate 'PT409' using message='Refresh test accounts.';
    end if;
  elsif target_action<>'list' then
    if revision<>target_revision then raise sqlstate 'PT409' using message='Refresh test accounts.'; end if;
    if target_action='deactivate_all' then
      with closed as (update private.training_access_windows set closed_at=at_time
        where closed_at is null and ends_at>at_time returning employee_id)
      select coalesce(array_agg(employee_id),'{}') into affected from closed;
    else
      select * into selected from private.training_window_status(at_time,target_employee_id);
      if not found or (target_action='deactivate' and not exists(
           select from private.training_access_windows where employee_id=target_employee_id
             and closed_at is null and ends_at>at_time))
         or (target_action<>'deactivate' and
           (selected.state='blocked' or (target_action='activate')=(selected.state='active'))) then
        raise sqlstate 'PT409' using message='Test Account is not eligible for that change.';
      end if;
      affected:=array[target_employee_id];
      if target_action='activate' then
        deadline:=at_time+make_interval(hours=>target_hours);
        insert into private.training_access_windows(employee_id,auth_user_id,opened_at,ends_at)
          values(target_employee_id,selected.login_id,at_time,deadline)
          on conflict(employee_id) do update set auth_user_id=excluded.auth_user_id,
            opened_at=excluded.opened_at,ends_at=excluded.ends_at,closed_at=null;
      elsif target_action='extend' then
        deadline:=selected.expires_at+make_interval(hours=>target_hours);
        if deadline>at_time+interval '168 hours' then raise check_violation using message='Maximum 168 hours remaining.'; end if;
        update private.training_access_windows set ends_at=deadline where employee_id=target_employee_id;
      else
        update private.training_access_windows set closed_at=at_time where employee_id=target_employee_id;
      end if;
    end if;
    perform private.record_training_window(actor,login,target_request_id,target_employee_id,
      target_action,target_hours,affected,deadline);
    select max(e.revision) into revision from private.training_access_events e;
  end if;
  select coalesce(jsonb_agg(jsonb_build_object('employeeId',s.employee_id,'state',s.state,
    'expiresAt',s.expires_at,'guardEligible',s.guard_eligible) order by s.employee_id),'[]'::jsonb)
    into roster from private.training_window_status(at_time) s;
  return jsonb_build_object('ok',true,'revision',revision,'serverTime',at_time,'accounts',roster);
end $$;
revoke all on function public.admin_training_access(text,uuid,integer,bigint,uuid) from public,anon,authenticated,service_role;
grant execute on function public.admin_training_access(text,uuid,integer,bigint,uuid) to authenticated;
notify pgrst,'reload schema';
commit;
