begin;
set local lock_timeout = '4s';
set local statement_timeout = '20s';

-- An announcement is historical evidence, not the authority for a vacancy.
-- Evaluate it at read time; never update the shift, delivery, or acknowledgment.
create or replace function private.scheduler_notice_available(target_shift_id uuid)
returns boolean language sql stable security definer set search_path = ''
as $$
  select target_shift_id is null or exists (
    select 1
    from public.shifts s
    join public.schedules sc on sc.id = s.schedule_id
    where s.id = target_shift_id and sc.status = 'published'
      and s.canceled_at is null and s.starts_at > statement_timestamp()
      and s.ends_at > statement_timestamp()
      and (
        (s.is_open and private.active_shift_assignment_count(s.id) < s.headcount_required)
        or exists (
          -- Only the audited partner of a mixed coverage plan can keep
          -- a single shared notice open. Matching times alone are insufficient.
          select 1 from private.audit_events e
          join public.shifts partner
            on partner.schedule_id = s.schedule_id and partner.id <> s.id
            and partner.post_id is not distinct from s.post_id
            and partner.event_id is not distinct from s.event_id
            and partner.starts_at = s.starts_at and partner.ends_at = s.ends_at
            and partner.requires_armed <> s.requires_armed
            and partner.canceled_at is null and partner.is_open
          where e.schema_name = 'public' and e.table_name = 'shifts'
            and e.operation = 'create_coverage_plan' and e.row_id = s.schedule_id::text
            and e.new_record->'shift_ids' @> jsonb_build_array(s.id, partner.id)
            and private.active_shift_assignment_count(partner.id) < partner.headcount_required
        )
      )
  );
$$;
revoke all on function private.scheduler_notice_available(uuid) from public,anon,authenticated;

-- Insert only into the active selectors, before ordering and limiting. Keep
-- the existing audience tests, latest-version checks and permission grants.
do $change$
declare
  target regprocedure;
  original text;
  predicate text;
  extra constant text := ' and (announcement.kind not in (''open_shift'',''overtime'',''event'') or private.scheduler_notice_available(announcement.shift_id))';
begin
  foreach target in array array[
    'public.get_active_announcement_banner()'::regprocedure,
    'public.get_active_announcement_banners()'::regprocedure,
    'public.get_communications_workspace()'::regprocedure
  ] loop
    original := pg_get_functiondef(target);
    predicate := case when target = 'public.get_communications_workspace()'::regprocedure
      then 'where announcement.published_at <= clock_timestamp() and (announcement.expires_at is null or announcement.expires_at > clock_timestamp())'
      else 'where private.announcement_visible_to_current_user(announcement)' end;
    if position(predicate || extra in original) > 0 then continue; end if;
    if cardinality(string_to_array(original, predicate)) <> 2 then
      raise exception 'Unexpected active notice definition for %', target;
    end if;
    execute replace(original, predicate, predicate || extra);
  end loop;
end
$change$;
commit;
