begin;
set local lock_timeout = '5s';
set local statement_timeout = '30s';

-- The fixed site codes match the training-only UI; names do not grant access.
create function private.training_site_visible_v1(target_site_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1
    from public.sites site
    where site.id = target_site_id and site.code in ('STET', 'TQTP2')
  );
$$;
revoke all on function private.training_site_visible_v1(uuid) from public, anon, authenticated, service_role;

create function private.shift_training_visible_v1(target_shift_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1
    from public.shifts shift
    left join public.posts post on post.id = shift.post_id
    left join public.events event on event.id = shift.event_id
    where shift.id = target_shift_id
      and ((shift.post_id is not null and shift.event_id is null and private.training_site_visible_v1(post.site_id))
        or (shift.event_id is not null and shift.post_id is null and private.training_site_visible_v1(event.site_id)))
  );
$$;
revoke all on function private.shift_training_visible_v1(uuid) from public, anon, authenticated, service_role;

create function private.viewer_is_training_account_v1()
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from private.training_accounts training
    where training.employee_id = private.current_employee_id()
  );
$$;
revoke all on function private.viewer_is_training_account_v1() from public, anon, authenticated, service_role;

-- Openings: training viewers never receive live-client opportunities.
do $openings$
declare
  definition text := pg_get_functiondef('public.get_open_opportunities_payload()'::regprocedure);
  marker text := 'and shift.ends_at > clock_timestamp()';
begin
  if cardinality(string_to_array(definition, marker)) <> 2 then
    raise exception 'Unexpected openings definition';
  end if;
  execute replace(
    definition,
    marker,
    marker || ' and (not private.viewer_is_training_account_v1() or private.shift_training_visible_v1(shift.id))'
  );
end
$openings$;

do $requests$
declare
  definition text := pg_get_functiondef('public.submit_shift_request(uuid,text)'::regprocedure);
  marker text := 'raise check_violation using message = ''This shift is no longer open for requests.'';
  end if;';
begin
  if cardinality(string_to_array(definition, marker)) <> 2 then
    raise exception 'Unexpected shift request definition';
  end if;
  execute replace(
    definition,
    marker,
    marker || E'\n  if private.viewer_is_training_account_v1() and not private.shift_training_visible_v1(target_shift.id) then\n    raise insufficient_privilege using message = ''Test accounts can request only designated training shifts.'';\n  end if;'
  );
end
$requests$;

-- Both schedule APIs have existing permission gates. Patch their projections
-- in place: SQL-standard RETURN binds the private routine by OID, not name.
do $schedules$
declare
  routine regprocedure;
  definition text;
  marker text := 'where shift.schedule_id = target_schedule.id';
begin
  foreach routine in array array[
    'private.published_weekly_schedule_payload(date)'::regprocedure,
    'public.get_weekly_schedule_payload_unversioned_20261026(date)'::regprocedure
  ] loop
    definition := pg_get_functiondef(routine);
    if cardinality(string_to_array(definition, marker)) <> 2 then
      raise exception 'Unexpected schedule projection: %', routine;
    end if;
    execute replace(definition, marker,
      marker || ' and (not private.viewer_is_training_account_v1() or private.shift_training_visible_v1(shift.id))');
  end loop;
end
$schedules$;

-- Retain exact revision links where present. Only the patrol reconciliation
-- query may consider a fallback: no changes to drafts, shifts or copy lineage.
-- Existing checks still require the same employee, origin and no prior review.
create function private.patrol_publication_targets_v1(source_id uuid, destination_id uuid)
returns table(shift_id uuid) language sql stable security definer set search_path = '' as $$
  with exact as materialized (
    select linked.shift_id from private.patrol_schedule_targets_v1(source_id, destination_id) linked
  )
  select exact.shift_id from exact
  union all
  select candidate.id
  from public.shifts source_shift
  join public.schedules destination on destination.id = destination_id
    and destination.previous_revision_id = source_shift.schedule_id
    and destination.status = 'published'
  join public.shifts candidate on candidate.schedule_id = destination.id
    and candidate.canceled_at is null
    and private.patrol_same_schedule_occurrence_v1(source_shift.id, candidate.id)
  where source_shift.id = source_id and source_shift.canceled_at is null
    and not exists (select from exact)
    and not exists (
      select from public.shifts other
      where other.schedule_id = destination.id and other.canceled_at is null and other.id <> candidate.id
        and private.patrol_same_schedule_occurrence_v1(source_shift.id, other.id)
    )
    and not exists (
      select from public.shifts other
      where other.schedule_id = source_shift.schedule_id and other.canceled_at is null and other.id <> source_id
        and private.patrol_same_schedule_occurrence_v1(other.id, candidate.id)
    );
