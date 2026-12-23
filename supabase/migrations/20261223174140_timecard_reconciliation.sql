begin;
set local lock_timeout='4s';
set local statement_timeout='60s';

-- Patch only verified fragments; abort if either the full or indexed reader drifted.
-- A correction to the display label alone is not authority to transfer hours.
-- Retain the legacy association before the first open Sunday of this release.
-- Never close an unrelated assignment (or an unrelated manual pair) just because
-- its clock-in is still open. Keep equivalent revisions on the opening punch.
do $patch$
declare
  f regprocedure;
  src text;
  -- Each new clock-in starts its own candidate session. An older missing
  -- clock-out must not intercept the later pair, even after a republish.
  old_window text:=$w$    ), 0)::bigint as session_number$w$;
  new_window text:=$w$    ), 0)::bigint + count(*) filter (
      where event.kind='clock_in' and event.effective_at >= timestamptz '2026-12-20 00:00 America/Denver'
    ) over (partition by event.employee_id order by event.effective_at, event.recorded_at, event.id
      rows between unbounded preceding and current row) as session_number$w$;
  old_fragment text := $old$      when session.clock_in_event_id is not null
        then session_clock_in.direct_occurrence_shift_id$old$;
  new_fragment text := $new$      when session.clock_in_event_id is not null
        and (event.effective_at < timestamptz '2026-12-20 00:00 America/Denver'
          or (event.manual_entry_id is not distinct from session_clock_in.manual_entry_id
        and (
          event.direct_occurrence_shift_id = session_clock_in.direct_occurrence_shift_id
          or (event.direct_occurrence_shift_id is not null
            and session_clock_in.direct_occurrence_shift_id is not null
            and private.timecard_same_assignment(event.direct_occurrence_shift_id,session_clock_in.direct_occurrence_shift_id))
          or (event.direct_occurrence_shift_id is not null and session_clock_in.direct_occurrence_shift_id is not null
            and exists(select 1 from public.shifts a join public.shifts b on b.id=event.direct_occurrence_shift_id
              where a.id=session_clock_in.direct_occurrence_shift_id and a.ends_at=b.starts_at
              and a.post_id=b.post_id and a.event_id is not distinct from b.event_id offset 0))
          or (event.stored_shift_id is null and event.location_override_name is null
            and event.direct_occurrence_shift_id is null
            and session_clock_in.direct_occurrence_shift_id is not null
            and exists(select 1 from public.shifts origin
              where origin.id=session_clock_in.direct_occurrence_shift_id
                and event.effective_at between origin.starts_at - interval '4 hours' and origin.ends_at + interval '4 hours' offset 0))
        ))) then session_clock_in.direct_occurrence_shift_id$new$;
begin
  foreach f in array array[
    'private.get_effective_time_events(uuid)'::regprocedure,
    'private.get_effective_time_events_bounded(uuid,timestamptz,timestamptz)'::regprocedure
  ] loop
    src:=pg_get_functiondef(f);
    if array_length(string_to_array(src,old_fragment),1) <> 2 then
      raise exception 'Unexpected occurrence source in %',f;
    end if;
    if array_length(string_to_array(src,old_window),1)<>2 then raise exception 'Unexpected session window in %',f; end if;
    execute replace(replace(src,old_fragment,new_fragment),old_window,new_window);
  end loop;
end
$patch$;

-- Do not rebuild an incomplete row's timeline from its display shift. A
-- detached clock-in can share that label even when payroll counted no segment.
do $patch$
declare
  f regprocedure:='private.get_timekeeping_review_operations_base(date,date)'::regprocedure;
  src text:=pg_get_functiondef(f);
  old_fragment text:=$old$if not coalesce((base_row ->> 'sequenceComplete')::boolean, false)
      or coalesce((base_row ->> 'eventCount')::integer, 0) > 2 then$old$;
  new_fragment text:=$new$if nullif(base_row ->> 'firstClockIn','') is not null
      and (not coalesce((base_row ->> 'sequenceComplete')::boolean, false)
      or coalesce((base_row ->> 'eventCount')::integer, 0) > 2) then$new$;
begin
  if array_length(string_to_array(src,old_fragment),1)<>2 then raise exception 'Unexpected payroll context'; end if;
  execute replace(src,old_fragment,new_fragment);
