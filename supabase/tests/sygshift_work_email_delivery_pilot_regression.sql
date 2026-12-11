-- Runs inside the isolated fixture's single rollback transaction. These are
-- the announcement and identity fields the earlier fixture did not need.
alter table public.employees add column username text;
alter table public.announcements
  add column created_by uuid,
  add column published_at timestamptz,
  add column expires_at timestamptz,
  add column template_key text,
  add column template_fields jsonb,
  add column recipient_roles public.app_role[] default array['admin']::public.app_role[],
  add column requires_armed boolean default false,
  add column root_announcement_id uuid,
  add column content_version integer,
  add column acknowledgment_mode text default 'informational',
  add column delivery_channels text[] default array['email','employee_home']::text[],
  add column audience_mode text not null default 'roles',
  add constraint announcements_audience_mode_check check (audience_mode='roles');
alter table private.announcement_recipient_snapshots
  add column employee_home_enabled boolean not null default false,
  add column workspace_alert_enabled boolean not null default false,
  add column audience_mode text default 'roles';
alter table private.notification_outbox alter column id set default gen_random_uuid();
alter table private.notification_outbox alter column available_at set default clock_timestamp();
alter table private.notification_outbox alter column attempt_count set default 0;
alter table private.notification_outbox add unique(idempotency_key);

create or replace function auth.uid() returns uuid language sql stable as $$
  select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid
$$;
create or replace function private.current_employee_id() returns uuid language sql stable as $$
  select employee_id from private.employee_accounts where auth_user_id=auth.uid()
$$;
create function public.has_mfa() returns boolean language sql stable as $$
  select coalesce(current_setting('pilot.fixture.mfa',true)='on',false)
$$;
create function public.has_effective_permission(text) returns boolean language sql stable as $$
  select $1='announcements.send' and coalesce(current_setting('pilot.fixture.send',true)='on',false)
$$;

-- INSTALL REVIEWED PILOT SQL HERE

create trigger announcements_enqueue_published after insert or update of published_at on public.announcements
for each row execute function private.enqueue_published_announcement();

insert into public.employees(id,username,role,status) values
  ('23000000-0000-4000-8000-000000000001','pilotoperator','admin','active'),
  ('23000000-0000-4000-8000-000000000002','pilotrecipient','admin','active'),
  ('23000000-0000-4000-8000-000000000003','pilotother','admin','active');
insert into auth.users(id) values
  ('23000000-0000-4000-8000-000000000011'),('23000000-0000-4000-8000-000000000012'),('23000000-0000-4000-8000-000000000013');
insert into private.employee_accounts(employee_id,auth_user_id) values
  ('23000000-0000-4000-8000-000000000001','23000000-0000-4000-8000-000000000011'),
  ('23000000-0000-4000-8000-000000000002','23000000-0000-4000-8000-000000000012'),
  ('23000000-0000-4000-8000-000000000003','23000000-0000-4000-8000-000000000013');
insert into private.employee_contacts(employee_id,personal_email,company_email) values
  ('23000000-0000-4000-8000-000000000001','operator@example.test','pilotoperator@guardianshipsecurity.net'),
  ('23000000-0000-4000-8000-000000000002','participant@example.test',null),
  ('23000000-0000-4000-8000-000000000003','other@example.test',null);
update private.operational_email_delivery_control set guarded_enabled=true where id;

set local request.jwt.claim.role='authenticated';
set local request.jwt.claim.sub='23000000-0000-4000-8000-000000000011';
set local pilot.fixture.mfa='on';
set local pilot.fixture.send='on';

do $$ begin
  assert not has_table_privilege('authenticated','private.sygshift_work_email_pilot','select,insert,update,delete'),'Activation is private';
end $$;
set local role authenticated;

do $$ begin
  assert (public.sygshift_work_email_delivery_pilot(false)->>'state')='unavailable','Pilot is inactive after installation';
  assert not has_function_privilege('anon','public.sygshift_work_email_delivery_pilot(boolean)','execute'),'Anonymous callers are blocked';
  assert not has_function_privilege('service_role','public.sygshift_work_email_delivery_pilot(boolean)','execute'),'Service role cannot initiate pilot';
  begin
    perform public.sygshift_work_email_delivery_pilot(true);
    raise exception 'Unarmed pilot was accepted';
  exception when insufficient_privilege then null;
  end;
end $$;

