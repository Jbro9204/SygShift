-- Disposable PostgreSQL only. The parent fixture controls the sole rollback.
do $editor$
declare
  employee uuid := gen_random_uuid();
  original uuid := gen_random_uuid();
  current_id uuid := gen_random_uuid();
  peer_slot uuid := gen_random_uuid();
  morning uuid := gen_random_uuid();
  night uuid := gen_random_uuid();
  split_out uuid := gen_random_uuid();
  split_in uuid := gen_random_uuid();
  day_off date := '2025-12-09';
  post uuid := gen_random_uuid();
  schedule_a uuid := gen_random_uuid();
  schedule_b uuid := gen_random_uuid();
  punch_in uuid := gen_random_uuid();
  punch_out uuid := gen_random_uuid();
  payroll_id uuid := gen_random_uuid();
  day date := '2025-12-21';
  start_at timestamptz := '2025-12-21 18:00 America/Denver';
  end_at timestamptz := start_at + interval '13 hours';
  reason text := 'Verified by Dispatch using synthetic times.';
  entry jsonb;
  data jsonb;
  edits jsonb;
  claims text := current_setting('request.jwt.claims');
begin
  if current_database() <> 'sygshift_timecard_write_fixture' or inet_server_addr() is distinct from inet '127.0.0.1'
    or current_setting('sygshift.test_fixture',true) is distinct from 'time_correction_permission_isolated' then
    raise exception 'Isolated time editor fixture required.';
  end if;
  assert not has_function_privilege('anon','public.get_shift_time_editor(uuid,date,uuid,uuid)','execute');
  assert not has_function_privilege('anon','public.save_shift_time_edits(uuid,date,uuid,text,jsonb,text,boolean,uuid)','execute');
  assert private.current_employee_id() is not null;
  insert into public.employees(id,username,first_name,last_name,role,employment_type,status)
    values(employee,'time-editor-training','Test','McTester','guard','hourly','active');
  insert into public.schedules(id,week_starts_on,status,revision) values(schedule_a,day,'superseded',3),(schedule_b,day,'published',14);
  insert into public.shifts(id,schedule_id,post_id,starts_at,ends_at) values
    (original,schedule_a,post,start_at,end_at),(current_id,schedule_b,post,start_at,end_at);
  insert into public.shift_assignments(employee_id,shift_id,status) values(employee,current_id,'assigned');
  insert into public.time_events(id,employee_id,shift_id,kind,recorded_at,source,idempotency_key) values
    (punch_in,employee,original,'clock_in',start_at,'web',punch_in::text),
    (punch_out,employee,current_id,'clock_out',end_at,'system',punch_out::text);
  perform set_config('request.jwt.claims',(claims::jsonb || '{"aal":"aal1"}'::jsonb)::text,true);
  begin
    perform public.get_shift_time_editor(employee,day,current_id);
    raise exception 'MFA was not enforced';
  exception when insufficient_privilege then null; end;
  perform set_config('request.jwt.claims',claims,true);
  data := public.get_shift_time_editor(employee,day,current_id);
  assert data->>'blocked' is null and data->'events'->0->>'revision'='3' and data->'events'->1->>'revision'='14';
  assert data->>'assignedShiftId'=current_id::text;
  insert into public.shifts(id,schedule_id,post_id,starts_at,ends_at) values(peer_slot,schedule_b,post,start_at,end_at);
  entry := public.get_shift_time_editor(employee,day,peer_slot);
  assert entry->>'assignedShiftId'=current_id::text and entry->>'shiftId'=peer_slot::text
    and entry->'events'=data->'events';
  begin
    insert into public.shift_assignments(employee_id,shift_id,status) values(employee,peer_slot,'assigned');
    perform public.get_shift_time_editor(employee,day,peer_slot);
    raise exception 'Ambiguous peer assignment was editable';
  exception when check_violation then assert sqlerrm like 'This employee has more than one%'; end;
  edits := jsonb_build_array(
    jsonb_build_object('id',punch_in,'kind','clock_in','effectiveAt',start_at,'voided',false),
    jsonb_build_object('id',punch_out,'kind','clock_out','effectiveAt',end_at-interval '1 hour','voided',false));
  begin
    perform public.save_shift_time_edits(employee,day,current_id,data->>'version',edits,reason,true);
    raise exception 'Unchanged save was accepted';
  exception when check_violation then assert sqlerrm like 'No change%'; end;
  edits := jsonb_set(edits,'{0,effectiveAt}',to_jsonb(start_at - interval '6 hours'));
  begin
    perform public.save_shift_time_edits(employee,day,current_id,data->>'version',edits,reason,true);
    raise exception 'Out of bounds accepted';
  exception when check_violation then assert sqlerrm like '%outside the linked shift%'; end;
  assert not exists(select from public.time_event_corrections where time_event_id in (punch_in,punch_out));
  assert not exists(select from public.time_event_maintenance_notes where time_event_id in (punch_in,punch_out));
  edits := jsonb_set(edits,'{0,effectiveAt}',to_jsonb(start_at + interval '5 minutes'));
  begin
    perform public.save_shift_time_edits(employee,day,current_id,data->>'version',edits,reason,false);
    raise exception 'Unconfirmed auto-close accepted';
  exception when check_violation then assert sqlerrm like 'Confirm%'; end;
  perform public.save_shift_time_edits(employee,day,current_id,data->>'version',edits,reason,true);
  assert (select count(*) from public.time_events where employee_id=employee)=2;
  insert into public.time_events(id,employee_id,kind,recorded_at,source,idempotency_key) values
    (morning,employee,'clock_in','2025-12-09 07:00 America/Denver','web',morning::text),
    (gen_random_uuid(),employee,'clock_out','2025-12-09 09:00 America/Denver','web',gen_random_uuid()::text),
    (night,employee,'clock_in','2025-12-09 21:00 America/Denver','web',night::text),
    (gen_random_uuid(),employee,'clock_out','2025-12-10 04:00 America/Denver','web',gen_random_uuid()::text);
  entry := public.get_shift_time_editor(employee,day_off,null);
  assert jsonb_array_length(entry->'sessions')=2 and not entry ? 'version',entry::text;
  entry := public.get_shift_time_editor(employee,day_off,null,night);
  assert jsonb_array_length(entry->'events')=2 and entry->'events'->0->>'id'=night::text
    and (entry->'events'->1->>'effectiveAt')::timestamptz='2025-12-10 04:00 America/Denver'::timestamptz,entry::text;
  begin
    perform public.get_shift_time_editor(employee,day_off,null,punch_in);
    raise exception 'An unrelated occurrence was editable';
  exception when no_data_found then null; end;
  begin
    perform public.save_shift_time_edits(employee,day_off,null,entry->>'version',edits,reason,true,morning);
    raise exception 'An overnight review wrote to the morning shift';
  exception when check_violation then assert sqlerrm like 'These punches changed%'; end;
  assert (select count(*) from public.time_event_corrections where time_event_id in (punch_in,punch_out))=2;
  assert (select recorded_at=start_at from public.time_events where id=punch_in);
  begin
    perform public.save_shift_time_edits(employee,day,current_id,data->>'version',edits,reason,true);
    raise exception 'Stale save accepted';
  exception when check_violation then assert sqlerrm like 'These punches changed%'; end;
  data := public.get_shift_time_editor(employee,day,original);
  assert data->'events'->0->'history'->0->>'reason'=reason;
  assert (data->'events'->1->>'effectiveAt')::timestamptz=end_at-interval '1 hour';
  begin
    perform public.save_shift_time_edits(employee,day,original,data->>'version',jsonb_build_array((edits->0)-'id'),reason,true);
    raise exception 'Duplicate punch accepted';
  exception when check_violation then assert sqlerrm like 'Only add missing%'; end;
  -- Two legitimate work periods on a single shift, separated by an unpaid
  -- gap. Verify a single edit, reject reordered periods and false voids.
  insert into public.time_events(id,employee_id,shift_id,kind,recorded_at,source,idempotency_key) values
    (split_out,employee,original,'clock_out',start_at+interval '3 hours','web',split_out::text),
    (split_in,employee,original,'clock_in',start_at+interval '5 hours','web',split_in::text);
  data := public.get_shift_time_editor(employee,day,current_id);
  edits := jsonb_build_array(jsonb_build_object('id',split_out,'kind','clock_out','effectiveAt',start_at+interval '3 hours','voided',true));
  begin
    perform public.save_shift_time_edits(employee,day,current_id,data->>'version',edits,reason,true);
    raise exception 'Voided a valid split endpoint';
  exception when check_violation then assert sqlerrm like 'Keep each work period%'; end;
  edits := jsonb_set(jsonb_set(edits,'{0,voided}','false'),'{0,effectiveAt}',to_jsonb(start_at+interval '6 hours'));
  begin
    perform public.save_shift_time_edits(employee,day,current_id,data->>'version',edits,reason,true);
    raise exception 'Interleaved two work periods';
  exception when check_violation then assert sqlerrm like 'Keep each work period%'; end;
  edits := jsonb_set(edits,'{0,effectiveAt}',to_jsonb(start_at+interval '3 hours 15 minutes'));
  perform public.save_shift_time_edits(employee,day,current_id,data->>'version',edits,reason,true);
  entry := public.get_shift_time_editor(employee,day,current_id);
  assert entry->'events'->0=data->'events'->0 and entry->'events'->2=data->'events'->2
    and entry->'events'->3=data->'events'->3 and (entry->'events'->1->>'effectiveAt')::timestamptz=start_at+interval '3 hours 15 minutes';
  insert into private.payroll_export_batches(id,from_date,through_date) values(payroll_id,day,day+2);
  insert into private.payroll_export_rows(employee_id,shift_id,batch_id) values(employee,current_id,payroll_id);
  entry := public.get_shift_time_editor(employee,day,original);
  assert entry->>'blocked' like 'Payroll has locked%';
  begin
    perform public.save_shift_time_edits(employee,day,original,entry->>'version',edits,reason,true);
    raise exception 'Locked period accepted';
  exception when check_violation then assert sqlerrm like 'Payroll has locked%'; end;
end $editor$;
