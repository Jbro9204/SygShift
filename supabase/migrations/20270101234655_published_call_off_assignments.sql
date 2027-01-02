begin;
set local lock_timeout = '2s';
set local statement_timeout = '10s';

-- Preserve request history, the one-hour manager window, ACLs and the v2/v3
-- readers. Only offer assignments the published call-off resolver can accept.
do $published_choices$
declare
  reader constant regprocedure := 'public.get_request_center_payload()'::regprocedure;
  source text;
  prior constant text := $before$      from public.shift_assignments assignment
      join public.shifts shift on shift.id = assignment.shift_id
      left join public.posts post on post.id = shift.post_id
      left join public.sites site on site.id = post.site_id
      left join public.events event on event.id = shift.event_id
      where not can_manage
        and assignment.employee_id = viewer_employee_id
        and assignment.status in ('assigned', 'confirmed')
        and shift.ends_at > clock_timestamp()$before$;
  revised constant text := $after$      from public.shift_assignments assignment
      join public.shifts shift on shift.id = assignment.shift_id
      join public.schedules schedule on schedule.id = shift.schedule_id
      left join public.posts post on post.id = shift.post_id
      left join public.sites site on site.id = post.site_id
      left join public.events event on event.id = shift.event_id
      where not can_manage
        and assignment.employee_id = viewer_employee_id
        and assignment.status in ('assigned', 'confirmed')
        and assignment.canceled_at is null
        and schedule.status = 'published'
        and shift.canceled_at is null
        and shift.ends_at > clock_timestamp()$after$;
begin
  select replace(pg_get_functiondef(oid), chr(13)||chr(10), chr(10)) into strict source
  from pg_proc where oid = reader and prosecdef and provolatile = 's' and proconfig = array['search_path=""']
    and encode(sha256(convert_to(replace(prosrc, chr(13)||chr(10), chr(10)), 'UTF8')), 'hex')
      = '2401a6a8ac830ab1085f6b622e5f5d11fb6d9019e5c3dfef743f564ebcb9c338';
  if cardinality(string_to_array(source, prior)) <> 2
    or strpos(source, '''upcomingAssignments''') not between 1 and strpos(source, prior) then
    raise check_violation using message = 'The reviewed upcoming assignment query has changed.';
  end if;
  execute replace(source, prior, revised);
  if replace(pg_get_functiondef(reader), chr(13)||chr(10), chr(10)) is distinct from replace(source, prior, revised) then
    raise check_violation using message = 'Unexpected request center reader after installation.';
  end if;
end
$published_choices$;
commit;
