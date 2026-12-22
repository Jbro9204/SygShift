begin;

-- Only add bounded, source-derived facts to an already authorized company
-- delivery. Never include the outbox body, shift notes, HR or absence reasons.
create function private.system_notice_fields(job jsonb, employee uuid)
returns jsonb language plpgsql stable security invoker set search_path='' as $fields$
declare
  scope text := private.system_work_email_scope(job,employee);
  kind text := job->>'messageType';
  record_id uuid := (job->>'aggregateId')::uuid;
  sent_for timestamptz;
  work_week date;
  post_label text;
  site_label text;
  shift_id uuid;
begin
  if scope='sygtasks' then
    select n.created_at into sent_for from public.employee_notifications n
    where n.id=record_id and n.recipient_employee_id=employee and n.source_type='sygtasks';
  elsif scope='operational' then
    select n.created_at into sent_for from private.notification_outbox n
    where n.id=(job->>'jobId')::uuid and n.message_type=kind and n.aggregate_id=record_id;
    if kind='schedule_published' then
      select week_starts_on into work_week from public.schedules
      where id=record_id and published_at is not null;
    elsif kind='automatic_clock_out_employee' then
      select x.shift_id into shift_id from public.timekeeping_operational_exceptions x
      where x.id=record_id and x.employee_id=employee;
    elsif kind='call_off_supervisor_alert' then
      select x.shift_id into shift_id from public.call_off_reports x
      where x.id=record_id and x.canceled_at is null;
    elsif kind='announcement_published' then
      select x.shift_id into shift_id from public.announcements x
      where x.id=record_id and x.published_at is not null;
    end if;
    if shift_id is not null then
      select left(s.name,80),left(p.name,80) into site_label,post_label
      from public.shifts sh join public.posts p on p.id=sh.post_id
      join public.sites s on s.id=p.site_id where sh.id=shift_id;
    end if;
  end if;
  if sent_for is null then return '{}'::jsonb; end if;
  return jsonb_build_object('systemContext',jsonb_strip_nulls(jsonb_build_object(
    'messageType',kind,'eventAt',sent_for,'week',work_week,'site',site_label,'post',post_label)));
end
$fields$;
revoke all on function private.system_notice_fields(jsonb,uuid) from public,anon,authenticated,service_role;

do $patch$
declare
  target regprocedure := 'public.service_claim_operational_email_recipient(uuid,text,uuid)'::regprocedure;
  marker text := $anchor$jsonb_strip_nulls(jsonb_build_object('workEmailApproved',true,'workEmailScope',private.system_work_email_scope(job,target_employee_id)))$anchor$;
  source text := pg_get_functiondef(target);
begin
  if not exists (select 1 from pg_proc p where p.oid=target and p.prosecdef
      and md5(regexp_replace(p.prosrc,'[[:space:]]+',' ','g'))='509712df244959053ec7213090e04109')
    or array_length(string_to_array(source,marker),1) <> 2 then
    raise exception 'Recipient claim drift; system notice context not installed';
  end if;
  execute replace(source,marker,marker || $context$ || case when target_lane<>'support' then private.system_notice_fields(job,target_employee_id) else '{}'::jsonb end$context$);
end
$patch$;

commit;
