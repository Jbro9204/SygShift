-- No backfill. Missing policy means standard coverage, including on future sites.
-- These rules supplement the existing assignment, qualification and approval gates.
begin;
set local lock_timeout = '3s';
set local statement_timeout = '45s';

create table private.scheduler_site_policies (
  site_id uuid primary key references public.sites(id) on delete restrict,
  mode text not null check (mode in ('standard','restricted'))
);
create table private.scheduler_site_clearances (
  site_id uuid not null references public.sites(id) on delete restrict,
  employee_id uuid not null references public.employees(id) on delete restrict,
  status text not null check (status in ('default','approved','preferred','restricted')),
  trained boolean not null,
  expires_on date check (isfinite(expires_on)),
  primary key (site_id,employee_id)
);
create index scheduler_site_clearances_employee_idx on private.scheduler_site_clearances(employee_id);
alter table private.scheduler_site_policies enable row level security;
alter table private.scheduler_site_clearances enable row level security;
revoke all on private.scheduler_site_policies,private.scheduler_site_clearances
  from public,anon,authenticated,service_role;

-- These settings affect both workspaces. Either maintenance window must
-- protect every write path, including the conflict-update branch of a save.
create trigger maintenance_write_guard_schedule before insert or update or delete on private.scheduler_site_policies
  for each row execute function private.enforce_maintenance_feature_write('schedule');
create trigger maintenance_write_guard_sites_posts before insert or update or delete on private.scheduler_site_policies
  for each row execute function private.enforce_maintenance_feature_write('sites_posts');
create trigger maintenance_write_guard_schedule before insert or update or delete on private.scheduler_site_clearances
  for each row execute function private.enforce_maintenance_feature_write('schedule');
create trigger maintenance_write_guard_sites_posts before insert or update or delete on private.scheduler_site_clearances
  for each row execute function private.enforce_maintenance_feature_write('sites_posts');

-- Only effective site managers who can also edit drafts can change eligibility.
-- Serialize edits with reviewers at the assignment/publication boundary. Payload
-- retries are no-ops and do not create duplicate audit records.
create function public.save_scheduler_coverage_v1(
  target_site_id uuid, target_mode text default null, target_employee_id uuid default null,
  target_status text default null, target_expires_on date default null, target_trained boolean default false
)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  actor uuid := private.current_employee_id();
  before_value jsonb;
  after_value jsonb;
  relation_name text;
begin
  if actor is null or public.has_mfa() is not true or private.can_manage_schedule_drafts() is not true
    or public.has_effective_permission('sites.manage') is not true then
    raise insufficient_privilege using message='Site and schedule management access with MFA is required.';
  end if;
  if not exists(select 1 from public.sites s where s.id=target_site_id and s.active) then
    raise check_violation using message='Choose an active site.';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('scheduler-site:'||target_site_id::text,0));
  if target_mode is not null then
    if target_mode not in ('standard','restricted') or target_employee_id is not null
      or target_status is not null or target_expires_on is not null or target_trained is not false then
      raise check_violation using message='Change only the site coverage mode.';
    end if;
    relation_name:='scheduler_site_policies';
    select to_jsonb(p) into before_value from private.scheduler_site_policies p where p.site_id=target_site_id;
    insert into private.scheduler_site_policies as p(site_id,mode) values(target_site_id,target_mode)
    on conflict(site_id) do update set mode=excluded.mode where p.mode<>excluded.mode
    returning to_jsonb(p) into after_value;
  else
    if target_status is null or target_status not in ('default','approved','preferred','restricted')
      or target_trained is null or not isfinite(target_expires_on)
      or not exists(select 1 from public.employees e where e.id=target_employee_id and e.status='active') then
      raise check_violation using message='Choose an active employee, coverage status and valid expiration.';
    end if;
    relation_name:='scheduler_site_clearances';
    select to_jsonb(c) into before_value from private.scheduler_site_clearances c
      where c.site_id=target_site_id and c.employee_id=target_employee_id;
    insert into private.scheduler_site_clearances as c(site_id,employee_id,status,trained,expires_on)
    values(target_site_id,target_employee_id,target_status,target_trained,target_expires_on)
    on conflict(site_id,employee_id) do update set
      status=excluded.status,trained=excluded.trained,expires_on=excluded.expires_on
    where (c.status,c.trained,c.expires_on) is distinct from (excluded.status,excluded.trained,excluded.expires_on)
    returning to_jsonb(c) into after_value;
  end if;
  if after_value is not null then
    insert into private.audit_events(auth_user_id,employee_id,schema_name,table_name,operation,row_id,old_record,new_record)
    values(auth.uid(),actor,'private',relation_name,'SET_SITE_COVERAGE',target_site_id::text,before_value,after_value);
  end if;
  return jsonb_build_object('siteId',target_site_id);
