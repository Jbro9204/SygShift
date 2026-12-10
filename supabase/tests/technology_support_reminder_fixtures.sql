alter table public.employee_notifications
  add column id uuid not null default gen_random_uuid(),
  add column campaign_id uuid,
  add column sender_employee_id uuid references public.employees(id) on delete restrict,
  add column source_id uuid,
  add column source_key text,
  add column title text,
  add column body text,
  add column priority text not null default 'routine',
  add column requires_acknowledgement boolean not null default false,
  add column action_required boolean not null default false,
  add column action_path text,
  add column action_label text,
  add column expires_at timestamptz,
  add column acknowledged_at timestamptz,
  add column created_at timestamptz not null default clock_timestamp(),
  add primary key (id),
  add unique (source_key);

create table private.employee_push_delivery_fixture (
  notification_id uuid primary key references public.employee_notifications(id) on delete restrict
);

create function private.queue_employee_push()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into private.employee_push_delivery_fixture(notification_id) values (new.id);
  return new;
end
$$;

create trigger employee_notification_push
after insert on public.employee_notifications
for each row execute function private.queue_employee_push();

create temporary table technology_support_reminder_checks (
  name text,
  passed boolean not null
);

create function pg_temp.check_technology_support_reminder(name text, result boolean)
returns void
language sql
as $$
  insert into technology_support_reminder_checks values (name, coalesce(result, false))
$$;
