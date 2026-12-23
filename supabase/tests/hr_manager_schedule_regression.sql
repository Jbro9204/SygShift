-- No actual employee assignments or schedules. The disposable harness installs
-- the production role projection and session checks, then applies the grant twice.
begin;
set local plpgsql.check_asserts=on;
do $cases$
declare
  actor uuid := gen_random_uuid();
  account uuid := gen_random_uuid();
  hr_id uuid := (select id from public.access_roles where code='human_resources');
  prior text[] := array['apps.sygshift.access','requests.manage','requests.view','schedule.view'];
  expected text[] := array['apps.sygshift.access','requests.manage','requests.view','schedule.manage','schedule.publish','schedule.view'];
  evidence private.audit_events%rowtype;
begin
  select * into strict evidence from private.audit_events where table_name='access_role_permissions';
  assert evidence.operation='UPDATE' and evidence.row_id=hr_id::text;
  assert evidence.old_record->'permissionCodes'=to_jsonb(prior);
  assert evidence.new_record->'permissionCodes'=to_jsonb(expected);
  assert evidence.new_record->>'migration'='20261223164055_hr_manager_schedule_access';
  assert not exists(select 1 from public.employee_access_roles);
  assert not exists(select 1 from public.employee_permission_overrides);

  -- No primary Scheduler role: the additive grant alone must suffice.
  insert into public.employees(id,first_name,last_name,role) values(actor,'Test','Manager','guard');
  insert into private.employee_accounts(employee_id,auth_user_id,activated_at) values(actor,account,now());
  perform set_config('request.jwt.claim.sub',account::text,true);
  perform set_config('request.jwt.claims','{"aal":"aal2"}',true);
  insert into public.employee_access_roles select actor,id from public.access_roles where code='human_resources_employee';
  assert public.get_effective_permissions()=prior, 'Ordinary HR gained schedule management.';
  update public.employee_access_roles set role_id=hr_id where employee_id=actor;
  assert public.get_effective_permissions()=expected;
  assert private.can_manage_schedule_drafts() and public.has_effective_permission('schedule.publish');
  assert public.get_scheduler_roster_v1('2099-01-04') ? 'employees';

  perform set_config('request.jwt.claims','{"aal":"aal1"}',true);
  assert not private.can_manage_schedule_drafts() and not public.has_effective_permission('schedule.publish');
  perform set_config('request.jwt.claims','{"aal":"aal2"}',true);
  insert into public.employee_permission_overrides values(actor,'schedule.publish','deny',true);
  assert private.can_manage_schedule_drafts() and not public.has_effective_permission('schedule.publish');
  insert into public.employee_permission_overrides values(actor,'schedule.manage','deny',true);
  assert not private.can_manage_schedule_drafts();
  update public.employee_permission_overrides set active=false where employee_id=actor;
  update public.employees set status='separated' where id=actor;
  assert not private.can_manage_schedule_drafts() and not public.has_effective_permission('schedule.publish');
  update public.employees set status='active' where id=actor;
  update private.employee_accounts set disabled_at=now() where employee_id=actor;
  assert not private.can_manage_schedule_drafts() and not public.has_effective_permission('schedule.publish');
end
$cases$;
rollback;
