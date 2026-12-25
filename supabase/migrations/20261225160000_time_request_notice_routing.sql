begin;
set local lock_timeout = '3s';
set local statement_timeout = '30s';

-- A supervisor's direct edit or void is inserted already approved. It is an
-- audit record, not an employee request or a decision on an open request.
drop trigger notify_time_correction_request_workflow on public.time_event_corrections;
create trigger notify_time_correction_request_workflow
after insert on public.time_event_corrections
for each row when (new.approved_at is null and new.declined_at is null)
execute function private.route_request_workflow_notification();

create function private.notify_time_correction_decision()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := coalesce(new.approved_by, new.declined_by);
  approved boolean := new.approved_at is not null;
begin
  perform private.resolve_workflow_notifications('time_correction_request', new.id);
  if actor is distinct from new.requested_by and exists (
    select 1 from public.time_events e
    where e.id = new.time_event_id and e.employee_id = new.requested_by
  ) then
    perform private.notify_workflow_status(
      new.requested_by, 'time_correction_request', new.id,
      case when approved then 'approved' else 'declined' end,
      'Time request updated',
      case when not approved then 'Your punch correction request was declined.'
        when new.voided then 'Your request was approved. The punch was voided.'
        else 'Your request was approved. The punch was corrected.' end,
      '/time/my-time', 'View My Time', actor
    );
  end if;
  return new;
end
$$;
revoke all on function private.notify_time_correction_decision() from public, anon, authenticated;
create trigger notify_time_correction_decision
after update of approved_at, declined_at on public.time_event_corrections
for each row when (
  old.approved_at is null and old.declined_at is null
  and (new.approved_at is not null or new.declined_at is not null)
)
execute function private.notify_time_correction_decision();
commit;
