begin;
set local lock_timeout = '3s';
set local statement_timeout = '30s';

-- Use the same columns, active-state filters and ordering as the reviewed
-- schedule copy helpers. Leave every validation, maintenance and audit trigger
-- enabled. Only the selected employee's draft assignments enter the snapshot.
create function private.copy_schedule_slice_v1(
  source_id uuid, destination_id uuid, actor uuid, include_id uuid, exclude_id uuid
) returns void language plpgsql volatile security invoker set search_path = ''
as $$
declare
  shift_map jsonb;
begin
  if source_id is null then return; end if;
  if not exists (
    select 1 from public.schedules s join public.schedules d on d.week_starts_on=s.week_starts_on
    where s.id=source_id and d.id=destination_id and d.status='draft' and s.id<>d.id
  ) then
    raise check_violation using message='A schedule revision cannot be copied outside its working week.';
  end if;
  select jsonb_object_agg(s.id::text,gen_random_uuid()) into shift_map
  from public.shifts s
  where s.schedule_id=source_id and s.canceled_at is null and (include_id is null or exists (
    select 1 from public.shift_assignments a where a.shift_id=s.id and a.employee_id=include_id
      and a.status in ('assigned','confirmed','completed')
  ));
  if shift_map is null then return; end if;

  insert into public.shifts (
    id,schedule_id,post_id,event_id,starts_at,ends_at,time_zone,
    headcount_required,requires_armed,is_open,is_overtime,notes,
    work_type,payroll_category,time_zone_source,time_zone_employee_id,
    assignment_type,coverage_source_shift_id,created_by
  )
  select m.value::uuid,destination_id,s.post_id,s.event_id,s.starts_at,s.ends_at,s.time_zone,
    s.headcount_required,s.requires_armed,s.is_open,s.is_overtime,s.notes,
    s.work_type,s.payroll_category,s.time_zone_source,s.time_zone_employee_id,
    s.assignment_type,s.coverage_source_shift_id,actor
  from jsonb_each_text(shift_map) m join public.shifts s on s.id=m.key::uuid
  order by s.starts_at,s.created_at,s.id;

  insert into private.schedule_shift_revision_links(
    draft_schedule_id,source_schedule_id,source_shift_id,draft_shift_id,created_by
  )
  select destination_id,source_id,m.key::uuid,m.value::uuid,actor from jsonb_each_text(shift_map) m;

  insert into public.schedule_assignment_overrides(
    shift_id,employee_id,override_kind,note,created_by,created_at
  )
  select m.value::uuid,o.employee_id,o.override_kind,o.note,o.created_by,o.created_at
  from jsonb_each_text(shift_map) m join public.schedule_assignment_overrides o on o.shift_id=m.key::uuid
  where (include_id is null or o.employee_id=include_id)
    and (exclude_id is null or o.employee_id<>exclude_id)
    and exists (select 1 from public.shift_assignments a where a.shift_id=o.shift_id
      and a.employee_id=o.employee_id and a.status in ('assigned','confirmed','completed'))
  order by o.shift_id,o.employee_id,o.created_at,o.id;

  insert into public.shift_assignments(
    shift_id,employee_id,status,assigned_by,assigned_at,confirmed_at,canceled_at,cancellation_reason
  )
  select m.value::uuid,a.employee_id,a.status,a.assigned_by,a.assigned_at,a.confirmed_at,
    a.canceled_at,a.cancellation_reason
  from jsonb_each_text(shift_map) m join public.shift_assignments a on a.shift_id=m.key::uuid
  where a.status in ('assigned','confirmed','completed') and (include_id is null or a.employee_id=include_id)
    and (exclude_id is null or a.employee_id<>exclude_id)
  order by a.employee_id,a.shift_id,a.id;

  -- Assignment triggers normally reconcile open state. Avoid redundant
  -- timestamp changes and writes to the audit history for unchanged rows.
  with counts as (
    select m.value::uuid as id,count(a.id) as assigned
    from jsonb_each_text(shift_map) m left join public.shift_assignments a
      on a.shift_id=m.value::uuid and a.status in ('assigned','confirmed','completed')
    group by m.value
  )
  update public.shifts s set is_open=c.assigned<s.headcount_required,updated_at=clock_timestamp()
  from counts c where s.id=c.id and s.is_open is distinct from (c.assigned<s.headcount_required);
