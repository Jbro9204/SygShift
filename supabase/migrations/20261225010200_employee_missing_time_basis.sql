begin;
set local lock_timeout = '3s';
set local statement_timeout = '30s';

-- Freeze the meaning of new requests without changing any historical row
-- or overwriting the operational work date used for site reconciliation.
create table private.missing_time_entry_basis (
  request_id uuid primary key references public.time_adjustment_requests(id) on delete restrict,
  employee_zone text not null, employee_date date not null, site_zone text not null
);
alter table private.missing_time_entry_basis enable row level security;
revoke all on private.missing_time_entry_basis from public,anon,authenticated,service_role;

create function public.submit_employee_missing_time_request(
  target_work_date date, target_requested_clock_in_at timestamptz, target_requested_clock_out_at timestamptz,
  target_post_id uuid, target_unpaid_break_minutes integer, target_reason text, expected_employee_zone text,
  confirmed_overnight boolean
) returns jsonb language plpgsql volatile security definer set search_path='' as $$
declare
  actor uuid := private.current_employee_id();
  zone_name text;
  site_zone_name text;
  receipt jsonb;
begin
  select e.time_zone into zone_name from public.employees e where e.id=actor for share;
  if zone_name is null or zone_name is distinct from expected_employee_zone then
    raise check_violation using message='Your time zone changed. Refresh and confirm the times before submitting.';
  end if;
  select s.time_zone into site_zone_name from public.posts p join public.sites s on s.id=p.site_id
    where p.id=target_post_id and p.active and s.active for share;
  if site_zone_name is null then raise check_violation using message='Choose an active site and post.'; end if;
  if (target_requested_clock_in_at at time zone zone_name)::date is distinct from target_work_date then
    raise check_violation using message='Choose the clock-in date in your employee time zone.';
  end if;
  if (target_requested_clock_out_at at time zone zone_name)::date <> target_work_date and confirmed_overnight is not true then
    raise check_violation using message='Confirm the overnight clock-out date before sending.';
  end if;
  if target_requested_clock_out_at > clock_timestamp()+interval '15 minutes' then
    raise check_violation using message='Only submit completed time. The clock-out is more than 15 minutes ahead of server time.';
  end if;
  receipt := public.submit_missing_time_request(
    (target_requested_clock_in_at at time zone site_zone_name)::date,
    target_requested_clock_in_at,target_requested_clock_out_at,target_post_id,target_unpaid_break_minutes,target_reason);
  insert into private.missing_time_entry_basis(request_id,employee_zone,employee_date,site_zone)
    values ((receipt->>'id')::uuid,zone_name,target_work_date,site_zone_name);
  return receipt;
end
$$;
revoke all on function public.submit_employee_missing_time_request(date,timestamptz,timestamptz,uuid,integer,text,text,boolean)
  from public,anon,service_role;
grant execute on function public.submit_employee_missing_time_request(date,timestamptz,timestamptz,uuid,integer,text,text,boolean)
  to authenticated;

-- The original reader already enforces account, permission and MFA scope.
-- Legacy requests were entered in site time. Do not reinterpret them.
do $read_basis$
declare
  definition text := pg_get_functiondef('public.get_missing_time_request_workspace(date,date)'::regprocedure);
  zone_key text := '''requestedTimeZone'', site.time_zone,';
  base_table text := 'from public.time_adjustment_requests request';
begin
  if cardinality(string_to_array(definition,zone_key)) <> 2 or cardinality(string_to_array(definition,base_table)) <> 2
     or cardinality(string_to_array(definition,'request.work_date between target_from_date and target_through_date')) <> 2 then
    raise exception 'Unexpected missing time workspace definition. Review before applying.';
  end if;
  definition := replace(definition,zone_key,$columns$'requestedTimeZone', coalesce(basis.employee_zone,site.time_zone),
        'requestedSiteTimeZone', coalesce(basis.site_zone,site.time_zone),
        'employeeWorkDate', basis.employee_date,$columns$);
  definition := replace(definition,base_table,base_table || ' left join private.missing_time_entry_basis basis on basis.request_id=request.id');
  definition := replace(definition,'request.work_date between target_from_date and target_through_date',
    '(request.work_date between target_from_date and target_through_date or basis.employee_date between target_from_date and target_through_date)');
  if cardinality(string_to_array(definition,'''requests'', (')) <> 2 then
    raise exception 'Unexpected missing time request history definition.';
  end if;
  definition := replace(definition,'''requests'', (',$history$'punchDecisions', (
    select coalesce(jsonb_agg(jsonb_build_object(
      'id', c.id, 'employeeId', e.employee_id, 'employeeName', concat_ws(' ',emp.first_name,emp.last_name),
      'recordedAt', e.recorded_at, 'kind', e.kind, 'approved', c.approved_at is not null,
      'reviewedAt', coalesce(c.approved_at,c.declined_at), 'decisionNote', c.decision_note
    ) order by coalesce(c.approved_at,c.declined_at) desc), '[]'::jsonb)
    from public.time_events e
    join public.time_event_corrections c on c.time_event_id=e.id
    join public.employees emp on emp.id=e.employee_id
    where e.recorded_at >= (target_from_date::timestamp at time zone 'America/Denver')
      and e.recorded_at < ((target_through_date+1)::timestamp at time zone 'America/Denver')
      and c.requested_by=e.employee_id
      and (c.approved_at is not null or c.declined_at is not null)
      and (can_review or e.employee_id=actor_id)
  ), 'requests', ($history$);
  execute definition;
end
$read_basis$;

-- Preserve existing lock, stale request, overlap and payroll guards.
do $decision$
declare
  definition text := pg_get_functiondef('public.review_time_event_correction(uuid,boolean,text)'::regprocedure);
  original text := 'if target_approved is null or (not target_approved and note is null) then';
begin
  if cardinality(string_to_array(definition,original)) <> 2 then
    raise exception 'Unexpected correction decision function. Review before applying.';
  end if;
  definition := replace(definition,original,
    'if target_approved is null or note is null or length(note) not between 3 and 1000 then');
  execute replace(definition,'Choose a decision and include a reason for declining.',
    'Choose a decision and document the reason in 3 to 1,000 characters.');
end
$decision$;
notify pgrst, 'reload schema';
commit;
