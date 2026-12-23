-- Rollback-only history on the miniature post-policy schema. Mirror production's
-- foundation and copy-on-write indexes, not hypothetical performance indexes.
alter table public.shift_assignments add unique (shift_id, employee_id);
alter table private.schedule_shift_revision_links add primary key (draft_schedule_id, source_shift_id);
create index schedule_shift_revision_links_draft_shift_idx on private.schedule_shift_revision_links (draft_shift_id);
create index schedule_shift_revision_links_source_idx on private.schedule_shift_revision_links (source_shift_id, draft_schedule_id);

-- 24 weeks x 16 revisions x 160 shifts. Lane 0 has unrelated approvals in
-- every prior revision of its week, but should still inherit the post policy.
insert into public.schedules
select pg_temp.fx(1000+n), case when n%16=15 then 'published' else 'superseded' end,
  date '2099-01-04'+n/16*7, 1+n%16, now() - (384-n)*interval '1 hour'
from generate_series(0,383) n;
insert into public.employees select pg_temp.fx(500+lane),'active' from generate_series(8,159) lane;
create temporary table history as
select n, lane, pg_temp.fx(1000+n) as schedule_id, pg_temp.fx(10000+n*160+lane) as shift_id,
  pg_temp.fx(100000+n*160+lane) as assignment_id,
  pg_temp.fx(case when lane=3 and n%16=15 then 3 when lane<8 then 2 else 500+lane end) as employee_id,
  timestamptz '2099-01-04 09:00:00+00' + (n/16*7+lane%7)*interval '1 day' as starts_at
from generate_series(0,383) n cross join generate_series(0,159) lane;
insert into public.shifts(id,schedule_id,post_id,starts_at,ends_at)
select shift_id,schedule_id,pg_temp.fx(30),starts_at,
  starts_at + case when lane=2 and n%16=15 then interval '6 hours' else interval '8 hours' end from history;
insert into public.shift_assignments(id,shift_id,employee_id)
select assignment_id,shift_id,employee_id from history;
insert into public.shift_assignments(id,shift_id,employee_id)
select pg_temp.fx(200000+n),shift_id,pg_temp.fx(3) from history where lane=4 and n%16=15;

-- Lane 5 rebases from revision 14, bypassing the approved sibling at 15.
insert into private.schedule_shift_revision_links(source_shift_id,draft_shift_id,source_schedule_id,draft_schedule_id)
select pg_temp.fx(10000+parent*160+lane),shift_id,pg_temp.fx(1000+parent),schedule_id
from (select *, n-case when lane=5 and n%16=15 then 2 else 1 end as parent from history) h
where n%16>0;
with approvals as (
  insert into private.floating_patrol_scope_approvals(shift_id,employee_id,revision,shift_assignment_id,
    shift_assigned_at,schedule_id,post_id,starts_at,ends_at,time_zone,requires_armed,reason,approved_by)
  select shift_id,employee_id,1,assignment_id,now(),schedule_id,pg_temp.fx(30),starts_at,starts_at+interval '8 hours',
    'America/Denver',false,'Synthetic prior approval',pg_temp.fx(1)
  from history where (lane between 8 and 31 and n%16<15) or (lane between 1 and 5 and n%16=14)
    or (lane=1 and n%16=15)
  returning shift_id,employee_id,revision
)
insert into private.floating_patrol_scope_properties(shift_id,employee_id,revision,site_id,client_id,hit_count)
select shift_id,employee_id,revision,pg_temp.fx(22),pg_temp.fx(11),4 from approvals;
analyze public.shifts;
analyze public.schedules;
analyze public.shift_assignments;
analyze private.schedule_shift_revision_links;
analyze private.floating_patrol_scope_approvals;
analyze private.floating_patrol_scope_properties;

-- A 1000 x 1000 default estimate can trigger per-shift JIT compilation
-- on installations with LLVM. Keep the estimate consistent across builds.
insert into results values ('lineage-one-row-plans',(
  select count(*)=3 and bool_and(p.prorows=1 and p.proretset) from pg_proc p where p.oid in (
    'private.floating_patrol_shift_v1(uuid,uuid)'::regprocedure,
    'private.floating_patrol_post_assignment_v1(uuid,timestamptz,boolean)'::regprocedure,
    'private.floating_patrol_scope_state_v1(uuid,uuid)'::regprocedure)));

-- Time both real service paths, not the setup. A slow ancestor lookup must
-- fail the native release gate even if it would eventually return correct IDs.
set local fixture.role = 'service_role';
set local statement_timeout = '4s';
-- Confirm the benchmark really exercises all 24 weeks and that the planner
-- expects one joined record for the relevant shift, not a million candidates.
insert into results select 'lineage-history-volume',
  count(*)=61440 and count(distinct lane)=160 and count(distinct n)=384 from history;