end;
$$;
revoke all on function private.copy_schedule_slice_v1(uuid,uuid,uuid,uuid,uuid)
  from public,anon,authenticated,service_role;

-- Keep the existing publisher, including its row locks, unique live-week
-- handling, draft rebase, normalization, patrol reconciliation and audit.
-- Fail closed if the source differs from the reviewed deployed function.
do $batch$
declare
  definition text;
  fingerprint text;
  first_start integer;
  first_stop integer;
  second_start integer;
  second_stop integer;
begin
  select replace(pg_get_functiondef(p.oid),E'\r\n',E'\n'),
    encode(extensions.digest(replace(p.prosrc,E'\r\n',E'\n'),'sha256'),'hex')
  into strict definition,fingerprint from pg_proc p
  where p.oid='public.publish_employee_schedule_slice(uuid,uuid)'::regprocedure and p.prosecdef;
  if fingerprint<>'ccd79db161a3cad7d75004d8ca3b1b1e6f3e3f4b76943f275dc91b3703d28555' then
    raise check_violation using message='The reviewed employee publication baseline has changed.';
  end if;
  first_start:=strpos(definition,E'  if latest_published.id is not null then\n    for copied_shift in');
  first_stop:=strpos(definition,'  perform private.normalize_schedule_duplicate_shift_blocks(scoped_published_schedule_id);');
  second_start:=strpos(definition,'  returning id into rebased_draft_schedule_id;')+length('  returning id into rebased_draft_schedule_id;');
  second_stop:=strpos(definition,'  perform private.normalize_schedule_duplicate_shift_blocks(rebased_draft_schedule_id);');
  if not (first_start>0 and first_start<first_stop and first_stop<second_start and second_start<second_stop) then
    raise check_violation using message='The employee publication copy boundaries have changed.';
  end if;
  definition:=left(definition,first_start-1)||$initial$
  perform private.copy_schedule_slice_v1(latest_published.id,scoped_published_schedule_id,actor_id,null,target_employee_id);
  perform private.copy_schedule_slice_v1(draft_schedule.id,scoped_published_schedule_id,actor_id,target_employee_id,null);
$initial$||substr(definition,first_stop,second_start-first_stop)||$rebase$
  perform private.copy_schedule_slice_v1(draft_schedule.id,rebased_draft_schedule_id,actor_id,null,null);
$rebase$||substr(definition,second_stop);
  execute replace(definition,'  copied_shift public.shifts%rowtype;','');
end;
$batch$;

-- Publication snapshots retain their original IDs and digest for audit. Only
-- the comparison removes revision-local keys. Sort the complete multiset so
-- simultaneous shifts, including distinct posts at one site, stay distinct.
create function private.assignment_meaning_v1(snapshot jsonb)
returns jsonb language sql stable security invoker set search_path='' set timezone='UTC'
as $$
  select jsonb_agg(item order by item)
  from (
    select jsonb_build_array(
      x.value-'shiftId'-'startsAt'-'endsAt',
      (x.value->>'startsAt')::timestamptz,(x.value->>'endsAt')::timestamptz,
      s.post_id,s.event_id,s.assignment_type,s.work_type,s.notes
    ) as item
    from jsonb_array_elements(snapshot) x
    left join public.shifts s on s.id=(x.value->>'shiftId')::uuid
  ) parts
$$;
revoke all on function private.assignment_meaning_v1(jsonb) from public,anon,authenticated,service_role;

