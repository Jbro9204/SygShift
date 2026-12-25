-- Isolated fixture: preserve unrelated adjoining work, do not delete punches.
do $void$
declare
  entry public.manual_time_entries;
  manager uuid := private.current_employee_id();
  future_start timestamptz := clock_timestamp()+interval '10 days';
  count_before integer;
begin
  select * into strict entry from public.manual_time_entries where employee_id=(select id from public.employees where username='fixture6');
  begin
    perform public.void_manual_time_entry_checked(entry.id,entry.clock_in_at,entry.clock_out_at,entry.last_edited_at,'Checking a locked pair');
    raise exception 'Locked pair could be voided';
  exception when check_violation then assert sqlerrm like '%Locked payroll%',sqlerrm; end;
  select * into strict entry from public.manual_time_entries where employee_id=(select id from public.employees where username='fixture7') and reason='Earlier';
  select count(*) into count_before from public.time_events where employee_id=entry.employee_id;
  begin
    perform public.void_manual_time_entry_checked(entry.id,entry.clock_in_at,entry.clock_out_at,null,'');
    raise exception 'Blank reason allowed';
  exception when check_violation then assert sqlerrm like '%Explain%',sqlerrm; end;
  begin
    perform public.void_manual_time_entry_checked(entry.id,entry.clock_in_at,entry.clock_out_at+interval '1 minute',null,'Checking stale request');
    raise exception 'Stale pair accepted';
  exception when check_violation then assert sqlerrm like '%changed%',sqlerrm; end;
  perform public.void_manual_time_entry_checked(entry.id,entry.clock_in_at,entry.clock_out_at,null,'Correct an accidental manual pair');
  assert (select count(*) from public.time_events where employee_id=entry.employee_id)=count_before;
  assert (select count(*) from private.timekeeping_effective_event_projection where employee_id=entry.employee_id and voided)=2;
  assert (select count(*) from public.manual_time_entry_history where manual_entry_id=entry.id and action='rejected')=1;
  assert (select count(*) from public.manual_time_entries where employee_id=entry.employee_id and approval_status='approved')=1;
  begin
    perform public.void_manual_time_entry_checked(entry.id,entry.clock_in_at,entry.clock_out_at,null,'Checking replay action');
    raise exception 'Replayed pair accepted';
  exception when check_violation then assert sqlerrm like '%changed%',sqlerrm; end;
  begin
    perform public.create_manual_time_entry(entry.employee_id,(future_start at time zone 'America/Denver')::date,future_start,
       future_start+interval '13 hours',manager,null,'Future repro',null,null,true);
    raise exception 'Future time accepted';
  exception when check_violation then assert sqlerrm like '%15 minutes%',sqlerrm; end;
  assert (select count(*) from public.time_events where employee_id=entry.employee_id)=count_before;
end
$void$;
