begin;

set local lock_timeout='3s';
set local statement_timeout='15s';

-- Stop instead of overwriting an unreviewed change to the protected resolver
-- or claim. Normalize only line endings inside the retained function text.
do $dependency$
declare dependency record; actual text; metadata_ok boolean;
begin
  for dependency in select * from (values
    ('private.preferred_delivery_email(text,text)','d4fbf5510bffe6cc09f7386901aaa546','i',false,true),
    ('private.operational_email_address(jsonb,uuid)','e8a9a63294339ddb8c0ef81190921f21','s',true,false),
    ('public.service_claim_operational_email_recipient(uuid,text,uuid)','fd03edcabbd0f2031ee7dca1a2ffa472','v',true,true)
  ) reviewed(signature,fingerprint,volatility,security_definer,grant_service) loop
    select md5(replace(pg_get_functiondef(p.oid),chr(13),'')),
      p.prosecdef=dependency.security_definer and p.provolatile::text=dependency.volatility
      and pg_get_userbyid(p.proowner)='postgres' and p.proconfig=array['search_path=""']::text[]
      and (select array_agg(x::text order by x::text) from unnest(p.proacl) x)=case when dependency.grant_service
        then array['postgres=X/postgres','service_role=X/postgres'] else array['postgres=X/postgres'] end
    into actual,metadata_ok from pg_proc p where p.oid=to_regprocedure(dependency.signature);
    if actual is distinct from dependency.fingerprint or metadata_ok is distinct from true then
      raise check_violation using message='Operational work email dependency drift: '||dependency.signature;
    end if;
  end loop;
end $dependency$;

-- Neither setting is populated on install. Only a reviewed database release
-- operator may set both on this existing private, audited control row. An
-- activation starts a new cohort; clearing both values restores prior routing.
alter table private.operational_email_delivery_control
  add column work_email_since timestamptz,
  add column work_email_until timestamptz,
  add constraint operational_work_email_window_check check (
    (work_email_since is null and work_email_until is null)
    or (work_email_since is not null and work_email_until is not null
      and isfinite(work_email_since) and isfinite(work_email_until)
      and work_email_until > work_email_since
      and work_email_until - work_email_since <= interval '24 hours')
  );

create function private.prevent_backdated_operational_work_email_window()
returns trigger language plpgsql set search_path='' as $$
begin
  if new.work_email_since is not null
    and (new.work_email_since is distinct from old.work_email_since or new.work_email_until is distinct from old.work_email_until)
    and new.work_email_since < statement_timestamp() then
    raise check_violation using message='A work email window must start now or in the future; old email is not replayed.';
  end if;
  return new;
end $$;
revoke all on function private.prevent_backdated_operational_work_email_window()
  from public,anon,authenticated,service_role;
create trigger operational_email_work_window_prevent_backdate
  before update of work_email_since,work_email_until on private.operational_email_delivery_control
  for each row execute function private.prevent_backdated_operational_work_email_window();

create function private.operational_work_email_window_contains(target_created_at timestamptz)
returns boolean language sql stable set search_path='' as $$
  select exists (
    select 1 from private.operational_email_delivery_control c
    where c.id and c.guarded_enabled
      and target_created_at >= c.work_email_since
      and target_created_at <= statement_timestamp()
      and statement_timestamp() < c.work_email_until
  )
$$;
revoke all on function private.operational_work_email_window_contains(timestamptz)
  from public,anon,authenticated,service_role;

-- A direct attendance alert is not an outbox job. Authorize only the boolean
-- proof; the Worker retains the hard-coded Dispatch mailbox and message type.
create function public.service_can_send_work_dispatch_alert(target_event_id uuid)
returns boolean language plpgsql stable security definer set search_path='' as $$
begin
  if coalesce((select auth.role()),'') <> 'service_role' then raise insufficient_privilege; end if;
  return exists (
    select 1 from public.attendance_accountability_events e
    where e.id=target_event_id and e.event_type in('called_in_sick','call_off')
      and e.status<>'voided' and e.dispatch_notified_at is null
      and private.operational_work_email_window_contains(e.created_at)
  );
