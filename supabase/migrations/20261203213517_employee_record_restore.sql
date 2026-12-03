begin;

create table private.employee_record_restorations (
  deleted_record_id uuid primary key references private.recently_deleted_records(id) on delete restrict,
  employee_id uuid not null references public.employees(id) on delete restrict,
  restored_by uuid not null references public.employees(id) on delete restrict,
  restored_at timestamptz not null default clock_timestamp(),
  reason text not null check (char_length(btrim(reason)) between 8 and 500)
);
alter table private.employee_record_restorations enable row level security;
revoke all on table private.employee_record_restorations from public, anon, authenticated;
comment on table private.employee_record_restorations is
  'Append-only receipts for restoring directory visibility without changing separation or account state.';
create trigger employee_record_restorations_no_rewrite
before update or delete on private.employee_record_restorations
for each row execute function private.prevent_append_only_change();

create index recently_deleted_employee_record_history_idx
  on private.recently_deleted_records(record_id, deleted_at desc)
  where record_type = 'employee';

-- A preexisting tombstone does not have a deletion-event foreign key. Accept
-- only one current, matching, history-preserving removal produced by an admin.
create function private.employee_record_restore_available(target_deleted_record_id uuid)
returns boolean
language sql
stable
set search_path = ''
as $$
  select exists (
    select 1
    from private.recently_deleted_records d
    join public.employees e on e.id = d.record_id
    join private.removed_employee_records t on t.employee_id = e.id
    where d.id = target_deleted_record_id
      and d.record_type = 'employee'
      and e.status = 'separated'
      and d.expires_at > statement_timestamp()
      and d.deleted_by is not null
      and not exists (
        select 1 from private.employee_accounts a
        where a.employee_id = e.id and a.disabled_at is null
      )
      and d.deleted_by = t.removed_by
      and d.metadata->>'removalMode' = 'history_preserving'
      and d.metadata->>'removalReason' = t.reason
      and (d.metadata - array['removalMode', 'removalReason']) = t.snapshot
      and d.deleted_at <= t.removed_at
      and not exists (
        select 1 from private.employee_record_restorations r where r.deleted_record_id = d.id
      )
      and not exists (
        select 1
        from private.recently_deleted_records other
        where other.record_type = 'employee' and other.record_id = e.id and other.id <> d.id
          and (
            other.deleted_at >= d.deleted_at
            or (
              other.deleted_by = t.removed_by
              and other.metadata = d.metadata
              and not exists (
                select 1 from private.employee_record_restorations prior where prior.deleted_record_id = other.id
              )
            )
          )
      )
  );
$$;
revoke all on function private.employee_record_restore_available(uuid) from public, anon, authenticated;

