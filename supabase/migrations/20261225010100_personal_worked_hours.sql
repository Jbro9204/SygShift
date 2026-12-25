begin;

-- Use the same approved calculation as payroll. Include only the signed-in
-- employee's own rows, including training activity, never team/export figures.
create function public.get_my_timekeeping_review(target_from_date date,target_through_date date)
returns jsonb language plpgsql volatile security definer set search_path='' as $$
declare
  actor uuid := private.current_employee_id();
  payload jsonb;
  personal jsonb;
  pending jsonb;
begin
  if actor is null then raise insufficient_privilege using message='An active employee account is required.'; end if;
  if target_from_date is null or target_through_date is null
    or target_through_date - target_from_date not between 0 and 45 then
    raise check_violation using message='Choose a valid time review period.';
  end if;
  -- The underlying routine checks own-time permission and applies its
  -- employee, status and period controls. Never pass a browser-supplied ID.
  payload := private.account_payroll_review(target_from_date,target_through_date,
    exists(select from private.training_accounts t where t.employee_id=actor));
  select coalesce(jsonb_agg(r.value order by r.n),'[]'::jsonb) into personal
    from jsonb_array_elements(payload->'rows') with ordinality r(value,n)
    where r.value->>'employeeId'=actor::text;
  select coalesce(jsonb_agg(r.value order by r.n),'[]'::jsonb) into pending
    from jsonb_array_elements(payload->'pendingCorrections') with ordinality r(value,n)
    where r.value->>'employeeId'=actor::text;
  return jsonb_build_object(
    'serverTimestamp',clock_timestamp(),'fromDate',target_from_date,'throughDate',target_through_date,
    'operationalTimeZone',coalesce(payload->>'operationalTimeZone','America/Denver'),
    'rows',personal,'pendingCorrections',pending,
    'summary',(select jsonb_build_object(
      'rowCount',count(*),'readyCount',count(*) filter(where (v->>'payrollReady')::boolean),
      'exceptionCount',count(*) filter(where not (v->>'payrollReady')::boolean),
      'pendingCorrectionCount',jsonb_array_length(pending),
      'grossMinutes',coalesce(sum((v->>'grossMinutes')::integer),0),
      'paidMinutes',coalesce(sum((v->>'paidMinutes')::integer),0)
    ) from jsonb_array_elements(personal) v)
  );
end
$$;
revoke all on function public.get_my_timekeeping_review(date,date) from public,anon;
grant execute on function public.get_my_timekeeping_review(date,date) to authenticated;
notify pgrst, 'reload schema';
commit;
