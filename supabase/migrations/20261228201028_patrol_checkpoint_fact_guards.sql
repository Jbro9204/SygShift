begin;
set local lock_timeout='2s';
set local statement_timeout='10s';

-- The caller's continuity and permission checks still run first. Nothing
-- changes a schedule, pay record, clock event or an existing observation.
do $install$
declare
  routine regprocedure := 'private.save_patrol_hit_before_continuity_v1(uuid,uuid,uuid,uuid,uuid,text,text,text,text,text,numeric,numeric,numeric,timestamptz,uuid,boolean)'::regprocedure;
  definition text;
  anchor constant text := '  if stop_record.latitude is null then';
begin
  select pg_get_functiondef(oid) into definition from pg_proc where oid=routine
    and prosecdef and provolatile='v' and proconfig=array['search_path=""']::text[]
    and encode(sha256(convert_to(replace(prosrc,chr(13),''),'UTF8')),'hex')
      ='817ed0d9d851fc407e6844996775bc695926d693ac499e3eaa08307ce7187e80';
  if definition is null or cardinality(string_to_array(definition,anchor))<>2 then
    raise check_violation using message='Unexpected checkpoint observation writer.';
  end if;
  execute replace(definition,anchor,$guard$
  if target_classification='required' then
    perform 1 from public.patrol_hit_obligations o where o.id=target_obligation_id
      and o.stop_id=target_stop_id and o.assignment_id=target_assignment_id
      and o.status in ('scheduled','due','late') and o.completed_hit_id is null
      for update;
    if not found then
      raise invalid_parameter_value using message='This checkpoint is waived, closed or no longer assigned. Refresh My Patrol or contact Dispatch.';
    end if;
  elsif target_classification='makeup' then
    perform 1 from public.patrol_makeup_assignments m
      join public.patrol_hit_obligations o on o.id=m.obligation_id and o.stop_id=target_stop_id
      where m.id=target_makeup_assignment_id and m.assigned_to=actor_id
      and m.assigned_patrol_assignment_id=target_assignment_id and m.obligation_id=target_obligation_id
      and m.status='assigned' and o.status='missed' and o.completed_hit_id is null
      for update of o,m;
    if not found then
      raise invalid_parameter_value using message='This makeup visit no longer matches the assigned stop. Ask Operations to review it.';
    end if;
  elsif target_classification='extra' then
    if length(regexp_replace(coalesce(target_extra_reason,''),'^[[:space:]]+|[[:space:]]+$','','g'))<12 then
      raise invalid_parameter_value using message='Explain the extra visit in at least 12 characters, excluding surrounding spaces.';
    end if;
  end if;

  -- A reopened draft already has an immutable GPS decision. Do not sample
  -- again or substitute the current position for its original observation.
  if target_hit_id is null and (target_latitude is not null or target_longitude is not null or target_accuracy_meters is not null) then
    declare duty jsonb;
    begin
      if stop_record.latitude is null or stop_record.longitude is null
        or target_latitude is null or target_latitude not between -90 and 90
        or target_longitude is null or target_longitude not between -180 and 180
        or target_accuracy_meters is null or target_accuracy_meters<=0 or target_accuracy_meters>100000 then
        raise invalid_parameter_value using message='The checkpoint position is unavailable. Retry GPS or record it as unavailable.';
      end if;
      duty := public.get_timekeeping_dashboard(null::date);
      if (assignment_record.employee_id=actor_id and duty #>> '{employee,id}'=actor_id::text
        and duty #>> '{lastEvent,kind}' in ('clock_in','break_end')
        and duty #>> '{lastEvent,shiftId}'=assignment_record.shift_id::text
        and coalesce(duty #>> '{lastEvent,voided}','false')='false'
        and exists(select from jsonb_array_elements(duty->'eligibleShifts') s
          where s->>'shiftId'=assignment_record.shift_id::text and s->>'status' in ('assigned','confirmed'))) is not true then
        raise insufficient_privilege using message='GPS requires active duty on this shift. Refresh your status or record location as unavailable.';
      end if;
    end;
  end if;
$guard$||anchor);
end
$install$;
commit;
