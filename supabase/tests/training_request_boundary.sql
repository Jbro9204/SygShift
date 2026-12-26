-- Synthetic-only regression, run last within the existing rollback transaction.
do $guard$
begin
  if current_database()<>'sygshift_timecard_write_fixture' or inet_server_addr() is distinct from inet '127.0.0.1'
     or inet_server_port()=5432 or current_setting('sygshift.test_fixture',true) is distinct from 'time_correction_permission_isolated'
  then raise exception 'The isolated timecard fixture is required.'; end if;
end $guard$;
create table private.training_accounts(employee_id uuid primary key);
insert into private.training_accounts select id from public.employees where username='fixture8';
create table public.employee_notifications (
  id uuid primary key default gen_random_uuid(),recipient_employee_id uuid,sender_employee_id uuid,
  source_type text,source_id uuid,source_key text unique,title text,body text,priority text,requires_acknowledgement boolean,
  action_required boolean,action_path text,action_label text,resolved_at timestamptz,expires_at timestamptz,
  read_at timestamptz,dismissed_at timestamptz,created_at timestamptz
);
create function private.employee_can_receive_notification(uuid) returns boolean language sql as $$select true$$;

-- Supply the two independent Operations streams to its real outer reader.
create or replace function private.get_timekeeping_operations_workspace_pre_absence_completion(date,date)
returns jsonb language sql stable as $$
  select jsonb_build_object('serverTimestamp',now(),'canReviewAdjustments',true,
    'adjustmentRequests',jsonb_agg(jsonb_build_object('id',r.id,'employeeId',r.employee_id)),
    'adjustmentRequestActions',jsonb_agg(jsonb_build_object('requestId',r.id,'note',r.reason)),
    'exceptions',jsonb_agg(jsonb_build_object('employeeId',r.employee_id)),
    'employees','[]'::jsonb,'manualEntries','[]'::jsonb,'shifts','[]'::jsonb)
  from public.time_adjustment_requests r where r.work_date between $1 and $2
$$;
-- Install scoped requests here.
do $scope$
declare
  reviewer uuid := private.current_employee_id();
  actor_jwt text := current_setting('request.jwt.claims');
  trainee uuid := (select id from public.employees where username='fixture8');
  regular uuid := (select id from public.employees where username='fixture9');
  employee uuid;
  day date := '2026-11-22';
  test_missing uuid;
  live_missing uuid;
  test_punch uuid;
  live_punch uuid;
  event_id uuid;
  item_id uuid;
  notice_id uuid;
  data jsonb;
  punches int;
