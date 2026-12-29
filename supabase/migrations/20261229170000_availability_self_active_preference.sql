begin;
set local lock_timeout = '2s';
set local statement_timeout = '15s';

-- Only the employee's own active preferences, including self submissions
-- by managers. Preserve unknown submitters, on-behalf rules and all history.
-- No change to grants, RLS, RPC signatures, audit hooks or notification routing.
lock table public.employee_availability in share mode;
do $preflight$
begin
  if exists (
    select 1 from public.employee_availability
    where submitted_by = employee_id and approval_status in ('pending', 'approved')
    group by employee_id, starts_on, ends_on, day_of_week, start_time, end_time, availability_status
    having count(*) > 1
  ) then
    raise check_violation using message =
      'Existing duplicate active self-submissions require independent review. No availability records changed.';
  end if;
end
$preflight$;

-- NULL denotes no weekday/time restriction; it must match another NULL,
-- not Sunday or midnight. A different note is a conflict, never an overwrite.
create unique index employee_availability_self_active_preference_uq
  on public.employee_availability
    (employee_id, starts_on, ends_on, day_of_week, start_time, end_time, availability_status)
  nulls not distinct
  where submitted_by = employee_id and approval_status in ('pending', 'approved');

-- Both entry forms use Denver's operational date. A UTC session can already
-- be on tomorrow while a same-day preference is still valid in Denver.
do $operational_date$
declare
  target constant regprocedure := 'public.submit_availability_request(uuid,date,date,integer,time,time,text,text)'::regprocedure;
  prior constant text := pg_get_functiondef(target);
  anchor constant text := 'if target_ends_on < current_date then';
  replacement constant text := 'if target_ends_on < (statement_timestamp() at time zone ''America/Denver'')::date then';
  metadata record;
begin
  if encode(sha256(convert_to(prior,'UTF8')),'hex') <> '40cd0742479884647fe7d2dae024ba7a7ee3bf29b7ee622253da31bc1f8ba008'
    or cardinality(string_to_array(prior,anchor)) <> 2 then
    raise exception 'Availability submitter definition changed; review the operational date check first.';
  end if;
  select proowner,proacl,proconfig into strict metadata from pg_proc where oid=target;
  execute replace(prior,anchor,replacement);
  if pg_get_functiondef(target) is distinct from replace(prior,anchor,replacement)
    or not exists (select from pg_proc where oid=target and proowner=metadata.proowner
      and proacl is not distinct from metadata.proacl and proconfig is not distinct from metadata.proconfig) then
    raise exception 'Availability submitter definition or access drifted during replacement.';
  end if;
end
$operational_date$;
commit;
