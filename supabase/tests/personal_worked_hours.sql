-- Within the isolated account-boundary fixture.
do $personal$
declare id uuid; payload jsonb;
begin
  begin
    perform public.get_my_timekeeping_review(current_date,current_date);
    raise exception 'No active identity accepted';
  exception when insufficient_privilege then null; end;
  for id in select e.id from public.employees e loop
    perform set_config('fixture.self',id::text,true);
    payload := public.get_my_timekeeping_review(current_date,current_date);
    if jsonb_array_length(payload->'rows') <> 500 or exists(
        select from jsonb_array_elements(payload->'rows') r where r->>'employeeId' <> id::text)
       or payload ? 'history' or payload ? 'reconciliation' then
      raise exception 'Personal scope mixed or missing';
    end if;
  end loop;
end
$personal$;
