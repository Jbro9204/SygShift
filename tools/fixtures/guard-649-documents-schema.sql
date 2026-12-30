-- Synthetic structures for the established SygShift service routines.
create function auth.role() returns text language sql stable as $$ select current_setting('fixture.role',true) $$;
create function auth.jwt() returns jsonb language sql stable as $$ select jsonb_build_object('role',auth.role()) $$;
create table private.employee_accounts(employee_id uuid, disabled_at timestamptz);
create table private.hr_document_release_gate(singleton boolean, enabled boolean);
create table private.document_studio_release_gate(gate text, enabled boolean);
create table private.hr_documents(id uuid primary key, current_version_id uuid, employee_id uuid, archived_at timestamptz, vault_code text, title text, category text);
create table private.hr_document_versions(id uuid primary key, sha256_checksum text, version_number integer, storage_bucket text, object_key text, sanitized_filename text, detected_mime_type text);
create table private.hr_document_assignments(
  id uuid primary key, employee_id uuid, document_id uuid, version_id uuid, status text,
  requirement_type text, statement_snapshot text, due_date date, created_at timestamptz, completed_at timestamptz,
  updated_at timestamptz, completion_evidence_id uuid
);
create table private.hr_document_requests(
  id uuid primary key, employee_id uuid, title text, category text, instructions text, due_date date,
  status text, created_at timestamptz, reviewed_at timestamptz, review_note text
);
create table private.hr_document_access_grants(
  id uuid primary key default gen_random_uuid(), token_hash text unique, actor_employee_id uuid,
  document_id uuid, version_id uuid, action text, mfa_method text, mfa_verified_at timestamptz, reason text,
  request_id text, expires_at timestamptz, authorization_source text, assignment_id uuid,
  signature_recipient_id uuid, consumed_at timestamptz
);
create table private.hr_document_access_events(document_id uuid, version_id uuid, action text, actor_employee_id uuid, request_id text, reason text, metadata jsonb);
create table private.hr_document_completion_evidence(
  id uuid primary key default gen_random_uuid(), assignment_id uuid, employee_id uuid, document_id uuid, version_id uuid,
  completion_action text, legal_name_snapshot text, statement_snapshot text, version_checksum_snapshot text,
  authentication_method text, authentication_verified_at timestamptz, request_id text, metadata jsonb
);
create table private.hr_document_assignment_events(assignment_id uuid, action text, actor_employee_id uuid, reason text, metadata jsonb);
create table private.document_policies(id uuid primary key, consent_text text, consent_version text, allows_decline boolean, allows_correction_request boolean);
create table private.signature_recipients(
  id uuid primary key, employee_id uuid, envelope_id uuid, status text, routing_order integer,
  recipient_role text, required_action text, authentication_tier text
);
create table private.signature_envelopes(
  id uuid primary key, document_id uuid, document_version_id uuid, final_document_version_id uuid,
  status text, policy_id uuid, title text, expires_at timestamptz, sent_at timestamptz, completed_at timestamptz,
  routing_mode text, template_version_id uuid, created_at timestamptz
);
create table private.signature_adoptions(id uuid primary key, employee_id uuid, active boolean, method text, style_code text, display_name text, created_at timestamptz);
create table private.signature_audit_certificates(id uuid primary key, envelope_id uuid, storage_bucket text, object_key text, filename text, checksum text);
create table private.document_field_definitions(
  id uuid, template_version_id uuid, signer_role_code text, field_key text, field_type text,
  label text, description text, page_number integer, x_ratio numeric, y_ratio numeric, width_ratio numeric,
  height_ratio numeric, tab_order integer, required boolean, read_only boolean, semantic_mapping text,
  authoritative boolean, sensitive boolean, validation_rules jsonb, options jsonb
);
create function private.hr_document_latest_scan_state(uuid) returns text language sql stable as $$ select 'clean'::text $$;
create function private.employee_effective_permissions(uuid) returns text[] language sql stable as $$ select array['documents.signatures.sign_own'] $$;
-- Sygilant owns the first-login eligibility contract. Explicitly model allow, revoke and limited grants.
create function private.hr_onboarding_service_self_permissions(uuid) returns text[] language sql stable as $$
  select case when auth.role()='service_role' and $1='91000000-0000-4000-8000-000000000001'::uuid
    then string_to_array(current_setting('fixture.allowed',true),',') else array[]::text[] end
$$;
