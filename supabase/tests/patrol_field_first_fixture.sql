-- Extend only the local evidence fixture after testing historical behavior.
alter table public.employees add role text default 'guard';
alter table public.patrol_hits add invalidated_at timestamptz,
  alter latitude type numeric(9,6), alter longitude type numeric(9,6), alter accuracy_meters type numeric(8,2);
alter table public.shifts add primary key (id);
update public.patrol_route_stops set site_id=gen_random_uuid(),latitude=10,longitude=20;
create table public.employee_access_roles(employee_id uuid, role_id uuid);
create table public.access_roles(id uuid, active boolean, code text);
create table private.training_accounts(employee_id uuid);
create table private.employee_supervisor_assignments(employee_id uuid, supervisor_employee_id uuid, assigned_at timestamptz);
set local qa.actor='10000000-0000-4000-8000-000000000001';
set local qa.review='false';
set local qa.mfa='true';
set local qa.training='false';
create or replace function private.current_employee_id() returns uuid language sql as $$select current_setting('qa.actor')::uuid$$;
create or replace function public.has_effective_permission(text) returns boolean language sql
  as $$select $1 in ('patrol.self.view','patrol.hits.complete','patrol.hits.extra') or current_setting('qa.review')::boolean$$;
create function public.has_mfa() returns boolean language sql as $$select current_setting('qa.mfa')::boolean$$;
create function private.training_site_visible_v1(uuid) returns boolean language sql as $$select current_setting('qa.training')::boolean$$;
