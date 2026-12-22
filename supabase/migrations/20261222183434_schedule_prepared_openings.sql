begin;

-- Publication must never extend the life of a stale vacancy or change a sent notice.
-- Count seats, not just is_open: a draft may have changed since preparation.
create or replace function private.publish_prepared_schedule_announcements()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  cutoff constant timestamptz := clock_timestamp();
begin
  if new.status = 'published' and old.status is distinct from 'published' then
    update public.announcements a
    set published_at = cutoff, updated_at = cutoff
    from public.shifts s
    where s.schedule_id = new.id and s.id = a.shift_id
      and s.canceled_at is null
      and a.published_at is null
      and (a.expires_at is null or a.expires_at > cutoff)
      and (a.kind not in ('open_shift','overtime','event') or (
        s.ends_at > cutoff and (
          (s.is_open and private.active_shift_assignment_count(s.id) < s.headcount_required)
          -- A mixed coverage plan prepares ONE notice for two shifts. The
          -- representative can be full while its verified partner is not.
          or exists (
            select 1 from private.audit_events e
            join public.shifts partner
              on partner.schedule_id = s.schedule_id and partner.id <> s.id
              and partner.post_id is not distinct from s.post_id
              and partner.event_id is not distinct from s.event_id
              and partner.starts_at = s.starts_at and partner.ends_at = s.ends_at
              and partner.requires_armed <> s.requires_armed
              and partner.canceled_at is null and partner.is_open
            where e.schema_name = 'public' and e.table_name = 'shifts'
              and e.operation = 'create_coverage_plan' and e.row_id = new.id::text
              and e.new_record->'shift_ids' @> jsonb_build_array(s.id, partner.id)
              and private.active_shift_assignment_count(partner.id) < partner.headcount_required
          )
        )
      ));
  end if;
  return new;
end
$$;
revoke all on function private.publish_prepared_schedule_announcements() from public, anon, authenticated, service_role;

-- Suppress preparation for already ended shifts in both schedule creation paths.
-- Fail closed on definition drift, without rebuilding either scheduling workflow.
do $guard$
declare
  original text;
  patched text;
  target text;
  marker text;
begin
  for target, marker in values
    ('scheduler_create_coverage_plan_unvalidated', 'if coalesce(publish_announcement, true)'),
    ('create_supervisor_open_shift_unmerged', 'if target_employee_id is null and coalesce(publish_announcement, true)')
  loop
    select pg_get_functiondef(p.oid) into strict original from pg_proc p
    where p.pronamespace = 'private'::regnamespace and p.proname = target;
    if array_length(string_to_array(original, marker), 1) <> 2 then
      raise exception 'Unexpected announcement preparation in %', target;
    end if;
    patched := replace(original, marker, marker || ' and shift_ends_at > clock_timestamp()');
    execute patched;
  end loop;
end
$guard$;

commit;
