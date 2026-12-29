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

-- #107. A Saturday double at one post is two assignments, even at an exact
-- handoff. Verify the editor shared by both apps, not just the preview math.
do $double$
declare
  worker uuid := gen_random_uuid();
  plan uuid := gen_random_uuid();
  post uuid := gen_random_uuid();
  early uuid := gen_random_uuid();
  late uuid := gen_random_uuid();
  following uuid := gen_random_uuid();
  export_id uuid := gen_random_uuid();
  day date := '2025-12-13';
  boundary timestamptz := '2025-12-13 22:00 America/Denver';
  finish timestamptz := boundary + interval '8 hours';
  reason text := 'Synthetic double confirmed by Dispatch.';
  first_events jsonb;
  version_before text;
  pair jsonb;
  notices_before integer;
begin
  if current_database() <> 'sygshift_timecard_write_fixture' or inet_server_addr() is distinct from inet '127.0.0.1'
    or current_setting('sygshift.test_fixture',true) is distinct from 'time_correction_permission_isolated' then
    raise exception 'Isolated double shift fixture required.';
  end if;
  insert into public.employees(id,username,first_name,last_name,role,employment_type,status)
    values(worker,'editor-double','Test','McTester','guard','hourly','active');
  insert into public.schedules(id,week_starts_on,status,revision) values(plan,day-6,'published',7);
  insert into public.shifts(id,schedule_id,post_id,starts_at,ends_at) values
    (early,plan,post,boundary-interval '4 hours',boundary),(late,plan,post,boundary,finish);
  insert into public.shift_assignments(employee_id,shift_id,status) values(worker,early,'assigned'),(worker,late,'assigned');
  insert into public.time_events(id,employee_id,shift_id,kind,recorded_at,source,idempotency_key) values
    (gen_random_uuid(),worker,early,'clock_in',boundary-interval '4 hours','supervisor',gen_random_uuid()::text),
    (gen_random_uuid(),worker,early,'clock_out',boundary,'system',gen_random_uuid()::text);
  insert into public.timekeeping_operational_exceptions(employee_id,shift_id,exception_code,scheduled_start_at,scheduled_end_at)
    values(worker,late,'missing_clock_in',boundary,finish);
  -- An already recorded shift the following evening is not part of the repair.
  insert into public.shifts(id,schedule_id,post_id,starts_at,ends_at)
    values(following,plan,post,boundary+interval '24 hours',finish+interval '24 hours');
  insert into public.shift_assignments(employee_id,shift_id,status) values(worker,following,'assigned');
  insert into public.time_events(id,employee_id,shift_id,kind,recorded_at,source,idempotency_key) values
    (gen_random_uuid(),worker,following,'clock_in',boundary+interval '24 hours','web',gen_random_uuid()::text),
    (gen_random_uuid(),worker,following,'clock_out',finish+interval '24 hours','web',gen_random_uuid()::text);
  insert into public.timekeeping_operational_exceptions(employee_id,shift_id,exception_code,scheduled_start_at,scheduled_end_at)
    values(worker,following,'late_clock_in',boundary+interval '24 hours',finish+interval '24 hours');
  create temporary view tc107_protected as
    select 'event' as kind,to_jsonb(e) as record from public.time_events e
    union all select 'exception',to_jsonb(x) from public.timekeeping_operational_exceptions x
    union all select 'export',to_jsonb(r) from private.payroll_export_rows r
    union all select 'batch',to_jsonb(b) from private.payroll_export_batches b
    union all select 'notice',to_jsonb(n) from private.notification_outbox n;
  create temporary table tc107_before on commit drop as
    select * from tc107_protected where record->>'shift_id' is distinct from late::text;
  select count(*) into notices_before from private.notification_outbox;
  first_events := public.get_shift_time_editor(worker,day,early)->'events';
  assert jsonb_array_length(first_events)=2;
  version_before := public.get_shift_time_editor(worker,day,late)->>'version';
  assert version_before is not null;
  pair := jsonb_build_array(
    jsonb_build_object('kind','clock_in','effectiveAt',boundary,'voided',false),
    jsonb_build_object('kind','clock_out','effectiveAt',finish,'voided',false));
  begin
    perform public.get_shift_time_editor(worker,day,gen_random_uuid());
    raise exception 'Unknown assignment accepted';
  exception when check_violation then assert sqlerrm like 'This shift does not match%'; end;
  begin
    perform public.save_shift_time_edits(private.current_employee_id(),day,late,version_before,pair,reason,true);
    raise exception 'Self-review accepted';
  exception when insufficient_privilege then assert sqlerrm like 'A different time manager%'; end;
  -- Roll these changes back with the rejected request in each subtransaction.
  begin
    update public.access_role_permissions set enabled=false where permission_code='time.manual_entry.create';
    assert not public.has_effective_permission('time.manual_entry.create');
    assert public.get_shift_time_editor(worker,day,late)->>'blocked' like 'A manager with manual entry%';
    perform public.save_shift_time_edits(worker,day,late,version_before,
      pair,reason,true);
    raise exception 'Permission revoked after preview but pair accepted';
  exception when check_violation then assert sqlerrm like 'These punches changed%'; end;
  begin
    insert into private.payroll_export_batches values(export_id,day,day+1);
    insert into private.payroll_export_rows values(worker,late,export_id,'{}');
    assert public.get_shift_time_editor(worker,day,late)->>'blocked' like 'Payroll has locked%';
    perform public.save_shift_time_edits(worker,day,late,version_before,
      pair,reason,true);
    raise exception 'Export locked after preview but pair accepted';
  exception when check_violation then assert sqlerrm like 'These punches changed%'; end;
  begin
    perform public.save_shift_time_edits(worker,day,late,version_before,
      jsonb_set(pair,'{0,effectiveAt}',to_jsonb(boundary-interval '1 second')),reason,true);
    raise exception 'One second of overlap accepted';
  exception when check_violation then assert sqlerrm like '%overlap%',sqlerrm; end;
  assert not exists(select from public.time_events where employee_id=worker and shift_id=late);
  perform public.save_shift_time_edits(worker,day,late,version_before,pair,reason,true);
  begin
    perform public.save_shift_time_edits(worker,day,late,version_before,pair,reason,true);
    raise exception 'Stale double shift save accepted';
  exception when check_violation then assert sqlerrm like 'These punches changed%'; end;
  assert public.get_shift_time_editor(worker,day,early)->'events'=first_events;
  assert (select count(*)=1 and bool_and(shift_id=late and work_date=day and clock_in_at=boundary and clock_out_at=finish)
    from public.manual_time_entries where employee_id=worker);
  assert (select count(*)=4 and sum(case when effective_kind='clock_in' then -1 else 1 end
    * extract(epoch from effective_at))=12*3600 from private.timekeeping_effective_event_projection
    where employee_id=worker and coalesce(explicit_occurrence_shift_id,stored_shift_id) in (early,late) and not voided);
  assert (select count(*)=1 and sum(extract(epoch from
    (least(clock_out_at,(day+1)::timestamp at time zone 'America/Denver')-clock_in_at)))=2*3600
    from public.manual_time_entries where employee_id=worker and shift_id=late);
  assert not exists (
    (select * from tc107_before except all select * from tc107_protected)
    union all
    (select * from tc107_protected where kind not in ('event','exception') or record->>'shift_id' is distinct from late::text
      except all select * from tc107_before));
  assert (select status='resolved' from public.timekeeping_operational_exceptions where employee_id=worker and shift_id=late);
  assert (select count(*) from private.notification_outbox)=notices_before;
end $double$;
