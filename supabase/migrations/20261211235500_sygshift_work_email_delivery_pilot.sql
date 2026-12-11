begin;

-- This operator-armed receipt is inactive by default. The only public entry
-- point accepts a review/submit flag, never a recipient, subject, or body.
create table private.sygshift_work_email_pilot (
  id boolean primary key default true check (id),
  operator_employee_id uuid references public.employees(id) on delete restrict,
  operator_auth_user_id uuid,
  operator_work_email text,
  participant_employee_id uuid references public.employees(id) on delete restrict,
  participant_auth_user_id uuid,
  participant_work_email text,
  armed_at timestamptz,
  expires_at timestamptz,
  canceled_at timestamptz,
  announcement_id uuid unique references public.announcements(id) on delete restrict,
  constraint sygshift_work_email_pilot_bindings check (
    num_nonnulls(operator_employee_id,operator_auth_user_id,operator_work_email,
      participant_employee_id,participant_auth_user_id,participant_work_email,armed_at,expires_at) in (0,8)
    and (armed_at is null or (
      operator_employee_id<>participant_employee_id and operator_auth_user_id<>participant_auth_user_id
      and operator_work_email<>participant_work_email
      and operator_work_email~'^[a-z][a-z0-9]*@guardianshipsecurity[.]net$'
      and participant_work_email~'^[a-z][a-z0-9]*@guardianshipsecurity[.]net$'
      and isfinite(armed_at) and isfinite(expires_at)
      and expires_at>armed_at and expires_at<=armed_at+interval '1 hour'
    ))
  ),
  check (announcement_id is null or armed_at is not null)
);

alter table private.sygshift_work_email_pilot enable row level security;
alter table private.sygshift_work_email_pilot force row level security;
revoke all on private.sygshift_work_email_pilot from public,anon,authenticated,service_role;
insert into private.sygshift_work_email_pilot default values;

create function private.protect_sygshift_work_email_pilot_receipt()
returns trigger language plpgsql set search_path='' as $$
begin
  if tg_op='DELETE' or (old.announcement_id is not null and (
    (to_jsonb(old)-'canceled_at') is distinct from (to_jsonb(new)-'canceled_at')
    or (old.canceled_at is not null and old.canceled_at is distinct from new.canceled_at)
  )) then raise check_violation using message='The one-run pilot receipt cannot be reused.'; end if;
  return new;
end $$;
revoke all on function private.protect_sygshift_work_email_pilot_receipt() from public,anon,authenticated,service_role;

create trigger sygshift_work_email_pilot_protect_receipt
before update or delete on private.sygshift_work_email_pilot
for each row execute function private.protect_sygshift_work_email_pilot_receipt();

create trigger sygshift_work_email_pilot_audit
after update on private.sygshift_work_email_pilot
for each row execute function private.write_audit_event();

alter table public.announcements
  drop constraint announcements_audience_mode_check,
  add constraint announcements_audience_mode_check check (
    audience_mode in ('everyone','roles','sites','qualified','shift_eligible')
    or (audience_mode='work_email_pilot' and delivery_channels=array['email']::text[]
      and kind='general' and acknowledgment_mode='informational')
  );

create function private.sygshift_work_email_pilot_recipient(target_employee_id uuid)
returns text language sql stable set search_path='' as $$
  select target.mailbox
  from private.sygshift_work_email_pilot pilot
  cross join lateral (values
    (pilot.operator_employee_id,pilot.operator_auth_user_id,pilot.operator_work_email),
    (pilot.participant_employee_id,pilot.participant_auth_user_id,pilot.participant_work_email)
  ) as target(employee_id,auth_user_id,mailbox)
  join public.employees e on e.id=target.employee_id
  join private.employee_accounts a on a.employee_id=e.id and a.auth_user_id=target.auth_user_id
  join auth.users u on u.id=a.auth_user_id
  left join private.employee_contacts contact on contact.employee_id=e.id
  where pilot.id and pilot.canceled_at is null
    and statement_timestamp()>=pilot.armed_at and statement_timestamp()<pilot.expires_at
    and exists(select 1 from private.operational_email_delivery_control c where c.id and c.guarded_enabled)
    and e.id=target_employee_id and e.status='active'
    and target.mailbox=e.username||'@guardianshipsecurity.net'
    and a.disabled_at is null and u.deleted_at is null
    and (u.banned_until is null or u.banned_until<=statement_timestamp())
    and coalesce(nullif(lower(btrim(contact.company_email)),''),target.mailbox)=target.mailbox
    and not exists(select 1 from private.emergency_access_authority x where x.employee_id=e.id and x.access_state<>'active')
    and not exists (
      select 1 from private.employee_contacts other_contact
      join public.employees other_employee on other_employee.id=other_contact.employee_id
      where other_employee.id<>e.id and other_employee.status in('active','leave') and (
        (lower(split_part(btrim(other_contact.company_email),'@',2))='guardianshipsecurity.net'
          and lower(btrim(other_contact.company_email))=target.mailbox)
        or (lower(split_part(btrim(other_contact.personal_email),'@',2))='guardianshipsecurity.net'
          and lower(btrim(other_contact.personal_email))=target.mailbox)
      )
    )
$$;
revoke all on function private.sygshift_work_email_pilot_recipient(uuid) from public,anon,authenticated,service_role;

create function public.sygshift_work_email_delivery_pilot(target_submit boolean default false)
returns jsonb language plpgsql volatile security definer set search_path='' as $$
declare
  pilot private.sygshift_work_email_pilot%rowtype;
  actor_id uuid:=private.current_employee_id();
  new_announcement_id uuid;
  pilot_title constant text:='Work email delivery pilot (test)';
  pilot_body constant text:='This is an authorized SygShift work email delivery test. No action is required.';
