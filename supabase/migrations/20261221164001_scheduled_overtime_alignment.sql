-- Forecasts are planning estimates only. Keep all assignments, approvals, time
-- records and locked evidence unchanged. Use the same interval calculator as payroll.
begin;
set local lock_timeout='3s';
set local statement_timeout='45s';

-- Never create a missing public endpoint under the database's default
-- grants. Require the deployed predecessors and the payroll calculator.
do $preflight$
begin
  perform 'private.overtime_minutes_v3(jsonb)'::regprocedure,
    'private.scheduled_overtime_preview(uuid,uuid)'::regprocedure,
    'private.scheduled_overtime_create_preview(date,uuid,uuid,text,date[],time,time,boolean)'::regprocedure,
    'private.scheduled_overtime_update_preview(uuid,uuid,date,time,time)'::regprocedure,
    'public.get_scheduled_overtime_create_preview_v2(date,uuid,uuid,text,date[],time,time,boolean,text)'::regprocedure,
    'public.get_scheduled_overtime_update_preview_v2(uuid,uuid,date,time,time,text)'::regprocedure,
    'public.get_scheduled_overtime_forecast(date)'::regprocedure;
  if not exists (select from private.payroll_rules where id and time_zone='America/Denver'
      and payroll_week_start_time=time '00:00' and week_starts_on=0) then
    raise exception 'The Denver schedule boundary does not match the configured payroll week.';
  end if;
end
$preflight$;

-- Use one revision per schedule week, never a union of published and draft
-- copies. A published opening must not be affected by unpublished neighbors.
-- Two weeks either side give both boundary weeks full context and carry-in,
-- even if the site and payroll time zones place a shift in different weeks.
create function private.scheduled_intervals_v3(
  anchor_week date, anchor_revision uuid, employee_filter uuid, except_shift uuid, planning boolean
)
returns table(employee_id uuid, shift_id uuid, starts_at timestamptz, ends_at timestamptz, period jsonb)
language sql stable security invoker set search_path = ''
as $$
  with selected as materialized (
    select distinct on (w.week_starts_on) w.id
    from public.schedules w
    where w.week_starts_on between anchor_week - 14 and anchor_week + 14
      and case when w.week_starts_on = anchor_week and anchor_revision is not null
        then w.id = anchor_revision
        else (w.status = 'published' or (planning and w.status = 'draft')) end
    order by w.week_starts_on, (w.status = 'draft') desc, w.revision desc, w.id
  ), assigned as (
    select distinct a.employee_id, s.id, s.starts_at, s.ends_at
    from selected w join public.shifts s on s.schedule_id=w.id
    join public.shift_assignments a on a.shift_id=s.id
    where s.id is distinct from except_shift and s.canceled_at is null
      and s.assignment_type='standard' and a.canceled_at is null
      and a.status in ('assigned','confirmed','completed')
      and (employee_filter is null or a.employee_id=employee_filter)
  )
  select a.employee_id, a.id, a.starts_at, a.ends_at,
    jsonb_build_object('item',a.id::text,'startsAt',a.starts_at,'endsAt',a.ends_at,
      'paidMinutes',round(extract(epoch from a.ends_at-a.starts_at)/60)::integer)
  from assigned a
$$;
revoke all on function private.scheduled_intervals_v3(date,uuid,uuid,uuid,boolean)
  from public,anon,authenticated,service_role;

-- Compare the proposed plan with the same employee's existing paid coverage.
-- In particular, a zero-paid concurrent duty cannot create another approval.
-- When a Saturday overnight affects Sunday, show both weeks separately. The
-- single-week legacy fields carry the week with the largest *new* exposure.
create function private.scheduled_projection_v3(
  anchor_week date, anchor_revision uuid, target_employee uuid, except_shift uuid,
  planning boolean, proposals jsonb, concurrent_duty boolean, carried boolean, include_details boolean
)
returns jsonb language plpgsql stable security invoker set search_path = ''
as $$
declare
  existing jsonb;
  proposed jsonb;
  weeks jsonb;
  primary_week jsonb;
  additional integer;
  counted jsonb:='[]'::jsonb;
