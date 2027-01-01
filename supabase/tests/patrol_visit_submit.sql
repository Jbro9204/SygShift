do $visits$
declare
  officer uuid:=private.current_employee_id();
  reviewer uuid:=(select id from public.employees where role='supervisor' limit 1);
  patrol uuid:=gen_random_uuid();
  route_version uuid:=gen_random_uuid();
  stop uuid:=gen_random_uuid();
  rule uuid:=gen_random_uuid();
  slot uuid:=gen_random_uuid();
  draft uuid;
  extra uuid;
  filed uuid;
  request uuid:=gen_random_uuid();
  sign_key uuid:=gen_random_uuid();
  submit_key uuid:=gen_random_uuid();
  evidence uuid;
  signed jsonb;
  report jsonb;
  rows jsonb;
begin
  assert not has_table_privilege('authenticated','private.patrol_visit_signatures','SELECT');
  assert not has_table_privilege('authenticated','private.patrol_assignment_submissions','SELECT');
  assert not has_function_privilege('anon','public.sign_patrol_visit(uuid,text,uuid)','EXECUTE');
  assert not has_function_privilege('authenticated','public.service_record_patrol_evidence_metadata(uuid,uuid,timestamptz,text)','EXECUTE');
  assert reviewer is not null;
  insert into public.patrol_assignments(id,employee_id,status,route_version_id) values (patrol,officer,'active',route_version);
  insert into public.patrol_route_stops(id,route_version_id,site_id,allow_photos,latitude,longitude,require_evidence)
    values (stop,route_version,gen_random_uuid(),true,null,null,false);
  insert into public.patrol_stop_requirements(id,stop_id) values (rule,stop);
  insert into public.patrol_hit_obligations(id,requirement_id,stop_id,assignment_id,status,due_start_at)
    values(slot,rule,stop,patrol,'due',now()-interval '1 hour');

  -- A blank reason used to fail the real table constraint even for drafts.
  draft:=public.save_patrol_hit(null,patrol,stop,null,null,'extra','secure','','','not_configured',
    null,null,null,now(),request,false);
  perform pg_temp.expect_rejection(format('select public.sign_patrol_visit(%L,''Test Officer'',gen_random_uuid())',draft),
    '22023','Only your own%');
  perform pg_temp.expect_rejection(format('select public.submit_patrol_assignment(%L,gen_random_uuid(),array[]::uuid[])',patrol),
    '22023','File a visit%');
  set local fixture.permission='patrol.evidence.upload';
  evidence:=(pg_temp.authorize('photo','image/jpeg',512,null,gen_random_uuid(),draft)->>'evidenceId')::uuid;
  perform public.service_record_patrol_evidence_metadata(officer,evidence,now()-interval '5 minutes','unknown');
  perform public.service_complete_patrol_evidence_upload(officer,evidence,512,'image/jpeg','receipt');
  perform public.service_record_patrol_evidence_metadata(officer,evidence,now(),'camera');
  assert exists(select from public.patrol_hit_evidence where id=evidence and captured_at=now()-interval '5 minutes'
    and media_source='unknown' and stored_at is not null);
  extra:=public.save_patrol_hit(draft,patrol,stop,null,null,'extra','secure','OK','Go','not_configured',
    null,null,null,now(),request,true);
  assert (select count(*)=3 from private.guard_workflow_exceptions where hit_id=extra
    and exception_code in ('short_observation_note','short_extra_reason','location_not_configured'));
  perform pg_temp.expect_rejection(format('select public.submit_patrol_assignment(%L,gen_random_uuid(),array[%L]::uuid[])',patrol,extra),
    '22023','Sign each filed%');
  assert public.get_patrol_visit_receipts(patrol)->>'officerName'='Test Officer';
  assert public.get_patrol_visit_receipts(patrol)::text not like '%capturedAt%';
  perform pg_temp.expect_rejection(format('select public.sign_patrol_visit(%L,''Synthetic Officer'',gen_random_uuid())',extra),
    '22023','Type your name%');
  set local qa.complete='false';
  perform pg_temp.expect_rejection(format('select public.sign_patrol_visit(%L,''Test Officer'',gen_random_uuid())',extra),
    '42501','Patrol hit completion%');
  set local qa.complete='true';
  signed:=public.sign_patrol_visit(extra,'Test Officer',sign_key);
  assert signed->>'signedAt'=public.sign_patrol_visit(extra,'Test Officer',sign_key)->>'signedAt';
  report:=public.submit_patrol_assignment(patrol,submit_key,array[extra]);
  assert report->>'reportNumber' like 'PAT-%' and report->>'revision'='1';
  assert public.submit_patrol_assignment(patrol,submit_key,array[extra])->>'replay'='true';
  assert public.submit_patrol_assignment(patrol,gen_random_uuid(),array[extra])->>'submittedAt'=report->>'submittedAt';

  -- A new hit is not silently made part of the original report.
  filed:=pg_temp.required_hit(slot,now(),true);
  assert exists(select from public.patrol_hit_obligations where id=slot and completed_hit_id=filed);
  assert exists(select from private.guard_workflow_exceptions where hit_id=filed and exception_code='location_not_configured');
  perform pg_temp.expect_rejection(format('select public.submit_patrol_assignment(%L,%L,array[%L]::uuid[])',patrol,submit_key,filed),
    '22023','This request%');
  perform pg_temp.expect_rejection(format('select public.sign_patrol_visit(%L,''Test Officer'',%L)',filed,sign_key),
    '22023','This signature%');
  perform public.sign_patrol_visit(filed,'Test Officer',gen_random_uuid());
  assert public.submit_patrol_assignment(patrol,gen_random_uuid(),array[filed])->>'reportNumber'=(report->>'reportNumber')||'-S1';
  assert public.submit_patrol_assignment(patrol,submit_key,array[extra])->>'revision'='1';
  perform pg_temp.expect_rejection(format('select public.submit_patrol_assignment(%L,gen_random_uuid(),array[%L,%L]::uuid[])',patrol,extra,filed),
    '22023','Filed visits changed%');
  assert public.get_patrol_visit_receipts(patrol)#>>'{reports,0,hitIds,0}'=extra::text;
  assert public.get_patrol_visit_receipts(patrol)#>>'{reports,1,hitIds,0}'=filed::text;
  assert (select count(*)=2 from private.audit_events where table_name='patrol_assignment_submissions');
  assert (select count(*)=2 from private.audit_events where table_name='patrol_visit_signatures');

  slot:=gen_random_uuid();
  insert into public.patrol_hit_obligations(id,requirement_id,stop_id,assignment_id,status,due_start_at)
    values(slot,rule,stop,patrol,'due',now()-interval '1 hour');
  filed:=public.save_patrol_hit(null,patrol,stop,slot,null,'required','secure','OK',null,'not_configured',
    null,null,null,now(),gen_random_uuid(),true);
  assert exists(select from private.guard_workflow_exceptions where hit_id=filed and exception_code='short_observation_note');
  assert exists(select from public.patrol_hit_obligations where id=slot and completed_hit_id is null);
  update public.patrol_route_stops set latitude=10,longitude=20 where id=stop;
  filed:=pg_temp.required_hit(slot,now(),true);
  assert exists(select from private.guard_workflow_exceptions where hit_id=filed and exception_code='location_unverified');
  assert exists(select from public.patrol_hit_obligations where id=slot and completed_hit_id is null);
  update public.patrol_route_stops set latitude=null,longitude=null where id=stop;
  filed:=pg_temp.required_hit(slot,now()-interval '2 hours',true);
  assert exists(select from public.patrol_hit_obligations where id=slot and completed_hit_id is null);
  assert exists(select from private.guard_workflow_exceptions where hit_id=filed and exception_code='checkpoint_early_observation');
  update public.patrol_hit_obligations set due_end_at=now()-interval '10 minutes' where id=slot;
  filed:=pg_temp.required_hit(slot,now(),true);
  assert exists(select from private.guard_workflow_exceptions where hit_id=filed and exception_code='late');
  assert exists(select from public.patrol_hit_obligations where id=slot and completed_hit_id is null);

  perform set_config('qa.actor',reviewer::text,true);
  set local qa.review='true';
  perform pg_temp.expect_rejection(format('select public.get_patrol_visit_receipts(%L)',patrol),'42501','Your patrol%');
  perform pg_temp.expect_rejection(format('select public.sign_patrol_visit(%L,''Test Officer'',gen_random_uuid())',extra),
    '22023','Only your own%');
  assert public.patrol_checkpoint_review_v1(array[patrol],false)='[]'::jsonb; -- training officer
  set local qa.training='true';
  rows:=public.patrol_checkpoint_review_v1(array[patrol],true);
  assert rows @> jsonb_build_array(jsonb_build_object('hitId',extra,
    'issues',array['short_observation_note','short_extra_reason'],
    'report',jsonb_build_object('reportNumber',report->>'reportNumber','signedName','Test Officer'),
    'evidence',jsonb_build_array(jsonb_build_object('evidenceId',evidence,'capturedAt',now()-interval '5 minutes'))));
  assert (select count(*)=1 from jsonb_array_elements(rows) h,jsonb_array_elements_text(h->'issues') issue
    where h->>'hitId'=extra::text and issue='location_not_configured');
  update private.employee_supervisor_assignments set assigned_at=clock_timestamp()+interval '1 second';
  assert public.patrol_checkpoint_review_v1(array[patrol],true)='[]'::jsonb;
  set local qa.mfa='false';
  perform pg_temp.expect_rejection(format('select public.patrol_checkpoint_review_v1(array[%L]::uuid[],true)',patrol),
    '42501','Verified patrol review%');
  perform set_config('qa.actor',officer::text,true);
  set local qa.mfa='true';
  set local qa.review='false';
