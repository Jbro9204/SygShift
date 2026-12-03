-- Minimal synthetic contracts; the runner loads the canonical removal, directory,
-- permission wrappers and new restore migration around this fixture.
create role anon;
create role authenticated;
create role service_role;
create schema private;
create schema auth;
create type public.employee_status as enum ('active', 'inactive', 'leave', 'onboarding', 'separated');
create table public.employees (
  id uuid primary key,
  username text not null unique,
  first_name text not null,
  last_name text not null,
  role text not null,
  status public.employee_status not null,
  separated_on date
);
create table private.employee_accounts (employee_id uuid primary key references public.employees(id),
  disabled_at timestamptz, disabled_by uuid, disabled_reason text, credentials_marker text not null);
create table private.trusted_devices (employee_id uuid not null, revoked_at timestamptz, revoked_by uuid, device_marker text not null);
create table public.employee_access_roles (employee_id uuid not null, role text not null);
create table public.employee_permission_overrides (employee_id uuid not null, permission text not null);
create table public.shift_assignments (employee_id uuid not null, shift_marker text not null);
create table public.time_events (employee_id uuid not null, punch_marker text not null);
create table public.employee_credentials (employee_id uuid not null, licensing_marker text not null);
create table private.payroll_export_rows (employee_id uuid not null, payroll_marker text not null);
create table private.audit_events (id bigint generated always as identity primary key,
  occurred_at timestamptz not null default clock_timestamp(), auth_user_id uuid, employee_id uuid,
  request_id text, schema_name text not null, table_name text not null, operation text not null,
  row_id text, old_record jsonb, new_record jsonb);

