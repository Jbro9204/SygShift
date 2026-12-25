begin;
set local lock_timeout = '3s';
set local statement_timeout = '30s';

-- Enrich only the rows the existing authorized workspace already returned.
-- The shift picker is date-limited; a historical pair may retain a link to a
-- different revision. No change to shift membership, time records or writes.
do $install$
declare
  src text := pg_get_functiondef('public.get_timekeeping_operations_workspace(date,date)'::regprocedure);
  anchor text := 'into enriched_alerts';
  insertion text := '  return jsonb_set(';
begin
  if strpos(src,anchor)=0 or strpos(src,'private.get_timekeeping_operations_workspace_pre_absence_completion(')=0
      or array_length(string_to_array(src,insertion),1)<>2 or strpos(src,'employeeTimeZone')<>0 then
    raise exception 'Unexpected time operations workspace definition. Review the installed revision.';
  end if;
  execute replace(src, insertion, $enrichment$
  payload := jsonb_set(payload, '{employees}', coalesce((
    select jsonb_agg(r.item || jsonb_build_object('timeZone', e.time_zone) order by r.ord)
    from jsonb_array_elements(payload -> 'employees') with ordinality r(item,ord)
    left join public.employees e on e.id = (r.item ->> 'id')::uuid
  ), '[]'::jsonb), true);
  payload := jsonb_set(payload, '{manualEntries}', coalesce((
    select jsonb_agg(r.item || jsonb_build_object(
      'employeeTimeZone', e.time_zone,
      'linkedShiftAvailable', case when r.item ->> 'shiftId' is not null
        then s.id is not null and s.canceled_at is null end,
      'linkedShiftTimeZone', s.time_zone,
      'linkedShiftStart', s.starts_at
    ) order by r.ord)
    from jsonb_array_elements(payload -> 'manualEntries') with ordinality r(item,ord)
    left join public.employees e on e.id = (r.item ->> 'employeeId')::uuid
    left join public.shifts s on s.id = (r.item ->> 'shiftId')::uuid
  ), '[]'::jsonb), true);
$enrichment$ || insertion);
end
$install$;
commit;
