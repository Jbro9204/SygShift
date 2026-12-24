begin;
create schema private;
create role anon;
create role authenticated;
create table public.employees(id uuid primary key,employee_number text,username text,first_name text,last_name text);
insert into public.employees values
 ('46962e9c-1111-4111-8111-111111111111','SYG-1104','tmctester','Test','McTester'),
 ('aaaaaaaa-1111-4111-8111-111111111111','OTHER','second','Test','McTester');
create table private.payroll_export_rows(employee_id uuid not null);
create function public.has_mfa() returns boolean language sql as $$select current_setting('fixture.mfa',true)='yes'$$;
create function public.has_effective_permission(text) returns boolean language sql as $$select $1='time.export_payroll'$$;
create function private.enrich_timekeeping_review_work_types(jsonb) returns jsonb language sql as $$select $1$$;
create function public.get_timekeeping_review(target_from_date date,target_through_date date)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  combined_rows jsonb; working_rows jsonb; pending_corrections jsonb; exception_history jsonb;
begin
  select jsonb_agg(jsonb_build_object('employeeId',id,'minutes',n)) into combined_rows
  from public.employees cross join generate_series(1,500) n;
  select jsonb_agg(source.row_value order by row_number) into working_rows
  from jsonb_array_elements(combined_rows) with ordinality as source(row_value, row_number);
  pending_corrections := combined_rows;
  select jsonb_agg(value) into exception_history from (select * from jsonb_array_elements(combined_rows)) history;
  return jsonb_build_object('rows',working_rows,'pending',pending_corrections,'history',exception_history);
end;
$$;
-- Install account boundary here.
do $verify$
declare official jsonb; preview jsonb; k text;
begin
  begin
    perform public.preview_training_payroll(current_date,current_date);
    raise exception 'Preview allowed without verification';
  exception when insufficient_privilege then null; end;
  perform set_config('fixture.mfa','yes',true);
  official:=public.get_timekeeping_review(current_date,current_date);
  preview:=public.preview_training_payroll(current_date,current_date);
  foreach k in array array['rows','pending','history'] loop
    if jsonb_array_length(official->k) is distinct from 500 or jsonb_array_length(preview->k) is distinct from 500
       or exists(select from jsonb_array_elements(official->k) r where r->>'employeeId' not like 'aaaaaaaa%')
       or exists(select from jsonb_array_elements(preview->k) r where r->>'employeeId' not like '46962e9c%') then
      raise exception 'Payroll scope mismatch on %',k;
    end if;
  end loop;
  insert into private.payroll_export_rows select id from public.employees where employee_number='OTHER';
  begin
    insert into private.payroll_export_rows select employee_id from private.training_accounts;
    raise exception 'Training export permitted';
  exception when check_violation then null; end;
end $verify$;
rollback;
