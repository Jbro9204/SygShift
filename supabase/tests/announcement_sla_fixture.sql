-- Disposable loopback cluster only. A pre-existing application schema must fail here.
create schema private;
create role authenticated;
create role anon;
create role service_role;
create type public.app_role as enum ('guard');
create table public.employees (id uuid primary key default gen_random_uuid(), name text, active boolean default true);
insert into public.employees(name, active) values ('Test McTester', true), ('Test Reviewer', true), ('Inactive', false);
create function private.current_employee_id() returns uuid language sql as $$
  select id from public.employees where name='Test McTester'
$$;
create function public.has_effective_permission(text) returns boolean language sql as $$ select true $$;
create function public.has_mfa() returns boolean language sql as $$ select true $$;
create table public.announcement_templates (
  template_key text primary key, is_active boolean, recipient_roles public.app_role[]
);
insert into public.announcement_templates values ('fixture', true, array['guard'::public.app_role]);
create table public.announcement_work_items (
  id uuid primary key default gen_random_uuid(), template_key text, template_fields jsonb, status text,
  scheduled_for timestamptz, expires_at timestamptz, acknowledgment_required boolean,
  acknowledgment_due_at timestamptz, audience_mode text, audience_roles public.app_role[],
  audience_post_ids uuid[], delivery_channels text[], created_by uuid, updated_by uuid,
  updated_at timestamptz default clock_timestamp(), last_error text, published_announcement_id uuid
);
create function private.template_requires_armed(public.announcement_templates, jsonb) returns boolean language sql as $$ select false $$;
create function private.communication_recipient_count(text, public.app_role[], uuid[], boolean) returns integer language sql as $$ select 1 $$;
create function private.validate_template_fields(public.announcement_templates, jsonb) returns void language sql as $$ select $$;

create table public.support_tickets (
  id uuid primary key default gen_random_uuid(), ticket_number bigint generated always as identity,
  status text default 'new', priority text default 'urgent', route_permission text default 'test',
  assigned_to uuid references public.employees(id), created_at timestamptz, first_response_at timestamptz
);
create function private.support_employee_can_view(uuid, public.support_tickets) returns boolean language sql as $$
  select exists (select from public.employees where id=$1 and active)
$$;
create function private.support_notification_recipients(text) returns table(employee_id uuid) language sql as $$
  select id from public.employees where $1='test'
$$;
create function private.queue_employee_push() returns trigger language plpgsql as $$
begin
  raise exception 'Unexpected device notification';
end
$$;
insert into public.support_tickets(created_at) values (now()-interval '30 days');
