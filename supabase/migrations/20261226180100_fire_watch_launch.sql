begin;
set local lock_timeout = '2s';
set local statement_timeout = '20s';

-- One literal register destination. Preserve the installed actor, expiry,
-- permission and one-time-use checks and the existing destination policy.
do $handoff$
declare
  ledger regclass := 'private.sygilant_shared_launches'::regclass;
  routine regprocedure := 'public.service_issue_sygilant_shared_launch(jsonb)'::regprocedure;
  previous text;
  definition text := pg_get_functiondef(routine);
  marker text := $needle$destination_value = '/dashboard'$needle$;
begin
  select pg_get_expr(conbin,conrelid) into strict previous
    from pg_constraint where conrelid=ledger and conname='sygilant_shared_launch_destination'
      and contype='c' and convalidated;
  if position('/dashboard' in previous)=0 or position('/fire-watch' in previous)>0
     or cardinality(string_to_array(definition,marker))<>2
     or has_function_privilege('anon',routine,'execute')
     or has_function_privilege('authenticated',routine,'execute')
     or not has_function_privilege('service_role',routine,'execute') then
    raise check_violation using message='Unexpected shared launch contract.';
  end if;
  execute format('alter table %s drop constraint %I, add constraint %I check ((%s) or destination = %L) not valid',
    ledger,'sygilant_shared_launch_destination','sygilant_shared_launch_destination',previous,'/fire-watch');
  alter table private.sygilant_shared_launches validate constraint sygilant_shared_launch_destination;
  execute replace(definition,marker,'(' || marker || $extra$ or destination_value = '/fire-watch')$extra$);
end;
$handoff$;
commit;
