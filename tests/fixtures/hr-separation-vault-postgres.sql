create role anon nologin;
create role authenticated nologin;
create role service_role nologin bypassrls;
create schema auth;
create schema private;
create schema storage;
create schema supabase_migrations;
create table supabase_migrations.schema_migrations(version text primary key);
create function auth.role() returns text language sql stable as $$select current_setting('request.jwt.claim.role', true)$$;

create table public.employees (
  id uuid primary key, role text not null, status text not null,
  employee_number text, first_name text, middle_name text, last_name text
);
create table public.access_roles (
  id uuid primary key default gen_random_uuid(), code text unique not null, active boolean not null default true,
  protected boolean not null default true, system_role boolean not null default false, base_app_role text
);
create table public.employee_access_roles (employee_id uuid references public.employees, role_id uuid references public.access_roles, primary key(employee_id,role_id));
create table public.permission_catalog (
  code text primary key, category text, name text, description text, risk_level text, requires_mfa boolean, locked boolean, active boolean
);
create table private.employee_accounts (employee_id uuid primary key references public.employees, disabled_at timestamptz);
create table private.fixture_permissions (employee_id uuid primary key references public.employees, permissions text[]);
create function private.employee_effective_permissions(target_employee_id uuid) returns text[] language sql stable as $$
  select permissions from private.fixture_permissions where employee_id=target_employee_id
$$;
create function private.require_hr_document_actor() returns uuid language sql stable as $$select current_setting('fixture.actor')::uuid$$;
create function private.document_studio_require_actor(target_actor_id uuid) returns text[] language sql stable as $$
  select private.employee_effective_permissions(target_actor_id)
$$;
create function private.document_studio_require_service() returns void language plpgsql as $$
begin
  if (select auth.role()) <> 'service_role' then raise insufficient_privilege; end if;
end
$$;
create function public.has_effective_permission(key text) returns boolean language sql stable as $$
  select key=any(private.employee_effective_permissions(private.require_hr_document_actor()))
$$;

create table storage.buckets (id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text not null references storage.buckets, name text not null);
alter table storage.objects enable row level security;
grant usage on schema storage to anon, authenticated;
grant select, insert, update, delete on storage.objects to anon, authenticated;
-- Intentionally permissive unrelated policy: the new restrictive policy must still win.
create policy modeled_legacy_wide_policy on storage.objects for all to anon, authenticated using (true) with check (true);

create table private.hr_document_release_gate (singleton boolean primary key, enabled boolean);
insert into private.hr_document_release_gate values (true,true);
create table private.hr_document_vaults (
  code text primary key, name text, description text, classification text, view_permission text, manage_permission text,
  storage_bucket text not null unique, maximum_file_size_bytes bigint, allowed_mime_types text[], active boolean default true
);
create table private.hr_document_retention_policies (id uuid primary key default gen_random_uuid(), code text, active boolean);
insert into private.hr_document_retention_policies (code,active) values ('MANUAL_REVIEW',true);
create table private.hr_documents (
  id uuid primary key default gen_random_uuid(), employee_id uuid references public.employees,
  vault_code text not null references private.hr_document_vaults, title text not null, category text not null,
  description text, access_classification text not null, retention_policy_id uuid, created_by uuid,
  employee_visible boolean not null default false, manager_visible boolean not null default false,
  current_version_id uuid, effective_date date, expiration_date date, archived_at timestamptz,
  updated_at timestamptz default clock_timestamp()
);
create table private.hr_document_versions (
  id uuid primary key default gen_random_uuid(), document_id uuid not null references private.hr_documents,
  version_number integer not null, storage_bucket text not null, object_key text not null, original_filename text not null,
  sanitized_filename text not null, extension text not null, declared_mime_type text, detected_mime_type text not null,
  size_bytes bigint not null, sha256_checksum text not null, replacement_reason text, uploaded_by uuid not null,
  idempotency_key uuid unique not null, uploaded_at timestamptz default clock_timestamp()
);
create table private.hr_document_upload_operations (
  id uuid primary key default gen_random_uuid(), actor_employee_id uuid, document_id uuid, version_id uuid, vault_code text,
  storage_bucket text, object_key text, request_id text, idempotency_key uuid unique, state text
);
create table private.hr_document_scan_events (id uuid default gen_random_uuid(), version_id uuid, state text, scanned_at timestamptz default clock_timestamp());
create table private.hr_document_access_events (document_id uuid, version_id uuid, action text, actor_employee_id uuid, request_id text, reason text, metadata jsonb);
create table private.hr_document_access_grants (
  id uuid primary key default gen_random_uuid(), token_hash text unique, actor_employee_id uuid, document_id uuid, version_id uuid,
  action text, mfa_method text, mfa_verified_at timestamptz, reason text, request_id text, expires_at timestamptz,
  consumed_at timestamptz, authorization_source text not null default 'permission', assignment_id uuid, signature_recipient_id uuid
);
create table private.hr_document_requests (id uuid primary key default gen_random_uuid(), vault_code text, category text, linked_document_id uuid);
create table private.hr_document_assignments (id uuid primary key default gen_random_uuid(), document_id uuid, employee_id uuid, version_id uuid, status text);
create table private.hr_document_completion_evidence (document_id uuid, version_id uuid);
create table private.document_associations (document_id uuid);
create table private.signature_envelopes (id uuid primary key default gen_random_uuid(), document_id uuid, status text, document_version_id uuid, final_document_version_id uuid);
create table private.signature_recipients (id uuid primary key default gen_random_uuid(), employee_id uuid, envelope_id uuid);
create table private.document_template_versions (source_document_id uuid, source_version_id uuid);
create table private.hr_template_library_items (source_document_id uuid, source_version_id uuid);
create table private.hr_lifecycle_document_links (source_document_id uuid);
create table public.training_course_versions (source_document_id uuid);
create table private.hr_onboarding_cases (id uuid primary key default gen_random_uuid(), employee_id uuid);
create table private.hr_onboarding_tasks (id uuid primary key default gen_random_uuid(), case_id uuid, task_type text, status text, source_requirement jsonb);

