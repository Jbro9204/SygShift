-- Synthetic columns needed by the real workspace reader and continuity wrapper.
alter table public.employees add first_name text, add last_name text;
alter table public.patrol_assignments add route_id uuid default gen_random_uuid(), add service_date date default current_date;
alter table public.patrol_hits add created_at timestamptz default now();
alter table public.patrol_route_stops add stable_key uuid, add location_label text, add site_id uuid, add post_id uuid,
  add address_line_1 text, add city text, add region text, add postal_code text, add instructions text, add evidence_instructions text;
alter table public.patrol_stop_requirements add stop_id uuid, add day_of_week integer, add requirement_label text,
  add required_hits integer, add status text, add window_start time, add window_end time;
alter table public.patrol_hit_obligations add hit_number integer, add source text default 'route_plan', add recovery_hit_window_id uuid;
create table public.patrol_routes(id uuid, code text, name text, requires_armed boolean, status text, time_zone text, current_version_id uuid);
create table public.patrol_route_versions(id uuid, version_number integer, effective_from date, effective_through date, change_reason text);
create table public.clients(id uuid, display_name text, status text);
create table public.sites(id uuid, client_id uuid, name text, code text, active boolean, time_zone text,
  address_line_1 text, city text, region text, postal_code text);
create table public.posts(id uuid, site_id uuid, name text, active boolean, requires_armed boolean);
create table public.schedules(id uuid, status text, week_starts_on date, revision integer, published_at timestamptz);
create table public.shifts(id uuid, schedule_id uuid, post_id uuid, starts_at timestamptz, ends_at timestamptz,
  time_zone text, requires_armed boolean, canceled_at timestamptz);
create table public.shift_assignments(shift_id uuid, employee_id uuid, status text, canceled_at timestamptz);
create table private.patrol_schedule_continuity(assignment_id uuid, target_shift_id uuid, employee_id uuid);
create function private.patrol_effective_shift_id_v1(uuid) returns uuid language sql
  as $$select shift_id from public.patrol_assignments where id=$1$$;
create function private.patrol_assignment_shift_is_authorized_v1(uuid,uuid,uuid) returns boolean language sql as $$select false$$;
create function private.patrol_schedule_continuity_issues_v1() returns jsonb language sql as $$select '[]'::jsonb$$;
create or replace function private.patrol_assignment_needs_schedule_review_v1(uuid) returns boolean language sql
  as $$select coalesce(current_setting('fixture.hold',true)::boolean,false)$$;
create or replace function public.has_effective_permission(text) returns boolean language sql
  as $$select $1 in ('patrol.self.view','patrol.hits.complete','patrol.hits.extra')$$;

-- The preceding duty checks left this synthetic assignment closed.
create temp table submitted_before_window_checks as select * from public.patrol_hits where status='submitted';
update public.patrol_assignments set status='active';
update public.patrol_route_stops set require_evidence=false;
insert into public.patrol_routes(id,current_version_id) select route_id,route_version_id from public.patrol_assignments;
insert into public.patrol_route_versions(id) select route_version_id from public.patrol_assignments;
insert into public.shifts(id,starts_at,ends_at) select shift_id,now()-interval '1 hour',now()+interval '2 hours' from public.patrol_assignments;

create function pg_temp.required_hit(slot uuid, observed timestamptz, submit boolean, draft uuid default null,
    request uuid default gen_random_uuid()) returns uuid language sql as $call$
  select public.save_patrol_hit(draft,o.assignment_id,o.stop_id,o.id,null,'required','secure',
    'Checked the synthetic entrance and gates.',null,'unavailable',null,null,null,observed,request,submit)
  from public.patrol_hit_obligations o where o.id=slot
$call$;

do $checks$
declare
  a uuid := (select id from public.patrol_assignments);
  stop uuid := (select id from public.patrol_route_stops);
  rule uuid := gen_random_uuid();
  slot uuid := gen_random_uuid();
  request uuid := gen_random_uuid();
  observation timestamptz;
  draft uuid;
  saved uuid;
  hidden uuid;
  response jsonb;
  hits jsonb;
  count_before integer := (select count(*) from public.patrol_hits);
  audits_before integer := (select count(*) from private.audit_events where operation='submit');
  original_error constant text := 'This checkpoint needs an original observation%';