begin
  assert reviewer is not null and public.has_mfa() and public.has_effective_permission('time.adjustments.review');
  assert not has_function_privilege('authenticated','private.get_missing_time_request_workspace(date,date)','execute');
  assert not has_function_privilege('authenticated','private.review_missing_time_request(uuid,text,text,boolean)','execute');
  assert not has_function_privilege('anon','public.get_training_pending_time_event_corrections(date,date)','execute');
  update public.employees set first_name='Test',last_name='McTester' where id in (trainee,regular);
  foreach employee in array array[trainee,regular] loop
    insert into public.time_adjustment_requests(employee_id,submitted_by,work_date,issue_type,reason)
      values(employee,employee,day,'missing_shift','Synthetic missing shift') returning id into item_id;
    if employee=trainee then test_missing:=item_id; else live_missing:=item_id; end if;
    insert into public.time_events(employee_id,kind,recorded_at,source,idempotency_key)
      values(employee,'clock_in','2026-11-22 12:00-07','web','boundary-'||employee) returning id into event_id;
    insert into public.time_event_corrections(time_event_id,voided,reason,requested_by)
      values(event_id,true,'Synthetic correction',employee) returning id into item_id;
    if employee=trainee then test_punch:=item_id; else live_punch:=item_id; end if;
  end loop;
  punches := (select count(*) from public.time_events);
  data := public.get_missing_time_request_workspace(day,day);
  assert jsonb_array_length(data->'requests')=1 and data#>>'{requests,0,id}'=live_missing::text;
  assert public.get_pending_time_event_corrections(day,day)->0->>'id'=live_punch::text;
  data := public.get_timekeeping_operations_workspace(day,day);
  assert jsonb_array_length(data->'adjustmentRequests')=1 and data#>>'{adjustmentRequests,0,id}'=live_missing::text;
  assert jsonb_array_length(data->'adjustmentRequestActions')=1 and data#>>'{adjustmentRequestActions,0,requestId}'=live_missing::text;
  assert jsonb_array_length(data->'exceptions')=1 and data#>>'{exceptions,0,employeeId}'=regular::text;
  begin
    perform public.get_training_missing_time_request_workspace(day,day);
    raise exception 'Missing payroll review permission accepted';
  exception when insufficient_privilege then null; end;
  assert private.create_workflow_notification(reviewer,'time_adjustment_request',test_missing,'Review','Time','routine','/time/review','Open') is null;
  insert into public.permission_catalog(code) values('time.export_payroll') on conflict do nothing;
  insert into public.access_role_permissions(role_id,permission_code)
    select id,'time.export_payroll' from public.access_roles where code='system_admin';
  data := public.get_training_missing_time_request_workspace(day,day);
  assert data->>'scope'='training' and jsonb_array_length(data->'requests')=1 and data#>>'{requests,0,id}'=test_missing::text;
  data := public.get_training_timekeeping_operations_workspace(day,day);
  assert data->>'scope'='training' and data->'employees'='[]'::jsonb and data->'exceptions'='[]'::jsonb;
  assert jsonb_array_length(data->'adjustmentRequests')=1 and data#>>'{adjustmentRequests,0,id}'=test_missing::text;
  assert jsonb_array_length(data->'adjustmentRequestActions')=1 and data#>>'{adjustmentRequestActions,0,requestId}'=test_missing::text;
  data := public.get_training_pending_time_event_corrections(day,day);
  assert jsonb_array_length(data)=1 and data->0->>'id'=test_punch::text;
  notice_id:=private.create_workflow_notification(reviewer,'time_adjustment_request',test_missing,'Review','Time','routine','/time/review','Open');
  assert (select action_path=concat('/time/operations?request=',test_missing,'&from=2026-11-21&through=2026-11-23&scope=training')
          from public.employee_notifications where id=notice_id);
  notice_id:=private.create_workflow_notification(reviewer,'time_correction_request',live_punch,'Review','Time','routine','/time/review','Open');
  assert (select action_path=concat('/time/operations?request=',live_punch,'&from=2026-11-21&through=2026-11-23')
          from public.employee_notifications where id=notice_id);
  begin
    perform public.review_time_adjustment_request(test_missing,'rejected','Out of scope');
    raise exception 'Accepted generic decision from another scope';
  exception when insufficient_privilege then null; end;
  begin
    perform public.review_missing_time_request(live_missing,'approved','Out of scope',false,true);
    raise exception 'Training queue accepted regular missing shift';
  exception when insufficient_privilege then null; end;
  begin
    perform public.review_time_event_correction(test_punch,true,'Out of scope');
    raise exception 'Regular queue accepted training punch';
  exception when insufficient_privilege then null; end;
  begin
    perform public.review_time_event_correction(live_punch,true,'Out of scope',true);
    raise exception 'Training queue accepted regular punch';
  exception when insufficient_privilege then null; end;
  perform public.review_time_event_correction(test_punch,false,'Test rejected',true);
  perform public.review_time_event_correction(live_punch,false,'Fixture rejected');
  perform public.review_missing_time_request(test_missing,'rejected','Test rejected',false,true);
  data := public.get_training_missing_time_request_workspace(day,day);
  assert data#>>'{requests,0,status}'='rejected' and jsonb_array_length(data->'punchDecisions')=1 and data#>>'{punchDecisions,0,id}'=test_punch::text;
  data := public.get_missing_time_request_workspace(day,day);
  assert data#>>'{requests,0,status}'='submitted' and jsonb_array_length(data->'punchDecisions')=1 and data#>>'{punchDecisions,0,id}'=live_punch::text;
  perform set_config('request.jwt.claims',jsonb_build_object('role','authenticated','aal','aal1','sub',trainee,
    'session_id',trainee,'iat',floor(extract(epoch from clock_timestamp())))::text,true);
  data := public.get_my_missing_time_request_workspace(day,day);
  assert data#>>'{requests,0,id}'=test_missing::text and data#>>'{punchDecisions,0,id}'=test_punch::text;
  begin
    perform public.get_training_pending_time_event_corrections(day,day);
    raise exception 'Employee reached training review';
  exception when insufficient_privilege then null; end;
  perform set_config('request.jwt.claims',actor_jwt,true);
  assert (select count(*) from public.time_events)=punches;
end $scope$;

-- The prior check recreates a historical reviewer notice. Install the new
-- boundary on top of it, then run the real B7 workflow under that boundary.
-- Install training delivery here.

