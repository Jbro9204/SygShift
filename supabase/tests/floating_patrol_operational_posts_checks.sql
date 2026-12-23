-- Synthetic: one overnight operational post, two guards, and an unrelated post
-- with the same title. No list is inherited by title. The assigned properties
-- span two clients, neither of which owns the scheduling anchor.
set local fixture.role = 'authenticated';
set local fixture.mfa = 'yes';
select set_config('fixture.actor',pg_temp.fx(1)::text,true);
insert into public.sites(id,client_id,active,name,code) values
  (pg_temp.fx(310),null,true,'PATROL LIBRARY','LIB'),
  (pg_temp.fx(311),null,true,'Other patrol',null),
  (pg_temp.fx(312),null,false,'Inactive anchor',null);
insert into public.posts(id,site_id,active,requires_armed,name) values
  (pg_temp.fx(320),pg_temp.fx(310),true,false,'Patrol Agent'),
  (pg_temp.fx(321),pg_temp.fx(311),true,false,'Patrol Agent'),
  (pg_temp.fx(322),pg_temp.fx(310),false,false,'Inactive post'),
  (pg_temp.fx(323),pg_temp.fx(312),true,false,'Inactive anchor'),
  (pg_temp.fx(324),pg_temp.fx(24),true,false,'Paused client');
create function pg_temp.approve_operational(post_n integer,revision integer,site_n integer) returns jsonb language sql as $$
  select public.save_floating_patrol_post_scope_v2(pg_temp.fx(post_n),array[pg_temp.fx(21),pg_temp.fx(site_n)],
    revision,'Verified overnight coverage',jsonb_build_object(pg_temp.fx(21),2))
$$;
insert into results values
  ('anchors-only-active-internal-posts', (select jsonb_array_length(w->'operationalPosts')=2
      and w->'operationalPosts' @> jsonb_build_array(jsonb_build_object('siteName','PATROL LIBRARY','postId',pg_temp.fx(320)))
      and w->'locations'='[]'::jsonb from public.get_patrol_workspace() w)),
  ('anchors-no-automatic-access',not exists(select from private.floating_patrol_post_policies where post_id=pg_temp.fx(320))),
  ('anchors-never-a-destination',pg_temp.expect_failure('22023','select pg_temp.approve_operational(320,null,310)')),
  ('anchors-destination-needs-active-client',pg_temp.expect_failure('22023','select pg_temp.approve_operational(320,null,24)')),
  ('anchors-no-inactive-post',pg_temp.expect_failure('22023','select pg_temp.approve_operational(322,null,22)')),
  ('anchors-no-inactive-site',pg_temp.expect_failure('22023','select pg_temp.approve_operational(323,null,22)')),
  ('anchors-no-paused-client',pg_temp.expect_failure('22023','select pg_temp.approve_operational(324,null,22)'));
select set_config('fixture.actor',pg_temp.fx(2)::text,true);
insert into results values ('anchors-guard-denied',not (public.get_patrol_workspace() ? 'operationalPosts')
  and pg_temp.expect_failure('42501','select pg_temp.approve_operational(320,null,22)'));
select set_config('fixture.actor',pg_temp.fx(4)::text,true);
insert into results values ('anchors-assignment-only-denied',not (public.get_patrol_workspace() ? 'operationalPosts')
  and pg_temp.expect_failure('42501','select pg_temp.approve_operational(320,null,22)'));
select set_config('fixture.actor',pg_temp.fx(1)::text,true);
set local fixture.mfa = 'no';
insert into results values ('anchors-no-mfa-denied',not (public.get_patrol_workspace() ? 'operationalPosts')
  and pg_temp.expect_failure('42501','select pg_temp.approve_operational(320,null,22)'));
set local fixture.mfa = 'yes';
insert into results values ('anchors-save-before-scheduling',pg_temp.approve_operational(320,null,22)
  @> jsonb_build_object('active',true,'revision',1,'siteIds',pg_temp.props(21,22),'hitCounts',jsonb_build_object(pg_temp.fx(21),2)));
insert into results values
  ('anchors-save-does-not-invent-client',exists(select from private.floating_patrol_post_policies
    where post_id=pg_temp.fx(320) and anchor_site_id=pg_temp.fx(310) and anchor_client_id is null)),
  ('anchors-stale-approval-denied',pg_temp.expect_failure('PT409','select pg_temp.approve_operational(320,null,22)'));
insert into public.schedules(id,status,week_starts_on,revision,published_at,previous_revision_id,published_by)
values (pg_temp.fx(330),'published',current_date + 28,1,now(),null,pg_temp.fx(1)),
       (pg_temp.fx(331),'draft',current_date + 28,2,null,pg_temp.fx(330),pg_temp.fx(1));
insert into public.shifts(id,schedule_id,post_id,starts_at,ends_at)
select pg_temp.fx(340+n),pg_temp.fx(330+n/3),pg_temp.fx(case when n%3=2 then 321 else 320 end),
  now()+interval '28 days'+n%3*interval '5 hours',now()+interval '28 days 5 hours'+n%3*interval '5 hours'
