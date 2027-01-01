do $timing$
declare
  officer uuid:=private.current_employee_id();
  reviewer uuid:=(select supervisor_employee_id from private.employee_supervisor_assignments where employee_id=officer limit 1);
  patrol uuid:=gen_random_uuid();
  version uuid:=gen_random_uuid();
  stop uuid:=gen_random_uuid();
  rule uuid:=gen_random_uuid();
  slot uuid;
  request uuid;
  hit uuid;
  visits uuid[]:='{}';
  signed_key uuid:=gen_random_uuid();
  revision uuid:=gen_random_uuid();
  observation jsonb:='{"outcome":"secure","note":"OK","extraReason":null}';
  revised jsonb:='{"outcome":"incident","note":"Check loose gate","extraReason":null}';
  rows jsonb;
  report jsonb;
  original timestamptz:=now()-interval '10 minutes';
  note_text text;
begin
  assert not has_table_privilege('authenticated','private.patrol_hit_timing','SELECT');
  assert not has_table_privilege('authenticated','private.patrol_visit_revisions','SELECT');
  assert not has_function_privilege('anon','public.file_patrol_visit_v1(uuid,uuid,uuid,text,text,text,timestamptz,boolean)','EXECUTE');
  update public.employees set role='guard' where id=officer;
  insert into public.patrol_assignments(id,employee_id,status,route_version_id) values (patrol,officer,'active',version);
  insert into public.patrol_route_stops(id,route_version_id,site_id,allow_photos,latitude,longitude,require_evidence)
    values (stop,version,gen_random_uuid(),true,null,null,false);
  insert into public.patrol_stop_requirements(id,stop_id) values (rule,stop);
  for n in 1..4 loop
    slot:=gen_random_uuid();
    request:=gen_random_uuid();
    note_text:=case when n=1 then 'OK'
      when n=2 then E'Checked: Gate\nFound: OK\nAction: No corrective action needed.'
      when n=4 then 'All gates securely locked'
      else 'All entrances secured during test.' end;
    insert into public.patrol_hit_obligations(id,requirement_id,stop_id,assignment_id,status,due_start_at,due_end_at)
      values(slot,rule,stop,patrol,case when n=1 then 'scheduled' else 'due' end,
        case when n=1 then now()+interval '1 hour' else now()-interval '1 hour' end,
        case when n=2 then now()-interval '15 minutes' else now()+interval '2 hours' end);
    if n=3 then update public.patrol_route_stops set require_evidence=true where id=stop; end if;
    if n=4 then update public.patrol_route_stops set require_evidence=false where id=stop; end if;
    hit:=public.save_patrol_hit(null,patrol,stop,slot,null,'required','secure',note_text,null,'not_configured',
      null,null,null,original,request,false);
    assert not exists(select from private.patrol_hit_timing where hit_id=hit);
    assert public.file_patrol_visit_v1(patrol,hit,request,'secure',note_text,null,original+interval '90 seconds',n<>3)=hit;
    assert public.file_patrol_visit_v1(patrol,hit,request,'secure',note_text,null,now(),true)=hit;
    if n=2 then
      assert exists(select from private.guard_workflow_exceptions where hit_id=hit and exception_code='short_observation_note');
    end if;
    assert exists(select from private.patrol_hit_timing where hit_id=hit and started_at=original
      and ended_at=original+interval '90 seconds' and (case when n=3 then duration_seconds is null else duration_seconds=90 end));
    assert exists(select from public.patrol_hit_obligations where id=slot and
      (case when n=4 then completed_hit_id=hit else completed_hit_id is null end));
    visits:=array_append(visits,hit);
    if n=1 then
      perform public.sign_patrol_visit(hit,'Test Officer',signed_key);
      assert public.revise_patrol_visit_v1(hit,observation,'incident','Check loose gate',null,revision)=hit;
      assert public.revise_patrol_visit_v1(hit,observation,'incident','Check loose gate',null,revision)=hit;
      assert not exists(select from private.patrol_visit_signatures where hit_id=hit);
      assert exists(select from private.patrol_visit_revisions where hit_id=hit and prior_observation->>'note'='OK'
        and prior_signature->>'request_id'=signed_key::text);
      perform pg_temp.expect_rejection(format('select public.sign_patrol_visit(%L,''Test Officer'',%L)',hit,signed_key),
        '22023','This visit was revised%');
      perform pg_temp.expect_rejection(format('select public.sign_patrol_visit_v2(%L,''Test Officer'',gen_random_uuid(),%L)',hit,observation),
        '22023','This visit was revised%');
      perform pg_temp.expect_rejection(format('select public.submit_patrol_assignment(%L,gen_random_uuid(),array[%L]::uuid[])',patrol,hit),
        '22023','Sign each filed%');
      perform public.sign_patrol_visit_v2(hit,'Test Officer',gen_random_uuid(),revised);
      report:=public.submit_patrol_assignment(patrol,gen_random_uuid(),array[hit]);
      perform pg_temp.expect_rejection(format('select public.revise_patrol_visit_v1(%L,%L,''other'',''test'',null,gen_random_uuid())',hit,revised),
        '22023','This visit is part%');
    else
      perform public.sign_patrol_visit(hit,'Test Officer',gen_random_uuid());
    end if;
  end loop;
  assert public.submit_patrol_assignment(patrol,gen_random_uuid(),visits[2:4])->>'reportNumber'=(report->>'reportNumber')||'-S1';
  assert (select count(*)=4 from public.patrol_hits where assignment_id=patrol and status='submitted');
  assert public.get_patrol_visit_receipts(patrol)::text not like '%durationSeconds%';
  perform pg_temp.expect_rejection(format('select public.patrol_checkpoint_review_v1(array[%L]::uuid[],true)',patrol),
    '42501','Verified patrol review access required%');
  perform set_config('qa.actor',reviewer::text,true);
  set local qa.review='true';
  set local qa.training='true';
  update private.employee_supervisor_assignments set assigned_at=now()+interval '1 hour';
  assert public.patrol_checkpoint_review_v1(array[patrol],true)='[]'::jsonb;
  update private.employee_supervisor_assignments set assigned_at=now()-interval '1 day';
  assert public.patrol_checkpoint_review_v1(array[patrol],false)='[]'::jsonb;
  rows:=public.patrol_checkpoint_review_v1(array[patrol],true);
  assert jsonb_array_length(rows)=4;
  assert rows @> jsonb_build_array(jsonb_build_object('hitId',visits[1],
    'timing',jsonb_build_object('durationSeconds',90,'scheduleRelation','early'),
    'issues',array['short_observation_note','early','location_not_configured','fewer_than_two_photos'],
    'report',jsonb_build_object('reportNumber',report->>'reportNumber')));
  assert rows @> '[{"issues":["late","short_observation_note"],"timing":{"scheduleRelation":"late"}}]'::jsonb;
  assert rows @> jsonb_build_array(jsonb_build_object('hitId',visits[4],'issues',array['short_observation_note']));
  assert not (rows @> jsonb_build_array(jsonb_build_object('hitId',visits[3],'issues',array['short_observation_note'])));
  update public.patrol_hits set invalidated_at=now() where id=visits[2];
  assert jsonb_array_length(public.patrol_checkpoint_review_v1(array[patrol],true))=3;
