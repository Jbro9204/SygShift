begin;

set local lock_timeout = '3s';
set local statement_timeout = '15s';

-- Invoked only by the existing service claimant, after membership, address and
-- ledger checks. Do not add text to the batch, ledger, audit or queue payload.
create function private.approved_ticket_email_fields(job jsonb, target_employee_id uuid, target_attempt_id uuid)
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

  -- Generic notifications can reach a role-based administrator. Additional
  -- email content requires the current app and destination grants as well.
  recipient_grants := coalesce(private.employee_effective_permissions(target_employee_id), '{}'::text[]);
  if not recipient_grants @> array['apps.sygilant.access','apps.sygshift.access']::text[]
  then return '{}'::jsonb; end if;

  -- A reply must be the exact public message for this event, not the latest
  -- message, the notification's formatted body, or a staff note.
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
    -- Mirror the ticket-link resolver, including the established Admin
    -- fallback for IT/security. Other departments require their exact route.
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

  -- Only matched routine category/route pairs qualify. A transferred ticket
  -- may contain earlier material from a restricted queue. Never copy that text.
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
    -- Screen the full request and exact reply *before* taking any excerpt.
    -- Formatting-only tags can be dropped; links, attributes and arbitrary
    -- markup remain disqualifying. Never forward technical or related context.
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
        'excerpt',case when length(excerpt) > 220 then rtrim(left(excerpt,219)) || '…' else excerpt end
      );
    end if;
  end if;
  return jsonb_build_object('ticketContext', context);
end
$ticket$;
revoke all on function private.approved_ticket_email_fields(jsonb,uuid,uuid) from public, anon, authenticated, service_role;

-- Append only to the approved work-address branch; retain the existing function
-- identity, locks, claim state machine, work-first validation and grants.
do $attach$
declare
  claimant constant regprocedure := 'public.service_claim_operational_email_recipient(uuid,text,uuid)'::regprocedure;
  anchor constant text := $anchor$jsonb_strip_nulls(jsonb_build_object('workEmailApproved',true,'workEmailScope',private.system_work_email_scope(job,target_employee_id)))$anchor$;
  suffix constant text := $suffix$ || case when target_lane='support' then private.approved_ticket_email_fields(job,target_employee_id,attempt) else '{}'::jsonb end$suffix$;
  original text;
begin
  select pg_get_functiondef(p.oid) into original
  from pg_catalog.pg_proc p where p.oid = claimant
    and md5(regexp_replace(p.prosrc,'[[:space:]]+',' ','g')) = '5346a5d798bfd80e4b51a7c4e364d3af'
    and p.provolatile = 'v' and p.prosecdef and p.proconfig = array['search_path=""']::text[]
    and pg_get_userbyid(p.proowner) = 'postgres'
    and (select array_agg(x::text order by x::text) from unnest(p.proacl) x)
      = array['postgres=X/postgres','service_role=X/postgres'];
  if original is null or position(anchor in original) = 0 then
    raise check_violation using message = 'Ticket email recipient claim differs from the reviewed baseline.';
  end if;
  execute replace(original, anchor, anchor || suffix);
  if (select md5(regexp_replace(p.prosrc,'[[:space:]]+',' ','g')) from pg_catalog.pg_proc p where p.oid = claimant)
      is distinct from '509712df244959053ec7213090e04109' then
    raise check_violation using message = 'Ticket email context did not attach to the reviewed claim.';
  end if;
end
$attach$;

commit;
