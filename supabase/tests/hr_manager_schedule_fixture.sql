-- Extends the disposable Scheduler fixture after the shift coverage assertions.
do $$ begin
  if current_database() <> 'sygshift_scheduler_fixture' then raise exception 'Disposable test database required.'; end if;
end $$;
create table public.access_roles(id uuid primary key default gen_random_uuid(), code text unique,
  active boolean default true, mfa_required boolean default true, protected boolean default true,
  system_role boolean default false, base_app_role text);
create table public.permission_catalog(code text primary key, active boolean default true, requires_mfa boolean default true);
create table public.access_role_permissions(role_id uuid references public.access_roles(id),
  permission_code text references public.permission_catalog(code), enabled boolean, primary key(role_id,permission_code));
create table public.employee_access_roles(employee_id uuid, role_id uuid);
create table public.employee_permission_overrides(employee_id uuid, permission_code text, effect text, active boolean);
alter table private.employee_accounts add column must_change_password boolean default false;
create function auth.jwt() returns jsonb language sql stable as $$ select current_setting('request.jwt.claims',true)::jsonb $$;
create function private.employee_required_action_checkpoint_enrolled(uuid) returns boolean language sql as $$ select false $$;
create function private.employee_has_blocking_required_actions(uuid) returns boolean language sql as $$ select false $$;
create function private.employee_requires_mfa(uuid) returns boolean language sql as $$ select true $$;
create function private.password_change_session_requirement(uuid,uuid) returns jsonb language sql as $$ select '{}'::jsonb $$;

insert into public.access_roles(code) values ('human_resources'),('human_resources_employee');
insert into public.permission_catalog(code) values ('schedule.manage'),('schedule.publish'),
  ('requests.manage'),('requests.view'),('apps.sygshift.access'),('schedule.view');
insert into public.access_role_permissions(role_id,permission_code,enabled)
  select r.id, p.code, true from public.access_roles r cross join public.permission_catalog p
  where p.code not in ('schedule.manage','schedule.publish');