end
$patch$;

-- Serialize the locked snapshot against supervisor repairs. The original
-- category locks and second read are still mandatory.
do $patch$
declare
  f regprocedure:='public.create_payroll_export_batch(date,date,text)'::regprocedure;
  src text:=pg_get_functiondef(f);
  marker text:='  -- Acquire every occurrence lock in deterministic order';
begin
  if array_length(string_to_array(src,marker),1)<>2 then raise exception 'Unexpected export implementation'; end if;
  execute replace(src,marker,$put$  perform pg_advisory_xact_lock(hashtextextended('sygshift.timecard.export',0));
$put$||marker);
end
$patch$;

-- Only named RPCs are reachable by an authenticated supervisor. Both paths
-- check the timecard the operator actually viewed, then append history.
create function private.repair_timecard_punch(
  target_event_id uuid, target_expected_at timestamptz, target_expected_shift_id uuid,
  target_new_at timestamptz, target_reason text, target_shift_id uuid,
  target_expected_kind public.time_event_kind, restoring boolean
) returns boolean language plpgsql volatile security invoker set search_path='' as $$
declare
  actor uuid := private.timekeeping_require_permission('time.manage');
  src public.time_events%rowtype;
  current_row record;
  destination public.shifts%rowtype;
  destination_name text;
  requested_at timestamptz := coalesce(target_new_at,target_expected_at);
  reason_text text := btrim(coalesce(target_reason,''));
  restored_id uuid;
  restore_key text := 'timecard-restore:'||target_event_id::text;
begin
  if actor is null or public.has_mfa() is not true then
    raise insufficient_privilege using message='Time management permission and MFA are required.';
  end if;
  if length(reason_text) not between 8 and 700 or requested_at is null or not isfinite(requested_at)
     or requested_at > clock_timestamp()+interval '15 minutes' then
    raise check_violation using message='Enter a verified punch time and a reason of 8–700 characters.';
  end if;
  perform private.timecard_write_lock((select employee_id from public.time_events where id=target_event_id));
  select * into strict src from public.time_events where id=target_event_id for update;
  if src.employee_id=actor then
    raise insufficient_privilege using message='Another time manager must repair your own timecard.';
  end if;
  select e.*,c.effective_at as displayed_at into strict current_row
  from private.get_effective_time_events(src.employee_id) e
  cross join lateral private.current_effective_time_event(e.id) c where e.id=src.id;
  if current_row.displayed_at is distinct from target_expected_at
     or current_row.shift_id is distinct from target_expected_shift_id
     or current_row.voided is distinct from restoring
     or (not restoring and (current_row.kind is distinct from target_expected_kind or current_row.effective_at<>target_expected_at)) then
    raise check_violation using message='This punch changed. Refresh the timecard before making another change.';
  end if;
  if current_row.pending_correction or current_row.manual_entry_id is not null then
    raise check_violation using message='Review pending requests or paired manual entries in their original workflow first.';
  end if;

  if restoring then
    target_shift_id:=coalesce(current_row.original_shift_id,src.shift_id);
    if exists(select 1 from public.time_events x where x.idempotency_key=restore_key)
      or not exists(select 1 from public.employees where id=src.employee_id and status='active') then
      raise check_violation using message='Check the employee status and any existing replacement punch before restoring.';
    end if;
  elsif current_row.original_shift_id is not distinct from target_shift_id then
    raise check_violation using message='This punch already belongs to that shift. Use Edit punch to change its time.';
  end if;

  select s.* into destination from public.shifts s
  join public.schedules sc on sc.id=s.schedule_id
  join public.shift_assignments a on a.shift_id=s.id
  where s.id=target_shift_id and s.canceled_at is null and a.employee_id=src.employee_id
    and a.status::text in ('assigned','confirmed','completed') and a.canceled_at is null
    and (sc.status::text='published' or (restoring and sc.status::text in ('archived','superseded')))
    and requested_at between s.starts_at-interval '4 hours' and s.ends_at+interval '4 hours'
  for share of sc,s,a;
  if not found then
    raise check_violation using message='Select an assigned shift that covers this time. Check the date, AM/PM and employee.';
  end if;

  perform private.timecard_require_unlocked(src.employee_id,src.id,src.shift_id,src.recorded_at,current_row.effective_at);
  perform private.timecard_require_unlocked(src.employee_id,src.id,current_row.original_shift_id,current_row.effective_at,requested_at);
  perform private.timecard_require_unlocked(src.employee_id,src.id,destination.id,requested_at,requested_at);
  perform private.timecard_check_punch(src.employee_id,destination.id,current_row.kind,requested_at,array[src.id]);

  if restoring then
    insert into public.time_events(employee_id,shift_id,kind,recorded_at,source,idempotency_key,created_by,work_type,payroll_category)
      values(src.employee_id,destination.id,current_row.kind,requested_at,'supervisor',restore_key,actor,src.work_type,src.payroll_category)
      returning id into restored_id;
    insert into public.time_event_maintenance_notes(time_event_id,action,note,created_by)
      values(restored_id,'manual_add',reason_text,actor);
  else
    insert into public.time_event_occurrence_overrides(time_event_id,original_shift_id,replacement_shift_id,reason,created_by)
      values(src.id,current_row.original_shift_id,destination.id,reason_text,actor);
    -- A prior free-text location otherwise takes precedence over the linked
    -- post in maintenance and payroll. Retain the original in the audit trail.
    if current_row.location_override_name is not null then
      select coalesce(ev.location_name,site.name,p.name,ev.name) into destination_name
        from public.shifts s left join public.posts p on p.id=s.post_id
        left join public.sites site on site.id=p.site_id left join public.events ev on ev.id=s.event_id
        where s.id=destination.id;
      if nullif(btrim(destination_name),'') is null or length(destination_name)>180 then
        raise check_violation using message='The assigned location has no usable name. Check Site/Post setup before moving this punch.';
      end if;
      insert into public.time_event_location_overrides(time_event_id,location_name,time_zone,reason,created_by)
        values(src.id,destination_name,destination.time_zone,reason_text,actor);
    end if;
    if exists(select 1 from public.time_event_shift_overrides where time_event_id=src.id) then
      insert into public.time_event_shift_overrides(time_event_id,shift_id,reason,created_by)
        values(src.id,destination.id,reason_text,actor);
    end if;
    if requested_at<>current_row.effective_at then
      perform public.supervisor_correct_time_event_details(src.id,requested_at,current_row.kind,false,reason_text);
    end if;
    perform private.timecard_resolve_event(src.id,actor);
  end if;
  return true;
