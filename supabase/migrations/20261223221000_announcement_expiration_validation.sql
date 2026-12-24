begin;

set local lock_timeout = '3s';
set local statement_timeout = '15s';

-- Visible until must be after the publish instant. Schedule publication still
-- skips stale vacancy notices in 20261222183434; this wrapper does not change
-- that skip.
create function private.assert_announcement_visibility_window(
  target_expires_at timestamptz,
  target_publish_at timestamptz
)
returns void
language plpgsql
immutable
set search_path = ''
as $$
begin
  if target_expires_at is not null
     and (target_publish_at is null or target_expires_at <= target_publish_at)
  then
    raise check_violation using message = 'Visible until must be after the publish time.';
  end if;
end
$$;
revoke all on function private.assert_announcement_visibility_window(timestamptz, timestamptz) from public, anon, authenticated, service_role;

create or replace function public.save_announcement_work_item(
  target_work_item_id uuid,
  target_template_key text,
  target_fields jsonb,
  target_status text,
  target_scheduled_for timestamptz,
  target_expires_at timestamptz,
  target_acknowledgment_required boolean,
  target_acknowledgment_due_at timestamptz,
  target_audience_mode text,
  target_audience_roles public.app_role[],
  target_audience_post_ids uuid[],
  target_delivery_channels text[]
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  actor_id uuid := private.current_employee_id();
  template public.announcement_templates%rowtype;
  saved public.announcement_work_items%rowtype;
  armed_required boolean;
  recipient_count integer;
begin
  if actor_id is null or not public.has_effective_permission('announcements.send') or not public.has_mfa() then
    raise insufficient_privilege using message = 'MFA-verified announcement send permission is required.';
  end if;
  if coalesce(target_status, 'draft') not in ('draft','scheduled') then
    raise check_violation using message = 'Choose Save draft or Schedule.';
  end if;
  if target_status = 'scheduled' and (target_scheduled_for is null or target_scheduled_for <= clock_timestamp()) then
    raise check_violation using message = 'Scheduled delivery must be in the future.';
  end if;
  if target_acknowledgment_required and not public.has_effective_permission('announcements.acknowledgments.manage') then
    raise insufficient_privilege using message = 'Announcement acknowledgment permission is required.';
  end if;

  perform private.assert_announcement_visibility_window(
    target_expires_at,
    case when target_status = 'scheduled' then target_scheduled_for else clock_timestamp() end
  );

  select item.* into template from public.announcement_templates item
  where item.template_key = target_template_key and item.is_active
    and item.template_key <> 'welcome_to_sygshift';
  if template.template_key is null then raise check_violation using message = 'Choose an approved template.'; end if;
  armed_required := private.template_requires_armed(template, coalesce(target_fields, '{}'::jsonb));
  recipient_count := private.communication_recipient_count(
    coalesce(target_audience_mode, 'roles'),
    coalesce(target_audience_roles, template.recipient_roles),
    coalesce(target_audience_post_ids, '{}'::uuid[]),
    armed_required
  );
  -- Drafts intentionally allow incomplete template fields and an audience that is
  -- still being assembled. Scheduled work must be fully publishable now so the
  -- service cannot encounter a preventable validation failure later.
  if target_status = 'scheduled' then
    perform private.validate_template_fields(template, coalesce(target_fields, '{}'::jsonb));
    if recipient_count <= 0 then
      raise check_violation using message = 'No active employees match this audience.';
    end if;
  end if;

  if target_work_item_id is null then
    insert into public.announcement_work_items (
      template_key, template_fields, status, scheduled_for, expires_at,
      acknowledgment_required, acknowledgment_due_at, audience_mode,
      audience_roles, audience_post_ids, delivery_channels, created_by, updated_by
    ) values (
      template.template_key, coalesce(target_fields, '{}'::jsonb), target_status,
      case when target_status = 'scheduled' then target_scheduled_for else null end,
      target_expires_at, coalesce(target_acknowledgment_required, false),
      case when target_acknowledgment_required then target_acknowledgment_due_at else null end,
      coalesce(target_audience_mode, 'roles'),
      coalesce(target_audience_roles, template.recipient_roles),
      coalesce(target_audience_post_ids, '{}'::uuid[]),
      coalesce(target_delivery_channels, array['email','employee_home']::text[]),
      actor_id, actor_id
    ) returning * into saved;
  else
    update public.announcement_work_items item
    set template_key = template.template_key,
        template_fields = coalesce(target_fields, '{}'::jsonb),
        status = target_status,
        scheduled_for = case when target_status = 'scheduled' then target_scheduled_for else null end,
        expires_at = target_expires_at,
        acknowledgment_required = coalesce(target_acknowledgment_required, false),
        acknowledgment_due_at = case when target_acknowledgment_required then target_acknowledgment_due_at else null end,
        audience_mode = coalesce(target_audience_mode, 'roles'),
        audience_roles = coalesce(target_audience_roles, template.recipient_roles),
        audience_post_ids = coalesce(target_audience_post_ids, '{}'::uuid[]),
        delivery_channels = coalesce(target_delivery_channels, array['email','employee_home']::text[]),
        updated_by = actor_id,
        last_error = null
    where item.id = target_work_item_id and item.status in ('draft','scheduled','failed')
    returning * into saved;
    if saved.id is null then raise check_violation using message = 'This draft is no longer editable.'; end if;
  end if;

  return jsonb_build_object(
    'id', saved.id, 'status', saved.status, 'scheduledFor', saved.scheduled_for,
    'recipientCount', recipient_count, 'updatedAt', saved.updated_at
  );
end;
$$;


create or replace function private.publish_announcement_work_item_internal(
  target_work_item_id uuid,
  target_actor_id uuid
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  work_item public.announcement_work_items%rowtype;
  template public.announcement_templates%rowtype;
  subject text;
  body text;
  armed_required boolean;
  recipient_count integer;
  assignment_count integer := 0;
  announcement_id uuid := gen_random_uuid();
begin
  select item.* into work_item
  from public.announcement_work_items item
  where item.id = target_work_item_id
  for update;

  if work_item.id is null then
    raise no_data_found using message = 'The announcement draft could not be found.';
  end if;
  if work_item.status = 'published' then
    return jsonb_build_object('id', work_item.published_announcement_id, 'alreadyPublished', true);
  end if;
  if work_item.status not in ('draft','scheduled','failed') then
    raise check_violation using message = 'This announcement is not available to publish.';
  end if;

  perform private.assert_announcement_visibility_window(work_item.expires_at, clock_timestamp());

  select item.* into template
  from public.announcement_templates item
  where item.template_key = work_item.template_key and item.is_active;
  if template.template_key is null then
    raise check_violation using message = 'Choose an active approved announcement template.';
  end if;

  perform private.validate_template_fields(template, work_item.template_fields);
  subject := private.render_announcement_template(template.subject_pattern, work_item.template_fields);
  body := private.render_announcement_template(template.body_pattern, work_item.template_fields);
  armed_required := private.template_requires_armed(template, work_item.template_fields);
  recipient_count := private.communication_recipient_count(
    work_item.audience_mode,
    work_item.audience_roles,
    work_item.audience_post_ids,
    armed_required
  );
  if recipient_count <= 0 then
    raise check_violation using message = 'No active employees match this announcement audience.';
  end if;

  insert into public.announcements (
    id, kind, title, body, published_at, expires_at, created_by,
    template_key, template_fields, recipient_roles, requires_armed,
    root_announcement_id, content_version, acknowledgment_mode,
    acknowledgment_due_at, work_item_id, delivery_channels, audience_mode
  ) values (
    announcement_id, template.kind, subject, body, clock_timestamp(), work_item.expires_at,
    target_actor_id, template.template_key, work_item.template_fields,
    case when work_item.audience_mode = 'roles' then work_item.audience_roles else template.recipient_roles end,
    armed_required, announcement_id, 1,
    case when work_item.acknowledgment_required then 'required' else 'informational' end,
    case when work_item.acknowledgment_required then work_item.acknowledgment_due_at else null end,
    work_item.id, work_item.delivery_channels, work_item.audience_mode
  );

  insert into private.announcement_recipient_snapshots (
    announcement_id, employee_id, email_enabled, employee_home_enabled,
    workspace_alert_enabled, audience_mode
  )
  select
    announcement_id,
    audience.employee_id,
    'email' = any(work_item.delivery_channels),
    'employee_home' = any(work_item.delivery_channels),
    'workspace_alert' = any(work_item.delivery_channels),
    work_item.audience_mode
  from private.communication_audience_employee_ids(
    work_item.audience_mode,
    work_item.audience_roles,
    work_item.audience_post_ids,
    armed_required
  ) audience;

  if work_item.acknowledgment_required then
    assignment_count := private.assign_required_announcement(announcement_id);
  end if;

  if not ('email' = any(work_item.delivery_channels)) then
    update private.notification_outbox outbox
    set delivered_at = clock_timestamp(), last_error = 'Email delivery was not selected.'
    where outbox.message_type = 'announcement_published'
      and outbox.aggregate_id = announcement_id
      and outbox.delivered_at is null;
  end if;

  update public.announcement_work_items item
  set status = 'published', published_announcement_id = announcement_id,
      published_by = target_actor_id, published_at = clock_timestamp(),
      updated_by = target_actor_id, last_error = null
  where item.id = work_item.id;

  return jsonb_build_object(
    'id', announcement_id,
    'workItemId', work_item.id,
    'title', subject,
    'body', body,
    'kind', template.kind,
    'recipientCount', recipient_count,
    'assignmentCount', assignment_count,
    'deliveryChannels', work_item.delivery_channels,
    'publishedAt', clock_timestamp()
  );
exception when others then
  update public.announcement_work_items item
  set status = case when item.status = 'scheduled' then 'failed' else item.status end,
      last_error = sqlerrm,
      updated_at = clock_timestamp()
  where item.id = target_work_item_id;
  raise;
end;
$$;

commit;
