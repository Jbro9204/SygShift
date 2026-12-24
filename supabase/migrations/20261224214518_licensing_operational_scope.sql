begin;

-- Scope the two existing manager readers at their data sources, not after
-- pagination. No grants, enrollment records or employee self-service change.
do $scope$
declare
  center regprocedure := 'public.get_licensing_center()'::regprocedure;
  submissions regprocedure := 'public.get_licensing_submission_worklist(text,text,integer,integer)'::regprocedure;
  source text;
  anchor text;
  row_alias text;
begin
  if (select count(*) from pg_proc where oid in (center, submissions) and prosecdef and provolatile = 's') <> 2
     or to_regclass('private.training_accounts') is null then
    raise exception 'Licensing reader or training registry prerequisite missing';
  end if;

  source := pg_get_functiondef(center);
  anchor := $sql$where employee.status in ('onboarding', 'active', 'leave', 'inactive', 'separated')$sql$;
  if array_length(string_to_array(source,anchor),1) <> 2
     or position('private.require_licensing_mfa' in source) = 0 then
    raise exception 'Licensing employee source changed; review scope first';
  end if;
  execute replace(source,anchor,anchor || ' and not exists (select from private.training_accounts t where t.employee_id = employee.id)');

  source := pg_get_functiondef(submissions);
  foreach row_alias in array array['submission','item'] loop
    anchor := format($sql$where %s.status not in ('draft', 'withdrawn')$sql$,row_alias);
    if array_length(string_to_array(source,anchor),1) <> 2 then
      raise exception 'Licensing submission source changed; review scope first';
    end if;
    source := replace(source,anchor,anchor || format(' and not exists (select from private.training_accounts t where t.employee_id = %s.employee_id)', row_alias));
  end loop;
  anchor := 'select count(*) from public.licensing_submissions where status = ';
  if array_length(string_to_array(source,anchor),1) <> 5
     or position('private.require_licensing_mfa' in source) = 0 then
    raise exception 'Licensing summary changed; review scope first';
  end if;
  execute replace(source,anchor,'select count(*) from public.licensing_submissions s where not exists (select from private.training_accounts t where t.employee_id = s.employee_id) and s.status = ');
end $scope$;

commit;
