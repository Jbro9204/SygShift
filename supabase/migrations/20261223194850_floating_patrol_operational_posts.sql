-- Scheduling posts may be anchored at internal sites; report destinations
-- must still be client-backed. Never create a client, approval or assignment.
begin;
set local lock_timeout = '2s';
set local statement_timeout = '15s';

-- Refuse to overwrite a newer workspace, authorization or approval body.
-- Hash prosrc rather than version-dependent pg_get_functiondef formatting.
do $preflight$
declare prior record;
begin
  for prior in select * from (values
    ('public.get_patrol_workspace()', '043eff17eb5f2154305d335b1c79f2b5c53d97ba60f9c7fa0071ecb1e6ac8698'),
    ('private.floating_patrol_post_state_v1(uuid)', 'c4b2ba0516f708573b2c13a9f8fc821cd9b10f8d251900c22526bac7d4e6affa'),
    ('private.floating_patrol_lock_post_v1(uuid)', '445f8c66daae7ca1bec41ce139006c8dec7a6d7027d00d4edc92c3efd7b48e9c'),
    ('public.save_floating_patrol_post_scope_v2(uuid,uuid[],integer,text,jsonb)', 'f3dd159bc0b7ae82ee00f85918a6e9f0db4fa029e171d3994a487c705ffe5b91')
  ) as expected(signature, sha)
  loop
    if not exists (select 1 from pg_catalog.pg_proc p where p.oid = to_regprocedure(prior.signature)
      and encode(sha256(convert_to(replace(p.prosrc,chr(13),''),'UTF8')),'hex') = prior.sha) then
      raise exception 'Floating Patrol prerequisite missing or changed: %', prior.signature;
    end if;
  end loop;
end;
$preflight$;

-- Only the immutable post snapshot accepts a null client. Each approved
-- property retains its required client binding and active-client checks.
alter table private.floating_patrol_post_policies alter column anchor_client_id drop not null;

-- Preserve the original workspace checks, schedule projection and ACLs.
create or replace function public.get_patrol_workspace()
returns jsonb language plpgsql volatile security definer set search_path='' as $$
declare payload jsonb; projected jsonb; issues jsonb;
begin
  payload:=private.get_patrol_workspace_before_continuity_v1();
  select coalesce(jsonb_agg(item.value || jsonb_build_object('shiftId',private.patrol_effective_shift_id_v1((item.value->>'id')::uuid),
    'continuityStatus',case when private.patrol_assignment_needs_schedule_review_v1((item.value->>'id')::uuid) then 'review_required' else 'ready' end) order by item.ordinality),'[]'::jsonb)
    into projected from jsonb_array_elements(payload->'assignments') with ordinality item(value,ordinality);
  payload:=jsonb_set(payload,'{assignments}',projected);
  select coalesce(jsonb_agg(item.value order by item.ordinality),'[]'::jsonb) into projected
    from jsonb_array_elements(payload->'scheduleCandidates') with ordinality item(value,ordinality)
    where not exists(select 1 from private.patrol_schedule_continuity binding
      where binding.target_shift_id=(item.value->>'shiftId')::uuid
        and binding.employee_id=(item.value->>'employeeId')::uuid
        and private.patrol_assignment_shift_is_authorized_v1(binding.assignment_id,binding.target_shift_id,binding.employee_id));
  payload:=jsonb_set(payload,'{scheduleCandidates}',projected);
  -- Never add an unlinked operational anchor to the route/property catalog.
  -- Return only the fields used to choose a post, and only to a verified manager.
  if private.current_employee_id() is not null and private.patrol_can_manage() is true then
    payload := payload || jsonb_build_object('operationalPosts', coalesce((
      select jsonb_agg(jsonb_build_object('postId', p.id, 'postName', p.name,
        'siteName', s.name, 'siteCode', s.code) order by s.name, p.name, p.id)
      from public.posts p join public.sites s on s.id = p.site_id
      where p.active and s.active and s.client_id is null
    ), '[]'::jsonb));
  end if;
  issues:=private.patrol_schedule_continuity_issues_v1();
  return payload || jsonb_build_object('continuityIssuesTruncated',jsonb_array_length(issues)>100,
    'continuityIssues',(select coalesce(jsonb_agg(item.value order by item.ordinality),'[]'::jsonb)
      from jsonb_array_elements(issues) with ordinality item(value,ordinality) where item.ordinality<=100));
end;
$$;

