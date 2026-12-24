begin;

-- A protected registry, not a name filter. Normal HR edits cannot opt someone
-- out of pay. Enrollment is explicit, reviewed and bound to the employee UUID.
create table private.training_accounts (
  employee_id uuid primary key references public.employees(id) on delete restrict,
  registered_at timestamptz not null default now(),
  purpose text not null check (length(btrim(purpose))>0)
);
alter table private.training_accounts enable row level security;
revoke all on private.training_accounts from public, anon, authenticated;
insert into private.training_accounts(employee_id,purpose)
select id,'Dedicated non-working acceptance account'
from public.employees
where employee_number='SYG-1104' and lower(username)='tmctester'
  and lower(first_name)='test' and lower(last_name)='mctester'
  and left(id::text,8)='46962e9c';
do $check$
begin
  if exists(select from public.employees where employee_number='SYG-1104')
     and (select count(*) from private.training_accounts)<>1 then
    raise exception 'Test identity mismatch; review before applying';
  end if;
end $check$;

create function private.payroll_account_scope(items jsonb, training_only boolean)
returns jsonb language sql stable security invoker set search_path='' as $$
  select coalesce(jsonb_agg(e.value order by e.n),'[]'::jsonb)
  from jsonb_array_elements(items) with ordinality e(value,n)
  left join private.training_accounts t on t.employee_id=(e.value->>'employeeId')::uuid
  where (t.employee_id is not null)=training_only
$$;
revoke all on function private.payroll_account_scope(jsonb,boolean) from public,anon,authenticated;

-- Both previews run the SAME installed calculation. Partition the input before
-- workweek allocation, category totals, reconciliation and lock eligibility.
-- Reject schema drift instead of silently applying only part of this patch.
do $install$
declare
  calc text := (select prosrc from pg_proc where oid='public.get_timekeeping_review(date,date)'::regprocedure);
  rows_marker text := 'from jsonb_array_elements(combined_rows) with ordinality as source(row_value, row_number);';
  summary_marker text := ') history;';
begin
  if array_length(string_to_array(calc, rows_marker),1)<>2
     or array_length(string_to_array(calc,summary_marker),1)<>2 then
    raise exception 'Unrecognized payroll review boundaries';
  end if;
  calc := replace(calc,rows_marker,
    'from jsonb_array_elements(private.payroll_account_scope(combined_rows,training_only)) with ordinality as source(row_value, row_number);');
  calc := replace(calc,summary_marker,summary_marker || $scope$
  pending_corrections := private.payroll_account_scope(pending_corrections,training_only);
  exception_history := private.payroll_account_scope(exception_history,training_only);
  $scope$);
  execute format('create function private.account_payroll_review(target_from_date date,target_through_date date,training_only boolean)
    returns jsonb language plpgsql volatile security invoker set search_path = '''' as %L',calc);
end $install$;
revoke all on function private.account_payroll_review(date,date,boolean) from public,anon,authenticated;

create or replace function public.get_timekeeping_review(target_from_date date,target_through_date date)
returns jsonb language plpgsql volatile security definer set search_path='' as $$
begin
  return private.account_payroll_review(target_from_date,target_through_date,false);
end;
$$;
revoke all on function public.get_timekeeping_review(date,date) from public,anon;
grant execute on function public.get_timekeeping_review(date,date) to authenticated;

create function public.preview_training_payroll(target_from_date date,target_through_date date)
returns jsonb language plpgsql volatile security definer set search_path='' as $$
begin
  if public.has_mfa() is not true or public.has_effective_permission('time.export_payroll') is not true then
    raise insufficient_privilege using message='Payroll review access and verification required.';
  end if;
  return private.enrich_timekeeping_review_work_types(
    private.account_payroll_review(target_from_date,target_through_date,true)
  );
end;
$$;
revoke all on function public.preview_training_payroll(date,date) from public,anon;
grant execute on function public.preview_training_payroll(date,date) to authenticated;

-- A final independent backstop also covers any future batch writer.
create function private.require_operational_payroll_row() returns trigger
language plpgsql security invoker set search_path='' as $$
begin
  if exists(select from private.training_accounts where employee_id=new.employee_id) then
    raise check_violation using message='Training time cannot be added to an official payroll export.';
  end if;
  return new;
end;
$$;
revoke all on function private.require_operational_payroll_row() from public,anon,authenticated;
create trigger operational_payroll_rows_only before insert or update of employee_id on private.payroll_export_rows
for each row execute function private.require_operational_payroll_row();
commit;