create function pg_temp.emp(i integer) returns uuid language sql immutable as $$
  select ('e0000000-0000-4000-8000-' || lpad(i::text,12,'0'))::uuid
$$;
create function pg_temp.operation(i integer) returns uuid language sql immutable as $$
  select ('f0000000-0000-4000-8000-' || lpad(i::text,12,'0'))::uuid
$$;
create temporary table check_count(count integer);
insert into check_count values (0);
create function pg_temp.expect(condition boolean, label text) returns void language plpgsql as $$
begin
  if condition is distinct from true then raise exception 'Separation regression failed: %', label; end if;
  update check_count set count=count+1;
end
$$;
create function pg_temp.denies(query text, expected_state text, label text) returns void language plpgsql as $$
begin
  begin
    execute query;
  exception when others then
    if sqlstate<>expected_state then raise exception 'Separation regression %: unexpected SQLSTATE % (%)', label, sqlstate, sqlerrm; end if;
    update check_count set count=count+1;
    return;
  end;
  raise exception 'Separation regression unexpectedly allowed: %', label;
end
$$;

insert into public.employees
select pg_temp.emp(i), case when i in (3,7,8) then 'admin' when i=4 then 'operations' else 'employee' end,
  case when i=6 then 'separated' else 'active' end, i::text, 'Synthetic', null, 'Employee ' || i
from generate_series(1,10) i;
insert into private.employee_accounts select id, case when id=pg_temp.emp(8) then clock_timestamp() end from public.employees;
insert into public.access_roles(code,system_role,base_app_role) values
 ('human_resources',false,null), ('human_resources_employee',false,null), ('system_admin',true,'admin'), ('human_resources_copy',false,null);
insert into public.employee_access_roles select pg_temp.emp(i), role.id
  from (values (1,'human_resources'), (2,'human_resources_employee'), (9,'human_resources_employee'), (10,'human_resources_copy')) member(i,code)
  join public.access_roles role on role.code=member.code;
insert into private.fixture_permissions
select emp.id, case when emp.id=pg_temp.emp(9) then null when emp.id=pg_temp.emp(2) then
  array['documents.workspace.view','hr.documents.view','hr.documents.manage'] else
  array['documents.workspace.view','hr.documents.view','hr.documents.manage','hr.documents.separation','hr.documents.separation_manage'] end
from public.employees emp;
select set_config('request.jwt.claim.role','service_role',true);
select set_config('fixture.actor',pg_temp.emp(1)::text,true);

