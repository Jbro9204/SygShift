do $assertions$
begin
  assert not has_table_privilege('authenticated','private.guard_personal_notices','select');
  assert not has_function_privilege('authenticated','private.guard_notice_belongs_to_employee(text,uuid,uuid)','execute');
  assert private.guard_opening_summary(E'  supervisor NOTE: other employee\n A New Line\nrate: sensitive') is null;
  assert private.guard_opening_summary('Assignment status: needs supervisor review before payroll reliance')='Assignment status: needs supervisor review';
  assert private.guard_opening_summary(E'Imported schedule assignee: Open / blank\nAssignment status: needs supervisor review') is null;
  assert private.guard_opening_summary(E'Imported schedule assignee: Private Officer\nAssignment status: needs supervisor review')='Assignment status: needs supervisor review';
  assert private.guard_opening_summary('Pay: $22.50/hour - Private Employee') is null;
end
$assertions$;

set local role authenticated;
set local test.role='guard';
set local test.actor='12000000-0000-4000-8000-000000000001';
do $test$
declare
  feed jsonb := public.get_open_opportunities_payload();
  inbox jsonb := public.get_my_notifications();
  live jsonb := public.get_my_live_notifications(now() - interval '1 minute');
  item jsonb;
begin
  assert jsonb_array_length(feed->'opportunities')=1;
  assert feed#>>'{opportunities,0,post,site,name}'='Site T';
  assert feed#>>'{opportunities,0,notes}'='Pay: $25/hr';
  assert jsonb_array_length(feed#>'{opportunities,0,requests}')=1;
  assert feed::text !~* 'private|supervisor|12000000-0000-4000-8000-000000000002';
  assert (inbox#>>'{page,total}')::integer=3;
  assert (inbox#>>'{summary,unread}')::integer=3;
  assert (inbox#>>'{summary,requiresAction}')::integer=1;
  assert jsonb_array_length(inbox->'notifications')=3;
  assert jsonb_array_length(live->'notifications')=3;
  assert concat(inbox,live) !~ 'Private|12000000-0000-4000-8000-000000000002';
  assert (public.get_my_notifications('action','corrective_action',1,5)#>>'{page,total}')::integer=1;
  item := public.get_my_notifications('all','corrective_action',1,5)#>'{notifications,0}';
  assert item->>'senderName'='Human Resources' and item->>'title'='Protected employment notice';
  assert item->>'sourceId' is null and item->>'actionPath'='/actions?checkpoint=required';
  assert (item->>'actionRequired')::boolean;
  item := public.get_my_notifications('all','accountability_writeup',1,5)#>'{notifications,0}';
  assert item->>'senderName'='Human Resources' and item->>'actionPath' is null;
  assert item->>'sourceId' is null and item->>'title'='Attendance record updated';
  assert public.get_my_notifications('all','direct',1,5)#>>'{notifications,0,body}'='Post instructions are available.';
  begin perform public.acknowledge_my_notification('12000000-0000-4000-8000-000000000005'); raise exception 'Acknowledged foreign record'; exception when insufficient_privilege then null; end;
  begin perform public.mark_my_notification_read('12000000-0000-4000-8000-000000000005'); raise exception 'Read foreign record'; exception when insufficient_privilege then null; end;
end
$test$;
set local test.actor='12000000-0000-4000-8000-000000000002';
do $test$
declare inbox jsonb := public.get_my_notifications();
begin
  assert (inbox#>>'{page,total}')::integer=1;
  assert inbox#>>'{notifications,0,sourceId}' is not null;
  assert inbox#>>'{notifications,0,actionPath}'='/hr/my-tasks';
end
$test$;
set local test.role='scheduler';
do $test$
declare feed jsonb := public.get_open_opportunities_payload();
begin
  assert jsonb_array_length(feed->'opportunities')=2;
  assert feed::text like '%Private Supervisor%';
end
$test$;
set local test.actor='';
do $test$
begin
  begin perform public.get_my_notifications(); raise exception 'Inactive account opened inbox'; exception when insufficient_privilege then null; end;
  begin perform public.get_open_opportunities_payload(); raise exception 'Inactive account opened openings'; exception when insufficient_privilege then null; end;
end
$test$;
reset role;
do $test$
begin
  assert (select jsonb_agg(s order by id) from public.shifts s)=(select jsonb_agg(s order by id) from opening_snapshot s);
  assert (select jsonb_agg(n order by id) from public.employee_notifications n)=(select jsonb_agg(n order by id) from notice_snapshot n);
end
$test$;

set local role authenticated;
set local test.actor='12000000-0000-4000-8000-000000000001';
set local test.role='guard';
do $clear$
declare
  result jsonb := public.clear_my_notifications();
  item jsonb := public.get_my_notifications()#>'{notifications,0}';
begin
  assert result->>'remainingRequired'='1' and result->>'markedRead'='3' and result->>'dismissed'='2';
  assert item->>'title'='Protected employment notice';
  perform public.acknowledge_my_notification((item->>'id')::uuid);
end
$clear$;
reset role;
do $check$
begin
  assert (select read_at is null and acknowledged_at is null from public.employee_notifications where id='12000000-0000-4000-8000-000000000005');
  assert (select count(*) from private.audit_events where operation='ACKNOWLEDGE')=1;
end
$check$;