-- Match the exact site, null-safe client snapshot and armed requirement.
-- A missing/inactive anchor is not the same thing as a clientless one.
create or replace function private.floating_patrol_post_state_v1(p_post_id uuid)
returns table (revision integer, approved_site_ids uuid[], site_ids uuid[])
language sql stable security definer set search_path = '' as $$
  select approval.revision,
    coalesce(array_agg(a.site_id order by a.site_id) filter (where a.site_id is not null), '{}'::uuid[]),
    coalesce(array_agg(a.site_id order by a.site_id) filter (where client.id is not null
      and anchor.id is not null and (anchor.client_id is null or anchor_client.id is not null)), '{}'::uuid[])
  from (values (true)) as seed(ignored)
  left join lateral (
    select policy.* from private.floating_patrol_post_policies policy where policy.post_id = p_post_id
    order by policy.revision desc limit 1
  ) approval on true
  left join public.posts post on post.id = approval.post_id and post.active
    and post.site_id = approval.anchor_site_id and post.requires_armed = approval.requires_armed
  left join public.sites anchor on anchor.id = post.site_id and anchor.active and anchor.client_id is not distinct from approval.anchor_client_id
  left join public.clients anchor_client on anchor_client.id = anchor.client_id
    and anchor_client.status = 'active' and anchor_client.archived_at is null
  left join private.floating_patrol_post_policy_properties a on a.post_id = approval.post_id and a.revision = approval.revision
  left join public.sites site on site.id = a.site_id and site.active and site.client_id = a.client_id
  left join public.clients client on client.id = site.client_id and client.status = 'active' and client.archived_at is null
  group by approval.revision;
$$;

-- Lock post and anchor even when there is no client row to lock.
create or replace function private.floating_patrol_lock_post_v1(p_shift_id uuid)
returns void language plpgsql volatile security definer set search_path = '' as $$
declare target_post_id uuid; anchor_client_id uuid;
begin
  begin
    select s.post_id into target_post_id from public.shifts s where s.id = p_shift_id and s.post_id is not null
      for share of s nowait;
  exception when lock_not_available then
    raise sqlstate 'PT409' using message = 'The shift is being updated. Refresh and try again.', detail = 'floating_patrol_record_busy';
  end;
  if target_post_id is not null and not pg_try_advisory_xact_lock_shared(
    hashtextextended('patrol:floating-post:' || target_post_id::text, 0)) then
    raise sqlstate 'PT409' using message = 'The patrol post is being updated. Refresh and try again.', detail = 'floating_patrol_post_busy';
  end if;
  if exists (select 1 from private.floating_patrol_post_policies p where p.post_id = target_post_id) then
    begin
      select site.client_id into anchor_client_id
      from public.posts post join public.sites site on site.id = post.site_id
      where post.id = target_post_id for share of post, site nowait;
      if anchor_client_id is not null then
        perform 1 from public.clients c where c.id = anchor_client_id for share of c nowait;
      end if;
    exception when lock_not_available then
      raise sqlstate 'PT409' using message = 'The patrol post or its property is being updated. Refresh and try again.', detail = 'floating_patrol_post_record_busy';
    end;
  end if;
end;
$$;

-- Revalidate the scheduling anchor separately from the property set.
-- Existing per-post fencing, revision, hit-count and audit checks remain.
create or replace function public.save_floating_patrol_post_scope_v2(
  target_post_id uuid, target_site_ids uuid[], target_expected_revision integer, target_reason text, target_hit_counts jsonb
)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare
  actor_id uuid := private.current_employee_id();
  clean_reason text := btrim(coalesce(target_reason, ''));
  current_post record;
  previous private.floating_patrol_post_policies%rowtype;
  selected_ids uuid[];
  eligible_count integer;
  next_revision integer;