do $plan$
declare evidence json;
begin
  execute 'explain (analyze, format json, timing off)
    select 1 from private.floating_patrol_shift_v1(pg_temp.fx(2),pg_temp.fx(12401)) a
    cross join private.floating_patrol_scope_state_v1(pg_temp.fx(2),pg_temp.fx(12401)) b' into evidence;
  insert into results values ('lineage-join-estimate-and-result',
    (evidence#>>'{0,Plan,Plan Rows}')::int=1 and (evidence#>>'{0,Plan,Actual Rows}')::int=1);
end $plan$;
create temporary table lineage_batch as
select array_agg(shift_id order by n) as ids from history where lane=0 and n%16=15;
create temporary table lineage_reads as
select clock_timestamp() as started, public.service_get_floating_patrol_scopes_v1(pg_temp.fx(2),ids) as v1,
  public.service_get_floating_patrol_scopes_v2(pg_temp.fx(2),ids) as v2, clock_timestamp() as finished
from lineage_batch;
set local statement_timeout = '30s';
select jsonb_build_object('lineageMs',round(extract(epoch from finished-started)*1000)) from lineage_reads;
insert into results
select 'lineage-both-service-batches-inherit-only-approved-sites',
  v1=(select jsonb_agg(jsonb_build_object('shift_id',id,'employee_id',pg_temp.fx(2),
    'site_ids',pg_temp.props(21,22)) order by id) from unnest(ids) id)
  and v2=(select jsonb_agg(jsonb_build_object('shift_id',id,'employee_id',pg_temp.fx(2),
    'site_ids',pg_temp.props(21,22),'hit_counts',jsonb_build_object(pg_temp.fx(21),7)) order by id) from unnest(ids) id)
  and cardinality(ids)=24 from lineage_batch cross join lineage_reads;

-- First published week: 10000 + 15*160 + lane = 12400 + lane.
insert into results values
  ('lineage-unchanged-exact-retains-count',pg_temp.scope(2,12401)->'site_ids'=pg_temp.props(22)
    and pg_temp.required_hits(2,12401,22)=4 and pg_temp.required_hits(2,12401,21) is null
    and private.floating_patrol_site_authorized_v1(pg_temp.fx(2),pg_temp.fx(12401),pg_temp.fx(22))),
  ('lineage-edited-time-no-fallback',pg_temp.scope(2,12402) @> '{"status":"review_required","site_ids":[]}'
    and pg_temp.required_hits(2,12402,21) is null),
  ('lineage-replacement-guard-no-fallback',pg_temp.scope(3,12403) @> '{"status":"review_required","site_ids":[]}'
    and pg_temp.required_hits(3,12403,21) is null),
  ('lineage-co-staff-does-not-inherit-other-guard-exact',pg_temp.scope(3,12404)->'site_ids'=pg_temp.props(21,22)
    and pg_temp.required_hits(3,12404,21)=7),
  ('lineage-rebased-sibling-no-fallback',pg_temp.scope(2,12405) @> '{"status":"review_required","site_ids":[]}'
    and pg_temp.required_hits(2,12405,21) is null
    and not private.floating_patrol_site_authorized_v1(pg_temp.fx(2),pg_temp.fx(12405),pg_temp.fx(22))),
  ('lineage-previous-publication-no-authority',pg_temp.scope(2,12241)->'site_ids'='[]'
    and pg_temp.required_hits(2,12241,22) is null),
  ('lineage-private-helpers-stay-private',not exists (
    select from unnest(array['anon','authenticated','service_role']) r
    cross join unnest(array['private.floating_patrol_schedule_ancestors_v1(uuid)',
      'private.floating_patrol_predecessor_exists_v1(uuid,uuid)',
      'private.floating_patrol_scope_state_v1(uuid,uuid)']) f
    where has_function_privilege(r, f, 'execute')));

-- Invalid links must not join sibling families. Direct links are stricter:
-- even a cross-week link to a prior approval must block silent inheritance.
insert into private.schedule_shift_revision_links(source_shift_id,draft_shift_id,source_schedule_id,draft_schedule_id)
values (pg_temp.fx(11927),pg_temp.fx(12245),pg_temp.fx(1011),pg_temp.fx(1014)),
  (pg_temp.fx(14801),pg_temp.fx(12406),pg_temp.fx(1030),pg_temp.fx(1015));
insert into results values
  ('lineage-malformed-sibling-ignored',pg_temp.scope(2,12407)->'site_ids'=pg_temp.props(21,22)),
  ('lineage-unverified-direct-still-blocks',
    not exists (select from private.floating_patrol_schedule_ancestors_v1(pg_temp.fx(12406))
      where shift_id=pg_temp.fx(14801))
    and pg_temp.scope(2,12406) @> '{"status":"review_required","site_ids":[]}');

-- A long direct chain fails closed at 64 edges even without any approval.
-- A 65th edge must not extend the validated ancestor set.
insert into public.schedules
select pg_temp.fx(3000+n),case when n=65 then 'published' else 'superseded' end,
  date '2100-01-03',n+1,now() from generate_series(0,65) n;
insert into public.shifts(id,schedule_id,post_id,starts_at,ends_at)
select pg_temp.fx(4000+n),pg_temp.fx(3000+n),pg_temp.fx(30),'2100-01-03 09:00+00','2100-01-03 17:00+00'
from generate_series(0,65) n;
insert into public.shift_assignments(id,shift_id,employee_id) values (pg_temp.fx(5000),pg_temp.fx(4065),pg_temp.fx(2));
insert into private.schedule_shift_revision_links(source_shift_id,draft_shift_id,source_schedule_id,draft_schedule_id)
select pg_temp.fx(3999+n),pg_temp.fx(4000+n),pg_temp.fx(2999+n),pg_temp.fx(3000+n)
from generate_series(1,65) n;
insert into results values
  ('lineage-63-edges-no-prior',not private.floating_patrol_predecessor_exists_v1(pg_temp.fx(2),pg_temp.fx(4063))),
  ('lineage-64-edges-blocks',private.floating_patrol_predecessor_exists_v1(pg_temp.fx(2),pg_temp.fx(4064))),
  ('lineage-65-edges-bounded-and-denied',
    (select count(*)=65 and bool_and(shift_id<>pg_temp.fx(4000))
      from private.floating_patrol_schedule_ancestors_v1(pg_temp.fx(4065)))
    and pg_temp.scope(2,4065) @> '{"status":"review_required","site_ids":[]}');
