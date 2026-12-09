begin;

-- Do not grant these catalog identifiers. They identify the dedicated vault,
-- whose access is resolved from active canonical HR roles or a separate
-- owner-controlled designation, never a generic permission override.
insert into public.permission_catalog (code, category, name, description, risk_level, requires_mfa, locked, active)
values
  ('hr.documents.separation', 'HR & Finance', 'View Separation vault', 'Reserved for the protected Separation vault. A generic grant does not grant access.', 'critical', true, true, true),
  ('hr.documents.separation_manage', 'HR & Finance', 'Manage Separation vault', 'Reserved for the protected Separation vault. A generic grant does not grant access.', 'critical', true, true, true);

create table private.hr_separation_admin_designations (
  id uuid primary key default gen_random_uuid(),
  employee_id uuid not null references public.employees(id) on delete restrict,
  designated_by_employee_id uuid not null references public.employees(id) on delete restrict,
  reason text not null check (length(btrim(reason)) >= 8),
  can_manage boolean not null default false,
  designated_at timestamptz not null default clock_timestamp(),
  revoked_at timestamptz,
  constraint hr_separation_separate_designator check (employee_id <> designated_by_employee_id),
  constraint hr_separation_designation_validity check (revoked_at is null or revoked_at >= designated_at)
);

create unique index hr_separation_one_active_designation
  on private.hr_separation_admin_designations(employee_id) where revoked_at is null;

alter table private.hr_separation_admin_designations enable row level security;
alter table private.hr_separation_admin_designations force row level security;
revoke all on private.hr_separation_admin_designations from public, anon, authenticated, service_role;
comment on table private.hr_separation_admin_designations is
  'No application or general role/override writes. Empty at release. A later, separately authorized, audited owner operation may designate a specific Admin.';

insert into private.hr_document_vaults (
  code, name, description, classification, view_permission, manage_permission, storage_bucket,
  maximum_file_size_bytes, allowed_mime_types, active
) values (
  'hr-separation', 'Separation', 'Restricted employee separation letters and signed copies. Not for electronic delivery or signature requests.',
  'highly_restricted', 'hr.documents.separation', 'hr.documents.separation_manage', 'hr-separation',
  26214400, array['application/pdf'], false
);

do $verify_storage$
begin
  if to_regclass('storage.buckets') is null or to_regclass('storage.objects') is null
    or not (select relrowsecurity from pg_catalog.pg_class where oid = 'storage.objects'::regclass) then
    raise exception 'The protected Storage schema and object row security are required.';
  end if;
end
$verify_storage$;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('hr-separation', 'hr-separation', false, 26214400, array['application/pdf']);

-- Even an unrelated permissive policy cannot make this vault browsable via a
-- direct authenticated Storage client. The existing Worker streams verified
-- one-time grants through its server-only service identity.
create policy hr_separation_no_direct_storage_access
  on storage.objects as restrictive for all to anon, authenticated
  using (bucket_id is distinct from 'hr-separation') with check (bucket_id is distinct from 'hr-separation');

create function private.hr_separation_vault_allows(target_actor_id uuid, target_action text)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $vault_acl$
declare effective_permissions text[];
begin
  if target_actor_id is null or target_action is null or target_action not in ('view', 'manage')
    or not exists (
      select 1 from private.hr_document_vaults vault
      join private.hr_document_release_gate gate on gate.singleton and gate.enabled
      where vault.code = 'hr-separation' and vault.active
    )
    or not exists (
      select 1 from public.employees employee
      join private.employee_accounts account on account.employee_id = employee.id
      where employee.id = target_actor_id and employee.status = 'active' and account.disabled_at is null
    )
  then return false; end if;

  effective_permissions := coalesce(private.employee_effective_permissions(target_actor_id), array[]::text[]);
  if not ('documents.workspace.view' = any(effective_permissions))
    or (target_action = 'manage' and not ('hr.documents.manage' = any(effective_permissions)))
    or (target_action = 'view' and not ('hr.documents.view' = any(effective_permissions) or 'hr.documents.manage' = any(effective_permissions)))
  then return false; end if;

  if exists (
    select 1 from public.employee_access_roles assigned
    join public.access_roles role on role.id = assigned.role_id
    where assigned.employee_id = target_actor_id and role.active and role.protected
      and role.code in ('human_resources', 'human_resources_employee')
  ) then return true; end if;

  return exists (
    select 1 from private.hr_separation_admin_designations designation
    join public.employees employee on employee.id = designation.employee_id
    join public.access_roles role on role.code = 'system_admin' and role.active and role.system_role and role.protected
    where employee.id = target_actor_id and designation.revoked_at is null
      and (target_action = 'view' or designation.can_manage)
      and (role.base_app_role = employee.role or exists (
        select 1 from public.employee_access_roles assigned
        where assigned.employee_id = employee.id and assigned.role_id = role.id
      ))
  );
