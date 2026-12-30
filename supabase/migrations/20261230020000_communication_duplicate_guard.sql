-- Forward-only proposal. Reserve the send, not the draft or its preview.
-- One digest per actor, rendered content, recipient set and delivery policy.
-- No message body, contact details or recipient list in the reservation table.
begin;
set local lock_timeout='1s';
set local statement_timeout='6s';

create table private.communication_send_reservations (
  intent bytea primary key check (octet_length(intent)=32),
  reserved_at timestamptz not null check (isfinite(reserved_at))
);
create index communication_send_recent on private.communication_send_reservations(reserved_at);
alter table private.communication_send_reservations enable row level security;
revoke all on private.communication_send_reservations from public,anon,authenticated,service_role;

create function private.reserve_communication_send_v1(details jsonb)
returns void language plpgsql security invoker set search_path='' as $reserve$
declare
  fingerprint bytea := sha256(convert_to(details::text,'UTF8'));
begin
  -- The unique index serializes devices, even if both saw an empty queue.
  -- Compare request start, not wake-up time after waiting on another sender.
  insert into private.communication_send_reservations as r(intent,reserved_at)
  values(fingerprint,clock_timestamp())
  on conflict(intent) do update set reserved_at=clock_timestamp()
    where r.reserved_at <= statement_timestamp()-interval '60 seconds';
  if not found then
    raise check_violation using message='An identical send was already recorded. Check the delivery history before sending again.';
  end if;
  -- Bounded housekeeping, no scheduler. Failed sends roll back the claim.
  delete from private.communication_send_reservations r where r.intent in (
    select old.intent from private.communication_send_reservations old
    where old.reserved_at < statement_timestamp()-interval '1 day'
    order by old.reserved_at limit 16 for update skip locked
  );
end;
$reserve$;
revoke all on function private.reserve_communication_send_v1(jsonb) from public,anon,authenticated,service_role;

-- Keep the existing MFA, role, content validation, row locking, and published
-- replay paths. Stop on any upstream definition drift, even a second install.
do $install$
declare
  change record;
  prior text;
  definition text;
begin
  for change in select * from (values
    ('private.publish_announcement_work_item_internal(uuid,uuid)',
     '8b55ed3bae36ac2fc3247503cd16494f301b4a2a569b7a0b9e57f25e87fdc7b9',
     'insert into public.announcements (',
     $announce$perform private.reserve_communication_send_v1(jsonb_build_array(
        'announcement',target_actor_id,template.kind,subject,body,armed_required,
        work_item.acknowledgment_required,
        case when work_item.acknowledgment_required then extract(epoch from work_item.acknowledgment_due_at) end,
        extract(epoch from work_item.expires_at),extract(epoch from work_item.scheduled_for),
        (select array_agg(distinct c order by c) from unnest(work_item.delivery_channels) c),
        (select array_agg(distinct a.employee_id order by a.employee_id)
          from private.communication_audience_employee_ids(work_item.audience_mode,
            work_item.audience_roles,work_item.audience_post_ids,armed_required) a)
      ));$announce$),
    ('public.send_employee_notification(jsonb)',
     '6bfba93ab9df86f1f5a54c49db71a928ea7e82a1ba0f60f101da6663ff81bfa9',
     'insert into public.employee_notification_campaigns(',
     $direct$perform private.reserve_communication_send_v1(jsonb_build_array(
        'notification',actor_id,clean_title,clean_body,clean_priority,clean_requires_ack,clean_email,
        clean_action_path,coalesce(clean_action_label,case when clean_action_path is not null then 'Open related item' end),
        (select array_agg(e.id order by e.id) from public.employees e where e.status='active' and (
          clean_everyone
          or e.id::text in (select value from jsonb_array_elements_text(coalesce(target_input->'employeeIds','[]'::jsonb)))
          or e.role::text in (select value from jsonb_array_elements_text(coalesce(target_input->'roles','[]'::jsonb)))
        ))
      ));$direct$)
  ) as changes(signature,expected,anchor,guard) loop
    select replace(prosrc,chr(13),''), replace(pg_get_functiondef(oid),chr(13),'')
      into prior,definition from pg_proc
      where oid=change.signature::regprocedure and prosecdef;
    if encode(sha256(convert_to(prior,'UTF8')),'hex') is distinct from change.expected
      or cardinality(string_to_array(definition,change.anchor)) is distinct from 2 then
      raise exception 'Unexpected communication procedure: %',change.signature;
    end if;
    execute replace(definition,change.anchor,change.guard||chr(10)||'  '||change.anchor);
  end loop;
end;
$install$;
commit;