end $$;
revoke all on function public.service_can_send_work_dispatch_alert(uuid) from public,anon,authenticated;
grant execute on function public.service_can_send_work_dispatch_alert(uuid) to service_role;

-- Work mail uses explicitly assigned company contacts only, but a duplicate
-- in either contact field is still ambiguous. Keep these lookups separate from
-- the original indexed personal-first resolver used by account/recovery mail.
create index operational_work_email_company_contact_idx
  on private.employee_contacts(lower(btrim(company_email)))
  where lower(split_part(btrim(company_email),'@',2))='guardianshipsecurity.net';
create index operational_work_email_personal_contact_idx
  on private.employee_contacts(lower(btrim(personal_email)))
  where lower(split_part(btrim(personal_email),'@',2))='guardianshipsecurity.net';

create function private.operational_work_email_for_job(job jsonb,target_employee_id uuid,target_company_email text)
returns text language plpgsql stable set search_path='' as $$
declare work_address text:=lower(btrim(target_company_email)); created_at timestamptz;
begin
  if work_address is null or length(work_address)>254
    or work_address !~ '^[^[:space:]@]+@guardianshipsecurity[.]net$'
    or work_address='dispatch@guardianshipsecurity.net' then return null;end if;

  -- Restrict to narrowly named operational types. Ticket replies, arbitrary
  -- employee messages, HR/leave and signature notices keep the prior policy.
  if not coalesce((
    (job->>'lane'='general' and job->>'messageType' in('announcement_published','schedule_published','call_off_supervisor_alert'))
    or (job->>'lane'='timekeeping' and job->>'messageType'='automatic_clock_out_employee')
  ),false) then return null;end if;
  select o.created_at into created_at from private.notification_outbox o
    where o.id=(job->>'jobId')::uuid and o.message_type=job->>'messageType';
  if not private.operational_work_email_window_contains(created_at) then return null;end if;

  if exists (
    select 1 from private.employee_contacts c join public.employees e on e.id=c.employee_id
    where c.employee_id<>target_employee_id and e.status in('active','leave') and (
      (lower(split_part(btrim(c.company_email),'@',2))='guardianshipsecurity.net' and lower(btrim(c.company_email))=work_address)
      or (lower(split_part(btrim(c.personal_email),'@',2))='guardianshipsecurity.net' and lower(btrim(c.personal_email))=work_address)
    )
  ) then return null;end if;
  return work_address;
end $$;
revoke all on function private.operational_work_email_for_job(jsonb,uuid,text)
  from public,anon,authenticated,service_role;

create or replace function private.operational_email_address(job jsonb,target_employee_id uuid)
returns text language plpgsql stable security definer set search_path='' as $$
declare result text; company_address text; kind text:=job->>'messageType'; announcement_type public.announcement_kind;
begin
  if not coalesce(private.operational_email_source_member(job,target_employee_id),false) then return null; end if;
  if kind='announcement_published' then select a.kind into announcement_type from public.announcements a where a.id=(job->>'aggregateId')::uuid; end if;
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
  -- Returning no eligible row (including an ambiguous personal address) is a
  -- denial, not permission to fall through to a different contact.
  if not found then return null;end if;
  if result is not null and (length(result)>254 or result!~'^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$') then return null;end if;
  return coalesce(result,private.operational_work_email_for_job(job,target_employee_id,company_address));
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
          || case when split_part(address,'@',2)='guardianshipsecurity.net' then '{"workEmailApproved":true}'::jsonb else '{}'::jsonb end;
      end if;
    end if;
  end if;
  return (job-'recipientEmployeeId'-'open'-'terminalState')||jsonb_build_object('employeeId',target_employee_id,'state',case when result='unknown' then 'held' else result end);
end $$;

commit;
