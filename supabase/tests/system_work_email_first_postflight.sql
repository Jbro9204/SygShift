begin read only;
set local statement_timeout='5s';

do $postflight$
begin
  if (select count(*) from private.operational_email_delivery_control)<>1 or not exists (
    select 1 from pg_trigger where tgrelid='private.operational_email_delivery_control'::regclass
      and tgname='operational_email_z_system_work_guard' and tgenabled='O'
      and tgfoid='private.guard_system_work_first_cutoff()'::regprocedure
  ) then raise exception 'Missing or invalid system work email guard.'; end if;
  if exists (
    select 1 from unnest(array['anon','authenticated','service_role']) as roles(role_name)
    where has_table_privilege(role_name,'private.operational_email_delivery_control','select,insert,update,delete')
      or has_function_privilege(role_name,'private.system_work_email_scope(jsonb,uuid)','execute')
      or has_function_privilege(role_name,'private.guard_system_work_first_cutoff()','execute')
      or has_function_privilege(role_name,'private.operational_email_address(jsonb,uuid)','execute')
      or has_function_privilege(role_name,'private.operational_work_email_for_job(jsonb,uuid,text)','execute')
      or has_function_privilege(role_name,'public.service_claim_operational_email_recipient(uuid,text,uuid)','execute')
        is distinct from (role_name='service_role')
  ) then raise exception 'System work email permissions changed.'; end if;
end $postflight$;

select guarded_enabled, work_email_continuous, operational_work_first_since, system_work_first_since,
  coalesce(system_work_first_since<=statement_timestamp() and work_email_continuous
    and private.operational_work_email_window_contains(statement_timestamp()),false) as system_work_first_active
from private.operational_email_delivery_control where id;

rollback;
