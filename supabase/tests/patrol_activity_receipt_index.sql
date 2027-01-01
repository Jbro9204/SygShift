-- Isolated evidence harness only. Reuse its filed visits and signed supplement.
alter table public.employees add column if not exists employee_number text;
create function private.sygilant_service_employee_effective_permissions_v1(uuid) returns text[] language sql as $$
  select case when current_setting('qa.review')='true' then array['reports.review'] else '{}'::text[] end
$$;
do $test$
declare
  reviewer uuid := (select id from public.employees where role='supervisor' limit 1);
  receipt private.patrol_assignment_submissions;
  rows jsonb;
  assignment public.patrol_assignments;
  visit public.patrol_hits;
begin
  assert not has_function_privilege('anon','public.patrol_activity_index_v1(boolean,uuid,text,date,date)','execute');
  select * into strict receipt from private.patrol_assignment_submissions where revision=2 and cardinality(hit_ids)=3 limit 1;
  select * into strict assignment from public.patrol_assignments where id=receipt.assignment_id;
  select * into strict visit from public.patrol_hits where id=any(receipt.hit_ids) and invalidated_at is null limit 1;
  insert into public.patrol_routes(id,name,time_zone,requires_armed,current_version_id)
    values(assignment.route_id,'Synthetic activity route','America/Denver',false,assignment.route_version_id);
  insert into public.sites(id,time_zone) select site_id,'America/New_York' from public.patrol_route_stops where id=visit.stop_id;
  set local fixture.role='authenticated';
  set local qa.training='true';
  set local qa.review='true';
  set local qa.mfa='true';
  perform set_config('qa.actor',reviewer::text,true);
  update private.employee_supervisor_assignments set assigned_at=now()-interval '1 day';
  perform pg_temp.expect_rejection(format('select public.patrol_activity_index_v1(true,%L)',reviewer),
    '42501','Verified patrol access%');
  assert public.patrol_activity_index_v1(false,null,receipt.report_number)->'connections'='[]'::jsonb;
  rows:=public.patrol_activity_index_v1(true,null,lower(receipt.report_number))->'connections';
  assert rows @> jsonb_build_array(jsonb_build_object('assignmentId',assignment.id,'required',4,
    'reports',jsonb_build_array(jsonb_build_object('reportNumber',receipt.report_number,'visitCount',2))));
  rows:=public.patrol_activity_index_v1(true,null,'',assignment.service_date,assignment.service_date)->'rows';
  assert rows @> jsonb_build_array(jsonb_build_object('reportNumber',receipt.report_number,'timeZone','America/New_York'));
  assert rows::text not like '%durationSeconds%';
  update private.employee_supervisor_assignments set assigned_at=now()+interval '1 day';
  assert public.patrol_activity_index_v1(true,null,receipt.report_number)->'connections'='[]'::jsonb;
  update private.employee_supervisor_assignments set assigned_at=now()-interval '1 day';
  set local qa.mfa='false';
  perform pg_temp.expect_rejection('select public.patrol_activity_index_v1(true)','42501','Verified patrol review%');
  set local fixture.role='service_role';
  rows:=public.patrol_activity_index_v1(true,reviewer,receipt.report_number)->'connections';
  assert jsonb_array_length(rows)=1 and rows::text not like '%photoIds%' and rows::text not like '%note%';
  set local qa.review='false';
  perform pg_temp.expect_rejection(format('select public.patrol_activity_index_v1(true,%L)',reviewer),'42501','Report review%');
end
$test$;
