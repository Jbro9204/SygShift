begin;

set local lock_timeout = '3s';
set local statement_timeout = '15s';

-- Resolve a ticket UUID or TKT number for the signed-in employee.
-- Access matches read_support_ticket: the same view checks, and a missing
-- or unauthorized ticket fails closed with the same unavailable message.
create function public.resolve_support_ticket_id(target_ticket_ref text)
returns uuid
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  actor_id uuid := private.current_employee_id();
  ticket public.support_tickets%rowtype;
  clean_ref text := upper(btrim(coalesce(target_ticket_ref, '')));
  requested_number integer;
begin
  if actor_id is null then
    raise insufficient_privilege using message = 'An active employee account is required.';
  end if;

  if clean_ref ~ '^[0-9A-F]{8}-[0-9A-F]{4}-[1-5][0-9A-F]{3}-[89AB][0-9A-F]{3}-[0-9A-F]{12}$' then
    select * into ticket from public.support_tickets where id = clean_ref::uuid;
  elsif clean_ref ~ '^TKT-[0-9]{1,10}$' then
    requested_number := substring(clean_ref from 5)::integer;
    select * into ticket from public.support_tickets where ticket_number = requested_number;
  else
    raise insufficient_privilege using message = 'This support ticket is not available to your account.';
  end if;

  if not found
     or not private.support_can_view(ticket)
     or not private.support_employee_can_view(actor_id, ticket)
  then
    raise insufficient_privilege using message = 'This support ticket is not available to your account.';
  end if;

  return ticket.id;
end
$$;

revoke all on function public.resolve_support_ticket_id(text) from public, anon;
grant execute on function public.resolve_support_ticket_id(text) to authenticated;

-- Keep routine ticket excerpts inside the same 160-character bound used by
-- the branded notice renderer. Recipient membership is unchanged.
create or replace function private.approved_ticket_email_fields(job jsonb, target_employee_id uuid, target_attempt_id uuid)
returns jsonb language plpgsql stable security invoker set search_path = ''
as $ticket$
declare
  context jsonb;
  item record;
  screened text;
  excerpt text;
  recipient_grants text[];
  destination text;
