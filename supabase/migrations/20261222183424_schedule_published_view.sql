begin;

set local lock_timeout = '2s';
set local statement_timeout = '30s';

-- Schedule must never select a working revision, even for an editor. Keep
-- get_weekly_schedule_payload and its map RPCs unchanged for Scheduler.
create function private.published_weekly_schedule_payload(target_week_starts_on date)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $function$
declare
  viewer_employee_id uuid := private.current_employee_id();
  can_view_own_schedule boolean := public.has_effective_permission('schedule.self.view');
  -- The existing coverage and Dispatch maps have narrower team scopes
  -- than the shift payload. Preserve those distinctions for partial grants.
  can_view_team_coverage boolean := public.has_any_effective_permission(array[
    'schedule.view', 'scheduler.view', 'scheduler.manage', 'schedule.manage'
  ]);
  can_view_team_dispatch boolean := can_view_team_coverage or public.has_effective_permission('schedule.publish');
  can_view_all_schedule boolean := can_view_team_dispatch or public.has_any_effective_permission(array[
    'schedule.delete_shift', 'schedule.override_warnings'
  ]);
  target_schedule public.schedules%rowtype;
  payload jsonb;
begin
  if viewer_employee_id is null then
    raise insufficient_privilege using message = 'An active SygShift account is required to view the schedule.';
  end if;

  if not can_view_own_schedule and not can_view_all_schedule then
    raise insufficient_privilege using message = 'Schedule access is required.';
  end if;

  select schedule.* into target_schedule
  from public.schedules schedule
  where schedule.week_starts_on = target_week_starts_on
    and schedule.status = 'published'
  order by schedule.revision desc
  limit 1;

  if not found then
    return null;
  end if;

  -- Match a prior published occurrence after a revision, but never pick
  -- a working copy's coverage case. Bound occurrence matching to this week.
  with week_coverage as materialized (
    select candidate.id, candidate.status, candidate.updated_at, candidate.source_shift_id,
      candidate.absent_employee_id, candidate.replacement_employee_id
    from public.shift_coverage_cases candidate
    join public.shifts source_shift on source_shift.id = candidate.source_shift_id
    join public.schedules source_schedule on source_schedule.id = source_shift.schedule_id
    where source_schedule.week_starts_on = target_schedule.week_starts_on
      and source_schedule.published_at is not null
      and source_schedule.status in ('published', 'superseded', 'archived')
      and candidate.status <> 'canceled'
  )
  select jsonb_build_object(
    'id', target_schedule.id,
    'week_starts_on', target_schedule.week_starts_on,
    'revision', target_schedule.revision,
    'status', target_schedule.status,
    'published_at', target_schedule.published_at,
    'shifts', coalesce(jsonb_agg(
      jsonb_build_object(
        'id', shift.id,
        'starts_at', shift.starts_at,
        'ends_at', shift.ends_at,
        'time_zone', shift.time_zone,
        'time_zone_source', shift.time_zone_source,
        'time_zone_employee_id', case when can_view_all_schedule then shift.time_zone_employee_id else null end,
        'headcount_required', shift.headcount_required,
        'requires_armed', shift.requires_armed,
        -- Retirement closes a generated coverage vacancy without deleting it.
        'is_open', assignment_count.active_assignments < shift.headcount_required
          and (shift.coverage_source_shift_id is null or shift.is_open),
        'is_overtime', shift.is_overtime,
        'notes', shift.notes,
        'versionToken', private.schedule_shift_version_token(
          target_schedule.id, target_schedule.revision, target_schedule.status,
          target_schedule.updated_at, shift.id, shift.updated_at
        ),
        'work_type', shift.work_type,
        'payrollCategory', shift.payroll_category,
        'assignment_type', case
          when not (can_view_team_dispatch or assignment_count.viewer_assigned) then shift.assignment_type
          when shift.assignment_type = 'dispatch_phone_duty' then 'dispatch_phone_duty'
          when coalesce(site.supports_dispatch_phone_duty, event_site.supports_dispatch_phone_duty, false) then 'dispatch_primary'
          else 'standard'
        end,
        'coverage', case when coverage.id is not null then jsonb_build_object(
          'shiftId', shift.id,
          'marker', case when shift.coverage_source_shift_id is not null then 'coverage' else 'call_off' end,
          'coverageCaseId', coverage.id,
          'coverageStatus', coverage.status,
          'absentEmployeeId', coverage.absent_employee_id,
          'absentEmployeeName', btrim(coalesce(absent.preferred_name, absent.first_name) || ' ' || absent.last_name),
          'replacementEmployeeId', coverage.replacement_employee_id,
          'replacementEmployeeName', btrim(coalesce(replacement.preferred_name, replacement.first_name) || ' ' || replacement.last_name)
        ) end,
        'post', case when post.id is null then null else jsonb_build_object(
          'id', post.id,
          'name', post.name,
          'site', jsonb_build_object('id', site.id, 'code', site.code, 'name', site.name)
        ) end,
        'event', case when event.id is null then null else jsonb_build_object(
          'id', event.id,
          'name', event.name,
          'location_name', event.location_name,
          'site', case when event_site.id is null then null else jsonb_build_object(
            'id', event_site.id,
            'code', event_site.code,
            'name', event_site.name
          ) end
        ) end,
        'assignments', (
          select coalesce(jsonb_agg(
            jsonb_build_object(
              'id', assignment.id,
              'status', assignment.status,
              'employee', jsonb_build_object(
                'id', employee.id,
                'first_name', employee.first_name,
                'last_name', employee.last_name,
                'preferred_name', employee.preferred_name,
                'employee_number', case when can_view_all_schedule or employee.id = viewer_employee_id
                  then employee.employee_number end
              ),
              'overrides', coalesce(assignment_overrides.records, '[]'::jsonb)
            )
            order by employee.last_name, employee.first_name, assignment.id
          ), '[]'::jsonb)
          from public.shift_assignments assignment
          join public.employees employee on employee.id = assignment.employee_id
          left join lateral (
            select jsonb_agg(jsonb_build_object(
              'kind', override_record.override_kind,
              'note', override_record.note,
              'createdAt', to_char(override_record.created_at at time zone 'America/Denver', 'MM/DD/YYYY HH12:MI AM')
            ) order by override_record.created_at desc) as records
            from public.schedule_assignment_overrides override_record
            where override_record.shift_id = assignment.shift_id
              and override_record.employee_id = assignment.employee_id
              and (can_view_all_schedule or assignment.employee_id = viewer_employee_id)
          ) assignment_overrides on true
          where assignment.shift_id = shift.id
            and assignment.status <> 'canceled'
        )
      )
      order by shift.starts_at, shift.created_at, shift.id
    ) filter (where shift.id is not null), '[]'::jsonb)
  )
  into payload
  from public.shifts shift
  left join lateral (
    select count(*)::integer as active_assignments,
      count(*) filter (where assignment.employee_id = viewer_employee_id and assignment.canceled_at is null) > 0 as viewer_assigned
    from public.shift_assignments assignment
    where assignment.shift_id = shift.id
      and assignment.status in ('assigned', 'confirmed', 'completed')
  ) assignment_count on true
  left join public.posts post on post.id = shift.post_id
  left join public.sites site on site.id = post.site_id
  left join public.events event on event.id = shift.event_id
  left join public.sites event_site on event_site.id = event.site_id
  left join lateral (
    select candidate.*
    from week_coverage candidate
    where private.same_scheduled_occurrence(
      candidate.source_shift_id, coalesce(shift.coverage_source_shift_id, shift.id)
    )
    order by candidate.updated_at desc, candidate.id desc
    limit 1
  ) coverage on can_view_team_coverage
       or coverage.absent_employee_id = viewer_employee_id
       or coverage.replacement_employee_id = viewer_employee_id
       or assignment_count.viewer_assigned
  left join public.employees absent on absent.id = coverage.absent_employee_id
  left join public.employees replacement on replacement.id = coverage.replacement_employee_id
  where shift.schedule_id = target_schedule.id
    and shift.canceled_at is null
    and (can_view_all_schedule or assignment_count.viewer_assigned);

  return payload;
end;
$function$;

-- SQL-standard RETURN binds the private routine at definition time. The
-- authenticated caller receives EXECUTE only, never USAGE on schema private.
create function public.get_published_weekly_schedule_payload(target_week_starts_on date)
returns jsonb
language sql
stable
security invoker
set search_path = ''
return private.published_weekly_schedule_payload(target_week_starts_on);

revoke all on function private.published_weekly_schedule_payload(date),
  public.get_published_weekly_schedule_payload(date) from public, anon, authenticated, service_role;
grant execute on function private.published_weekly_schedule_payload(date),
  public.get_published_weekly_schedule_payload(date) to authenticated;

notify pgrst, 'reload schema';

commit;