begin
  assert (select count(*)=2 from patrol_public_before b join pg_proc p on p.oid=b.oid
    and p.prosrc=b.prosrc and p.proacl is not distinct from b.proacl);
  insert into public.patrol_stop_requirements(id,stop_id) values(rule,stop);
  insert into public.patrol_hit_obligations(id,requirement_id,stop_id,assignment_id,status,due_start_at)
    values(slot,rule,stop,a,'scheduled',now()+interval '1 minute');
  -- Even a fast client reporting the exact opening cannot beat the server.
  perform pg_temp.expect_rejection(format($q$select pg_temp.required_hit(%L,now()+interval '1 minute',true)$q$,slot),
    '22023','The required checkpoint is not open yet.');
  assert (select count(*)=count_before from public.patrol_hits);
  draft:=pg_temp.required_hit(slot,now(),false,null,request);
  assert draft=pg_temp.required_hit(slot,now(),false,null,request);
  perform pg_temp.expect_rejection(format('select pg_temp.required_hit(%L,now(),true,%L)',slot,draft),
    '22023','The required checkpoint is not open yet.');
  assert (select count(*)=count_before+1 from public.patrol_hits);

  -- Only the original officer's finite required draft time is projected.
  insert into public.patrol_hits(assignment_id,stop_id,submitted_by,classification,obligation_id,client_recorded_at)
    values(a,stop,gen_random_uuid(),'required',slot,now()) returning id into hidden;
  response:=public.get_patrol_workspace();
  assert (response->>'serverTimestamp')::timestamptz=now();
  assert response#>>'{assignments,0,continuityStatus}'='ready';
  hits:=response#>'{assignments,0,hits}';
  assert exists(select from jsonb_array_elements(hits) h where h->>'id'=draft::text
    and (h->>'clientRecordedAt')::timestamptz=now() and not (h ?| array['latitude','longitude','accuracyMeters']));
  assert exists(select from jsonb_array_elements(hits) h where h->>'id'=hidden::text and h->>'clientRecordedAt' is null);
  assert not exists(select from jsonb_array_elements(hits) h where h->>'id'<>draft::text and h->>'clientRecordedAt' is not null);
  assert exists(select from public.patrol_hit_obligations where id=slot and status='scheduled' and completed_hit_id is null);

  -- A different open slot lets the server clock pass. Neither a direct
  -- submit nor a later re-open may silently retime an early or unknown fact.
  slot:=gen_random_uuid();
  insert into public.patrol_hit_obligations(id,requirement_id,stop_id,assignment_id,status,due_start_at)
    values(slot,rule,stop,a,'due',now());
  foreach observation in array array[now()-interval '1 microsecond',null::timestamptz,
      'infinity'::timestamptz,'-infinity'::timestamptz] loop
    perform pg_temp.expect_rejection(format('select pg_temp.required_hit(%L,%L,true)',slot,observation),
      '22023',original_error);
    draft:=pg_temp.required_hit(slot,observation,false);
    assert draft=pg_temp.required_hit(slot,null,false,draft);
    perform pg_temp.expect_rejection(format('select pg_temp.required_hit(%L,now(),true,%L)',slot,draft),
      '22023',original_error);
    assert exists(select from public.patrol_hits where id=draft and status='draft' and submitted_at is null
      and client_recorded_at is not distinct from observation);
    hits:=public.get_patrol_workspace()#>'{assignments,0,hits}';
    assert exists(select from jsonb_array_elements(hits) h where h->>'id'=draft::text
      and (h->>'clientRecordedAt')::timestamptz is not distinct from case when isfinite(observation) then observation end);
  end loop;
  assert exists(select from public.patrol_hit_obligations where id=slot and status='due' and completed_hit_id is null);
  assert (select count(*)=audits_before from private.audit_events where operation='submit');

  -- Both clocks equal the opening. Null from a returning client must reuse
  -- the first observation. Only one receipt survives a retry or continuity hold.
  request:=gen_random_uuid();
  draft:=pg_temp.required_hit(slot,now(),false,null,request);
  assert draft=pg_temp.required_hit(slot,null,true,draft,request);
  assert exists(select from public.patrol_hits where id=draft and status='submitted'
    and submitted_at=now() and client_recorded_at=now());
  assert exists(select from public.patrol_hit_obligations where id=slot and status='completed' and completed_hit_id=draft);
  perform pg_temp.expect_rejection(format('select pg_temp.required_hit(%L,now(),true,%L)',slot,draft),
    '22023','The patrol hit draft is no longer editable.');
  set local fixture.hold='true';
  assert draft=pg_temp.required_hit(slot,now(),true,null,request);
  set local fixture.hold='false';
  assert (select count(*)=audits_before+1 from private.audit_events where operation='submit');
  assert (select count(*)=1 from public.patrol_hits where idempotency_key=request);
  assert (select count(*)=4 from public.patrol_hits where obligation_id=slot and status='draft');

  -- Immediately after opening is valid. Existing same-requirement spacing
  -- still applies even when the opening check has passed.
  slot:=gen_random_uuid();
  insert into public.patrol_hit_obligations(id,requirement_id,stop_id,assignment_id,status,due_start_at)
    values(slot,rule,stop,a,'due',now()-interval '1 microsecond');
  update public.patrol_stop_requirements set minimum_spacing_minutes=10 where id=rule;
  perform pg_temp.expect_rejection(format('select pg_temp.required_hit(%L,now(),true)',slot),
    '22023','Wait until the configured 10-minute spacing%');
  update public.patrol_stop_requirements set minimum_spacing_minutes=null where id=rule;
  saved:=pg_temp.required_hit(slot,now(),true);
  assert exists(select from public.patrol_hit_obligations where id=slot and status='completed' and completed_hit_id=saved);
  assert (select count(*)=audits_before+2 from private.audit_events where operation='submit');
  assert not exists(select * from submitted_before_window_checks except select * from public.patrol_hits);
