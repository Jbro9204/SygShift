-- Synthetic data only; the native test harness wraps everything in one rollback.
create function pg_temp.queue_system_fixture(lane text, kind text, recipient uuid, category text default 'technical',
  confidential boolean default false, route text default 'admin.maintenance.manage')
returns uuid language plpgsql as $$
declare job uuid := gen_random_uuid(); source uuid := gen_random_uuid();
begin
  if lane='support' then
    insert into public.support_tickets(id,submitted_by,category,confidential,route_permission)
      values(source,recipient,category,confidential,route);
    insert into public.support_ticket_notifications(id,ticket_id,recipient_employee_id,message_type,attempt_count,attempted_at,created_at)
      values(job,source,recipient,kind,1,statement_timestamp(),statement_timestamp());
  elsif lane='employee' then
    insert into public.employee_notifications(id,recipient_employee_id,source_type) values(source,recipient,kind);
    insert into public.employee_notification_email_deliveries(id,notification_id,recipient_employee_id,attempt_count,attempted_at,created_at)
      values(job,source,recipient,1,statement_timestamp(),statement_timestamp());
  else
    raise exception 'Unexpected synthetic lane';
  end if;
  return job;
end $$;

update private.operational_email_delivery_control
set work_email_since=statement_timestamp(),work_email_until=statement_timestamp()+interval '1 hour',
  work_email_continuous=true, operational_work_first_since=statement_timestamp()
where id;

do $$
declare employee constant uuid := '23000000-0000-4000-8000-000000000001';
begin
  assert (select system_work_first_since is null from private.operational_email_delivery_control where id);
  assert pg_temp.claim_preference_fixture(pg_temp.queue_system_fixture('employee','sygtasks',employee),
    'employee',employee)->>'email'='operator@example.test', 'No change until activation';
  perform set_config('fixture.previous_job',pg_temp.queue_system_fixture('support','support_ticket_opened',employee)::text,true);
  begin
    update private.operational_email_delivery_control set system_work_first_since=statement_timestamp()-interval '1 second' where id;
    raise exception 'Accepted a backdated system email cutoff';
  exception when check_violation then null;
  end;
end $$;

update private.operational_email_delivery_control set system_work_first_since=statement_timestamp(),
  reason='Synthetic system work-first test',changed_at=clock_timestamp() where id;

do $$
declare
  employee constant uuid := '23000000-0000-4000-8000-000000000001';
  other_employee constant uuid := '23000000-0000-4000-8000-000000000003';
  notice constant uuid := '12000000-0000-4000-8000-000000000105';
  personal_mail constant text := 'operator@example.test';
  company_mail constant text := 'pilotoperator@guardianshipsecurity.net';
  job uuid; claim jsonb; kind text; address text;
