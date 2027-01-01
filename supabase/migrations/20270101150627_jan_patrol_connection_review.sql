begin;

-- Keep the existing current-publication, actor and site checks. A connection
-- is not exclusive across all routes or all staff on the same shift.
do $connections$
declare
  patch record;
  src text;
begin
  for patch in select * from (values
    ('public.service_get_patrol_reporting_bindings_v1(uuid,uuid[])'::regprocedure,
      $before$join requested on requested.shift_id=binding.target_shift_id$before$,
      $after$join requested on requested.shift_id=binding.target_shift_id
        and not exists(select from private.patrol_schedule_resolution_receipts resolved where resolved.continuity_id=binding.id)$after$),
    ('public.service_get_patrol_reporting_bindings_v1(uuid,uuid[])'::regprocedure,
      $before$join public.patrol_assignments assignment on assignment.id=binding.assignment_id$before$,
      $after$join public.patrol_assignments assignment on assignment.id=binding.assignment_id
        and assignment.status<>'canceled' and assignment.canceled_at is null$after$),
    ('public.service_get_patrol_reporting_bindings_v1(uuid,uuid[])'::regprocedure,
      $before$where direct_assignment.shift_id=shift.id and direct_assignment.employee_id=target_employee_id$before$,
      $after$where direct_assignment.shift_id=shift.id and direct_assignment.employee_id=target_employee_id
          and direct_assignment.route_id=assignment.route_id$after$),
    ('private.get_patrol_workspace_before_continuity_v1()'::regprocedure,$before$        and not exists (
          select 1 from public.patrol_assignments patrol_assignment
          where patrol_assignment.shift_id = shift.id and patrol_assignment.employee_id = assignment.employee_id and patrol_assignment.status <> 'canceled'
        )$before$,$after$        and employee.status='active'$after$),
    ('public.get_patrol_workspace()'::regprocedure,$before$    where not exists(select 1 from private.patrol_schedule_continuity binding
      where binding.target_shift_id=(item.value->>'shiftId')::uuid
        and binding.employee_id=(item.value->>'employeeId')::uuid
        and private.patrol_assignment_shift_is_authorized_v1(binding.assignment_id,binding.target_shift_id,binding.employee_id));$before$,$after$    ;$after$),
    ('private.patrol_schedule_continuity_issues_v1()'::regprocedure,$before$      and not exists(select 1 from public.patrol_assignments direct_assignment
        where direct_assignment.shift_id=binding.target_shift_id
          and direct_assignment.status<>'canceled' and direct_assignment.canceled_at is null)
    order by binding.created_at desc,binding.id limit 101$before$,$after$      and assignment.status<>'canceled' and assignment.canceled_at is null
    order by binding.created_at desc,binding.id$after$),
    ('public.get_patrol_workspace()'::regprocedure,$before$where item.ordinality<=100$before$,$after$$after$),
    ('public.get_patrol_workspace()'::regprocedure,$before$'continuityIssuesTruncated',jsonb_array_length(issues)>100$before$,$after$'continuityIssuesTruncated',false$after$),
    ('public.reconcile_patrol_schedule_connection_v1(uuid,uuid,text)'::regprocedure,$before$and other.assignment_id<>original.id and not exists$before$,$after$and other.employee_id=target_employee_id and other.assignment_id<>original.id
      and exists(select from public.patrol_assignments prior where prior.id=other.assignment_id and prior.route_id=original.route_id)
      and not exists$after$),
    ('public.reconcile_patrol_schedule_connection_v1(uuid,uuid,text)'::regprocedure,$before$and assigned.employee_id=target_employee_id and assigned.status<>'canceled'$before$,$after$and assigned.employee_id=target_employee_id and assigned.route_id=original.route_id and assigned.status<>'canceled'$after$)
  ) reviewed(routine,anchor,replacement) loop
    select replace(pg_get_functiondef(oid),E'\r\n',E'\n') into strict src from pg_proc
      where oid=patch.routine and prosecdef and proconfig=array['search_path=""'];
    if cardinality(string_to_array(src,patch.anchor))<>2 then
      raise check_violation using message='Patrol schedule review source changed: '||patch.routine::text;
    end if;
    execute replace(src,patch.anchor,patch.replacement);
  end loop;
end
$connections$;

-- Verified native routes take precedence for this employee only. A pending
-- review is not authority for a new site, nor does it revoke the current
-- assignment's independently authorized floating properties. Publication and
-- writes still use the stricter original precedence predicate.
do $read_only$
declare
  src text:=pg_get_functiondef('private.floating_patrol_scope_state_v1(uuid,uuid)'::regprocedure);
  anchor text:='private.floating_patrol_native_precedence_v1(p_employee_id, p_shift_id) as native_route';
begin
  if cardinality(string_to_array(src,anchor))<>2 then raise check_violation using message='Floating scope source changed.'; end if;
  execute replace(src,anchor,$exact$exists(
        select from public.patrol_assignments a
        where a.employee_id=p_employee_id and a.status<>'canceled' and a.canceled_at is null
          and (a.shift_id=p_shift_id or exists(select from private.patrol_schedule_continuity c
            where c.assignment_id=a.id and c.employee_id=p_employee_id and c.target_shift_id=p_shift_id
              and c.status='linked' and private.patrol_assignment_shift_is_authorized_v1(a.id,p_shift_id,p_employee_id)
              and not exists(select from private.patrol_schedule_resolution_receipts resolved where resolved.continuity_id=c.id)))
      ) as native_route$exact$);
end
$read_only$;

commit;
