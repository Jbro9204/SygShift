-- Observe dispatches from the actual correction, edit and void paths in the
-- disposable timecard cluster without connecting to any delivery system.
create temp table routed_corrections (
  request_id uuid not null, recipient uuid, status text, body text, actor uuid
);
create function private.resolve_workflow_notifications(text,uuid,uuid default null)
returns integer language sql as $$ select 0 $$;
create function private.notify_authorized_workflow_reviewers(text,uuid,uuid,text[],uuid,text,text,text,text,text,boolean,uuid)
returns integer language plpgsql as $$
begin
  insert into pg_temp.routed_corrections values ($2,null,'pending',$7,$5);
  return 1;
end
$$;
create function private.notify_workflow_status(uuid,text,uuid,text,text,text,text,text,uuid)
returns uuid language plpgsql as $$
begin
  insert into pg_temp.routed_corrections values ($3,$1,$4,$6,$9);
  return $3;
end
$$;
create trigger notify_time_correction_request_workflow after insert or update on public.time_event_corrections
for each row execute function private.route_request_workflow_notification();
-- Install routing here.
do $notifications$
begin
  assert exists(select 1 from pg_temp.routed_corrections where status='pending');
  assert exists(select 1 from pg_temp.routed_corrections where status='declined' and body like '%declined.%');
  assert exists(select 1 from pg_temp.routed_corrections where status='approved' and body like '%corrected.%');
  assert exists(select 1 from pg_temp.routed_corrections where status='approved' and body like '%voided.%');
  assert not exists(select 1 from pg_temp.routed_corrections n
    join public.time_event_corrections c on c.id=n.request_id
    where n.recipient = private.current_employee_id() or n.recipient=n.actor
      or (n.recipient is not null and n.recipient<>c.requested_by));
  assert not exists(select 1 from pg_temp.routed_corrections group by request_id,status having count(*)>1);
  assert exists(select 1 from public.time_event_corrections where approved_by=requested_by and voided);
  assert not exists(select 1 from pg_temp.routed_corrections n
    join public.time_event_corrections c on c.id=n.request_id where c.approved_by=c.requested_by);
end
$notifications$;