begin
  assert exists(select 1 from private.audit_events where table_name='operational_email_delivery_control'
    and old_record->>'system_work_first_since' is null and new_record->>'system_work_first_since' is not null);
  assert pg_temp.claim_preference_fixture(current_setting('fixture.previous_job')::uuid,'support',employee)->>'email'=personal_mail,
    'Existing queued support jobs retain their previous route';
  assert pg_temp.claim_preference_fixture('24000000-0000-4000-8000-000000000001','general',employee)->>'state'='accepted',
    'Prior accepted attempt is never replayed';

  foreach kind in array array['support_ticket_opened','support_ticket_message','support_ticket_status','support_ticket_assigned'] loop
    job:=pg_temp.queue_system_fixture('support',kind,employee);
    claim:=pg_temp.claim_preference_fixture(job,'support',employee);
    assert claim->>'email'=company_mail and claim->>'workEmailApproved'='true' and claim->>'workEmailScope'='support',
      'Routine ticket events use one scoped, work-only claim';
    perform public.service_record_operational_email_recipient_result(job,'support',employee,(claim->>'attemptId')::uuid,'unknown');
    assert pg_temp.claim_preference_fixture(job,'support',employee)->>'state'='held','Unknown outcome cannot retry to personal';
  end loop;

  job:=pg_temp.queue_system_fixture('employee','sygtasks',employee);
  claim:=pg_temp.claim_preference_fixture(job,'employee',employee);
  assert claim->>'email'=company_mail and claim->>'workEmailApproved'='true' and claim->>'workEmailScope'='sygtasks';
  perform public.service_record_operational_email_recipient_result(job,'employee',employee,(claim->>'attemptId')::uuid,'suppressed');
  assert pg_temp.claim_preference_fixture(job,'employee',employee)->>'state'='suppressed','No retry after provider suppression';

  job:=pg_temp.queue_system_fixture('employee','sygtasks',employee);
  perform public.service_resolve_operational_email_recipients(job,'employee');
  update public.employee_notifications set resolved_at=statement_timestamp()
    where id=(select notification_id from public.employee_notification_email_deliveries where id=job);
  assert pg_temp.claim_preference_fixture(job,'employee',employee)->>'state'='suppressed','Re-check live task source before send';

  foreach kind in array array['direct','accountability_writeup','corrective_action','unknown'] loop
    claim:=pg_temp.claim_preference_fixture(pg_temp.queue_system_fixture('employee',kind,employee),'employee',employee);
    assert claim->>'email'=personal_mail and not claim ? 'workEmailApproved','Manual and protected mail retains its route';
  end loop;
  foreach kind in array array['human_resources','benefits_leave','payroll','account_access','client_request'] loop
    claim:=pg_temp.claim_preference_fixture(pg_temp.queue_system_fixture('support','support_ticket_status',employee,kind),'support',employee);
    assert claim->>'email'=personal_mail and not claim ? 'workEmailApproved','Protected ticket destinations are unchanged';
  end loop;
  claim:=pg_temp.claim_preference_fixture(pg_temp.queue_system_fixture('support','support_ticket_status',employee,'technical',true),'support',employee);
  assert claim->>'email'=personal_mail and not claim ? 'workEmailApproved','Confidential support tickets never extend to work mail';
  claim:=pg_temp.claim_preference_fixture(pg_temp.queue_system_fixture('support','support_ticket_status',employee,'other',false,'hr.people.manage'),'support',employee);
  assert claim->>'email'=personal_mail and not claim ? 'workEmailApproved','Protected route is independently excluded';

  foreach address in array array['broken', 'someone@external.test', 'dispatch@guardianshipsecurity.net',
    'a b@guardianshipsecurity.net', 'a..b@guardianshipsecurity.net', 'a,b@guardianshipsecurity.net'] loop
    update private.employee_contacts set company_email=address where employee_id=employee;
    claim:=pg_temp.claim_preference_fixture(pg_temp.queue_preference_fixture(gen_random_uuid(),'announcement_published',notice),'general',employee);
    assert claim->>'state'='suppressed' and not claim ? 'email','Assigned but unsafe work address must not leak to personal mail';
  end loop;
  update private.employee_contacts set company_email=company_mail where employee_id in (employee,other_employee);
  claim:=pg_temp.claim_preference_fixture(pg_temp.queue_system_fixture('employee','sygtasks',employee),'employee',employee);
  assert claim->>'state'='suppressed' and not claim ? 'email','Duplicate work address fails closed';
  update private.employee_contacts set company_email=null where employee_id=other_employee;
  update private.employee_notification_preferences set announcements=false where employee_id=employee;
  claim:=pg_temp.claim_preference_fixture(pg_temp.queue_preference_fixture(gen_random_uuid(),'announcement_published',notice),'general',employee);
  assert claim->>'state'='suppressed' and not claim ? 'email','Opt-out still wins';
  update private.employee_notification_preferences set announcements=true where employee_id=employee;
  claim:=pg_temp.claim_preference_fixture(pg_temp.queue_preference_fixture(gen_random_uuid(),'announcement_published',notice),'general',employee);
  assert claim->>'email'=company_mail and claim->>'workEmailScope'='operational';
  foreach address in array array[null,'  ']::text[] loop
    update private.employee_contacts set company_email=address where employee_id=employee;
    claim:=pg_temp.claim_preference_fixture(pg_temp.queue_system_fixture('employee','sygtasks',employee),'employee',employee);
    assert claim->>'email'=personal_mail and not claim ? 'workEmailApproved','Only a missing work address allows personal delivery';
  end loop;
  update private.employee_contacts set company_email=company_mail,personal_email=null where employee_id=employee;
  claim:=pg_temp.claim_preference_fixture(pg_temp.queue_system_fixture('support','support_ticket_message',employee),'support',employee);
  assert claim->>'email'=company_mail and claim->>'workEmailApproved'='true','Work-only recipient remains eligible';
  update private.employee_contacts set personal_email=personal_mail where employee_id=employee;

  update private.operational_email_delivery_control set system_work_first_since=null where id;
  claim:=pg_temp.claim_preference_fixture(pg_temp.queue_system_fixture('employee','sygtasks',employee),'employee',employee);
  assert claim->>'email'=personal_mail and not claim ? 'workEmailApproved','Rollback restores previous task route';
  claim:=pg_temp.claim_preference_fixture(pg_temp.queue_preference_fixture(gen_random_uuid(),'announcement_published',notice),'general',employee);
  assert claim->>'email'=company_mail,'Rollback preserves earlier announcement policy';
  update private.operational_email_delivery_control set system_work_first_since=statement_timestamp() where id;
  update private.operational_email_delivery_control set work_email_continuous=false where id;
  assert (select system_work_first_since is null from private.operational_email_delivery_control where id),
    'Reverting the earlier cohort also clears the strict route';
end $$;

update private.operational_email_delivery_control
set work_email_continuous=true,operational_work_first_since=statement_timestamp() where id;
update private.operational_email_delivery_control set system_work_first_since=statement_timestamp() where id;
