begin;
set local lock_timeout = '3s';
set local statement_timeout = '30s';

-- Serve the audit trail with each already-authorized maintenance row. No
-- separate browser RPC, no team-wide history fetch and no writes to punches.
create function private.punch_edit_history(punch_id uuid)
returns jsonb language sql stable strict security invoker set search_path = '' as $$
  with entries as (
    select c.id, c.approved_at as changed_at, c.created_at as written_at, c.approved_by as editor,
      case when c.decision_note like 'Approved automatically because the authorized Operations correction%'
        then 'matching_request' when c.voided then 'void' else 'correction' end as action,
      c.replacement_time as changed_time, c.replacement_kind as changed_kind,
      c.reason, nullif(c.decision_note, c.reason) as decision
    from public.time_event_corrections c
    where c.time_event_id = $1 and c.approved_at is not null
      -- A supervisor edit can simultaneously resolve an employee's open
      -- request. Keep both records, identifying the matching request as a
      -- decision instead of displaying a second change to the same instant.
    union all
    select n.id, n.created_at, n.created_at, n.created_by, n.action, null, null, n.note, null
    from public.time_event_maintenance_notes n
    where n.time_event_id = $1 and n.action not in ('time_adjust','punch_type_update','void')
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'at', entry.changed_at,
    'by', nullif(btrim(concat_ws(' ', editor.first_name, editor.last_name)), ''),
    'action', entry.action, 'time', entry.changed_time, 'kind', entry.changed_kind,
    'reason', entry.reason, 'decision', entry.decision
  ) order by entry.changed_at, entry.written_at, entry.id), '[]'::jsonb)
  from entries entry left join public.employees editor on editor.id = entry.editor
$$;
revoke all on function private.punch_edit_history(uuid) from public, anon, authenticated, service_role;

do $patch$
declare
  definition text := replace(pg_get_functiondef('public.get_time_maintenance(date,date,uuid)'::regprocedure),chr(13),'');
  anchor text := '''latestAction'', latest_action,';
  check_access text := 'if not public.has_mfa()
    or not public.has_effective_permission(''time.manage'') then';
begin
  if cardinality(string_to_array(definition,anchor)) <> 2
    or strpos(definition,'event.employee_id = target_employee_id') = 0
    or strpos(definition,'if actor_id is null then') = 0
    or strpos(definition,check_access) = 0 then
    raise exception 'Review installed maintenance scope before adding punch history.';
  end if;
  definition := replace(definition,check_access,
    'if public.has_mfa() is not true or public.has_effective_permission(''time.manage'') is not true then');
  execute replace(definition,anchor,anchor || ' ''editHistory'', private.punch_edit_history(id),');
end
$patch$;
commit;