reset role;
update private.sygshift_work_email_pilot set
  operator_employee_id='23000000-0000-4000-8000-000000000001',
  operator_auth_user_id='23000000-0000-4000-8000-000000000011',
  operator_work_email='pilotoperator@guardianshipsecurity.net',
  participant_employee_id='23000000-0000-4000-8000-000000000002',
  participant_auth_user_id='23000000-0000-4000-8000-000000000012',
  participant_work_email='pilotrecipient@guardianshipsecurity.net',
  armed_at=statement_timestamp(),expires_at=statement_timestamp()+interval '30 minutes'
where id;

do $$ begin
  update private.employee_contacts set personal_email='pilotrecipient@guardianshipsecurity.net'
  where employee_id='23000000-0000-4000-8000-000000000003';
  assert private.sygshift_work_email_pilot_recipient('23000000-0000-4000-8000-000000000002') is null,'Conflicting ownership fails closed';
  update private.employee_contacts set personal_email='other@example.test' where employee_id='23000000-0000-4000-8000-000000000003';
  update private.sygshift_work_email_pilot set participant_auth_user_id='23000000-0000-4000-8000-000000000013' where id;
  assert private.sygshift_work_email_pilot_recipient('23000000-0000-4000-8000-000000000002') is null,'Incorrect identity binding fails closed';
  update private.sygshift_work_email_pilot set participant_auth_user_id='23000000-0000-4000-8000-000000000012' where id;
  update private.employee_contacts set company_email='different@guardianshipsecurity.net'
  where employee_id='23000000-0000-4000-8000-000000000002';
  assert private.sygshift_work_email_pilot_recipient('23000000-0000-4000-8000-000000000002') is null,'Mismatched assigned mailbox fails closed';
  update private.employee_contacts set company_email=null where employee_id='23000000-0000-4000-8000-000000000002';
  insert into private.employee_notification_preferences(employee_id,announcements) values ('23000000-0000-4000-8000-000000000002',false);
  assert private.sygshift_work_email_pilot_recipient('23000000-0000-4000-8000-000000000002')='pilotrecipient@guardianshipsecurity.net',
    'The one authorized delivery test does not use the ordinary announcement subscription';
end $$;

set local role authenticated;
do $$ declare first_run jsonb;
begin
  perform set_config('request.jwt.claim.sub','23000000-0000-4000-8000-000000000013',true);
  begin
    perform public.sygshift_work_email_delivery_pilot(true);
    raise exception 'Unbound admin was accepted';
  exception when insufficient_privilege then null;
  end;
  perform set_config('request.jwt.claim.sub','23000000-0000-4000-8000-000000000011',true);
  perform set_config('pilot.fixture.mfa','off',true);
  begin
    perform public.sygshift_work_email_delivery_pilot(true);
    raise exception 'Missing MFA was accepted';
  exception when insufficient_privilege then null;
  end;
  perform set_config('pilot.fixture.mfa','on',true);
  assert public.sygshift_work_email_delivery_pilot(false)=jsonb_build_object(
    'state','ready','recipients',jsonb_build_array('pilotoperator@guardianshipsecurity.net','pilotrecipient@guardianshipsecurity.net')
  ),'Review lists only the two activated recipients';
  first_run:=public.sygshift_work_email_delivery_pilot(true);
  assert first_run->>'state'='queued','Bound operator can queue the pilot';
  assert public.sygshift_work_email_delivery_pilot(true)=first_run,'Repeated submit returns the first receipt';
end $$;

