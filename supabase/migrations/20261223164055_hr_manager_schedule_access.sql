begin;
set local lock_timeout = '4s';
set local statement_timeout = '30s';

-- Extend the existing additive HR Manager role. The draft and employee-scoped
-- RPCs use schedule.manage; full-week publication uses schedule.publish.
-- Keep the normal MFA, account, checkpoint and individual-deny projections.
do $access$
declare
  manager_id uuid;
  needed constant text[] := array['schedule.manage','schedule.publish'];
  original text[];
  resulting text[];
begin
  -- Serialize with the Access Control role editor. Do not guess a replacement
  -- role or grant missing unrelated prerequisites if the baseline has changed.
  select id into strict manager_id from public.access_roles
    where code = 'human_resources' and protected and active and mfa_required
      and not system_role and base_app_role is null for update;

  if (select count(*) from public.permission_catalog
      where code = any(needed) and active and requires_mfa) <> 2 then
    raise exception 'Both active MFA-protected scheduling permissions are required.';
  end if;

  select array_agg(permission_code order by permission_code) into original
    from public.access_role_permissions where role_id = manager_id and enabled;
  if (original @> array['apps.sygshift.access','requests.view','requests.manage','schedule.view']) is not true then
    raise exception 'Review missing HR Manager scheduling or time-off prerequisites before adding access.';
  end if;
  if original @> needed then return; end if;

  insert into public.access_role_permissions(role_id,permission_code,enabled)
    select manager_id, code, true from unnest(needed) p(code)
    on conflict (role_id,permission_code) do nothing;

  select array_agg(permission_code order by permission_code) into resulting
    from public.access_role_permissions where role_id = manager_id and enabled;
  -- A deliberately disabled role grant is not an absent grant. Fail closed
  -- instead of overriding a more recent administrative decision.
  if resulting is distinct from array(select distinct code from unnest(original || needed) p(code) order by code) then
    raise exception 'HR Manager schedule access changed unexpectedly. Review role permissions before retrying.';
  end if;

  insert into private.audit_events(schema_name,table_name,operation,row_id,old_record,new_record)
    values ('public','access_role_permissions','UPDATE',manager_id::text,
      jsonb_build_object('permissionCodes',original),
      jsonb_build_object('permissionCodes',resulting,'migration','20261223164055_hr_manager_schedule_access'));
end
$access$;

commit;
