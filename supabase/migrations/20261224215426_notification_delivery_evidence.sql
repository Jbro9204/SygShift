begin;
set local lock_timeout = '3s';
set local statement_timeout = '15s';

-- failed_at is a terminal stop, not proof that a delivery actually failed.
-- Keep the original outbox and append-only recipient ledger intact.
create function private.delivery_disposition(job private.notification_outbox)
returns text language plpgsql stable set search_path = '' as $$
declare
  reason text := lower(btrim(coalesce(job.last_error, '')));
  provider_activity boolean;
  skipped boolean;
  empty_audience boolean;
begin
  if job.delivered_at is not null then return 'delivered'; end if;
  if job.failed_at is null then return 'queued'; end if;
  if reason like 'held%' then return 'held'; end if;
  select coalesce(bool_or(l.event in ('accepted','unknown','claimed')),false),
         bool_or(l.event='suppressed'),
         bool_or(l.event='audience' and cardinality(l.employee_ids)=0)
    into provider_activity, skipped, empty_audience
    from private.operational_email_delivery_ledger l
    where l.job_id=job.id and l.lane in ('general','timekeeping','time_off');
  -- Explicit suppression can have a completed pre-provider claim. An accepted
  -- or ambiguous provider result must never be replayed by either retry action.
  if empty_audience and not provider_activity then return 'no_recipients'; end if;
  if reason like 'suppressed%' and not provider_activity then return 'suppressed'; end if;
  if provider_activity then
    if skipped and reason like 'suppressed%' and not exists (
      select 1 from private.operational_email_delivery_ledger l
      where l.job_id=job.id and l.lane in ('general','timekeeping','time_off')
      and (l.event in ('unknown','accepted') or (l.event='claimed' and not exists (
        select 1 from private.operational_email_delivery_ledger s
        where s.job_id=l.job_id and s.lane=l.lane and s.employee_id=l.employee_id
        and s.event='suppressed' and s.attempt_id=l.attempt_id)))
    ) then return 'suppressed'; end if;
    return 'held';
  end if;
  if skipped then return 'suppressed'; end if;
  if reason ~ '^no (eligible |valid |approved |email )*(recipient|address)' then return 'no_recipients'; end if;
  return 'failed';
end $$;
revoke all on function private.delivery_disposition(private.notification_outbox) from public,anon,authenticated,service_role;

create or replace function public.get_notification_center(
  target_status text default 'all', target_search text default null,
  target_date_from date default null, target_date_through date default null,
  target_page integer default 1, target_page_size integer default 10
)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  clean_page integer := greatest(coalesce(target_page,1),1);
  clean_size integer := least(greatest(coalesce(target_page_size,10),5),20);
  needle text := nullif(btrim(target_search),'');