end
$vault_acl$;

revoke all on function private.hr_separation_vault_allows(uuid, text) from public, anon, authenticated, service_role;

create function private.guard_hr_separation_filing()
returns trigger
language plpgsql
security definer
set search_path = ''
as $filing$
declare linked_version private.hr_document_versions%rowtype;
begin
  if new.current_version_id is not null then
    select version.* into linked_version from private.hr_document_versions version where version.id = new.current_version_id;
    if (new.vault_code = 'hr-separation' or linked_version.storage_bucket = 'hr-separation')
      and (linked_version.document_id is distinct from new.id or linked_version.storage_bucket is distinct from new.vault_code)
    then raise check_violation using message = 'A Separation document and its versions cannot be linked across records or vaults.'; end if;
  end if;
  if new.vault_code = 'hr-separation'
    and (new.employee_visible is distinct from false or new.manager_visible is distinct from false)
  then raise check_violation using message = 'Separation records cannot be made visible to an employee or manager.'; end if;
  if tg_op = 'UPDATE' then
    if (old.vault_code = 'hr-separation' or new.vault_code = 'hr-separation')
      and row(new.vault_code, new.employee_id, new.category, new.access_classification)
        is distinct from row(old.vault_code, old.employee_id, old.category, old.access_classification)
    then raise check_violation using message = 'Separation filing identity and classification cannot be changed.'; end if;
    if row(new.vault_code, new.employee_id, new.category, new.access_classification)
       is not distinct from row(old.vault_code, old.employee_id, old.category, old.access_classification)
    then return new; end if;
  end if;

  if new.vault_code = 'hr-separation' then
    if new.category is distinct from 'separation' or new.employee_id is null
      or new.access_classification is distinct from 'highly_restricted'
    then raise check_violation using message = 'Separation records must be highly restricted and filed to an employee under Separation.'; end if;
    if not private.hr_separation_vault_allows(new.created_by, 'manage') then
      raise insufficient_privilege using message = 'Management access to the Separation vault is required.';
    end if;
  elsif lower(btrim(new.category)) = 'separation' then
    raise check_violation using message = 'Separation records must use the protected Separation vault.';
  end if;
  return new;
end
$filing$;

create trigger hr_documents_separation_filing_guard
  before insert or update of vault_code, employee_id, category, access_classification, current_version_id, employee_visible, manager_visible on private.hr_documents
  for each row execute function private.guard_hr_separation_filing();

create function private.guard_hr_separation_document_version()
returns trigger
language plpgsql
security definer
set search_path = ''
as $filing$
declare target_is_separation boolean;
begin
  select exists (select 1 from private.hr_documents document where document.id = new.document_id and document.vault_code = 'hr-separation')
    into target_is_separation;

  if target_is_separation or new.storage_bucket = 'hr-separation' then
    if not target_is_separation or new.storage_bucket is distinct from 'hr-separation'
      or new.detected_mime_type is distinct from 'application/pdf'
    then raise check_violation using message = 'Separation versions must be PDFs in the protected Separation bucket.'; end if;
    if not private.hr_separation_vault_allows(new.uploaded_by, 'manage') then
      raise insufficient_privilege using message = 'Management access to the Separation vault is required.';
    end if;
  end if;
  if tg_op = 'UPDATE' then
    if old.storage_bucket = 'hr-separation'
      and row(new.document_id, new.storage_bucket) is distinct from row(old.document_id, old.storage_bucket)
    then raise check_violation using message = 'A Separation version cannot be moved.'; end if;
  end if;
  return new;
end
$filing$;

create trigger hr_documents_separation_version_guard
  before insert or update of document_id, storage_bucket, detected_mime_type on private.hr_document_versions
  for each row execute function private.guard_hr_separation_document_version();

create function private.guard_hr_separation_association()
returns trigger
language plpgsql
security definer
set search_path = ''
as $association$
declare row_data jsonb := to_jsonb(new); linked_id uuid; field_name text; field_index integer;
  category_changed boolean := true; protected_reference boolean := false;