$$;
revoke all on function private.patrol_publication_targets_v1(uuid,uuid) from public,anon,authenticated,service_role;

do $continuity$
declare
  definition text := pg_get_functiondef('private.reconcile_patrol_schedule_publication_v1()'::regprocedure);
  marker text := 'private.patrol_schedule_targets_v1(root.source_shift_id,new.id)';
begin
  if cardinality(string_to_array(definition, marker)) <> 2 then
    raise exception 'Unexpected patrol continuity definition';
  end if;
  execute replace(definition, marker, 'private.patrol_publication_targets_v1(root.source_shift_id,new.id)');
end
$continuity$;

create function public.unlink_patrol_route_shift(target_assignment_id uuid, target_shift_id uuid, target_reason text)
returns uuid language plpgsql volatile security definer set search_path = '' as $$
declare
  actor_id uuid := private.current_employee_id();
  assignment_record public.patrol_assignments%rowtype;
  clean_reason text := btrim(coalesce(target_reason, ''));
  effective_shift_id uuid;
begin
  if actor_id is null or (private.patrol_can_manage() or public.has_effective_permission('patrol.assignments.manage')) is not true then
    raise insufficient_privilege using message = 'Patrol Assignment Management permission is required.';
  end if;
  if char_length(clean_reason) < 8 or char_length(clean_reason) > 1000 then
    raise invalid_parameter_value using message = 'Describe why this patrol route is being unlinked in 8 to 1000 characters.';
  end if;
  select * into assignment_record
  from public.patrol_assignments
  where id = target_assignment_id
  for update;
  if not found then
    raise no_data_found using message = 'This patrol assignment is no longer available.';
  end if;
  if assignment_record.status = 'canceled' or assignment_record.canceled_at is not null then
    if not exists(select from private.audit_events audit where audit.table_name='patrol_assignments'
      and audit.operation='unlink_shift' and audit.row_id=target_assignment_id::text and audit.employee_id=actor_id
      and audit.new_record->>'shiftId'=target_shift_id::text and audit.new_record->>'reason'=clean_reason) then
      raise sqlstate 'PT409' using message='The patrol was already changed. Refresh patrol operations.';
    end if;
    return assignment_record.id;
  end if;
  effective_shift_id := private.patrol_effective_shift_id_v1(assignment_record.id);
  if effective_shift_id is distinct from target_shift_id or assignment_record.status <> 'active'
    or private.patrol_assignment_needs_schedule_review_v1(assignment_record.id)
    or not exists (
    select 1 from public.shifts shift
    join public.schedules schedule on schedule.id = shift.schedule_id and schedule.status = 'published'
    join public.shift_assignments assigned on assigned.shift_id = shift.id
      and assigned.employee_id = assignment_record.employee_id and assigned.status in ('assigned','confirmed')
      and assigned.canceled_at is null
    where shift.id = effective_shift_id and shift.canceled_at is null and shift.starts_at > clock_timestamp()
    for share of shift, schedule, assigned nowait
  ) then
    raise sqlstate 'PT409' using message='Only an unused future patrol on a current published assignment can be unlinked.';
  end if;
  perform 1 from public.patrol_hit_obligations obligation where obligation.assignment_id=assignment_record.id
    order by obligation.id for update nowait;
  if exists(select 1 from public.patrol_hits hit where hit.assignment_id=assignment_record.id)
    or exists(select 1 from public.patrol_makeup_assignments makeup where makeup.assigned_patrol_assignment_id=assignment_record.id
      or makeup.obligation_id in (select obligation.id from public.patrol_hit_obligations obligation where obligation.assignment_id=assignment_record.id))
    or exists(select 1 from public.patrol_hit_obligations obligation where obligation.assignment_id=assignment_record.id
      and (obligation.status<>'scheduled' or obligation.completed_hit_id is not null or obligation.due_start_at<=clock_timestamp()))
    or exists(select 1 from public.time_events event where event.shift_id in (assignment_record.shift_id,effective_shift_id))
    or exists(select 1 from public.sygilant_reports report where report.shift_id in (assignment_record.shift_id,effective_shift_id)
      or report.assignment_id in (select assigned.id from public.shift_assignments assigned where assigned.shift_id in (assignment_record.shift_id,effective_shift_id))) then
    raise sqlstate 'PT409' using message='This patrol connection has recorded work, a report, time entry, or makeup history. No work was changed; preserve it for a separate review.';
  end if;
  update public.patrol_hit_obligations set status='waived',reconciled_at=clock_timestamp()
    where assignment_id=assignment_record.id and status='scheduled';
  update public.patrol_assignments
  set status = 'canceled',
      canceled_at = clock_timestamp(),
      cancellation_reason = clean_reason
  where id = assignment_record.id;
  insert into private.audit_events(auth_user_id, employee_id, schema_name, table_name, operation, row_id, new_record)
  values (
    (select auth.uid()), actor_id, 'public', 'patrol_assignments', 'unlink_shift', assignment_record.id::text,
    jsonb_build_object(
      'assignmentId', assignment_record.id,
      'routeId', assignment_record.route_id,
      'shiftId', effective_shift_id,
      'employeeId', assignment_record.employee_id,
      'reason', clean_reason
    )
  );
  return assignment_record.id;
