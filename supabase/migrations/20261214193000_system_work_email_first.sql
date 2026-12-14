begin;

set local lock_timeout = '3s';
set local statement_timeout = '15s';

-- Fail before changing any routing if the deployed resolver, validator or
-- service-only attempt contract differs from the reviewed predecessor.
do $dependency$
declare item record;
begin
  for item in select * from (values
    ('private.operational_email_address(jsonb,uuid)', '789672d297e9fcb6596137484eae8751', 's', true, false),
    ('private.operational_work_email_for_job(jsonb,uuid,text)', 'b29de5c2e204cf110cb895ab743050ea', 's', false, false),
    ('public.service_claim_operational_email_recipient(uuid,text,uuid)', '8df4463e920c467ab0df1861c5215da3', 'v', true, true)
  ) reviewed(signature, fingerprint, volatility, definer, service_grant) loop
    if not exists (
      select 1 from pg_proc p
      where p.oid=to_regprocedure(item.signature)
        and md5(regexp_replace(p.prosrc,'[[:space:]]+',' ','g'))=item.fingerprint
        and p.provolatile::text=item.volatility and p.prosecdef=item.definer
        and pg_get_userbyid(p.proowner)='postgres' and p.proconfig=array['search_path=""']::text[]
        and (select array_agg(x::text order by x::text) from unnest(p.proacl) x)=case when item.service_grant
          then array['postgres=X/postgres','service_role=X/postgres'] else array['postgres=X/postgres'] end
    ) then
      raise check_violation using message='System work email dependency drift: '||item.signature;
    end if;
  end loop;
end $dependency$;

-- Inactive until the scoped Worker has passed production verification. Keep
-- the earlier cohort intact so rollback needs no job or contact rewrites.
alter table private.operational_email_delivery_control
  add column system_work_first_since timestamptz,
  add constraint system_work_first_requires_continuous check (
    system_work_first_since is null or (
      isfinite(system_work_first_since) and guarded_enabled and work_email_continuous
      and operational_work_first_since is not null
      and system_work_first_since >= operational_work_first_since)
  );

create function private.guard_system_work_first_cutoff()
returns trigger language plpgsql set search_path='' as $$
begin
  if new.system_work_first_since is null then return new; end if;
  if tg_op='INSERT' then
    raise check_violation using message='Establish a guarded continuous delivery cohort first.';
  end if;
  if old.system_work_first_since is not null and (
    not new.guarded_enabled or not new.work_email_continuous
    or new.operational_work_first_since is distinct from old.operational_work_first_since
    or new.work_email_since is distinct from old.work_email_since
    or new.work_email_until is distinct from old.work_email_until
  ) then
    new.system_work_first_since := null;
  elsif new.system_work_first_since is distinct from old.system_work_first_since and not coalesce(
    old.guarded_enabled and old.work_email_continuous and old.operational_work_first_since <= statement_timestamp()
    and new.system_work_first_since >= statement_timestamp(), false
  ) then
    raise check_violation using message='System work email requires an active work-first cohort and a fresh cutoff.';
  end if;
  return new;
end $$;

revoke all on function private.guard_system_work_first_cutoff() from public, anon, authenticated, service_role;

-- Runs after the existing continuous and work-first guards, including when a
-- change to an earlier prerequisite implicitly clears a dependent cutoff.
create trigger operational_email_z_system_work_guard
  before insert or update on private.operational_email_delivery_control
  for each row execute function private.guard_system_work_first_cutoff();

-- Only trusted source records can classify the new lanes. The employee lane
-- also contains manual campaigns and HR records; a queue type alone is not
-- permission to use a work address.
create function private.system_work_email_scope(job jsonb,target_employee_id uuid)
returns text language plpgsql stable set search_path='' as $$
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
  elsif lane='support' and kind in ('support_ticket_opened','support_ticket_message','support_ticket_status','support_ticket_assigned') then
    select n.created_at into queued_at from public.support_ticket_notifications n
    join public.support_tickets t on t.id=n.ticket_id
    where n.id=job_id and n.message_type=kind and n.ticket_id=source_record_id and n.recipient_employee_id=target_employee_id
      and t.confidential is false and t.category in ('schedule','timekeeping','site_post','technical','other')
      and t.route_permission in ('schedule.manage','time.manage','sites.manage','admin.maintenance.manage','notifications.manage');
    scope := 'support';
  end if;
  if queued_at >= cutoff and private.operational_work_email_window_contains(queued_at) then return scope; end if;
  return null;
