-- Disposable operational-email rehearsal only. Model the shared Sygilant
-- 20261216170723 support routing contract after testing its predecessor.
CREATE OR REPLACE FUNCTION private.system_work_email_scope(job jsonb, target_employee_id uuid)
 RETURNS text
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$
declare
  lane text := job->>'lane';
  kind text := job->>'messageType';
  job_id uuid := (job->>'jobId')::uuid;
  source_record_id uuid := (job->>'aggregateId')::uuid;
  cutoff timestamptz;
  queued_at timestamptz;
  scope text;
begin
  select c.system_work_first_since into cutoff
  from private.operational_email_delivery_control c where c.id and c.guarded_enabled and c.work_email_continuous;
  if cutoff is null then return null; end if;

  if (lane='general' and kind in ('announcement_published','schedule_published','call_off_supervisor_alert'))
    or (lane='timekeeping' and kind='automatic_clock_out_employee') then
    select o.created_at into queued_at from private.notification_outbox o
    where o.id=job_id and o.aggregate_id=source_record_id and o.message_type=kind;
    scope := 'operational';
  elsif lane='employee' and kind='direct_employee_notification' then
    select d.created_at into queued_at from public.employee_notification_email_deliveries d
    join public.employee_notifications n on n.id=d.notification_id and n.recipient_employee_id=d.recipient_employee_id
    where d.id=job_id and d.notification_id=source_record_id and d.recipient_employee_id=target_employee_id
      and n.source_type='sygtasks';
    scope := 'sygtasks';
  elsif lane='support' and kind in ('support_ticket_opened','support_ticket_message','support_ticket_status','support_ticket_assigned',
      'support_ticket_received','support_ticket_queue_alert') then
    select n.created_at into queued_at from public.support_ticket_notifications n
    join public.support_tickets t on t.id=n.ticket_id
    where n.id=job_id and n.message_type=kind and n.ticket_id=source_record_id and n.recipient_employee_id=target_employee_id;
    scope := 'support';
  end if;
  if queued_at >= cutoff and private.operational_work_email_window_contains(queued_at) then return scope; end if;
  return null;
end $function$
;

alter table public.support_ticket_notifications add column event_id bigint;
alter table public.support_tickets add column related_context jsonb not null default '{}';
create or replace function private.employee_effective_permissions(uuid) returns text[] language sql stable as $$
  select string_to_array(current_setting('fixture.ticket_grants',true), ',')
$$;
set local fixture.ticket_grants='apps.sygilant.access,apps.sygshift.access';
create table public.support_ticket_events (
  id bigint generated always as identity primary key, ticket_id uuid, actor_id uuid, event_type text, detail jsonb
);
create table public.support_ticket_messages (
  id bigint generated always as identity primary key, ticket_id uuid, author_id uuid, visibility text, body text, email_requester boolean
);

create function pg_temp.ticket_email_job(kind text) returns uuid language plpgsql as $$
declare
  employee constant uuid := '23000000-0000-4000-8000-000000000001';
  actor constant uuid := '23000000-0000-4000-8000-000000000002';
  notice uuid := pg_temp.queue_system_fixture('support',kind,employee);
  ticket uuid;
  event_key bigint;
  message_key bigint;
begin
  select ticket_id into strict ticket from public.support_ticket_notifications where id = notice;
  update public.support_tickets set ticket_number=456, status='in_progress', subject='Tablet display issue',
    description='<p>Please check the <b>larger</b> touchscreen.</p> ' || repeat('This needs review. ', 22)
    where id=ticket;
  insert into public.support_ticket_messages(ticket_id,author_id,visibility,body,email_requester)
    values(ticket,actor,'public','<p>Ready for a second check.</p>',true) returning id into message_key;
  insert into public.support_ticket_messages(ticket_id,author_id,visibility,body,email_requester)
    values(ticket,actor,'public','Later message',true),(ticket,actor,'internal','Internal only',false);
  insert into public.support_ticket_events(ticket_id,actor_id,event_type,detail)
    values(ticket,case when kind in ('support_ticket_message','support_ticket_status','support_ticket_assigned') then actor else employee end,
      case when kind='support_ticket_message' then 'message_added'
        when kind in ('support_ticket_status','support_ticket_assigned') then 'ticket_updated'
        else 'submitted' end,jsonb_build_object('messageId',message_key)) returning id into event_key;
  update public.support_ticket_notifications set event_id=event_key, body='Never copy the formatted queue body' where id=notice;
  return notice;
