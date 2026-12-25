-- The picker deliberately contains no current assignments. Only the employee
-- and pair returned by the existing authorization boundary may be enriched.
alter table public.operational_alerts add column if not exists live_until_at timestamptz;
alter table public.call_off_reports add column id uuid, add column resolved_at timestamptz,
  add column resolution_outcome text, add column duplicate_of_call_off_report_id uuid;
create table public.shift_coverage_cases(call_off_report_id uuid, status text);
create function private.get_timekeeping_operations_workspace_pre_absence_completion(date,date)
returns jsonb language sql stable as $$
  select jsonb_build_object(
    'employees',jsonb_build_array(jsonb_build_object('id',e.id)),
    'shifts','[]'::jsonb,
    'manualEntries',jsonb_build_array(jsonb_build_object('employeeId',e.id,'shiftId',s.id))
  )
  from public.employees e
  cross join public.shifts s
  where e.username='fixture4' and s.id='30000000-0000-4000-8000-000000000002'
$$;
-- Install workspace here.
do $verify$
declare payload jsonb;
begin
  update public.shifts set time_zone='America/Chicago', canceled_at=null
    where id='30000000-0000-4000-8000-000000000002';
  payload := public.get_timekeeping_operations_workspace('2026-08-17','2026-08-17');
  assert jsonb_array_length(payload->'employees')=1 and jsonb_array_length(payload->'manualEntries')=1;
  assert payload#>>'{employees,0,timeZone}'='America/Denver';
  assert payload#>>'{manualEntries,0,employeeTimeZone}'='America/Denver';
  assert payload#>>'{manualEntries,0,linkedShiftTimeZone}'='America/Chicago';
  assert payload#>>'{manualEntries,0,linkedShiftAvailable}'='true';
  assert payload#>>'{manualEntries,0,linkedShiftStart}' is not null;
  assert payload->'shifts'='[]'::jsonb;
  update public.shifts set canceled_at=clock_timestamp()
    where id='30000000-0000-4000-8000-000000000002';
  payload := public.get_timekeeping_operations_workspace('2026-08-17','2026-08-17');
  assert payload#>>'{manualEntries,0,linkedShiftAvailable}'='false';
end
$verify$;
