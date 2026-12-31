-- Run only on a disposable test database. All identities, approvals and
-- shifts are synthetic. No publication RPC is invoked. No history is retained.
begin;
set local plpgsql.check_asserts=on;
set local statement_timeout='30s';
do $cases$
declare
  actor uuid:=gen_random_uuid();
  actor_user uuid:=gen_random_uuid();
  officer uuid:=gen_random_uuid();
  officer_user uuid:=gen_random_uuid();
  sergeant uuid:=gen_random_uuid();
  location_key uuid:=gen_random_uuid();
  other_location uuid:=gen_random_uuid();
  post_key uuid:=gen_random_uuid();
  previous_key uuid:=gen_random_uuid();
  draft_key uuid:=gen_random_uuid();
  existing uuid:=gen_random_uuid();
  opening uuid:=gen_random_uuid();
  phone uuid:=gen_random_uuid();
  obsolete uuid:=gen_random_uuid();
  old_slot uuid:=gen_random_uuid();
  canceled_slot uuid:=gen_random_uuid();
  earlier uuid;
  coverage jsonb;
  row_value jsonb;
  week_start date:=date '2099-01-04';
  rejected boolean;
  maintenance_key uuid;
  feature text;
  protection text;
begin
  assert not has_function_privilege('anon','public.save_scheduler_coverage_v1(uuid,text,uuid,text,date,boolean)','execute');
  assert not has_function_privilege('anon','public.get_scheduler_roster_v1(date,uuid,uuid,uuid,date[],time,time,boolean,text,text,boolean,boolean)','execute');
  assert not has_table_privilege('authenticated','private.scheduler_site_clearances','select');
  assert not has_table_privilege('authenticated','private.scheduler_site_policies','insert');
  assert not has_function_privilege('authenticated','private.scheduler_site_issue_v1(uuid,uuid,timestamptz)','execute');
  assert has_function_privilege('authenticated','public.get_scheduler_roster_v1(date,uuid,uuid,uuid,date[],time,time,boolean,text,text,boolean,boolean)','execute');

  insert into public.employees(id,first_name,last_name,role,time_zone) values
    (actor,'Roster','Manager','admin','America/Denver'),
    (officer,'Roster','Officer','guard','America/Denver'),
    (sergeant,'Roster','Lead','supervisor','America/New_York');
  insert into auth.users(id,email) values(actor_user,'roster-admin@example.invalid'),(officer_user,'roster-guard@example.invalid');
  insert into private.employee_accounts(employee_id,auth_user_id,activated_at)
    values(actor,actor_user,now()),(officer,officer_user,now());
  insert into public.sites(id,code,name,time_zone,supports_dispatch_phone_duty) values
    (location_key,'QA-ROSTER','Roster location','America/Denver',true),
    (other_location,'QA-ROSTER-2','Other roster location','America/Denver',false);
  insert into public.posts(id,site_id,name,requires_armed) values(post_key,location_key,'Synthetic post',false);

  perform set_config('request.jwt.claim.sub',officer_user::text,true);
  perform set_config('request.jwt.claims',jsonb_build_object('sub',officer_user,'role','authenticated','aal','aal2')::text,true);
  begin
    perform public.get_scheduler_roster_v1(week_start);
    raise exception 'Guard read private roster.';
  exception when insufficient_privilege then null; end;
  begin
    perform public.save_scheduler_coverage_v1(location_key,'restricted');
    raise exception 'Guard changed site approval policy.';
  exception when insufficient_privilege then null; end;
  perform set_config('request.jwt.claim.sub',actor_user::text,true);
  perform set_config('request.jwt.claims',jsonb_build_object('sub',actor_user,'role','authenticated','aal','aal1')::text,true);
  begin
    perform public.save_scheduler_coverage_v1(location_key,'restricted');
    raise exception 'Non-MFA manager changed site policy.';
  exception when insufficient_privilege then null; end;
  perform set_config('request.jwt.claims',jsonb_build_object('sub',actor_user,'role','authenticated','aal','aal2')::text,true);

  insert into public.employee_credentials(employee_id,kind,status,credential_number)
    values(officer,'guard_license','active','QA-TEST-0042');
  coverage:=public.get_scheduler_roster_v1(week_start,location_key);
  select x into strict row_value from jsonb_array_elements(coverage->'employees') x where x->>'employeeId'=officer::text;
  assert row_value->>'guardLicenseNumber'='QA-TEST-0042';
  perform set_config('fixture.roster_only','yes',true);
  assert not exists(select 1 from jsonb_array_elements(public.get_scheduler_roster_v1(week_start,location_key)->'employees') x
    where x ? 'guardLicenseNumber'),'Scheduler-only access must never disclose license data.';
  perform set_config('fixture.roster_only','no',true);
  assert coverage->>'mode'='standard' and (coverage->>'canManage')::boolean;
  select x into strict row_value from jsonb_array_elements(coverage->'employees') x where x->>'employeeId'=sergeant::text;
  assert row_value->'guardLicenseNumber'='null'::jsonb;
  assert (row_value->>'fieldStaff')::boolean and row_value->>'status'='default' and row_value->>'currentMinutes'='0';
  select x into strict row_value from jsonb_array_elements(coverage->'employees') x where x->>'employeeId'=actor::text;
  assert not (row_value->>'fieldStaff')::boolean,'Admin is not a default field candidate.';

  -- Either feature must protect both write paths. Notice-only windows must
  -- not stop ordinary saves, and blocked writes must leave no audit changes.
  insert into public.maintenance_windows(release_kind,access_mode,title,message,feature_codes,
    starts_at,ends_at,created_by,updated_by)
  values('routine','notice','Synthetic coverage','Synthetic maintenance',array['sites_posts','schedule'],
    now()-interval '1 minute',now()+interval '1 minute',actor,actor) returning id into maintenance_key;
  perform public.save_scheduler_coverage_v1(other_location,'standard');
  perform public.save_scheduler_coverage_v1(other_location,null,officer,'approved');
  foreach feature in array array['sites_posts','schedule'] loop
    foreach protection in array array['read_only','unavailable'] loop
      update public.maintenance_windows set access_mode=protection,feature_codes=array[feature] where id=maintenance_key;
      begin
        perform public.save_scheduler_coverage_v1(other_location,'restricted');
        raise exception 'Site policy bypassed maintenance.';
      exception when insufficient_privilege then assert sqlerrm like '%scheduled maintenance%'; end;
      begin
        perform public.save_scheduler_coverage_v1(other_location,null,officer,'restricted');
        raise exception 'Employee clearance bypassed maintenance.';
      exception when insufficient_privilege then assert sqlerrm like '%scheduled maintenance%'; end;
    end loop;
  end loop;
  update public.maintenance_windows set status='completed' where id=maintenance_key;
  assert (select count(*) from private.audit_events where row_id=other_location::text
    and operation='SET_SITE_COVERAGE')=2;
  insert into public.schedules(id,week_starts_on,revision,status,created_by)
    values(draft_key,week_start,1,'draft',actor);
  for i in 0..4 loop
    earlier:=gen_random_uuid();
    if i=0 then existing:=earlier; end if;
    insert into public.shifts(id,schedule_id,post_id,starts_at,ends_at,time_zone,headcount_required,requires_armed,
      is_open,is_overtime,work_type,payroll_category,created_by)
    values(earlier,draft_key,post_key,((week_start+i)+time '08:00') at time zone 'America/Denver',
      ((week_start+i)+time '16:00') at time zone 'America/Denver','America/Denver',1,false,false,false,'post','regular',actor);
    insert into public.shift_assignments(shift_id,employee_id,status,assigned_by) values(earlier,officer,'assigned',actor);
  end loop;
  insert into public.shifts(id,schedule_id,post_id,starts_at,ends_at,time_zone,headcount_required,requires_armed,
    is_open,is_overtime,work_type,payroll_category,created_by)
  values(opening,draft_key,post_key,timestamptz '2099-01-10 22:00-07',timestamptz '2099-01-11 06:00-07',
    'America/Denver',1,false,true,false,'post','regular',actor);
  coverage:=public.get_scheduler_roster_v1(week_start,location_key,post_key,opening);
  select x into strict row_value from jsonb_array_elements(coverage->'employees') x where x->>'employeeId'=officer::text;
  assert row_value->>'currentMinutes'='2400' and row_value#>>'{projection,additionalOvertimeMinutes}'='120'
    and jsonb_array_length(row_value#>'{projection,affectedWeeks}')=2 and row_value#>>'{projection,requiresOverride}'='true',
    'Denver overnight projection or documented approval warning lost.';
  coverage:=public.get_scheduler_roster_v1(week_start,location_key,post_key,existing,array[week_start],'08:00','16:00');
  select x into strict row_value from jsonb_array_elements(coverage->'employees') x where x->>'employeeId'=officer::text;
  assert row_value#>>'{projection,resultingMinutes}'='2400' and row_value->'blockers'='[]'::jsonb,
    'Edit should not count or conflict with its previous slot.';
  coverage:=public.get_scheduler_roster_v1(week_start,location_key,post_key,existing);
  select x into strict row_value from jsonb_array_elements(coverage->'employees') x where x->>'employeeId'=officer::text;
  assert row_value->>'blockers' like '%Already assigned%','Opening already held by the candidate.';
  coverage:=public.get_scheduler_roster_v1(week_start,location_key,post_key,null,array[week_start,week_start+5],'08:00','16:00');
  select x into strict row_value from jsonb_array_elements(coverage->'employees') x where x->>'employeeId'=officer::text;
  assert row_value#>>'{projection,resultingMinutes}'='2880' and row_value->'blockers'='[]'::jsonb
    and row_value->>'warnings' like '%Skipping 1%','Project only the dates the builder actually saves.';
  coverage:=public.get_scheduler_roster_v1(week_start,location_key,post_key,null,array[week_start],'08:00','16:00');
  select x into strict row_value from jsonb_array_elements(coverage->'employees') x where x->>'employeeId'=officer::text;
  assert not (row_value->>'available')::boolean and row_value->>'blockers' like '%overlap%';
  assert jsonb_array_length(row_value->'overlaps')=1 and row_value#>>'{overlaps,0,shiftId}'=existing::text
    and row_value#>>'{overlaps,0,week}'=week_start::text and row_value#>>'{overlaps,0,status}'='draft'
    and row_value#>>'{overlaps,0,location}'='Roster location / Synthetic post'
    and row_value#>>'{overlaps,0,revision}'='1' and row_value#>>'{overlaps,0,timeZone}'='America/Denver',
    'A skipped date must explain exactly which assignment blocks it.';
  coverage:=public.get_scheduler_roster_v1(week_start,location_key,post_key,null,array[week_start],'08:00','16:00',
    false,null,'concurrent_duty');
  select x into strict row_value from jsonb_array_elements(coverage->'employees') x where x->>'employeeId'=officer::text;
  assert row_value->'blockers'='[]'::jsonb and row_value->>'warnings' like '%Dispatch%'
    and row_value#>>'{projection,proposedMinutes}'='0','Dispatch must not duplicate paid time.';
  assert not (row_value ? 'overlaps'),'Authorized phone duty is not a conflict.';
  insert into public.shifts(id,schedule_id,post_id,starts_at,ends_at,time_zone,headcount_required,requires_armed,
    is_open,is_overtime,work_type,payroll_category,assignment_type,created_by)
  values(phone,draft_key,post_key,timestamptz '2099-01-06 08:00-07',timestamptz '2099-01-06 16:00-07',
    'America/Denver',1,false,false,false,'post','regular','dispatch_phone_duty',actor);
  insert into public.shift_assignments(shift_id,employee_id,status,assigned_by) values(phone,sergeant,'assigned',actor);
  coverage:=public.get_scheduler_roster_v1(week_start,location_key,post_key,null,array[week_start+2],
    '08:00','16:00',false,null,'primary_shift',false,false);
  select x into strict row_value from jsonb_array_elements(coverage->'employees') x where x->>'employeeId'=sergeant::text;
  assert row_value->'blockers'='[]'::jsonb and row_value->>'warnings' like '%Concurrent Dispatch phone duty.%'
    and row_value->>'currentMinutes'='0','Phone duty can overlap a standard post without adding paid minutes.';
  coverage:=public.get_scheduler_roster_v1(week_start,location_key,post_key,null,array[week_start+2],
    '08:00','16:00',false,null,'primary_shift',false,true);
  select x into strict row_value from jsonb_array_elements(coverage->'employees') x where x->>'employeeId'=sergeant::text;
  assert row_value->>'blockers' like '%overlap%' and row_value->>'available'='false'
    and row_value#>>'{overlaps,0,shiftId}'=phone::text,
    'Training cannot overlap Dispatch phone duty.';

  -- A completed shift ends at 16:00. An obsolete training revision and a
  -- canceled current slot at 16:00 must not prevent a fresh one-hour check.
  insert into public.schedules(id,week_starts_on,revision,status,created_by)
    values(obsolete,week_start,9,'archived',actor);
  insert into public.shifts(id,schedule_id,post_id,starts_at,ends_at,canceled_at,work_type,created_by)
    values(old_slot,obsolete,post_key,'2099-01-04 16:00-07','2099-01-04 17:00-07',null,'training',actor),
          (canceled_slot,draft_key,post_key,'2099-01-04 16:00-07','2099-01-04 17:00-07',now(),'training',actor);
  insert into public.shift_assignments(shift_id,employee_id,status,assigned_by)
    values(old_slot,officer,'assigned',actor),(canceled_slot,officer,'assigned',actor);
  coverage:=public.get_scheduler_roster_v1(week_start,location_key,post_key,null,array[week_start],
    '16:00','17:00',false,null,'primary_shift',false,true);
  select x into strict row_value from jsonb_array_elements(coverage->'employees') x where x->>'employeeId'=officer::text;
  assert not (row_value ? 'overlaps') and row_value->'blockers'='[]'::jsonb
    and row_value#>>'{projection,proposedMinutes}'='60','One-hour training must ignore archived/canceled coverage.';

  perform public.save_scheduler_coverage_v1(location_key,'restricted');
  perform public.save_scheduler_coverage_v1(location_key,'restricted');
  assert (select count(*) from private.audit_events where table_name='scheduler_site_policies'
    and row_id=location_key::text and employee_id=actor)=1,'Audit retry was not idempotent.';
  assert (public.get_scheduler_roster_v1(week_start,other_location)->>'mode')='standard','Policy leaked to another site.';
  perform public.save_scheduler_coverage_v1(location_key,null,sergeant,'default',null,true);
  begin
    insert into public.shift_assignments(shift_id,employee_id,status,assigned_by) values(opening,sergeant,'assigned',actor);
    raise exception 'Training alone incorrectly authorized restricted coverage.';
  exception when check_violation then assert sqlerrm like '%approval%'; end;
  perform public.save_scheduler_coverage_v1(location_key,null,sergeant,'preferred',week_start+5,true);
  coverage:=public.get_scheduler_roster_v1(week_start,location_key,post_key,null,array[week_start+5,week_start+6],
    '09:00','17:00',true);
  select x into strict row_value from jsonb_array_elements(coverage->'employees') x where x->>'employeeId'=sergeant::text;
  assert row_value->>'expired'='true' and row_value->>'trained'='true' and row_value->>'blockers' like '%approval%'
    and row_value#>>'{projection,proposedMinutes}'='960','Second date must enforce expiration.';
  perform public.save_scheduler_coverage_v1(location_key,null,sergeant,'preferred',week_start+6,true);
  insert into public.shift_assignments(shift_id,employee_id,status,assigned_by) values(opening,sergeant,'assigned',actor);
  perform public.save_scheduler_coverage_v1(location_key,null,officer,'restricted');
  coverage:=public.get_scheduler_roster_v1(week_start);
  assert exists(select 1 from jsonb_array_elements(coverage->'review') x
    where x->>'employeeId'=officer::text and x->>'blockers' like '%restricted%'),'Draft lacks new restriction.';
  rejected:=false;
  begin
    update public.schedules set status='published',published_at=now(),published_by=actor where id=draft_key;
    raise exception 'Restricted draft passed publication gate.';
  exception when check_violation then rejected:=sqlerrm like '%restricted%'; end;
  assert rejected and (select status='draft' from public.schedules where id=draft_key);
  perform public.save_scheduler_coverage_v1(location_key,'standard');
  assert private.scheduler_site_issue_v1(location_key,officer,now()) like '%restricted%',
    'Explicit restrictions apply even at standard sites.';
  perform public.save_scheduler_coverage_v1(location_key,null,officer,'default');
  assert private.scheduler_site_issue_v1(location_key,officer,now()) is null;
  -- The same assignment must retain its documented decision when the editor
  -- changes from published view to draft review. Restore the fixture below.
  insert into public.schedule_assignment_overrides(shift_id,employee_id,override_kind,note,created_by)
    values(existing,officer,'scheduled_overtime','Fixture decision',actor);
  coverage:=public.get_scheduler_roster_v1(week_start);
  update public.schedules set status='published',published_at=now(),published_by=actor where id=draft_key;
  assert coverage->'review'=public.get_scheduler_roster_v1(week_start)->'review'
    and coverage->>'review' like '%Documented scheduled overtime approval%',
    'A published roster must not show a false zero before opening a draft.';
  update public.schedules set status='draft',published_at=null,published_by=null where id=draft_key;
  earlier:=gen_random_uuid();
  insert into public.shifts(id,schedule_id,post_id,starts_at,ends_at,time_zone,headcount_required,requires_armed,
    is_open,is_overtime,work_type,payroll_category,created_by)
  values(earlier,draft_key,post_key,timestamptz '2099-01-08 22:00-07',timestamptz '2099-01-09 06:00-07',
    'America/Denver',1,false,false,false,'post','regular',actor);
  insert into public.shift_assignments(shift_id,employee_id,status,assigned_by) values(earlier,sergeant,'assigned',actor);
  -- Friday 07:30 New York is still occupied by Thursday's Denver overnight.
  coverage:=public.get_scheduler_roster_v1(week_start,location_key,post_key,null,array[week_start+5],'07:30','12:00',true);
  select x into strict row_value from jsonb_array_elements(coverage->'employees') x where x->>'employeeId'=sergeant::text;
  assert row_value->>'blockers' like '%overlap%' and row_value->'projection'='null'::jsonb;
  coverage:=public.get_scheduler_roster_v1(week_start,location_key,post_key,null,array[week_start+5],'08:00','12:00',true);
  select x into strict row_value from jsonb_array_elements(coverage->'employees') x where x->>'employeeId'=sergeant::text;
  assert row_value->'blockers'='[]'::jsonb and row_value#>>'{projection,proposedMinutes}'='240',
    'Touching half-open boundaries must not overlap.';
  coverage:=public.get_scheduler_roster_v1(date '2026-03-08',location_key,post_key,null,
    array[date '2026-03-08'],'02:30','08:00');
  select x into strict row_value from jsonb_array_elements(coverage->'employees') x where x->>'employeeId'=sergeant::text;
  assert row_value->>'blockers' like '%daylight-saving%' and row_value->'projection'='null'::jsonb,
    'Invalid DST wall clocks need a safe error, not a normalized instant.';
  insert into public.employee_availability(employee_id,starts_on,ends_on,approval_status)
    values(sergeant,week_start,week_start,'approved');
  insert into public.time_off_requests(employee_id,starts_on,ends_on,status,decided_by,decided_at)
    values(sergeant,week_start+1,week_start+1,'approved',actor,now());
  coverage:=public.get_scheduler_roster_v1(week_start,location_key,post_key,null,array[week_start,week_start+1],
    '09:00','17:00',false,null,'primary_shift',true);
  select x into strict row_value from jsonb_array_elements(coverage->'employees') x where x->>'employeeId'=sergeant::text;
  assert row_value->>'qualified'='false' and row_value->>'available'='false'
    and row_value->>'warnings' like '%armed credential%' and row_value->>'warnings' like '%availability%'
    and row_value->>'blockers' like '%time off%','Leave, availability and armed warnings must remain distinguishable.';

  -- Synthetic superseded predecessor, as seen by the publication trigger.
  -- Exact inherited assignments remain intact; changing time is a new decision.
  update public.schedules set revision=2 where id=draft_key;
  insert into public.schedules(id,week_starts_on,revision,status,created_by)
    values(previous_key,week_start,1,'superseded',actor);
  update public.schedules set previous_revision_id=previous_key where id=draft_key;
  earlier:=gen_random_uuid();
  insert into public.shifts(id,schedule_id,post_id,starts_at,ends_at,time_zone,headcount_required,requires_armed,
    is_open,is_overtime,work_type,payroll_category,created_by)
    select earlier,previous_key,post_key,s.starts_at,s.ends_at,s.time_zone,1,false,false,false,'post','regular',actor
    from public.shifts s where s.id=existing;
  insert into public.shift_assignments(shift_id,employee_id,status,assigned_by) values(earlier,officer,'assigned',actor);
  perform public.save_scheduler_coverage_v1(location_key,null,officer,'restricted');
  perform private.scheduler_check_site_v1(existing,officer);
  coverage:=public.get_scheduler_roster_v1(week_start);
  assert exists(select 1 from jsonb_array_elements(coverage->'review') x where x->>'shiftId'=existing::text
    and x->'blockers'='[]'::jsonb and x->>'warnings' like '%Existing published coverage%'),
    'Inherited coverage should warn but not invalidate unrelated changes.';
  begin
    update public.shifts set starts_at=starts_at+interval '1 hour' where id=existing;
    set constraints scheduler_site_shift immediate;
    raise exception 'Moved assignment bypassed site clearance.';
  exception when check_violation then assert sqlerrm like '%restricted%'; end;
end
$cases$;
rollback;