end $$;

-- Run after the existing work-first regression, under its single rollback.
do $checks$
declare
  employee constant uuid := '23000000-0000-4000-8000-000000000001';
  actor constant uuid := '23000000-0000-4000-8000-000000000002';
  kind text;
  notice uuid;
  ticket uuid;
  claim jsonb;
  ctx jsonb;
begin
  foreach kind in array array['anon','authenticated','service_role'] loop
    assert not has_function_privilege(kind,'private.approved_ticket_email_fields(jsonb,uuid,uuid)','execute');
  end loop;
  update public.employees set first_name='Robin',last_name='Test' where id=employee;
  update public.employees set first_name='Finley',last_name='Test' where id=actor;
  foreach kind in array array['support_ticket_opened','support_ticket_message','support_ticket_status',
    'support_ticket_assigned','support_ticket_queue_alert','support_ticket_received'] loop
    notice := pg_temp.ticket_email_job(kind);
    claim := pg_temp.claim_preference_fixture(notice,'support',employee);
    ctx := claim->'ticketContext';
    assert claim->>'state'='send' and claim->>'workEmailScope'='support' and ctx->>'scope'='routine',
      'Authorized work claim missing ticket context';
    assert ctx->>'jobId'=notice::text and ctx->>'employeeId'=employee::text
      and ctx->>'attemptId'=claim->>'attemptId' and ctx->>'ticketId'=claim->>'aggregateId'
      and ctx->>'messageType'=kind and ctx->>'ticketNumber'='TKT-000456'
      and ctx->>'requester'='Robin Test' and ctx->>'category'='technical'
      and ctx->>'status'='in_progress' and ctx->>'priority'='normal';
    assert ctx::text !~ '(Internal only|Later message|formatted queue|<p>|<b>)';
    if kind='support_ticket_message' then
      assert ctx->>'excerpt'='Ready for a second check.' and ctx->>'actor'='Finley Test';
    else
      assert ctx->>'excerpt' like 'Please check the larger touchscreen.%…' and length(ctx->>'excerpt') <= 220;
    end if;
    perform public.service_record_operational_email_recipient_result(notice,'support',employee,(claim->>'attemptId')::uuid,'accepted');
    claim := pg_temp.claim_preference_fixture(notice,'support',employee);
    assert claim->>'state'='accepted' and not claim ? 'ticketContext', 'Accepted notice replayed';
  end loop;
  foreach kind in array array['human_resources','payroll','account_access','benefits_leave','confidential',
      'route','mixed','sensitive_tail','transfer','impact','private_reference','link'] loop
    notice := pg_temp.ticket_email_job('support_ticket_status');
    select ticket_id into ticket from public.support_ticket_notifications where id=notice;
    case kind
      when 'confidential' then update public.support_tickets set confidential=true where id=ticket;
      when 'route' then update public.support_tickets set route_permission='hr.people.manage' where id=ticket;
      when 'mixed' then update public.support_tickets set route_permission='sites.manage' where id=ticket;
      when 'sensitive_tail' then update public.support_tickets set description=description||' password' where id=ticket;
      when 'transfer' then insert into public.support_ticket_events(ticket_id,actor_id,event_type) values(ticket,actor,'ticket_transferred');
      when 'impact' then update public.support_tickets set impact='{"payAffected":true}' where id=ticket;
      when 'private_reference' then update public.support_tickets set related_context='{"type":"Employee record"}' where id=ticket;
      when 'link' then update public.support_tickets set subject='Unexpected https://outside.example' where id=ticket;
      else update public.support_tickets set category=kind where id=ticket;
    end case;
    claim := pg_temp.claim_preference_fixture(notice,'support',employee);
    ctx := claim->'ticketContext';
    assert claim->>'workEmailScope'='support' and ctx->>'scope'='metadata'
      and ctx->>'status'='in_progress' and ctx->>'priority'='normal'
      and not ctx ?| array['excerpt','subject','requester','actor','category'], 'Protected work claim exposed ticket text';
  end loop;
  foreach kind in array array['internal','note','different_author','other_ticket','no_notice'] loop
    notice := pg_temp.ticket_email_job('support_ticket_message');
    select ticket_id into ticket from public.support_ticket_notifications where id=notice;
    case kind
      when 'internal' then update public.support_ticket_messages set visibility='internal' where ticket_id=ticket;
      when 'note' then update public.support_ticket_events set event_type='internal_note_added' where ticket_id=ticket;
      when 'different_author' then update public.support_ticket_messages set author_id=employee where ticket_id=ticket;
      when 'other_ticket' then update public.support_ticket_messages set ticket_id=gen_random_uuid() where ticket_id=ticket;
      when 'no_notice' then update public.support_ticket_messages set email_requester=false where ticket_id=ticket;
    end case;
    claim := pg_temp.claim_preference_fixture(notice,'support',employee);
    assert claim->>'state'='send' and not claim ? 'ticketContext','Unverified reply exposed ticket text';
  end loop;
  -- An admin may be on the notification list even without the actual desk
  -- permissions. No detailed email until the destination is also authorized.
  perform set_config('fixture.ticket_grants','apps.sygshift.access',true);
  claim := pg_temp.claim_preference_fixture(pg_temp.ticket_email_job('support_ticket_opened'),'support',employee);
  assert not claim ? 'ticketContext','Missing Sygilant grant allowed ticket context';
  foreach kind in array array['missing','admin','it','unrelated','scheduling'] loop
    perform set_config('fixture.ticket_grants','apps.sygilant.access,apps.sygshift.access,support.tickets.view,' ||
      case kind when 'it' then 'sygcurit.workspace.view' when 'scheduling' then 'schedule.manage'
        when 'missing' then 'support.tickets.manage' else 'admin.users.view' end,true);
    notice := pg_temp.ticket_email_job('support_ticket_message');
    update public.support_tickets set submitted_by=actor,
      category=case when kind in ('unrelated','scheduling') then 'schedule' else 'technical' end,
      route_permission=case when kind in ('unrelated','scheduling') then 'schedule.manage' else 'admin.maintenance.manage' end
      where id=(select ticket_id from public.support_ticket_notifications where id=notice);
    claim := pg_temp.claim_preference_fixture(notice,'support',employee);
    assert claim->>'state'='send' and (claim ? 'ticketContext') = (kind in ('admin','it','scheduling')),
      'Recipient grant check did not match the ticket desk';
  end loop;
  update private.employee_contacts set company_email=null where employee_id=employee;
  claim := pg_temp.claim_preference_fixture(pg_temp.ticket_email_job('support_ticket_opened'),'support',employee);
  assert claim->>'email'='operator@example.test' and not claim ? 'ticketContext', 'Personal fallback exposed ticket text';
  update private.employee_contacts set company_email='pilotoperator@guardianshipsecurity.net' where employee_id=employee;
  notice := pg_temp.ticket_email_job('support_ticket_message');
  perform public.service_resolve_operational_email_recipients(notice,'support');
  update private.employee_accounts set disabled_at=statement_timestamp() where employee_id=employee;
  claim := public.service_claim_operational_email_recipient(notice,'support',employee);
  assert claim->>'state'='suppressed' and not claim ? 'ticketContext','Disabled recipient reached ticket context';
end
$checks$;
