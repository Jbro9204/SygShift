do $guard$
begin
  if current_database() <> 'sygshift_timecard_write_fixture'
     or inet_server_addr() is distinct from inet '127.0.0.1' or inet_server_port() = 5432
     or current_setting('sygshift.test_fixture',true) is distinct from 'time_correction_permission_isolated'
  then raise exception 'Requires the isolated timecard write regression runner.'; end if;
end $guard$;
alter table public.employees add column if not exists preferred_name text, add column if not exists time_zone text default 'America/Denver';
alter table public.posts add column if not exists name text;
alter table public.sites add column if not exists name text, add column if not exists code text, add column if not exists time_zone text;
create table public.time_adjustment_requests(id uuid primary key default gen_random_uuid(),employee_id uuid,shift_id uuid,work_date date,
  issue_type text,requested_clock_in_at timestamptz,requested_clock_out_at timestamptz,reason text,submitted_by uuid,notes text,
  status text default 'submitted',submitted_at timestamptz default clock_timestamp(),reviewed_at timestamptz,decision_note text,reviewer_id uuid);
create table public.time_adjustment_request_actions(request_id uuid,action text,note text,actor_id uuid,snapshot jsonb);
-- Install time request profile here.
do $basis$
declare
  actor uuid := private.current_employee_id();
  test_guard uuid := (select id from public.employees where username='fixture8');
  jwt text := current_setting('request.jwt.claims');
  afternoon_id uuid;
  fold_id uuid;
  site_id uuid := gen_random_uuid();
  post_id uuid := gen_random_uuid();
  result jsonb;
  request jsonb;
  punches int := (select count(*) from public.time_events);
begin
  assert actor is not null;
  begin
    perform public.review_time_event_correction(gen_random_uuid(),true,' ');
    raise exception 'Accepted empty approval note';
  exception when check_violation then assert sqlerrm like 'Choose a decision and document%'; end;
  insert into public.permission_catalog(code) values ('time.adjustments.review') on conflict do nothing;
  insert into public.access_role_permissions(role_id,permission_code)
    select id,'time.adjustments.review' from public.access_roles where code='system_admin' on conflict do nothing;
  assert jsonb_array_length(public.get_missing_time_request_workspace('2026-08-17','2026-08-17')->'punchDecisions') >= 4;
  insert into auth.users(id) values(test_guard) on conflict do nothing;
  insert into auth.sessions(id,user_id,not_after) values(test_guard,test_guard,now()+interval '1 day') on conflict do nothing;
  insert into private.employee_accounts(employee_id,auth_user_id,activated_at) values(test_guard,test_guard,now()) on conflict do nothing;
  perform set_config('request.jwt.claims',jsonb_build_object('role','authenticated','aal','aal1','sub',test_guard,
    'session_id',test_guard,'iat',floor(extract(epoch from clock_timestamp())))::text,true);
  assert private.current_employee_id()=test_guard;
  assert jsonb_array_length(public.get_missing_time_request_workspace('2026-08-17','2026-08-17')->'punchDecisions')=0;
  insert into public.sites(id,name,active,time_zone,code) values(site_id,'Site T',true,'America/Chicago','T');
  insert into public.posts(id,site_id,name,active) values(post_id,site_id,'Gate',true);
  result := public.submit_employee_missing_time_request('2025-12-24','2025-12-24 20:00+00','2025-12-24 21:00+00',
    post_id,0,'Test employee 1–2 pm MST','America/Denver',false);
  afternoon_id := (result->>'id')::uuid;
  request := public.get_missing_time_request_workspace('2025-12-24','2025-12-24')->'requests'->0;
  assert request->>'id'=result->>'id' and request->>'requestedTimeZone'='America/Denver'
    and request->>'requestedSiteTimeZone'='America/Chicago'
    and (request->>'requestedClockInAt')::timestamptz='2025-12-24 20:00+00'::timestamptz;
  begin
    perform public.submit_employee_missing_time_request('2025-12-23','2025-12-24 06:30+00','2025-12-24 07:30+00',
      post_id,0,'Test overnight','America/Denver',false);
    raise exception 'Accepted unconfirmed overnight';
  exception when check_violation then assert sqlerrm like 'Confirm the overnight%'; end;
  result := public.submit_employee_missing_time_request('2025-12-23','2025-12-24 06:30+00','2025-12-24 07:30+00',
    post_id,0,'Test overnight','America/Denver',true);
  -- Both instants read 01:30 locally in Denver, one before and one after rollback.
  fold_id := (public.submit_employee_missing_time_request('2025-11-02','2025-11-02 01:30-06','2025-11-02 01:30-07',
    post_id,0,'Test both occurrences at Site T','America/Denver',false)->>'id')::uuid;
  update public.employees set time_zone='America/New_York' where id=test_guard;
  request := public.get_missing_time_request_workspace('2025-12-23','2025-12-23')->'requests'->0;
  assert request->>'id'=result->>'id' and request->>'requestedTimeZone'='America/Denver'
    and request->>'employeeWorkDate'='2025-12-23' and request->>'workDate'='2025-12-24';
  begin
    perform public.submit_employee_missing_time_request('2025-12-24','2025-12-24 20:00+00','2025-12-24 21:00+00',
      post_id,0,'Stale time zone','America/Denver',false);
    raise exception 'Accepted stale employee zone';
  exception when check_violation then assert sqlerrm like 'Your time zone changed%'; end;
  assert (select count(*) from public.time_events)=punches;
  perform set_config('request.jwt.claims',jwt,true);
  assert private.current_employee_id()=actor;
  result := public.review_missing_time_request(afternoon_id,'approved','Confirmed one hour on Site T',false);
  assert result->>'status'='approved';
  assert (select count(*) from public.time_events where employee_id=test_guard and
    ((kind='clock_in' and recorded_at='2025-12-24 20:00+00') or (kind='clock_out' and recorded_at='2025-12-24 21:00+00')))=2;
  assert (select count(*) from public.time_events)=punches+2;
  result := public.review_missing_time_request(fold_id,'approved','Verified both occurrences at Site T',false);
  assert result->>'status'='approved';
  assert (select count(*) from public.time_events where employee_id=test_guard and
    ((kind='clock_in' and recorded_at='2025-11-02 07:30+00') or (kind='clock_out' and recorded_at='2025-11-02 08:30+00')))=2;
  assert (select count(*) from public.time_events)=punches+4;
end $basis$;
