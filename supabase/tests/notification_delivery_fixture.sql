-- Synthetic tables used by the original employee inbox, dispatcher and report.
alter table public.employees add column employment_type text;
alter table public.shifts add column starts_at timestamptz, add column is_open boolean, add column notes text;
alter table public.schedules add column status text;
alter table public.shift_requests add column status text;
create table public.sites(active boolean);
create table public.posts(active boolean);
create table public.time_event_corrections(approved_at timestamptz,declined_at timestamptz);
create table private.payroll_export_batches(id uuid);
create table private.shift_coverage_notification_waves(id uuid);
alter table public.employee_notifications add column title text, add column body text,
  add column priority text, add column requires_acknowledgement boolean,
  add column action_required boolean, add column read_at timestamptz,
  add column acknowledged_at timestamptz, add column created_at timestamptz default now(),
  add column action_path text, add column action_label text, add column sender_employee_id uuid;
create or replace function private.current_employee_id() returns uuid language sql stable as
  $$select '12000000-0000-4000-8000-000000000001'::uuid$$;
create function public.current_app_role() returns text language sql stable as $$select 'admin'::text$$;
create function public.get_my_notification_badge() returns jsonb language sql stable as $$select '{}'::jsonb$$;
create function public.has_mfa() returns boolean language sql stable as $$select current_setting('test.mfa',true)='yes'$$;
create function public.has_effective_permission(text) returns boolean language sql stable as $$select current_setting('test.permission',true)='yes'$$;
create temp table delivery_before as table private.notification_outbox;
