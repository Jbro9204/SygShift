-- Disposable loopback cluster only. No provider, mailbox or push credentials.
do $isolation$
begin
  if current_database()<>'sygshift_timecard_write_fixture' or inet_server_addr() is distinct from inet '127.0.0.1'
     or inet_server_port()=5432 or current_setting('sygshift.test_fixture',true) is distinct from 'time_correction_permission_isolated'
  then raise exception 'The isolated timecard fixture is required.'; end if;
end $isolation$;

-- Use the actual reviewer loop, action resolver and status writer instead
-- of the earlier correction tests' dispatch counters. Simulate only the
-- downstream sinks: every new inbox item attempts both delivery channels.
drop function private.resolve_workflow_notifications(text,uuid,uuid);
drop function private.notify_authorized_workflow_reviewers(text,uuid,uuid,text[],uuid,text,text,text,text,text,boolean,uuid);
drop function private.notify_workflow_status(uuid,text,uuid,text,text,text,text,text,uuid);
create table private.employee_supervisor_assignments(supervisor_employee_id uuid,employee_id uuid);
alter table public.employee_notifications add column campaign_id uuid;
alter table public.call_off_reports add column reported_by uuid;
alter table public.shift_coverage_cases add column id uuid, add column coverage_shift_id uuid;
create table public.shift_requests(id uuid,employee_id uuid,shift_id uuid);
create table public.employee_availability(id uuid,employee_id uuid,submitted_by uuid);
create table public.time_off_requests(id uuid,employee_id uuid);
alter table public.shifts add column is_overtime boolean default false,add column work_type text default 'post';
alter table public.shift_assignments add column assigned_at timestamptz default now();
create table public.employee_notification_email_deliveries(notification_id uuid,recipient_employee_id uuid);
create table private.employee_push_deliveries(notification_id uuid);
create function private.fixture_channel_probes() returns trigger language plpgsql as $$
begin
  insert into public.employee_notification_email_deliveries values(new.id,new.recipient_employee_id);
  insert into private.employee_push_deliveries values(new.id);
  return new;
end
$$;
create trigger fixture_channel_probes after insert on public.employee_notifications
for each row execute function private.fixture_channel_probes();
create trigger notify_time_adjustment_request_workflow after insert or update on public.time_adjustment_requests
for each row execute function private.route_request_workflow_notification();
insert into public.employees(id,username,role,employment_type,status)
  select gen_random_uuid(),'reviewer-'||n,'admin','hourly','active' from generate_series(1,10) n;
insert into auth.users(id) select id from public.employees where username like 'reviewer-%';
insert into private.employee_accounts(employee_id,auth_user_id,activated_at)
  select id,id,now() from public.employees where username like 'reviewer-%';

-- Install delivery guards here.

do $routing$
declare
  trainee uuid := (select id from public.employees where username='fixture8');
  operational uuid := (select id from public.employees where username='fixture9');
  reviewer uuid := private.current_employee_id();
  legacy uuid;
  old_request uuid;
  request_id uuid;
  open_event uuid;
  correction uuid;
