-- Runs after all original recovery/window checks in an isolated, rollback-only database.
do $field_first$
declare
  assignment uuid := (select id from public.patrol_assignments);
  stop uuid := (select id from public.patrol_route_stops);
  officer uuid := private.current_employee_id();
  reviewer uuid := gen_random_uuid();
  rule uuid := gen_random_uuid();
  slot uuid := gen_random_uuid();
  second_slot uuid := gen_random_uuid();
  earlier_stop uuid := gen_random_uuid();
  earlier_rule uuid := gen_random_uuid();
  makeup uuid := gen_random_uuid();
  hit uuid;
  missing uuid;
  confirmed uuid;
  request uuid := gen_random_uuid();
  receipt jsonb;
  query text;
begin
  assert not has_table_privilege('authenticated','private.guard_workflow_exceptions','SELECT');
  assert not has_table_privilege('anon','private.schedule_conflict_reviews','INSERT');
  assert not has_function_privilege('anon','public.get_guard_workflow_exceptions(uuid)','EXECUTE');
  assert not has_function_privilege('authenticated','private.record_guard_workflow_exception_v1(uuid,uuid,uuid,uuid,text,jsonb)','EXECUTE');
  assert not has_function_privilege('service_role','private.save_patrol_hit_before_continuity_v1(uuid,uuid,uuid,uuid,uuid,text,text,text,text,text,numeric,numeric,numeric,timestamptz,uuid,boolean)','EXECUTE');
  assert (select relrowsecurity and relforcerowsecurity from pg_class where oid='private.guard_workflow_exceptions'::regclass);
  insert into public.patrol_stop_requirements(id,stop_id,minimum_spacing_minutes,required_hits) values(rule,stop,30,2);
  insert into public.patrol_hit_obligations(id,requirement_id,stop_id,assignment_id,status,hit_number,due_start_at)
    values(slot,rule,stop,assignment,'due',1,now()-interval '1 hour'),
      (second_slot,rule,stop,assignment,'scheduled',2,now()+interval '1 minute');
  update public.patrol_route_stops set require_evidence=true;
  hit:=pg_temp.required_hit(slot,now(),false,null,request);
  receipt:=pg_temp.authorize('video','video/mp4',512,null,gen_random_uuid(),hit,'supporting.mp4');
  perform public.service_complete_patrol_evidence_upload(officer,(receipt->>'evidenceId')::uuid,512,'video/mp4','receipt');
  receipt:=pg_temp.authorize('photo','image/jpeg',512,null,gen_random_uuid(),hit);
  assert pg_temp.required_hit(slot,null,true,hit,request)=hit;
  assert pg_temp.required_hit(slot,now(),true,null,request)=hit;
  assert pg_temp.required_hit(slot,null,true,hit)=hit;
  assert (select count(*)=1 from private.guard_workflow_exceptions where hit_id=hit and exception_code='required_media_missing');
  assert (select count(*)=1 from private.audit_events where row_id=hit::text and operation='submit' and new_record->>'creditGranted'='false');
  assert exists(select from public.patrol_hits where id=hit and status='submitted');
  assert exists(select from public.patrol_hit_obligations where id=slot and completed_hit_id is null and status='due');
  missing:=hit;
  perform pg_temp.expect_rejection(format('select pg_temp.required_hit(%L,now()+interval ''1 second'',true,%L)',slot,hit),
    '22023','This checkpoint request differs%');

  -- Missing proof must not start the spacing timer for a valid retry with a new, verified visit.
  request:=gen_random_uuid();
  confirmed:=pg_temp.required_hit(slot,now(),false,null,request);
  receipt:=pg_temp.authorize('photo','image/jpeg',512,null,gen_random_uuid(),confirmed);
  perform public.service_complete_patrol_evidence_upload(officer,(receipt->>'evidenceId')::uuid,512,'image/jpeg','receipt');
  assert pg_temp.required_hit(slot,null,true,confirmed,request)=confirmed;
  assert pg_temp.required_hit(slot,now(),true,null,request)=confirmed;
  assert pg_temp.required_hit(slot,now(),true,confirmed)=confirmed;
  assert exists(select from public.patrol_hit_obligations where id=slot and completed_hit_id=confirmed and status='completed');
  assert (select count(*)=1 from private.audit_events where row_id=confirmed::text and operation='submit');
  perform pg_temp.expect_rejection(format('select pg_temp.required_hit(%L,now(),true)',slot),'22023','This checkpoint is waived%');
  perform pg_temp.expect_rejection(format('select pg_temp.required_hit(%L,now(),true,%L,%L)',slot,missing,request),
    '22023','The checkpoint request key belongs%');
  perform pg_temp.expect_rejection(format($sql$select public.save_patrol_hit(%L,%L,%L,%L,null,'required','secure',
    'A different synthetic note was sent.',null,'unavailable',null,null,null,now(),%L,true)$sql$,
    confirmed,assignment,stop,slot,request),'22023','This checkpoint request differs%');
  update public.patrol_route_stops set require_evidence=false;
  hit:=pg_temp.required_hit(second_slot,now(),true);
  assert (select count(*)=3 from private.guard_workflow_exceptions where hit_id=hit
    and exception_code in ('checkpoint_not_open_yet','checkpoint_early_observation','checkpoint_spacing'));
  assert exists(select from public.patrol_hit_obligations where id=second_slot and completed_hit_id is null);
  update public.patrol_stop_requirements set minimum_spacing_minutes=null where id=rule;
  update public.patrol_hit_obligations set status='due',due_start_at=now() where id=second_slot;
  set local fixture.hold='true';
  hit:=pg_temp.required_hit(second_slot,now(),false);
  assert pg_temp.required_hit(second_slot,null,true,hit)=hit;
  set local fixture.hold='false';
  assert (select count(*)=1 from private.guard_workflow_exceptions where hit_id=hit and exception_code='patrol_schedule_reconciliation');
  assert exists(select from public.patrol_hit_obligations where id=second_slot and completed_hit_id is null);
  hit:=pg_temp.required_hit(second_slot,now()+interval '1 hour',true);
  assert exists(select from private.guard_workflow_exceptions where hit_id=hit and exception_code='checkpoint_future_observation');
  assert exists(select from public.patrol_hit_obligations where id=second_slot and completed_hit_id is null);
  update public.patrol_route_stops set sequence_number=2 where id=stop;
  insert into public.patrol_route_stops(id,route_version_id,sequence_number)
    select earlier_stop,route_version_id,1 from public.patrol_route_stops where id=stop;
  insert into public.patrol_stop_requirements(id,stop_id) values(earlier_rule,earlier_stop);
  insert into public.patrol_hit_obligations(id,requirement_id,stop_id,assignment_id,status,hit_number)
    values(gen_random_uuid(),earlier_rule,earlier_stop,assignment,'due',1);
  update public.patrol_stop_requirements set sequence_required=true where id=rule;
  hit:=pg_temp.required_hit(second_slot,now(),true);
  assert exists(select from private.guard_workflow_exceptions where hit_id=hit and exception_code='checkpoint_sequence');
  assert exists(select from public.patrol_hit_obligations where id=second_slot and completed_hit_id is null);

  update public.patrol_hit_obligations set status='missed' where id=second_slot;
  update public.patrol_route_stops set require_evidence=true;
  insert into public.patrol_makeup_assignments values(makeup,second_slot,assignment,officer,'assigned');
  hit:=public.save_patrol_hit(null,assignment,stop,second_slot,makeup,'makeup','secure',
    'A synthetic makeup visit without proof.',null,'unavailable',null,null,null,now(),gen_random_uuid(),true);
  assert exists(select from private.guard_workflow_exceptions where hit_id=hit and exception_code='required_media_missing');
  assert exists(select from public.patrol_makeup_assignments where id=makeup and status='assigned' and completed_hit_id is null);

  -- Browser GPS payloads commonly carry more digits than the stored scale.
  request:=gen_random_uuid();
  query:=format($sql$select public.save_patrol_hit(null,%L,%L,null,null,'extra','secure',
    'Checked the synthetic entrance and gates.','Requested extra visit','unavailable',
    10.12345678,20.345678987,15.777,now(),%L,true)$sql$,assignment,stop,request);
  execute query into confirmed;
  execute query into hit;
  assert hit=confirmed;
  assert (select count(*)=1 from private.audit_events where row_id=confirmed::text and operation='submit');
  perform pg_temp.expect_rejection(replace(query,'15.777','15.787'),'22023','This checkpoint request differs%');
  update public.patrol_assignments set status='completed' where id=assignment;
  perform pg_temp.expect_rejection(query,'42501','This active patrol assignment%');
  update public.patrol_assignments set status='active' where id=assignment;
  perform pg_temp.expect_rejection('select public.get_guard_workflow_exceptions()','42501','Verified patrol review access required%');
  set local qa.review='true';
  perform pg_temp.expect_rejection('select public.get_guard_workflow_exceptions()','42501','Verified patrol reviewer required%');
  set local qa.review='false';
  insert into public.employees(id,role) values(reviewer,'supervisor');
  perform set_config('qa.actor',reviewer::text,true);
  perform pg_temp.expect_rejection(query,'42501','This active patrol assignment%');
  perform pg_temp.expect_rejection('select public.get_guard_workflow_exceptions()','42501','Verified patrol review access required%');
  set local qa.review='true';
  assert public.get_guard_workflow_exceptions()='[]'::jsonb;
  insert into private.employee_supervisor_assignments values(officer,reviewer,now()+interval '1 hour');
  assert public.get_guard_workflow_exceptions(officer)='[]'::jsonb;
  update private.employee_supervisor_assignments set assigned_at=now()-interval '1 hour';
  assert public.get_guard_workflow_exceptions(officer) @> jsonb_build_array(jsonb_build_object('hitId',missing,'code','required_media_missing'));
  assert public.get_guard_workflow_exceptions(gen_random_uuid())='[]'::jsonb;
  assert public.patrol_checkpoint_review_v1(array[assignment],false) @> '[{"issues":["checkpoint_spacing"]}]'::jsonb;
  assert public.patrol_checkpoint_review_v1(array[assignment],true)='[]'::jsonb;
  insert into private.training_accounts values(officer);
  assert public.get_guard_workflow_exceptions()='[]'::jsonb;
  set local qa.training='true';
  assert public.patrol_checkpoint_review_v1(array[assignment],true) @> '[{"issues":["patrol_schedule_reconciliation"]}]'::jsonb;
  set local qa.mfa='false';
  perform pg_temp.expect_rejection('select public.get_guard_workflow_exceptions()','42501','Verified patrol review access required%');
end
$field_first$;
