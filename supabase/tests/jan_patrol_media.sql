set local fixture.role='service_role';
set local fixture.permission='patrol.evidence.upload';
do $media$
declare
  actor uuid:=private.current_employee_id();
  other uuid:=gen_random_uuid();
  hit uuid;
  upload uuid:=gen_random_uuid();
  sig uuid:=gen_random_uuid();
  evidence uuid;
  receipt jsonb;
  patrol uuid;
  observation jsonb;
  slot uuid;
begin
  assert not private.patrol_detail_sufficient_v1('TEST ONLY Jan1 visit 1 corrected');
  assert private.patrol_detail_sufficient_v1('Checked both doors and verified that the locks were secure.');
  assert not has_function_privilege('authenticated','private.lock_patrol_media_v1(uuid,uuid)','EXECUTE');
  select h.id,h.assignment_id,h.obligation_id,jsonb_build_object('outcome',h.outcome,'note',h.note,'extraReason',h.extra_reason)
    into strict hit,patrol,slot,observation from public.patrol_hits h join public.patrol_hit_obligations o on o.id=h.obligation_id
    where h.status='submitted' and o.status='missed' and h.submitted_by=actor and h.invalidated_at is null
      and h.id=current_setting('fixture.jan_late_hit')::uuid;
  update public.patrol_route_stops set allow_photos=true where id=(select stop_id from public.patrol_hits where id=hit);
  perform public.sign_patrol_visit_v2(hit,'Test Officer',sig,observation);
  perform pg_temp.expect_rejection(format('select private.lock_patrol_media_v1(%L,%L)',other,hit),'42501','Only your own%');
  receipt:=public.service_begin_patrol_evidence_upload(actor,hit,'photo','photo.jpg','image/jpeg',10,null,upload,'synthetic');
  evidence:=(receipt->>'evidenceId')::uuid;
  assert exists(select from private.patrol_visit_signatures where hit_id=hit);
  assert public.service_begin_patrol_evidence_upload(actor,hit,'photo','photo.jpg','image/jpeg',10,null,upload,'retry')->>'replay'='true';
  perform public.service_complete_patrol_evidence_upload(actor,evidence,10,'image/jpeg','verify');
  assert not exists(select from private.patrol_visit_signatures where hit_id=hit);
  assert exists(select from private.patrol_visit_revisions where hit_id=hit and prior_signature->>'request_id'=sig::text);
  perform pg_temp.expect_rejection(format('select public.sign_patrol_visit_v2(%L,''Test Officer'',%L,%L)',hit,sig,observation),'22023','This visit was revised%');
  perform pg_temp.expect_rejection(format('select public.sign_patrol_visit_v2(%L,''Test Officer'',gen_random_uuid(),%L)',hit,observation),'22023','This visit was revised%');
  observation:=observation||jsonb_build_object('evidenceIds',array[evidence]);
  perform public.sign_patrol_visit_v2(hit,'Test Officer',gen_random_uuid(),observation);
  perform public.service_complete_patrol_evidence_upload(actor,evidence,10,'image/jpeg','receipt-replay');
  assert exists(select from private.patrol_visit_signatures where hit_id=hit);
  receipt:=public.service_begin_patrol_evidence_upload(actor,hit,'photo','second.jpg','image/jpeg',11,null,gen_random_uuid(),'race');
  perform public.submit_patrol_assignment(patrol,gen_random_uuid(),array[hit]);
  perform pg_temp.expect_rejection(format('select public.service_complete_patrol_evidence_upload(%L,%L,11,''image/jpeg'',''after'')',actor,receipt->>'evidenceId'),'42501','Only your own%');
  perform pg_temp.expect_rejection(format('select private.lock_patrol_media_v1(%L,%L)',actor,hit),'42501','Only your own%');
  assert exists(select from public.patrol_hit_obligations where id=slot and status='missed');
end
$media$;
