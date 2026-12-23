-- Catalog only. No workspace loads, approvals or operational writes.
do $postflight$
declare rpc regprocedure;
begin
  if not exists (select 1 from pg_attribute where attrelid='private.floating_patrol_post_policies'::regclass
      and attname='anchor_client_id' and not attnotnull and not attisdropped)
    or not exists (select 1 from pg_attribute where attrelid='private.floating_patrol_post_policy_properties'::regclass
      and attname='client_id' and attnotnull and not attisdropped)
    or not exists (select 1 from pg_proc where oid='public.get_patrol_workspace()'::regprocedure
      and position('operationalPosts' in prosrc)>0)
    or not exists (select 1 from pg_proc where oid='private.floating_patrol_post_state_v1(uuid)'::regprocedure
      and position('is not distinct from approval.anchor_client_id' in prosrc)>0) then
    raise exception 'Incomplete scheduling anchor / reporting property separation.';
  end if;
  foreach rpc in array array['public.get_patrol_workspace()'::regprocedure,
      'public.save_floating_patrol_post_scope_v2(uuid,uuid[],integer,text,jsonb)'::regprocedure] loop
    if has_function_privilege('anon', rpc, 'execute') or not has_function_privilege('authenticated', rpc, 'execute') then
      raise exception 'Unexpected access to %', rpc;
    end if;
  end loop;
  foreach rpc in array array['private.floating_patrol_post_state_v1(uuid)'::regprocedure,
      'private.floating_patrol_lock_post_v1(uuid)'::regprocedure] loop
    if has_function_privilege('anon', rpc, 'execute') or has_function_privilege('authenticated', rpc, 'execute') then
      raise exception 'Unexpected direct access to %', rpc;
    end if;
  end loop;
end;
$postflight$;