end
$$;
revoke all on function public.save_scheduler_coverage_v1(uuid,text,uuid,text,date,boolean)
  from public,anon,authenticated,service_role;
grant execute on function public.save_scheduler_coverage_v1(uuid,text,uuid,text,date,boolean) to authenticated;

-- Training and historic work are independent of explicit approval. A site's
-- local start date decides validity, including employee-time and overnight work.
create function private.scheduler_site_issue_v1(site_key uuid, employee_key uuid, starts timestamptz)
returns text language sql stable security invoker set search_path = ''
as $$
  select case
    when e.status is distinct from 'active' or a.disabled_at is not null then 'Employee is inactive or access is disabled.'
    when c.status='restricted' and (c.expires_on is null or c.expires_on >= (starts at time zone s.time_zone)::date)
      then 'Employee is restricted at this site.'
    when p.mode='restricted' and (coalesce(c.status,'default') not in ('approved','preferred')
      or c.expires_on < (starts at time zone s.time_zone)::date)
      then 'Current site approval is required for this restricted site.'
  end
  from (values (employee_key)) k(id)
  left join public.employees e on e.id=k.id
  left join private.employee_accounts a on a.employee_id=k.id
  left join public.sites s on s.id=site_key
  left join private.scheduler_site_policies p on p.site_id=s.id
  left join private.scheduler_site_clearances c on c.site_id=s.id and c.employee_id=k.id
$$;
revoke all on function private.scheduler_site_issue_v1(uuid,uuid,timestamptz)
  from public,anon,authenticated,service_role;

-- The publication RPC supersedes the former live revision before promoting
-- the working one. Compare to only its same-week predecessor, never another
-- draft, and never exempt a moved shift or an employee change.
create function private.scheduler_inherited_v1(slot public.shifts, employee_key uuid)
returns boolean language sql stable security invoker set search_path = ''
as $$
  select exists(
    select 1 from public.schedules w
    join public.schedules prior on prior.id=w.previous_revision_id and prior.week_starts_on=w.week_starts_on
      and prior.status in ('published','superseded')
    join public.shifts s on s.schedule_id=prior.id and s.canceled_at is null
    join public.shift_assignments a on a.shift_id=s.id and a.canceled_at is null
    where w.id=slot.schedule_id and w.status='draft'
      and s.post_id is not distinct from slot.post_id and s.event_id is not distinct from slot.event_id
      and s.starts_at=slot.starts_at and s.ends_at=slot.ends_at
      and s.requires_armed=slot.requires_armed and s.assignment_type=slot.assignment_type and s.work_type=slot.work_type
      and a.employee_id=employee_key and a.status in ('assigned','confirmed','completed')
      and not exists(select 1 from public.schedules later where later.week_starts_on=w.week_starts_on
        and later.id<>w.id and later.status in ('published','superseded') and later.revision>prior.revision)
  )
$$;
revoke all on function private.scheduler_inherited_v1(public.shifts,uuid)
  from public,anon,authenticated,service_role;

create function private.scheduler_check_site_v1(shift_key uuid, employee_key uuid)
returns void language plpgsql security invoker set search_path = ''
as $$
declare
  slot public.shifts%rowtype;
  site_key uuid;
  issue text;
begin
  select * into slot from public.shifts s where s.id=shift_key and s.canceled_at is null;
  if not found then return; end if;
  site_key:=coalesce((select p.site_id from public.posts p where p.id=slot.post_id),
    (select v.site_id from public.events v where v.id=slot.event_id));
  if site_key is not null then
    perform pg_advisory_xact_lock_shared(hashtextextended('scheduler-site:'||site_key::text,0));
  end if;
  issue:=private.scheduler_site_issue_v1(site_key,employee_key,slot.starts_at);
  if issue is not null and not private.scheduler_inherited_v1(slot,employee_key) then
    raise check_violation using message=issue;
  end if;
