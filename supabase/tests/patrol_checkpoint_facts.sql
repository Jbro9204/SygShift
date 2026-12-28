do $proof$
declare
  a public.patrol_assignments%rowtype;
  stop uuid := (select id from public.patrol_route_stops);
  officer uuid := private.current_employee_id();
  obligation uuid := gen_random_uuid();
  makeup uuid := gen_random_uuid();
  saved uuid;
  expected integer := (select count(*) from public.patrol_hits);
  duty jsonb;
  bad jsonb;
  gps text;
  check_query text;
begin
  select * into strict a from public.patrol_assignments;
  insert into public.patrol_hit_obligations select obligation,id,stop,a.id,'waived' from public.patrol_stop_requirements;
  check_query := format($sql$select public.save_patrol_hit(null,%L,%L,%L,null,'required','secure',
    'The route was checked today.',null,'unavailable',null,null,null,now(),gen_random_uuid(),false)$sql$,a.id,stop,obligation);
  perform pg_temp.expect_rejection(check_query,'22023','This checkpoint is waived%');
  update public.patrol_hit_obligations set status='missed' where id=obligation;
  perform pg_temp.expect_rejection(check_query,'22023','This checkpoint is waived%');
  insert into public.patrol_makeup_assignments values(makeup,obligation,a.id,officer,'assigned');
  update public.patrol_hit_obligations set stop_id=gen_random_uuid() where id=obligation;
  perform pg_temp.expect_rejection(format($sql$select public.save_patrol_hit(null,%L,%L,%L,%L,'makeup','secure',
    'The route was checked today.',null,'unavailable',null,null,null,now(),gen_random_uuid(),false)$sql$,
    a.id,stop,obligation,makeup),'22023','This makeup visit no longer matches%');
  perform pg_temp.expect_rejection(format($sql$select public.save_patrol_hit(null,%L,%L,null,null,'extra','secure',
    'The route was checked today.',E'  short     \t\n','unavailable',null,null,null,now(),gen_random_uuid(),false)$sql$,
    a.id,stop),'22023','Explain the extra visit%');
  duty := jsonb_build_object('employee',jsonb_build_object('id',officer),
    'lastEvent',jsonb_build_object('kind','clock_in','shiftId',a.shift_id),
    'eligibleShifts',jsonb_build_array(jsonb_build_object('shiftId',a.shift_id,'status','confirmed')));
  gps := format($sql$select public.save_patrol_hit(null,%L,%L,null,null,'extra','secure',
    'The route was checked today.','Approved extra check','unavailable',10,20,15,now(),gen_random_uuid(),false)$sql$,a.id,stop);
  foreach bad in array array[
    '{}'::jsonb,
    jsonb_set(duty,'{lastEvent,kind}','"break_start"'),
    jsonb_set(duty,'{lastEvent,kind}','"clock_out"'),
    jsonb_set(duty,'{lastEvent,shiftId}',to_jsonb(gen_random_uuid())),
    jsonb_set(duty,'{lastEvent,voided}','true'),
    jsonb_set(duty,'{employee,id}',to_jsonb(gen_random_uuid())),
    jsonb_set(duty,'{eligibleShifts}','[]'),
    jsonb_set(duty,'{eligibleShifts,0,status}','"canceled"')
  ] loop
    perform set_config('fixture.duty',bad::text,true);
    perform pg_temp.expect_rejection(gps,'42501','GPS requires active duty%');
  end loop;
  assert (select count(*)=expected from public.patrol_hits);
  perform set_config('fixture.duty',duty::text,true);
  execute gps into saved;
  assert exists(select from public.patrol_hits where id=saved and status='draft' and location_status='verified');
  perform set_config('fixture.duty',jsonb_set(duty,'{lastEvent,kind}','"break_end"')::text,true);
  execute replace(gps,'10,20,15','11,20,500') into saved;
  assert exists(select from public.patrol_hits where id=saved and location_status='outside_geofence' and accuracy_meters=500);
  update public.patrol_route_stops set latitude=null,longitude=null;
  perform pg_temp.expect_rejection(gps,'22023','The checkpoint position is unavailable%');
  update public.patrol_assignments set status='completed';
  perform pg_temp.expect_rejection(gps,'42501','This active patrol assignment%');
end $proof$;
