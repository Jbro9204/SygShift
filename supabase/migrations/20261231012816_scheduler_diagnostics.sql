begin;
-- Read-only enrichment of the existing MFA/permission-scoped roster. Keep
-- the candidate, skip, authorization and eligibility decisions authoritative;
-- no assignment/leave overrides, clock changes or new public entry points.
do $diagnostics$
declare
  def text;
  anchor constant text := $old$results:=array_append(results,flags||jsonb_build_object('employeeId',candidate.id,$old$;
  extra constant text := $new$
    -- Directory credential numbers are not a side effect of Scheduler access.
    -- Omit this key entirely when no independent permission exists.
    if may_read_bfn then
      flags:=flags||jsonb_build_object('guardLicenseNumber',(
        select btrim(c.credential_number)
        from public.employee_credentials c
        where c.employee_id=candidate.id and c.kind::text='guard_license'
          and nullif(btrim(c.credential_number),'') is not null
        order by (c.status='active') desc, c.valid_from desc nulls last,
          c.expires_on desc nulls first, c.credential_number limit 1
      ));
    end if;
    if skipped>0 or flags->'blockers' ? 'Another assignment overlaps this shift.' then
      -- Use the original proposals: already-occupied dates were deliberately
      -- removed before the hours projection. Do not infer conflicts by date.
      flags:=flags||jsonb_build_object('overlaps',(
        select coalesce(jsonb_agg(jsonb_build_object(
          'shiftId',s.id,'week',w.week_starts_on,'status',w.status,'revision',w.revision,
          'startsAt',s.starts_at,'endsAt',s.ends_at,'timeZone',s.time_zone,
          'location',coalesce(nullif(concat_ws(' / ',l.name,coalesce(p.name,v.name)),''),'Scheduled shift')
        ) order by s.starts_at,s.id),'[]'::jsonb)
        from public.shifts s
        join public.schedules w on w.id=s.schedule_id
        left join public.posts p on p.id=s.post_id
        left join public.events v on v.id=s.event_id
        left join public.sites l on l.id=coalesce(p.site_id,v.site_id)
        where s.id is distinct from slot.id and s.canceled_at is null
          and (w.id=roster.id or (w.status='published' and w.week_starts_on<>target_week_starts_on))
          and exists(select 1 from public.shift_assignments a
            where a.shift_id=s.id and a.employee_id=candidate.id and a.canceled_at is null
              and a.status in ('assigned','confirmed','completed'))
          and not (concurrent_duty and s.assignment_type='standard' and s.work_type='post')
          and not (not concurrent_duty and coalesce(not target_training,slot.work_type='post',true)
            and s.assignment_type='dispatch_phone_duty')
          and exists(select 1 from jsonb_array_elements(zone_windows->entry_zone) q
            where s.starts_at<(q->>'endsAt')::timestamptz and s.ends_at>(q->>'startsAt')::timestamptz)
      ));
    end if;
    $new$;
begin
  select pg_get_functiondef(p.oid) into strict def from pg_proc p
    where p.oid='public.get_scheduler_roster_v1(date,uuid,uuid,uuid,date[],time,time,boolean,text,text,boolean,boolean)'::regprocedure
      and p.prosecdef and p.provolatile='s';
  if strpos(def,'public.has_mfa() is not true')=0 or strpos(def,'private.scheduler_candidate_checks_v1(')=0
    or strpos(def,'skipped integer;')=0 or strpos(def,'may_read_bfn')<>0
    or length(def)-length(replace(def,anchor,''))<>length(anchor) then
    raise exception 'Unexpected Scheduler roster contract; review the installed function.';
  end if;
  def:=replace(def,'skipped integer;',$permission$skipped integer;
  may_read_bfn boolean := public.has_effective_permission('directory.view') is true
    or public.has_effective_permission('licensing.view') is true;$permission$);
  execute replace(def,anchor,extra||anchor);
end
$diagnostics$;
commit;
