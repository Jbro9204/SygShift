-- Extend the existing isolated pilot fixture in its single rollback transaction.
create function pg_temp.queue_preference_fixture(test_id uuid, kind text, source_id uuid, recipient uuid default null)
returns uuid language sql as $$
  insert into private.notification_outbox(id,message_type,aggregate_id,recipient_employee_id,attempt_count,attempted_at,created_at)
  values(test_id,kind,source_id,recipient,1,statement_timestamp(),statement_timestamp()) returning id;
$$;

create function pg_temp.claim_preference_fixture(test_id uuid, lane text, recipient uuid)
returns jsonb language plpgsql as $$
begin
  perform public.service_resolve_operational_email_recipients(test_id,lane);
  return public.service_claim_operational_email_recipient(test_id,lane,recipient);
end $$;

do $$ begin
  assert (select operational_work_first_since is null from private.operational_email_delivery_control where id),
    'Migration leaves work-first inactive';
  assert not has_table_privilege('service_role','private.operational_email_delivery_control','update')
    and not has_table_privilege('authenticated','private.operational_email_delivery_control','update')
    and not has_table_privilege('anon','private.operational_email_delivery_control','update'),
    'The existing control remains private';
  begin
    update private.operational_email_delivery_control set operational_work_first_since=statement_timestamp() where id;
    raise exception 'Activation without a current work window was accepted';
  exception when check_violation then null;
  end;
end $$;

update private.operational_email_delivery_control
set work_email_since=statement_timestamp(),work_email_until=statement_timestamp()+interval '1 hour'
where id;

do $$
declare
  employee constant uuid := '23000000-0000-4000-8000-000000000001';
  notice constant uuid := '12000000-0000-4000-8000-000000000105';
  accepted_job constant uuid := '24000000-0000-4000-8000-000000000001';
  before_cutoff_job constant uuid := '24000000-0000-4000-8000-000000000002';
  claim jsonb;
begin
  insert into private.announcement_recipient_snapshots(announcement_id,employee_id,email_enabled) values(notice,employee,true);
  perform pg_temp.queue_preference_fixture(accepted_job,'announcement_published',notice);
  claim := pg_temp.claim_preference_fixture(accepted_job,'general',employee);
  assert claim->>'email'='operator@example.test' and not claim ? 'workEmailApproved',
    'Personal still wins with both contacts when work-first is inactive';
  perform public.service_record_operational_email_recipient_result(accepted_job,'general',employee,(claim->>'attemptId')::uuid,'accepted');
  perform pg_temp.queue_preference_fixture(before_cutoff_job,'announcement_published',notice);

  begin
    update private.operational_email_delivery_control set operational_work_first_since=statement_timestamp()-interval '1 second' where id;
    raise exception 'A backdated preference cutoff was accepted';
  exception when check_violation then null;
  end;
  begin
    update private.operational_email_delivery_control set operational_work_first_since=work_email_until where id;
    raise exception 'A preference cutoff outside the finite work window was accepted';
  exception when check_violation then null;
  end;
end $$;

update private.operational_email_delivery_control
set operational_work_first_since=statement_timestamp(),changed_at=clock_timestamp(),reason='Synthetic operational work-first activation'
where id;

do $$
declare
  employee constant uuid := '23000000-0000-4000-8000-000000000001';
  other_employee constant uuid := '23000000-0000-4000-8000-000000000003';
  notice constant uuid := '12000000-0000-4000-8000-000000000105';
  accepted_job constant uuid := '24000000-0000-4000-8000-000000000001';
  before_cutoff_job constant uuid := '24000000-0000-4000-8000-000000000002';
  after_cutoff_job constant uuid := '24000000-0000-4000-8000-000000000003';
  call_off constant uuid := '24000000-0000-4000-8000-000000000101';
  time_employee constant uuid := '12000000-0000-4000-8000-000000000001';
  company_mail constant text := 'pilotoperator@guardianshipsecurity.net';
  personal_mail constant text := 'operator@example.test';
  claim jsonb;
  pilot record;
  pilot_job jsonb;
