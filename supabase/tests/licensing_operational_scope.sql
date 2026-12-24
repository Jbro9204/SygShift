-- Included only inside the disposable training-account transaction. The two
-- synthetic employees have identical names; only one belongs to the registry.
alter table public.employees add column middle_name text, add column preferred_name text,
  add column role text default 'guard', add column employment_type text default 'hourly',
  add column status text default 'active', add column job_title text, add column hired_on date;
create table private.employee_contacts(employee_id uuid, personal_email text,company_email text,mobile_phone text);
create table private.employee_operational_profiles(employee_id uuid, location_text text);
create table public.credential_types(id uuid default gen_random_uuid(), active boolean default true,
  code text, name text, category text, legacy_kind text, description text, issuing_authority text,
  expiration_required boolean, affects_work_eligibility boolean, warning_days int, renewal_instructions text,
  employee_email_instructions text);
create table public.credential_requirements(credential_type_id uuid, active boolean, role text, employment_type text, required boolean);
create table public.employee_credentials(employee_id uuid, credential_type_id uuid, archived_at timestamptz, kind text);
create table public.licensing_communications(employee_id uuid, sent_at timestamptz);
create table public.shifts(id uuid, starts_at timestamptz, time_zone text, requires_armed boolean);
create table public.shift_assignments(shift_id uuid, employee_id uuid, status text);
create table public.licensing_submissions(id uuid default gen_random_uuid(),employee_id uuid,
  credential_type_id uuid,credential_id uuid,reviewed_by uuid,status text,credential_number text,
  submission_kind text,issuing_authority text,issue_date date,expiration_date date,employee_message text,
  submitted_at timestamptz default now(),revision_number int,reviewed_at timestamptz,decision_reason text,
  created_at timestamptz,updated_at timestamptz);
create function private.require_licensing_mfa(text) returns uuid language plpgsql as $$
begin
  if not public.has_mfa() then raise insufficient_privilege; end if;
  return 'aaaaaaaa-1111-4111-8111-111111111111';
end $$;
create function private.employee_effective_permissions(uuid) returns text[] language sql as $$select array['licensing.view']$$;
create function private.licensing_submission_documents(uuid) returns jsonb language sql as $$select '[]'::jsonb$$;
create function private.licensing_submission_events_payload(uuid) returns jsonb language sql as $$select '[]'::jsonb$$;
create function public.has_role_permission(text) returns boolean language sql as $$select false$$;
create function public.current_app_role() returns text language sql as $$select 'guard'$$;
create function public.has_valid_credential(uuid,text,date) returns boolean language sql as $$select false$$;
create function private.calculate_employee_work_eligibility(uuid,jsonb) returns text language sql as $$select 'ineligible'$$;
create function private.credential_compliance_record(uuid,uuid,boolean) returns jsonb language sql as $$
  select '{"statusLabel":"Missing Required Credential"}'::jsonb
$$;
insert into public.credential_types(code,name) values('guard','Guard');
insert into public.credential_requirements (credential_type_id,active,required) select id,true,true from public.credential_types;
insert into public.licensing_submissions(employee_id,credential_type_id,status)
select e.id,c.id,s from public.employees e cross join public.credential_types c
cross join unnest(array['pending_review','approved','correction_required','rejected']) s;
-- Install licensing readers here.
revoke all on function public.get_licensing_center(),public.get_licensing_submission_worklist(text,text,integer,integer) from public,anon;
grant execute on function public.get_licensing_center(),public.get_licensing_submission_worklist(text,text,integer,integer) to authenticated;
-- Scope licensing readers here.
set local role authenticated;
do $verify$
declare
  center jsonb := public.get_licensing_center();
  queue jsonb := public.get_licensing_submission_worklist('all');
begin
  if jsonb_array_length(center->'employees') is distinct from 1
     or center#>>'{employees,0,employeeNumber}' is distinct from 'OTHER'
     or center#>>'{summary,missingRequired}' is distinct from '1'
     or center#>>'{summary,ineligibleEmployees}' is distinct from '1'
     or jsonb_array_length(center->'records') is distinct from 1
     or queue#>>'{pagination,totalCount}' is distinct from '4'
     or jsonb_array_length(queue->'items') is distinct from 4
     or queue->'summary' is distinct from '{"pendingReview":1,"approved":1,"rejected":1,"correctionRequired":1}'::jsonb
     or exists(select from jsonb_array_elements(queue->'items') item where item->>'employeeNumber'<>'OTHER')
     or public.get_licensing_submission_worklist('all','tmctester')#>>'{pagination,totalCount}' is distinct from '0' then
    raise exception 'Licensing roster, count, search or pagination does not match operational scope';
  end if;
  perform set_config('fixture.mfa','no',true);
  begin
    perform public.get_licensing_center();
    raise exception 'Licensing center skipped MFA';
  exception when insufficient_privilege then null; end;
  begin
    perform public.get_licensing_submission_worklist();
    raise exception 'Licensing queue skipped MFA';
  exception when insufficient_privilege then null; end;
end $verify$;
reset role;
do $guard$
begin
  if (select count(*) from public.licensing_submissions) <> 8
     or has_function_privilege('anon','public.get_licensing_center()','execute')
     or has_function_privilege('anon','public.get_licensing_submission_worklist(text,text,integer,integer)','execute') then
    raise exception 'Licensing records or grants changed';
  end if;
end $guard$;
