create schema auth;
create schema private;
create role anon;
create role authenticated;
create role service_role;
create function auth.role() returns text language sql as $$select current_setting('fixture.role')$$;
create function private.employee_effective_permissions(uuid) returns text[] language sql as $$select string_to_array(current_setting('fixture.permission'), ',')$$;
set local fixture.role = 'service_role';
set local fixture.permission = 'patrol.evidence.upload';

create table public.employees(id uuid primary key);
create table public.patrol_assignments(id uuid primary key, employee_id uuid, status text);
create table public.patrol_route_stops(id uuid primary key, allow_photos boolean, allow_videos boolean, standard_video_limit_seconds integer, incident_video_limit_seconds integer);
create table public.patrol_hits(id uuid primary key, assignment_id uuid, stop_id uuid, outcome text, submitted_by uuid, status text);
create table private.audit_events(employee_id uuid, request_id text, schema_name text, table_name text, operation text, row_id text, new_record jsonb);
insert into public.employees values ('10000000-0000-4000-8000-000000000001');
insert into public.patrol_assignments select gen_random_uuid(), id, 'active' from public.employees;
insert into public.patrol_route_stops values (gen_random_uuid(), true, true, 180, 900);
insert into public.patrol_hits
select gen_random_uuid(), a.id, s.id, 'secure', a.employee_id, 'draft'
from public.patrol_assignments a cross join public.patrol_route_stops s cross join generate_series(1,2);
alter table public.patrol_hits add client_recorded_at timestamptz default '2026-12-28T17:42:00Z',
  add location_status text default 'verified', add latitude numeric default 10, add longitude numeric default 20,
  add accuracy_meters numeric default 15;

create function private.current_employee_id() returns uuid language sql as $$select id from public.employees$$;
create function auth.uid() returns uuid language sql as $$select private.current_employee_id()$$;
create function private.patrol_can_manage() returns boolean language sql as $$select false$$;
create function public.has_effective_permission(text) returns boolean language sql as $$select $1 in ('patrol.hits.complete','patrol.hits.extra')$$;
create function private.patrol_assignment_needs_schedule_review_v1(uuid) returns boolean language sql as $$select false$$;
create function private.patrol_note_is_meaningful(text) returns boolean language sql as $$select length($1) >= 20$$;
alter table private.audit_events add auth_user_id uuid;
alter table public.patrol_assignments add route_version_id uuid default gen_random_uuid();
alter table public.patrol_assignments add shift_id uuid default gen_random_uuid();
create function public.get_timekeeping_dashboard(date) returns jsonb language sql as
  $$select current_setting('fixture.duty',true)::jsonb$$;
alter table public.patrol_route_stops add route_version_id uuid, add latitude numeric default 10, add longitude numeric default 20,
  add geofence_radius_meters numeric default 99, add require_evidence boolean default true;
update public.patrol_route_stops set route_version_id = (select route_version_id from public.patrol_assignments);
alter table public.patrol_hits alter id set default gen_random_uuid(), alter status set default 'draft',
  add classification text default 'extra', add note text, add extra_reason text, add obligation_id uuid, add makeup_assignment_id uuid,
  add idempotency_key uuid default gen_random_uuid(), add submitted_at timestamptz, add updated_at timestamptz,
  add unique (submitted_by, idempotency_key);
create table public.patrol_makeup_assignments(id uuid, obligation_id uuid, assigned_patrol_assignment_id uuid, assigned_to uuid, status text);
alter table public.patrol_makeup_assignments add completed_hit_id uuid, add completed_at timestamptz;
alter table public.patrol_route_stops add sequence_number integer default 1;
create table public.patrol_stop_requirements(id uuid primary key, minimum_spacing_minutes integer, sequence_required boolean);
create table public.patrol_hit_obligations(id uuid primary key, requirement_id uuid, stop_id uuid, assignment_id uuid, status text, completed_hit_id uuid, reconciled_at timestamptz);
insert into public.patrol_stop_requirements values(gen_random_uuid(), 20, true);
insert into public.patrol_hit_obligations
  select gen_random_uuid(), r.id, s.id, a.id, 'due'
  from public.patrol_stop_requirements r cross join public.patrol_route_stops s cross join public.patrol_assignments a;
