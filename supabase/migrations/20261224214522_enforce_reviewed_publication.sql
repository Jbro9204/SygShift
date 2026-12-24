begin;
set local lock_timeout = '4s';
set local statement_timeout = '30s';

-- Retain both implementation functions for the reviewed wrappers, but
-- retire the old direct API after both clients have switched to review.
-- No schedule rows, notifications or acknowledgments are touched here.
revoke all on function
  public.publish_schedule_draft(uuid),
  public.publish_employee_schedule_slice(uuid,uuid)
from public, anon, authenticated, service_role;

do $publication$
declare
  endpoint regprocedure;
  implementation regprocedure;
  wrapper_owner oid;
begin
  for endpoint, implementation in values
    ('public.publish_schedule_draft_v2(uuid,text)'::regprocedure,
     'public.publish_schedule_draft(uuid)'::regprocedure),
    ('public.publish_employee_schedule_slice_v2(uuid,uuid,text)'::regprocedure,
     'public.publish_employee_schedule_slice(uuid,uuid)'::regprocedure)
  loop
    select p.proowner into strict wrapper_owner
    from pg_proc p
    where p.oid = endpoint and p.prosecdef
      and p.prosrc like '%private.publish_reviewed_schedule_v1(%';
    if has_function_privilege('authenticated', implementation, 'execute')
      or has_function_privilege('anon', implementation, 'execute')
      or has_function_privilege('service_role', implementation, 'execute')
      or not has_function_privilege('authenticated', endpoint, 'execute')
      or not has_function_privilege(wrapper_owner, implementation, 'execute')
      or not has_function_privilege(wrapper_owner,
        'private.publish_reviewed_schedule_v1(uuid,uuid,text)', 'execute')
      or not has_function_privilege('authenticated',
        'public.get_schedule_publish_impact_v1(uuid,uuid)', 'execute')
    then
      raise exception 'Publication permissions differ from the reviewed release. Verify both clients before retrying.';
    end if;
  end loop;
end
$publication$;

notify pgrst, 'reload schema';
commit;