begin
  select * into strict pilot from private.sygshift_work_email_pilot where id for update;

  if actor_id is null or actor_id is distinct from pilot.operator_employee_id
    or (select auth.uid()) is distinct from pilot.operator_auth_user_id
    or not coalesce(public.has_effective_permission('announcements.send'),false)
    or not coalesce(public.has_mfa(),false)
    or not exists(select 1 from public.employees e where e.id=actor_id and e.role='admin' and e.status='active') then
    if target_submit is true then raise insufficient_privilege using message='The authorized administrator must complete MFA before running the pilot.'; end if;
    return jsonb_build_object('state','unavailable');
  end if;

  if pilot.announcement_id is not null then
    return jsonb_build_object('state','queued','announcementId',pilot.announcement_id);
  end if;

  if private.sygshift_work_email_pilot_recipient(pilot.operator_employee_id) is null
    or private.sygshift_work_email_pilot_recipient(pilot.participant_employee_id) is null then
    if target_submit is true then raise check_violation using message='Both approved work mailboxes must pass the pilot eligibility checks.'; end if;
    return jsonb_build_object('state','unavailable');
  end if;

  if target_submit is not true then
    return jsonb_build_object('state','ready','recipients',jsonb_build_array(pilot.operator_work_email,pilot.participant_work_email));
  end if;

  new_announcement_id:=gen_random_uuid();
  insert into public.announcements (
    id,kind,title,body,expires_at,created_by,template_key,template_fields,recipient_roles,
    requires_armed,root_announcement_id,content_version,acknowledgment_mode,delivery_channels,audience_mode
  ) values (
    new_announcement_id,'general',pilot_title,pilot_body,pilot.expires_at,actor_id,'general_announcement',
    jsonb_build_object('subject',pilot_title,'message',pilot_body),array['admin']::public.app_role[],
    false,new_announcement_id,1,'informational',array['email']::text[],'work_email_pilot'
  );
  insert into private.announcement_recipient_snapshots (
    announcement_id,employee_id,email_enabled,employee_home_enabled,workspace_alert_enabled,audience_mode
  ) values
    (new_announcement_id,pilot.operator_employee_id,true,false,false,'work_email_pilot'),
    (new_announcement_id,pilot.participant_employee_id,true,false,false,'work_email_pilot');

  update private.sygshift_work_email_pilot set announcement_id=new_announcement_id where id;
  -- Publishing now invokes the normal announcement trigger. The worker sees
  -- the receipt, both snapshots, and the real outbox event in the same commit.
  update public.announcements set published_at=statement_timestamp() where id=new_announcement_id;
  return jsonb_build_object('state','queued','announcementId',new_announcement_id);
end $$;
revoke all on function public.sygshift_work_email_delivery_pilot(boolean) from public,anon,authenticated,service_role;
grant execute on function public.sygshift_work_email_delivery_pilot(boolean) to authenticated;

create or replace function private.announcement_visible_to_current_user(announcement public.announcements)
returns boolean language sql stable security definer set search_path='' as $$
  select exists (
    select 1 from public.employees employee
    where employee.id = private.current_employee_id()
      and employee.status in ('active','leave')
      and announcement.audience_mode <> 'work_email_pilot'
      and not exists(select 1 from private.sygshift_work_email_pilot p where p.announcement_id=announcement.id)
      and announcement.published_at is not null
      and announcement.published_at <= clock_timestamp()
      and (announcement.expires_at is null or announcement.expires_at > clock_timestamp())
      and (
        exists (
          select 1 from private.announcement_recipient_snapshots snapshot
          where snapshot.announcement_id = announcement.id
            and snapshot.employee_id = employee.id
            and (snapshot.employee_home_enabled or snapshot.workspace_alert_enabled)
        )
        or (
          not exists (select 1 from private.announcement_recipient_snapshots snapshot where snapshot.announcement_id = announcement.id)
          and employee.role = any(announcement.recipient_roles)
          and (not announcement.requires_armed or public.has_valid_credential(employee.id,'armed_guard',current_date))
        )
      )
  );
$$;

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
  return coalesce(result,private.operational_work_email_for_job(job,target_employee_id,company_address));
end $$;

-- The old claimant expands announcement roles. This event must never be
-- handed to it if operators have paused the guarded sender during rollback.
create or replace function private.operational_email_claim_allowed(target_lane text,target_job_id uuid)
returns boolean language plpgsql volatile security definer set search_path='' as $$
declare control private.operational_email_delivery_control%rowtype;
begin
  if coalesce((select auth.role()),'')<>'service_role' then return false;end if;
  if not pg_try_advisory_xact_lock(hashtextextended('operational-email-batch:'||target_lane,0)) then return false;end if;
  select * into control from private.operational_email_delivery_control where id;
  if not found then return false;end if;
  if current_setting('sygshift.operational_email_claim_lane',true)=target_lane then return control.guarded_enabled;end if;
  return not control.guarded_enabled and (control.legacy_pause_until is null or control.legacy_pause_until<=statement_timestamp())
    and not exists(select 1 from private.operational_email_delivery_ledger where lane=target_lane and job_id=target_job_id and event='audience')
    and not exists (
      select 1 from private.notification_outbox o join public.announcements a on a.id=o.aggregate_id
      where target_lane='general' and o.id=target_job_id and o.message_type='announcement_published'
        and (a.audience_mode='work_email_pilot'
          or exists(select 1 from private.sygshift_work_email_pilot p where p.announcement_id=a.id))
    );
end $$;

notify pgrst,'reload schema';
commit;