begin
  if public.has_effective_permission('notifications.manage') is not true or public.has_mfa() is not true then
    raise insufficient_privilege using message = 'MFA-verified notification management permission is required.';
  end if;
  return (
    with evidence as materialized (
      select o.id,o.aggregate_type,o.aggregate_id,o.message_type,o.created_at,o.available_at,
             o.delivered_at,o.failed_at,o.attempt_count,left(o.last_error,500) last_error,
             case when o.delivered_at is not null then 'delivered' when o.failed_at is null then 'queued'
                  else private.delivery_disposition(o) end outcome
      from private.notification_outbox o
    ), grouped as materialized (
      select aggregate_type,aggregate_id,message_type,outcome,min(id::text)::uuid id,
             count(*) recipient_count,max(created_at) created_at,max(available_at) available_at,
             max(delivered_at) delivered_at,max(failed_at) failed_at,max(attempt_count) attempt_count,
             left(string_agg(distinct nullif(last_error,''),'; ' order by nullif(last_error,'')),500) last_error
      from evidence
      group by aggregate_type,aggregate_id,message_type,outcome,case when aggregate_id is null then id end
    ), filtered as materialized (
      select g.*,coalesce(a.title,replace(initcap(replace(g.message_type,'_',' ')),'Published','Update')) subject
      from grouped g left join public.announcements a on g.aggregate_type='announcement' and a.id=g.aggregate_id
      where (target_status='all' or g.outcome=target_status)
        and (target_date_from is null or g.created_at>=target_date_from::timestamptz)
        and (target_date_through is null or g.created_at<(target_date_through+1)::timestamptz)
        and (needle is null or replace(g.message_type,'_',' ') ilike '%'||needle||'%'
             or g.aggregate_type ilike '%'||needle||'%' or a.title ilike '%'||needle||'%')
    ), requested as (
      select * from filtered order by created_at desc,id limit clean_size offset (clean_page-1)::bigint*clean_size
    )
    select jsonb_build_object(
      'permissions',jsonb_build_object('canManage',true),
      'summary',(select jsonb_build_object(
        'pending',count(*) filter(where outcome='queued'),'delivered',count(*) filter(where outcome='delivered'),
        'failed',count(*) filter(where outcome='failed'),'held',count(*) filter(where outcome='held'),
        'suppressed',count(*) filter(where outcome='suppressed'),'noRecipients',count(*) filter(where outcome='no_recipients')
      ) from grouped),
      'page',(select jsonb_build_object('number',clean_page,'size',clean_size,'total',count(*),
        'totalPages',greatest(ceil(count(*)::numeric/clean_size)::integer,1)) from filtered),
      'batches',coalesce((select jsonb_agg(jsonb_build_object(
        'id',item.id,'messageType',item.message_type,'aggregateType',item.aggregate_type,'aggregateId',item.aggregate_id,
        'subject',item.subject,
        -- Keep the legacy enum decodable while an older tab is still open.
        'status',case when outcome in ('held','suppressed','no_recipients') then 'failed' else outcome end,
        'outcome',outcome,
        'recipientCount',case when outcome='no_recipients' then 0 when item.message_type='announcement_published'
          then (select count(*) from private.announcement_recipient_snapshots s where s.announcement_id=item.aggregate_id and s.email_enabled)
          else item.recipient_count end,
        'attemptCount',item.attempt_count,'availableAt',item.available_at,'createdAt',item.created_at,
        'deliveredAt',item.delivered_at,'failedAt',item.failed_at,'lastError',item.last_error,'channels',jsonb_build_array('Email'),
        'guidance',case outcome
          when 'held' then 'Check the recipient and provider delivery record before taking action. Resending is blocked to avoid duplicates.'
          when 'suppressed' then 'Not sent. Check the source status, preferences and address eligibility. This item will not be resent.'
          when 'no_recipients' then 'No eligible recipients. Check the audience and contact settings before preparing a new notice.'
          when 'failed' then 'Review the delivery error and correct the cause before retrying. Only failed jobs are eligible.'
          else null end
      ) order by item.created_at desc,item.id) from requested item),'[]'::jsonb)
    )
  );
end $$;

-- Keep the existing MFA checks, action audit and grants. Never revive a
-- delivered/queued job or permit a stale selection to target another outcome.
do $migration$
declare
  definition text;
  needle text;
  replacement text;
  boundary integer;
  finish integer;
