create schema private;
create schema auth;
create function auth.uid() returns uuid language sql stable as $$select null::uuid$$;
create table private.audit_events(auth_user_id uuid,employee_id uuid,schema_name text,table_name text,operation text,row_id text,new_record jsonb);
create function private.signal_employee_update(uuid,jsonb) returns void language plpgsql as $$begin return; end$$;
create table public.support_ticket_notifications(ticket_id uuid,recipient_employee_id uuid,read_at timestamptz);
create role anon;
create role authenticated;
create role service_role;
create type public.app_role as enum('guard','scheduler','admin');
create function private.current_employee_id() returns uuid language sql stable as
  $$select nullif(current_setting('test.actor', true),'')::uuid$$;
create function public.current_app_role() returns public.app_role language sql stable as
  $$select current_setting('test.role',true)::public.app_role$$;
create function public.has_effective_permission(text) returns boolean language sql stable as
  $$select current_setting('test.role',true)='scheduler' and $1='events.manage'$$;
create function public.has_valid_credential(uuid,text,date) returns boolean language sql stable as $$select false$$;
create function public.has_mfa() returns boolean language sql stable as $$select false$$;

create table public.employees(id uuid primary key, first_name text, preferred_name text, last_name text);
create table public.employee_notifications(
  id uuid primary key default gen_random_uuid(), recipient_employee_id uuid, sender_employee_id uuid,
  source_id uuid, source_type text, title text default 'Private Title', body text default 'Private Body',
  priority text default 'important', requires_acknowledgement boolean default false,
  action_required boolean default false, action_path text default '/private', action_label text default 'Private Label',
  resolved_at timestamptz, read_at timestamptz, acknowledged_at timestamptz, dismissed_at timestamptz,
  created_at timestamptz default clock_timestamp(), expires_at timestamptz
);
create table private.hr_corrective_actions(id uuid primary key, employee_id uuid);
create table public.attendance_accountability_events(id uuid primary key, employee_id uuid);
create table public.support_tickets(id uuid primary key);
create function private.support_can_view(public.support_tickets) returns boolean language sql stable as $$select false$$;
create table public.schedules(id uuid primary key,status text);
create table public.shifts(
  id uuid primary key, schedule_id uuid, starts_at timestamptz default now()+interval '1 day',
  ends_at timestamptz default now()+interval '2 days', time_zone text default 'America/Denver',
  headcount_required integer default 1, requires_armed boolean default false, is_overtime boolean default false,
  is_open boolean default true, notes text, post_id uuid, event_id uuid, canceled_at timestamptz
);
create table public.sites(id uuid primary key, name text, code text);
create table public.posts(id uuid primary key, site_id uuid, name text);
create table public.events(id uuid primary key, site_id uuid, name text, location_name text);
create table public.shift_assignments(id uuid primary key, shift_id uuid, status text);
create table public.shift_requests(id uuid primary key, shift_id uuid, employee_id uuid, status text);
create table public.shift_coverage_cases(id uuid primary key, coverage_shift_id uuid);

do $fixtures$
declare
  mc uuid := '12000000-0000-4000-8000-000000000001';
  other_employee uuid := '12000000-0000-4000-8000-000000000002';
  boss uuid := gen_random_uuid();
  site uuid := gen_random_uuid();
  post uuid := gen_random_uuid();
  week_id uuid := gen_random_uuid();
  opening uuid := gen_random_uuid();
  mc_correction uuid := gen_random_uuid();
  other_correction uuid := gen_random_uuid();
  mc_event uuid := gen_random_uuid();
  other_event uuid := gen_random_uuid();
begin
  insert into public.employees values (mc,'Test',null,'McTester'), (other_employee,'Fixture',null,'Two'), (boss,'Private','Private','Supervisor');
  insert into public.schedules values (week_id,'published');
  insert into public.sites values (site,'Site T','STET');
  insert into public.posts values (post,site,'Unarmed Post');
  insert into public.shifts(id,schedule_id,post_id,notes,requires_armed) values
    (opening,week_id,post,E'Imported schedule assignee: Private Employee\r\nPay: $25/hr\nSupervisor resolution: assigned by '||boss||E'\nSupervisor note: Private Supervisor\nSecond private line\nRate: private',false),
    (gen_random_uuid(),week_id,post,'Armed assignment',true);
  insert into public.shift_requests values
    (gen_random_uuid(),opening,mc,'pending'),(gen_random_uuid(),opening,other_employee,'declined');

  insert into private.hr_corrective_actions values (mc_correction,mc),(other_correction,other_employee);
  insert into public.attendance_accountability_events values (mc_event,mc),(other_event,other_employee);
  insert into public.employee_notifications(recipient_employee_id,sender_employee_id,source_type,source_id,action_required,action_path)
    values (mc,boss,'corrective_action',mc_correction,true,'/actions?checkpoint=required'),
      (mc,boss,'accountability_writeup',mc_event,false,'/notifications'),
      (mc,boss,'corrective_action',other_correction,true,'/hr/my-tasks'),
      (mc,boss,'accountability_writeup',other_event,false,'/notifications'),
      (mc,boss,'corrective_action',null,true,'/actions?checkpoint=required'),
      (other_employee,boss,'corrective_action',other_correction,true,'/hr/my-tasks');
  update public.employee_notifications set requires_acknowledgement=true where source_type='corrective_action';
  update public.employee_notifications set id='12000000-0000-4000-8000-000000000005' where recipient_employee_id=mc and source_id=other_correction;
  insert into public.employee_notifications(recipient_employee_id,sender_employee_id,source_type,title,body,action_path,action_label)
    values (mc,other_employee,'direct','Daily shift notice','Post instructions are available.',null,null);
end
$fixtures$;
create temp table notice_snapshot as table public.employee_notifications;
create temp table opening_snapshot as table public.shifts;