insert into private.hr_document_vaults values
 ('hr-general','General','General personnel','confidential','hr.documents.view','hr.documents.manage','hr-general',26214400,array['application/pdf'],true),
 ('hr-legal-safety','Legal','Legacy legal and safety','highly_restricted','hr.documents.legal_safety','hr.documents.legal_safety_manage','hr-legal-safety',26214400,array['application/pdf'],true);
insert into storage.buckets values ('hr-general','hr-general',false,26214400,array['application/pdf']);
insert into private.hr_documents (id,employee_id,vault_code,title,category,access_classification,created_by) values
 (pg_temp.operation(51),pg_temp.emp(6),'hr-general','Legacy existing letter','Separation','confidential',pg_temp.emp(1)),
 (pg_temp.operation(52),pg_temp.emp(5),'hr-general','Ordinary file','Employment','confidential',pg_temp.emp(1));
insert into private.hr_document_requests (id,vault_code,category) values (pg_temp.operation(53),'hr-general','Separation');
insert into private.hr_onboarding_cases values (pg_temp.operation(54),pg_temp.emp(6));
insert into private.hr_onboarding_tasks values (pg_temp.operation(55),pg_temp.operation(54),'document','not_started','{}');

-- Fixture subsection
select pg_temp.expect(not private.hr_separation_vault_allows(pg_temp.emp(1),'manage'), 'provisioned vault starts inactive');
select pg_temp.expect((select not public and allowed_mime_types=array['application/pdf'] from storage.buckets where id='hr-separation'), 'private PDF bucket');
select pg_temp.expect((select count(*)=0 from private.hr_separation_admin_designations), 'no default Admins designated');
select pg_temp.expect(not has_table_privilege('authenticated','private.hr_separation_admin_designations','insert')
  and not has_table_privilege('service_role','private.hr_separation_admin_designations','insert'), 'no browser or generic service role designation writes');
select pg_temp.expect(not has_function_privilege('authenticated','private.hr_separation_vault_allows(uuid,text)','execute')
  and not has_function_privilege('anon','private.guard_hr_separation_association()','execute'), 'new private functions not client callable');
select pg_temp.expect(not (public.service_get_hr_document_workspace(pg_temp.emp(1))->'vaults' @> '[{"code":"hr-separation"}]'), 'inactive vault undiscoverable');
select pg_temp.denies($$insert into private.hr_documents(employee_id,vault_code,title,category,access_classification,created_by)
  values(pg_temp.emp(6),'hr-separation','Fictional','separation','highly_restricted',pg_temp.emp(1))$$,'42501','inactive cannot file');

-- Marker-only fixtures; the Sygilant migration has its own exact PostgreSQL rehearsal.
insert into supabase_migrations.schema_migrations values ('20261209202821');
create function private.employee_preview_document_allowed_v1(uuid,text,text[],uuid,uuid) returns boolean
language sql as $$select false /* hr-separation */$$;
create function private.employee_preview_file_v1(text,uuid,uuid,text,text[]) returns boolean
language sql as $$select false /* hr-separation */$$;
create function private.employee_preview_rows_v1(text,uuid,text,text[],jsonb,jsonb,integer,jsonb) returns boolean
language sql as $$select false /* hr-separation hr-separation hr-separation hr-separation */$$;

-- Fixture subsection
create function pg_temp.upload(actor integer, key integer, vault text default 'hr-separation', employee integer default 6,
  category text default 'separation', classification text default 'highly_restricted', mime text default 'application/pdf',
  hash text default repeat('a',64), document_id uuid default null, replacement text default null)
returns jsonb language sql as $$
  select public.service_begin_hr_document_upload(pg_temp.emp(actor),case when employee is not null then pg_temp.emp(employee) end,document_id,
    vault,'Fictional letter',category,'',classification,'signed.pdf','signed.pdf','pdf',mime,mime,400,hash,pg_temp.operation(key),'rehearsal',replacement)
$$;
create temp table result(value jsonb);

