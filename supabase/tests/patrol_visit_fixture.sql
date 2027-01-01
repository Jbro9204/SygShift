-- Additional synthetic inputs for the original employee actions, required-action
-- checkpoint, banner and history readers. No live relations or permissions.
set local qa.actor='10000000-0000-4000-8000-000000000001';
set local qa.review='false';
set local qa.training='false';
set local qa.mfa='true';
set local qa.complete='true';
create or replace function public.has_effective_permission(text) returns boolean language sql as $$
  select case when $1='patrol.hits.complete' then current_setting('qa.complete')::boolean
    when $1 in ('actions.self.view','patrol.self.view','patrol.hits.extra') then true
    else current_setting('qa.review')::boolean end
$$;
alter table public.employees add preferred_name text,add status text default 'active';
update public.employees set first_name='Synthetic',preferred_name='Test',last_name='Officer';
alter table public.shifts add event_id uuid;
create table public.events(id uuid,site_id uuid,active boolean default true,ends_at timestamptz default now()+interval '2 hours');
create table public.announcement_work_items(id uuid,audience_post_ids uuid[]);
create table public.announcements(id uuid,kind text,shift_id uuid,event_id uuid,work_item_id uuid,audience_mode text default 'standard',
  published_at timestamptz default now(), expires_at timestamptz,recipient_roles text[] default '{guard}',requires_armed boolean default false);
create table private.announcement_recipient_snapshots(announcement_id uuid,employee_id uuid,employee_home_enabled boolean,workspace_alert_enabled boolean);
create table private.sygshift_work_email_pilot(announcement_id uuid);
create function public.has_valid_credential(uuid,text,date) returns boolean language sql as $$select true$$;
create table public.announcement_acknowledgments(id uuid default gen_random_uuid(),employee_id uuid,announcement_id uuid,
  announcement_version integer default 1,title_snapshot text,body_snapshot text,status text default 'pending',assigned_at timestamptz default now(),
  due_at timestamptz,viewed_at timestamptz,acknowledged_at timestamptz,superseded_at timestamptz,updated_at timestamptz default now(),content_digest text);
create table public.schedule_acknowledgments(id uuid default gen_random_uuid(),employee_id uuid,schedule_id uuid,
  week_starts_on date default current_date,schedule_revision integer default 1,shifts_snapshot jsonb,shifts_digest text,
  published_at timestamptz default now(),status text default 'pending',assigned_at timestamptz default now(),viewed_at timestamptz,
  acknowledged_at timestamptz,superseded_at timestamptz,updated_at timestamptz default now());
create table public.training_assignments(id uuid,employee_id uuid,course_id uuid,version_id uuid,assigned_at timestamptz,
  due_at timestamptz,viewed_at timestamptz,completed_at timestamptz,superseded_at timestamptz,updated_at timestamptz,
  status text,completed_by uuid,completion_attestation text);
create table public.training_courses(id uuid);
create table public.training_course_versions(id uuid,version_number integer,title text,description text,content_type text,
  content_url text,instructions text,effective_on date,content_digest text,completion_rule text);
create table private.hr_workflow_tasks(id uuid,assigned_employee_id uuid,title text,instructions text,status text,
  action_center_visible boolean,instance_id uuid,required_permission text,created_at timestamptz,due_at timestamptz,
  viewed_at timestamptz,completed_at timestamptz,updated_at timestamptz,completed_by uuid,completion_note text);
create table private.hr_document_assignments(id uuid,employee_id uuid,document_id uuid,version_id uuid,
  statement_snapshot text,due_date date,requirement_type text,created_at timestamptz,status text);
create table private.hr_documents(id uuid,title text,archived_at timestamptz);
create table private.hr_document_versions(id uuid,version_number integer,sha256_checksum text);
create table private.signature_recipients(id uuid,employee_id uuid,envelope_id uuid,required_action text,status text,
  assigned_at timestamptz,viewed_at timestamptz,routing_order integer);
create table private.signature_envelopes(id uuid,title text,message text,expires_at timestamptz,document_id uuid,
  document_version_id uuid,policy_id uuid,status text,routing_mode text);
create table private.document_policies(id uuid,allows_decline boolean,allows_correction_request boolean);
create function private.employee_required_action_checkpoint_enrolled(uuid) returns boolean language sql as $$select true$$;