begin
  assert not has_function_privilege('authenticated','private.is_training_time_notice(text,uuid)','execute');
  select n.id,n.source_id into strict legacy,old_request from public.employee_notifications n
    where n.source_type='time_adjustment_request';
  -- A former notification is retained for history, not requeued for delivery.
  insert into public.employee_notification_email_deliveries values(legacy,reviewer);
  insert into private.employee_push_deliveries values(legacy);
  assert not exists(select from public.employee_notification_email_deliveries);
  assert not exists(select from private.employee_push_deliveries);
  update public.time_adjustment_requests set status='submitted' where id=old_request;
  update public.employee_notifications set resolved_at=null where id=legacy;
  assert (select resolved_at is not null from public.employee_notifications where id=legacy);
  assert (select count(*) from public.employee_notifications where source_id=old_request)=1;

  insert into public.time_adjustment_requests(employee_id,submitted_by,work_date,issue_type,reason)
    values(trainee,trainee,'2026-11-23','missing_shift','Synthetic test') returning id into request_id;
  assert not exists(select from public.employee_notifications where source_id=request_id);
  assert private.create_workflow_notification(reviewer,'time_adjustment_request',request_id,
    'Review','Time','routine','/time/review','Open') is null;
  update public.time_adjustment_requests set status='under_review' where id=request_id;
  update public.time_adjustment_requests set status='rejected' where id=request_id;
  update public.time_adjustment_requests set status='submitted' where id=request_id;
  assert not exists(select from public.employee_notifications where source_id=request_id);
  assert private.notify_workflow_status(reviewer,'time_adjustment_request',request_id,
    'submitted','Request','Time','/time/review','Open',trainee) is null;

  insert into public.time_events(employee_id,kind,recorded_at,source,idempotency_key)
    values(trainee,'clock_in','2026-11-23 12:00-07','web','training-code') returning id into open_event;
  insert into public.time_event_corrections(time_event_id,voided,reason,requested_by)
    values(open_event,true,'Training correction',trainee) returning id into correction;
  assert private.create_workflow_notification(reviewer,'time_correction_request',correction,
    'Review','Time','routine','/time/review','Open') is null;
  assert public.get_training_pending_time_event_corrections('2026-11-23','2026-11-23')->0->>'id'=correction::text;
  perform public.review_time_event_correction(correction,false,'Synthetic decline',true);
  assert not exists(select from public.employee_notifications where source_id=correction);
  assert not exists(select from public.employee_notification_email_deliveries);
  assert not exists(select from private.employee_push_deliveries);

  -- Batch submit, close and reopen: 128 test requests, 11 eligible reviewers,
  -- no recipient rows, including when a reviewer creates work on behalf of
  -- a test account or a training identity is the submitting party.
  insert into public.time_adjustment_requests(employee_id,submitted_by,work_date,issue_type,reason)
    select case when n%3=0 then operational else trainee end,
      case when n%3=1 then reviewer else trainee end,
      '2025-01-01'::date+n,'missing_shift','Synthetic batch' from generate_series(1,128) n;
  update public.time_adjustment_requests set status='rejected' where reason='Synthetic batch';
  update public.time_adjustment_requests set status='submitted' where reason='Synthetic batch';
  assert (select count(*) from public.time_adjustment_requests where reason='Synthetic batch' and status='submitted')=128;
  assert not exists(select from public.employee_notifications n join public.time_adjustment_requests r on r.id=n.source_id
    where r.reason='Synthetic batch');
  assert not exists(select from public.employee_notification_email_deliveries);
  assert not exists(select from private.employee_push_deliveries);

  -- The same name and the same 11 eligible reviewers, but no enrollment.
  insert into public.time_adjustment_requests(employee_id,submitted_by,work_date,issue_type,reason)
    values(operational,operational,'2026-11-23','missing_shift','Synthetic control') returning id into request_id;
  assert (select count(distinct recipient_employee_id) from public.employee_notifications
    where source_id=request_id and action_required and resolved_at is null)=11, 'Expected exactly 11 controls';
  assert (select count(*) from public.employee_notification_email_deliveries)=11;
  assert (select count(*) from private.employee_push_deliveries)=11;
  update public.time_adjustment_requests set status='rejected' where id=request_id;
  assert (select count(*) from public.employee_notifications
    where source_id=request_id and action_required and resolved_at is not null)=11;
  assert exists(select from public.employee_notifications where source_id=request_id and recipient_employee_id=operational);
end $routing$;

do $dashboard$
declare
  trainee uuid := (select id from public.employees where username='fixture8');
  reviewer_jwt text := current_setting('request.jwt.claims');
  trainee_jwt text := jsonb_build_object('role','authenticated','aal','aal1','sub',trainee,
    'session_id',trainee,'iat',floor(extract(epoch from clock_timestamp())))::text;
  new_event uuid;
  correction uuid;
  snapshot jsonb;
  last_punch jsonb;