begin
  if anchor_week is null or extract(dow from anchor_week)<>0 or target_employee is null then
    raise check_violation using message='Select an employee and a Sunday schedule week.';
  end if;
  select coalesce(jsonb_agg(i.period order by i.starts_at,i.shift_id),'[]'::jsonb)
    into existing from private.scheduled_intervals_v3(
      anchor_week,anchor_revision,target_employee,except_shift,planning
    ) i;
  select coalesce(jsonb_agg(jsonb_build_object(
    'item','proposed:'||p.ordinality::text,
    'startsAt',p.value->>'startsAt','endsAt',p.value->>'endsAt',
    'paidMinutes',round(extract(epoch from
      ((p.value->>'endsAt')::timestamptz - (p.value->>'startsAt')::timestamptz))/60)::integer
  )),'[]'::jsonb) into proposed
  from jsonb_array_elements(proposals) with ordinality p
  where not concurrent_duty;

  with baseline as (
    select week_start, sum(paid_minutes)::integer as paid,
      sum(daily_minutes+consecutive_minutes+weekly_minutes)::integer as overtime
    from private.overtime_minutes_v3(existing)
    group by week_start
  ), projected as (
    select week_start, sum(paid_minutes)::integer as paid,
      sum(daily_minutes)::integer as daily, sum(consecutive_minutes)::integer as consecutive,
      sum(weekly_minutes)::integer as weekly
    from private.overtime_minutes_v3(existing || proposed)
    group by week_start
  ), impact as (
    select w.week_start, coalesce(b.paid,0) as current_paid, coalesce(p.paid,0) as total,
      coalesce(p.daily,0) as daily, coalesce(p.consecutive,0) as consecutive, coalesce(p.weekly,0) as weekly,
      greatest(0,p.daily+p.consecutive+p.weekly-coalesce(b.overtime,0)) as extra
    from (select week_start from projected union select anchor_week) w
    left join baseline b using (week_start) left join projected p using (week_start)
  )
  select jsonb_agg(jsonb_build_object(
      'weekStartsOn',week_start, 'weekEndsOn',week_start+6,
      'currentMinutes',current_paid,'proposedMinutes',greatest(0,total-current_paid),
      'resultingMinutes',total,'overtimeMinutes',daily+consecutive+weekly,
      'dailyOvertimeMinutes',daily,'consecutiveOvertimeMinutes',consecutive,
      'weeklyOvertimeMinutes',weekly,'additionalOvertimeMinutes',extra
    ) order by extra desc,(week_start=anchor_week) desc,week_start),
    coalesce(sum(extra),0)::integer
  into weeks,additional
  from impact
  where total>current_paid or extra>0 or (week_start=anchor_week and jsonb_array_length(proposed)=0);

  if weeks is null then raise check_violation using message='No payable schedule interval could be verified.'; end if;
  primary_week:=weeks->0;
  if include_details then
    with details as (
      select item::uuid as shift_id,sum(paid_minutes)::integer as minutes
      from private.overtime_minutes_v3(existing)
      where week_start=(primary_week->>'weekStartsOn')::date
      group by item
    )
    select coalesce(jsonb_agg(jsonb_build_object(
      'shiftId',s.id,'startsAt',s.starts_at,'endsAt',s.ends_at,'timeZone',s.time_zone,
      'location',coalesce(site.name||' / '||post.name,nullif(ev.location_name,''),ev.name,'Scheduled shift'),
      'minutes',details.minutes
    ) order by s.starts_at,s.id),'[]'::jsonb) into counted
    from details join public.shifts s on s.id=details.shift_id
    left join public.posts post on post.id=s.post_id left join public.sites site on site.id=post.site_id
    left join public.events ev on ev.id=s.event_id;
  end if;
  return primary_week || jsonb_build_object(
    'employeeId',target_employee,'shiftId',except_shift,'countedShifts',counted,
    'affectedWeeks',weeks,'additionalOvertimeMinutes',additional,
    'requiresOverride',additional>0 and not carried and not concurrent_duty,
    'approvalCarriedForward',carried,'concurrentDispatchDuty',concurrent_duty
  );
end
$$;
revoke all on function private.scheduled_projection_v3(date,uuid,uuid,uuid,boolean,jsonb,boolean,boolean,boolean)
  from public,anon,authenticated,service_role;

