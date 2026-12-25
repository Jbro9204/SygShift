begin;

set local lock_timeout = '3s';
set local statement_timeout = '30s';

-- A manual pair is one unit. Approved originals and correction history remain
-- immutable. A rejected pair no longer reserves the interval. The director of
-- the two corrections is the checked RPC, never a client-supplied switch.
create table private.timekeeping_pair_voids (
  manual_entry_id uuid primary key references public.manual_time_entries(id) on delete restrict,
  actor_id uuid not null references public.employees(id) on delete restrict,
  reason text not null check (length(btrim(reason)) between 10 and 1000),
  voided_at timestamptz not null default clock_timestamp(),
  transaction_id xid8 not null default pg_current_xact_id()
);
alter table private.timekeeping_pair_voids enable row level security;
revoke all on private.timekeeping_pair_voids from public, anon, authenticated, service_role;

do $pair_guard$
declare
  guard text := pg_get_functiondef('private.timecard_guard_amendment()'::regprocedure);
  anchor text := '    if new.voided or new.replacement_kind is not null or not exists (';
  rule text := $rule$
    if new.voided and new.approved_at is not null and exists (
      select 1 from public.manual_time_entries pair
      join private.timekeeping_pair_voids v on v.manual_entry_id = pair.id
      where pair.employee_id = punch.employee_id
        and punch.event_id in (pair.clock_in_event_id, pair.clock_out_event_id)
        and pair.approval_status = 'rejected'
        and v.transaction_id = pg_current_xact_id()
        and v.actor_id = new.approved_by and v.actor_id = private.current_employee_id()
    ) then return new; end if;
$rule$;
begin
  if cardinality(string_to_array(guard,anchor)) <> 2 then
    raise exception 'Unexpected manual pair guard. Review the installed definition.';
  end if;
  execute replace(guard,anchor,rule || anchor);
end
$pair_guard$;

create function public.void_manual_time_entry_checked(
  target_manual_entry_id uuid, expected_clock_in_at timestamptz, expected_clock_out_at timestamptz,
  expected_last_edited_at timestamptz, target_reason text
) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare
  actor uuid := private.timekeeping_require_permission('time.manual_entry.edit');
  entry public.manual_time_entries;
  clean_reason text := btrim(coalesce(target_reason,''));
  before_values jsonb;
begin
  if actor is null or public.has_mfa() is not true or public.has_effective_permission('time.manual_entry.edit') is not true then
    raise insufficient_privilege using message = 'Verified manual time editing access is required.';
  end if;
  if length(clean_reason) not between 10 and 1000 then
    raise check_violation using message = 'Explain why this entry should be voided in 10 to 1,000 characters.';
  end if;
  select * into entry from public.manual_time_entries where id = target_manual_entry_id for update;
  if not found or entry.approval_status <> 'approved'
     or (entry.clock_in_at,entry.clock_out_at,entry.last_edited_at)
       is distinct from (expected_clock_in_at,expected_clock_out_at,expected_last_edited_at) then
    raise check_violation using message = 'This manual entry changed. Close this window and reopen the updated entry before saving.';
  end if;
  if actor = entry.employee_id then
    raise insufficient_privilege using message = 'Another authorized reviewer must void your own time.';
  end if;
  perform private.timecard_write_lock(entry.employee_id);
  perform pg_advisory_xact_lock(hashtext('manual-time-entry:' || entry.employee_id::text));
  perform private.timecard_require_unlocked(entry.employee_id,entry.clock_in_event_id,entry.shift_id,entry.clock_in_at,entry.clock_out_at);
  perform private.timecard_require_unlocked(entry.employee_id,entry.clock_out_event_id,entry.shift_id,entry.clock_in_at,entry.clock_out_at);
  if not exists (
    select 1 from private.timekeeping_effective_event_projection i
    join private.timekeeping_effective_event_projection o on o.event_id = entry.clock_out_event_id
    where i.event_id = entry.clock_in_event_id and not i.voided and not o.voided
      and i.employee_id = entry.employee_id and o.employee_id = entry.employee_id
      and i.effective_kind = 'clock_in' and o.effective_kind = 'clock_out'
      and i.effective_at = entry.clock_in_at and o.effective_at = entry.clock_out_at
      and i.manual_entry_id = entry.id and o.manual_entry_id = entry.id
      and not i.pending_correction and not o.pending_correction
  ) then
    raise check_violation using message = 'The punches changed or a correction is pending. Review both punches before voiding.';
  end if;
  before_values := to_jsonb(entry);
  insert into private.timekeeping_pair_voids (manual_entry_id,actor_id,reason) values(entry.id,actor,clean_reason);
  update public.manual_time_entries set approval_status='rejected',last_edited_by=actor,last_edited_at=clock_timestamp()
    where id=entry.id returning * into entry;
  insert into public.time_event_corrections(time_event_id,voided,reason,requested_by,approved_by,approved_at,decision_note)
    values (entry.clock_in_event_id,true,clean_reason,actor,actor,clock_timestamp(),'Manual pair voided.'),
           (entry.clock_out_event_id,true,clean_reason,actor,actor,clock_timestamp(),'Manual pair voided.');
  if (select count(*) from private.timekeeping_effective_event_projection p
      where p.event_id in (entry.clock_in_event_id,entry.clock_out_event_id) and p.voided) <> 2 then
    raise check_violation using message = 'Both punches must be voided together. Nothing was saved.';
  end if;
  insert into public.manual_time_entry_history(manual_entry_id,action,before_values,after_values,reason,actor_id)
    values(entry.id,'rejected',before_values,to_jsonb(entry) || '{"voided":true}'::jsonb,clean_reason,actor);
  return jsonb_build_object('id',entry.id,'voided',true);
end
$$;
revoke all on function public.void_manual_time_entry_checked(uuid,timestamptz,timestamptz,timestamptz,text)
  from public, anon, service_role;
grant execute on function public.void_manual_time_entry_checked(uuid,timestamptz,timestamptz,timestamptz,text)
  to authenticated;

-- Existing workflows share this table, including shift-time editing and
-- request approvals. A rejection of a prior future pair remains possible.
create function private.validate_manual_time_window()
returns trigger language plpgsql security invoker set search_path='' as $$
begin
  if tg_op = 'UPDATE' and old.approval_status = 'rejected' then
    raise check_violation using message = 'A voided entry cannot be edited. Review the timecard before adding time.';
  end if;
  if new.approval_status <> 'rejected' and new.clock_out_at > clock_timestamp() + interval '15 minutes' then
    raise check_violation using message = 'Manual time cannot be more than 15 minutes ahead of server time.';
  end if;
  return new;
end
$$;
revoke all on function private.validate_manual_time_window() from public,anon,authenticated,service_role;
create trigger validate_manual_time_window before insert or update on public.manual_time_entries
  for each row execute function private.validate_manual_time_window();
notify pgrst, 'reload schema';
commit;