begin
  if tg_op = 'UPDATE' then category_changed := (row_data ->> 'category') is distinct from (to_jsonb(old) ->> 'category'); end if;
  for field_index in 0..tg_nargs - 1 loop
    field_name := tg_argv[field_index];
    linked_id := nullif(row_data ->> field_name, '')::uuid;
    if linked_id is null then continue; end if;
    if field_name like '%version_id' then
      protected_reference := protected_reference or exists (
        select 1 from private.hr_document_versions version where version.id = linked_id and version.storage_bucket = 'hr-separation'
      );
    else
      protected_reference := protected_reference or exists (
        select 1 from private.hr_documents document where document.id = linked_id and document.vault_code = 'hr-separation'
      );
    end if;
  end loop;
  if row_data ->> 'vault_code' = 'hr-separation'
    or (tg_table_name = 'hr_document_requests' and category_changed and lower(btrim(row_data ->> 'category')) = 'separation')
    or protected_reference then
    if tg_table_name = 'hr_document_access_grants' and row_data ->> 'authorization_source' = 'permission'
      and private.hr_separation_vault_allows((row_data ->> 'actor_employee_id')::uuid, 'view')
      and exists (
        select 1 from private.hr_documents document
        join private.hr_document_versions version on version.id = document.current_version_id
          and version.document_id = document.id and version.storage_bucket = 'hr-separation'
        where document.id = (row_data ->> 'document_id')::uuid and document.vault_code = 'hr-separation'
          and version.id = (row_data ->> 'version_id')::uuid
      )
    then return new; end if;
    raise check_violation using message = 'Separation documents may not be sent, assigned, shared, or used as sources.';
  end if;
  return new;
end
$association$;

create trigger hr_separation_no_document_requests before insert or update of vault_code, category, linked_document_id
  on private.hr_document_requests for each row execute function private.guard_hr_separation_association('linked_document_id');
create trigger hr_separation_no_file_assignments before insert or update of document_id, version_id
  on private.hr_document_assignments for each row execute function private.guard_hr_separation_association('document_id', 'version_id');
create trigger hr_separation_no_file_completion_evidence before insert or update of document_id, version_id
  on private.hr_document_completion_evidence for each row execute function private.guard_hr_separation_association('document_id', 'version_id');
create trigger hr_separation_no_document_shares before insert or update of document_id
  on private.document_associations for each row execute function private.guard_hr_separation_association('document_id');
create trigger hr_separation_no_signature_envelopes before insert or update of document_id, document_version_id, final_document_version_id
  on private.signature_envelopes for each row execute function private.guard_hr_separation_association('document_id', 'document_version_id', 'final_document_version_id');
create trigger hr_separation_no_template_source before insert or update of source_document_id, source_version_id
  on private.document_template_versions for each row execute function private.guard_hr_separation_association('source_document_id', 'source_version_id');
create trigger hr_separation_no_library_source before insert or update of source_document_id, source_version_id
  on private.hr_template_library_items for each row execute function private.guard_hr_separation_association('source_document_id', 'source_version_id');
create trigger hr_separation_no_training_source before insert or update of source_document_id
  on public.training_course_versions for each row execute function private.guard_hr_separation_association('source_document_id');
create trigger hr_separation_no_lifecycle_attachment before insert or update of source_document_id
  on private.hr_lifecycle_document_links for each row execute function private.guard_hr_separation_association('source_document_id');
create trigger hr_separation_access_grant_guard before insert or update of document_id, version_id, actor_employee_id, authorization_source
  on private.hr_document_access_grants for each row execute function private.guard_hr_separation_association('document_id', 'version_id');

revoke all on function private.guard_hr_separation_filing(), private.guard_hr_separation_document_version(),
  private.guard_hr_separation_association() from public, anon, authenticated, service_role;

-- Change only the exact established authorization/read clauses, preserving API
-- identities, defaults, ACLs, storage and unrelated checkpoints. A different
-- live predecessor is a preflight error, not a license to broaden the patch.
create function pg_temp.patch_hr_separation_function(target regprocedure, old_sql text, new_sql text, expected integer)
returns void language plpgsql set search_path = '' as $patch$
declare original text := replace(pg_catalog.pg_get_functiondef(target), chr(13), ''); revised text;
begin
  revised := replace(original, old_sql, new_sql);
  if original is null or revised = original
    or (length(original) - length(replace(original, old_sql, ''))) / length(old_sql) <> expected
  then raise exception 'Unexpected Separation predecessor for %.', target; end if;
  execute revised;
end
$patch$;

