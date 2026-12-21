-- Disposable, fully migrated QA database only. No production accounts or fixtures.
begin;
set local statement_timeout='30s';
set local plpgsql.check_asserts=on;

do $cases$
declare
  actor uuid:=gen_random_uuid();
  test_user uuid:=gen_random_uuid();
  overnight uuid:=gen_random_uuid();
  long_day uuid:=gen_random_uuid();
  split_guard uuid:=gen_random_uuid();
  site uuid:=gen_random_uuid();
  post uuid:=gen_random_uuid();
  first_week uuid:=gen_random_uuid();
  second_week uuid:=gen_random_uuid();
  prior_published uuid:=gen_random_uuid();
  prior_draft uuid:=gen_random_uuid();
  next_published uuid:=gen_random_uuid();
  sunday_opening uuid:=gen_random_uuid();
  saturday uuid;
  shift_key uuid;
  x record;
  v jsonb;
  denied boolean:=false;
begin
  insert into public.employees(id,first_name,last_name,role,time_zone)
    values (actor,'Forecast','Admin','admin','America/Denver'),
      (overnight,'Forecast','Overnight','guard','America/Denver'),
      (long_day,'Forecast','OneDay','guard','America/Denver'),
      (split_guard,'Forecast','Continuous','guard','America/Denver');
  insert into auth.users(id,email) values(test_user,'scheduled-ot-v3@example.invalid');
  insert into private.employee_accounts(employee_id,auth_user_id,activated_at)
    values(actor,test_user,clock_timestamp());
  insert into public.sites(id,code,name,time_zone,supports_dispatch_phone_duty)
    values(site,'QA-SCH-OT','Scheduled overtime regression','America/Denver',true);
  insert into public.posts(id,site_id,name,requires_armed)
    values(post,site,'Overtime test post',false);
  insert into public.schedules(id,week_starts_on,revision,status,created_by)
    values(first_week,date '2099-01-04',1,'draft',actor),
          (second_week,date '2099-01-11',1,'draft',actor);

  -- Week one: 38 daytime hours, then Saturday night 22:00–06:00.
  -- Week two: 40 daytime hours plus the six carried in. The overtime
  -- belongs to week two even though the schedule anchor is week one.
  for x in
    select overnight as who, first_week as roster, date '2099-01-04'+n as workday,
      time '08:00' as starts,case when n=4 then 6 else 8 end as duration
      from generate_series(0,4) n
    union all select overnight,second_week,date '2099-01-12'+n,time '08:00',8
      from generate_series(0,4) n
    union all select long_day,first_week,date '2099-01-06',time '07:00',13
    union all select split_guard,first_week,date '2099-01-07',time '18:00',6
    union all select split_guard,first_week,date '2099-01-08',time '00:00',7
  loop
    shift_key:=gen_random_uuid();
    insert into public.shifts(id,schedule_id,post_id,starts_at,ends_at,time_zone,
      headcount_required,requires_armed,is_open,is_overtime,work_type,payroll_category,created_by)
    values(shift_key,x.roster,post,(x.workday+x.starts) at time zone 'America/Denver',
      ((x.workday+x.starts) at time zone 'America/Denver')+make_interval(hours=>x.duration),
      'America/Denver',1,false,false,false,'post','regular',actor);
    insert into public.shift_assignments(shift_id,employee_id,status,assigned_by)
      values(shift_key,x.who,'assigned',actor);
  end loop;
  saturday:=gen_random_uuid();
  insert into public.shifts(id,schedule_id,post_id,starts_at,ends_at,time_zone,
    headcount_required,requires_armed,is_open,is_overtime,work_type,payroll_category,created_by)
    values(saturday,first_week,post,timestamptz '2099-01-10 22:00-07',timestamptz '2099-01-11 06:00-07',
      'America/Denver',1,false,true,false,'post','regular',actor);

  perform set_config('request.jwt.claim.sub',test_user::text,true);
  perform set_config('request.jwt.claims',jsonb_build_object('sub',test_user,'role','authenticated','aal','aal2')::text,true);
  v:=public.get_scheduled_overtime_preview(saturday,overnight);
  assert (v->>'requiresOverride')::boolean and (v->>'additionalOvertimeMinutes')::int=360
    and v->>'weekStartsOn'='2099-01-11' and jsonb_array_length(v->'affectedWeeks')=2
    and (v#>>'{affectedWeeks,1,proposedMinutes}')::int=120
    and (v#>>'{affectedWeeks,1,overtimeMinutes}')::int=0,
    'Assignment must project both weeks including the six carried hours.';
  begin
    perform public.scheduler_add_draft_shift_assignment_v3(saturday,overnight,null,null,null,false);
  exception when check_violation then
    denied:=position('approval note' in sqlerrm)>0;
  end;
  assert denied and not exists(select 1 from public.shift_assignments where shift_id=saturday),
    'An overtime assignment without an approval note must not be saved.';

  v:=public.get_scheduled_overtime_create_preview_v2(date '2099-01-04',overnight,post,null,
    array[date '2099-01-10',date '2099-01-10'],time '22:00',time '06:00',false,'primary_shift');
  assert (v->>'additionalOvertimeMinutes')::int=360 and (v->>'currentMinutes')::int=2400
    and jsonb_array_length(v->'countedShifts')=5,'Creation must count each selected date once.';
  perform public.scheduler_add_draft_shift_assignment_v3(saturday,overnight,null,null,
    'QA approval including Sunday carry-in',false);
  assert exists(select 1 from private.audit_events a where a.operation='approve_scheduled_overtime'
      and a.row_id=saturday::text and (a.new_record->>'additionalOvertimeMinutes')::int=360
      and jsonb_array_length(a.new_record->'affectedWeeks')=2),
    'A successful approval must audit the exposure and both weeks.';
  v:=public.get_scheduled_overtime_update_preview_v2(saturday,overnight,date '2099-01-10',
    time '22:00',time '06:00','primary_shift');
  assert not (v->>'requiresOverride')::boolean and (v->>'approvalCarriedForward')::boolean,
    'An unchanged paid window should keep the approved override.';
  v:=public.get_scheduled_overtime_update_preview_v2(saturday,overnight,date '2099-01-10',
    time '22:00',time '07:00','primary_shift');
  assert (v->>'requiresOverride')::boolean and (v->>'additionalOvertimeMinutes')::int=420,
    'An edit must exclude its original shift and recheck both payroll weeks.';

  v:=public.get_scheduled_overtime_forecast(date '2099-01-04');
  assert (v#>>'{summary,overtimeEmployees}')::int=2 and (v#>>'{summary,totalOvertimeMinutes}')::int=120
    and exists(select 1 from jsonb_array_elements(v->'employees') e
      where e->>'employeeId'=long_day::text and (e->>'dailyOvertimeMinutes')::int=60)
    and exists(select 1 from jsonb_array_elements(v->'employees') e
      where e->>'employeeId'=split_guard::text and (e->>'consecutiveOvertimeMinutes')::int=60),
    'Forecast must include daily and continuous exposures under 40, without repeating the overnight.';
  v:=public.get_scheduled_overtime_forecast(date '2099-01-11');
  assert (v#>>'{summary,totalOvertimeMinutes}')::int=360
    and (v#>>'{employees,0,scheduledMinutes}')::int=2760
    and (v#>>'{employees,0,shifts,0,scheduledMinutes}')::int=360,
    'Only the six post-midnight hours carry over.';
  v:=public.get_scheduled_overtime_create_preview_v2(date '2099-01-11',overnight,post,null,
    array[date '2099-01-17'],time '08:00',time '16:00',false,'concurrent_duty');
  assert not (v->>'requiresOverride')::boolean and (v->>'additionalOvertimeMinutes')::int=0
    and (v->>'proposedMinutes')::int=0 and (v->>'currentMinutes')::int=2760,
    'Zero-paid concurrent duty must not demand overtime authorization.';

  -- A published opening must use its published neighbor, while planning
  -- uses the replacement draft (not the combined hours of both revisions).
  insert into public.schedules(id,week_starts_on,revision,status,created_by,published_at,published_by)
    values(prior_published,date '2099-02-01',1,'published',actor,clock_timestamp(),actor),
          (next_published,date '2099-02-08',1,'published',actor,clock_timestamp(),actor);
  insert into public.schedules(id,week_starts_on,revision,status,created_by,previous_revision_id)
    values(prior_draft,date '2099-02-01',2,'draft',actor,prior_published);
  for x in select prior_published as roster,time '18:00' as starts
    union all select prior_draft,time '15:00'
  loop
    shift_key:=gen_random_uuid();
    insert into public.shifts(id,schedule_id,post_id,starts_at,ends_at,time_zone,
      headcount_required,requires_armed,is_open,is_overtime,work_type,payroll_category,created_by)
      values(shift_key,x.roster,post,(date '2099-02-07'+x.starts) at time zone 'America/Denver',
        timestamptz '2099-02-08 00:00-07','America/Denver',1,false,false,false,'post','regular',actor);
    insert into public.shift_assignments(shift_id,employee_id,status,assigned_by)
      values(shift_key,overnight,'assigned',actor);
  end loop;
  insert into public.shifts(id,schedule_id,post_id,starts_at,ends_at,time_zone,
    headcount_required,requires_armed,is_open,is_overtime,work_type,payroll_category,created_by)
    values(sunday_opening,next_published,post,timestamptz '2099-02-08 00:00-07',timestamptz '2099-02-08 07:00-07',
      'America/Denver',1,false,true,false,'post','regular',actor);
  v:=public.get_scheduled_overtime_preview(sunday_opening,overnight);
  assert (v->>'consecutiveOvertimeMinutes')::int=60 and (v->>'currentMinutes')::int=0,
    'Live openings use published neighboring weeks only (six hours before midnight).';
  v:=public.get_scheduled_overtime_create_preview_v2(date '2099-02-08',overnight,post,null,
    array[date '2099-02-08'],time '00:00',time '07:00',false,'primary_shift');
  assert (v->>'consecutiveOvertimeMinutes')::int=240 and (v->>'currentMinutes')::int=0,
    'Draft planning uses the latest draft only (nine hours before midnight).';

  v:=public.get_scheduled_overtime_create_preview_v2(date '2099-03-15',overnight,null,'America/New_York',
    array[date '2099-03-15'],time '00:00',time '05:00',false,'primary_shift');
  assert (v->>'proposedMinutes')::int=180 and (v#>>'{affectedWeeks,1,proposedMinutes}')::int=120
    and v#>>'{affectedWeeks,1,weekStartsOn}'='2099-03-08',
    'An Eastern Sunday start may include Saturday minutes in Denver.';
  v:=public.get_scheduled_overtime_create_preview_v2(date '2099-03-08',overnight,post,null,
    array[date '2099-03-08'],time '00:00',time '12:00',false,'primary_shift');
  assert (v->>'proposedMinutes')::int=660 and not (v->>'requiresOverride')::boolean,
    'Spring-forward noon is eleven elapsed hours after midnight.';
  denied:=false;
  begin
    perform public.get_scheduled_overtime_create_preview_v2(date '2099-03-08',overnight,post,null,
      array[date '2099-03-08'],time '02:15',time '12:00',false,'primary_shift');
  exception when check_violation then denied:=position('daylight-saving' in sqlerrm)>0;
  end;
  assert denied,'Nonexistent DST times must still be rejected.';
  v:=public.get_scheduled_overtime_create_preview_v2(date '2099-11-01',overnight,post,null,
    array[date '2099-11-01'],time '00:00',time '12:00',false,'primary_shift');
  assert (v->>'proposedMinutes')::int=780 and (v->>'dailyOvertimeMinutes')::int=60 and (v->>'requiresOverride')::boolean,
    'Fall-back noon is thirteen elapsed hours after midnight.';
  assert not has_function_privilege('authenticated','private.scheduled_intervals_v3(date,uuid,uuid,uuid,boolean)','execute');
  perform set_config('request.jwt.claims',jsonb_build_object('sub',test_user,'role','authenticated','aal','aal1')::text,true);
  denied:=false;
  begin
    perform public.get_scheduled_overtime_forecast(date '2099-01-04');
  exception when insufficient_privilege then denied:=true;
  end;
  assert denied,'An unverified session must not see the forecast.';
  denied:=false;
  begin
    perform public.get_scheduled_overtime_create_preview_v2(date '2099-01-04',overnight,post,null,
      array[date '2099-01-10'],time '22:00',time '06:00',false,'primary_shift');
  exception when insufficient_privilege then denied:=true;
  end;
  assert denied,'An unverified session must not preview schedules.';
end
$cases$;
rollback;