-- Assigning an existing opening, and the coverage / request queues which use
-- the same private decision. Published neighbors stay published-only.
create or replace function private.scheduled_overtime_preview(target_shift_id uuid,target_employee_id uuid)
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare
  slot public.shifts%rowtype;
  roster public.schedules%rowtype;
begin
  select * into slot from public.shifts where id=target_shift_id and canceled_at is null;
  if not found then raise check_violation using message='The selected shift could not be found.'; end if;
  select * into strict roster from public.schedules where id=slot.schedule_id;
  if not exists (select 1 from public.employees where id=target_employee_id and status='active') then
    raise check_violation using message='The selected employee is not active.';
  end if;
  return private.scheduled_projection_v3(roster.week_starts_on,roster.id,target_employee_id,slot.id,
    roster.status='draft',jsonb_build_array(jsonb_build_object('startsAt',slot.starts_at,'endsAt',slot.ends_at)),
    slot.assignment_type='dispatch_phone_duty',false,false);
end
$$;

-- The create preflight validates every selected date in the same wall-clock
-- zone used by the scheduler. A null mode is retained only for legacy callers.
create function private.scheduled_create_v3(
  anchor_week date, employee_key uuid, post_key uuid, zone_hint text, days date[],
  start_clock time, end_clock time, employee_local boolean, dispatch_mode text
)
returns jsonb language plpgsql stable security invoker set search_path = ''
as $$
declare
  employee_zone text;
  site_zone text;
  dispatch_site boolean:=false;
  proposed jsonb;
begin
  if anchor_week is null or extract(dow from anchor_week)<>0 or coalesce(cardinality(days),0)=0
    or exists(select 1 from unnest(days) d where d is null or d not between anchor_week and anchor_week+6) then
    raise check_violation using message='Every proposed shift date must be inside the selected Sunday–Saturday week.';
  end if;
  select e.time_zone into employee_zone from public.employees e where e.id=employee_key and e.status='active';
  if employee_zone is null then
    raise check_violation using message='The selected employee is not active or does not have a supported time zone.';
  end if;
  if post_key is not null then
    select s.time_zone,s.supports_dispatch_phone_duty into site_zone,dispatch_site
    from public.posts p join public.sites s on s.id=p.site_id where p.id=post_key and p.active and s.active;
    if not found then raise check_violation using message='Choose an active post and site.'; end if;
  else
    site_zone:=nullif(btrim(zone_hint),'');
  end if;
  if employee_local then site_zone:=employee_zone; end if;
  if dispatch_mode='concurrent_duty' and not dispatch_site then
    raise check_violation using message='Concurrent phone duty can only be used with the Dispatch coverage location.';
  end if;
  select jsonb_agg(jsonb_build_object('startsAt',r.starts_at,'endsAt',r.ends_at) order by d.workday)
    into proposed
    from (select distinct unnest(days) workday) d
    cross join lateral private.validate_schedule_wall_clock_range(d.workday,start_clock,end_clock,site_zone) r;
  return private.scheduled_projection_v3(anchor_week,null,employee_key,null,true,proposed,
    dispatch_site and coalesce(dispatch_mode='concurrent_duty',true),false,true);
end
$$;
revoke all on function private.scheduled_create_v3(date,uuid,uuid,text,date[],time,time,boolean,text)
  from public,anon,authenticated,service_role;

create or replace function private.scheduled_overtime_create_preview(
  target_week_starts_on date, target_employee_id uuid, target_post_id uuid, event_time_zone text,
  shift_operational_dates date[], shift_start_time time, shift_end_time time, use_employee_time_zone boolean
)
returns jsonb language sql stable security definer set search_path = ''
as $$
  select private.scheduled_create_v3($1,$2,$3,$4,$5,$6,$7,$8,null)
$$;

