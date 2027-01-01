-- Published, same-plan members; intentionally independent authors.
set local qa.review='true';
set local qa.training='true';
set local qa.complete='true';
set local qa.mfa='true';
set local fixture.hold='false';
set local fixture.role='authenticated';
-- Replace the earlier fixture's deny-all stub for direct shifts only.
create or replace function private.patrol_assignment_shift_is_authorized_v1(uuid,uuid,uuid)
returns boolean language sql as $$select exists(select from public.patrol_assignments
  where id=$1 and shift_id=$2 and employee_id=$3 and status='active')$$;
do $team$
declare
  officers uuid[]:=array[gen_random_uuid(),gen_random_uuid()];
  manager uuid:=gen_random_uuid();
  ops uuid:=gen_random_uuid();
  route uuid:=gen_random_uuid();
  version uuid:=gen_random_uuid();
  stop uuid:=gen_random_uuid();
  rule uuid:=gen_random_uuid();
  job uuid:=gen_random_uuid();
  schedule uuid:=gen_random_uuid();
  patrol uuid[]:=array[gen_random_uuid(),gen_random_uuid()];
  hits uuid[]:='{}';
  choices uuid[];
  slot uuid;
  report jsonb;
  base text;
  projection jsonb;
begin
  insert into public.access_roles values(ops,true,'operations_manager');
  insert into public.employees(id,status,role) values(manager,'active','guard');
  insert into public.employee_access_roles values(manager,ops);
  insert into public.patrol_routes(id,name,time_zone,requires_armed,current_version_id)
    values(route,'Shared activity route','America/New_York',false,version);
  insert into public.schedules(id,status,week_starts_on,revision) values(schedule,'published',current_date,1);
  insert into public.shifts(id,schedule_id,starts_at,ends_at) values(job,schedule,now()-interval '1 hour',now()+interval '3 hours');
  insert into public.patrol_route_stops(id,route_version_id,site_id) values(stop,version,gen_random_uuid());
  insert into public.patrol_stop_requirements(id,stop_id) values(rule,stop);
  for n in 1..2 loop
    insert into public.employees(id,role,status,first_name,last_name) values(officers[n],'guard','active','Fixture','Officer '||n);
    insert into private.training_accounts values(officers[n]);
    insert into public.shift_assignments(shift_id,employee_id,status) values(job,officers[n],'confirmed');
    insert into public.patrol_assignments(id,employee_id,shift_id,status,route_id,route_version_id)
      values(patrol[n],officers[n],job,'active',route,version);
    insert into public.patrol_hit_obligations(id,assignment_id,requirement_id,stop_id,hit_number,due_start_at,due_end_at,status)
      select gen_random_uuid(),patrol[n],rule,stop,i,now()-interval '1 hour',now()+interval '3 hours','due'
      from generate_series(1,4) i;
  end loop;
  assert cardinality(private.patrol_team_ids_v1(patrol[1]))=2;
  update public.patrol_hit_obligations set due_start_at=due_start_at+interval '1 second' where assignment_id=patrol[1];
  assert private.patrol_service_group_v1(patrol[2]) is null;
  update public.patrol_hit_obligations set due_start_at=due_start_at-interval '1 second' where assignment_id=patrol[1];
  delete from private.training_accounts where employee_id=officers[1];
  assert private.patrol_service_group_v1(patrol[1]) is null;
  insert into private.training_accounts values(officers[1]);
  set local fixture.hold='true';
  assert private.patrol_service_group_v1(patrol[1]) is null;
  set local fixture.hold='false';
  for n in 1..2 loop
    perform set_config('qa.actor',officers[n]::text,true);
    select id into slot from public.patrol_hit_obligations where assignment_id=patrol[n] and hit_number=4;
    assert private.patrol_suggested_at_v1(slot)=now()+interval '2 hours';
    if n=2 then
      projection:=private.patrol_team_projection_v1(jsonb_build_object('id',patrol[n],
        'obligations',jsonb_build_array(jsonb_build_object('id',slot))));
      assert projection#>>'{obligations,0,sharedFiled}'='true';
      assert projection::text not like '%'||hits[1]::text||'%';
      perform pg_temp.expect_rejection(format('select public.sign_patrol_visit(%L,''Fixture Officer 2'',gen_random_uuid())',hits[1]),'22023','Only your own%');
    end if;
    hits[n]:=gen_random_uuid();
    insert into public.patrol_hits(id,assignment_id,stop_id,obligation_id,classification,status,outcome,note,submitted_by,submitted_at)
      values(hits[n],patrol[n],stop,slot,'required','submitted','secure','No issues on this visit',officers[n],now());
    update public.patrol_hit_obligations set status='completed',completed_hit_id=hits[n] where id=slot;
    perform public.sign_patrol_visit(hits[n],'Fixture Officer '||n,gen_random_uuid());
    report:=public.submit_patrol_assignment(patrol[n],gen_random_uuid(),array[hits[n]]);
    if n=1 then base:=report->>'reportNumber'; else assert report->>'reportNumber'=base||'-S1',report; end if;
    assert (public.submit_patrol_assignment(patrol[n],gen_random_uuid(),array[hits[n]])->>'replay')::boolean;
  end loop;
  assert private.patrol_shared_completed_v1(patrol[1])=0;
  -- An unconfirmed connection must not silently award both officers credit.
  set local fixture.hold='true';
  assert private.patrol_team_ids_v1(patrol[1]) is null;
  assert private.patrol_service_credit_v1(slot) is null;
  assert private.patrol_shared_completed_v1(patrol[1])=0;
  set local fixture.hold='false';
  assert not private.patrol_makeup_needed_v1(slot);
  assert private.patrol_service_credit_v1(slot) is null;
  perform pg_temp.expect_rejection(format('select * from public.patrol_checkpoint_credit_v1(%L,%L)',officers[2],array[patrol[2]]),'42501','Only an authorized%');
  set local fixture.role='service_role';
  assert (select shared_disputed and not shared_credited and not shared_own_credit and shared_filed
    from public.patrol_checkpoint_credit_v1(officers[2],array[patrol[2]]) where obligation_id=slot);
  perform pg_temp.expect_rejection(format('select * from public.patrol_checkpoint_credit_v1(%L,%L)',officers[1],array[patrol[2]]),'42501','Only an authorized%');
  set local fixture.role='authenticated';
  choices:=array(select unnest(hits) order by 1);
  perform pg_temp.expect_rejection(format('select public.resolve_patrol_shared_credit_v1(%L,%L,true,''reviewed records'')',hits[1],choices),'42501','Verified patrol review%');
  perform set_config('qa.actor',manager::text,true);
  set local fixture.role='authenticated';
  projection:=public.patrol_activity_index_v1(true,null,base)->'connections';
  assert jsonb_array_length(projection)=2 and (select bool_and(
    (item->>'required')::int=4 and (item->>'completed')::int=0 and (item->>'sharedCompleted')::int=0
    and (item#>>'{reports,0,visitCount}')::int=1) from jsonb_array_elements(projection) item);
  perform pg_temp.expect_rejection(format('select public.resolve_patrol_shared_credit_v1(%L,%L,false,''reviewed records'')',hits[1],choices),'42501','Review all current%');
  perform public.resolve_patrol_shared_credit_v1(hits[1],choices,true,'Compared both signed visits');
  assert not private.patrol_makeup_needed_v1(slot);
  assert private.patrol_service_credit_v1(slot)=hits[1];
  set local fixture.role='service_role';
  assert (select not shared_disputed and shared_credited and not shared_own_credit and shared_filed
    from public.patrol_checkpoint_credit_v1(officers[2],array[patrol[2]]) where obligation_id=slot);
  set local fixture.role='authenticated';
  assert private.patrol_shared_completed_v1(patrol[1])=1 and private.patrol_shared_completed_v1(patrol[2])=1;
  projection:=public.patrol_activity_index_v1(true,null,base||'-S1')->'connections';
  assert jsonb_array_length(projection)=2 and (select sum((item->>'completed')::int)=1
    and bool_and((item->>'sharedCompleted')::int=1) from jsonb_array_elements(projection) item);
  projection:=public.patrol_activity_index_v1(true,null,'',current_date,current_date)->'rows';
  assert (select count(*)=2 and count(*) filter(where item->>'status'='completed')=1
    and count(*) filter(where item->>'status'='not_credited')=1
    from jsonb_array_elements(projection) item where item->>'reportNumber' in (base,base||'-S1'));
  assert (select count(*)=2 from private.patrol_visit_signatures where hit_id=any(hits));
  -- Published staffing changes do not reverse a signed credit decision,
  -- grant editing access or turn one four-hit plan into two.
  update public.shift_assignments set canceled_at=now() where shift_id=job and employee_id=officers[2];
  assert private.patrol_team_ids_v1(patrol[1]) is null;
  assert private.patrol_team_ids_v1(patrol[2]) is null;
  assert private.patrol_service_credit_v1(slot)=hits[1];
  projection:=public.patrol_activity_index_v1(true,null,base)->'connections';
  assert (select count(*)=8 and count(*) filter(where item->>'status'='completed')=1
    from jsonb_array_elements(public.get_patrol_report(current_date,current_date)->'rows') item
    where item->>'routeName'='Shared activity route');
  assert jsonb_array_length(projection)=2 and (select sum((item->>'completed')::int)=1
    and count(distinct item->>'sharedPatrolId')=1 and bool_and((item->>'sharedCompleted')::int=1)
    from jsonb_array_elements(projection) item);
  update public.shift_assignments set canceled_at=null where shift_id=job and employee_id=officers[2];
  perform pg_temp.expect_rejection(format('select public.resolve_patrol_shared_credit_v1(%L,%L,true,''another attempt'')',hits[2],choices),'42501','Review all current%');
end
$team$;