from generate_series(0,5) n;
insert into public.shift_assignments(id,shift_id,employee_id)
select pg_temp.fx(350+n),pg_temp.fx(340+n),pg_temp.fx(case when n%3=1 then 3 else 2 end) from generate_series(0,5) n;
insert into private.schedule_shift_revision_links(source_shift_id,draft_shift_id,source_schedule_id,draft_schedule_id)
select pg_temp.fx(340+n),pg_temp.fx(343+n),pg_temp.fx(330),pg_temp.fx(331) from generate_series(0,2) n;
set local fixture.role = 'service_role';
insert into results values
  ('anchors-guard-one-both-clients',pg_temp.scope(2,340)->'site_ids'=pg_temp.props(21,22)
    and pg_temp.guard_counts(2,340)=jsonb_build_object(pg_temp.fx(21),2)),
  ('anchors-guard-two-same-list',pg_temp.scope(3,341)->'site_ids'=pg_temp.props(21,22)),
  ('anchors-report-authority',private.floating_patrol_site_authorized_v1(pg_temp.fx(2),pg_temp.fx(340),pg_temp.fx(21))
    and not private.floating_patrol_site_authorized_v1(pg_temp.fx(2),pg_temp.fx(340),pg_temp.fx(310))
    and not private.floating_patrol_site_authorized_v1(pg_temp.fx(2),pg_temp.fx(340),pg_temp.fx(23))),
  ('anchors-same-name-not-granted',pg_temp.scope(2,342)->>'status'='not_configured'),
  ('anchors-wrong-guard-denied',pg_temp.scope(3,340)->>'status'='ineligible'),
  ('anchors-draft-not-authorized',pg_temp.scope(2,343)->>'status'='ineligible');
set local fixture.role = 'authenticated';
select public.save_floating_patrol_scope_v2(pg_temp.fx(341),pg_temp.fx(3),array[pg_temp.fx(22)],null,
  'Specific relief override', jsonb_build_object(pg_temp.fx(22),4),1);
update public.schedules set status='superseded' where id=pg_temp.fx(330);
update public.schedules set status='published',published_at=clock_timestamp() where id=pg_temp.fx(331);
set local fixture.role = 'service_role';
insert into results values
  ('anchors-republish-replaces-old-shift',pg_temp.scope(2,340)->>'status'='ineligible'
    and pg_temp.scope(2,343)->'site_ids'=pg_temp.props(21,22) and pg_temp.required_hits(2,343,21)=2),
  ('anchors-republish-v1-fire-watch',public.service_get_floating_patrol_scopes_v1(pg_temp.fx(2),array[pg_temp.fx(343)])
    #> '{0,site_ids}'=pg_temp.props(21,22)),
  ('anchors-republish-exact-precedence',pg_temp.scope(3,344)->'site_ids'=pg_temp.props(22)
    and pg_temp.required_hits(3,344,22)=4 and pg_temp.required_hits(3,344,21) is null),
  ('anchors-immutable-snapshot',pg_temp.expect_failure('42501','update private.floating_patrol_post_policies set anchor_client_id=pg_temp.fx(10) where post_id=pg_temp.fx(320)'));
update public.sites set active=false where id=pg_temp.fx(310);
insert into results values ('anchors-inactive-denies',pg_temp.scope(2,343)->>'status'='blocked');
update public.sites set active=true,client_id=pg_temp.fx(10) where id=pg_temp.fx(310);
insert into results values ('anchors-new-client-requires-review',pg_temp.scope(2,343)->>'status'='blocked');
update public.sites set client_id=null where id=pg_temp.fx(310);
update public.posts set requires_armed=true where id=pg_temp.fx(320);
insert into results values ('anchors-armed-change-denies',pg_temp.scope(2,343)->>'status'='blocked');
update public.posts set requires_armed=false,site_id=pg_temp.fx(311) where id=pg_temp.fx(320);
insert into results values ('anchors-new-anchor-denies',pg_temp.scope(2,343)->>'status'='blocked');
update public.posts set site_id=pg_temp.fx(310) where id=pg_temp.fx(320);
update public.sites set client_id=null where id=pg_temp.fx(21);
insert into results values ('anchors-lost-property-client-denied',pg_temp.scope(2,343)->'site_ids'=pg_temp.props(22)
  and pg_temp.required_hits(2,343,21) is null);
set local fixture.role = 'authenticated';
select public.save_floating_patrol_post_scope_v2(pg_temp.fx(320),'{}',1,'End reusable patrol approval','{}');
insert into results values ('anchors-revoked-without-affecting-exact',pg_temp.scope(2,343)->>'status'='blocked'
  and pg_temp.scope(3,344)->'site_ids'=pg_temp.props(22)
  and (select count(*)=2 from private.audit_events where row_id=pg_temp.fx(320)::text and table_name='floating_patrol_post_policies'));