create or replace function public.get_scheduled_overtime_create_preview_v2(
  target_week_starts_on date, target_employee_id uuid, target_post_id uuid, event_time_zone text,
  shift_operational_dates date[], shift_start_time time, shift_end_time time, use_employee_time_zone boolean,
  target_dispatch_mode text default 'primary_shift'
)
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
begin
  if private.current_employee_id() is null or private.can_manage_schedule_drafts() is not true then
    raise insufficient_privilege using message='MFA-verified schedule access is required to calculate scheduled overtime.';
  end if;
  if target_dispatch_mode is null or target_dispatch_mode not in ('primary_shift','concurrent_duty') then
    raise check_violation using message='Choose whether Dispatch coverage is a primary paid shift or concurrent phone duty.';
  end if;
  return private.scheduled_create_v3($1,$2,$3,$4,$5,$6,$7,$8,$9);
end
$$;

-- Save and preview an edit against the target revision, excluding the former
-- window. Carry approval only for the exact same paid assignment and times.
create function private.scheduled_edit_v3(
  shift_key uuid, employee_key uuid, workday date, start_clock time, end_clock time, dispatch_mode text
)
returns jsonb language plpgsql stable security invoker set search_path = ''
as $$
declare
  slot public.shifts%rowtype;
  roster public.schedules%rowtype;
  proposed_start timestamptz;
  proposed_end timestamptz;
  concurrent_duty boolean;
  carried boolean;
begin
  select * into slot from public.shifts where id=shift_key and canceled_at is null;
  if not found then raise check_violation using message='The selected shift could not be found.'; end if;
  select * into strict roster from public.schedules where id=slot.schedule_id;
  if not exists(select 1 from public.employees where id=employee_key and status='active') then
    raise check_violation using message='The selected employee is not active.';
  end if;
  if dispatch_mode='concurrent_duty' and not exists(
    select 1 from public.posts p join public.sites s on s.id=p.site_id where p.id=slot.post_id and s.supports_dispatch_phone_duty
  ) then
    raise check_violation using message='Concurrent phone duty can only be used with the Dispatch coverage location.';
  end if;
  select v.starts_at,v.ends_at into strict proposed_start,proposed_end
    from private.validate_schedule_wall_clock_range(workday,start_clock,end_clock,slot.time_zone) v;
  concurrent_duty:=coalesce(dispatch_mode='concurrent_duty',slot.assignment_type='dispatch_phone_duty');
  carried:=not concurrent_duty and slot.assignment_type='standard'
    and slot.starts_at=proposed_start and slot.ends_at=proposed_end
    and exists(select 1 from public.shift_assignments a where a.shift_id=slot.id and a.employee_id=employee_key
      and a.status in ('assigned','confirmed','completed') and a.canceled_at is null)
    and exists(select 1 from public.schedule_assignment_overrides o where o.shift_id=slot.id
      and o.employee_id=employee_key and o.override_kind='scheduled_overtime');
  return private.scheduled_projection_v3(roster.week_starts_on,roster.id,employee_key,slot.id,true,
    jsonb_build_array(jsonb_build_object('startsAt',proposed_start,'endsAt',proposed_end)),
    concurrent_duty,carried,false);
end
$$;
revoke all on function private.scheduled_edit_v3(uuid,uuid,date,time,time,text)
  from public,anon,authenticated,service_role;

create or replace function private.scheduled_overtime_update_preview(
  target_shift_id uuid, target_employee_id uuid, shift_operational_date date,
  shift_start_time time, shift_end_time time
)
returns jsonb language sql stable security definer set search_path = ''
as $$
  select private.scheduled_edit_v3($1,$2,$3,$4,$5,null)
$$;

create or replace function public.get_scheduled_overtime_update_preview_v2(
  target_shift_id uuid, target_employee_id uuid, shift_operational_date date,
  shift_start_time time, shift_end_time time, target_dispatch_mode text default 'primary_shift'
)
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
begin
  if private.current_employee_id() is null or private.can_manage_schedule_drafts() is not true then
    raise insufficient_privilege using message='MFA-verified schedule access is required to calculate scheduled overtime.';
  end if;
  if target_dispatch_mode is null or target_dispatch_mode not in ('primary_shift','concurrent_duty') then
    raise check_violation using message='Choose whether Dispatch coverage is a primary paid shift or concurrent phone duty.';
  end if;
  return private.scheduled_edit_v3($1,$2,$3,$4,$5,$6);
end
$$;

-- Forecast and the armed Flex capacity list use the same clipped shift
-- minutes. Group by employee before classification and by shift afterwards
-- so an overnight occurrence is displayed only once in a given week.
create or replace function public.get_scheduled_overtime_forecast(target_week_starts_on date)
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare
  roster public.schedules%rowtype;
  payload jsonb;
