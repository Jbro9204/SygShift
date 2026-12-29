-- Security invoker: every test writer uses the authenticated RPC.
create function public.fixture_attempt(day_offset integer, note text, explicit_self boolean)
returns text language plpgsql as $$
declare index_name text;
begin
  return public.submit_availability_request(
    case when explicit_self then '11111111-1111-4111-8111-111111111111'::uuid else null end,
    current_date+day_offset, current_date+day_offset+7, target_note=>note)::text;
exception when unique_violation then
  get stacked diagnostics index_name=constraint_name;
  if index_name is distinct from 'employee_availability_self_active_preference_uq' then raise; end if;
  return '23505';
end
$$;