begin
  insert into public.permission_catalog(code,requires_mfa) values('time.self.view',false) on conflict do nothing;
  assert position('next_assignment.employee_id = viewer_employee_id'
    in pg_get_functiondef('public.get_timekeeping_dashboard(date)'::regprocedure))>0;
  insert into public.employee_permission_overrides(employee_id,permission_code,effect,reason)
    values(trainee,'time.self.view','grant','Synthetic dashboard');
  perform set_config('request.jwt.claims',trainee_jwt,true);
  snapshot := public.get_timekeeping_dashboard('2026-11-23');
  assert snapshot->>'pendingCorrectionCount'='0', 'Declined corrections are not pending';
  assert snapshot#>>'{recentEvents,0,pendingCorrection}'='false';
  assert snapshot#>>'{recentEvents,0,voided}'='false';
  last_punch := snapshot->'lastEvent';
  insert into public.time_events(employee_id,kind,recorded_at,source,idempotency_key)
    values(trainee,'clock_in','2026-12-26 17:00-07','web','training-void') returning id into new_event;
  insert into public.time_event_corrections(time_event_id,voided,reason,requested_by)
    values(new_event,true,'Synthetic correction',trainee) returning id into correction;
  snapshot := public.get_timekeeping_dashboard('2026-12-26');
  assert snapshot->>'pendingCorrectionCount'='1' and snapshot#>>'{recentEvents,0,pendingCorrection}'='true';
  assert snapshot#>>'{recentEvents,0,voided}'='false' and snapshot#>>'{lastEvent,id}'=new_event::text;
  snapshot := public.get_timekeeping_dashboard('2026-11-23');
  assert snapshot->>'pendingCorrectionCount'='1' and snapshot#>>'{recentEvents,0,pendingCorrection}'='false';
  perform set_config('request.jwt.claims',reviewer_jwt,true);
  perform public.review_time_event_correction(correction,true,'Synthetic void',true);
  assert not exists (select from public.employee_notifications where source_id=correction);
  perform set_config('request.jwt.claims',trainee_jwt,true);
  snapshot := public.get_timekeeping_dashboard('2026-12-26');
  assert snapshot->>'pendingCorrectionCount'='0' and snapshot#>>'{recentEvents,0,pendingCorrection}'='false';
  assert snapshot#>>'{recentEvents,0,voided}'='true' and snapshot#>>'{recentEvents,0,id}'=new_event::text;
  assert snapshot->'lastEvent'=last_punch and last_punch->>'id' is not null;
  perform set_config('request.jwt.claims',reviewer_jwt,true);
end $dashboard$;

do $automatic$
declare
  jwt text := current_setting('request.jwt.claims');
  job uuid := gen_random_uuid();
  schedule uuid := gen_random_uuid();
  slot uuid := gen_random_uuid();
  starts timestamptz := date_trunc('minute',clock_timestamp())-interval '18 hours';
  workers uuid[] := array[gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),gen_random_uuid()];
  test_exception uuid;
  test_calloff uuid;
begin
  insert into public.employees(id,username,first_name,last_name,role,employment_type,status)
    select person,'auto-'||person,'Test','McTester','guard','hourly','active' from unnest(workers) person;
  insert into private.training_accounts values(workers[1]),(workers[2]);
  insert into public.schedules(id,week_starts_on,status) values(schedule,current_date,'published');
  insert into public.shifts(id,schedule_id,starts_at,ends_at,post_id)
    values(slot,schedule,starts,starts+interval '8 hours',gen_random_uuid());
  insert into public.shift_assignments(employee_id,shift_id,status)
    select person,slot,'assigned' from unnest(workers) person;
  insert into public.time_events(employee_id,shift_id,kind,recorded_at,source,idempotency_key)
    values(workers[1],slot,'clock_in',starts,'web','auto-training'),
          (workers[3],slot,'clock_in',starts,'web','auto-control');
  perform set_config('request.jwt.claims','{"role":"service_role"}',true);
  assert public.service_run_timekeeping_automation(job)->>'status'='completed';
  assert public.service_run_timekeeping_automation(job)->>'status'='duplicate';
  perform set_config('request.jwt.claims',jwt,true);
  assert (select count(*) from public.time_events where shift_id=slot and source='system' and kind='clock_out')=2;
  assert (select count(*) from public.timekeeping_operational_exceptions where shift_id=slot)=4;
  assert (select count(*) from public.timekeeping_operational_exception_actions a join public.timekeeping_operational_exceptions x
    on x.id=a.exception_id where x.shift_id=slot and a.action='created')=4;
  assert not exists(select from public.operational_alerts where employee_id in (workers[1],workers[2]));
  assert not exists(select from private.notification_outbox where recipient_employee_id in (workers[1],workers[2]));
  assert exists(select from private.notification_outbox where recipient_employee_id=workers[3] and message_type='automatic_clock_out_employee');
  assert (select count(*) from public.operational_alerts where employee_id in (workers[3],workers[4]))=2;
  select id into strict test_exception from public.timekeeping_operational_exceptions where shift_id=slot and employee_id=workers[1];
  insert into public.call_off_reports(id,employee_id,shift_id) values(gen_random_uuid(),workers[2],slot) returning id into test_calloff;
  insert into private.notification_outbox(aggregate_type,aggregate_id,recipient_employee_id)
    values('timekeeping_operational_exception',test_exception,workers[3]),('call_off_report',test_calloff,workers[3]);
  assert not exists(select from private.notification_outbox where aggregate_id in (test_exception,test_calloff));
  insert into public.operational_alerts(related_record_type,related_record_id)
    values('timekeeping_operational_exception',test_exception),('call_off_report',test_calloff);
  assert not exists(select from public.operational_alerts where related_record_id in (test_exception,test_calloff));
