-- Catalog-only verification. Safe after installation and during a rollback rehearsal.
do $postflight$
declare
  relation regclass;
  candidate record;
  rpc regprocedure;
  caller text;
begin
  foreach relation in array array['private.floating_patrol_post_policy_properties'::regclass,
      'private.floating_patrol_scope_properties'::regclass] loop
    if not exists (
      select 1 from pg_class c join pg_attribute a on a.attrelid = c.oid
      where c.oid = relation and c.relrowsecurity and c.relforcerowsecurity
        and a.attname = 'hit_count' and a.atttypid = 'smallint'::regtype
        and not a.attisdropped and not a.attnotnull and not a.atthasdef
        and exists (select 1 from pg_constraint constraint_row where constraint_row.conrelid = c.oid
          and constraint_row.contype = 'c' and constraint_row.convalidated and a.attnum = any(constraint_row.conkey))
        and exists (select 1 from pg_trigger t where t.tgrelid = c.oid and t.tgenabled in ('O','A')
          and t.tgfoid = 'private.reject_floating_patrol_scope_history_change_v1()'::regprocedure)
    ) then
      raise exception 'Expected append-only, RLS-protected hit count column on %.', relation;
    end if;
    foreach caller in array array['anon','authenticated','service_role'] loop
      if has_table_privilege(caller, relation, 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE')
        or has_column_privilege(caller, relation, 'hit_count', 'SELECT,INSERT,UPDATE') then
        raise exception 'Unexpected direct grant on % to %.', relation, caller;
      end if;
    end loop;
  end loop;
  for candidate in select * from (values
    ('public.get_floating_patrol_scope_v2(uuid,uuid)', 'authenticated'),
    ('public.save_floating_patrol_scope_v2(uuid,uuid,uuid[],integer,text,jsonb,integer)', 'authenticated'),
    ('public.get_floating_patrol_post_scope_v2(uuid)', 'authenticated'),
    ('public.save_floating_patrol_post_scope_v2(uuid,uuid[],integer,text,jsonb)', 'authenticated'),
    ('public.service_get_floating_patrol_scopes_v2(uuid,uuid[])', 'service_role'),
    ('private.floating_patrol_site_hit_count_v1(uuid,uuid,uuid)', 'service_role'),
    ('private.floating_patrol_managed_sites_v1()', ''),
    ('private.floating_patrol_post_revision_v1(uuid)', ''),
    ('private.validate_floating_patrol_hit_counts_v1(uuid[],jsonb)', ''),
    ('private.floating_patrol_hit_counts_v1(uuid,uuid,integer,uuid[])', ''),
    ('private.floating_patrol_report_hit_counts_v1(uuid,uuid,integer,uuid[])', ''),
    ('private.preserve_floating_patrol_schedule_publication_v1()', '')
  ) as signatures(signature, allowed) loop
    rpc := candidate.signature::regprocedure;
    if not exists (
      select 1 from pg_proc p where p.oid = rpc and 'search_path=""' = any(p.proconfig)
    ) then
      raise exception 'Missing controlled search path for %.', rpc;
    end if;
    foreach caller in array array['anon','authenticated','service_role'] loop
      if has_function_privilege(caller, rpc, 'EXECUTE') is distinct from (caller = candidate.allowed) then
        raise exception 'Unexpected execution privilege for % to %.', rpc, caller;
      end if;
    end loop;
  end loop;
end;
$postflight$;
