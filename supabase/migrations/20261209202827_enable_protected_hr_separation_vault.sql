begin;

-- Separate release step: run only after both app boundaries and the
-- independent Employee Preview exclusion have been verified in place.
do $enable_separation$
declare expected record; definition text;
begin
  if to_regclass('supabase_migrations.schema_migrations') is null then
    raise exception 'The shared migration ledger is unavailable.';
  end if;
  if not exists (select 1 from supabase_migrations.schema_migrations where version = '20261209202821') then
    raise exception 'The independent Employee Preview Separation fence must be applied before activation.';
  end if;
  for expected in select * from (values
    ('private.employee_preview_document_allowed_v1(uuid,text,text[],uuid,uuid)', 1),
    ('private.employee_preview_file_v1(text,uuid,uuid,text,text[])', 1),
    ('private.employee_preview_rows_v1(text,uuid,text,text[],jsonb,jsonb,integer,jsonb)', 4)
  ) definition(signature, occurrences) loop
    select source.prosrc into definition
      from pg_catalog.pg_proc source where source.oid = to_regprocedure(expected.signature);
    if definition is null
      or (length(definition)-length(replace(definition,'hr-separation','')))/length('hr-separation') <> expected.occurrences
    then raise exception 'The Employee Preview Separation fence is no longer verified: %.', expected.signature; end if;
  end loop;

  if not exists (
    select 1 from private.hr_document_vaults vault
    join storage.buckets bucket on bucket.id = vault.storage_bucket
    where vault.code = 'hr-separation' and not vault.active and vault.classification = 'highly_restricted'
      and vault.view_permission = 'hr.documents.separation' and vault.manage_permission = 'hr.documents.separation_manage'
      and vault.storage_bucket = 'hr-separation' and not bucket.public
      and vault.allowed_mime_types = array['application/pdf'] and bucket.allowed_mime_types = array['application/pdf']
  ) then raise exception 'The protected Separation vault or bucket is not in its verified release state.'; end if;
  if to_regprocedure('private.hr_separation_vault_allows(uuid,text)') is null
    or exists (select 1 from private.hr_separation_admin_designations)
    or exists (select 1 from private.hr_documents document where document.vault_code = 'hr-separation')
    or not exists (
      select 1 from pg_catalog.pg_policy
      where polrelid = 'storage.objects'::regclass and polname = 'hr_separation_no_direct_storage_access' and not polpermissive
    )
  then raise exception 'The Separation vault protection is incomplete or its initial state has changed.'; end if;
  if exists (
    select 1 from (values
      ('private.hr_documents'::regclass, 'hr_documents_separation_filing_guard'),
      ('private.hr_document_versions'::regclass, 'hr_documents_separation_version_guard'),
      ('private.hr_document_requests'::regclass, 'hr_separation_no_document_requests'),
      ('private.hr_document_assignments'::regclass, 'hr_separation_no_file_assignments'),
      ('private.hr_document_completion_evidence'::regclass, 'hr_separation_no_file_completion_evidence'),
      ('private.document_associations'::regclass, 'hr_separation_no_document_shares'),
      ('private.signature_envelopes'::regclass, 'hr_separation_no_signature_envelopes'),
      ('private.document_template_versions'::regclass, 'hr_separation_no_template_source'),
      ('private.hr_template_library_items'::regclass, 'hr_separation_no_library_source'),
      ('public.training_course_versions'::regclass, 'hr_separation_no_training_source'),
      ('private.hr_lifecycle_document_links'::regclass, 'hr_separation_no_lifecycle_attachment'),
      ('private.hr_document_access_grants'::regclass, 'hr_separation_access_grant_guard')
    ) guards(relation, trigger_name) where not exists (
      select 1 from pg_catalog.pg_trigger guard
        where guard.tgrelid = guards.relation and guard.tgname = guards.trigger_name and guard.tgenabled in ('O','A')
    )
  ) then raise exception 'A required Separation document guard is missing or disabled.'; end if;

  update private.hr_document_vaults set active = true where code = 'hr-separation' and not active;
  if not found then raise exception 'The protected Separation vault was not enabled.'; end if;
end
$enable_separation$;

notify pgrst, 'reload schema';
commit;