-- B7: submit as McTester and approve as a different, verified reviewer. Use
-- a completed historical day and a new post with no assignment, so this also
-- exercises the unassigned supervisor punches used by training cycle review.
do $approved_break$
declare
  reviewer uuid := private.current_employee_id();
  reviewer_jwt text := current_setting('request.jwt.claims');
  trainee uuid := (select e.id from public.employees e join private.training_accounts t on t.employee_id=e.id where e.username='fixture8');
  site uuid := gen_random_uuid();
  post uuid := gen_random_uuid();
  day date := '2025-11-13';
  started timestamptz := '2025-11-13 14:00+00';
  request_id uuid;
  receipt jsonb;
  endpoints uuid[];
  before_count int := (select count(*) from public.time_events);
begin
  assert reviewer<>trainee and public.has_mfa();
  insert into public.sites(id,name,active,time_zone,code) values(site,'Synthetic training site',true,'America/Chicago','B7');
  insert into public.posts(id,site_id,name,active) values(post,site,'Synthetic training gate',true);
  perform set_config('request.jwt.claims',jsonb_build_object('role','authenticated','aal','aal1','sub',trainee,
    'session_id',trainee,'iat',floor(extract(epoch from clock_timestamp())))::text,true);
  assert private.current_employee_id()=trainee;
  receipt := public.submit_employee_missing_time_request(day,started,started+interval '8 hours',post,
    30,'McTester missed this test shift',(select time_zone from public.employees where id=trainee),false);
  request_id := (receipt->>'id')::uuid;
  assert receipt->>'status'='submitted' and request_id is not null;
  assert not exists(select from public.employee_notifications n where n.source_id=request_id);
  assert public.get_my_missing_time_request_workspace(day,day)#>>'{requests,0,id}'=request_id::text;
  perform set_config('request.jwt.claims',reviewer_jwt,true);
  assert private.current_employee_id()=reviewer;
  assert public.get_missing_time_request_workspace(day,day)->'requests'='[]'::jsonb;
  assert public.get_training_missing_time_request_workspace(day,day)#>>'{requests,0,id}'=request_id::text;
  begin
    perform public.review_missing_time_request(target_request_id=>request_id,target_decision=>'approved',
      target_decision_note=>'Legacy client cannot approve training',target_confirm_warnings=>false);
    raise exception 'Approved training punches without explicit training scope';
  exception when insufficient_privilege then null; end;
  assert (select count(*) from public.time_events)=before_count;

  begin
    perform public.review_time_adjustment_request(request_id,'approved','Generic writer must not omit the break',false,true);
    raise exception 'Generic adjustment processed a posted missing shift';
  exception when check_violation then
    assert sqlerrm like 'Review this request in Missing time%';
  end;
  assert (select count(*) from public.time_events)=before_count;
  receipt := public.review_missing_time_request(target_request_id=>request_id,target_decision=>'approved',
    target_decision_note=>'Verified the training shift and unpaid break',target_confirm_warnings=>false,target_training=>true);
  select r.applied_time_event_ids into strict endpoints from public.time_adjustment_requests r
    where r.id=request_id and r.status='approved' and r.employee_id=trainee and r.reviewer_id=reviewer
      and r.shift_id is null and r.requested_post_id=post and r.requested_unpaid_break_minutes=30;
  assert cardinality(endpoints)=4 and receipt->'timeEventIds'=to_jsonb(endpoints);
  assert (select array_agg(e.kind::text order by i.n)=array['clock_in','break_start','break_end','clock_out']
    and array_agg(e.recorded_at order by i.n)=array[started,started+interval '3 hours 45 minutes',
      started+interval '4 hours 15 minutes',started+interval '8 hours']
    from unnest(endpoints) with ordinality i(id,n)
    join public.time_events e on e.id=i.id
    join private.timekeeping_effective_event_projection p on p.event_id=e.id and p.employee_id=e.employee_id
    where e.employee_id=trainee and e.source='supervisor' and e.shift_id is null and e.created_by=reviewer
      and e.idempotency_key=concat('approved-missing-time:',request_id,':',i.n)
      and p.manual_entry_id is null and not p.voided and p.effective_at=e.recorded_at and p.effective_kind=e.kind);
  assert public.get_training_missing_time_request_workspace(day,day)#>>'{requests,0,status}'='approved';
  assert not exists(select from public.employee_notifications n where n.source_id=request_id);
  assert public.get_missing_time_request_workspace(day,day)->'requests'='[]'::jsonb;
  begin
    perform public.review_missing_time_request(request_id,'approved','Second approval must not replay',false,true);
    raise exception 'Replayed the training approval';
  exception when check_violation then assert sqlerrm like '%no longer awaiting review%'; end;
  assert (select count(*) from public.time_events)=before_count+4;
  assert (select count(*) from public.time_adjustment_request_actions a
    where a.request_id=(receipt->>'id')::uuid and a.action='approved' and a.actor_id=reviewer)=1;
end $approved_break$;