begin
  assert exists(select 1 from private.audit_events where table_name='operational_email_delivery_control'
    and old_record->>'operational_work_first_since' is null and new_record->>'operational_work_first_since' is not null),
    'The existing control audit records the new cutoff';
  claim := pg_temp.claim_preference_fixture(before_cutoff_job,'general',employee);
  assert claim->>'email'=personal_mail and not claim ? 'workEmailApproved', 'Older unclaimed jobs keep personal-first routing';
  assert pg_temp.claim_preference_fixture(accepted_job,'general',employee)->>'state'='accepted', 'An accepted attempt is not replayed';

  perform pg_temp.queue_preference_fixture(after_cutoff_job,'announcement_published',notice);
  claim := pg_temp.claim_preference_fixture(after_cutoff_job,'general',employee);
  assert claim->>'email'=company_mail and claim->>'workEmailApproved'='true', 'An eligible new notice uses one approved work address';
  assert pg_temp.claim_preference_fixture(after_cutoff_job,'general',employee)->>'state'='held', 'An unresolved work attempt is held instead of sent to personal email';

  claim := pg_temp.claim_preference_fixture(pg_temp.queue_preference_fixture('24000000-0000-4000-8000-000000000004',
    'schedule_published','12000000-0000-4000-8000-000000000102'),'general',employee);
  assert claim->>'email'=company_mail and claim->>'workEmailApproved'='true', 'An eligible schedule still uses the same company proof';

  insert into public.call_off_reports(id,shift_id,employee_id,replacement_needed) values
    (call_off,'12000000-0000-4000-8000-000000000112',other_employee,true);
  claim := pg_temp.claim_preference_fixture(pg_temp.queue_preference_fixture('24000000-0000-4000-8000-000000000010',
    'call_off_supervisor_alert',call_off),'general',employee);
  assert claim->>'email'=company_mail and claim->>'workEmailApproved'='true', 'An eligible supervisor call-off keeps the existing company proof';

  claim := pg_temp.claim_preference_fixture(pg_temp.queue_preference_fixture('24000000-0000-4000-8000-000000000011',
    'automatic_clock_out_employee','12000000-0000-4000-8000-000000000104'),'timekeeping',time_employee);
  assert claim->>'email'='person.work@guardianshipsecurity.net' and claim->>'workEmailApproved'='true',
    'An eligible automatic clock-out keeps the existing company proof';

  update private.employee_contacts set company_email=company_mail where employee_id=other_employee;
  claim := pg_temp.claim_preference_fixture(pg_temp.queue_preference_fixture('24000000-0000-4000-8000-000000000005',
    'announcement_published',notice),'general',employee);
  assert claim->>'email'=personal_mail and not claim ? 'workEmailApproved', 'A conflicting company address falls back to verified personal email';
  update private.employee_contacts set company_email=null where employee_id=other_employee;
  update private.employee_contacts set personal_email=personal_mail where employee_id=other_employee;
  claim := pg_temp.claim_preference_fixture(pg_temp.queue_preference_fixture('24000000-0000-4000-8000-000000000012',
    'announcement_published',notice),'general',employee);
  assert claim->>'state'='suppressed' and not claim ? 'email', 'An ambiguous personal identity still fails closed';
  update private.employee_contacts set personal_email='other@example.test' where employee_id=other_employee;
  update private.employee_contacts set company_email=null where employee_id=employee;
  claim := pg_temp.claim_preference_fixture(pg_temp.queue_preference_fixture('24000000-0000-4000-8000-000000000006',
    'announcement_published',notice),'general',employee);
  assert claim->>'email'=personal_mail and not claim ? 'workEmailApproved', 'An employee without a company address still receives the notice';
  update private.employee_contacts set company_email=company_mail where employee_id=employee;

  insert into private.employee_notification_preferences(employee_id,announcements) values(employee,false);
  claim := pg_temp.claim_preference_fixture(pg_temp.queue_preference_fixture('24000000-0000-4000-8000-000000000007',
    'announcement_published',notice),'general',employee);
  assert claim->>'state'='suppressed' and not claim ? 'email', 'Opted-out normal notices stay suppressed';
  update private.employee_notification_preferences set announcements=true where employee_id=employee;
  claim := pg_temp.claim_preference_fixture(pg_temp.queue_preference_fixture('24000000-0000-4000-8000-000000000008',
    'document_signature_required','12000000-0000-4000-8000-000000000109',employee),'general',employee);
  assert claim->>'email'=personal_mail and not claim ? 'workEmailApproved', 'The new precedence does not extend company routing to protected types';

  select * into strict pilot from private.sygshift_work_email_pilot where id;
  select jsonb_build_object('aggregateId',pilot.announcement_id,'jobId',o.id,'messageType',o.message_type,'lane','general')
  into strict pilot_job from private.notification_outbox o where o.aggregate_id=pilot.announcement_id;
  assert private.operational_email_address(pilot_job,pilot.participant_employee_id)='pilotrecipient@guardianshipsecurity.net',
    'The private pilot still uses its authorized mailbox instead of changing ordinary preferences';
  update private.sygshift_work_email_pilot set canceled_at=clock_timestamp() where id;
  assert private.operational_email_address(pilot_job,employee) is null, 'Canceled pilot does not use general work-first routing';

  update private.operational_email_delivery_control set operational_work_first_since=null where id;
  claim := pg_temp.claim_preference_fixture(pg_temp.queue_preference_fixture('24000000-0000-4000-8000-000000000009',
    'announcement_published',notice),'general',employee);
  assert claim->>'email'=personal_mail, 'Disabling the preference restores personal-first without changing the fallback';
  update private.operational_email_delivery_control set operational_work_first_since=statement_timestamp() where id;
  update private.operational_email_delivery_control set guarded_enabled=false where id;
  update private.operational_email_delivery_control set guarded_enabled=true where id;
  assert (select operational_work_first_since is null from private.operational_email_delivery_control where id),
    'Existing guarded rollback cannot quietly reactivate the preference';
end $$;