select pg_temp.expect(private.hr_separation_vault_allows(pg_temp.emp(1),'manage'), 'exact HR manager can manage');
select pg_temp.expect(private.hr_separation_vault_allows(pg_temp.emp(2),'view'), 'exact HR employee can view');
select pg_temp.expect(private.hr_separation_vault_allows(pg_temp.emp(2),'manage'), 'exact HR employee can manage');
select pg_temp.expect(not private.hr_separation_vault_allows(pg_temp.emp(3),'view'), 'ordinary Admin not allowed despite catalog keys');
select pg_temp.expect(not private.hr_separation_vault_allows(pg_temp.emp(4),'manage'), 'Operations denied');
select pg_temp.expect(not private.hr_separation_vault_allows(pg_temp.emp(9),'view'), 'no ordinary document authority fails closed');
select pg_temp.expect(not private.hr_separation_vault_allows(pg_temp.emp(10),'view'), 'similar role name cannot qualify');
select pg_temp.expect(not private.hr_separation_vault_allows(null,'view'), 'null actor denied');
select pg_temp.expect(not private.hr_separation_vault_allows(pg_temp.emp(1),null), 'null action denied');
select pg_temp.expect((public.service_get_hr_document_workspace(pg_temp.emp(1))->'vaults' @> '[{"code":"hr-separation","canManage":true,"canView":true}]'), 'authorized generic view advertises vault only');
select pg_temp.expect(not (public.service_get_hr_document_workspace(pg_temp.emp(3))->'vaults' @> '[{"code":"hr-separation"}]'), 'non-designated Admin does not see vault');
select pg_temp.expect(not (public.get_hr_document_vault_readiness()->'vaults' @> '[{"code":"hr-separation"}]'), 'legacy readiness never exposes vault');
select pg_temp.expect(not (public.service_get_hr_document_workspace(pg_temp.emp(1))->'employees' @> '[{"employeeNumber":"6"}]'), 'ordinary picker still excludes separated');
select pg_temp.expect(public.service_get_hr_document_workspace(pg_temp.emp(1),target_vault_code=>'hr-separation')->'employees' @> '[{"employeeNumber":"6"}]', 'Separation manager can file for an already-separated employee');
select pg_temp.expect(not (public.service_get_hr_document_workspace(pg_temp.emp(3),target_vault_code=>'hr-separation')->'employees' @> '[{"employeeNumber":"6"}]'), 'non-designated Admin cannot expand roster by vault filter');
select pg_temp.denies($$select pg_temp.upload(3,1)$$,'42501','ordinary Admin cannot upload');
select pg_temp.denies($$select pg_temp.upload(1,1,'hr-general',6,' Separation ','confidential')$$,'23514','generic fallback denied');
select pg_temp.denies($$select pg_temp.upload(1,1,'hr-separation',null)$$,'23514','company-owned separation denied');
select pg_temp.denies($$select pg_temp.upload(1,1,'hr-separation',6,'Separation')$$,'23514','noncanonical persisted category denied');
select pg_temp.denies($$select pg_temp.upload(1,1,'hr-separation',6,'separation','restricted')$$,'23514','classification downgrade denied');
select pg_temp.denies($$select pg_temp.upload(1,1,'hr-separation',6,'separation','highly_restricted','image/png')$$,'23514','non-PDF denied');
insert into result select pg_temp.upload(1,1);
select pg_temp.expect((select value->>'bucket'='hr-separation' from result), 'signed letter routed to protected bucket');
select pg_temp.expect(pg_temp.upload(1,1)=(select value from result), 'identical retry reconciled');
select pg_temp.denies($$select pg_temp.upload(3,1,'hr-general',6,'Employment','confidential')$$,'23514','cross-vault idempotency replay denied');
select pg_temp.denies($$select pg_temp.upload(1,1,'hr-separation',6,'separation','highly_restricted','application/pdf',repeat('b',64))$$,'23514','retry cannot change file hash');
select pg_temp.denies($$select pg_temp.upload(2,1)$$,'23514','retry cannot change actor');
select pg_temp.expect((public.service_get_hr_document_workspace(pg_temp.emp(1))->'pagination'->>'totalCount')::int=2, 'generic totals omit protected row and preserve legacy');
select pg_temp.expect((public.service_get_hr_document_workspace(pg_temp.emp(1),target_vault_code=>'hr-separation')->'pagination'->>'totalCount')::int=1, 'dedicated totals include exactly protected row');
select pg_temp.expect((public.service_get_hr_document_workspace(pg_temp.emp(3),target_vault_code=>'hr-separation')->'pagination'->>'totalCount')::int=0, 'non-designated Admin sees no existence count');
select pg_temp.expect(not private.document_studio_can_view_document(pg_temp.emp(1),(select (value->>'documentId')::uuid from result)), 'ordinary Studio send/share path excludes separation even for HR');
select pg_temp.expect((private.hr_onboarding_task_source_status(pg_temp.operation(55))->>'documentCount')::int=1, 'onboarding readiness excludes letter');
select pg_temp.expect(position('document.vault_code <> ''hr-separation''' in pg_get_functiondef('public.get_hr_people_record(uuid)'::regprocedure))>0,'employee-file counts guard added');