select pg_temp.patch_hr_separation_function(
  'private.service_require_hr_document_permission(uuid,text,text)'::regprocedure,
  $before$  if target_action = 'manage'
    and vault_record.manage_permission$before$,
  $after$  if vault_record.code = 'hr-separation' then
    if not private.hr_separation_vault_allows(target_actor_id, target_action) then
      raise insufficient_privilege using message = 'Access to the Separation vault is required.';
    end if;
    return;
  end if;
  if target_action = 'manage'
    and vault_record.manage_permission$after$, 1);

select pg_temp.patch_hr_separation_function(
  'private.require_hr_document_permission(text,text)'::regprocedure,
  $before$  if required_permission not in ('hr.documents.view', 'hr.documents.manage')$before$,
  $after$  if target_vault = 'hr-separation' then
    if not private.hr_separation_vault_allows(actor_id, target_action) then
      raise insufficient_privilege using message = 'Access to the Separation vault is required.';
    end if;
    return actor_id;
  end if;
  if required_permission not in ('hr.documents.view', 'hr.documents.manage')$after$, 1);

select pg_temp.patch_hr_separation_function(
  'private.document_studio_can_view_document(uuid,uuid,text[])'::regprocedure,
  '  if document_vault.code is null then',
  $after$  if document_vault.code is null or document_vault.code = 'hr-separation' then$after$, 1);

select pg_temp.patch_hr_separation_function(
  'public.service_begin_hr_document_upload(uuid,uuid,uuid,text,text,text,text,text,text,text,text,text,text,bigint,text,uuid,text,text)'::regprocedure,
  $before$  if existing_result is not null then return existing_result; end if;$before$,
  $after$  if target_vault_code = 'hr-separation' and (
    target_employee_id is null or target_category is distinct from 'separation'
    or target_access_classification is distinct from 'highly_restricted'
    or target_detected_mime_type is distinct from 'application/pdf'
  ) then raise check_violation using message = 'Invalid protected Separation upload metadata.'; end if;
  if target_vault_code <> 'hr-separation' and lower(btrim(target_category)) = 'separation' then
    raise check_violation using message = 'Separation records must use the protected Separation vault.';
  end if;
  if existing_result is not null then
    if (target_vault_code = 'hr-separation' or existing_result ->> 'bucket' = 'hr-separation') and not exists (
      select 1 from private.hr_document_upload_operations operation
      join private.hr_documents document on document.id = operation.document_id
      join private.hr_document_versions version on version.id = operation.version_id and version.document_id = document.id
      where operation.id = (existing_result ->> 'operationId')::uuid
        and operation.actor_employee_id = target_actor_id and version.uploaded_by = target_actor_id
        and operation.vault_code = 'hr-separation' and target_vault_code = 'hr-separation'
        and operation.storage_bucket = 'hr-separation' and version.storage_bucket = 'hr-separation'
        and document.vault_code = 'hr-separation' and document.employee_id = target_employee_id
        and (target_document_id = document.id or (target_document_id is null and version.version_number = 1))
        and document.title = target_title and document.category = target_category
        and document.description is not distinct from target_description
        and version.original_filename = target_original_filename
        and version.sanitized_filename = target_sanitized_filename
        and version.declared_mime_type = target_declared_mime_type and version.detected_mime_type = target_detected_mime_type
        and version.size_bytes = target_size_bytes and version.sha256_checksum = target_sha256_checksum
        and version.replacement_reason is not distinct from target_replacement_reason
    ) then raise check_violation using message = 'The protected upload cannot be retried with different details.'; end if;
    return existing_result;
  end if;$after$, 1);

select pg_temp.patch_hr_separation_function(
  'public.service_begin_hr_document_upload(uuid,uuid,uuid,text,text,text,text,text,text,text,text,text,text,bigint,text,uuid,text,text)'::regprocedure,
  $before$      raise check_violation using message = 'Replacement versions must remain in the same vault.';
    end if;$before$,
  $after$      raise check_violation using message = 'Replacement versions must remain in the same vault.';
    end if;
    if target_vault_code = 'hr-separation' and (
      document_record.employee_id is distinct from target_employee_id or document_record.title is distinct from target_title
      or document_record.category is distinct from target_category or document_record.description is distinct from target_description
    ) then raise check_violation using message = 'A Separation replacement must retain the same employee and filing details.'; end if;$after$, 1);

select pg_temp.patch_hr_separation_function(
  'public.service_consume_hr_document_access_grant(uuid,text,text)'::regprocedure,
  $before$  if grant_record.authorization_source='permission' then$before$,
  $after$  if document_record.vault_code = 'hr-separation' and grant_record.authorization_source <> 'permission' then
    raise insufficient_privilege using message = 'Separation documents require protected vault access.';
  end if;
  if grant_record.authorization_source='permission' then$after$, 1);