create function public.admin_restore_removed_employee(
  target_deleted_record_id uuid,
  target_employee_id uuid,
  restore_reason text
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  actor_id uuid;
  deleted_record private.recently_deleted_records%rowtype;
  employee_status public.employee_status;
  has_removal boolean;
  previous_restore boolean;
  clean_reason text := btrim(coalesce(restore_reason, ''));
begin
  if not public.has_mfa() then
    raise insufficient_privilege using message = 'Admin verification is required to restore an employee record.';
  end if;
  actor_id := private.require_user_admin_permission('admin.users.delete', true);
  if target_deleted_record_id is null or target_employee_id is null or target_employee_id = actor_id then
    raise check_violation using message = 'Choose the exact removed employee record.';
  end if;
  if char_length(clean_reason) not between 8 and 500 then
    raise check_violation using message = 'Enter a restoration reason of 8 to 500 characters.';
  end if;

  -- Lock the retained identity before the deletion event and visibility marker.
  -- Rehire also locks the identity; no authorization or account state is written.
  select e.status into employee_status from public.employees e where e.id = target_employee_id for update;
  if not found or employee_status <> 'separated' then
    raise no_data_found using message = 'The original separated employee record is not available to restore.';
  end if;
  select d.* into deleted_record
  from private.recently_deleted_records d
  where d.id = target_deleted_record_id and d.record_id = target_employee_id and d.record_type = 'employee'
  for update;
  if not found or deleted_record.expires_at <= clock_timestamp() then
    raise no_data_found using message = 'This removal event is not available within the 14-day restore window.';
  end if;
  perform 1 from private.removed_employee_records t where t.employee_id = target_employee_id for update;
  has_removal := found;
  perform 1 from private.employee_accounts a where a.employee_id = target_employee_id for share;
  if exists (select 1 from private.employee_accounts a where a.employee_id = target_employee_id and a.disabled_at is null) then
    raise check_violation using message = 'The account state is unexpected. Nothing was restored.';
  end if;

  select exists (
    select 1 from private.employee_record_restorations r
    where r.deleted_record_id = target_deleted_record_id and r.employee_id = target_employee_id
  ) into previous_restore;

  if previous_restore and has_removal then
    raise check_violation using message = 'This removal was already restored and is not the current removal.';
  elsif not previous_restore then
    if not has_removal or deleted_record.expires_at <= clock_timestamp()
      or not private.employee_record_restore_available(target_deleted_record_id) then
      raise check_violation using message = 'This is not the current restorable removal. Nothing was restored.';
    end if;
    insert into private.employee_record_restorations(deleted_record_id, employee_id, restored_by, reason)
      values (target_deleted_record_id, target_employee_id, actor_id, clean_reason);
    delete from private.removed_employee_records t where t.employee_id = target_employee_id;
  end if;

  return jsonb_build_object(
    'deletedId', target_deleted_record_id, 'employeeId', target_employee_id,
    'displayName', deleted_record.display_name, 'status', 'separated',
    'accountAccess', 'unchanged', 'restorationMode', 'record_only', 'alreadyRestored', previous_restore
  );
end;
$$;
revoke all on function public.admin_restore_removed_employee(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.admin_restore_removed_employee(uuid, uuid, text) to authenticated;

create or replace function public.get_recently_deleted_records(target_record_type text default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  requested_type text := nullif(btrim(coalesce(target_record_type, '')), '');
begin
  if requested_type is not null and requested_type not in ('employee', 'site', 'post') then
    raise check_violation using message = 'Recently deleted record type is not supported.';
  end if;

  if requested_type in ('site', 'post') then
    perform private.require_sites_manager();
  else
    perform private.require_any_user_admin_permission(
      array['admin.users.view', 'admin.users.basic', 'admin.users.manage', 'admin.users.separate', 'admin.users.delete'],
      false
    );
  end if;

  return coalesce((
    select jsonb_agg(
      jsonb_build_object(
        'id', deleted.id,
        'recordType', deleted.record_type,
        'recordId', deleted.record_id,
        'displayName', deleted.display_name,
        'metadata', deleted.metadata,
        'deletedBy', deleted.deleted_by,
        'deletedAt', deleted.deleted_at,
        'expiresAt', deleted.expires_at
      ) || case when deleted.record_type = 'employee' then
        jsonb_build_object('canRestoreRecord', case
          when public.has_mfa()
            and public.has_effective_permission('admin.users.delete')
            and public.has_effective_permission('admin.roles.manage')
          then private.employee_record_restore_available(deleted.id)
          else false end)
      else '{}'::jsonb end
      order by deleted.deleted_at desc)
    from private.recently_deleted_records deleted
    where deleted.expires_at > clock_timestamp()
      and (requested_type is null or deleted.record_type = requested_type)
      and not exists (
        select 1 from private.employee_record_restorations r where r.deleted_record_id = deleted.id
      )
  ), '[]'::jsonb);
end
$$;
revoke all on function public.get_recently_deleted_records(text) from public, anon;
grant execute on function public.get_recently_deleted_records(text) to authenticated;

commit;