end;
$$;
revoke all on function public.unlink_patrol_route_shift(uuid, uuid, text) from public, anon, authenticated, service_role;
grant execute on function public.unlink_patrol_route_shift(uuid, uuid, text) to authenticated;

-- For the existing, service-only "my documents" endpoints, permit a verified
-- onboarding hire to use only explicitly addressed, non-separation records.
-- Do not change the workforce identity, RLS, administrative or delivery gates.
-- Depends on Sygilant's onboarding first-login guard (20261230110000).
create function private.onboarding_document_visible_v1(
  actor uuid, resource_kind text, resource_id uuid
) returns boolean language sql stable security definer set search_path='' as $visible$
  select case
    when (select auth.role()) is distinct from 'service_role' then false
    when not exists (select from public.employees e where e.id=actor and e.status='onboarding') then true
    when resource_kind='assignment' then exists (
      select from private.hr_document_assignments a
      join private.hr_documents d on d.id=a.document_id and d.current_version_id=a.version_id
      where a.id=resource_id and a.employee_id=actor and a.status in ('pending','completed')
        and d.archived_at is null and d.vault_code <> 'hr-separation'
        and (d.employee_id is null or d.employee_id=actor)
        and (a.requirement_type='acknowledgment'
          or 'documents.signatures.sign_own'=any(private.hr_onboarding_service_self_permissions(actor)))
    )
    when resource_kind in ('recipient','certificate') then exists (
      select from private.signature_recipients r
      join private.signature_envelopes e on e.id=r.envelope_id
      join private.hr_documents d on d.id=e.document_id
      where r.employee_id=actor and r.status not in ('voided','reassigned')
        and d.archived_at is null and d.vault_code <> 'hr-separation'
        and (d.employee_id is null or d.employee_id=actor)
        and ((resource_kind='recipient' and r.id=resource_id and e.status in (
          'sent','delivered','viewed','in_progress','waiting','finalizing','correction_requested','declined','completed'
        )) or (resource_kind='certificate' and e.id=resource_id and e.status='completed' and r.status='completed'))
    )
    else false end
$visible$;
revoke all on function private.onboarding_document_visible_v1(uuid,text,uuid) from public, anon, authenticated, service_role;

create function private.assigned_document_actor_v1(
  actor uuid, resource_kind text, resource_id uuid
) returns text[] language plpgsql stable security definer set search_path='' as $actor$
declare
  permissions text[];
  legacy boolean := resource_kind in ('assignment','assignments');
begin
  if (select auth.role()) is distinct from 'service_role' then
    raise insufficient_privilege using message='Service role required.';
  end if;
  if not legacy then
    perform private.document_studio_require_service();
  end if;
  if not exists (select from public.employees e where e.id=actor and e.status='onboarding') then
    if legacy then
      perform private.service_require_active_hr_document_employee(actor);
      return array[]::text[];
    end if;
    return private.document_studio_require_actor(actor);
  end if;

  permissions := coalesce(private.hr_onboarding_service_self_permissions(actor),array[]::text[]);
  if not (permissions @> array['actions.self.view'])
    or not exists(select from private.hr_document_release_gate where singleton and enabled)
    or (not legacy and (not (permissions @> array['documents.signatures.sign_own'])
      or not exists(select from private.document_studio_release_gate where gate='signatures' and enabled)))
    or (resource_kind not in ('assignments','signatures')
      and private.onboarding_document_visible_v1(actor,resource_kind,resource_id) is not true)
  then
    raise insufficient_privilege using message='The assigned document is unavailable.';
  end if;
  return case when legacy then array['actions.self.view'] else array['actions.self.view','documents.signatures.sign_own'] end;
end
$actor$;
revoke all on function private.assigned_document_actor_v1(uuid,text,uuid) from public, anon, authenticated, service_role;

