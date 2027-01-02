-- Synthetic only. The native runner starts a fresh loopback database.
create domain public.app_role as text;
create function private.current_employee_id() returns uuid language sql stable as $$select public.current_employee_id()$$;
create function public.current_app_role() returns public.app_role language sql stable as $$select role from public.employees where id=public.current_employee_id()$$;
alter table public.employees add column employee_number text;
alter table public.shifts add column post_id uuid, add column event_id uuid, add column time_zone text default 'America/Denver';
alter table public.shift_assignments add column canceled_at timestamptz;
create table public.posts(id uuid primary key, name text, site_id uuid);
create table public.sites(id uuid primary key, name text);
create table public.events(id uuid primary key, name text, location_name text);
create table public.shift_requests(id uuid primary key, employee_id uuid, shift_id uuid, status text, employee_note text, decision_note text, created_at timestamptz);
create table public.call_off_reports(id uuid primary key default gen_random_uuid(), employee_id uuid, shift_id uuid not null, reason text,
  reported_at timestamptz default now(), acknowledged_at timestamptz, announcement_id uuid, resolved_at timestamptz, canceled_at timestamptz,
  duplicate_of_call_off_report_id uuid, replacement_needed boolean default true);
create function private.sample(i int) returns uuid language sql immutable as $$select md5(i::text)::uuid$$;
insert into public.schedules
select private.sample(i),case when i in (25,88) or i>88 then 'published' else (array['archived','superseded','draft'])[1+i%3] end
from generate_series(1,94) i;
insert into public.shifts(id,schedule_id,starts_at,ends_at,canceled_at)
select private.sample(i),private.sample(i), t, t+interval '8 hours',case when i=90 then now() end
from generate_series(1,94) i cross join lateral (
 select now()+case when i<=25 then interval '1 day' when i<=88 then interval '8 days'
 when i=89 then interval '-2 hours' when i=92 then interval '-490 minutes'
 when i=94 then interval '1 day' else interval '4 days' end t
) q;
insert into public.shift_assignments(id,shift_id,employee_id,status,canceled_at)
select private.sample(i+100),private.sample(i),
  case when i=93 then '10000000-0000-4000-8000-000000000003' else '10000000-0000-4000-8000-000000000002' end::uuid,
  case when i=88 then 'confirmed' else 'assigned' end, case when i=91 then now() end
from generate_series(1,94) i;
insert into public.call_off_reports(employee_id,shift_id,reason) values ('10000000-0000-4000-8000-000000000002',private.sample(92),'Recent history');
