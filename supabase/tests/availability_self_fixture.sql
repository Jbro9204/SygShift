-- Disposable PostgreSQL only; no external endpoints or delivery workers.
create role authenticated;
create role anon;
create schema private;
create type public.request_status as enum ('pending','approved','declined','withdrawn','canceled');
create type public.app_role as enum ('guard','supervisor','admin','dispatcher','scheduler','recruiting_licensing');
create table public.employees (id uuid primary key, role public.app_role, status text default 'active',
  first_name text default 'Test', preferred_name text, last_name text default 'Fixture', employment_type text default 'hourly');
insert into public.employees (id,role) values
  ('11111111-1111-4111-8111-111111111111','guard'),
  ('22222222-2222-4222-8222-222222222222','guard'),
  ('33333333-3333-4333-8333-333333333333','admin');

create table private.training_accounts (employee_id uuid primary key);
insert into private.training_accounts values ('22222222-2222-4222-8222-222222222222');
create function private.current_employee_id() returns uuid language sql stable as $$
  select id from public.employees where id=nullif(current_setting('fixture.actor',true),'')::uuid and status='active'
$$;
create function public.current_employee_id() returns uuid language sql stable as $$select private.current_employee_id()$$;
create function public.current_app_role() returns public.app_role language sql stable as $$
  select role from public.employees where id=private.current_employee_id()
$$;
create function public.has_mfa() returns boolean language sql stable as $$
  select coalesce(current_setting('fixture.mfa',true)='on',false)
$$;
create function public.has_effective_permission(text) returns boolean language sql stable as $$
  select $1='availability.manage' and public.current_app_role()='admin' and public.has_mfa()
$$;
create function public.has_valid_credential(uuid,text,date) returns boolean language sql as $$select false$$;
create function private.set_updated_at() returns trigger language plpgsql as $$
begin new.updated_at := clock_timestamp(); return new; end $$;

-- Synthetic capture sinks for existing audit and notification routes.
create table private.fixture_audit (request_id uuid, operation text);
create table private.fixture_deliveries (request_id uuid, kind text);
create function private.write_audit_event() returns trigger language plpgsql as $$
begin insert into private.fixture_audit values (new.id,tg_op); return new; end $$;
create function private.resolve_workflow_notifications(text,uuid) returns void language sql as $$select$$;
create function private.notify_authorized_workflow_reviewers(text,uuid,uuid,text[],uuid,text,text,text,text,text,boolean,uuid)
returns void language sql as $$insert into private.fixture_deliveries values ($2,'review')$$;
create function private.notify_workflow_status(uuid,text,uuid,text,text,text,text,text,uuid)
returns void language sql as $$insert into private.fixture_deliveries values ($3,'status')$$;
