begin;
create role anon;
create role authenticated;
create role service_role;
create schema private;
create table private.sygilant_shared_launches(destination text not null, constraint sygilant_shared_launch_destination check (destination in ('/dashboard','/dispatch')));
create function public.service_issue_sygilant_shared_launch(jsonb) returns void language plpgsql security definer set search_path = '' as $$
declare destination_value text := $1->>'destination';
begin
  if not (destination_value = '/dashboard' or destination_value = '/dispatch') then raise invalid_parameter_value; end if;
  insert into private.sygilant_shared_launches values (destination_value);
end $$;
revoke all on function public.service_issue_sygilant_shared_launch(jsonb) from public;
grant execute on function public.service_issue_sygilant_shared_launch(jsonb) to service_role;
-- Install destination here.
do $$
declare path text;
begin
  foreach path in array array['/dashboard','/dispatch','/fire-watch'] loop
    perform public.service_issue_sygilant_shared_launch(jsonb_build_object('destination',path));
  end loop;
  foreach path in array array['/fire-watch/','/fire-watch?scope=training','/fire-watch#test','//fire-watch'] loop
    begin
      perform public.service_issue_sygilant_shared_launch(jsonb_build_object('destination',path));
      raise exception 'unexpected launch';
    exception when invalid_parameter_value then null; end;
    begin
      insert into private.sygilant_shared_launches values (path);
      raise exception 'unexpected persisted destination';
    exception when check_violation then null; end;
  end loop;
  if (select count(*) from private.sygilant_shared_launches)<>3
     or has_function_privilege('authenticated','public.service_issue_sygilant_shared_launch(jsonb)','execute')
     or has_function_privilege('anon','public.service_issue_sygilant_shared_launch(jsonb)','execute')
     or not has_function_privilege('service_role','public.service_issue_sygilant_shared_launch(jsonb)','execute')
     then raise exception 'launch contract changed'; end if;
end $$;
rollback;
