begin read only;
set local statement_timeout = '5s';
set local lock_timeout = '1s';

do $postflight$
begin
  if (select count(*) from private.operational_email_delivery_control) <> 1
    or has_table_privilege('service_role','private.operational_email_delivery_control','select,insert,update,delete')
    or has_table_privilege('authenticated','private.operational_email_delivery_control','select,insert,update,delete')
    or has_table_privilege('anon','private.operational_email_delivery_control','select,insert,update,delete') then
    raise exception 'Work-first delivery control is not private or has invalid cardinality.';
  end if;
  if not exists (
    select 1 from pg_trigger t
    where t.tgrelid = 'private.operational_email_delivery_control'::regclass
      and t.tgname = 'operational_email_work_first_cutoff_guard' and t.tgenabled = 'O'
      and t.tgfoid = to_regprocedure('private.guard_operational_work_first_cutoff()')
  ) then
    raise exception 'The operational work-first cutoff guard is not enabled.';
  end if;
end $postflight$;

select guarded_enabled, work_email_since, work_email_until, work_email_continuous, operational_work_first_since,
  coalesce(operational_work_first_since <= statement_timestamp()
    and private.operational_work_email_window_contains(statement_timestamp()),false) as work_first_active
from private.operational_email_delivery_control
where id;

rollback;