end $$;

revoke all on function private.system_work_email_scope(jsonb,uuid) from public, anon, authenticated, service_role;

create or replace function private.operational_work_email_for_job(job jsonb,target_employee_id uuid,target_company_email text)
returns text language plpgsql stable set search_path='' as $$
declare work_address text:=lower(btrim(target_company_email)); created_at timestamptz;
begin
  if work_address is null or length(work_address)>254
    or work_address !~ '^[^[:space:]@]+@guardianshipsecurity[.]net$'
    or work_address='dispatch@guardianshipsecurity.net' then return null;end if;

  if job->>'lane' in ('support','employee') then
    if private.system_work_email_scope(job,target_employee_id) is null then return null;end if;
  else
    -- Preserve the existing operational cohort and one-run pilot policy.
    if not coalesce((
      (job->>'lane'='general' and job->>'messageType' in('announcement_published','schedule_published','call_off_supervisor_alert'))
      or (job->>'lane'='timekeeping' and job->>'messageType'='automatic_clock_out_employee')
    ),false) then return null;end if;
    select o.created_at into created_at from private.notification_outbox o
      where o.id=(job->>'jobId')::uuid and o.message_type=job->>'messageType';
    if not private.operational_work_email_window_contains(created_at) then return null;end if;
  end if;

  if exists (
    select 1 from private.employee_contacts c join public.employees e on e.id=c.employee_id
    where c.employee_id<>target_employee_id and e.status in('active','leave') and (
      (lower(split_part(btrim(c.company_email),'@',2))='guardianshipsecurity.net' and lower(btrim(c.company_email))=work_address)
      or (lower(split_part(btrim(c.personal_email),'@',2))='guardianshipsecurity.net' and lower(btrim(c.personal_email))=work_address)
    )
  ) then return null;end if;
  return work_address;
end $$;

create or replace function private.operational_email_address(job jsonb,target_employee_id uuid)
returns text language plpgsql stable security definer set search_path='' as $$
declare result text; company_address text; kind text:=job->>'messageType'; announcement_type public.announcement_kind;
  announcement_audience text; source_announcement_id uuid; is_pilot_receipt boolean;
begin
  if not coalesce(private.operational_email_source_member(job,target_employee_id),false) then return null; end if;
  if kind='announcement_published' then
    source_announcement_id:=(job->>'aggregateId')::uuid;
    select exists(select 1 from private.sygshift_work_email_pilot p where p.announcement_id=source_announcement_id) into is_pilot_receipt;
    select a.kind,a.audience_mode into announcement_type,announcement_audience from public.announcements a where a.id=source_announcement_id;
    -- The private receipt remains authoritative when the editable public
    -- announcement no longer matches its pilot marker. Never fall through.
    if is_pilot_receipt or announcement_audience='work_email_pilot' then
      if is_pilot_receipt and announcement_audience='work_email_pilot' and job->>'lane'='general' then
        return private.sygshift_work_email_pilot_recipient(target_employee_id);
      end if;
      return null;
    end if;
  end if;
  select private.preferred_delivery_email(c.personal_email,c.company_email), c.company_email into result, company_address
    from public.employees e join private.employee_contacts c on c.employee_id=e.id
    left join private.employee_accounts a on a.employee_id=e.id left join auth.users u on u.id=a.auth_user_id
    where e.id=target_employee_id and e.status in('active','leave') and a.disabled_at is null
      and (a.employee_id is null or (u.id is not null and u.deleted_at is null and (u.banned_until is null or u.banned_until<=statement_timestamp())))
      and not exists(select 1 from private.emergency_access_authority x where x.employee_id=e.id and x.access_state<>'active')
      and (kind<>'document_signature_required' or a.employee_id is not null)
      and not exists(select 1 from public.employees other_employee
        join private.employee_contacts other_contact on other_contact.employee_id=other_employee.id
        where other_employee.id<>e.id and other_employee.status in('active','leave')
          and private.preferred_delivery_email(other_contact.personal_email,other_contact.company_email)
            =private.preferred_delivery_email(c.personal_email,c.company_email))
      and not exists(select 1 from private.employee_notification_preferences p where p.employee_id=e.id and
        case when kind='schedule_published' then not p.schedule_published
          when kind='time_off_decision' then not p.time_off_decision
          when kind='announcement_published' and announcement_type in('open_shift','overtime','event') then not p.open_shift_available
          when kind='announcement_published' then not p.announcements else false end);
  if not found then return null;end if;
  if result is not null and (length(result)>254 or result!~'^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$') then return null;end if;

  if private.system_work_email_scope(job,target_employee_id) is not null then
    -- A populated but malformed, shared, reserved or otherwise ineligible work
    -- address suppresses the notice. Never substitute the personal mailbox.
    if nullif(btrim(company_address),'') is not null then
      if length(split_part(btrim(company_address),'@',1))>64 or
        lower(btrim(company_address)) !~ '^[a-z0-9_+''-]+([.][a-z0-9_+''-]+)*@guardianshipsecurity[.]net$'
      then return null;end if;
      return private.operational_work_email_for_job(job,target_employee_id,company_address);
    end if;
    return result;
  end if;

  if result is null then
    return private.operational_work_email_for_job(job,target_employee_id,company_address);
  end if;

  if company_address is not null and exists (
    select 1 from private.operational_email_delivery_control c
    join private.notification_outbox o on o.id=(job->>'jobId')::uuid and o.message_type=kind
    where c.id and o.created_at >= c.operational_work_first_since
  ) then
    -- The existing validator owns the work-address, source lane and time-window
    -- checks. A rejected company address leaves the validated personal route.
    return coalesce(private.operational_work_email_for_job(job,target_employee_id,company_address),result);
  end if;

  return result;