end
$$;
revoke all on function private.repair_timecard_punch(uuid,timestamptz,uuid,timestamptz,text,uuid,public.time_event_kind,boolean) from public,anon,authenticated,service_role;

create function public.restore_timecard_punch(
  target_event_id uuid, target_expected_at timestamptz, target_expected_shift_id uuid,
  target_new_at timestamptz, target_reason text
) returns boolean language sql volatile security definer set search_path='' as $$
  select private.repair_timecard_punch(target_event_id,target_expected_at,target_expected_shift_id,
    target_new_at,target_reason,null,null,true)
$$;
revoke all on function public.restore_timecard_punch(uuid,timestamptz,uuid,timestamptz,text) from public,anon,service_role;
grant execute on function public.restore_timecard_punch(uuid,timestamptz,uuid,timestamptz,text) to authenticated;

create function public.reconcile_timecard_punch(
  target_event_id uuid, target_expected_at timestamptz, target_expected_shift_id uuid,
  target_new_at timestamptz, target_reason text, target_shift_id uuid, target_expected_kind public.time_event_kind
) returns boolean language sql volatile security definer set search_path='' as $$
  select private.repair_timecard_punch(target_event_id,target_expected_at,target_expected_shift_id,
    target_new_at,target_reason,target_shift_id,target_expected_kind,false)
$$;
revoke all on function public.reconcile_timecard_punch(uuid,timestamptz,uuid,timestamptz,text,uuid,public.time_event_kind) from public,anon,service_role;
grant execute on function public.reconcile_timecard_punch(uuid,timestamptz,uuid,timestamptz,text,uuid,public.time_event_kind) to authenticated;

notify pgrst, 'reload schema';
commit;