end
$timing$;

-- Exercise the real reader: it reconciles "due" to "missed" before the
-- officer opens the dialog. A late filing must not reverse that decision.
do $late$
declare
  officer uuid:='10000000-0000-4000-8000-000000000001';
  patrol uuid:=gen_random_uuid();
  shift_key uuid:=gen_random_uuid();
  schedule_key uuid:=gen_random_uuid();
  version uuid:=gen_random_uuid();
  stop uuid:=gen_random_uuid();
  rule uuid:=gen_random_uuid();
  slot uuid:=gen_random_uuid();
  request uuid:=gen_random_uuid();
  draft uuid;
  data jsonb;
  call text;
begin
  perform set_config('qa.actor',officer::text,true);
  set local qa.review='false';
  set local fixture.hold='false';
  insert into public.schedules(id,status) values(schedule_key,'published');
  insert into public.shifts(id,schedule_id,starts_at,ends_at)
    values(shift_key,schedule_key,now()-interval '1 hour',now()+interval '1 hour');
  insert into public.shift_assignments(shift_id,employee_id,status) values(shift_key,officer,'confirmed');
  insert into public.patrol_assignments(id,shift_id,employee_id,status,route_version_id)
    values(patrol,shift_key,officer,'active',version);
  insert into public.patrol_routes(id,current_version_id) select route_id,version from public.patrol_assignments where id=patrol;
  insert into public.patrol_route_versions(id) values(version);
  insert into public.patrol_route_stops(id,route_version_id,site_id,allow_photos,latitude,longitude,require_evidence)
    values(stop,version,gen_random_uuid(),true,null,null,false);
  insert into public.patrol_stop_requirements(id,stop_id) values(rule,stop);
  insert into public.patrol_hit_obligations(id,requirement_id,stop_id,assignment_id,status,due_start_at,due_end_at)
    values(slot,rule,stop,patrol,'due',now()-interval '30 minutes',now()-interval '10 minutes');
  data:=public.get_patrol_workspace();
  assert data->'assignments' @> jsonb_build_array(jsonb_build_object('id',patrol,
    'obligations',jsonb_build_array(jsonb_build_object('id',slot,'status','missed','lateFilingAllowed',true))));
  draft:=pg_temp.required_hit(slot,now()-interval '15 minutes',false,null,request);
  call:=format('select public.file_patrol_visit_v1(%L,%L,%L,''secure'',''Checked the synthetic entrance and gates.'',null,now(),false)',
    patrol,draft,request);
  update public.shifts set ends_at=now()-interval '1 second' where id=shift_key;
  perform pg_temp.expect_rejection(call,'22023','This checkpoint is waived%');
  update public.shifts set ends_at=now()+interval '1 hour' where id=shift_key;
  set local fixture.hold='true';
  perform pg_temp.expect_rejection(call,'22023','This checkpoint is waived%');
  set local fixture.hold='false';
  insert into public.patrol_makeup_assignments(id,obligation_id,status) values(gen_random_uuid(),slot,'assigned');
  perform pg_temp.expect_rejection(call,'22023','This checkpoint is waived%');
  update public.patrol_makeup_assignments set status='canceled' where obligation_id=slot;
  update public.patrol_hit_obligations set source='vacancy_recovery',recovery_hit_window_id=gen_random_uuid() where id=slot;
  perform pg_temp.expect_rejection(call,'22023','This checkpoint is waived%');
  update public.patrol_hit_obligations set source='route_plan',recovery_hit_window_id=null where id=slot;
  execute call;
  execute call;
  assert exists(select from private.guard_workflow_exceptions where hit_id=draft and exception_code='late');
  assert exists(select from public.patrol_hit_obligations where id=slot and status='missed' and completed_hit_id is null);
  assert not private.patrol_late_filing_open_v1(slot,officer);
  perform pg_temp.expect_rejection(format('select pg_temp.required_hit(%L,now(),true)',slot),'22023','This checkpoint is waived%');
  assert (select count(*)=1 from public.patrol_hits where obligation_id=slot and status='submitted');
  perform set_config('fixture.jan_late_hit',draft::text,true);
end
$late$;
