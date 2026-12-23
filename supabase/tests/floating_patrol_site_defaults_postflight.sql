-- Catalog-only checks; no policy, template or operational record is read.
do $postflight$
declare
  helper regprocedure := 'private.floating_patrol_site_defaults_v1(jsonb,uuid)'::regprocedure;
  routine regprocedure;
  caller text;
begin
  foreach routine in array array[helper, 'public.get_floating_patrol_post_scope_v2(uuid)'::regprocedure,
    'public.get_floating_patrol_scope_v2(uuid,uuid)'::regprocedure] loop
    if not exists (
      select 1 from pg_proc p where p.oid = routine and p.provolatile = 's'
        and p.prosecdef = (routine <> helper) and 'search_path=""' = any(p.proconfig)
        and (routine = helper or (position('siteDefaultHitCounts' in p.prosrc) > 0
          and position('private.floating_patrol_site_defaults_v1' in p.prosrc) > 0))
    ) then raise exception 'Unexpected patrol defaults reader: %', routine; end if;
    foreach caller in array array['anon','authenticated','service_role'] loop
      if has_function_privilege(caller,routine,'EXECUTE') is distinct from (caller = 'authenticated' and routine <> helper)
        then raise exception 'Unexpected execution privilege for % on %', caller, routine;
      end if;
    end loop;
  end loop;
end;
$postflight$;
