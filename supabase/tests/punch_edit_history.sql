-- Synthetic records only. Called inside the existing rollback-only rehearsal.
do $history$
declare
  actor uuid := private.current_employee_id();
  subject uuid := (select id from public.employees where username='time-editor-training');
  guard_id uuid := (select id from public.employees where username='fixture8');
  claims jsonb := auth.jwt();
  punch_id uuid := gen_random_uuid();
  original timestamptz := '2025-09-19 07:00 America/Denver';
  result jsonb;
  seen jsonb;
  n int;
begin
  if current_database() <> 'sygshift_timecard_write_fixture'
    or inet_server_addr() is distinct from inet '127.0.0.1'
    or current_setting('sygshift.test_fixture',true) is distinct from 'time_correction_permission_isolated' then
    raise exception 'Requires the isolated timecard write regression runner.';
  end if;
  assert not has_function_privilege('authenticated','private.punch_edit_history(uuid)','execute');
  assert not has_function_privilege('anon','public.get_time_maintenance(date,date,uuid)','execute');
  assert actor is not null and subject is not null and guard_id is not null;
  update public.employees set first_name='Test',last_name='Reviewer' where id=actor;
  insert into public.time_events(id,employee_id,kind,recorded_at,source,idempotency_key) values
    (punch_id,subject,'clock_in',original,'web',punch_id::text),
    (gen_random_uuid(),subject,'clock_out',original + interval '2 hours','web',gen_random_uuid()::text);
  perform public.supervisor_correct_time_event_checked(punch_id,original+interval '1 minute','clock_in',false,
    'Verified gate arrival',original,'clock_in');
  perform public.supervisor_correct_time_event_checked(punch_id,original+interval '2 minutes','clock_in',false,
    'Rechecked gate log',original+interval '1 minute','clock_in');
  insert into public.time_event_maintenance_notes(time_event_id,action,note,created_by) values
    (punch_id,'location_update','Gate label corrected',actor);
  n := (select count(*) from public.time_event_corrections);
  result := public.get_time_maintenance('2025-09-19','2025-09-19',subject);
  assert jsonb_array_length(result->'events')=2;
  select value into strict seen from jsonb_array_elements(result->'events') where value->>'id'=punch_id::text;
  assert (seen->>'recordedAt')::timestamptz=original;
  assert (seen->>'effectiveAt')::timestamptz=original+interval '2 minutes';
  assert jsonb_array_length(seen->'editHistory')=3;
  assert seen#>>'{editHistory,0,by}'='Test Reviewer';
  assert seen#>>'{editHistory,0,reason}'='Verified gate arrival';
  assert (seen#>>'{editHistory,0,time}')::timestamptz=original+interval '1 minute';
  assert seen#>>'{editHistory,1,reason}'='Rechecked gate log';
  assert (seen#>>'{editHistory,1,time}')::timestamptz=original+interval '2 minutes';
  assert seen#>>'{editHistory,2,action}'='location_update';
  assert seen#>>'{editHistory,2,reason}'='Gate label corrected';
  assert public.get_time_maintenance('2025-09-19','2025-09-19',guard_id)->'events'='[]'::jsonb;
  assert public.get_time_maintenance('2025-09-19','2025-09-19')->'events'='[]'::jsonb;
  assert public.get_time_maintenance('2025-12-21','2025-12-21',subject)::text like '%Verified by Dispatch using synthetic times.%';
  perform set_config('request.jwt.claims',(claims || '{"aal":"aal1"}'::jsonb)::text,true);
  begin
    perform public.get_time_maintenance('2025-09-19','2025-09-19',subject);
    raise exception 'Missing MFA was accepted.';
  exception when insufficient_privilege then null; end;
  perform set_config('request.jwt.claims',(claims || jsonb_build_object('sub',guard_id,'session_id',guard_id))::text,true);
  assert private.current_employee_id()=guard_id and public.has_mfa();
  begin
    perform public.get_time_maintenance('2025-09-19','2025-09-19',subject);
    raise exception 'Guard accessed management history.';
  exception when insufficient_privilege then null; end;
  perform set_config('request.jwt.claims',claims::text,true);
  assert (select count(*) from public.time_event_corrections)=n;
  assert (select recorded_at=original from public.time_events where id=punch_id);
end $history$;
