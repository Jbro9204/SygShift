alter table public.permission_catalog
  add column category text,
  add column name text,
  add column description text,
  add column risk_level text,
  add column requires_mfa boolean,
  add column locked boolean,
  add column active boolean;

create table public.access_role_permissions (role_id uuid, permission_code text);
create table public.employee_permission_overrides (employee_id uuid, permission_code text);
create table auth.users (id uuid primary key, deleted_at timestamptz, banned_until timestamptz);
create table private.emergency_access_authority (employee_id uuid primary key, access_state text);
create table private.password_change_requirements (employee_id uuid, status text, starts_at timestamptz);
alter table private.employee_accounts
  add column auth_user_id uuid references auth.users(id) on delete restrict,
  add column must_change_password boolean not null default false;

insert into public.employees
select '10000000-0000-4000-8000-000000000012', null, 'Senior', 'Sample', role, status, permissions
from public.employees where id = '10000000-0000-4000-8000-000000000011';
insert into public.employees
select '10000000-0000-4000-8000-000000000013', null, 'Other', 'Tech Two', role, status, permissions
from public.employees where id = '10000000-0000-4000-8000-000000000011';
insert into private.employee_accounts (employee_id) values
  ('10000000-0000-4000-8000-000000000012'), ('10000000-0000-4000-8000-000000000013');
insert into auth.users(id) select id from public.employees;
update private.employee_accounts set auth_user_id = employee_id;
