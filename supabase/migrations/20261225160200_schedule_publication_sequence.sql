begin;
set local lock_timeout = '3s';
set local statement_timeout = '30s';

-- revision remains an immutable storage identity shared by drafts, copies
-- and publications. Only a transition to live consumes a publication number.
-- Historical publications retain their original revision without a backfill.
alter table public.schedules add column publication_revision integer check (publication_revision > 0);
create unique index schedules_publication_revision_unique
  on public.schedules(week_starts_on,publication_revision) where publication_revision is not null;

create function private.number_schedule_publication()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  if tg_op='UPDATE' and (old.status='published' or old.published_at is not null) then
    new.publication_revision := old.publication_revision;
  elsif new.status='published' then
    perform pg_advisory_xact_lock(hashtext('schedule-draft:'||new.week_starts_on::text));
    select coalesce(max(coalesce(s.publication_revision,s.revision)),0)+1
    into new.publication_revision
    from public.schedules s where s.week_starts_on=new.week_starts_on
      and s.id<>new.id and (s.published_at is not null or s.status in ('published','superseded'));
  else
    new.publication_revision := null;
  end if;
  return new;
end
$$;
revoke all on function private.number_schedule_publication() from public,anon,authenticated,service_role;
create trigger number_schedule_publication before insert or update of status,publication_revision
  on public.schedules for each row execute function private.number_schedule_publication();

-- Compare complete shift blocks, including unstaffed slots, assignment
-- partners, statuses, instructions, overrides and class of work. Ignore only
-- regenerated keys and copy timestamps; duplicates remain separate entries.
create function private.schedule_draft_content_v1(schedule_key uuid)
returns jsonb language sql stable security invoker set search_path='' as $$
  with blocks as materialized (
    select * from public.shifts where schedule_id=schedule_key and canceled_at is null
  ), partners as (
    select a.shift_id,jsonb_agg(to_jsonb(a)-array['id','shift_id','created_at','updated_at']
      order by a.employee_id,a.status) as items
    from public.shift_assignments a join blocks b on b.id=a.shift_id
    where a.canceled_at is null and a.status in ('assigned','confirmed','completed') group by a.shift_id
  ), overrides as (
    select o.shift_id,jsonb_agg(to_jsonb(o)-array['id','shift_id']
      order by o.employee_id,o.override_kind,o.created_at) as items
    from public.schedule_assignment_overrides o join blocks b on b.id=o.shift_id group by o.shift_id
  ), content as (
    select jsonb_build_array(
      to_jsonb(b)-array['id','schedule_id','created_at','updated_at','created_by'],
      p.items,o.items
    ) as item
    from blocks b left join partners p on p.shift_id=b.id left join overrides o on o.shift_id=b.id
  )
  select coalesce(jsonb_agg(item order by item),'[]'::jsonb) from content
$$;
revoke all on function private.schedule_draft_content_v1(uuid) from public,anon,authenticated,service_role;

-- Preserve each installed permission check, row scope, token and metadata.
-- Change the displayed revision, not the stored revision used for versioning.
do $project$
declare
  routine regprocedure;
  src text;
  field text := '''revision'', target_schedule.revision,';
begin
  foreach routine in array array[
    'public.get_weekly_schedule_payload_unversioned_20261026(date)'::regprocedure,
    'private.published_weekly_schedule_payload(date)'::regprocedure
  ] loop
    src:=pg_get_functiondef(routine);
    if array_length(string_to_array(src,field),1)<>2 then
      raise exception 'Schedule payload revision projection changed: %',routine;
    end if;
    execute replace(src,field,'''revision'', coalesce(target_schedule.publication_revision,target_schedule.revision),');
  end loop;
  src:=pg_get_functiondef('private.create_schedule_acknowledgments(uuid)'::regprocedure);
  if array_length(string_to_array(src,'live.revision,d.snapshot'),1)<>2 then
    raise exception 'Schedule acknowledgment revision projection changed.';
  end if;
  execute replace(src,'live.revision,d.snapshot','coalesce(live.publication_revision,live.revision),d.snapshot');
  src:=pg_get_functiondef('public.queue_schedule_published_notification(uuid,text)'::regprocedure);
  if strpos(src,'published_schedule.revision')=0 then
    raise exception 'Publication notification revision projection changed.';
  end if;
  execute replace(src,'published_schedule.revision','coalesce(published_schedule.publication_revision,published_schedule.revision)');
  src:=pg_get_functiondef('private.service_claim_notification_batch_pre_call_off(integer)'::regprocedure);
  if array_length(string_to_array(src,'schedule.revision'),1)<>3 or strpos(src,'from public.schedules schedule')=0 then
    raise exception 'Plain text or HTML schedule revision projection changed.';
  end if;
  execute replace(src,'schedule.revision','coalesce(schedule.publication_revision,schedule.revision)');
  src:=pg_get_functiondef('public.get_scheduled_overtime_forecast(date)'::regprocedure);
  if array_length(string_to_array(src,'''revision'',roster.revision'),1)<>2 then
    raise exception 'Overtime report revision projection changed.';
  end if;
  execute replace(src,'''revision'',roster.revision','''revision'',coalesce(roster.publication_revision,roster.revision)');
end
$project$;

-- Only a new rebase returned by this very employee-only transaction is
-- eligible. Never sweep existing drafts. Do not close if the source differs
-- from either copy, or pending notices still need the scheduler's attention.
do $review$
declare
  src text := pg_get_functiondef('private.publish_reviewed_schedule_v1(uuid,uuid,text)'::regprocedure);
  marker text := '  return result;';
begin
  if array_length(string_to_array(src,marker),1)<>2 or strpos(src,'actual_people is distinct from')=0
    or strpos(src,'public.publish_employee_schedule_slice(draft_id,person_id)')=0 then
    raise exception 'Reviewed publication flow changed.';
  end if;
  execute replace(src, marker, $finish$
  if person_id is not null and result->>'status'='draft' and exists (
    select 1 from public.schedules d join public.schedules p on p.id=d.previous_revision_id
    where d.id=(result->>'id')::uuid and d.id<>draft_id and d.status='draft'
      and p.id=published_id and d.revision=p.revision+1 and d.week_starts_on=anchor
      and d.created_by=private.current_employee_id() and d.xmin=pg_current_xact_id()::xid
  ) and not exists (
    select 1 from public.announcements n join public.shifts s on s.id=n.shift_id
    where s.schedule_id in (draft_id,(result->>'id')::uuid) and n.published_at is null
  ) and private.schedule_draft_content_v1(draft_id)=private.schedule_draft_content_v1(published_id)
    and private.schedule_draft_content_v1(draft_id)=private.schedule_draft_content_v1((result->>'id')::uuid)
  then
    update public.schedules set status='archived',updated_at=clock_timestamp()
      where id=(result->>'id')::uuid and status='draft' and previous_revision_id=published_id;
    if not found then raise check_violation using message='The working draft changed. Review the week again.'; end if;
    insert into private.audit_events(auth_user_id,employee_id,schema_name,table_name,operation,row_id,new_record)
    values(auth.uid(),private.current_employee_id(),'public','schedules','close_unchanged_employee_rebase',
      result->>'id',jsonb_build_object('published_schedule_id',published_id,'source_draft_id',draft_id));
    result:=public.get_weekly_schedule_payload(anchor);
    if result->>'id' is distinct from published_id::text or result->>'status' is distinct from 'published' then
      raise check_violation using message='The published schedule could not be verified. Reload the week.';
    end if;
  end if;
  return result;
$finish$);
end
$review$;
commit;
