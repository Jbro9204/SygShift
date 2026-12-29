begin;
set local lock_timeout = '5s';
set local statement_timeout = '30s';

-- The original create_board check is before the INSERT. Serialize all entries
-- into the same creator's active set, including restores by another manager.
-- The invoker is the existing table writer; this trigger grants no access.
create function private.enforce_sygtasks_active_board_capacity()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' then
    if old.archived_at is null and old.created_by = new.created_by then return new; end if;
  end if;
  -- The count must see the last writer's commit after obtaining the lock.
  -- A transaction-wide snapshot cannot safely perform that recheck.
  if current_setting('transaction_isolation') not in ('read committed', 'read uncommitted') then
    raise check_violation using message = 'Board capacity requires a current read.';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(concat('sygtasks:capacity:', new.created_by), 0));
  if (select count(*) from private.sygtasks_boards b
      where b.created_by = new.created_by and b.archived_at is null) >= 250 then
    raise check_violation using message = 'Archive an unused board before creating or restoring another.';
  end if;
  return new;
end
$$;

revoke all on function private.enforce_sygtasks_active_board_capacity() from public, anon, authenticated, service_role;
create trigger sygtasks_active_board_capacity
before insert or update of archived_at, created_by on private.sygtasks_boards
for each row when (new.archived_at is null)
execute function private.enforce_sygtasks_active_board_capacity();

-- A deliberate restore is not a create, membership change or recurring series
-- restart. Keep the existing immutable activity, audit and request ledgers.
create function public.restore_sygtasks_board(
  target_board_id uuid,
  target_expected_version integer,
  target_archived_at timestamptz,
  target_client_request_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor uuid := private.current_employee_id();
  board private.sygtasks_boards%rowtype;
  previous private.sygtasks_action_requests%rowtype;
  fingerprint text;
  receipt jsonb;
begin
  if actor is null or target_board_id is null
     or not private.sygtasks_has_permission(actor, 'apps.sygshift.access')
     or not (private.sygtasks_has_permission(actor, 'tasks.view')
             or private.sygtasks_has_permission(actor, 'tasks.manage')) then
    raise insufficient_privilege using message = 'Board restoration is not available to this account.';
  end if;
  if target_client_request_id is null or target_expected_version is null
     or target_expected_version < 1 or target_archived_at is null or not isfinite(target_archived_at) then
    raise check_violation using message = 'Refresh the archived board before restoring it.';
  end if;

  -- Use the same actor/request lock as mutate_sygtasks. Check current access
  -- before replaying any receipt, including after role changes and re-archive.
  perform pg_advisory_xact_lock(hashtextextended(concat('sygtasks:', actor, ':', target_client_request_id), 0));
  select b.* into board from private.sygtasks_boards b
  where b.id = target_board_id and private.sygtasks_can_view_board(actor, b.id)
    and ((b.scope = 'personal' and b.owner_employee_id = actor)
         or (b.scope in ('team','company') and private.sygtasks_has_permission(actor, 'tasks.manage')
             and not exists (select from private.training_accounts t where t.employee_id = actor)))
  for update;
  if not found then
    raise insufficient_privilege using message = 'Board restoration is not available to this account.';
  end if;

  fingerprint := md5(jsonb_build_array('restore_board', target_board_id, target_expected_version,
    extract(epoch from target_archived_at))::text);
  select r.* into previous from private.sygtasks_action_requests r
  where r.actor_employee_id = actor and r.client_request_id = target_client_request_id;
  if found then
    if previous.action <> 'restore_board' or previous.request_hash <> fingerprint then
      raise check_violation using message = 'This request identifier has already been used.';
    end if;
    if board.archived_at is not null or board.version <> target_expected_version + 1 then
      raise check_violation using message = 'The board changed after restoration. Refresh the board.';
    end if;
    return previous.response;
  end if;
  if board.version <> target_expected_version or board.archived_at is distinct from target_archived_at then
    raise check_violation using message = 'The archive changed. Refresh before restoring.';
  end if;
  if (select count(*) from private.sygtasks_action_requests r
      where r.actor_employee_id = actor and r.created_at > clock_timestamp() - interval '1 minute') >= 120 then
    raise check_violation using message = 'Please wait a moment before making more task changes.';
  end if;

  update private.sygtasks_boards b
  set archived_at = null, updated_by = actor, updated_at = clock_timestamp(), version = b.version + 1
  where b.id = target_board_id and b.version = target_expected_version and b.archived_at = target_archived_at
  returning * into strict board;
  perform private.sygtasks_record_activity(
    actor, board.id, null, 'board.restored', 'board', board.id,
    jsonb_build_object('previousArchivedAt', target_archived_at,
      'previousVersion', target_expected_version, 'version', board.version),
    target_client_request_id
  );
  receipt := jsonb_build_object('action', 'restore_board', 'boardId', board.id,
    'version', board.version, 'changed', true, 'clientRequestId', target_client_request_id);
  insert into private.sygtasks_action_requests(actor_employee_id,client_request_id,action,request_hash,response)
  values (actor, target_client_request_id, 'restore_board', fingerprint, receipt);
  return receipt;
end
$$;

revoke all on function public.restore_sygtasks_board(uuid,integer,timestamptz,uuid) from public, anon, service_role;
grant execute on function public.restore_sygtasks_board(uuid,integer,timestamptz,uuid) to authenticated;
commit;