end
$$;
revoke all on function private.scheduler_check_site_v1(uuid,uuid) from public,anon,authenticated,service_role;

create function private.scheduler_enforce_site_v1()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare
  assignment record;
begin
  if tg_table_name='shift_assignments' then
    if new.canceled_at is not null or new.status not in ('assigned','confirmed','completed') then return new; end if;
    if tg_op='UPDATE' and old.shift_id=new.shift_id and old.employee_id=new.employee_id
      and old.canceled_at is null and old.status in ('assigned','confirmed','completed') then return new; end if;
    perform private.scheduler_check_site_v1(new.shift_id,new.employee_id);
  elsif tg_table_name='shifts' then
    -- Deferred until the replacement employee and cancellations are settled.
    for assignment in select a.employee_id from public.shift_assignments a where a.shift_id=new.id
      and a.canceled_at is null and a.status in ('assigned','confirmed','completed')
    loop
      perform private.scheduler_check_site_v1(new.id,assignment.employee_id);
    end loop;
  else
    for assignment in
      select s.id,a.employee_id from public.shifts s join public.shift_assignments a on a.shift_id=s.id
      where s.schedule_id=new.id and s.canceled_at is null and a.canceled_at is null
        and a.status in ('assigned','confirmed','completed')
    loop
      perform private.scheduler_check_site_v1(assignment.id,assignment.employee_id);
    end loop;
  end if;
  return new;
end
$$;
revoke all on function private.scheduler_enforce_site_v1() from public,anon,authenticated,service_role;
create trigger scheduler_site_assignment before insert or update of shift_id,employee_id,status,canceled_at
  on public.shift_assignments for each row execute function private.scheduler_enforce_site_v1();
create constraint trigger scheduler_site_shift after update on public.shifts deferrable initially deferred
  for each row when (new.canceled_at is null and (old.starts_at,old.ends_at,old.post_id,old.event_id,
    old.requires_armed,old.assignment_type,old.work_type,old.canceled_at,old.schedule_id) is distinct from
    (new.starts_at,new.ends_at,new.post_id,new.event_id,new.requires_armed,new.assignment_type,
     new.work_type,new.canceled_at,new.schedule_id))
  execute function private.scheduler_enforce_site_v1();
create trigger scheduler_site_publication before update of status on public.schedules for each row
  when (new.status='published' and old.status is distinct from new.status)
  execute function private.scheduler_enforce_site_v1();

-- Reuse one availability and conflict decision for roster candidates and the
-- draft review. This function never approves any exception. Save RPCs retain
-- authority over qualification, Dispatch acknowledgement and override notes.
create function private.scheduler_candidate_checks_v1(
  employee_key uuid, employee_zone text, site_key uuid, shift_key uuid, schedule_key uuid,
  anchor_week date, proposals jsonb, entry_zone text, armed boolean, concurrent_duty boolean,
  post_work boolean, valid_through date, reviewing boolean
)
returns jsonb language plpgsql stable security invoker set search_path = ''
as $$
declare
  window_record record;
  issue text;
  unavailable boolean := false;
  absent boolean := false;
  unqualified boolean := false;
  collision boolean := false;
  concurrent_overlap boolean := false;
  expired boolean := false;
  retained boolean := false;
  blockers text[] := '{}';
  warnings text[] := '{}';