begin
  perform private.timekeeping_require_permission('time.reports.view');
  if target_week_starts_on is null or extract(dow from target_week_starts_on)<>0 then
    raise check_violation using message='Choose a Sunday as the report week.';
  end if;
  -- Preserve the historical report fallback when a requested week only
  -- has superseded / archived records. Never use it for new assignments.
  select * into roster from public.schedules w
    where w.week_starts_on=target_week_starts_on
    order by case w.status when 'draft' then 0 when 'published' then 1 when 'superseded' then 2 else 3 end,
      w.revision desc,w.id limit 1;

  with people as materialized (
    select i.employee_id,jsonb_agg(i.period order by i.starts_at,i.shift_id) intervals
    from private.scheduled_intervals_v3(target_week_starts_on,roster.id,null,null,true) i
    join public.employees e on e.id=i.employee_id and e.status='active'
    where i.ends_at>((target_week_starts_on-1)::timestamp at time zone 'America/Denver')
      and i.starts_at<((target_week_starts_on+7)::timestamp at time zone 'America/Denver')
    group by i.employee_id
  ), slices as materialized (
    select p.employee_id,c.item::uuid as shift_id,sum(c.paid_minutes)::integer minutes,
      sum(c.daily_minutes)::integer daily,sum(c.consecutive_minutes)::integer consecutive,
      sum(c.weekly_minutes)::integer weekly
    from people p cross join lateral private.overtime_minutes_v3(p.intervals) c
    where c.week_start=target_week_starts_on and c.paid_minutes>0
    group by p.employee_id,c.item
  ), totals as materialized (
    select employee_id,sum(minutes)::integer as minutes,
      sum(daily)::integer as daily,sum(consecutive)::integer as consecutive,sum(weekly)::integer as weekly,
      sum(daily+consecutive+weekly)::integer as overtime
    from slices group by employee_id
  ), detail as (
    select a.*,s.starts_at,s.ends_at,s.time_zone,s.requires_armed,
      coalesce(site.name||' · '||post.name,nullif(ev.location_name,''),ev.name,'Scheduled assignment') as site_post,
      (select nullif(o.note,'') from public.schedule_assignment_overrides o
        where o.shift_id=s.id and o.employee_id=a.employee_id and o.override_kind='scheduled_overtime'
        order by o.created_at desc,o.id desc limit 1) as note
    from slices a join totals t on t.employee_id=a.employee_id and t.overtime>0
    join public.shifts s on s.id=a.shift_id
    left join public.posts post on post.id=s.post_id left join public.sites site on site.id=post.site_id
    left join public.events ev on ev.id=s.event_id
  ), grouped as (
    select employee_id,
      coalesce(sum(minutes) filter(where requires_armed),0) as armed,
      coalesce(sum(minutes) filter(where not requires_armed),0) as unarmed,
      count(*) as total_count, count(*) filter(where requires_armed) as armed_count,
      string_agg(distinct site_post,'; ' order by site_post) as sites,
      string_agg(distinct note,'; ' order by note) as notes,
      jsonb_agg(jsonb_build_object(
        'shiftId',shift_id,'date',(starts_at at time zone time_zone)::date,
        'startsAt',starts_at,'endsAt',ends_at,'timeZone',time_zone,'sitePost',site_post,
        'requiresArmed',requires_armed,'scheduledMinutes',minutes,'approvalNote',note
      ) order by starts_at,shift_id) as shifts
    from detail group by employee_id
  ), overtime as (
    select jsonb_build_object(
      'employees',coalesce(jsonb_agg(jsonb_build_object(
        'employeeId',e.id,'employeeName',concat_ws(' ',e.first_name,e.last_name),
        'employeeNumber',e.employee_number,'employmentType',e.employment_type,
        'workClassification',nullif(e.work_classification,''),'jobTitle',e.job_title,
        'scheduledMinutes',t.minutes,'overtimeMinutes',t.overtime,
        'dailyOvertimeMinutes',t.daily,'consecutiveOvertimeMinutes',t.consecutive,'weeklyOvertimeMinutes',t.weekly,
        'armedMinutes',g.armed,'unarmedMinutes',g.unarmed,'shiftCount',g.total_count,
        'armedShiftCount',g.armed_count,'sites',g.sites,'approvalNotes',g.notes,'shifts',g.shifts
      ) order by t.overtime desc,e.first_name,e.last_name,e.id),'[]'::jsonb),
      'summary',jsonb_build_object('overtimeEmployees',count(*),
        'armedOvertimeEmployees',count(*) filter(where g.armed>0),
        'totalOvertimeMinutes',coalesce(sum(t.overtime),0))
    ) as result
    from grouped g join totals t on t.employee_id=g.employee_id
    join public.employees e on e.id=g.employee_id
  ), flex as (
    select coalesce(jsonb_agg(jsonb_build_object(
      'employeeId',e.id,'employeeName',concat_ws(' ',e.first_name,e.last_name),
      'employeeNumber',e.employee_number,'employmentType',e.employment_type,'jobTitle',e.job_title,
      'scheduledMinutes',coalesce(t.minutes,0),
      'remainingMinutesBeforeOvertime',rules.weekly_overtime_minutes-coalesce(t.minutes,0),
      'credentialValidThrough',target_week_starts_on+6,'availabilityRequiresReview',true
    ) order by coalesce(t.minutes,0),e.last_name,e.first_name,e.id),'[]'::jsonb) as rows
    from public.employees e left join totals t on t.employee_id=e.id
    cross join private.payroll_rules rules
    where rules.id and roster.id is not null and e.status='active' and e.employment_type='flex'
      and coalesce(t.minutes,0)<rules.weekly_overtime_minutes and coalesce(t.overtime,0)=0
      and public.has_valid_credential(e.id,'armed_guard',target_week_starts_on)
      and public.has_valid_credential(e.id,'armed_guard',target_week_starts_on+6)
  )
  select overtime.result || jsonb_build_object(
    'generatedAt',clock_timestamp(),'weekStartsOn',target_week_starts_on,'weekEndsOn',target_week_starts_on+6,
    'schedule',case when roster.id is not null then jsonb_build_object(
      'id',roster.id,'revision',roster.revision,'status',roster.status,'publishedAt',roster.published_at) end,
    'armedFlexCandidates',flex.rows
  ) into payload from overtime cross join flex;
  return payload;