create function private.publication_assignments_v1(schedule_key uuid)
returns table(employee_id uuid, eligible boolean, snapshot jsonb, meaning jsonb)
language sql stable security invoker set search_path='' set timezone='UTC'
as $$
  with slices as materialized (
    select e.id, e.status in ('active','leave') and e.employment_type in ('hourly','flex') as eligible,
      jsonb_agg(jsonb_build_object(
        'shiftId',s.id,'startsAt',s.starts_at,'endsAt',s.ends_at,'timeZone',s.time_zone,
        'siteCode',site.code,'siteName',site.name,'postName',p.name,'eventName',v.name,
        'requiresArmed',s.requires_armed,'isOvertime',s.is_overtime
      ) order by s.starts_at,s.ends_at,s.id) as snapshot
    from public.shifts s
    join public.shift_assignments a on a.shift_id=s.id
    join public.employees e on e.id=a.employee_id
    left join public.posts p on p.id=s.post_id
    left join public.events v on v.id=s.event_id
    left join public.sites site on site.id=coalesce(p.site_id,v.site_id)
    where s.schedule_id=schedule_key and s.canceled_at is null
      and a.status in ('assigned','confirmed','completed') and a.canceled_at is null
    group by e.id
  )
  select slices.id,slices.eligible,slices.snapshot,private.assignment_meaning_v1(slices.snapshot)
  from slices
$$;
revoke all on function private.publication_assignments_v1(uuid) from public,anon,authenticated,service_role;

-- A carried confirmation remains bound to its actual original revision; no
-- signature, viewed time, pending item or digest is copied to a new revision.
-- If the last shift disappears, retire any obsolete action without replacing it.
create or replace function private.create_schedule_acknowledgments(target_schedule_id uuid)
returns integer language plpgsql volatile security definer set search_path=''
as $$
declare
  live public.schedules%rowtype;
  inserted_count integer;
begin
  select * into live from public.schedules where id=target_schedule_id and status='published';
  if not found then return 0; end if;
  perform 1 from public.schedule_acknowledgments a
    where a.week_starts_on=live.week_starts_on and a.status<>'superseded' order by a.employee_id,a.id for update;
  with desired as materialized (
    select * from private.publication_assignments_v1(live.id) where eligible
  ), existing as materialized (
    select a.id,a.employee_id,private.assignment_meaning_v1(a.shifts_snapshot) as meaning
    from public.schedule_acknowledgments a
    where a.week_starts_on=live.week_starts_on and a.status<>'superseded'
  ), retired as (
    update public.schedule_acknowledgments a
      set status='superseded',superseded_at=clock_timestamp(),updated_at=clock_timestamp()
    from existing x where a.id=x.id and not exists (
      select 1 from desired d where d.employee_id=x.employee_id and d.meaning=x.meaning
    )
  )
  insert into public.schedule_acknowledgments(
    employee_id,schedule_id,week_starts_on,schedule_revision,shifts_snapshot,shifts_digest,published_at
  )
  select d.employee_id,live.id,live.week_starts_on,live.revision,d.snapshot,
    encode(extensions.digest(convert_to(d.snapshot::text,'UTF8'),'sha256'),'hex'),live.published_at
  from desired d where not exists (
    select 1 from existing x where x.employee_id=d.employee_id and x.meaning=d.meaning
  );
  get diagnostics inserted_count=row_count;
  return inserted_count;
end;
$$;
revoke all on function private.create_schedule_acknowledgments(uuid) from public,anon,authenticated,service_role;

-- The preview and commit both read the same server plan; no browser-supplied
-- counts, names or revision claims are used to decide the effect of a change.
create function private.schedule_publication_plan_v1(draft_id uuid,person_id uuid)
returns jsonb language plpgsql stable security invoker set search_path='' set timezone='UTC'
as $$
declare
  draft public.schedules%rowtype;
  live_id uuid;
  impact jsonb;
  proof jsonb;
  expected_people jsonb;