begin
  if actor_id is null or private.patrol_can_manage() is not true then
    raise insufficient_privilege using message = 'Patrol Route Management with verified MFA is required.';
  end if;
  if target_post_id is null or target_site_ids is null
    or coalesce(array_ndims(target_site_ids), 1) <> 1 or cardinality(target_site_ids) > 100
    or array_position(target_site_ids, null) is not null or char_length(clean_reason) not between 8 and 500 then
    raise invalid_parameter_value using message = 'Choose a post and up to 100 distinct properties, and enter a reason of 8 to 500 characters.';
  end if;
  select coalesce(array_agg(distinct site_id order by site_id), '{}'::uuid[]) into selected_ids
    from unnest(target_site_ids) as picked(site_id);
  if cardinality(selected_ids) <> cardinality(target_site_ids) then
    raise invalid_parameter_value using message = 'Choose each patrol property at most once.';
  end if;

  perform private.validate_floating_patrol_hit_counts_v1(selected_ids, target_hit_counts);

  -- The same per-post fence is acquired for shared report mutations, even
  -- before the first approval. A busy write never exposes a fixed fallback.
  if not pg_try_advisory_xact_lock(hashtextextended('patrol:floating-post:' || target_post_id::text, 0)) then
    raise sqlstate 'PT409' using message = 'This post is being updated. Reload its approved properties before retrying.', detail = 'floating_patrol_post_busy';
  end if;
  select p.* into previous from private.floating_patrol_post_policies p where p.post_id = target_post_id order by p.revision desc limit 1;
  if previous.revision is distinct from target_expected_revision then
    raise sqlstate 'PT409' using message = 'The saved post policy changed. Reload and review before saving.', detail = 'floating_patrol_post_revision_changed';
  end if;
  if cardinality(selected_ids) = 0 and previous.revision is null then
    raise invalid_parameter_value using message = 'Select at least one approved property before setting up this post.';
  end if;
  if cardinality(selected_ids) > 0 then
    begin
      select p.site_id, site.client_id, p.requires_armed into current_post
      from public.posts p join public.sites site on site.id = p.site_id and site.active
      where p.id = target_post_id and p.active for share of p, site nowait;
      if not found then
        raise invalid_parameter_value using message = 'Choose an active post on an active scheduling site.';
      end if;
      if current_post.client_id is not null then
        perform 1 from public.clients client where client.id = current_post.client_id
          and client.status = 'active' and client.archived_at is null for share of client nowait;
        if not found then
          raise invalid_parameter_value using message = 'The scheduling site is linked to an inactive client. Choose another post.';
        end if;
      end if;
      perform 1 from public.sites site join public.clients client on client.id = site.client_id
      where site.id = any(selected_ids) and site.active and client.status = 'active' and client.archived_at is null
      order by site.id for share of site, client nowait;
      get diagnostics eligible_count = row_count;
    exception when lock_not_available then
      raise sqlstate 'PT409' using message = 'The post or a selected property is being updated. Reload before saving.', detail = 'floating_patrol_post_record_busy';
    end;
    if eligible_count <> cardinality(selected_ids) then
      raise invalid_parameter_value using message = 'Each selected property must be active and linked to an active client.';
    end if;
    if exists (
      select 1 from private.floating_patrol_post_policy_properties old
      join public.sites site on site.id = old.site_id
      where old.post_id = target_post_id and old.revision = previous.revision and old.site_id = any(selected_ids)
        and site.client_id is distinct from old.client_id
    ) then
      raise sqlstate 'PT409' using message = 'A selected property changed clients. Remove it and save before approving it for the new client.',
        detail = 'floating_patrol_property_client_changed';
    end if;
  else
    -- Revocation must still work if the post or client has been deactivated.
    select previous.anchor_site_id as site_id, previous.anchor_client_id as client_id, previous.requires_armed
      into current_post;
  end if;
  next_revision := coalesce(previous.revision, 0) + 1;
  insert into private.floating_patrol_post_policies (post_id, revision, anchor_site_id, anchor_client_id, requires_armed, approved_by, reason)
    values (target_post_id, next_revision, current_post.site_id, current_post.client_id, current_post.requires_armed, actor_id, clean_reason);
  insert into private.floating_patrol_post_policy_properties (post_id, revision, site_id, client_id, hit_count)
    select target_post_id, next_revision, site.id, site.client_id, (target_hit_counts->>site.id::text)::smallint
    from public.sites site where site.id = any(selected_ids);
  insert into private.audit_events (auth_user_id, employee_id, schema_name, table_name, operation, row_id, old_record, new_record)
  values ((select auth.uid()), actor_id, 'private', 'floating_patrol_post_policies', case when cardinality(selected_ids) = 0 then 'revoke' else 'approve' end,
    target_post_id::text, jsonb_build_object('revision', previous.revision),
    jsonb_build_object('revision', next_revision, 'postId', target_post_id, 'siteIds', selected_ids, 'hitCounts', target_hit_counts, 'reason', clean_reason));
  return public.get_floating_patrol_post_scope_v2(target_post_id);
end;
$$;

commit;