select pg_temp.denies($$update private.hr_documents set vault_code='hr-general',category='Employment' where id=(select (value->>'documentId')::uuid from result)$$,'23514','protected row cannot move');
select pg_temp.denies($$update private.hr_documents set employee_id=pg_temp.emp(5) where id=(select (value->>'documentId')::uuid from result)$$,'23514','protected employee ownership cannot change');
select pg_temp.denies($$update private.hr_documents set employee_visible=true where id=(select (value->>'documentId')::uuid from result)$$,'23514','no employee-visible downgrade');
select pg_temp.denies($$update private.hr_documents set manager_visible=true where id=(select (value->>'documentId')::uuid from result)$$,'23514','no manager-visible downgrade');
select pg_temp.denies($$update private.hr_documents set current_version_id=(select (value->>'versionId')::uuid from result) where id=pg_temp.operation(52)$$,'23514','ordinary record cannot point at a protected version');
select pg_temp.denies($$insert into private.hr_document_requests(vault_code,category) values ('hr-general','separation')$$,'23514','cannot request generic Separation');
select pg_temp.denies($$update private.hr_document_requests set category='separation' where id=pg_temp.operation(53)$$,'23514','cannot reclassify request into Separation');
select pg_temp.denies($$insert into private.hr_document_requests(vault_code,category,linked_document_id) select 'hr-general','Employment',(value->>'documentId')::uuid from result$$,'23514','cannot link via generic document request');
select pg_temp.denies($$insert into private.hr_document_assignments(document_id) select (value->>'documentId')::uuid from result$$,'23514','cannot assign');
select pg_temp.denies($$insert into private.signature_envelopes(document_id) select (value->>'documentId')::uuid from result$$,'23514','cannot send for signature');
select pg_temp.denies($$insert into private.document_template_versions(source_document_id) select (value->>'documentId')::uuid from result$$,'23514','cannot create template copy');
select pg_temp.denies($$insert into private.hr_template_library_items(source_document_id) select (value->>'documentId')::uuid from result$$,'23514','cannot make library source');
select pg_temp.denies($$insert into public.training_course_versions select (value->>'documentId')::uuid from result$$,'23514','cannot use as training source');
select pg_temp.denies($$insert into private.document_associations select (value->>'documentId')::uuid from result$$,'23514','cannot share as an association');
select pg_temp.denies($$insert into private.hr_document_completion_evidence(document_id) select (value->>'documentId')::uuid from result$$,'23514','cannot become generic completion evidence');
select pg_temp.denies($$insert into private.hr_lifecycle_document_links select (value->>'documentId')::uuid from result$$,'23514','cannot expose a source via offboarding');
select pg_temp.denies($$insert into private.signature_envelopes(document_id,document_version_id)
  select pg_temp.operation(52),(value->>'versionId')::uuid from result$$,'23514','ordinary envelope cannot point at a protected version');
select pg_temp.denies($$insert into private.hr_document_access_grants(authorization_source, document_id)
  select 'assignment',(value->>'documentId')::uuid from result$$,'23514','cannot issue an assignment grant');