begin
  if job->>'lane' is distinct from 'support'
     or private.system_work_email_scope(job, target_employee_id) is distinct from 'support'
  then return '{}'::jsonb; end if;

  recipient_grants := coalesce(private.employee_effective_permissions(target_employee_id), '{}'::text[]);
  if not recipient_grants @> array['apps.sygilant.access','apps.sygshift.access']::text[]
  then return '{}'::jsonb; end if;

  select t.id, t.ticket_number, t.submitted_by, t.category, t.route_permission, t.confidential, t.status, t.priority,
    t.subject, t.description, t.subcategory, t.impact, t.related_context,
    n.message_type,
    btrim(concat(coalesce(requester.preferred_name, requester.first_name), ' ', requester.last_name)) as requester,
    btrim(concat(coalesce(actor.preferred_name, actor.first_name), ' ', actor.last_name)) as actor,
    m.body as reply
  into item
  from public.support_ticket_notifications n
  join public.support_tickets t on t.id = n.ticket_id
  join public.support_ticket_events e on e.ticket_id = t.id and e.id = n.event_id
  join public.employees requester on requester.id = t.submitted_by
  join public.employees actor on actor.id = e.actor_id
  left join public.support_ticket_messages m on e.event_type = 'message_added'
    and m.ticket_id = t.id and m.id::text = e.detail->>'messageId'
    and m.author_id = e.actor_id and m.visibility = 'public' and m.email_requester
  where n.id = (job->>'jobId')::uuid and n.recipient_employee_id = target_employee_id
    and n.message_type = job->>'messageType' and n.ticket_id = (job->>'aggregateId')::uuid
    and n.delivered_at is null and n.failed_at is null
    and private.support_employee_can_view(target_employee_id, t)
    and case
      when n.message_type in ('support_ticket_opened','support_ticket_received','support_ticket_queue_alert')
        then e.event_type = 'submitted' and e.actor_id = t.submitted_by
      when n.message_type = 'support_ticket_message' then e.event_type = 'message_added' and m.id is not null
      when n.message_type in ('support_ticket_assigned','support_ticket_status') then e.event_type = 'ticket_updated'
      else false
    end;
  if not found then return '{}'::jsonb; end if;

  if item.submitted_by <> target_employee_id then
    destination := case
      when item.confidential or item.category in ('human_resources','benefits_leave','training_compliance') then 'hr'
      else private.sygilant_technology_ticket_destination_v1(item.category)
    end;
    if destination is null
      or item.route_permission is distinct from private.support_route_permission(item.category,item.confidential)
      or (destination not in ('it','cybersecurity','admin') and not item.route_permission = any(recipient_grants))
      or not (
        private.sygilant_technology_ticket_staff_allowed_v1(destination, recipient_grants)
        or (destination in ('it','cybersecurity') and private.sygilant_technology_ticket_staff_allowed_v1('admin', recipient_grants))
      )
    then return '{}'::jsonb; end if;
  end if;

  context := jsonb_build_object(
    'jobId', job->>'jobId', 'employeeId', target_employee_id, 'attemptId', target_attempt_id,
    'ticketId', item.id, 'messageType', item.message_type,
    'ticketNumber', concat('TKT-', lpad(item.ticket_number::text, 6, '0')),
    'status', item.status, 'priority', item.priority, 'scope', 'metadata'
  );

  if item.confidential is false
    and (item.category, item.route_permission) in (
      ('technical','admin.maintenance.manage'), ('schedule','schedule.manage'),
      ('timekeeping','time.manage'), ('site_post','sites.manage'), ('other','notifications.manage')
    )
    and coalesce(item.impact->>'payAffected','false') = 'false'
    and coalesce(item.impact->>'immediateSafety','false') = 'false'
    and coalesce(item.related_context->>'type','') in ('', 'Shift or schedule', 'Timecard or punch')
    and not exists (
      select 1 from public.support_ticket_events transfer
      where transfer.ticket_id = item.id and transfer.event_type = 'ticket_transferred'
    )
  then
    excerpt := btrim(regexp_replace(regexp_replace(
      coalesce(item.reply, item.description), '</?(p|div|br|strong|b|i|em|ul|ol|li)[[:space:]]*/?>', ' ', 'gi'
    ), '[[:space:]]+', ' ', 'g'));
    screened := regexp_replace(concat_ws(' ', item.subject, item.subcategory, item.requester, item.actor,
      regexp_replace(concat_ws(' ', item.description, item.reply), '</?(p|div|br|strong|b|i|em|ul|ol|li)[[:space:]]*/?>', '', 'gi'),
      excerpt), '[[:space:]]+', ' ', 'g');
    if excerpt <> '' and screened !~ '[[:cntrl:]@<>]'
       and screened !~* '(https?:|www\.|&#|[a-z0-9_+=/-]{32,}|[0-9]([ ./()+-]*[0-9]){5})'
       and screened !~* '\m(passwords?|passcodes?|passphrases?|passwd|secrets?|bearer|tokens?|credentials?|api[ _-]?key|mfa|2fa|otp|pin|ssn|dob|bank(ing)?|routing|confidential|recovery|pay|payroll|paychecks?|wages?|salary|medical|diagnosis|hr|harassment|benefits|fmla|termination|disciplinary|login|account|security)\M'
       and screened !~* '\m((access|verification|one[ -]?time|reset|alarm|gate) (code|link)|social security|date of birth|birth ?date|home address|driver.?s? licen[sc]e|credit card|debit card|direct deposit|human resources|post orders|sign[ -]?in)\M'
       and not exists (
         select 1 from regexp_split_to_table(screened, ' ') as part(word)
         where length(word) >= 8 and word ~ '[a-zA-Z]' and word ~ '[0-9]' and word ~ '[!#$%^&*]'
       )
    then
      context := context || jsonb_build_object(
        'scope','routine', 'category',item.category, 'subject',item.subject,
        'requester',item.requester, 'actor',item.actor,
        'excerpt',case when length(excerpt) > 160 then rtrim(left(excerpt,159)) || '…' else excerpt end
      );
    end if;
  end if;
  return jsonb_build_object('ticketContext', context);
end
$ticket$;
revoke all on function private.approved_ticket_email_fields(jsonb,uuid,uuid) from public, anon, authenticated, service_role;

commit;
