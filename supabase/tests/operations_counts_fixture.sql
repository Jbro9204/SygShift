-- Extension to the isolated announcement/SLA fixture. Never run on a shared database.
create table private.training_accounts (employee_id uuid primary key references public.employees(id));
insert into private.training_accounts select private.current_employee_id();
alter table public.employees
  add column role text default 'guard',
  add column status text default 'active',
  add column employment_type text default 'hourly',
  add column preferred_name text,
  add column first_name text default 'Test',
  add column last_name text default 'Guard';
update public.employees set status='separated' where not active;
insert into public.employees(name,role,employment_type) values
  ('Test supervisor','supervisor','salary'), ('Test relief','guard','flex');
create table public.schedules (id uuid, status text, week_starts_on date, revision int);
create table public.shifts (id uuid, schedule_id uuid, is_open boolean, notes text, ends_at timestamptz, requires_armed boolean);
create table public.shift_assignments (id uuid, shift_id uuid, status text);
create table public.sites (active boolean);
create table public.posts (active boolean);
create table public.time_off_requests (status text);
create table public.shift_requests (status text);
create table public.call_off_reports (resolved_at timestamptz);
create table public.time_events (id uuid);
create table public.time_event_corrections (approved_at timestamptz, declined_at timestamptz);
create table private.payroll_export_batches (id uuid);
create table private.notification_outbox (delivered_at timestamptz, failed_at timestamptz);
create function public.is_actionable_schedule_review_note(text,timestamptz) returns boolean language sql as $$ select false $$;
create or replace function public.has_effective_permission(text) returns boolean language sql as $$
  select current_setting('fixture.staff',true) = 'yes'
$$;
create function public.current_app_role() returns text language sql as $$ select 'guard'::text $$;
alter table public.support_tickets
  add column subject text default 'QA support',
  add column category text default 'schedule',
  add column subcategory text default 'other',
  add column confidential boolean default false,
  add column submitted_by uuid default private.current_employee_id(),
  add column updated_at timestamptz default now();
create function private.support_can_manage(public.support_tickets) returns boolean language sql as $$
  select public.has_effective_permission('support.tickets.manage')
$$;
create function private.support_can_view(public.support_tickets) returns boolean language sql as $$
  select $1.submitted_by=private.current_employee_id() or private.support_can_manage($1)
$$;
insert into public.support_tickets (subject, created_at, priority, first_response_at, status) values
  ('Boundary overdue',now()-interval '4 hours','urgent',null,'new'),
  ('Boundary due',now()-interval '20 hours','high',null,'new'),
  ('Boundary answered',now()-interval '2 days','normal',now(),'in_progress'),
  ('Boundary resolved',now()-interval '2 days','normal',null,'resolved'),
  ('Boundary historical',now()-interval '30 days','normal',null,'new');
insert into public.support_tickets (subject,created_at,submitted_by)
  select 'Boundary restricted',now(),id from public.employees where name='Test Reviewer';
