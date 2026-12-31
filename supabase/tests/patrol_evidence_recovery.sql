create function pg_temp.expect_rejection(statement text, expected_state text, expected_text text) returns void
language plpgsql as $$
begin
  execute statement;
  raise exception 'Failed to reject %', statement;
exception when sqlstate '22023' or insufficient_privilege then
  assert sqlstate = expected_state and sqlerrm like expected_text, sqlerrm;
end $$;

do $$
declare
  mime text;
  receipt jsonb;
  latest jsonb;
  request uuid := gen_random_uuid();
  other_hit uuid := (select id from public.patrol_hits order by id desc limit 1);
  actor uuid := (select id from public.employees);
  routine regprocedure := 'public.service_begin_patrol_evidence_upload(uuid,uuid,text,text,text,bigint,integer,uuid,text)'::regprocedure;
begin
  assert has_function_privilege('service_role',routine,'EXECUTE');
  assert not has_function_privilege('authenticated',routine,'EXECUTE');
  assert not has_function_privilege('anon',routine,'EXECUTE');
  foreach mime in array array['image/jpeg','image/png','image/webp'] loop
    receipt := pg_temp.authorize('photo', mime, 26214400);
    assert receipt->>'bucket' = 'patrol-evidence' and receipt->>'status' = 'pending_upload';
    assert (receipt->>'objectKey') like actor::text || '/%';
  end loop;
  foreach mime in array array['video/mp4','video/webm','video/quicktime'] loop
    receipt := pg_temp.authorize('video', mime, 524288000, 180, gen_random_uuid(), null, 'sample.mp4');
    assert receipt->>'status' = 'pending_upload';
  end loop;
  perform pg_temp.expect_rejection($q$select pg_temp.authorize('video','video/mp4',128,181)$q$, '22023','Check the allowed video%');
  perform pg_temp.expect_rejection($q$select pg_temp.authorize('photo','image/jpeg',26214401)$q$, '22023','Checkpoint photos%');
  perform pg_temp.expect_rejection($q$select pg_temp.authorize('photo','image/jpeg',0)$q$, '22023','Select a named%');
  perform pg_temp.expect_rejection($q$select pg_temp.authorize('photo','image/svg+xml',128)$q$, '22023','Choose a JPEG%');
  perform pg_temp.expect_rejection($q$select pg_temp.authorize('photo',null,128)$q$, '22023','Choose a JPEG%');
  perform pg_temp.expect_rejection($q$select pg_temp.authorize('other','image/jpeg',128)$q$, '22023','Choose an approved%');
  update public.patrol_route_stops set allow_photos = false;
  perform pg_temp.expect_rejection($q$select pg_temp.authorize('photo','image/jpeg',128)$q$, '22023','This stop does not allow photos.');
  update public.patrol_route_stops set allow_photos = true;
  receipt := pg_temp.authorize('photo','image/jpeg',512,null,request);
  assert receipt->>'replay' = 'false';
  for i in 1..100 loop
    latest := pg_temp.authorize('photo','image/jpeg',512,null,request);
    assert latest->>'replay' = 'true' and latest->>'objectKey' = receipt->>'objectKey' and latest->>'evidenceId' = receipt->>'evidenceId';
  end loop;
  perform pg_temp.expect_rejection(format($q$select pg_temp.authorize('photo','image/jpeg',513,null,%L)$q$,request), '22023','This upload request%');
  perform pg_temp.expect_rejection(format($q$select pg_temp.authorize('photo','image/jpeg',512,null,%L,%L)$q$,request,other_hit), '22023','This upload request%');
  perform pg_temp.expect_rejection(format($q$select pg_temp.authorize('photo','image/jpeg',512,null,%L,null,'renamed.jpg')$q$,request), '22023','This upload request%');
  perform pg_temp.expect_rejection($q$select pg_temp.authorize('photo','image/jpeg',512,actor=>gen_random_uuid())$q$, '42501','This checkpoint%');
  set local fixture.role = 'authenticated';
  perform pg_temp.expect_rejection($q$select pg_temp.authorize('photo','image/jpeg',512)$q$, '42501','Service role required.');
  set local fixture.role = 'service_role';
  set local fixture.permission = '';
  perform pg_temp.expect_rejection(format($q$select pg_temp.authorize('photo','image/jpeg',512,null,%L)$q$,request), '42501','This checkpoint%');
  set local fixture.permission = 'patrol.evidence.upload';
  perform pg_temp.expect_rejection(format($q$select public.service_complete_patrol_evidence_upload(%L,%L,105,'image/jpeg','wrong')$q$, actor,receipt->>'evidenceId'), '22023','The stored evidence%');
  for i in 1..10 loop
    latest := public.service_complete_patrol_evidence_upload(actor,(receipt->>'evidenceId')::uuid,512,'image/jpeg','receipt');
    assert latest->>'status' = 'stored' and latest->>'evidenceId' = receipt->>'evidenceId';
  end loop;
  latest := pg_temp.authorize('photo','image/jpeg',512,null,request);
  assert latest->>'status' = 'stored';
  assert (select count(*) = 7 from public.patrol_hit_evidence);
  assert (select count(*) = 7 from private.audit_events where operation = 'authorize_upload');
  assert (select count(*) = 1 from private.audit_events where operation = 'store');
  assert (select count(*) = 1 from public.patrol_hit_evidence where status = 'stored' and stored_at is not null);
  declare
    saved uuid := (select hit_id from public.patrol_hit_evidence where status = 'stored');
    assignment uuid := (select id from public.patrol_assignments);
    stop uuid := (select id from public.patrol_route_stops);
    retry uuid := gen_random_uuid();
    draft uuid;
    note text := 'Checked all gates and doors; no damage found.';
  begin
    -- Reopening intentionally supplies no old GPS. Both the database and audit
    -- must describe the first observation, not the location at retry time.
    assert public.save_patrol_hit(saved, assignment, stop, null, null, 'extra', 'secure', note,
      'Requested by dispatch', 'unavailable', null, null, null, now(), retry, true) = saved;
    assert exists (select 1 from public.patrol_hits where id = saved and status = 'submitted'
      and client_recorded_at = '2026-12-28T17:42:00Z' and location_status = 'verified'
      and latitude = 10 and longitude = 20 and accuracy_meters = 15);
    assert exists (select 1 from private.audit_events where operation = 'submit' and row_id = saved::text
      and new_record->>'locationStatus' = 'verified' and (new_record->>'distanceMeters')::numeric = 0);
    perform pg_temp.expect_rejection(format($q$select pg_temp.authorize('photo','image/jpeg',512,null,gen_random_uuid(),%L)$q$,saved), '42501','This checkpoint%');
    for i in 1..25 loop
      draft := public.save_patrol_hit(null, assignment, stop, null, null, 'extra', 'secure', note,
        'Requested by dispatch', 'unavailable', null, null, null, now(), retry, false);
      assert draft is not null;
    end loop;
    assert (select count(*) = 1 from public.patrol_hits where idempotency_key = retry);
    perform pg_temp.expect_rejection(format($q$select public.save_patrol_hit(null,%L,%L,null,null,'extra','secure','Different check',
      'Requested by dispatch','unavailable',null,null,null,now(),%L,false)$q$,assignment,stop,retry), '22023','This checkpoint request differs%');
    perform pg_temp.expect_rejection(format($q$select public.save_patrol_hit(%L,%L,%L,gen_random_uuid(),null,'extra','secure','Different check',
      'Requested by dispatch','unavailable',null,null,null,now(),%L,false)$q$,draft,assignment,stop,retry), '22023','The patrol hit draft%');
    assert (select count(*) = 1 from private.audit_events where operation = 'submit');
  end;