end
$visits$;

do $privacy$
declare
  officer uuid:=private.current_employee_id();
  live uuid:=gen_random_uuid();
  mypost uuid:=gen_random_uuid();
  oldpost uuid:=gen_random_uuid();
  myshift uuid:=gen_random_uuid();
  past uuid:=gen_random_uuid();
  foreign_shift uuid:=gen_random_uuid();
  snapshot jsonb;
  result jsonb;
begin
  insert into public.schedules(id,status) values(live,'published');
  insert into public.posts(id,site_id) values(mypost,gen_random_uuid()),(oldpost,gen_random_uuid());
  insert into public.shifts(id,schedule_id,post_id,ends_at) values
    (myshift,live,mypost,now()+interval '3 hours'),(past,live,oldpost,now()-interval '1 day'),
    (foreign_shift,live,oldpost,now()+interval '3 hours');
  insert into public.shift_assignments(shift_id,employee_id,status) values(myshift,officer,'assigned'),(past,officer,'completed');
  insert into public.announcements(id,kind,shift_id) values(gen_random_uuid(),'open_shift',myshift),
    (gen_random_uuid(),'overtime',foreign_shift),(gen_random_uuid(),'event',foreign_shift),
    (gen_random_uuid(),'open_shift',foreign_shift),(gen_random_uuid(),'general',null);
  insert into public.events(id,site_id) select id,site_id from public.posts where id in (mypost,oldpost);
  insert into public.announcements(id,kind,event_id) values(gen_random_uuid(),'event',mypost),(gen_random_uuid(),'event',oldpost);
  insert into public.announcement_work_items values(mypost,array[mypost]),(oldpost,array[oldpost]);
  insert into public.announcements(id,kind,work_item_id,audience_mode) values
    (gen_random_uuid(),'general',mypost,'sites'),(gen_random_uuid(),'general',oldpost,'sites');
  insert into public.announcement_acknowledgments(employee_id,announcement_id,title_snapshot,body_snapshot)
    select officer,id,kind,case when shift_id=foreign_shift or event_id=oldpost or work_item_id=oldpost
      then 'Other site' else 'Visible' end from public.announcements;
  snapshot:=jsonb_build_array(jsonb_build_object('shiftId',myshift,'siteName','Visible'),
    jsonb_build_object('shiftId',foreign_shift,'siteName','Other site'));
  insert into public.schedule_acknowledgments(employee_id,schedule_id,shifts_snapshot)
    values(officer,live,snapshot),(officer,live,snapshot-0);
  result:=public.get_employee_action_center();
  assert result::text not like '%Other site%' and result#>>'{summary,announcementCount}'='4'
    and result#>>'{summary,scheduleCount}'='1' and jsonb_array_length(result#>'{schedules,0,shifts}')=1;
  assert (select count(*)=4 from public.announcements n where private.announcement_visible_to_current_user(n));
  update public.schedules set status='draft' where id=live;
  assert public.get_employee_action_center()#>>'{summary,announcementCount}'='1';
  assert public.get_employee_action_center()#>>'{summary,scheduleCount}'='0';
  update public.schedules set status='published' where id=live;
  assert (select count(*)=5 and jsonb_agg(r)::text not like '%Other site%'
    from private.employee_required_action_checkpoint_base_rows(officer) r);
  update public.announcement_acknowledgments set status='acknowledged';
  update public.schedule_acknowledgments set status='acknowledged';
  result:=public.get_employee_action_history();
  assert result::text not like '%Other site%' and result#>>'{page,total}'='5';
  assert exists(select from public.schedule_acknowledgments where shifts_snapshot=snapshot);
  update public.employees set role='supervisor' where id=officer;
  assert public.get_employee_action_history()#>>'{page,total}'='11';
end
$privacy$;
