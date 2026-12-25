create function private.announcement_banner_record(integer) returns jsonb language sql as $$
  select jsonb_build_object('title','Title','message','Contact staff@example.com','ctaLabel','Display')
$$;
create function private.announcement_workspace_record(integer) returns jsonb language sql as $$
  select jsonb_build_object('title','Contact staff@example.com','message','Notice')
$$;
do $fixture$
declare
  reader text;
begin
  foreach reader in array array['get_active_announcement_banner','get_active_announcement_banners'] loop
    execute format($ddl$
      create function public.%I() returns jsonb language sql security definer set search_path='' as $read$
        select jsonb_agg(record) from (
          select private.announcement_banner_record(candidate) as record from (values(1)) x(candidate)
          union all
          select private.announcement_workspace_record(announcement) as record from (values(2)) x(announcement)
        ) notices
      $read$;
    $ddl$,reader);
  end loop;
end;
$fixture$;
create function public.get_employee_action_center() returns jsonb language sql security definer set search_path='' as $$
  select jsonb_build_object('title', acknowledgment.title_snapshot, 'body', acknowledgment.body_snapshot, 'active', true)
  from (values('me@example.com','Contact info@example.com')) acknowledgment(title_snapshot,body_snapshot)
$$;
