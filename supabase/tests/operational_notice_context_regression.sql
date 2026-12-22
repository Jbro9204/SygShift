-- Only within the disposable mail fixture's outer transaction. Extend its
-- minimal records with the source columns read by the notice helper.
create table public.sites(id uuid primary key, name text not null, address_line_1 text);
create table public.posts(id uuid primary key, site_id uuid not null references public.sites, name text not null);
alter table public.shifts add column post_id uuid references public.posts, add column notes text;
alter table public.schedules add column published_at timestamptz;
alter table public.employee_notifications add column created_at timestamptz not null default clock_timestamp(),
  add column body text default 'Private fixture task';

do $notices$
declare
  employee constant uuid := '23000000-0000-4000-8000-000000000001';
  other_employee constant uuid := '23000000-0000-4000-8000-000000000003';
  clock_employee constant uuid := '12000000-0000-4000-8000-000000000001';
  clock_exception constant uuid := '12000000-0000-4000-8000-000000000104';
  announcement constant uuid := '12000000-0000-4000-8000-000000000105';
  call_off constant uuid := '24000000-0000-4000-8000-000000000101';
  coverage constant uuid := '12000000-0000-4000-8000-000000000112';
  prior_week constant uuid := gen_random_uuid();
  fixture_site constant uuid := gen_random_uuid();
  fixture_post constant uuid := gen_random_uuid();
  site_name constant text := 'Synthetic site ' || repeat('X',80);
  post_name constant text := 'Synthetic post ' || repeat('Y',80);
  source_id uuid;
  recipient uuid;
  notice uuid;
  kind text;
  lane text;
  sent_for timestamptz;
  claim jsonb;
  expected jsonb;
