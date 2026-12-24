-- Exercise the complete cross-revision incident, then restore the uncorrected
-- fixture for the independent payroll release checks. No live connection.
do $editor_case$
declare
  i incidents;
  day date := '2026-12-20';
  snapshot jsonb;
  pick uuid;
  correction jsonb;
  reason text := 'Verified with Dispatch in the isolated fixture';
begin
  if current_database() <> 'sygshift_timecard_write_fixture' or inet_server_addr() is distinct from inet '127.0.0.1'
     or current_setting('sygshift.test_fixture',true) is distinct from 'time_correction_permission_isolated' then
    raise exception 'Requires isolated payroll fixture';
  end if;
  select * into strict i from incidents where training;
  begin
    foreach pick in array array[i.moved_out,i.extra_out] loop
      snapshot := public.get_shift_time_editor(i.employee,day-1,i.rev3);
      assert jsonb_array_length(snapshot->'events')=4, snapshot::text;
      select jsonb_build_array(jsonb_build_object('id',pick,'kind','clock_out',
        'effectiveAt',e->>'effectiveAt','voided',true)) into strict correction
        from jsonb_array_elements(snapshot->'events') e where e->>'id'=pick::text;
      perform public.save_shift_time_edits(i.employee,day-1,i.rev3,snapshot->>'version',correction,reason,true);
    end loop;
    snapshot := public.get_shift_time_editor(i.employee,day-1,i.patrol);
    correction := jsonb_build_array(jsonb_build_object('id',i.patrol_out,'kind','clock_out','voided',false,
      'restore',true,'effectiveAt','2026-12-20T13:00:00Z'));
    perform public.save_shift_time_edits(i.employee,day-1,i.patrol,snapshot->>'version',correction,reason,true);
    snapshot := public.get_shift_time_editor(i.employee,day,i.rev17);
    correction := jsonb_build_array(jsonb_build_object('id',i.opening,'kind','clock_in','voided',false,
      'effectiveAt','2026-12-21T01:00:00Z'));
    perform public.save_shift_time_edits(i.employee,day,i.rev17,snapshot->>'version',correction,reason,true);
    assert (select count(*)=4 and count(*) filter(where kind='clock_in')=2 from private.get_effective_time_events(i.employee) where not voided);
    raise exception using errcode='ZZ501',message='Discard the isolated correction example';
  exception when sqlstate 'ZZ501' then null; end;
end $editor_case$;