end
$$;

-- CREATE OR REPLACE preserves existing function ACLs. Internal helpers are
-- never browser RPCs; verify the new read surface is not directly callable.
do $check$
declare
  identity regprocedure;
begin
  foreach identity in array array[
    'private.scheduled_overtime_preview(uuid,uuid)'::regprocedure,
    'private.scheduled_overtime_create_preview(date,uuid,uuid,text,date[],time,time,boolean)'::regprocedure,
    'private.scheduled_overtime_update_preview(uuid,uuid,date,time,time)'::regprocedure,
    'private.scheduled_intervals_v3(date,uuid,uuid,uuid,boolean)'::regprocedure,
    'private.scheduled_projection_v3(date,uuid,uuid,uuid,boolean,jsonb,boolean,boolean,boolean)'::regprocedure,
    'private.scheduled_create_v3(date,uuid,uuid,text,date[],time,time,boolean,text)'::regprocedure,
    'private.scheduled_edit_v3(uuid,uuid,date,time,time,text)'::regprocedure
  ] loop
    if has_function_privilege('anon',identity,'EXECUTE') or has_function_privilege('authenticated',identity,'EXECUTE') then
      raise exception 'Internal forecast authority check failed.';
    end if;
  end loop;
  foreach identity in array array[
    'public.get_scheduled_overtime_create_preview_v2(date,uuid,uuid,text,date[],time,time,boolean,text)'::regprocedure,
    'public.get_scheduled_overtime_update_preview_v2(uuid,uuid,date,time,time,text)'::regprocedure,
    'public.get_scheduled_overtime_forecast(date)'::regprocedure
  ] loop
    if has_function_privilege('anon',identity,'EXECUTE') or not has_function_privilege('authenticated',identity,'EXECUTE') then
      raise exception 'Public forecast authority check failed.';
    end if;
  end loop;
end
$check$;

commit;
