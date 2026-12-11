begin read only;
set local statement_timeout='5s';
set local lock_timeout='1s';

do $postflight$
declare proof oid:=to_regprocedure('public.service_can_send_work_dispatch_alert(uuid)'); index_name text;
begin
  if md5(replace(pg_get_functiondef('private.preferred_delivery_email(text,text)'::regprocedure),chr(13),''))
    is distinct from 'd4fbf5510bffe6cc09f7386901aaa546' then
    raise exception 'The canonical account email selector changed.';
  end if;
  if not exists(select 1 from pg_proc where oid=proof and prosecdef and proconfig=array['search_path=""']::text[])
    or not has_function_privilege('service_role',proof,'execute')
    or has_function_privilege('anon',proof,'execute')
    or has_function_privilege('authenticated',proof,'execute') then
    raise exception 'Dispatch work-mail proof permissions are not service-only.';
  end if;
  if (select count(*) from private.operational_email_delivery_control)<>1
    or has_table_privilege('service_role','private.operational_email_delivery_control','select,insert,update,delete')
    or has_table_privilege('authenticated','private.operational_email_delivery_control','select,insert,update,delete')
    or has_table_privilege('anon','private.operational_email_delivery_control','select,insert,update,delete') then
    raise exception 'Work-mail control is not private or has invalid cardinality.';
  end if;
  if not exists(select 1 from pg_trigger where tgrelid='private.operational_email_delivery_control'::regclass
    and tgname='operational_email_work_window_prevent_backdate' and tgenabled='O') then
    raise exception 'The work-mail creation-window fence is not enabled.';
  end if;
  if not exists(select 1 from pg_trigger where tgrelid='private.operational_email_delivery_control'::regclass
    and tgname='operational_email_continuous_work_guard' and tgenabled='O'
    and tgfoid=to_regprocedure('private.guard_continuous_operational_work_email()')) then
    raise exception 'The continuous work-mail activation guard is not enabled.';
  end if;
  foreach index_name in array array['private.operational_email_current_address_idx',
    'private.operational_work_email_company_contact_idx','private.operational_work_email_personal_contact_idx'] loop
    if not exists(select 1 from pg_index where indexrelid=to_regclass(index_name) and indisvalid and indisready) then
      raise exception 'Operational mail contact index is unavailable: %',index_name;
    end if;
  end loop;
end $postflight$;

-- Configuration only; never expose recipient identities, addresses or mail.
select guarded_enabled,work_email_since,work_email_until,work_email_continuous,
  coalesce(guarded_enabled and statement_timestamp()>=work_email_since
    and (work_email_continuous or statement_timestamp()<work_email_until),false) as work_email_active
from private.operational_email_delivery_control;
rollback;
