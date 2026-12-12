begin;

set local lock_timeout = '3s';
set local statement_timeout = '15s';

do $dependency$
begin
  if not exists (
    select 1 from pg_proc p
    where p.oid = to_regprocedure('private.operational_email_address(jsonb,uuid)')
      and p.prosecdef and p.provolatile = 's'
      and pg_get_userbyid(p.proowner) = 'postgres'
      and p.proconfig = array['search_path=""']::text[]
      and p.proacl = array['postgres=X/postgres']::aclitem[]
      and md5(regexp_replace(p.prosrc, '[[:space:]]+', ' ', 'g')) = '3151685246fd4fcfad310f4a3bcac4ed'
  ) then
    raise check_violation using message = 'Operational work-first recipient resolver dependency drift.';
  end if;
end $dependency$;

-- Start disabled on the existing private audited singleton. The preference
-- cutoff changes priority for new jobs, leaving the earlier delivery cohort.
alter table private.operational_email_delivery_control
  add column operational_work_first_since timestamptz,
  add constraint operational_work_first_requires_cohort check (
    operational_work_first_since is null
    or (isfinite(operational_work_first_since) and guarded_enabled
      and work_email_since is not null and work_email_until is not null
      and operational_work_first_since >= work_email_since)
  );

create function private.guard_operational_work_first_cutoff()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.operational_work_first_since is null then return new; end if;

  if tg_op = 'INSERT' then
    raise check_violation using message = 'Establish the guarded work email window before preferring work addresses.';
  end if;

  if old.operational_work_first_since is not null and (
    not new.guarded_enabled
    or new.work_email_since is distinct from old.work_email_since
    or new.work_email_until is distinct from old.work_email_until
    or (old.work_email_continuous and not new.work_email_continuous)
  ) then
    new.operational_work_first_since := null;
  elsif new.operational_work_first_since is distinct from old.operational_work_first_since
    and not coalesce(new.guarded_enabled and new.work_email_since <= statement_timestamp()
      and new.operational_work_first_since >= statement_timestamp()
      and (new.work_email_continuous or new.operational_work_first_since < new.work_email_until), false) then
    raise check_violation using message = 'Work-first delivery requires a current guarded window and a fresh cutoff.';
  end if;

  return new;
end $$;

revoke all on function private.guard_operational_work_first_cutoff()
  from public, anon, authenticated, service_role;

create trigger operational_email_work_first_cutoff_guard
  before insert or update of guarded_enabled, work_email_since, work_email_until, work_email_continuous, operational_work_first_since
  on private.operational_email_delivery_control
  for each row execute function private.guard_operational_work_first_cutoff();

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

commit;