end
$checks$;

-- A single stop has four planned visits. An unfinished first draft must
-- not hide the others, but a single submission cannot earn four credits.
do $field$
declare
  a uuid := (select id from public.patrol_assignments);
  stop uuid := (select id from public.patrol_route_stops);
  rule uuid := gen_random_uuid();
  slots uuid[] := array[gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),gen_random_uuid()];
  drafts uuid[] := '{}';
  receipt jsonb;
  audits_before int := (select count(*) from private.audit_events where operation='submit');
begin
  update public.patrol_route_stops set require_evidence=true where id=stop;
  insert into public.patrol_stop_requirements(id,stop_id,minimum_spacing_minutes,required_hits)
    values(rule,stop,30,4);
  for i in 1..4 loop
    insert into public.patrol_hit_obligations(id,requirement_id,stop_id,assignment_id,status,hit_number,due_start_at)
      values(slots[i],rule,stop,a,'due',i,now()-interval '1 hour');
    drafts[i]:=pg_temp.required_hit(slots[i],now(),false);
    perform pg_temp.expect_rejection(format('select pg_temp.required_hit(%L,now(),true,%L)',slots[i],drafts[i]),
      '22023','This stop requires a photo or video before submission.');
  end loop;
  assert (select count(*)=4 from jsonb_array_elements(public.get_patrol_workspace()#>'{assignments,0,hits}') h
    where (h->>'id')::uuid=any(drafts) and h->>'status'='draft');
  -- Reselect files in a different visit order. A pending receipt is not
  -- evidence, and a receipt for another draft cannot satisfy this one.
  for i in reverse 4..1 loop
    receipt:=pg_temp.authorize('photo','image/jpeg',512,null,gen_random_uuid(),drafts[i]);
    perform pg_temp.expect_rejection(format('select pg_temp.required_hit(%L,now(),true,%L)',slots[i],drafts[i]),
      '22023','This stop requires a photo or video before submission.');
    perform public.service_complete_patrol_evidence_upload(private.current_employee_id(),
      (receipt->>'evidenceId')::uuid,512,'image/jpeg','receipt');
  end loop;
  assert pg_temp.required_hit(slots[2],null,true,drafts[2])=drafts[2];
  for i in 1..4 loop
    continue when i=2;
    perform pg_temp.expect_rejection(format('select pg_temp.required_hit(%L,now(),true,%L)',slots[i],drafts[i]),
      '22023','Wait until the configured 30-minute spacing%');
    assert exists(select from public.patrol_hits h join public.patrol_hit_evidence e on e.hit_id=h.id
      where h.id=drafts[i] and h.status='draft' and h.obligation_id=slots[i] and e.status='stored');
  end loop;
  assert (select count(*)=1 from public.patrol_hit_obligations where requirement_id=rule and completed_hit_id is not null);
  assert (select count(*)=audits_before+1 from private.audit_events where operation='submit');
end
$field$;
