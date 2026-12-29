-- Extend only the synthetic evidence fixture. Its existing required hit is
-- exactly on the boundary, including the prior evidence/replay checks.
alter table public.patrol_hit_obligations
  add due_start_at timestamptz not null default now(),
  add due_end_at timestamptz not null default now() + interval '1 hour';

-- Reproduce the predecessor issue, then unwind the entire demonstration.
do $before$
declare
  o public.patrol_hit_obligations%rowtype;
  early uuid;
begin
  update public.patrol_route_stops set require_evidence=false;
  update public.patrol_hit_obligations set status='scheduled', due_start_at=now()+interval '1 minute'
    returning * into strict o;
  early := public.save_patrol_hit(null,o.assignment_id,o.stop_id,o.id,null,'required','secure',
    'Checked the synthetic entrance and gates.',null,'unavailable',null,null,null,now(),gen_random_uuid(),true);
  assert exists(select from public.patrol_hit_obligations where completed_hit_id=early and due_start_at>now());
  raise sqlstate 'P0013';
exception when sqlstate 'P0013' then null;
end
$before$;

-- Snapshot the pre-upgrade public wrappers, which must not change.
create temp table patrol_public_before as
  select oid,prosrc,proacl from pg_proc where pronamespace='public'::regnamespace
    and proname in ('save_patrol_hit','get_patrol_workspace');
