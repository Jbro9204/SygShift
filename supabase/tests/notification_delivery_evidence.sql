do $test$
declare
  fixture uuid := 'f5000000-0000-4000-8000-000000000001';
  actor uuid := private.current_employee_id();
  failed_job uuid := gen_random_uuid();
  blocked_job uuid := gen_random_uuid();
  notice_id uuid := gen_random_uuid();
  old_body text := 'A qualified guard is needed Dec December 24 at 10:00 AM. Review the shift details and request it if you are available.';
  inbox jsonb;
  report jsonb;
  initial_zone text := current_setting('timezone');
  before_count bigint;
begin
  assert not exists (select from delivery_before a full join private.notification_outbox b using(id)
                     where to_jsonb(a) is distinct from to_jsonb(b)), 'migration rewrote outbox';
  assert (select private.delivery_disposition(o)='held' from private.notification_outbox o
    where id='12000000-0000-4000-8000-000000000201');
  assert (select private.delivery_disposition(o)='no_recipients' from private.notification_outbox o
    where id='12000000-0000-4000-8000-000000000206');
  assert (select private.delivery_disposition(o)='suppressed' from private.notification_outbox o
    where id='12000000-0000-4000-8000-000000000213');
  assert not has_function_privilege('authenticated','private.delivery_disposition(private.notification_outbox)','execute');
  perform set_config('test.permission','yes',true);
  perform set_config('test.mfa','no',true);
  begin perform public.get_notification_center(); assert false; exception when insufficient_privilege then null; end;
  begin perform public.retry_all_failed_notifications(); assert false; exception when insufficient_privilege then null; end;
  perform set_config('test.permission','no',true);
  perform set_config('test.mfa','yes',true);
  begin perform public.get_notification_center(); assert false; exception when insufficient_privilege then null; end;
  perform set_config('test.permission','yes',true);
  before_count := (public.get_operations_report()#>>'{notifications,failed}')::bigint;
  insert into private.notification_outbox(id,aggregate_type,aggregate_id,message_type,attempt_count,failed_at,delivered_at,last_error,available_at)
    values(failed_job,'fixture',fixture,'test_batch_delivery',3,now(),null,'Mailbox rejected notice',now()),
          (gen_random_uuid(),'fixture',fixture,'test_batch_delivery',1,null,now(),null,now()),
          (blocked_job,'fixture',fixture,'test_batch_delivery',1,now(),null,'Suppressed by call-off lifecycle reconciliation',now()),
          (gen_random_uuid(),'fixture',fixture,'test_batch_delivery',1,now(),null,'Held - verify handoff',now()),
          (gen_random_uuid(),'fixture',fixture,'test_batch_delivery',1,now(),null,'No eligible recipients.',now()),
          (gen_random_uuid(),'fixture',fixture,'test_batch_delivery',0,null,null,null,now());
  report:=public.get_operations_report();
  assert (report#>>'{notifications,failed}')::bigint=before_count+1, 'Only a confirmed failure should increase the failed total';
  assert (report#>>'{notifications,held}')::int>=2;
  assert (public.get_notification_center('all','Test batch delivery')#>>'{page,total}')::int=6;
  inbox := public.get_notification_center('failed','Test batch delivery');
  assert inbox#>>'{batches,0,id}'=failed_job::text;
  assert inbox#>>'{batches,0,guidance}' like 'Review the delivery error%';
  assert public.get_notification_center('no_recipients','Test batch delivery')#>>'{batches,0,recipientCount}'='0';
  assert (public.retry_notification_job(blocked_job)->>'retried')::int=0;
  assert (public.retry_notification_job(failed_job)->>'retried')::int=1;
  assert (public.retry_notification_job(failed_job)->>'retried')::int=0;
  assert (public.retry_all_failed_notifications()->>'retried')::int=before_count;
  assert (select count(*)=3 from private.notification_outbox where aggregate_id=fixture and failed_at is not null);
  assert (select count(*)=1 from private.notification_outbox where aggregate_id=fixture and delivered_at is not null);
  assert (select count(*)=4 from private.notification_retry_events where actor_id=actor);
  assert (select count(*)=0 from delivery_before a join private.notification_outbox b using(id)
          where a.delivered_at is not null and to_jsonb(a) is distinct from to_jsonb(b));
  assert private.coverage_start_display('2026-12-24 17:00+00','America/Denver')='December 24 at 10:00 AM MST';
  assert private.coverage_start_display('2026-07-04 16:00+00','America/Denver')='July 4 at 10:00 AM MDT';
  assert private.coverage_start_display('2026-12-24 17:00+00','America/Chicago')='December 24 at 11:00 AM CST';
  assert initial_zone=current_setting('timezone');
  insert into public.shifts(id,starts_at,time_zone) values(fixture,'2026-12-24 17:00+00','America/Denver');
  insert into public.shift_coverage_cases(id,coverage_shift_id) values(fixture,fixture);
  insert into public.employee_notifications(id,recipient_employee_id,source_type,source_id,body)
    values(notice_id,actor,'shift_coverage',fixture,old_body);
  inbox := public.get_my_notifications('all','shift_coverage',1,20);
  assert exists(select from jsonb_array_elements(inbox->'notifications') n
    where n->>'id'=notice_id::text and n->>'body' like 'A qualified guard is needed December 24 at 10:00 AM MST.%');
  assert (select body=old_body from public.employee_notifications where id=notice_id);
  assert private.coverage_notice_display(fixture,old_body||' Custom.')=old_body||' Custom.';
  assert strpos(pg_get_functiondef('public.service_process_shift_coverage_notification_waves(integer)'::regprocedure),
                'private.coverage_start_display(shift_record.starts_at,shift_record.time_zone)')>0;
end
$test$;