insert into private.hr_document_scan_events(version_id,state) select (value->>'versionId')::uuid,'clean' from result;
select pg_temp.denies($$select public.service_issue_hr_document_access_grant(pg_temp.emp(3),(select (value->>'documentId')::uuid from result),'view',repeat('a',64),'security_key',clock_timestamp(),'Fictional test','isolation')$$,'42501','non-designated Admin cannot create exact document grant');
select pg_temp.denies($$select public.service_issue_hr_document_access_grant(pg_temp.emp(1),(select (value->>'documentId')::uuid from result),'view',repeat('a',64),'security_key',clock_timestamp()-interval '31 minutes','Fictional test','isolation')$$,'42501','authorized actor still requires recent MFA');
select pg_temp.expect((public.service_issue_hr_document_access_grant(pg_temp.emp(1),(select (value->>'documentId')::uuid from result),'download',repeat('a',64),'security_key',clock_timestamp(),'Fictional test','isolation')->>'grantId') is not null,'authorized direct grant issued');
select pg_temp.expect(public.service_consume_hr_document_access_grant(pg_temp.emp(1),repeat('a',64))->>'bucket'='hr-separation','only dedicated byte access works');
select pg_temp.denies($$select public.service_consume_hr_document_access_grant(pg_temp.emp(1),repeat('a',64))$$,'42501','download one-time grant');

insert into private.hr_separation_admin_designations(employee_id,designated_by_employee_id,reason)
values (pg_temp.emp(7),pg_temp.emp(1),'Synthetic verify only'),
       (pg_temp.emp(8),pg_temp.emp(1),'Synthetic verify disabled'),
       (pg_temp.emp(4),pg_temp.emp(1),'Synthetic verify non-admin');
select pg_temp.expect(private.hr_separation_vault_allows(pg_temp.emp(7),'view'),'named active Admin can view');
select pg_temp.expect(not private.hr_separation_vault_allows(pg_temp.emp(7),'manage'),'named Admin defaults read-only');
select pg_temp.expect(not private.hr_separation_vault_allows(pg_temp.emp(8),'view'),'named disabled account cannot view');
select pg_temp.expect(not private.hr_separation_vault_allows(pg_temp.emp(4),'view'),'designation never grants Admin membership');
select pg_temp.expect((public.service_issue_hr_document_access_grant(pg_temp.emp(7),(select (value->>'documentId')::uuid from result),'view',repeat('b',64),'security_key',clock_timestamp(),'Fictional test','isolation')->>'grantId') is not null,'named active Admin can get read grant');
update private.hr_separation_admin_designations set revoked_at=clock_timestamp() where employee_id=pg_temp.emp(7);
select pg_temp.denies($$select public.service_consume_hr_document_access_grant(pg_temp.emp(7),repeat('b',64))$$,'42501','revocation enforced at consume as well as issue');
update public.access_roles set active=false where code='human_resources_employee';
select pg_temp.expect(not private.hr_separation_vault_allows(pg_temp.emp(2),'view'),'inactive canonical role loses access');

select pg_temp.expect((pg_temp.upload(1,2,document_id=>(select (value->>'documentId')::uuid from result),replacement=>'Synthetic replacement')->>'bucket')='hr-separation','replacement stays in protected vault');
select pg_temp.denies($$select pg_temp.upload(1,3,employee=>5,document_id=>(select (value->>'documentId')::uuid from result),replacement=>'Synthetic mismatch')$$,'23514','replacement cannot claim a different owner');
update private.hr_documents set archived_at=clock_timestamp() where id=(select (value->>'documentId')::uuid from result);
select pg_temp.expect((public.service_get_hr_document_workspace(pg_temp.emp(1),target_vault_code=>'hr-separation')->'pagination'->>'totalCount')::int=0,'archived copy hidden by default');
select pg_temp.expect((public.service_get_hr_document_workspace(pg_temp.emp(1),target_vault_code=>'hr-separation',target_include_archived=>true)->'pagination'->>'totalCount')::int=1,'authorized archive history remains');
update private.hr_documents set archived_at=null where id=(select (value->>'documentId')::uuid from result);

insert into storage.objects(bucket_id,name) values ('hr-separation','synthetic/protected.pdf'), ('hr-general','synthetic/ordinary.pdf');
set local role authenticated;
select set_config('fixture.auth_storage', ((select count(*)=1 from storage.objects) and not exists(select from storage.objects where bucket_id='hr-separation'))::text, true);
reset role;
select pg_temp.expect(current_setting('fixture.auth_storage')::boolean, 'object RLS denies even with unrelated permissive policy');
set local role anon;
select set_config('fixture.anon_storage', (not exists(select from storage.objects where bucket_id='hr-separation'))::text, true);
reset role;
select pg_temp.expect(current_setting('fixture.anon_storage')::boolean, 'anonymous cannot see even object metadata');
select json_build_object('checks',count) from check_count;