begin
  foreach kind in array array['anon','authenticated','service_role'] loop
    assert not has_function_privilege(kind,'private.system_notice_fields(jsonb,uuid)','execute');
    assert has_function_privilege(kind,'public.service_claim_operational_email_recipient(uuid,text,uuid)','execute')=(kind='service_role');
  end loop;
  assert (select not prosecdef and provolatile='s' and proconfig=array['search_path=""']::text[]
    from pg_proc where oid='private.system_notice_fields(jsonb,uuid)'::regprocedure);

  -- Restore the synthetic operator disabled by the preceding ticket test.
  update private.employee_accounts set disabled_at=null where employee_id=employee;
  insert into public.sites values(fixture_site,site_name,'Private fixture address');
  insert into public.posts values(fixture_post,fixture_site,post_name);
  update public.shifts set post_id=fixture_post,notes='Private fixture notes' where id=coverage;
  update public.timekeeping_operational_exceptions set shift_id=coverage where id=clock_exception;
  update public.announcements set published_at=statement_timestamp(),shift_id=coverage,body='Private fixture announcement'
    where id=announcement;
  -- Historical fixture only. No publication function runs or existing schedule changes.
  insert into public.schedules(id,week_starts_on,published_at) values(prior_week,'2026-12-06','2026-12-01T12:00Z');

  foreach kind in array array['announcement_published','schedule_published','call_off_supervisor_alert',
    'automatic_clock_out_employee','direct_employee_notification'] loop
    if kind='direct_employee_notification' then
      recipient:=employee;
      lane:='employee';
      notice:=pg_temp.queue_system_fixture(lane,'sygtasks',recipient);
      select n.created_at into strict sent_for from public.employee_notifications n
        join public.employee_notification_email_deliveries d on d.notification_id=n.id where d.id=notice;
    else
      recipient:=case when kind='automatic_clock_out_employee' then clock_employee else employee end;
      lane:=case when kind='automatic_clock_out_employee' then 'timekeeping' else 'general' end;
      source_id:=case kind when 'announcement_published' then announcement when 'schedule_published' then prior_week
        when 'call_off_supervisor_alert' then call_off else clock_exception end;
      notice:=gen_random_uuid();
      insert into private.notification_outbox(id,message_type,aggregate_id,attempt_count,attempted_at,created_at,payload)
        values(notice,kind,source_id,1,statement_timestamp(),statement_timestamp(),
          '{"body":"Private fixture body","site":"Forged","week":"1900-01-01","reason":"Private fixture absence"}')
        returning created_at into sent_for;
    end if;
    claim:=pg_temp.claim_preference_fixture(notice,lane,recipient);
    expected:=jsonb_build_object('eventAt',sent_for,'messageType',kind);
    if kind='schedule_published' then
      expected:=expected || '{"week":"2026-12-06"}'::jsonb;
    elsif kind<>'direct_employee_notification' then
      expected:=expected || jsonb_build_object('site',left(site_name,80),'post',left(post_name,80));
    end if;
    assert claim->>'state'='send' and claim->>'workEmailApproved'='true'
      and claim->>'workEmailScope'=(case when lane='employee' then 'sygtasks' else 'operational' end);
    assert claim->'systemContext'=expected and not claim ? 'ticketContext'
      and claim::text !~ '(Private fixture|Forged)', 'Unexpected notice context for ' || kind;
    perform public.service_record_operational_email_recipient_result(notice,lane,recipient,(claim->>'attemptId')::uuid,'accepted');
    claim:=pg_temp.claim_preference_fixture(notice,lane,recipient);
    assert claim->>'state'='accepted' and not claim ? 'systemContext','Replayed accepted mail context';
  end loop;

  -- Existing work claims without a published source cannot disclose a draft week.
  notice:=pg_temp.queue_preference_fixture(gen_random_uuid(),'schedule_published','12000000-0000-4000-8000-000000000102');
  claim:=pg_temp.claim_preference_fixture(notice,'general',employee);
  assert claim->'systemContext'=jsonb_build_object('messageType','schedule_published','eventAt',statement_timestamp());
  claim:=pg_temp.claim_preference_fixture(notice,'general',employee);
  assert claim->>'state'='held' and not claim ? 'systemContext';
  claim:=pg_temp.claim_preference_fixture(pg_temp.ticket_email_job('support_ticket_message'),'support',employee);
  assert claim->'ticketContext'->>'excerpt'='Ready for a second check.' and not claim ? 'systemContext';
  claim:=pg_temp.claim_preference_fixture(pg_temp.queue_system_fixture('employee','corrective_action',employee),'employee',employee);
  assert claim->>'email'='operator@example.test' and not claim ? 'systemContext';

  notice:=pg_temp.queue_preference_fixture(gen_random_uuid(),'automatic_clock_out_employee',clock_exception);
  perform public.service_resolve_operational_email_recipients(notice,'timekeeping');
  begin
    perform public.service_claim_operational_email_recipient(notice,'timekeeping',other_employee);
    raise exception 'Unrelated employee received the clock exception';
  exception when insufficient_privilege then null;
  end;
  notice:=pg_temp.queue_preference_fixture(gen_random_uuid(),'call_off_supervisor_alert',call_off);
  perform public.service_resolve_operational_email_recipients(notice,'general');
  update public.call_off_reports set canceled_at=statement_timestamp() where id=call_off;
  claim:=public.service_claim_operational_email_recipient(notice,'general',employee);
  assert claim->>'state'='suppressed' and not claim ? 'systemContext';
  update private.employee_contacts set company_email=null where employee_id=employee;
  claim:=pg_temp.claim_preference_fixture(pg_temp.queue_preference_fixture(gen_random_uuid(),'announcement_published',announcement),'general',employee);
  assert claim->>'email'='operator@example.test' and not claim ? 'systemContext';
  update private.employee_contacts set company_email='broken' where employee_id=employee;
  claim:=pg_temp.claim_preference_fixture(pg_temp.queue_system_fixture('employee','sygtasks',employee),'employee',employee);
  assert claim->>'state'='suppressed' and not claim ? 'systemContext';
  assert not exists(select 1 from private.operational_email_delivery_ledger l
    where to_jsonb(l)::text ~ '(systemContext|Synthetic site|Synthetic post|Private fixture)');
end
$notices$;