reset role;
set local request.jwt.claim.role='service_role';
do $$
declare pilot record; queued record; claimed jsonb; recipients jsonb;
begin
  select * into strict pilot from private.sygshift_work_email_pilot where id;
  select * into strict queued from private.notification_outbox o where o.aggregate_id=pilot.announcement_id;
  assert queued.message_type='announcement_published' and queued.aggregate_type='announcement','Normal event router created one outbox job';
  assert array(select employee_id from private.announcement_recipient_snapshots where announcement_id=pilot.announcement_id order by employee_id)
    =array[pilot.operator_employee_id,pilot.participant_employee_id],'The snapshot contains exactly the two approved employee IDs';
  assert not exists(select 1 from private.announcement_recipient_snapshots where announcement_id=pilot.announcement_id
    and (not email_enabled or employee_home_enabled or workspace_alert_enabled)),'Only the email channel is selected';
  assert exists(select 1 from private.audit_events where table_name='sygshift_work_email_pilot'
    and new_record->>'announcement_id'=pilot.announcement_id::text),'Audited run receipt exists';

  begin
    update public.announcements set audience_mode='roles' where id=pilot.announcement_id;
    update private.operational_email_delivery_control set guarded_enabled=false,legacy_pause_until=null where id;
    assert not private.operational_email_claim_allowed('general',queued.id),
      'A changed public marker cannot make the legacy claimant accept a privately bound pilot';
    update private.operational_email_delivery_control set guarded_enabled=true where id;

    update private.notification_outbox set attempt_count=1,attempted_at=clock_timestamp() where id=queued.id;
    perform public.service_resolve_operational_email_recipients(queued.id,'general');
    claimed:=public.service_claim_operational_email_recipient(queued.id,'general',pilot.participant_employee_id);
    assert claimed->>'state'='suppressed' and not claimed ? 'email',
      'An edited pilot must not fall through to an ordinary personal-address claim';

    delete from private.announcement_recipient_snapshots where announcement_id=pilot.announcement_id;
    assert not (select private.announcement_visible_to_current_user(a) from public.announcements a where a.id=pilot.announcement_id),
      'An edited pilot stays hidden even without snapshots for the role-visibility fallback';

    -- Restore the untouched pilot for the ordinary successful-claim checks.
    raise exception using errcode='P0220',message='Roll back isolated marker mutation';
  exception when sqlstate 'P0220' then null;
  end;

  insert into public.announcements(id,kind,audience_mode,delivery_channels) values
    ('23000000-0000-4000-8000-000000000101','general','work_email_pilot',array['email']::text[]);
  insert into private.announcement_recipient_snapshots(announcement_id,employee_id,email_enabled)
  values ('23000000-0000-4000-8000-000000000101',pilot.participant_employee_id,true);
  assert private.operational_email_address(jsonb_build_object('aggregateId','23000000-0000-4000-8000-000000000101',
    'messageType','announcement_published','lane','general'),pilot.participant_employee_id) is null,
    'A pilot marker alone cannot authorize routing without its private receipt';

  update private.operational_email_delivery_control set guarded_enabled=false,legacy_pause_until=null where id;
  assert not private.operational_email_claim_allowed('general',queued.id),'The legacy role-expanding claimant cannot claim an unprocessed pilot';
  update private.operational_email_delivery_control set guarded_enabled=true where id;
  perform set_config('sygshift.operational_email_claim_lane','general',true);
  assert private.operational_email_claim_allowed('general',queued.id),'The guarded claimant can claim this pilot';
  update private.notification_outbox set attempt_count=1,attempted_at=clock_timestamp() where id=queued.id;
  recipients:=public.service_resolve_operational_email_recipients(queued.id,'general')->'recipientEmployeeIds';
  assert recipients=jsonb_build_array(pilot.operator_employee_id,pilot.participant_employee_id),'The actual delivery ledger retains exactly the approved IDs';
  claimed:=public.service_claim_operational_email_recipient(queued.id,'general',pilot.operator_employee_id);
  assert claimed->>'email'='pilotoperator@guardianshipsecurity.net' and claimed->>'workEmailApproved'='true','The genuine worker claim approves only the exact work address';
  begin
    perform public.service_claim_operational_email_recipient(queued.id,'general','23000000-0000-4000-8000-000000000003');
    raise exception 'A third recipient could claim a pilot';
  exception when insufficient_privilege then null;
  end;
  assert private.operational_email_address(jsonb_build_object('jobId',queued.id,'aggregateId',pilot.announcement_id,
    'messageType','announcement_published','lane','general'),pilot.participant_employee_id)='pilotrecipient@guardianshipsecurity.net',
    'A verified one-run binding can use the participant work mailbox while the profile field is blank';

  insert into private.announcement_recipient_snapshots(announcement_id,employee_id,email_enabled)
  values ('12000000-0000-4000-8000-000000000105',pilot.participant_employee_id,true);
  assert private.operational_email_address(jsonb_build_object('aggregateId','12000000-0000-4000-8000-000000000105',
    'messageType','announcement_published','lane','general'),pilot.participant_employee_id) is null,
    'An ordinary announcement retains the participant opt-out';

  update private.sygshift_work_email_pilot set canceled_at=clock_timestamp() where id;
  claimed:=public.service_claim_operational_email_recipient(queued.id,'general',pilot.participant_employee_id);
  assert claimed->>'state'='suppressed' and not claimed ? 'email','Cancel suppresses an outstanding claim without personal fallback';
end $$;