end $$;

create or replace function public.service_claim_operational_email_recipient(target_job_id uuid,target_lane text,target_employee_id uuid)
returns jsonb language plpgsql volatile security definer set search_path='' as $$
declare job jsonb; ids uuid[]; result text; address text; attempt uuid;
begin
  if coalesce((select auth.role()),'')<>'service_role' then raise insufficient_privilege; end if;
  if not pg_try_advisory_xact_lock(hashtextextended('operational-email:'||target_lane||':'||target_job_id,0)) then raise lock_not_available; end if;
  job:=private.operational_email_job(target_job_id,target_lane);
  select employee_ids into ids from private.operational_email_delivery_ledger where lane=target_lane and job_id=target_job_id and event='audience';
  if ids is null or target_employee_id is null or not target_employee_id=any(ids) then raise insufficient_privilege using message='Recipient is outside the retained operational audience.'; end if;
  select event into result from private.operational_email_delivery_ledger where lane=target_lane and job_id=target_job_id and employee_id=target_employee_id and event in('accepted','unknown','suppressed');
  if result is null then
    select attempt_id into attempt from private.operational_email_delivery_ledger where lane=target_lane and job_id=target_job_id and employee_id=target_employee_id and event='claimed';
    if attempt is not null then result:='unknown'; else
      address:=private.operational_email_address(job,target_employee_id);
      if address is null then
        insert into private.operational_email_delivery_ledger(lane,job_id,event,employee_id) values(target_lane,target_job_id,'suppressed',target_employee_id);
        result:='suppressed';
      else
        attempt:=gen_random_uuid();
        insert into private.operational_email_delivery_ledger(lane,job_id,event,employee_id,attempt_id,address_hash)
          values(target_lane,target_job_id,'claimed',target_employee_id,attempt,encode(sha256(convert_to(address,'UTF8')),'hex'));
        return (job-'recipientEmployeeId'-'open'-'terminalState')||jsonb_build_object('employeeId',target_employee_id,'state','send','attemptId',attempt,'email',address)
          || case when split_part(address,'@',2)='guardianshipsecurity.net' then
            jsonb_strip_nulls(jsonb_build_object('workEmailApproved',true,'workEmailScope',private.system_work_email_scope(job,target_employee_id)))
          else '{}'::jsonb end;
      end if;
    end if;
  end if;
  return (job-'recipientEmployeeId'-'open'-'terminalState')||jsonb_build_object('employeeId',target_employee_id,'state',case when result='unknown' then 'held' else result end);
end $$;

commit;