begin
  if auth.uid() is null or private.current_employee_id() is null or public.has_mfa() is not true
    or private.can_manage_schedule_drafts() is not true then
    raise insufficient_privilege using message='Verify scheduling access before reviewing publication.';
  end if;
  select * into draft from public.schedules where id=draft_id and status='draft';
  if not found or exists (select 1 from public.schedules s where s.week_starts_on=draft.week_starts_on
      and s.revision>draft.revision and s.status in ('draft','published')) then
    raise check_violation using message='The draft has changed. Reload the week and review it again.';
  end if;
  if person_id is not null and not exists (
    select 1 from public.employees e where e.id=person_id and e.status in ('active','leave')
  ) then
    raise check_violation using message='Choose an active employee and review the schedule again.';
  end if;
  select id into live_id from public.schedules where week_starts_on=draft.week_starts_on and status='published';
  with previous as materialized (
    select * from private.publication_assignments_v1(live_id)
  ), proposed as materialized (
    select * from private.publication_assignments_v1(draft_id) d where person_id is null or d.employee_id=person_id
    union all
    select * from previous p where person_id is not null and p.employee_id<>person_id
  ), diff as materialized (
    select coalesce(p.employee_id,d.employee_id) as employee_id,p.meaning as old,d.meaning as proposed,
      p.meaning is distinct from d.meaning as changed,
      d.eligible and not exists (
        select 1 from public.schedule_acknowledgments a
        where a.week_starts_on=draft.week_starts_on and a.status<>'superseded'
          and a.employee_id=d.employee_id and private.assignment_meaning_v1(a.shifts_snapshot)=d.meaning
      ) as needs_review
    from previous p full join proposed d on d.employee_id=p.employee_id
  ), assignment_delta as (
    select employee_id,old,proposed,changed,needs_review,
      (select count(*) from (
        select value from jsonb_array_elements(proposed)
        except all select value from jsonb_array_elements(old)
      ) incoming) as incoming,
      (select count(*) from (
        select value from jsonb_array_elements(old)
        except all select value from jsonb_array_elements(proposed)
      ) outgoing) as outgoing
    from diff
  )
  select jsonb_build_object(
    'scheduleId',draft_id,'employeeId',person_id,'week',draft.week_starts_on,'revision',draft.revision,
    'affected',count(*) filter (where changed),'unchanged',count(*) filter (where not changed),
    'added',coalesce(sum(greatest(incoming-outgoing,0)),0),
    'removed',coalesce(sum(greatest(outgoing-incoming,0)),0),
    'changed',coalesce(sum(least(incoming,outgoing)),0),
    'reviews',count(*) filter (where needs_review),
    'people',coalesce(jsonb_agg(jsonb_build_object(
      'name',btrim(concat_ws(' ',e.first_name,e.last_name)),
      'before',coalesce(jsonb_array_length(old),0),'after',coalesce(jsonb_array_length(proposed),0),
      'review',coalesce(needs_review,false)
    ) order by e.last_name,e.first_name,e.id) filter (where changed or needs_review),'[]'::jsonb)
  ),
  coalesce(jsonb_object_agg(e.id::text,proposed) filter (where proposed is not null),'{}'::jsonb)
  into impact,expected_people
  from assignment_delta d join public.employees e on e.id=d.employee_id;

  -- Include unfilled shifts and pending notices: even a zero-person preview
  -- may publish new openings. Bind the preview to the exact draft and actor.
  select jsonb_build_object(
    'actor',private.current_employee_id(),'scope',person_id,'live',live_id,'draft',draft_id,
    'impact',impact,'assignments',expected_people,
    'shifts',(select jsonb_agg(to_jsonb(s) order by s.id) from public.shifts s
      where s.schedule_id=draft_id and s.canceled_at is null),
    'staff',(select jsonb_agg(to_jsonb(a) order by a.id) from public.shift_assignments a
      join public.shifts s on s.id=a.shift_id where s.schedule_id=draft_id and s.canceled_at is null),
    'prepared',(select jsonb_agg(jsonb_build_array(n.id,n.shift_id,n.expires_at,n.kind) order by n.id)
      from public.announcements n join public.shifts s on s.id=n.shift_id
      where person_id is null and s.schedule_id=draft_id and s.canceled_at is null and n.published_at is null)
  ) into proof;
  return impact||jsonb_build_object(
    'expectedPeople',expected_people,
    'prepared',coalesce(jsonb_array_length(nullif(proof->'prepared','null'::jsonb)),0),
    'token',encode(extensions.digest(convert_to(proof::text,'UTF8'),'sha256'),'hex')
  );
