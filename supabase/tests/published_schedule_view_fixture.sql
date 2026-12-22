-- Disposable native PostgreSQL cluster only. Access checks use the production
-- permission functions with a deterministic synthetic identity and grants.
create role anon;
create role authenticated;
create role service_role;
create schema private;
revoke all on schema private from public, anon, authenticated;

create function private.current_employee_id() returns uuid language sql stable as $$
  select nullif(current_setting('fixture.employee', true), '')::uuid
$$;
create function public.get_effective_permissions() returns text[] language sql stable as $$
  select string_to_array(current_setting('fixture.permissions', true), ',')
$$;

create type public.schedule_status as enum ('draft', 'published', 'superseded', 'archived');
create table public.schedules (
  id uuid primary key, week_starts_on date, revision integer, status public.schedule_status,
  published_at timestamptz, updated_at timestamptz default now()
);
create table public.shifts (
  id uuid primary key, schedule_id uuid, post_id uuid, event_id uuid, coverage_source_shift_id uuid,
  starts_at timestamptz, ends_at timestamptz, canceled_at timestamptz, time_zone text default 'America/Denver',
  time_zone_source text default 'site', time_zone_employee_id uuid, headcount_required integer default 1,
  requires_armed boolean default false, is_open boolean default false, is_overtime boolean default false,
  notes text, assignment_type text default 'standard', work_type text default 'post', payroll_category text default 'regular',
  created_at timestamptz default now(), updated_at timestamptz default now()
);
create table public.shift_assignments (id uuid primary key, shift_id uuid, employee_id uuid, status text, canceled_at timestamptz);
create table public.shift_coverage_cases (
  id uuid primary key, source_shift_id uuid, absent_employee_id uuid, replacement_employee_id uuid, status text, updated_at timestamptz
);
create table public.employees (id uuid primary key, first_name text, last_name text, preferred_name text, employee_number text);
create table public.schedule_assignment_overrides (shift_id uuid, employee_id uuid, override_kind text, note text, created_at timestamptz);
create table public.posts (id uuid primary key, name text, site_id uuid);
create table public.sites (id uuid primary key, name text, code text, supports_dispatch_phone_duty boolean);
create table public.events (id uuid primary key, name text, location_name text, site_id uuid);

create function public.test_id(i integer) returns uuid language sql immutable as $$
  select ('20000000-0000-4000-8000-' || lpad(i::text, 12, '0'))::uuid
$$;

insert into public.employees values
  (test_id(1), 'A', 'Viewer', null, '01'),
  (test_id(2), 'B', 'Other', 'Bea', '02'),
  (test_id(3), 'C', 'Manager', null, '03');
insert into public.sites values (test_id(4), 'Dispatch', 'DSP', true);
insert into public.posts values (test_id(5), 'Phone', test_id(4));
insert into public.events values (test_id(6), 'Event', 'Depot', test_id(4));

insert into public.schedules(id, week_starts_on, revision, status, published_at) values
  (test_id(10), '2099-11-01', 1, 'superseded', now() - interval '3 days'),
  (test_id(11), '2099-11-01', 2, 'published', now() - interval '2 days'),
  (test_id(12), '2099-11-01', 3, 'draft', null),
  (test_id(13), '2099-11-08', 1, 'draft', null),
  (test_id(14), '2099-11-15', 1, 'archived', now()),
  (test_id(15), '2099-10-25', 1, 'published', now() - interval '2 weeks');

-- Equivalent occurrences across prior, current and working revisions.
insert into public.shifts(id, schedule_id, post_id, starts_at, ends_at, notes, work_type, payroll_category,
  headcount_required, time_zone_source, time_zone_employee_id)
select test_id(i + 10), test_id(i), test_id(5), '2099-11-01 08:00Z', '2099-11-01 16:00Z',
  case when i = 11 then 'Published' else 'Not visible' end,
  case when i = 11 then 'training' else 'post' end, case when i = 11 then 'ep' else 'regular' end,
  2, 'employee', test_id(2)
from generate_series(10, 12) i;

insert into public.shifts(id, schedule_id, event_id, starts_at, ends_at, assignment_type,
  coverage_source_shift_id, canceled_at, is_open) values
  (test_id(23), test_id(11), test_id(6), '2099-11-02 08:00Z', '2099-11-02 16:00Z', 'dispatch_phone_duty', null, null, false),
  (test_id(24), test_id(11), test_id(6), '2099-11-03 08:00Z', '2099-11-03 16:00Z', 'standard', null, now(), false),
  (test_id(25), test_id(11), test_id(6), '2099-11-04 08:00Z', '2099-11-04 16:00Z', 'standard', test_id(20), null, false),
  (test_id(26), test_id(11), test_id(6), '2099-11-05 08:00Z', '2099-11-05 16:00Z', 'standard', null, null, true);

insert into public.shift_assignments values
  (test_id(30), test_id(21), test_id(1), 'confirmed', null),
  (test_id(31), test_id(21), test_id(2), 'assigned', null),
  (test_id(32), test_id(22), test_id(1), 'assigned', null),
  (test_id(33), test_id(23), test_id(2), 'completed', null),
  (test_id(34), test_id(23), test_id(1), 'canceled', now()),
  (test_id(35), test_id(24), test_id(1), 'assigned', null);
insert into public.schedule_assignment_overrides values
  (test_id(21), test_id(2), 'availability', 'Approved for test', now());
insert into public.shift_coverage_cases values
  (test_id(40), test_id(20), test_id(2), null, 'closed', now() - interval '1 day'),
  (test_id(41), test_id(22), test_id(1), test_id(2), 'assigned', now()),
  (test_id(42), test_id(21), test_id(1), test_id(2), 'canceled', now());
