begin;
set local lock_timeout = '3s';
set local statement_timeout = '30s';

-- Only anonymous counts of current Microsoft connection states. This reader
-- cannot fetch mail, change a connection or initiate a Microsoft sign-in.
create function public.get_microsoft_mail_health()
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare
  actor uuid := private.require_maintenance_admin();
begin
  if public.has_mfa() is not true or public.has_effective_permission('admin.maintenance.manage') is not true
    or not exists (select 1 from public.employees e where e.id=actor and e.role='admin' and e.status='active')
  then
    raise insufficient_privilege using message='An authorized administrator with verification is required.';
  end if;
  return (
    select jsonb_build_object(
      'active',count(*) filter(where c.status='active'),
      'actionRequired',count(*) filter(where c.status='action_required'),
      'reauthorizationRequired',count(*) filter(where c.status='action_required'
        and c.action_required_code='microsoft_reauthentication_required'),
      'other',count(*) filter(where c.status is null or c.status not in ('active','action_required'))
    )
    from public.sygilant_mail_connections c where c.provider='microsoft' and c.revoked_at is null
  );
end
$$;
revoke all on function public.get_microsoft_mail_health() from public,anon,authenticated,service_role;
grant execute on function public.get_microsoft_mail_health() to authenticated;
notify pgrst,'reload schema';
commit;