select pg_temp.patch_hr_separation_function(
  'public.service_get_hr_document_workspace(uuid,text,uuid,text,boolean,integer,integer)'::regprocedure,
  '  effective_permissions text[];',
  $after$  effective_permissions text[];
  separation_view boolean := private.hr_separation_vault_allows(target_actor_id, 'view');
  separation_manage boolean := private.hr_separation_vault_allows(target_actor_id, 'manage');$after$, 1);

select pg_temp.patch_hr_separation_function(
  'public.service_get_hr_document_workspace(uuid,text,uuid,text,boolean,integer,integer)'::regprocedure,
  $before$vault.manage_permission = 'hr.documents.manage'$before$,
  $after$(case when vault.code = 'hr-separation' then separation_manage else vault.manage_permission = 'hr.documents.manage' end)$after$, 3);

select pg_temp.patch_hr_separation_function(
  'public.service_get_hr_document_workspace(uuid,text,uuid,text,boolean,integer,integer)'::regprocedure,
  $before$or vault.manage_permission = any(effective_permissions)$before$,
  $after$or (vault.code <> 'hr-separation' and vault.manage_permission = any(effective_permissions))$after$, 6);

select pg_temp.patch_hr_separation_function(
  'public.service_get_hr_document_workspace(uuid,text,uuid,text,boolean,integer,integer)'::regprocedure,
  $before$vault.view_permission in ('hr.documents.view', 'hr.documents.manage')$before$,
  $after$(case when vault.code = 'hr-separation' then separation_view else vault.view_permission in ('hr.documents.view', 'hr.documents.manage') end)$after$, 3);

select pg_temp.patch_hr_separation_function(
  'public.service_get_hr_document_workspace(uuid,text,uuid,text,boolean,integer,integer)'::regprocedure,
  $before$or vault.view_permission = any(effective_permissions)$before$,
  $after$or (vault.code <> 'hr-separation' and vault.view_permission = any(effective_permissions))$after$, 3);

select pg_temp.patch_hr_separation_function(
  'public.service_get_hr_document_workspace(uuid,text,uuid,text,boolean,integer,integer)'::regprocedure,
  $before$join authorized_vaults vault on vault.code = document.vault_code and (vault.can_view or vault.can_manage)$before$,
  $after$join authorized_vaults vault on vault.code = document.vault_code and (vault.can_view or vault.can_manage)
      and (document.vault_code <> 'hr-separation' or target_vault_code = 'hr-separation')$after$, 2);

-- The employee picker for filing a completed separation must continue to work
-- after offboarding. This extension applies only to the explicit managed vault.
select pg_temp.patch_hr_separation_function(
  'public.service_get_hr_document_workspace(uuid,text,uuid,text,boolean,integer,integer)'::regprocedure,
  $before$  where employee.status in ('active', 'onboarding', 'leave');$before$,
  $after$  where employee.status in ('active', 'onboarding', 'leave')
    or (target_vault_code = 'hr-separation' and separation_manage and employee.status = 'separated');$after$, 1);

select pg_temp.patch_hr_separation_function(
  'public.get_hr_people_record(uuid)'::regprocedure,
  $before$document.employee_id = employee.id and document.archived_at is null$before$,
  $after$document.employee_id = employee.id and document.archived_at is null and document.vault_code <> 'hr-separation'$after$, 2);

select pg_temp.patch_hr_separation_function(
  'private.hr_onboarding_task_source_status(uuid)'::regprocedure,
  $before$document.employee_id=target_employee_id and document.archived_at is null$before$,
  $after$document.employee_id=target_employee_id and document.archived_at is null and document.vault_code <> 'hr-separation'$after$, 1);

select pg_temp.patch_hr_separation_function(
  'private.hr_onboarding_enforce_task_evidence()'::regprocedure,
  $before$        and document.archived_at is null$before$,
  $after$        and document.archived_at is null and document.vault_code <> 'hr-separation'$after$, 1);

select pg_temp.patch_hr_separation_function(
  'public.get_hr_document_vault_readiness()'::regprocedure,
  'where vault.active',
  $after$where vault.active and vault.code <> 'hr-separation'$after$, 1);

select pg_temp.patch_hr_separation_function(
  'public.get_hr_document_vault_readiness()'::regprocedure,
  'vault on vault.active and (',
  $after$vault on vault.active and vault.code <> 'hr-separation' and ($after$, 1);

drop function pg_temp.patch_hr_separation_function(regprocedure, text, text, integer);

notify pgrst, 'reload schema';
commit;
