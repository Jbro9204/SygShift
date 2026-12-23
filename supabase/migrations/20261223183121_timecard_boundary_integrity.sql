begin;

set local lock_timeout = '3s';
set local statement_timeout = '30s';

-- Preserve the existing permission, payroll, confirmation and history code.
-- Inside the same transaction, stage the fully validated pair before applying
-- both amendments. This lets the trigger distinguish a legitimate paired edit
-- from a correction to just one endpoint without a client-controlled flag.
do $boundary$
declare
  editor text := pg_get_functiondef('public.edit_manual_time_entry(uuid,timestamptz,timestamptz,uuid,uuid,text,text,boolean)'::regprocedure);
  guard text := pg_get_functiondef('private.timecard_guard_amendment()'::regprocedure);
  amend text := '  insert into public.time_event_corrections (';
  stage text := '  update public.manual_time_entries';
  history text := '  insert into public.manual_time_entry_history (';
  anchor text := '  if not new.voided and linked_shift is not null and not exists (';
  part text;
  checks text := $checks$
  if exists (
    select 1 from public.manual_time_entries m
    where m.employee_id = punch.employee_id
      and punch.event_id in (m.clock_in_event_id, m.clock_out_event_id)
  ) then
    if new.voided or new.replacement_kind is not null or not exists (
      select 1 from public.manual_time_entries m
      where m.employee_id = punch.employee_id and (
        (punch.event_id = m.clock_in_event_id and proposed_kind = 'clock_in' and proposed_time = m.clock_in_at)
        or (punch.event_id = m.clock_out_event_id and proposed_kind = 'clock_out' and proposed_time = m.clock_out_at)
      )
    ) then
      raise check_violation using message = 'This punch belongs to a manual pair. Edit both times in Manual entries instead.';
    end if;
    -- The pair passed the complete interval check, and both payroll windows
    -- were checked. Never compare a new endpoint to the other old endpoint.
    return new;
  end if;

  -- An edit can leapfrog a complete session at a different assignment. The
  -- nearest neighbor of the resulting time alone cannot detect that. An
  -- adjacent shift may start at this clock-out or end at this clock-in.
  if not new.voided and proposed_kind = punch.effective_kind and exists (
    select 1 from private.timekeeping_effective_event_projection p
    where p.employee_id = punch.employee_id and not p.voided
      and p.event_id <> punch.event_id
      and p.effective_at between least(proposed_time,punch.effective_at) and greatest(proposed_time,punch.effective_at)
      and ((proposed_kind = 'clock_out' and p.effective_kind = 'clock_in'
              and proposed_time > punch.effective_at and p.effective_at < proposed_time)
        or (proposed_kind = 'clock_in' and p.effective_kind = 'clock_out'
              and proposed_time < punch.effective_at and p.effective_at > proposed_time))
  ) then
    raise check_violation using message = 'This change would overlap another shift. Review both times before saving.';
  end if;
$checks$;
begin
  foreach part in array array[amend,stage,history] loop
    if cardinality(string_to_array(editor,part)) <> 2 then raise exception 'Unexpected manual entry definition'; end if;
  end loop;
  if not (strpos(editor,amend) < strpos(editor,stage) and strpos(editor,stage) < strpos(editor,history))
    or strpos(editor,'perform private.timecard_check_punch(') = 0
    or cardinality(string_to_array(guard,anchor)) <> 2 then
    raise exception 'Unexpected timecard function shape';
  end if;
  execute substr(editor,1,strpos(editor,amend)-1)
    || substr(editor,strpos(editor,stage),strpos(editor,history)-strpos(editor,stage))
    || substr(editor,strpos(editor,amend),strpos(editor,stage)-strpos(editor,amend))
    || substr(editor,strpos(editor,history));
  execute replace(guard,anchor,checks || anchor);
end
$boundary$;

-- Keep existing clients compatible; this checked entry point requires the
-- exact snapshot seen by the reviewer, including note-only edits.
create function public.edit_manual_time_entry_checked(
  target_manual_entry_id uuid, target_clock_in_at timestamptz, target_clock_out_at timestamptz,
  target_post_id uuid, target_shift_id uuid, target_reason text, target_notes text, target_confirm_warnings boolean,
  expected_clock_in_at timestamptz, expected_clock_out_at timestamptz, expected_last_edited_at timestamptz
) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare
  entry public.manual_time_entries;
begin
  perform private.timekeeping_require_permission('time.manual_entry.edit');
  select * into entry from public.manual_time_entries where id = target_manual_entry_id for update;
  if not found or (entry.clock_in_at,entry.clock_out_at,entry.last_edited_at)
      is distinct from (expected_clock_in_at,expected_clock_out_at,expected_last_edited_at) then
    raise check_violation using message = 'This manual entry changed. Close this window and reopen the updated entry before saving.';
  end if;
  return public.edit_manual_time_entry(target_manual_entry_id,target_clock_in_at,target_clock_out_at,
    target_post_id,target_shift_id,target_reason,target_notes,target_confirm_warnings);
end
$$;
revoke all on function public.edit_manual_time_entry_checked(uuid,timestamptz,timestamptz,uuid,uuid,text,text,boolean,timestamptz,timestamptz,timestamptz)
  from public,anon,service_role;
grant execute on function public.edit_manual_time_entry_checked(uuid,timestamptz,timestamptz,uuid,uuid,text,text,boolean,timestamptz,timestamptz,timestamptz)
  to authenticated;

notify pgrst, 'reload schema';
commit;
