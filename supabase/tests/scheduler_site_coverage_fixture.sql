-- Isolated PostgreSQL only. Run inside one uncommitted test transaction.
-- tools/scheduler-site-coverage-postgres-regression.mjs loads the production
-- time, leave, credential, availability and scheduling functions after this file.
do $$ begin
  if current_database()<>'sygshift_scheduler_fixture' then raise exception 'Disposable test database required.'; end if;
end $$;

create role anon;
create role authenticated;
create role service_role;
create schema auth;
create schema private;
revoke all on schema private from public,anon,authenticated;
create table auth.users(id uuid primary key,email text);
create table public.maintenance_windows(id uuid primary key default gen_random_uuid(),release_kind text,
  access_mode text,title text,message text,feature_codes text[],starts_at timestamptz,ends_at timestamptz,
  status text default 'scheduled',created_by uuid,updated_by uuid);
-- The urgent attendance-only exception must never run for these features.
create function private.employee_urgent_maintenance_write_allowed(text,text,text,jsonb,jsonb)
returns boolean language plpgsql as $$
begin
  raise exception 'Unexpected urgent attendance exemption in coverage controls.';
end
$$;
create table private.employee_accounts(employee_id uuid primary key,auth_user_id uuid,disabled_at timestamptz,activated_at timestamptz);
create table private.audit_events(auth_user_id uuid,employee_id uuid,schema_name text,table_name text,
  operation text,row_id text,old_record jsonb,new_record jsonb);
create table private.payroll_rules(id boolean primary key,time_zone text,week_starts_on int,
  payroll_week_start_time time,daily_overtime_minutes int,weekly_overtime_minutes int);
insert into private.payroll_rules values(true,'America/Denver',0,'00:00',720,2400);
create table public.employees(id uuid primary key,first_name text,last_name text,role text,
  time_zone text default 'America/Denver',status text default 'active');
create table public.sites(id uuid primary key,name text,code text,active boolean default true,
  time_zone text default 'America/Denver',supports_dispatch_phone_duty boolean default false);
create table public.posts(id uuid primary key,site_id uuid,name text,requires_armed boolean,active boolean default true);
create table public.events(id uuid primary key,site_id uuid,name text,location_name text);
create table public.schedules(id uuid primary key,week_starts_on date,revision integer,status text,created_by uuid,
  previous_revision_id uuid,published_at timestamptz,published_by uuid);
create table public.shifts(id uuid primary key,schedule_id uuid,post_id uuid,event_id uuid,starts_at timestamptz,
  ends_at timestamptz,canceled_at timestamptz,time_zone text default 'America/Denver',requires_armed boolean default false,
  work_type text default 'post',assignment_type text default 'standard',headcount_required int default 1,is_open boolean,
  is_overtime boolean,payroll_category text,created_by uuid);
create table public.shift_assignments(id uuid primary key default gen_random_uuid(),employee_id uuid,shift_id uuid,
  status text,assigned_by uuid,canceled_at timestamptz);
create table public.schedule_assignment_overrides(shift_id uuid,employee_id uuid,override_kind text,note text,created_by uuid);
create table public.time_off_requests(id uuid default gen_random_uuid(),employee_id uuid,status text,
  starts_on date,ends_on date,partial_day_start time,partial_day_end time,submission_snapshot jsonb,decided_by uuid,decided_at timestamptz);
create table private.time_off_request_early_returns(request_id uuid,original_window tstzrange,retained_window tstzrange);
create table public.employee_availability(id uuid default gen_random_uuid(),employee_id uuid,approval_status text,
  starts_on date,ends_on date,availability_status text default 'unavailable',
  day_of_week int,start_time time,end_time time,created_at timestamptz default now());
create type public.credential_kind as enum ('armed_guard','guard_license');
create table public.employee_credentials(employee_id uuid,kind public.credential_kind,status text,valid_from date,expires_on date,credential_number text);
create function auth.uid() returns uuid language sql stable as $$
  select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid
$$;
create function private.current_employee_id() returns uuid language sql stable as $$
  select a.employee_id from private.employee_accounts a where a.auth_user_id=auth.uid() and a.disabled_at is null
$$;
create function public.has_mfa() returns boolean language sql stable as $$
  select current_setting('request.jwt.claims',true)::jsonb->>'aal'='aal2'
$$;
create function public.has_effective_permission(text) returns boolean language sql stable as $$
  select e.role='admin' and not ($1 in ('directory.view','licensing.view')
    and coalesce(current_setting('fixture.roster_only',true),'')='yes')
  from public.employees e where e.id=private.current_employee_id()
$$;
create function public.has_any_effective_permission(text[]) returns boolean language sql stable as $$
  select bool_or(public.has_effective_permission(p)) from unnest($1) p
$$;