create function private.fixture_id(n integer) returns uuid language sql immutable
as $$ select ('50000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
create function private.current_employee_id() returns uuid language sql stable
as $$ select nullif(current_setting('fixture.actor', true), '')::uuid $$;
create function auth.uid() returns uuid language sql stable as $$ select private.current_employee_id() $$;
create function public.has_mfa() returns boolean language sql stable
as $$ select coalesce(nullif(current_setting('fixture.mfa', true), '')::boolean, false) $$;
create function public.get_effective_permissions() returns text[] language sql stable as $$
  select case private.current_employee_id()
    when private.fixture_id(1) then array['admin.users.view','sites.manage'] ||
      case when public.has_mfa() then array['admin.users.delete','admin.roles.manage'] else array[]::text[] end
    when private.fixture_id(2) then array['admin.users.view']
    when private.fixture_id(3) then array['admin.users.view','admin.users.delete']
    when private.fixture_id(4) then array['admin.users.view','admin.roles.manage']
    else array[]::text[] end
$$;
create function public.has_any_effective_permission(required_permissions text[]) returns boolean language sql stable
as $$ select required_permissions && public.get_effective_permissions() $$;
create function private.active_admin_account_count() returns integer language sql stable as $$ select 2 $$;
create function private.admin_user_record(target_employee_id uuid) returns jsonb language sql stable as $$
  select jsonb_build_object('id', e.id, 'displayName', concat_ws(' ',e.first_name,e.last_name),
    'username',e.username,'status',e.status,'role',e.role)
  from public.employees e where e.id=target_employee_id
$$;
create function private.fixture_check(assertion boolean, explanation text) returns void language plpgsql as $$
begin
  if assertion is distinct from true then raise exception '%', explanation; end if;
  perform set_config('fixture.passed', (coalesce(nullif(current_setting('fixture.passed',true),'')::integer,0)+1)::text, true);
end
$$;
create function private.fixture_preserved_state() returns jsonb language sql stable as $$
  select jsonb_build_object(
    'employees',(select jsonb_agg(e order by id) from public.employees e),
    'accounts',(select jsonb_agg(a order by employee_id) from private.employee_accounts a),
    'devices',(select jsonb_agg(t order by employee_id,device_marker) from private.trusted_devices t),
    'roles',(select jsonb_agg(r order by employee_id,role) from public.employee_access_roles r),
    'overrides',(select jsonb_agg(o order by employee_id,permission) from public.employee_permission_overrides o),
    'shifts',(select jsonb_agg(s order by employee_id,shift_marker) from public.shift_assignments s),
    'punches',(select jsonb_agg(p order by employee_id,punch_marker) from public.time_events p),
    'licensing',(select jsonb_agg(c order by employee_id,licensing_marker) from public.employee_credentials c),
    'payroll',(select jsonb_agg(p order by employee_id,payroll_marker) from private.payroll_export_rows p)
  )
$$;

-- Fixture subsection

insert into public.employees
select private.fixture_id(n), 'synthetic'||n, 'Fixture', 'Identity '||n,
  case when n=1 then 'admin' else 'guard' end,
  case when n<10 then 'active'::public.employee_status else 'separated'::public.employee_status end,
  case when n>=10 then date '2026-05-02' end
from unnest(array[1,2,3,4,10,11,12,13,14,15,17,18,19]) n;
insert into private.employee_accounts
select id, '2026-05-02Z', null, 'Existing separation', 'synthetic credential marker'
from public.employees where status='separated' and id<>private.fixture_id(18);
insert into private.trusted_devices values (private.fixture_id(10),'2026-05-02Z',null,'revoked');
insert into public.employee_access_roles values (private.fixture_id(10),'old role'),(private.fixture_id(2),'unrelated role');
insert into public.employee_permission_overrides values (private.fixture_id(10),'old override'),(private.fixture_id(2),'unrelated override');
insert into public.shift_assignments values (private.fixture_id(10),'historical shift');
insert into public.time_events values (private.fixture_id(10),'historical punch');
insert into public.employee_credentials values (private.fixture_id(10),'historical credential');
insert into private.payroll_export_rows values (private.fixture_id(10),'locked payroll');

select set_config('fixture.actor',private.fixture_id(1)::text,true), set_config('fixture.mfa','true',true);
create temp table fixture_events (employee_number integer primary key, deleted_id uuid not null);
insert into fixture_events
select n, (public.admin_remove_separated_employee(private.fixture_id(n),'synthetic'||n,'Synthetic removal') ->>'deletedId')::uuid
from unnest(array[10,11,12,13,14,15,17,18,19]) n;

update private.recently_deleted_records set expires_at=clock_timestamp()-interval '1 second'
where id=(select deleted_id from fixture_events where employee_number=11);
update private.recently_deleted_records set metadata=metadata-'removalMode'
where id=(select deleted_id from fixture_events where employee_number=12);
insert into private.recently_deleted_records(id, record_type, record_id, display_name, metadata, deleted_by, deleted_at, expires_at)
select private.fixture_id(130), record_type, record_id, display_name, metadata, deleted_by, deleted_at, expires_at
from private.recently_deleted_records where id=(select deleted_id from fixture_events where employee_number=13);
update private.employee_accounts set disabled_at=null where employee_id=private.fixture_id(14);
update private.recently_deleted_records set metadata = metadata || '{"extra":"not in tombstone"}'
where id=(select deleted_id from fixture_events where employee_number=15);
update public.employees set status='onboarding' where id=private.fixture_id(17);
update private.recently_deleted_records set deleted_at=clock_timestamp()+interval '1 second'
where id=(select deleted_id from fixture_events where employee_number=19);
insert into private.recently_deleted_records(id,record_type,record_id,display_name,metadata,deleted_by) values
  (private.fixture_id(160),'employee',private.fixture_id(16),'Legacy deleted identity','{}',private.fixture_id(1)),
  (private.fixture_id(101),'site',private.fixture_id(10),'Synthetic site','{"source":"site only"}',private.fixture_id(1)),
  (private.fixture_id(102),'post',private.fixture_id(10),'Synthetic post','{"source":"post only"}',private.fixture_id(1));
create temp table fixture_list_before as
select public.get_recently_deleted_records('site') site, public.get_recently_deleted_records('post') post;

-- Fixture subsection

create function private.fixture_reject_restore(event_id uuid, subject_id uuid, expected_state text,
  reason text default 'Synthetic restore reason', caller_role text default 'authenticated')
returns void language plpgsql as $$
begin
  begin
    execute format('set local role %I', caller_role);
    perform public.admin_restore_removed_employee(event_id,subject_id,reason);
    raise exception 'Expected restore refusal did not occur';
  exception when others then
    if sqlstate <> expected_state then raise; end if;
  end;
  perform private.fixture_check(true,'Expected rejection');
end
$$;

do $fixture$
declare
  actor uuid := private.fixture_id(1);
  employee uuid := private.fixture_id(10);
  recent uuid := (select deleted_id from fixture_events where employee_number=10);
  recent_again uuid;
  value jsonb;
  admin_list jsonb;
  starting_state jsonb := private.fixture_preserved_state();
  starting_events jsonb := (select jsonb_agg(d order by id) from private.recently_deleted_records d);
  starting_tombstones jsonb := (select jsonb_agg(t order by employee_id) from private.removed_employee_records t);
  other record;
  update_refused boolean := false;
  delete_refused boolean := false;
  source_delete_refused boolean := false;
begin
  perform private.fixture_check(has_function_privilege('authenticated','public.admin_restore_removed_employee(uuid,uuid,text)','EXECUTE'), 'Authenticated role can call the checked wrapper');
  perform private.fixture_check(not has_function_privilege('anon','public.admin_restore_removed_employee(uuid,uuid,text)','EXECUTE'), 'Anonymous caller cannot execute restore');
  perform private.fixture_check(not has_function_privilege('authenticated','private.employee_record_restore_available(uuid)','EXECUTE'), 'Browser role cannot call the internal matcher');
  perform private.fixture_check(not has_table_privilege('authenticated','private.employee_record_restorations','SELECT,INSERT,UPDATE,DELETE'), 'Browser role has no access to receipt table');
  perform private.fixture_check((select relrowsecurity from pg_class where oid='private.employee_record_restorations'::regclass), 'Receipt table has RLS');
  perform set_config('fixture.actor',actor::text,true);
  perform set_config('fixture.mfa','true',true);
  execute 'set local role authenticated';
  admin_list := public.get_recently_deleted_records('employee');
  execute 'reset role';
  perform private.fixture_check((select count(*)=2 from jsonb_array_elements(admin_list) item where item->'canRestoreRecord'='true'), 'Only the current paired records expose Restore');
  perform private.fixture_check(exists(select 1 from jsonb_array_elements(admin_list) item where item->>'id'=recent::text and item->'canRestoreRecord'='true'), 'Exact recent eligible record has a visible Restore action');
  perform private.fixture_check(not exists(select 1 from jsonb_array_elements(admin_list) item where item->>'id'=(select deleted_id::text from fixture_events where employee_number=11)), 'Expired employee event remains absent from the list');
  perform private.fixture_check(exists(select 1 from jsonb_array_elements(admin_list) item where item->>'id'=private.fixture_id(160)::text and item->'canRestoreRecord'='false'), 'Legacy hard deletion is visible for review only');
  perform private.fixture_check(public.get_recently_deleted_records('site')=(select site from fixture_list_before), 'Canonical site deletion payload unchanged');
  perform private.fixture_check(public.get_recently_deleted_records('post')=(select post from fixture_list_before), 'Canonical post deletion payload unchanged');
  perform private.fixture_check(not exists(select 1 from jsonb_array_elements(public.get_admin_user_directory()->'users') item where item->>'id'=employee::text), 'Removed employee is initially hidden from working lists');

  perform set_config('fixture.mfa','false',true);
  perform private.fixture_reject_restore(recent,employee,'42501');
  perform private.fixture_check(not exists(select 1 from jsonb_array_elements(public.get_recently_deleted_records('employee')) item where item->'canRestoreRecord'='true'), 'Missing verification cannot receive restore eligibility');
  perform set_config('fixture.mfa','true',true);
  perform set_config('fixture.actor',private.fixture_id(2)::text,true);
  perform private.fixture_reject_restore(recent,employee,'42501');
  value := public.get_recently_deleted_records('employee');
  perform private.fixture_check(jsonb_array_length(value)=jsonb_array_length(admin_list), 'Existing read-only visibility stays in place');
  perform private.fixture_check(not exists(select 1 from jsonb_array_elements(value) item where item->'canRestoreRecord'='true'), 'Authorized read-only delegate sees no Restore actions');
  perform set_config('fixture.actor',private.fixture_id(3)::text,true);
  perform private.fixture_reject_restore(recent,employee,'42501');
  perform set_config('fixture.actor',private.fixture_id(4)::text,true);
  perform private.fixture_reject_restore(recent,employee,'42501');
  perform set_config('fixture.actor',actor::text,true);
  perform private.fixture_reject_restore(recent,employee,'42501','Synthetic authorization failure','anon');
  perform private.fixture_reject_restore(recent,employee,'23514','short');
  perform private.fixture_reject_restore(recent,private.fixture_id(18),'P0002');
  perform private.fixture_reject_restore(private.fixture_id(101),employee,'P0002');
  perform private.fixture_reject_restore(private.fixture_id(102),employee,'P0002');
  perform private.fixture_reject_restore(private.fixture_id(160),private.fixture_id(16),'P0002');
  for other in select * from fixture_events where employee_number in (11,12,13,14,15,17,19) loop
    perform private.fixture_reject_restore(other.deleted_id,private.fixture_id(other.employee_number),
      case when other.employee_number in (11,17) then 'P0002' else '23514' end);
  end loop;
  perform private.fixture_check(private.fixture_preserved_state()=starting_state, 'Refusals do not touch identity, login or history');
  perform private.fixture_check((select jsonb_agg(d order by id) from private.recently_deleted_records d)=starting_events, 'Refusals leave history records intact');
  perform private.fixture_check((select jsonb_agg(t order by employee_id) from private.removed_employee_records t)=starting_tombstones, 'Invalid requests never change removal markers');
  perform private.fixture_check(not exists(select 1 from private.employee_record_restorations), 'Invalid requests leave no receipts');

  execute 'set local role authenticated';
  value := public.admin_restore_removed_employee(recent,employee,'  Synthetic valid restoration  ');
  execute 'reset role';
  perform private.fixture_check(value = jsonb_build_object('deletedId', recent,'employeeId',employee,
    'displayName','Fixture Identity 10','status','separated','accountAccess','unchanged','restorationMode','record_only','alreadyRestored',false), 'Public result confirms the exact record-only restore');
  perform private.fixture_check((select status='separated' and separated_on=date '2026-05-02' from public.employees where id=employee), 'Same employee remains separated with original date');
  perform private.fixture_check(private.fixture_preserved_state()=starting_state, 'Employee, account security, roles, devices, payroll, shift, clock and licensing history remain unchanged');
  perform private.fixture_check(not exists(select 1 from private.removed_employee_records where employee_id=employee), 'Only visibility tombstone is removed');
  perform private.fixture_check((select jsonb_agg(d order by id) from private.recently_deleted_records d)=starting_events, 'Deletion review events and snapshots remain intact');
  perform private.fixture_check((select count(*)=1 from private.employee_record_restorations where deleted_record_id=recent and employee_id=employee and restored_by=actor and reason='Synthetic valid restoration'), 'Exact restore receipt retains actor, target, event, and reason');
  begin
    update private.employee_record_restorations set reason='Attempted history rewrite' where deleted_record_id=recent;
  exception when raise_exception then
    if sqlerrm <> 'employee_record_restorations is append-only.' then raise; end if;
    update_refused := true;
  end;
  begin
    delete from private.employee_record_restorations where deleted_record_id=recent;
  exception when raise_exception then
    if sqlerrm <> 'employee_record_restorations is append-only.' then raise; end if;
    delete_refused := true;
  end;
  begin
    delete from private.recently_deleted_records where id=recent;
  exception when foreign_key_violation or restrict_violation then source_delete_refused := true;
  end;
  perform private.fixture_check(update_refused,'Canonical audit trigger prevents rewriting an old receipt');
  perform private.fixture_check(delete_refused,'Canonical audit trigger prevents deleting an old receipt');
  perform private.fixture_check(source_delete_refused,'Retained receipt references and protects the original deletion event');
  perform private.fixture_check(exists(select 1 from jsonb_array_elements(public.get_admin_user_directory()->'users') item where item->>'id'=employee::text and item->>'status'='separated'), 'Same separated identity returns to the canonical directory');
  perform private.fixture_check(not exists(select 1 from jsonb_array_elements(public.get_recently_deleted_records('employee')) item where item->>'id'=recent::text), 'Restored event no longer presents as a current removal');

  execute 'set local role authenticated';
  value := public.admin_restore_removed_employee(recent,employee,'Synthetic same action retry');
  execute 'reset role';
  perform private.fixture_check(value->'alreadyRestored'='true', 'Same exact event retry returns already restored');
  perform private.fixture_check((select count(*)=1 from private.employee_record_restorations), 'An exact retry cannot double-write the receipt');

  recent_again := (public.admin_remove_separated_employee(employee,'synthetic10','Synthetic removal')->>'deletedId')::uuid;
  perform private.fixture_reject_restore(recent,employee,'23514');
  perform private.fixture_check(exists(select 1 from private.removed_employee_records where employee_id=employee), 'Prior receipt does not remove a newer tombstone');
  perform private.fixture_check(exists(select 1 from jsonb_array_elements(public.get_recently_deleted_records('employee')) item where item->>'id'=recent_again::text and item->'canRestoreRecord'='true'), 'The newly removed employee can restore only the new event');
  value := public.admin_restore_removed_employee(recent_again,employee,'Synthetic restore newer event');
  perform private.fixture_check(value->'alreadyRestored'='false' and (select count(*)=2 from private.employee_record_restorations), 'A new removal has its own independent receipt');
  perform private.fixture_check(private.fixture_preserved_state()=starting_state, 'Restoring the second removal still cannot change any protected state');

  value := public.admin_restore_removed_employee((select deleted_id from fixture_events where employee_number=18),private.fixture_id(18),'Synthetic no-login restoration');
  perform private.fixture_check(value->>'accountAccess'='unchanged' and not exists(select 1 from private.employee_accounts where employee_id=private.fixture_id(18)), 'Restoring a record without an account never creates one');
end;
$fixture$;

select jsonb_build_object('checks',current_setting('fixture.passed')::integer);