end $automatic$;

-- A reopen, wave or backfill can write notices directly without calling the
-- ordinary reviewer loop. Check every supported source against a control.
do $coverage$
declare
  trainee uuid := (select id from public.employees where username='fixture8');
  operational uuid := (select id from public.employees where username='fixture9');
  reviewer uuid := private.current_employee_id();
  person uuid;
  request uuid;
  coverage_shift uuid;
  message_kind text;
  active_item uuid;
begin
  foreach person in array array[trainee,operational] loop
    request := gen_random_uuid();
    coverage_shift := gen_random_uuid();
    insert into public.operational_alerts(active,related_record_type,related_record_id)
      values(false,'call_off_report',request) returning id into active_item;
    insert into public.call_off_reports(id,employee_id,reported_by) values(request,person,reviewer);
    insert into public.shift_coverage_cases(id,call_off_report_id,coverage_shift_id) values(request,request,coverage_shift);
    insert into public.shift_requests(id,employee_id,shift_id) values(request,operational,coverage_shift);
    insert into public.employee_availability(id,employee_id,submitted_by) values(request,person,reviewer);
    insert into public.time_off_requests values(request,person);
    update public.operational_alerts set active=true where id=active_item;
    assert (select active from public.operational_alerts where id=active_item)=(person=operational);
    foreach message_kind in array array['call_off_request','call_off_report','shift_coverage','shift_request','availability_request','time_off_request'] loop
      insert into public.employee_notifications(recipient_employee_id,sender_employee_id,source_type,source_id,source_key)
        values(reviewer,reviewer,message_kind,request,concat(message_kind,request));
      assert exists(select from public.employee_notifications where source_id=request and source_type=message_kind)=(person=operational);
    end loop;
    insert into private.notification_outbox(message_type,aggregate_type,aggregate_id)
      values('call_off_supervisor_alert','call_off_report',request);
    assert exists(select from private.notification_outbox where aggregate_id=request)=(person=operational);
  end loop;
end $coverage$;

-- Prove the historical cleanup separately from a supervisor's decision.
-- Start with eleven ordinary fixture notices, then enroll that fixture.
create table private.signal_probes(recipient uuid);
create function private.signal_employee_update(uuid,jsonb) returns void language sql as $$
  insert into private.signal_probes values($1)
$$;
create trigger fixture_notice_signal after insert or update on public.employee_notifications
  for each row execute function private.signal_notification_update();
do $retirement$
declare
  person uuid := (select id from public.employees where username='fixture9');
  request_id uuid;
  before_notices jsonb;
  email_count integer;
  push_count integer;
begin
  insert into public.time_adjustment_requests(employee_id,submitted_by,work_date,issue_type,reason)
    values(person,person,'2026-12-26','missing_shift','Synthetic historical case') returning id into request_id;
  assert (select count(*) from private.signal_probes)=11;
  insert into private.training_accounts(employee_id) values(person);
  assert private.is_training_time_notice('time_adjustment_request',request_id);
  select jsonb_agg(to_jsonb(n)-'resolved_at' order by n.id) into before_notices from public.employee_notifications n;
  select count(*) into email_count from public.employee_notification_email_deliveries;
  select count(*) into push_count from private.employee_push_deliveries;
  perform set_config('sygshift.suppress_notification_signal','yes',true);
  assert private.resolve_workflow_notifications('time_adjustment_request',request_id,null)=11;
  assert private.resolve_workflow_notifications('time_adjustment_request',request_id,null)=0;
  assert (select count(*) from public.employee_notifications where source_id=request_id and resolved_at is not null)=11;
  assert (select jsonb_agg(to_jsonb(n)-'resolved_at' order by n.id) from public.employee_notifications n)=before_notices;
  assert (select status from public.time_adjustment_requests where id=request_id)='submitted';
  assert (select count(*) from private.signal_probes)=11;
  assert (select count(*) from public.employee_notification_email_deliveries)=email_count;
  assert (select count(*) from private.employee_push_deliveries)=push_count;
end $retirement$;