begin
  if jsonb_array_length(proposals)=0 then
    issue:=private.scheduler_site_issue_v1(site_key,employee_key,(anchor_week+time '12:00') at time zone 'America/Denver');
    expired:=coalesce(valid_through<anchor_week,false);
  else
    for window_record in
      select (q->>'startsAt')::timestamptz as starts,(q->>'endsAt')::timestamptz as ends
      from jsonb_array_elements(proposals) q
    loop
      issue:=coalesce(issue,private.scheduler_site_issue_v1(site_key,employee_key,window_record.starts));
      if valid_through is not null then
        expired:=expired or valid_through < (window_record.starts at time zone
          (select s.time_zone from public.sites s where s.id=site_key))::date;
      end if;
      unqualified:=unqualified or (armed and not public.has_valid_credential(employee_key,'armed_guard',
        (window_record.starts at time zone entry_zone)::date));
      unavailable:=unavailable or private.assignment_availability_conflict(
        employee_key,window_record.starts,window_record.ends,entry_zone) is not null;
      absent:=absent or exists(
        select 1 from public.time_off_requests r where r.employee_id=employee_key and r.status='approved'
        and private.effective_time_off_window(r.id,private.time_off_window(
          r.starts_on,r.ends_on,r.partial_day_start,r.partial_day_end,
          coalesce(nullif(r.submission_snapshot->>'timeZone',''),employee_zone)
        )) && tstzrange(window_record.starts,window_record.ends,'[)')
      );
      -- A physical post may overlap one supplemental phone duty. Two
      -- physical assignments, two phone duties, or training cannot overlap.
      select collision or coalesce(bool_or(not f.allowed),false),
        concurrent_overlap or coalesce(bool_or(f.allowed),false)
      into collision,concurrent_overlap
      from public.shift_assignments a
      join public.shifts s on s.id=a.shift_id
      join public.schedules w on w.id=s.schedule_id
      cross join lateral (select
        (concurrent_duty and s.assignment_type='standard' and s.work_type='post')
        or (not concurrent_duty and post_work and s.assignment_type='dispatch_phone_duty') as allowed) f
      where a.employee_id=employee_key and a.status in ('assigned','confirmed','completed') and a.canceled_at is null
        and s.id is distinct from shift_key and s.canceled_at is null
        and s.starts_at<window_record.ends and s.ends_at>window_record.starts
        and (w.id=schedule_key or (w.status='published' and w.week_starts_on<>anchor_week));
    end loop;
    if shift_key is not null and jsonb_array_length(proposals)=1 then
      select exists(
        select 1 from public.shifts s join public.shift_assignments a on a.shift_id=s.id
        join public.schedules w on w.id=s.schedule_id
        where s.id=shift_key and a.employee_id=employee_key and a.canceled_at is null
          and a.status in ('assigned','confirmed','completed')
          and s.starts_at=window_record.starts and s.ends_at=window_record.ends
          and s.requires_armed=armed and (s.assignment_type='dispatch_phone_duty')=concurrent_duty
          and (s.work_type='post')=post_work
          and (w.status='published' or private.scheduler_inherited_v1(s,employee_key))
      ) into retained;
    end if;
  end if;
  if issue is not null then
    if retained then warnings:=array_append(warnings,'Existing published coverage: '||issue);
    else blockers:=array_append(blockers,issue); end if;
  end if;
  if absent then blockers:=array_append(blockers,'Approved time off overlaps this shift.'); end if;
  if collision then blockers:=array_append(blockers,'Another assignment overlaps this shift.'); end if;
  if unavailable then warnings:=array_append(warnings,'Approved unavailability overlaps this shift.'); end if;
  if unqualified then warnings:=array_append(warnings,'No current armed credential for this shift.'); end if;
  if concurrent_overlap then warnings:=array_append(warnings,'Concurrent Dispatch phone duty.'); end if;
  if reviewing then
    select warnings||coalesce(array_agg(distinct case o.override_kind
      when 'scheduled_overtime' then 'Documented scheduled overtime approval.'
      when 'armed_credential' then 'Documented armed credential override.'
      when 'availability' then 'Documented availability override.' end), '{}'::text[])
    into warnings from public.schedule_assignment_overrides o where o.shift_id=shift_key
      and o.employee_id=employee_key and o.override_kind in ('scheduled_overtime','armed_credential','availability');
  end if;
  return jsonb_build_object('available',not (absent or unavailable or collision),
    'qualified',not unqualified and (issue is null or retained),'expired',expired,
    'blockers',blockers,'warnings',warnings);
end
$$;
revoke all on function private.scheduler_candidate_checks_v1(uuid,text,uuid,uuid,uuid,date,jsonb,text,boolean,boolean,boolean,date,boolean)
  from public,anon,authenticated,service_role;

