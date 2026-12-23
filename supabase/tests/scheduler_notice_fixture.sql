-- Synthetic McTester fixture. This file is installed only by the loopback runner.
create role anon;
create role authenticated;
create role service_role;
create schema private;
revoke all on schema private from public, anon, authenticated;
set local fixture.actor = 'McTester';

create function public.test_id(i int) returns uuid language sql immutable strict as $$
  select ('20000000-0000-4000-8000-' || lpad(i::text, 12, '0'))::uuid
$$;
create table public.schedules (id uuid primary key, status text);
create table public.shifts (
  id uuid primary key, schedule_id uuid, post_id uuid, event_id uuid,
  starts_at timestamptz, ends_at timestamptz, canceled_at timestamptz,
  requires_armed boolean, is_open boolean, headcount_required integer
);
create table public.shift_assignments (shift_id uuid, status text);
create table private.audit_events (
  schema_name text, table_name text, operation text, row_id text, new_record jsonb
);
create table public.announcements (
  id integer primary key, kind text, shift_id uuid, published_at timestamptz,
  expires_at timestamptz, audience text, body text
);
create table private.acknowledgments (announcement_id integer, employee text, status text);

insert into public.schedules values
  (test_id(101), 'published'), (test_id(102), 'superseded'), (test_id(103), 'draft');
insert into public.shifts
select test_id(n), test_id(case n when 4 then 102 when 5 then 103 else 101 end),
  test_id(201), null,
  now() + case when n = 7 then interval '-2 hours' when n = 6 then interval '-30 minutes' else interval '1 day' end,
  now() + case when n = 7 then interval '-1 hour' else interval '2 days' end,
  case when n in (3,13) then now() end, n in (10,13,15,17), n not in (8,9,11,12,14,16),
  case when n = 18 then 2 else 1 end
from generate_series(1,18) n;
insert into public.shift_assignments values
  (test_id(1), 'canceled'), (test_id(2), 'assigned'), (test_id(9), 'confirmed'),
  (test_id(12), 'assigned'), (test_id(14), 'confirmed'), (test_id(15), 'completed'),
  (test_id(16), 'assigned'), (test_id(18), 'assigned');
-- Identical timing and location are insufficient. 11 has no plan and 16 has a
-- mismatched audit schedule. Only 9 has an audited, open partner with a free seat.
insert into private.audit_events
select 'public', 'shifts', 'create_coverage_plan', test_id(case n when 16 then 102 else 101 end)::text,
  jsonb_build_object('shift_ids', jsonb_build_array(test_id(n), test_id(n + 1)))
from unnest(array[9,12,14,16]) n;

insert into public.announcements
select id, kind, test_id(shift_num),
  case when id <> 12 then now() - (20 - id) * interval '1 hour' end,
  case when id = 7 then now() - interval '1 second' end,
  case when id = 8 then 'management' else 'McTester' end,
  'Original message ' || id
from (values
  (1,'general',2), (2,'event',null), (3,'open_shift',1), (4,'overtime',9),
  (5,'open_shift',2), (6,'event',4), (7,'overtime',1), (8,'open_shift',1),
  (9,'open_shift',999), (10,'open_shift',3), (11,'event',7), (12,'event',1),
  (13,'overtime',5), (14,'open_shift',6), (15,'event',8)
) as fixture(id, kind, shift_num);
insert into private.acknowledgments values (5,'McTester','pending'), (6,'McTester','acknowledged');

-- Mirror the three production selection boundaries, including audience and limits.
create function private.announcement_visible_to_current_user(a public.announcements)
returns boolean language sql stable as $$
  select a.audience = current_setting('fixture.actor') and a.published_at <= clock_timestamp()
    and (a.expires_at is null or a.expires_at > clock_timestamp())
$$;
create function public.get_active_announcement_banners()
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_agg(announcement.id order by announcement.published_at desc)
  from public.announcements announcement
  where private.announcement_visible_to_current_user(announcement)
$$;
create function public.get_active_announcement_banner()
returns jsonb language sql stable security definer set search_path = '' as $$
  select to_jsonb(announcement.id) from public.announcements announcement
  where private.announcement_visible_to_current_user(announcement)
  order by announcement.published_at desc limit 1
$$;
create function public.get_communications_workspace()
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('overview', jsonb_build_object(
    'active', array(
      select announcement.id from public.announcements announcement
      where announcement.published_at <= clock_timestamp() and (announcement.expires_at is null or announcement.expires_at > clock_timestamp())
      order by announcement.published_at desc limit 3
    ),
    'recent', array(
      select announcement.id from public.announcements announcement
      where announcement.published_at is not null order by announcement.published_at desc limit 3
    )
  ))
$$;
revoke all on function public.get_active_announcement_banner(), public.get_active_announcement_banners(),
  public.get_communications_workspace() from public, anon, authenticated;
grant execute on function public.get_active_announcement_banner(), public.get_active_announcement_banners()
  to authenticated;
grant execute on function public.get_communications_workspace() to service_role;

create function private.fixture_snapshot() returns jsonb language sql stable as $$
  select jsonb_build_array(
    (select jsonb_agg(a order by a.id) from public.announcements a),
    (select jsonb_agg(a order by a.announcement_id) from private.acknowledgments a),
    (select jsonb_agg(e order by e.new_record) from private.audit_events e),
    (select jsonb_agg(s order by s.id) from public.schedules s),
    (select jsonb_agg(s order by s.id) from public.shifts s),
    (select jsonb_agg(a order by a.shift_id) from public.shift_assignments a)
  )
$$;
create temporary table original_history as select private.fixture_snapshot() as records;
do $test$
begin
  if public.get_active_announcement_banner() is distinct from '15'::jsonb then
    raise exception 'Fixture must first reproduce a stale leading notice';
  end if;
end
$test$;

-- Install the candidate here.

do $test$
declare bad integer[];
begin
  select array_agg(n) into bad from generate_series(1,18) n
  where private.scheduler_notice_available(test_id(n)) is distinct from (n in (1,9,10,17,18));
  if bad is not null or not private.scheduler_notice_available(null)
      or private.scheduler_notice_available(test_id(999)) is distinct from false then
    raise exception 'Incorrect vacancy availability for shifts %', bad;
  end if;
  if has_function_privilege('authenticated','private.scheduler_notice_available(uuid)','execute')
     or has_function_privilege('anon','private.scheduler_notice_available(uuid)','execute')
     or has_function_privilege('anon','public.get_active_announcement_banners()','execute')
     or has_function_privilege('authenticated','public.get_communications_workspace()','execute') then
    raise exception 'Role grants widened during the active-notice change';
  end if;
end
$test$;

set local role authenticated;
do $test$
begin
  if public.get_active_announcement_banner() is distinct from '4'::jsonb
     or public.get_active_announcement_banners() is distinct from '[4,3,2,1]'::jsonb then
    raise exception 'McTester banner visibility, eligibility or ordering failed';
  end if;
end
$test$;
reset role;
set local role service_role;
do $test$
begin
  if public.get_communications_workspace()->'overview' is distinct from
    '{"active":[8,4,3],"recent":[15,14,13]}'::jsonb then
    raise exception 'Workspace must filter before limiting and keep recent history';
  end if;
end
$test$;
reset role;

do $test$
begin
  if private.fixture_snapshot() is distinct from (select records from original_history) then
    raise exception 'Schedule, notices, audit or required acknowledgments changed';
  end if;
end
$test$;
