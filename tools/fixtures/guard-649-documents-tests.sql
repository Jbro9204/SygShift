-- Enrollment is not workforce access. Use real SygShift service routines.
alter table public.employees add column middle_name text;
set local fixture.role='service_role';
set local fixture.allowed='actions.self.view,documents.signatures.sign_own';
insert into private.hr_document_release_gate values(true,true);
insert into private.document_studio_release_gate values('signatures',true);
do $own$
declare
  hire uuid := '91000000-0000-4000-8000-000000000001';
  other uuid := '91000000-0000-4000-8000-000000000002';
  staff uuid := '10000000-0000-4000-8000-000000000001';
  doc uuid := gen_random_uuid();
  version uuid := gen_random_uuid();
  item uuid := gen_random_uuid();
  unrelated uuid := gen_random_uuid();
  envelope uuid := gen_random_uuid();
  signer uuid := gen_random_uuid();
  stranger uuid := gen_random_uuid();
  policy uuid := gen_random_uuid();
  result jsonb;
  old_timestamp timestamptz := clock_timestamp() - interval '31 minutes';
begin
  insert into public.employees(id,first_name,last_name,status) values(hire,'Own','Hire','onboarding'),(other,'Other','Hire','onboarding');
  insert into private.employee_accounts(employee_id) values(hire),(other),(staff);
  insert into private.hr_documents(id,current_version_id,vault_code,title) values(doc,version,'policies','Policy');
  insert into private.hr_document_versions(id,sha256_checksum,version_number,object_key) values(version,repeat('f',64),1,'private-fixture');
  insert into private.hr_document_requests(id,employee_id,status) values(gen_random_uuid(),hire,'pending');
  insert into private.hr_document_assignments(id,employee_id,document_id,version_id,status,requirement_type)
    values(item,hire,doc,version,'pending','acknowledgment'),(unrelated,other,doc,version,'pending','acknowledgment');
  insert into private.document_policies(id) values(policy);
  insert into private.signature_envelopes(id,document_id,document_version_id,status,policy_id,routing_mode)
    values(envelope,doc,version,'sent',policy,'parallel');
  insert into private.signature_recipients(id,employee_id,envelope_id,status)
    values(signer,hire,envelope,'pending'),(stranger,other,envelope,'pending');
  insert into private.signature_adoptions(id, employee_id, active) values(gen_random_uuid(),hire,true);
  assert not has_function_privilege('authenticated','public.service_get_my_hr_document_workspace(uuid)','execute');
  assert not has_function_privilege('anon','public.service_get_my_signature_workspace(uuid)','execute');
  assert not has_function_privilege('service_role','private.assigned_document_actor_v1(uuid,text,uuid)','execute');

  begin
    perform private.service_require_active_hr_document_employee(hire);
    raise exception 'Workforce document helper widened';
  exception when insufficient_privilege then null; end;
  begin
    perform private.document_studio_require_actor(hire);
    raise exception 'Document Studio helper widened';
  exception when insufficient_privilege then null; end;
  assert (public.service_get_my_hr_document_workspace(staff)->>'releaseState')='released';
  assert (public.service_get_my_signature_workspace(staff)->>'releaseState')='released';
  result := public.service_get_my_hr_document_workspace(hire);
  assert jsonb_array_length(result->'assignments')=1 and result#>>'{assignments,0,id}'=item::text and result->'requests'='[]'::jsonb;
  result := public.service_get_my_signature_workspace(hire);
  assert jsonb_array_length(result->'recipients')=1 and result#>>'{recipients,0,id}'=signer::text and result->'adoption'='null'::jsonb;
  assert (public.service_get_my_document_action_count(hire)->>'pendingCount')='2';

  begin
    perform public.service_get_my_hr_document_workspace(other);
    raise exception 'Unverified onboarding hire admitted';
  exception when insufficient_privilege then null; end;
  begin
    perform public.service_issue_my_hr_document_access_grant(hire,unrelated,'view',repeat('b',64),'authenticator',now(),'View');
    raise exception 'Granted another assignment';
  exception when insufficient_privilege then null; end;
  begin
    perform public.service_issue_my_signature_document_access_grant(hire,stranger,'view',repeat('b',64),'authenticator',now(),'View');
    raise exception 'Granted another recipient';
  exception when insufficient_privilege then null; end;
  begin
    perform public.service_record_signature_action(hire,stranger,'sign','{}'::jsonb,'v1',now(),'typed',null,'Own Hire',null,null,null,false,'Review','authenticator',now(),repeat('c',64));
    raise exception 'Allowed action for another recipient';
  exception when insufficient_privilege then null; end;
  begin
    perform public.service_issue_my_hr_document_access_grant(hire,item,'view',repeat('b',64),'authenticator',old_timestamp,'View');
    raise exception 'Granted an assignment without recent MFA';
  exception when insufficient_privilege then null; end;
  begin
    perform public.service_issue_my_signature_document_access_grant(hire,signer,'view',repeat('b',64),'security_key',old_timestamp,'View');
    raise exception 'Granted a signature without recent MFA';
  exception when insufficient_privilege then null; end;
  begin
    perform public.service_complete_hr_document_assignment(hire,item,'acknowledge','Own Hire',true,'authenticator',old_timestamp);
    raise exception 'Completed without recent MFA';
  exception when insufficient_privilege then null; end;
  assert not exists(select from private.hr_document_access_grants);

  perform public.service_issue_my_hr_document_access_grant(hire,item,'view',repeat('b',64),'authenticator',now(),'View');
  perform public.service_issue_my_signature_document_access_grant(hire,signer,'view',repeat('a',64),'security_key',now(),'View');
  update private.hr_documents set vault_code='hr-separation';
  assert (public.service_get_my_document_action_count(hire)->>'pendingCount')='0';
  assert public.service_get_my_signature_workspace(hire)->'recipients'='[]'::jsonb;
  assert public.service_get_my_hr_document_workspace(hire)->'assignments'='[]'::jsonb;
  begin
    perform public.service_consume_hr_document_access_grant(hire,repeat('b',64));
    raise exception 'Consumed a protected Separation record';
  exception when insufficient_privilege then null; end;
  update private.hr_documents set vault_code='policies',employee_id=other;
  assert (public.service_get_my_document_action_count(hire)->>'pendingCount')='0';
  update private.hr_documents set employee_id=null;
  perform set_config('fixture.allowed','actions.self.view',true);
  begin
    perform public.service_consume_hr_document_access_grant(hire,repeat('a',64));
    raise exception 'Consumed a signature after losing permission';
  exception when insufficient_privilege then null; end;
  perform set_config('fixture.allowed','',true);
  begin
    perform public.service_consume_hr_document_access_grant(hire,repeat('b',64));
    raise exception 'Consumed an assignment after losing permission';
  exception when insufficient_privilege then null; end;
  perform set_config('fixture.allowed','actions.self.view,documents.signatures.sign_own',true);
  update private.signature_recipients set status='reassigned' where id=signer;
  begin
    perform public.service_consume_hr_document_access_grant(hire,repeat('a',64));
    raise exception 'Consumed a reassigned signature';
  exception when insufficient_privilege then null; end;
  update private.signature_recipients set status='pending' where id=signer;
  assert public.service_consume_hr_document_access_grant(hire,repeat('a',64))->>'objectKey'='private-fixture';
  assert public.service_consume_hr_document_access_grant(hire,repeat('b',64))->>'objectKey'='private-fixture';
  begin
    perform public.service_consume_hr_document_access_grant(hire,repeat('a',64));
    raise exception 'Consumed grant twice';
  exception when insufficient_privilege then null; end;

  result := public.service_complete_hr_document_assignment(hire,item,'acknowledge','Own Hire',true,'authenticator',now());
  assert result->>'status'='completed' and result->>'id'=item::text;
  assert (select count(*) from private.hr_document_completion_evidence where employee_id=hire and assignment_id=item)=1;
  assert (select status from private.hr_document_assignments where id=unrelated)='pending';
  update private.signature_envelopes set status='completed',final_document_version_id=version;
  insert into private.signature_audit_certificates(id,envelope_id,object_key) values(gen_random_uuid(),envelope,'own-certificate');
  begin
    perform public.service_get_signature_audit_certificate_access(hire,envelope,'Receipt','security_key',now());
    raise exception 'Certificate admitted without own completed signature';
  exception when insufficient_privilege then null; end;
  update private.signature_recipients set status='completed' where id=signer;
  assert public.service_get_signature_audit_certificate_access(hire,envelope,'Receipt','security_key',now())->>'objectKey'='own-certificate';
  perform set_config('fixture.role','authenticated',true);
  begin
    perform public.service_get_my_signature_workspace(hire);
    raise exception 'Accepted non-service session';
  exception when insufficient_privilege then null; end;
end
$own$;