end;
$$;
revoke all on function private.schedule_publication_plan_v1(uuid,uuid) from public,anon,authenticated,service_role;

create function public.get_schedule_publish_impact_v1(target_schedule_id uuid,target_employee_id uuid)
returns jsonb language sql stable security definer set search_path=''
as $$
  select private.schedule_publication_plan_v1(target_schedule_id,target_employee_id)-'expectedPeople'
$$;
revoke all on function public.get_schedule_publish_impact_v1(uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function public.get_schedule_publish_impact_v1(uuid,uuid) to authenticated;

create function private.publish_reviewed_schedule_v1(draft_id uuid,person_id uuid,review_token text)
returns jsonb language plpgsql volatile security invoker set search_path=''
as $$
declare
  anchor date;
  plan jsonb;
  result jsonb;
  published_id uuid;
  actual_people jsonb;
begin
  if auth.uid() is null or private.current_employee_id() is null or public.has_mfa() is not true
    or private.can_manage_schedule_drafts() is not true then
    raise insufficient_privilege using message='Verify scheduling access before publishing.';
  end if;
  select week_starts_on into anchor from public.schedules where id=draft_id and status='draft' for update;
  if anchor is null then raise check_violation using message='This draft is no longer open. Reload the week.'; end if;
  perform pg_advisory_xact_lock(hashtext('schedule-draft:'||anchor::text));
  -- Protect against writes to a preexisting shift while its plan is checked.
  perform 1 from public.shifts where schedule_id=draft_id order by id for update;
  perform 1 from public.shift_assignments a join public.shifts s on s.id=a.shift_id
    where s.schedule_id=draft_id order by a.id for update of a;
  plan:=private.schedule_publication_plan_v1(draft_id,person_id);
  if review_token is distinct from (plan->>'token') then
    raise check_violation using message='The week changed after review. Nothing was published. Review the latest changes.';
  end if;
  if person_id is null then
    result:=public.publish_schedule_draft(draft_id);
  else
    result:=public.publish_employee_schedule_slice(draft_id,person_id);
  end if;
  -- A duplicate-block merge must not publish a different employee's edits,
  -- even if the unmerged draft passed its own eligibility checks.
  select id into strict published_id from public.schedules where week_starts_on=anchor and status='published';
  select coalesce(jsonb_object_agg(p.employee_id::text,p.meaning),'{}'::jsonb) into actual_people
    from private.publication_assignments_v1(published_id) p;
  if actual_people is distinct from (plan->'expectedPeople') then
    raise check_violation using message='Overlapping shift changes affect a different assignment. Nothing was published. Reconcile the draft and review it again.';
  end if;
  return result;
end;
$$;
revoke all on function private.publish_reviewed_schedule_v1(uuid,uuid,text) from public,anon,authenticated,service_role;

-- Distinct RPC names keep earlier clients compatible during rollout and keep
-- employee-only publication incapable of falling back to whole-week scope.
create function public.publish_employee_schedule_slice_v2(
  target_schedule_id uuid,target_employee_id uuid,review_token text
) returns jsonb language plpgsql volatile security definer set search_path=''
as $$
begin
  if target_employee_id is null then raise check_violation using message='An employee is required.'; end if;
  return private.publish_reviewed_schedule_v1(target_schedule_id,target_employee_id,review_token);
end;
$$;
create function public.publish_schedule_draft_v2(target_schedule_id uuid,review_token text)
returns jsonb language sql volatile security definer set search_path=''
as $$
  select private.publish_reviewed_schedule_v1(target_schedule_id,null,review_token)
$$;
revoke all on function public.publish_employee_schedule_slice_v2(uuid,uuid,text),
  public.publish_schedule_draft_v2(uuid,text) from public,anon,authenticated,service_role;
grant execute on function public.publish_employee_schedule_slice_v2(uuid,uuid,text),
  public.publish_schedule_draft_v2(uuid,text) to authenticated;

notify pgrst, 'reload schema';
commit;