end $$;

do $checks$
declare
  assignment uuid := (select id from public.patrol_assignments);
  stop uuid := (select id from public.patrol_route_stops);
  officer uuid := private.current_employee_id();
  obligation uuid := (select id from public.patrol_hit_obligations);
  kind text;
  makeup uuid;
  draft uuid;
  key uuid;
  receipt jsonb;
  note text := 'Inspected the entrance and gates; no damage found.';
begin
  foreach kind in array array['required','makeup'] loop
    key := gen_random_uuid();
    if kind = 'makeup' then
      makeup := gen_random_uuid();
      obligation := gen_random_uuid();
      insert into public.patrol_hit_obligations select obligation, id, stop, assignment, 'missed' from public.patrol_stop_requirements;
      insert into public.patrol_makeup_assignments values (makeup,obligation,assignment,officer,'assigned');
    end if;
    draft := public.save_patrol_hit(null,assignment,stop,obligation,makeup,kind,'secure',note,null,
      'declined',null,null,null,now(),key,false);
    begin
      perform public.save_patrol_hit(draft,assignment,stop,obligation,makeup,kind,'secure',note,null,
        'unavailable',null,null,null,now(),key,true);
      raise exception 'Missing evidence accepted for %',kind;
    exception when sqlstate '22023' then
      assert sqlerrm = 'This stop requires a photo or video before submission.';
    end;
    receipt := pg_temp.authorize('video','video/mp4',512,null,gen_random_uuid(),draft,'unknown.mp4');
    perform public.service_complete_patrol_evidence_upload(officer,(receipt->>'evidenceId')::uuid,512,'video/mp4','video-receipt');
    assert exists (select from public.patrol_hit_evidence where id = (receipt->>'evidenceId')::uuid
      and hit_id = draft and status = 'stored' and duration_seconds is null);
    begin
      perform public.save_patrol_hit(draft,assignment,stop,obligation,makeup,kind,'secure',note,null,
        'unavailable',null,null,null,now(),key,true);
      raise exception 'Unknown duration granted required credit for %',kind;
    exception when sqlstate '22023' then
      assert sqlerrm = 'This stop requires a photo or video before submission.';
    end;
    receipt := pg_temp.authorize('photo','image/jpeg',512,null,gen_random_uuid(),draft);
    perform public.service_complete_patrol_evidence_upload(officer,(receipt->>'evidenceId')::uuid,512,'image/jpeg','receipt');
    assert public.save_patrol_hit(draft,assignment,stop,obligation,makeup,kind,'secure',note,null,
      'unavailable',10,20,2,now(),key,true) = draft;
    assert exists (select 1 from public.patrol_hits where id = draft and status = 'submitted'
      and location_status = 'declined' and latitude is null and longitude is null);
    assert exists (select 1 from private.audit_events where row_id = draft::text
      and new_record->>'locationStatus' = 'declined' and new_record->>'distanceMeters' is null);
    if kind = 'required' then
      assert exists (select 1 from public.patrol_hit_obligations where id = obligation and status = 'completed' and completed_hit_id = draft);
    else
      assert exists (select 1 from public.patrol_makeup_assignments where id = makeup and status = 'completed' and completed_hit_id = draft);
    end if;
  end loop;
  assert (select count(*) = 3 from private.audit_events where operation = 'submit');
end $checks$;
