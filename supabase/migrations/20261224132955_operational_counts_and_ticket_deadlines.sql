begin;
set local lock_timeout = '3s';
set local statement_timeout = '15s';

-- Only replace the two read projections. Preserve the installed permission
-- checks, grants, schedule counters, request handling and event history.
do $migration$
declare
  definition text := pg_get_functiondef('public.get_operations_report()'::regprocedure);
  start_pos integer := strpos(definition, '''people'', (');
  end_pos integer := strpos(definition, '''schedule'', (');
  field text := '''createdAt'', ticket.created_at, ''updatedAt'', ticket.updated_at';
begin
  if start_pos = 0 or end_pos <= start_pos
     or strpos(definition, 'public.has_effective_permission(''reports.view'')') = 0
     or strpos(substr(definition, start_pos, end_pos - start_pos), 'from public.employees') = 0 then
    raise exception 'Unexpected operations summary; review the installed definition before continuing';
  end if;
  definition := overlay(definition placing $people$'people', (
      select jsonb_build_object(
        'total', count(*),
        'active', count(*) filter (where e.status = 'active'),
        'guards', count(*) filter (where e.status = 'active' and e.role = 'guard'),
        'supervisors', count(*) filter (where e.status = 'active' and e.role = 'supervisor'),
        'admins', count(*) filter (where e.status = 'active' and e.role = 'admin'),
        'salary', count(*) filter (where e.status = 'active' and e.employment_type = 'salary'),
        'hourly', count(*) filter (where e.status = 'active' and e.employment_type = 'hourly'),
        'flex', count(*) filter (where e.status = 'active' and e.employment_type = 'flex'),
        'activeBreakdown', true
      )
      from public.employees e
      where not exists (select from private.training_accounts t where t.employee_id = e.id)
    ),
    $people$ from start_pos for end_pos - start_pos);
  execute definition;

  definition := pg_get_functiondef('public.get_support_workspace(jsonb)'::regprocedure);
  if strpos(definition, 'private.support_can_view(ticket)') = 0
     or strpos(definition, 'private.current_employee_id()') = 0
     or array_length(string_to_array(definition, field), 1) <> 2 then
    raise exception 'Unexpected ticket queue; review the installed read boundary before continuing';
  end if;
  -- Show a deadline only for cases actually covered by the reminder policy.
  -- The ticket reader may view their own request without being its handler.
  definition := replace(definition, field, field || $target$,
    'responseTarget', (
      select jsonb_build_object(
        'dueAt', managed.created_at + private.support_first_response_limit(managed.priority),
        'state', case
          when managed.first_response_at is not null then 'answered'
          when managed.created_at + private.support_first_response_limit(managed.priority) <= statement_timestamp() then 'overdue'
          else 'pending'
        end
      )
      from public.support_tickets managed
      where managed.id = ticket.id and private.support_can_manage(managed)
        and managed.status not in ('resolved', 'closed')
        and managed.created_at >= (select starts_at from private.support_first_response_activation where singleton)
    )$target$);
  execute definition;
end
$migration$;

commit;
