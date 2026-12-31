do $test$
declare
  actor uuid:=gen_random_uuid(); officer uuid:=gen_random_uuid(); stop uuid:=gen_random_uuid();
  hit uuid:=gen_random_uuid(); visit uuid:=gen_random_uuid(); assignment uuid:=gen_random_uuid();
  training uuid:=gen_random_uuid(); flags jsonb;
begin
  perform set_config('qa.actor',actor::text,true);
  perform set_config('qa.testsite',training::text,true);
  perform set_config('qa.allowed','true',true);
  perform set_config('qa.mfa','true',true);
  insert into public.employees values (actor,'guard');
  insert into public.patrol_assignments values (assignment,officer,'active',assignment);
  insert into public.patrol_route_stops values(stop,gen_random_uuid(),true,assignment,null);
  insert into public.patrol_hit_obligations values(visit,assignment,stop,now(),now()+interval '1 hour');
  insert into public.patrol_hits values(hit,assignment,officer,stop,visit,'required',now()-interval '1 hour','draft',null,'verified');
  insert into public.patrol_hit_evidence values(hit,'pending_upload','photo',null),(hit,'stored','video',null);
  assert not has_function_privilege('anon','public.patrol_checkpoint_review_v1(uuid[],boolean)','execute');
  assert has_function_privilege('authenticated','public.patrol_checkpoint_review_v1(uuid[],boolean)','execute');
  begin
    perform public.patrol_checkpoint_review_v1(array[assignment],false);
    raise exception 'Guard accepted';
  exception when insufficient_privilege then null; end;
  update public.employees set role='supervisor';
  assert public.patrol_checkpoint_review_v1(array[assignment],false)='[]'::jsonb;
  insert into private.employee_supervisor_assignments values(officer,actor,now() - interval '20 minutes');
  update public.patrol_hits set created_at=now() - interval '30 minutes';
  assert public.patrol_checkpoint_review_v1(array[assignment],false)='[]'::jsonb, 'No inherited flags after transfer';
  update private.employee_supervisor_assignments set assigned_at=now() - interval '40 minutes';
  flags:=public.patrol_checkpoint_review_v1(array[assignment],false);
  assert flags#>'{0,issues}'='["early","missing_media","pending_upload","video_length"]'::jsonb;
  assert public.patrol_checkpoint_review_v1(array[assignment],true)='[]'::jsonb;
  assert public.patrol_checkpoint_review_v1(array[gen_random_uuid()],false)='[]'::jsonb;
  insert into private.training_accounts values(officer);
  assert public.patrol_checkpoint_review_v1(array[assignment],false)='[]'::jsonb;
  assert public.patrol_checkpoint_review_v1(array[assignment],true)='[]'::jsonb;
  update public.patrol_route_stops set site_id=training;
  assert public.patrol_checkpoint_review_v1(array[assignment],true)=flags;
  update public.patrol_hit_evidence set status='stored' where media_kind='photo';
  delete from private.employee_supervisor_assignments;
  update public.employees set role='admin';
  assert public.patrol_checkpoint_review_v1(array[assignment],true)#>'{0,issues}'='["early","video_length"]'::jsonb;
  update public.patrol_route_stops set route_version_id=gen_random_uuid();
  assert public.patrol_checkpoint_review_v1(array[assignment],true)='[]'::jsonb;
  perform set_config('qa.mfa','false',true);
  begin
    perform public.patrol_checkpoint_review_v1(array[assignment],true);
    raise exception 'Missing MFA accepted';
  exception when insufficient_privilege then null; end;
end
$test$;