create function public.get_scheduler_roster_v1(
  target_week_starts_on date, target_site_id uuid default null, target_post_id uuid default null,
  target_shift_id uuid default null, shift_operational_dates date[] default null,
  shift_start_time time default null, shift_end_time time default null,
  use_employee_time_zone boolean default false, event_time_zone text default null,
  target_dispatch_mode text default null, target_requires_armed boolean default false,
  target_training boolean default null
)
returns jsonb language plpgsql stable security definer set search_path = '' set jit = off
as $$
declare
  roster public.schedules%rowtype;
  slot public.shifts%rowtype;
  site_key uuid:=target_site_id;
  site_zone text;
  entry_zone text;
  supports_phone boolean:=false;
  concurrent_duty boolean;
  armed boolean:=coalesce(target_requires_armed,false);
  mode_value text;
  editing boolean:=coalesce(cardinality(shift_operational_dates),0)>0;
  can_edit boolean:=private.can_manage_schedule_drafts() is true;
  zone_windows jsonb:='{}';
  proposals jsonb;
  results jsonb[]:='{}';
  review_rows jsonb:='[]';
  candidate record;
  flags jsonb;
  preview jsonb;
  carried boolean;
  cached_zone text;
  skipped integer;
begin
  if private.current_employee_id() is null or public.has_mfa() is not true or
    (not can_edit and public.has_effective_permission('schedule.publish') is not true) then
    raise insufficient_privilege using message='MFA-verified scheduling access is required.';
  end if;
  if target_week_starts_on is null or not isfinite(target_week_starts_on)
    or extract(dow from target_week_starts_on)<>0
    or coalesce(cardinality(shift_operational_dates),0)>7
    or exists(select 1 from unnest(shift_operational_dates) d
      where d is null or d not between target_week_starts_on and target_week_starts_on+6)
    or (editing and (shift_start_time is null or shift_end_time is null))
    or (not editing and (shift_start_time is not null or shift_end_time is not null))
    or (target_shift_id is not null and cardinality(shift_operational_dates)>1)
    or target_dispatch_mode not in ('primary_shift','concurrent_duty') then
    raise check_violation using message='Choose dates and shift times in the selected Sunday–Saturday week.';
  end if;
  select * into roster from public.schedules w where w.week_starts_on=target_week_starts_on
    and w.status in ('draft','published') order by (w.status='draft') desc,w.revision desc,w.id limit 1;
  if target_shift_id is not null then
    select * into slot from public.shifts s where s.id=target_shift_id and s.canceled_at is null
      and s.schedule_id=roster.id;
    if not found or (target_post_id is not null and target_post_id is distinct from slot.post_id) then
      raise check_violation using message='Refresh the schedule to use the current revision.';
    end if;
    site_key:=coalesce((select p.site_id from public.posts p where p.id=slot.post_id),
      (select v.site_id from public.events v where v.id=slot.event_id));
    armed:=slot.requires_armed;
  elsif target_post_id is not null then
    select p.site_id into site_key from public.posts p where p.id=target_post_id and p.active;
    if not found then raise check_violation using message='Select an active post.'; end if;
  end if;
  if target_site_id is not null and target_site_id is distinct from site_key then
    raise check_violation using message='The selected shift or post does not belong to this site.';
  end if;
  if site_key is not null then
    select s.time_zone,s.supports_dispatch_phone_duty,coalesce(p.mode,'standard')
      into site_zone,supports_phone,mode_value
    from public.sites s left join private.scheduler_site_policies p on p.site_id=s.id
    where s.id=site_key and (s.active or slot.id is not null);
    if not found then raise check_violation using message='Select an active site.'; end if;
  end if;
  concurrent_duty:=coalesce(target_dispatch_mode='concurrent_duty',slot.assignment_type='dispatch_phone_duty',false);
  if concurrent_duty and supports_phone is not true then
    raise check_violation using message='Choose a supported Dispatch site for concurrent phone duty.';
  end if;

  -- Validate wall clocks once per distinct zone, not once per employee.
  if editing then
    for cached_zone in
      select distinct case when slot.id is not null then slot.time_zone
        when use_employee_time_zone then e.time_zone
        when target_post_id is not null then site_zone
        else coalesce(nullif(btrim(event_time_zone),''),site_zone) end
      from public.employees e where e.status='active'
    loop
      if cached_zone is null then raise check_violation using message='Select a site or event time zone.'; end if;
      begin
        select jsonb_agg(jsonb_build_object('startsAt',v.starts_at,'endsAt',v.ends_at) order by d.workday)
          into proposals from (select distinct unnest(shift_operational_dates) as workday) d
          cross join lateral private.validate_schedule_wall_clock_range(
            d.workday,shift_start_time,shift_end_time,cached_zone) v;
        zone_windows:=zone_windows||jsonb_build_object(cached_zone,proposals);
      exception when check_violation then
        zone_windows:=zone_windows||jsonb_build_object(cached_zone,jsonb_build_object(
          'error','The proposed times are not valid in this time zone. Check the date and daylight-saving change.'));
      end;
    end loop;
  elsif slot.id is not null then
    zone_windows:=jsonb_build_object(slot.time_zone,jsonb_build_array(
      jsonb_build_object('startsAt',slot.starts_at,'endsAt',slot.ends_at)));
  end if;
  for candidate in
    with periods as materialized (
      select i.employee_id,jsonb_agg(i.period order by i.starts_at,i.shift_id) as spans
      from private.scheduled_intervals_v3(target_week_starts_on,roster.id,null,null,true) i
      group by i.employee_id
    ), totals as (
      select p.employee_id,sum(m.paid_minutes) as minutes,
        sum(m.daily_minutes+m.consecutive_minutes+m.weekly_minutes) as overtime
      from periods p cross join lateral private.overtime_minutes_v3(p.spans) m
      where m.week_start=target_week_starts_on group by p.employee_id
    ), history as (
      select distinct a.employee_id from public.shifts s
      join public.schedules w on w.id=s.schedule_id and w.status='published'
      join public.shift_assignments a on a.shift_id=s.id
      left join public.posts p on p.id=s.post_id left join public.events v on v.id=s.event_id
      where site_key is not null and coalesce(p.site_id,v.site_id)=site_key
        and s.ends_at<=least(now(),target_week_starts_on::timestamp at time zone 'America/Denver')
        and a.status in ('assigned','confirmed','completed') and a.canceled_at is null and s.canceled_at is null
    )
    select e.id,e.role,e.time_zone,c.status,c.trained,c.expires_on,h.employee_id is not null as previous,
      coalesce(t.minutes,0) as minutes,coalesce(t.overtime,0) as overtime
    from public.employees e left join totals t on t.employee_id=e.id
    left join history h on h.employee_id=e.id
    left join private.scheduler_site_clearances c on c.site_id=site_key and c.employee_id=e.id
    where e.status='active' order by e.id
  loop
    entry_zone:=case when slot.id is not null then slot.time_zone
      when use_employee_time_zone then candidate.time_zone
      when target_post_id is not null then site_zone
      else coalesce(nullif(btrim(event_time_zone),''),site_zone) end;
    proposals:=coalesce(zone_windows->entry_zone,'[]'::jsonb);
    preview:=null;
    skipped:=0;
    if proposals ? 'error' then
      flags:=jsonb_build_object('available',false,'qualified',false,'expired',false,
        'blockers',jsonb_build_array(proposals->>'error'),'warnings','[]'::jsonb);
    else
      -- The multi-date builder removes already occupied paid dates before it
      -- saves. Check the very same instants; never skip a Dispatch phone duty,
      -- an existing opening, a neighboring week's conflict, or an edit.
      if editing and slot.id is null and not concurrent_duty then
        select coalesce(jsonb_agg(q.value order by q.ordinality),'[]'::jsonb),
          jsonb_array_length(proposals)-count(*) into proposals,skipped
        from jsonb_array_elements(proposals) with ordinality q
        where not exists(
          select 1 from public.shift_assignments a join public.shifts s on s.id=a.shift_id
          where a.employee_id=candidate.id and a.status in ('assigned','confirmed','completed')
            and a.canceled_at is null and s.canceled_at is null and s.schedule_id=roster.id
            and s.assignment_type<>'dispatch_phone_duty'
            and s.starts_at<(q.value->>'endsAt')::timestamptz and s.ends_at>(q.value->>'startsAt')::timestamptz
        );
      end if;
      flags:=private.scheduler_candidate_checks_v1(candidate.id,candidate.time_zone,site_key,slot.id,roster.id,
        target_week_starts_on,proposals,entry_zone,armed,concurrent_duty,
        coalesce(not target_training,slot.work_type='post',true),candidate.expires_on,false);
      if not editing and slot.id is not null and exists(
        select 1 from public.shift_assignments a where a.shift_id=slot.id and a.employee_id=candidate.id
          and a.canceled_at is null and a.status in ('assigned','confirmed','completed')
      ) then
        flags:=flags||jsonb_build_object('available',false,
          'blockers',(flags->'blockers')||jsonb_build_array('Already assigned to this shift.'));
      elsif skipped>0 and jsonb_array_length(proposals)=0 then
        flags:=flags||jsonb_build_object('available',false,
          'blockers',(flags->'blockers')||jsonb_build_array('Assignments overlap every selected date.'));
      elsif skipped>0 then
        flags:=jsonb_set(flags,'{warnings}',(flags->'warnings')||
          jsonb_build_array(format('Skipping %s already assigned date(s).',skipped)));
      end if;
      if jsonb_array_length(proposals)>0 then
        carried:=slot.id is not null and editing and not concurrent_duty and slot.assignment_type='standard'
          and slot.starts_at=(proposals#>>'{0,startsAt}')::timestamptz
          and slot.ends_at=(proposals#>>'{0,endsAt}')::timestamptz
          and exists(select 1 from public.shift_assignments a where a.shift_id=slot.id and a.employee_id=candidate.id
            and a.status in ('assigned','confirmed','completed') and a.canceled_at is null)
          and exists(select 1 from public.schedule_assignment_overrides o where o.shift_id=slot.id
            and o.employee_id=candidate.id and o.override_kind='scheduled_overtime');
        preview:=private.scheduled_projection_v3(target_week_starts_on,roster.id,candidate.id,slot.id,
          true,proposals,concurrent_duty,carried,false)-'countedShifts';
        if (preview->>'requiresOverride')::boolean then
          flags:=jsonb_set(flags,'{warnings}',(flags->'warnings')||jsonb_build_array('Scheduled overtime requires an approval note.'));
        end if;
      end if;
    end if;
    results:=array_append(results,flags||jsonb_build_object('employeeId',candidate.id,'fieldStaff',candidate.role in ('guard','supervisor'),
      'status',coalesce(candidate.status,'default'),'trained',coalesce(candidate.trained,false),
      'expiresOn',candidate.expires_on,'hasWorkedHere',candidate.previous,
      'currentMinutes',candidate.minutes,'overtimeMinutes',candidate.overtime,'projection',preview));
  end loop;

  if roster.status='draft' and site_key is null and target_shift_id is null and not editing then
    with decisions as materialized (
      select s.id,a.employee_id,private.scheduler_candidate_checks_v1(a.employee_id,e.time_zone,
        coalesce(p.site_id,v.site_id),s.id,roster.id,target_week_starts_on,
        jsonb_build_array(jsonb_build_object('startsAt',s.starts_at,'endsAt',s.ends_at)),
        s.time_zone,s.requires_armed,s.assignment_type='dispatch_phone_duty',s.work_type='post',null,true) as checks
      from public.shifts s join public.shift_assignments a on a.shift_id=s.id
      join public.employees e on e.id=a.employee_id
      left join public.posts p on p.id=s.post_id left join public.events v on v.id=s.event_id
      where s.schedule_id=roster.id and s.canceled_at is null and a.canceled_at is null
        and a.status in ('assigned','confirmed','completed')
    )
    select coalesce(jsonb_agg(jsonb_build_object('shiftId',d.id,'employeeId',d.employee_id,
      'blockers',d.checks->'blockers','warnings',d.checks->'warnings') order by d.id,d.employee_id),'[]')
    into review_rows from decisions d
    where jsonb_array_length(d.checks->'blockers')+jsonb_array_length(d.checks->'warnings')>0;
  end if;
  return jsonb_build_object('siteId',site_key,'mode',coalesce(mode_value,'standard'),
    'canManage',can_edit and public.has_effective_permission('sites.manage') is true,
    'employees',results,'review',review_rows);
end
$$;
revoke all on function public.get_scheduler_roster_v1(date,uuid,uuid,uuid,date[],time,time,boolean,text,text,boolean,boolean)
  from public,anon,authenticated,service_role;
grant execute on function public.get_scheduler_roster_v1(date,uuid,uuid,uuid,date[],time,time,boolean,text,text,boolean,boolean)
  to authenticated;

notify pgrst, 'reload schema';
commit;
