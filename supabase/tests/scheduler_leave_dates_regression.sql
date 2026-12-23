-- Disposable loopback fixture only. All rows roll back in the runner.
alter table public.shifts add column assignment_type text default 'standard',add column work_type text default 'post';
alter table public.shift_assignments add column canceled_at timestamptz;
alter table public.schedules add column week_starts_on date;
alter table public.call_off_reports add column canceled_at timestamptz, add column duplicate_of_call_off_report_id uuid,
  add column replacement_needed boolean default true, add column resolution_outcome text;
create function private.get_call_off_coverage_workspace_pre_call_off_lifecycle(uuid) returns jsonb language sql as $$
  select jsonb_build_object('candidates',jsonb_build_array(jsonb_build_object(
     'id',coalesce(current_setting('fixture.candidate',true),'11000000-0000-4000-8000-000000000107'),'eligible',true)),
     'shift',jsonb_build_object('startsAt',coalesce(current_setting('fixture.shift_start',true)::timestamptz,now())))
$$;
create function private.scheduler_site_issue_v1(uuid,uuid,timestamptz) returns text language sql as $$select null::text$$;
create function private.assignment_availability_conflict(uuid,timestamptz,timestamptz,text) returns text language sql as $$select null::text$$;
create function public.has_valid_credential(uuid,text,date) returns boolean language sql as $$select true$$;
set local fixture.actor='10000000-0000-4000-8000-000000000001';
set local fixture.mfa='true';
insert into public.time_off_requests(id,employee_id,starts_on,ends_on,status,request_type,employment_type_snapshot,pay_treatment,submission_snapshot,
  affected_shifts_snapshot,decided_by,decided_at,decision_note,decision_snapshot)