begin
  definition := pg_get_functiondef('public.retry_notification_job(uuid)'::regprocedure);
  needle := 'and outbox.message_type=row_record.message_type;';
  if strpos(definition,needle)=0 or strpos(definition,'private.notification_retry_events')=0
    or strpos(definition,'public.has_mfa()')=0 or strpos(definition,'notifications.manage')=0 then
    raise exception 'Unexpected notification retry routine'; end if;
  execute replace(definition,needle,$retry$and outbox.message_type=row_record.message_type
    and (row_record.aggregate_id is not null or outbox.id=row_record.id)
    and private.delivery_disposition(row_record)='failed' and outbox.failed_at is not null
    and outbox.delivered_at is null and private.delivery_disposition(outbox)='failed';$retry$);
  definition := pg_get_functiondef('public.retry_all_failed_notifications()'::regprocedure);
  needle := 'where outbox.failed_at is not null;';
  if strpos(definition,needle)=0 or strpos(definition,'private.notification_retry_events')=0
    or strpos(definition,'public.has_mfa()')=0 or strpos(definition,'notifications.manage')=0 then
    raise exception 'Unexpected bulk notification retry routine'; end if;
  execute replace(definition,needle,$retry$where outbox.failed_at is not null and outbox.delivered_at is null
    and private.delivery_disposition(outbox)='failed';$retry$);

  definition := pg_get_functiondef('public.get_operations_report()'::regprocedure);
  boundary := strpos(definition,'''notifications'', (');
  finish := strpos(definition,'''publishedWeeks'', (');
  if boundary=0 or finish<=boundary or strpos(definition,'public.has_effective_permission(''reports.view'')')=0
     or strpos(substr(definition,boundary,finish-boundary),'from private.notification_outbox')=0 then
    raise exception 'Unexpected notification totals in operations report'; end if;
  replacement := $totals$'notifications', (
    with evidence as materialized (
      select case when o.delivered_at is not null then 'delivered' when o.failed_at is null then 'queued'
                  else private.delivery_disposition(o) end outcome
      from private.notification_outbox o
    )
    select jsonb_build_object(
      'pending',count(*) filter(where outcome='queued'),'delivered',count(*) filter(where outcome='delivered'),
      'failed',count(*) filter(where outcome='failed'),'held',count(*) filter(where outcome='held'),
      'suppressed',count(*) filter(where outcome='suppressed'),'noRecipients',count(*) filter(where outcome='no_recipients')
    ) from evidence
  ),
  $totals$;
  execute overlay(definition placing replacement from boundary for finish-boundary);
end
$migration$;

-- Localize using the actual date of the post, including daylight saving.
-- Function SET scope restores the caller's original time zone upon return.
create function private.coverage_start_display(starts_at timestamptz, site_zone text)
returns text language plpgsql stable strict set search_path = '' set timezone='UTC' as $$
begin
  perform set_config('TimeZone',site_zone,true);
  return to_char(starts_at,'FMMonth FMDD "at" FMHH12:MI AM TZ');
end $$;

create function private.coverage_notice_display(case_id uuid, original_body text)
returns text language plpgsql stable strict set search_path = '' as $$
declare
  starts timestamptz;
  zone_name text;
  legacy_stamp text;
begin
  if original_body !~ '^A qualified (armed )?guard is needed ' then return original_body; end if;
  select s.starts_at,s.time_zone into starts,zone_name from public.shift_coverage_cases c
    join public.shifts s on s.id=c.coverage_shift_id where c.id=case_id;
  if starts is null or zone_name is null then return original_body; end if;
  legacy_stamp := to_char(starts at time zone zone_name,'Mon FMMonth FMDD at FMHH12:MI AM');
  if original_body not in (
    'A qualified guard is needed '||legacy_stamp||'. Review the shift details and request it if you are available.',
    'A qualified armed guard is needed '||legacy_stamp||'. Review the shift details and request it if you are available.'
  ) then return original_body; end if;
  return replace(original_body,legacy_stamp,private.coverage_start_display(starts,zone_name));
end $$;
revoke all on function private.coverage_start_display(timestamptz,text),
  private.coverage_notice_display(uuid,text) from public,anon,authenticated,service_role;

do $migration$
declare
  definition text := pg_get_functiondef('public.service_process_shift_coverage_notification_waves(integer)'::regprocedure);
  needle text := $needle$to_char(
              shift_record.starts_at at time zone shift_record.time_zone,
              'Mon FMMonth FMDD at FMHH12:MI AM'
            )$needle$;
begin
  definition := replace(definition,chr(13),'');
  needle := replace(needle,chr(13),'');
  if strpos(definition,needle)=0 or strpos(definition,'service_role')=0 then
    raise exception 'Unexpected shift-coverage notification template'; end if;
  execute replace(definition,needle,'private.coverage_start_display(shift_record.starts_at,shift_record.time_zone)');
  definition := pg_get_functiondef('public.get_my_notifications(text,text,integer,integer)'::regprocedure);
  needle := '''body'', notification.body,';
  if strpos(definition,needle)=0 or strpos(definition,'notification.recipient_employee_id = actor_id')=0 then
    raise exception 'Unexpected employee inbox projection'; end if;
  execute replace(definition,needle,$projection$'body', case when notification.source_type='shift_coverage'
    then coalesce(private.coverage_notice_display(notification.source_id,notification.body),notification.body)
    else notification.body end,$projection$);
end
$migration$;
commit;