-- Keep the installed implementations (including consent, MFA, vault,
-- evidentiary receipt and finalization rules), OIDs and ACLs. Abort on drift.
do $patch_self$
declare
  entry record;
  definition text;
  before_marker text;
  after_marker text;
  patch record;
begin
  for entry in select * from (values
    ('public.service_get_my_hr_document_workspace(uuid)'::regprocedure,'assignments','null'),
    ('public.service_issue_my_hr_document_access_grant(uuid,uuid,text,text,text,timestamptz,text,text)'::regprocedure,'assignment','target_assignment_id'),
    ('public.service_complete_hr_document_assignment(uuid,uuid,text,text,boolean,text,timestamptz,text)'::regprocedure,'assignment','target_assignment_id'),
    ('public.service_get_my_signature_workspace(uuid)'::regprocedure,'signatures','null'),
    ('public.service_get_my_document_action_count(uuid)'::regprocedure,'signatures','null'),
    ('public.service_issue_my_signature_document_access_grant(uuid,uuid,text,text,text,timestamptz,text,text)'::regprocedure,'recipient','target_recipient_id'),
    ('public.service_record_signature_action(uuid,uuid,text,jsonb,text,timestamptz,text,text,text,text,text,text,boolean,text,text,timestamptz,text,text)'::regprocedure,'recipient','target_recipient_id'),
    ('public.service_get_signature_audit_certificate_access(uuid,uuid,text,text,timestamptz,text)'::regprocedure,'certificate','target_envelope_id'),
    ('public.service_consume_hr_document_access_grant(uuid,text,text)'::regprocedure,'consume','null')
  ) f(routine,kind,argument) loop
    if has_function_privilege('anon',entry.routine,'EXECUTE')
      or has_function_privilege('authenticated',entry.routine,'EXECUTE')
      or not has_function_privilege('service_role',entry.routine,'EXECUTE') then
      raise exception 'Unexpected document service ACL: %',entry.routine;
    end if;
    definition := pg_get_functiondef(entry.routine);
    if entry.kind='consume' then
      before_marker := $m$if grant_record.authorization_source='permission' then$m$;
      after_marker := $m$if grant_record.authorization_source='assignment' then
    perform private.assigned_document_actor_v1(target_actor_id,'assignment',grant_record.assignment_id);
  elsif grant_record.authorization_source='signature_recipient' then
    perform private.assigned_document_actor_v1(target_actor_id,'recipient',grant_record.signature_recipient_id);
  end if;
  $m$ || before_marker;
    else
      before_marker := case when entry.kind in ('assignment','assignments')
        then 'private.service_require_active_hr_document_employee(target_actor_id)'
        else 'private.document_studio_require_actor(target_actor_id)' end;
      after_marker := format('private.assigned_document_actor_v1(target_actor_id,%L,%s)',entry.kind,entry.argument);
    end if;
    if cardinality(string_to_array(definition,before_marker)) <> 2 then
      raise exception 'Unexpected document service definition: %',entry.routine;
    end if;
    definition := replace(definition,before_marker,after_marker);
    for patch in select * from (values
      ('service_get_my_hr_document_workspace','where assignment.employee_id = target_actor_id',
       $m$ and private.onboarding_document_visible_v1(target_actor_id,'assignment',assignment.id)$m$),
      ('service_get_my_hr_document_workspace','where request.employee_id = target_actor_id',
       $m$ and private.onboarding_document_visible_v1(target_actor_id,'request',request.id)$m$),
      ('service_get_my_signature_workspace','where recipient.employee_id=target_actor_id',
       $m$ and private.onboarding_document_visible_v1(target_actor_id,'recipient',recipient.id)$m$),
      ('service_get_my_signature_workspace','where adoption.employee_id=target_actor_id',
       $m$ and private.onboarding_document_visible_v1(target_actor_id,'adoption',adoption.id)$m$),
      ('service_get_my_document_action_count','where recipient.employee_id=target_actor_id',
       $m$ and private.onboarding_document_visible_v1(target_actor_id,'recipient',recipient.id)$m$),
      ('service_get_my_document_action_count','where assignment.employee_id=target_actor_id',
       $m$ and private.onboarding_document_visible_v1(target_actor_id,'assignment',assignment.id)$m$)
    ) p(service,marker,guard) where p.service=(select proname from pg_proc where oid=entry.routine) loop
      if cardinality(string_to_array(definition,patch.marker)) <> 2 then
        raise exception 'Unexpected document listing definition: %',entry.routine;
      end if;
      definition := replace(definition,patch.marker,patch.marker || patch.guard);
    end loop;
    execute definition;
  end loop;
end
$patch_self$;

commit;