select ('22000000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid,('11000000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid,
  '2099-12-24','2099-12-27','approved','unpaid_time_off','hourly','unpaid','{"timeZone":"America/Denver"}',
  '[]',public.current_employee_id(),now(),'Original approval','{"approved":true}'
from generate_series(115,118) n;
create function private.date_check(n int, first_day date,last_day date, rev int default 0, note text default 'Synthetic change')
returns boolean language sql as $$
  select public.release_approved_leave_dates_v1(
    ('22000000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid,
    ('11000000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid,rev,first_day,last_day,note)
$$;
create function private.expect_failure(action_sql text,expected_code text default '23514') returns void language plpgsql as $$
begin
  begin execute action_sql;
  exception when others then if sqlstate=expected_code then return; end if; raise; end;
  raise exception 'Expected rejection (%)', expected_code;
end $$;
create function private.flags(employee_key uuid, starts_at timestamptz, ends_at timestamptz)
returns jsonb language sql as $$
 select private.scheduler_candidate_checks_v1(employee_key,'America/Denver',null,null,null,current_date,
   jsonb_build_array(jsonb_build_object('startsAt',starts_at,'endsAt',ends_at)),'America/Denver',false,false,true,null,false)
$$;
do $test$
declare
  officer uuid:='11000000-0000-4000-8000-000000000115';
  approval uuid:='22000000-0000-4000-8000-000000000115';
  shift_start timestamptz:='2099-12-27 20:00-07';
  shift_end timestamptz:='2099-12-28 04:00-07';
  receipt jsonb;
  before_row jsonb;
  existing uuid;
  tomorrow date:=(now() at time zone 'America/Denver')::date+1;
begin
  if has_function_privilege('anon','public.release_approved_leave_dates_v1(uuid,uuid,integer,date,date,text)','execute')
    or has_table_privilege('authenticated','private.staffing_advisories','select,insert,update,delete')
    or has_table_privilege('authenticated','private.time_off_date_releases','select,insert,update,delete') then raise exception 'Unexpected access'; end if;
  perform set_config('fixture.mfa','false',true);
  perform private.expect_failure($q$select private.date_check(115,'2099-12-27','2099-12-27')$q$,'42501');
  perform private.expect_failure('select public.get_staffing_advisories_v1()','42501');
  perform set_config('fixture.mfa','true',true);
  -- A selective release writes an exclusion instead of updating the original
  -- request. It must still observe the same maintenance window as cancellation.
  insert into public.maintenance_windows(title,access_mode,ends_at,status,starts_at,feature_codes)
    values ('Synthetic maintenance','read_only',now()+interval '5 minutes','scheduled',now()-interval '5 minutes',array['requests']);
  perform private.expect_failure($q$select private.date_check(115,'2099-12-27','2099-12-27')$q$,'42501');
  perform private.expect_failure(format('select public.set_staffing_advisory_v1(%L,null,%L,%L,%L)',officer,tomorrow,'12:00','Paused'),'42501');
  update public.maintenance_windows set feature_codes=array['schedule'],access_mode='unavailable' where title='Synthetic maintenance';
  perform private.expect_failure(format('select public.set_staffing_advisory_v1(%L,null,%L,%L,%L)',officer,tomorrow,'12:00','Paused'),'42501');
  delete from public.maintenance_windows where title='Synthetic maintenance';
  perform private.expect_failure($q$select private.date_check(115,'2099-12-24','2099-12-27')$q$);
  perform private.expect_failure($q$select private.date_check(115,'2099-12-27','2099-12-27',0,'   ')$q$);
  perform private.expect_failure($q$select private.date_check(115,'2099-12-27','2099-12-28')$q$);
  select to_jsonb(r) into before_row from public.time_off_requests r where id=approval;
  insert into public.shifts(id,schedule_id,starts_at,ends_at,headcount_required)
    values('71000000-0000-4000-8000-000000000115','60000000-0000-4000-8000-000000000001',shift_start,shift_end,1);
  if jsonb_array_length(private.flags(officer,shift_start,shift_end)->'blockers')<>1 then raise exception 'Roster did not detect overnight conflict'; end if;
  perform private.expect_failure($q$insert into public.shift_assignments(id,shift_id,employee_id,status) values(
     '91000000-0000-4000-8000-000000000115','71000000-0000-4000-8000-000000000115','11000000-0000-4000-8000-000000000115','assigned')$q$);
  perform private.date_check(115,'2099-12-27','2099-12-27');
  perform private.date_check(115,'2099-12-27','2099-12-27');
  if (select count(*) from private.audit_events where operation='RELEASE_APPROVED_DATES')<>1
     or (select to_jsonb(r) from public.time_off_requests r where id=approval)<>before_row then raise exception 'Approval or retry changed'; end if;
  if jsonb_array_length(private.flags(officer,shift_start,shift_end)->'blockers')<>0 then raise exception 'Night still blocked'; end if;
  insert into public.shift_assignments(id,shift_id,employee_id,status) values(
    '91000000-0000-4000-8000-000000000115','71000000-0000-4000-8000-000000000115',officer,'assigned');
  if not (private.flags(officer,'2099-12-26 23:59-07','2099-12-27 04:00-07')->'blockers' ? 'Approved time off overlaps this shift.') then raise exception 'Earlier date unprotected'; end if;
  perform private.expect_failure($q$select private.date_check(115,'2099-12-26','2099-12-26')$q$);
  perform private.expect_failure($q$select private.date_check(115,'2099-12-27','2099-12-27',1)$q$);
  perform private.date_check(116,'2099-12-25','2099-12-25');
  receipt:=private.time_off_cancellation_context('22000000-0000-4000-8000-000000000116',public.current_employee_id(),now());
  if jsonb_array_length(receipt->'remaining')<>2 or receipt#>>'{remaining,1,from}'<>'2099-12-26' then raise exception 'Split incorrect: %',receipt; end if;
  if exists(select 1 from jsonb_array_elements(private.get_attendance_events('2099-12-25','2099-12-25')) e where e->>'id'='22000000-0000-4000-8000-000000000116')
     or not exists(select 1 from jsonb_array_elements(private.get_attendance_events('2099-12-26','2099-12-26')) e where e->>'id'='22000000-0000-4000-8000-000000000116')
     then raise exception 'Attendance does not reflect split'; end if;
  perform private.date_check(117,'2099-12-24','2099-12-25');
  perform private.date_check(117,'2099-12-27','2099-12-27',1);
  receipt:=public.get_time_off_request_page_v1(target_request_id=>'22000000-0000-4000-8000-000000000117');
  if receipt#>>'{items,0,cancellationContext,remaining,0,through}' is distinct from '2099-12-26'
    or receipt#>>'{items,0,endsOn}' is distinct from '2099-12-27' or receipt#>>'{items,0,cancellationContext,revision}' is distinct from '2'
    then raise exception 'History did not preserve both the approval and its remaining dates'; end if;
  receipt:=private.time_off_cancellation_context('22000000-0000-4000-8000-000000000117',
    public.current_employee_id(),'2099-12-25 19:00-07');
  if not (receipt @> '{"phase":"future","canEndNow":false,"canReleaseDates":false,"canCancel":true}') then
    raise exception 'Future last date after released prefix is stuck: %',receipt;
  end if;
  receipt:=private.time_off_cancellation_context('22000000-0000-4000-8000-000000000116',
    public.current_employee_id(),'2099-12-25 19:00-07');
  if not (receipt @> '{"phase":"in_progress","canEndNow":false,"canReleaseDates":true,"canCancel":false}') then
    raise exception 'A gap after used leave must permit only future releases: %',receipt;
  end if;
  perform private.expect_failure($q$select private.date_check(117,'2099-12-26','2099-12-26',2)$q$);
  -- Existing fixtures 102/104/105/106/109 test salary, paid leave, HR, payroll and self-review.
  for i in 102..106 loop
    perform private.expect_failure(format('select public.release_approved_leave_dates_v1(%L,%L,0,%L,%L,%L)',
      '21000000-0000-4000-8000-'||lpad(i::text,12,'0'),'11000000-0000-4000-8000-'||lpad(i::text,12,'0'),
      current_date+2,current_date+2,'Blocked'));
  end loop;
  perform private.expect_failure($q$select public.release_approved_leave_dates_v1('21000000-0000-4000-8000-000000000109',
    public.current_employee_id(),0,current_date+2,current_date+2,'Self')$q$,'42501');
  perform public.release_approved_leave_dates_v1('21000000-0000-4000-8000-000000000111',
    '11000000-0000-4000-8000-000000000111',0,current_date+2,current_date+2,'Synthetic departure');
  perform public.end_approved_time_off_now('21000000-0000-4000-8000-000000000111','Returned');
  if not exists(select 1 from private.time_off_request_early_returns where request_id='21000000-0000-4000-8000-000000000111')
    then raise exception 'Early return was lost'; end if;
  officer:='11000000-0000-4000-8000-000000000107';
  perform public.set_staffing_advisory_v1(officer,null,tomorrow,'12:00','Shift outreach');
  receipt:=public.get_staffing_advisories_v1()->0;
  existing:=(receipt->>'id')::uuid;
  if existing is null or receipt ? 'reason' or receipt->>'employeeId'<>officer::text then raise exception 'Staffing read'; end if;
  -- Test the permissions underlying personal, dispatch, HR and supervisor views.
  update private.fixture_accounts set permissions=array['schedule.self.view'] where employee_id=public.current_employee_id();
  perform private.expect_failure('select public.get_staffing_advisories_v1()','42501');
  update private.fixture_accounts set permissions=array['scheduler.view','schedule.view'] where employee_id=public.current_employee_id();
  if public.get_staffing_advisories_v1()->0 is distinct from receipt then raise exception 'Dispatch notice missing'; end if;
  perform private.expect_failure(format('select public.set_staffing_advisory_v1(%L,%L,null,null,%L)',officer,existing,'Read only'),'42501');
  update private.fixture_accounts set permissions=array['schedule.manage'] where employee_id=public.current_employee_id();
  if public.get_staffing_advisories_v1()->0 is distinct from receipt then raise exception 'Supervisor notice missing'; end if;
  perform public.set_staffing_advisory_v1(officer,existing,tomorrow,'14:00','Changed notice');
  receipt:=public.get_staffing_advisories_v1()->0;
  if (receipt->>'id')::uuid=existing or (receipt->>'until')::timestamptz<>(tomorrow+time '14:00') at time zone 'America/Denver'
     or receipt ? 'reason' then raise exception 'Staffing update did not preserve privacy and timing'; end if;
  perform private.expect_failure(format('select public.set_staffing_advisory_v1(%L,%L,null,null,%L)',officer,existing,'Stale'));
  existing:=(receipt->>'id')::uuid;
  update private.fixture_accounts set permissions=array['requests.manage'] where employee_id=public.current_employee_id();
  insert into public.shifts(id,schedule_id,starts_at,ends_at,headcount_required)
    values('71000000-0000-4000-8000-000000000107','60000000-0000-4000-8000-000000000001',now(),now()+interval '1 hour',1);
  insert into public.call_off_reports(id,shift_id) values ('99000000-0000-4000-8000-000000000001','71000000-0000-4000-8000-000000000107');
  receipt:=public.get_call_off_coverage_workspace('99000000-0000-4000-8000-000000000001');
  if receipt#>>'{candidates,0,staffingUntil}' is null or jsonb_array_length(receipt->'candidates')<>1
    or not (receipt#>'{candidates,0}' @> '{"eligible":true,"recommended":false}') or receipt::text like '%Shift outreach%' then raise exception 'Coverage handling'; end if;
  perform set_config('fixture.candidate','11000000-0000-4000-8000-000000000115',true);
  update public.call_off_reports set shift_id='71000000-0000-4000-8000-000000000115'
    where id='99000000-0000-4000-8000-000000000001';
  perform set_config('fixture.shift_start',shift_start::text,true);
  receipt:=public.get_call_off_coverage_workspace('99000000-0000-4000-8000-000000000001');
  if receipt#>>'{candidates,0,eligible}' is distinct from 'true' then raise exception 'Coverage ignored released date'; end if;
  perform set_config('fixture.shift_start','2099-12-26 23:59-07',true);
  receipt:=public.get_call_off_coverage_workspace('99000000-0000-4000-8000-000000000001');
  if not (receipt#>'{candidates,0}' @> '{"eligible":false,"recommended":false,"available":false,"blockReason":"Approved time off overlaps this shift."}') then
    raise exception 'Coverage failed to protect retained leave: %',receipt; end if;
  receipt:=private.flags(officer,now(),now()+interval '1 hour');
  if (receipt->>'available')::boolean or jsonb_array_length(receipt->'warnings')<>1 or jsonb_array_length(receipt->'blockers')<>0 then raise exception 'Advisory was not a warning: %',receipt; end if;
  perform private.expect_failure(format('select public.set_staffing_advisory_v1(%L,null,null,null,%L)',officer,'stale'));
  perform public.set_staffing_advisory_v1(officer,existing,null,null,'Confirmed available');
  if public.get_staffing_advisories_v1()<>'[]'::jsonb then raise exception 'Stale advisory'; end if;
  insert into private.staffing_advisories(employee_id,revision,reviewer_id,recorded_at,unavailable_until,reason)
    values('11000000-0000-4000-8000-000000000118',1,public.current_employee_id(),now()-interval '2 hours',now()-interval '1 hour','Expired notice');
  if public.get_staffing_advisories_v1()<>'[]'::jsonb then raise exception 'Expired status still visible'; end if;
  perform private.expect_failure($q$update private.time_off_date_releases set reason='Changed'$q$,'P0001');
  perform private.expect_failure($q$delete from private.staffing_advisories$q$,'P0001');
  perform set_config('fixture.actor',officer::text,true);
  perform private.expect_failure('select public.get_staffing_advisories_v1()','42501');
  perform private.expect_failure($q$select private.date_check(115,'2099-12-26','2099-12-26',1)$q$,'42501');
  perform private.expect_failure(format('select public.set_staffing_advisory_v1(%L,null,null,null,%L)',officer,'Self'),'42501');
end $test$;

-- Simulate an approval for today and tomorrow with today's prefix released
-- yesterday, using real local dates so cancellation's clock_timestamp runs as-is.
set local fixture.actor='10000000-0000-4000-8000-000000000001';
do $remaining$
declare
  approval uuid:='22000000-0000-4000-8000-000000000119';
  subject uuid:='10000000-0000-4000-8000-000000000004';
  today date:=(clock_timestamp() at time zone 'America/Denver')::date;
  original tstzrange:=private.time_off_window(today,today+1,null,null,'America/Denver');
  receipt jsonb;
begin
  insert into public.time_off_requests(id,employee_id,starts_on,ends_on,status,request_type,employment_type_snapshot,pay_treatment,
    submission_snapshot,affected_shifts_snapshot,decided_by,decided_at,decision_note,decision_snapshot)
  values(approval,subject,today,today+1,'approved','unpaid_time_off','flex','unpaid','{"timeZone":"America/Denver"}',
    '[]',public.current_employee_id(),now()-interval '3 days','Original approval','{"approved":true}');
  insert into private.time_off_date_releases(request_id,revision,reviewer_id,recorded_at,released_from,released_through,
    original_window,released_window,reason) values(approval,1,public.current_employee_id(),lower(original)-interval '1 day',
    today,today,original,private.time_off_window(today,today,null,null,'America/Denver'),'First day released');
  receipt:=public.get_time_off_request_page_v1(target_request_id=>approval);
  if not (receipt#>'{items,0,cancellationContext}' @> '{"phase":"future","canCancel":true,"canReleaseDates":false,"canEndNow":false}')
    or receipt#>>'{items,0,cancellationContext,remaining,0,from}' is distinct from (today+1)::text then
    raise exception 'Missing final-day cancellation: %',receipt; end if;
  perform private.expect_failure(format('select public.end_approved_time_off_now(%L,%L)',approval,'Wrong workflow'));
  perform private.expect_failure($q$select public.cancel_approved_time_off_request('21000000-0000-4000-8000-000000000111','Used')$q$);
  insert into private.hr_leave_cases values(gen_random_uuid(),approval);
  perform private.expect_failure(format('select public.cancel_approved_time_off_request(%L,%L)',approval,'Blocked'));
  delete from private.hr_leave_cases where time_off_request_id=approval;
  perform public.cancel_approved_time_off_request(approval,'Remaining day no longer needed');
  perform public.cancel_approved_time_off_request(approval,'Remaining day no longer needed');
  if not exists(select 1 from public.time_off_requests where id=approval and status='canceled' and starts_on=today and ends_on=today+1)
    or not exists(select 1 from private.time_off_request_cancellations where request_id=approval and request_window=original
      and original_approval->>'decisionNote'='Original approval')
    or not exists(select 1 from private.time_off_date_releases where request_id=approval and reason='First day released')
    or (select count(*) from private.audit_events where row_id=approval::text and operation='CANCEL_APPROVED')<>1
    then raise exception 'Final-day cancellation lost history or was not idempotent'; end if;
end $remaining$;

-- An Eastern reviewer must see the last remaining Denver day through its
-- local midnight, even while the reviewer's own calendar is one date ahead.
do $history$
declare
  approval uuid:='22000000-0000-4000-8000-000000000120';
  cursor_row jsonb;
  page jsonb;
begin
  update public.employees set time_zone='America/New_York' where id=public.current_employee_id();
  insert into public.time_off_requests(id,employee_id,starts_on,ends_on,status,request_type,employment_type_snapshot,pay_treatment,
    submission_snapshot,affected_shifts_snapshot,decided_by,decided_at,decision_note,decision_snapshot,created_at,reason)
  values(approval,'10000000-0000-4000-8000-000000000004','2024-12-24','2024-12-25','approved','unpaid_time_off',
    'flex','unpaid','{"timeZone":"America/Denver"}','[]',public.current_employee_id(),'2024-12-22Z','Original approval',
    '{"approved":true}','2024-12-21Z','Denver midnight check');
  insert into private.time_off_date_releases(request_id,revision,reviewer_id,recorded_at,released_from,released_through,
    original_window,released_window,reason) values(approval,1,public.current_employee_id(),'2024-12-23Z','2024-12-25','2024-12-25',
    private.time_off_window('2024-12-24','2024-12-25',null,null,'America/Denver'),
    private.time_off_window('2024-12-25','2024-12-25',null,null,'America/Denver'),'Last day released');
  cursor_row:=public.get_time_off_request_page_v1('Denver midnight check')#>'{page,currentCursor}';
  page:=public.get_time_off_request_page_v1('Denver midnight check',target_cursor=>cursor_row||'{"asOf":"2024-12-25T06:59:59.999999Z"}');
  if not (page->'counts' @> '{"upcoming":1,"pastOrClosed":0}') then raise exception 'Early history rollover: %',page; end if;
  page:=public.get_time_off_request_page_v1('Denver midnight check',target_cursor=>cursor_row||'{"asOf":"2024-12-25T07:00:00.000000Z"}');
  if not (page->'counts' @> '{"upcoming":0,"pastOrClosed":1}') then raise exception 'Late history rollover: %',page; end if;
end $history$;
