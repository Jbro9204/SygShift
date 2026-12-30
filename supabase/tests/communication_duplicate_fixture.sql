-- Built only by the disposable announcement regression. No provider, no outbox consumer.
create schema auth;
create function auth.uid() returns uuid language sql as $$ select null::uuid $$;
create function public.current_app_role() returns text language sql as $$select 'admin'$$;
alter table public.employees add column role text default 'guard', add column status text default 'active';
update public.employees set status='inactive' where not active;
create table private.audit_events(auth_user_id uuid,employee_id uuid,schema_name text,table_name text,operation text,row_id text,new_record jsonb);
alter table public.announcement_templates add column kind text default 'news', add column subject_pattern text default 'Test',
  add column body_pattern text default 'Fixture body';
alter table public.announcement_work_items add column published_by uuid, add column published_at timestamptz;
create function private.render_announcement_template(text,jsonb) returns text language sql as $$ select $1||$2::text $$;
create function private.communication_audience_employee_ids(text,public.app_role[],uuid[],boolean)
returns table(employee_id uuid) language sql as $$ select id from public.employees where active and ($1='everyone' or name='Test McTester') $$;
create table public.announcements (
  id uuid primary key,kind text,title text,body text,published_at timestamptz,expires_at timestamptz,created_by uuid,
  template_key text,template_fields jsonb,recipient_roles public.app_role[],requires_armed boolean,root_announcement_id uuid,
  content_version integer,acknowledgment_mode text,acknowledgment_due_at timestamptz,work_item_id uuid,delivery_channels text[],audience_mode text
);
create table private.announcement_recipient_snapshots (
  announcement_id uuid, employee_id uuid,email_enabled boolean,employee_home_enabled boolean,workspace_alert_enabled boolean,audience_mode text
);
create table private.notification_outbox(aggregate_id uuid,delivered_at timestamptz,message_type text,last_error text);
create function private.assign_required_announcement(uuid) returns integer language sql as $$ select 1 $$;
insert into public.announcement_work_items(template_key,template_fields,status,acknowledgment_required,audience_mode,
  audience_roles,audience_post_ids,delivery_channels,created_by)
select 'fixture','{}','draft',false,'everyone','{guard}','{}',
  case when i%2=0 then array['employee_home','workspace_alert'] else array['workspace_alert','employee_home'] end,
  private.current_employee_id() from generate_series(1,12) i;
