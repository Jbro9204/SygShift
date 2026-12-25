begin;
set local lock_timeout = '2s';
set local statement_timeout = '30s';

-- Only an opening's operational facts and an explicit numeric pay line belong
-- in the personal opportunities feed. Never guess which part of mixed shift
-- notes is safe: imported names, free text and multiline resolutions are private.
-- The scheduler's authoritative notes and all existing records stay intact.
create function private.guard_opening_summary(raw_notes text)
returns text language sql stable strict security invoker set search_path = '' as $$
  select nullif(concat_ws(E'\n',
    case when public.is_actionable_schedule_review_note(raw_notes,null)
      or (raw_notes ~* '(needs supervisor review|import skipped by system guardrail)'
        and raw_notes !~* 'supervisor (reviewed|resolution)'
        and raw_notes !~* '(Imported schedule|Bible source) assignee:')
      then 'Assignment status: needs supervisor review' end,
    (select btrim(line) from regexp_split_to_table(raw_notes,E'[\r\n]+') with ordinality parts(line,n)
      where line ~* '^[[:blank:]]*(pay|rate)[[:blank:]]*[:=-][[:blank:]]*\$?[0-9]{1,4}(\.[0-9]{1,2})?([[:blank:]]*(per[[:blank:]]+|/)?(hourly|hour|hr))?[[:blank:]]*$'
      order by n limit 1)), '')
$$;
revoke all on function private.guard_opening_summary(text) from public, anon, authenticated, service_role;

-- Require ownership of the underlying private record as well as delivery to
-- the signed-in employee. A missing, stale or mismatched source fails closed.
create function private.guard_notice_belongs_to_employee(source_type text, source_id uuid, recipient uuid)
returns boolean language sql stable security invoker set search_path = '' as $$
  select case $1
    when 'corrective_action' then exists (
      select 1 from private.hr_corrective_actions a where a.id = $2 and a.employee_id = $3
    )
    when 'accountability_writeup' then exists (
      select 1 from public.attendance_accountability_events e where e.id = $2 and e.employee_id = $3
    )
    else $1 is not null and $3 is not null
  end
$$;
revoke all on function private.guard_notice_belongs_to_employee(text,uuid,uuid)
  from public, anon, authenticated, service_role;

-- Private read projection shared by the badge, paginated results and live
-- reconnect feed. Filtering precedes counts/limits. Actor and action checks
-- remain in the calling routines; this is not an alternate client endpoint.
create view private.guard_personal_notices with (security_invoker=true) as
select n.id, n.recipient_employee_id, n.priority, n.source_type,
  n.requires_acknowledgement, n.action_required, n.read_at, n.acknowledged_at,
  n.created_at, n.expires_at, n.dismissed_at, n.resolved_at,
  case n.source_type
    when 'corrective_action' then 'Protected employment notice'
    when 'accountability_writeup' then 'Attendance record updated'
    else n.title end as title,
  case n.source_type
    when 'corrective_action' then 'Review your private employment record in My Actions. Acknowledging receipt does not mean agreement.'
    when 'accountability_writeup' then 'Your attendance record was updated. Contact Human Resources if you have questions.'
    else n.body end as body,
  case n.source_type
    when 'corrective_action' then case when n.action_path = '/hr/my-tasks' then '/hr/my-tasks' else '/actions?checkpoint=required' end
    when 'accountability_writeup' then null
    else n.action_path end as action_path,
  case n.source_type
    when 'corrective_action' then 'Review and respond'
    when 'accountability_writeup' then null
    else n.action_label end as action_label,
  case when n.source_type not in ('corrective_action','accountability_writeup')
      or (n.source_type='corrective_action' and n.action_path='/hr/my-tasks')
    then n.source_id end as source_id,
  case when n.source_type not in ('corrective_action','accountability_writeup')
    then n.sender_employee_id end as sender_employee_id
from public.employee_notifications n
where private.guard_notice_belongs_to_employee(n.source_type,n.source_id,n.recipient_employee_id);
revoke all on private.guard_personal_notices from public, anon, authenticated, service_role;

-- Patch only the known projections. Keep current RPC signatures, grants,
-- permission checks, coverage wording, workflows and filters in place.
do $privacy$
declare
  routine regprocedure;
  src text;
  openings regprocedure := 'public.get_open_opportunities_payload()'::regprocedure;
  inbox regprocedure := 'public.get_my_notifications(text,text,integer,integer)'::regprocedure;
  from_notice text := 'from public.employee_notifications ';
  sender_prefix text := '''senderName'', case when sender.id is null';
  actor_filter text := ' notification.recipient_employee_id = actor_id';
begin
  src := pg_get_functiondef(openings);
  if strpos(src,'''notes'', shift.notes,')=0
    or strpos(src,'viewer_role')=0 or strpos(src,'privileged')=0
    or strpos(src,'request.employee_id = viewer_employee_id')=0 then
    raise exception 'Unexpected openings definition; review the scoped projection';
  end if;
  execute replace(src,'''notes'', shift.notes,',
    $projection$'notes', case when privileged and viewer_role <> 'guard' then shift.notes
        else private.guard_opening_summary(shift.notes) end,$projection$);

  foreach routine in array array[
    inbox,
    'public.get_my_notification_badge()'::regprocedure,
    'public.get_my_live_notifications(timestamp with time zone)'::regprocedure
  ] loop
    src := pg_get_functiondef(routine);
    if strpos(src,'notification.recipient_employee_id = actor_id')=0
       or strpos(src,from_notice||'notification')=0 then
      raise exception 'Unexpected personal notification scope in %',routine;
    end if;
    if routine=inbox then
      if strpos(src,'item.recipient_employee_id = actor_id')=0
         or strpos(src,from_notice||'item')=0 or strpos(src,sender_prefix)=0
         or strpos(src,'private.coverage_notice_display')=0 then
        raise exception 'Unexpected inbox body or sender projection';
      end if;
      src := replace(src,sender_prefix,$projection$'senderName', case
        when notification.source_type in ('corrective_action','accountability_writeup') then 'Human Resources'
        when sender.id is null$projection$);
    end if;
    execute replace(src,from_notice,'from private.guard_personal_notices ');
  end loop;

  -- An old cached notice ID must not permit a read receipt, acknowledgment
  -- or dismissal on a mismatched record, including through bulk clear.
  foreach routine in array array[
    'public.mark_my_notification_read(uuid)'::regprocedure,
    'public.acknowledge_my_notification(uuid)'::regprocedure,
    'public.dismiss_my_notification(uuid)'::regprocedure,
    'public.clear_my_notifications()'::regprocedure
  ] loop
    src := pg_get_functiondef(routine);
    if strpos(src,actor_filter)=0 or strpos(src,'update public.employee_notifications notification')=0 then
      raise exception 'Unexpected notification owner predicate in %',routine;
    end if;
    execute replace(src,actor_filter,actor_filter||
      ' and private.guard_notice_belongs_to_employee(notification.source_type,notification.source_id,actor_id)');
  end loop;
end
$privacy$;
commit;
