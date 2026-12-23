-- Synthetic catalog in the rollback-only post-policy harness. Post 30 has
-- 21 and 22, shift 50 has only 23, shift 51 has been explicitly revoked.
set local fixture.role = 'authenticated';
set local fixture.mfa = 'yes';
select set_config('fixture.actor',pg_temp.fx(1)::text,true);
create function pg_temp.post_defaults() returns jsonb language sql as $$
  select public.get_floating_patrol_post_scope_v2(pg_temp.fx(30))->'siteDefaultHitCounts'
$$;
create function pg_temp.shift_defaults(n integer) returns jsonb language sql as $$
  select public.get_floating_patrol_scope_v2(pg_temp.fx(n),pg_temp.fx(2))->'siteDefaultHitCounts'
$$;
insert into results values ('defaults-standalone-without-catalog', pg_temp.post_defaults()='{}'::jsonb);

alter table public.sites add column time_zone text default 'America/Denver';
create table public.sygilant_document_templates (
  id uuid primary key, template_key text, scope text, site_id uuid, client_id uuid,
  document_type text default 'patrol_shift_log', status text default 'active',
  current_version_id uuid, active_version_id uuid, effective_from date default '2000-01-01', effective_until date
);
create table public.sygilant_document_template_versions (
  id uuid primary key, template_id uuid, content_definition jsonb
);
insert into public.sygilant_document_templates (id,template_key,scope,site_id,client_id,current_version_id,active_version_id)
values
  (pg_temp.fx(80),'system_standard_patrol_shift_log','company',null,null,pg_temp.fx(90),pg_temp.fx(90)),
  (pg_temp.fx(81),'custom','site',pg_temp.fx(21),pg_temp.fx(10),pg_temp.fx(91),pg_temp.fx(91)),
  (pg_temp.fx(82),'different_client','site',pg_temp.fx(22),pg_temp.fx(10),pg_temp.fx(92),pg_temp.fx(92));
insert into public.sygilant_document_template_versions
select pg_temp.fx(90+n),pg_temp.fx(80+n),jsonb_build_object('patrolTemplate',jsonb_build_object(
  'controls',jsonb_build_object('availableModes',jsonb_build_array(
    jsonb_build_object('kind','fixed','key','other','hitCount',48),
    jsonb_build_object('kind','fixed','key','patrol','hitCount',1+3*n)))))
from generate_series(0,2) n;
insert into results values
  ('defaults-separate-from-overrides',public.get_floating_patrol_post_scope_v2(pg_temp.fx(30))
    @> jsonb_build_object('hitCounts',jsonb_build_object(pg_temp.fx(21),7),
      'siteDefaultHitCounts',jsonb_build_object(pg_temp.fx(21),4,pg_temp.fx(22),1))),
  ('defaults-exact-shift-only',pg_temp.shift_defaults(50)=jsonb_build_object(pg_temp.fx(23),1)),
  ('defaults-revocation-empty',pg_temp.shift_defaults(51)='{}'::jsonb),
  ('defaults-native-route-empty',pg_temp.shift_defaults(55)='{}'::jsonb),
  ('defaults-no-inactive-or-other-clients',pg_temp.post_defaults()=jsonb_build_object(pg_temp.fx(21),4,pg_temp.fx(22),1));
select set_config('fixture.actor',pg_temp.fx(2)::text,true);
insert into results values
  ('defaults-guard-denied-post',pg_temp.expect_failure('42501','select pg_temp.post_defaults()')),
  ('defaults-guard-denied-shift',pg_temp.expect_failure('42501','select pg_temp.shift_defaults(50)'));
select set_config('fixture.actor',pg_temp.fx(1)::text,true);
set local fixture.mfa = 'no';
insert into results values
  ('defaults-mfa-required',pg_temp.expect_failure('42501','select pg_temp.post_defaults()')
    and pg_temp.expect_failure('42501','select pg_temp.shift_defaults(50)'));
set local fixture.mfa = 'yes';
update public.clients set status = 'paused' where id = pg_temp.fx(11);
insert into results values ('defaults-blocked-site-hidden',pg_temp.post_defaults()=jsonb_build_object(pg_temp.fx(21),4));
update public.clients set status = 'active' where id = pg_temp.fx(11);

-- Exercise an inherited assignment on the next local service day.
insert into public.shifts(id,schedule_id,post_id,starts_at,ends_at)
values (pg_temp.fx(58),pg_temp.fx(40),pg_temp.fx(30),now()+interval '2 days',now()+interval '2 days 4 hours');
insert into public.shift_assignments(id,shift_id,employee_id) values (pg_temp.fx(68),pg_temp.fx(58),pg_temp.fx(2));
update public.sygilant_document_templates set effective_from = (now() at time zone 'America/Denver')::date + 1 where id=pg_temp.fx(81);
insert into results values
  ('defaults-post-not-yet-effective',pg_temp.post_defaults()=jsonb_build_object(pg_temp.fx(22),1)),
  ('defaults-inherited-shift-service-date',pg_temp.shift_defaults(58)=jsonb_build_object(pg_temp.fx(21),4,pg_temp.fx(22),1));
update public.sygilant_document_templates set effective_from='2000-01-01' where id=pg_temp.fx(81);
do $invalid$
declare invalid jsonb;
begin
  for invalid in select value from jsonb_array_elements('[
    [{"key":"patrol","kind":"hourly","hitCount":2}], [{"key":"patrol","kind":"fixed","hitCount":"5"}],
    [{"key":"patrol","kind":"fixed","hitCount":49}], [{"key":"patrol","kind":"fixed","hitCount":0}],
    [{"key":"patrol","kind":"fixed","hitCount":2},{"key":"patrol","kind":"fixed","hitCount":3}], {}, null
  ]'::jsonb) loop
    update public.sygilant_document_template_versions set content_definition =
      jsonb_set(content_definition,'{patrolTemplate,controls,availableModes}',invalid) where id=pg_temp.fx(91);
    insert into results values ('defaults-unknown-'||invalid::text,pg_temp.post_defaults()=jsonb_build_object(pg_temp.fx(22),1));
  end loop;
end;
$invalid$;
