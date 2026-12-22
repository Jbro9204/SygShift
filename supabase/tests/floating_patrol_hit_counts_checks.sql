-- Runs only inside the synthetic policy harness after its original v1 cases.
-- Post 30 is revoked at revision 5; 50 has exact revision 1, 51 a revocation.
set local fixture.role = 'authenticated';
set local fixture.mfa = 'yes';
select set_config('fixture.actor', pg_temp.fx(1)::text, true);
create function pg_temp.save_counts(revision integer, counts jsonb) returns jsonb language sql as $$
  select public.save_floating_patrol_post_scope_v2(pg_temp.fx(30), array[pg_temp.fx(21),pg_temp.fx(22)],
    revision, 'Dispatch approved sites and required hits', counts)
$$;
create function pg_temp.save_exact_counts(shift_number integer, employee_number integer, revision integer, counts jsonb, post_revision integer)
returns jsonb language sql as $$
  select public.save_floating_patrol_scope_v2(pg_temp.fx(shift_number),pg_temp.fx(employee_number),
    array[pg_temp.fx(21),pg_temp.fx(22)],revision,'Reviewed shift-specific hit counts',counts,post_revision)
$$;
create function pg_temp.guard_counts(guard_number integer, shift_number integer) returns jsonb language sql as $$
  select public.service_get_floating_patrol_scopes_v2(pg_temp.fx(guard_number),array[pg_temp.fx(shift_number)]) #> '{0,hit_counts}'
$$;
create function pg_temp.required_hits(guard_number integer, shift_number integer, site_number integer) returns integer language sql as $$
  select private.floating_patrol_site_hit_count_v1(pg_temp.fx(guard_number),pg_temp.fx(shift_number),pg_temp.fx(site_number))
$$;

insert into results values
  ('legacy-approvals-use-default', public.get_floating_patrol_scope_v2(pg_temp.fx(50),pg_temp.fx(2))->'hitCounts' = '{}'::jsonb),
  ('server-returns-managed-round-exception', public.get_floating_patrol_post_scope_v2(pg_temp.fx(30))->'managedSiteIds'
    = '["265223eb-2db8-4cfd-b7cf-70e705fe6182"]'::jsonb),
  ('managed-rounds-deny-explicit-count', pg_temp.expect_failure('22023',$test$
    select public.save_floating_patrol_post_scope_v2(pg_temp.fx(30), array['265223eb-2db8-4cfd-b7cf-70e705fe6182'::uuid],
      5, 'Managed rounds are independent', '{"265223eb-2db8-4cfd-b7cf-70e705fe6182":2}')$test$)),
  ('cannot-target-unselected-site', pg_temp.expect_failure('22023',$test$select pg_temp.save_counts(5,jsonb_build_object(pg_temp.fx(23),5))$test$)),
  ('cannot-target-unselected-shift-site', pg_temp.expect_failure('22023',$test$select pg_temp.save_exact_counts(50,2,1,jsonb_build_object(pg_temp.fx(23),1),null)$test$)),
  ('cannot-target-arbitrary-key', pg_temp.expect_failure('22023',$test$select pg_temp.save_counts(5,'{"unknown":2}')$test$)),
  ('no-null-map', pg_temp.expect_failure('22023',$test$select pg_temp.save_counts(5,null)$test$)),
  ('no-array-map', pg_temp.expect_failure('22023',$test$select pg_temp.save_counts(5,'[]')$test$)),
  ('picker-must-be-service', pg_temp.expect_failure('42501',$test$select pg_temp.guard_counts(2,50)$test$));
insert into results
  select 'invalid-hit-count-' || value::text, pg_temp.expect_failure('22023',
    format('select pg_temp.save_counts(5, jsonb_build_object(pg_temp.fx(21), %L::jsonb))', value::text))
  from jsonb_array_elements('[null,0,-2,1.5,49,"3",true,{},[]]'::jsonb);

select set_config('fixture.actor', pg_temp.fx(2)::text, true);
insert into results values
  ('guard-cannot-read-manager-counts', pg_temp.expect_failure('42501',$test$select public.get_floating_patrol_scope_v2(pg_temp.fx(50),pg_temp.fx(2))$test$)),
  ('guard-cannot-edit-post-counts', pg_temp.expect_failure('42501',$test$select pg_temp.save_counts(5,'{}')$test$)),
  ('guard-cannot-edit-shift-counts', pg_temp.expect_failure('42501',$test$select pg_temp.save_exact_counts(50,2,1,'{}',null)$test$));
select set_config('fixture.actor', pg_temp.fx(1)::text, true);
set local fixture.mfa = 'no';
insert into results values
  ('post-count-requires-mfa', pg_temp.expect_failure('42501',$test$select pg_temp.save_counts(5,'{}')$test$)),
  ('shift-count-requires-mfa', pg_temp.expect_failure('42501',$test$select pg_temp.save_exact_counts(50,2,1,'{}',null)$test$));
set local fixture.mfa = 'yes';
insert into results values
  ('post-save-min-and-max',pg_temp.save_counts(5,jsonb_build_object(pg_temp.fx(21),1,pg_temp.fx(22),48))->'hitCounts'
    = jsonb_build_object(pg_temp.fx(21),1,pg_temp.fx(22),48));
insert into results values
  ('post-readback-counts',public.get_floating_patrol_post_scope_v2(pg_temp.fx(30))->'hitCounts'
    = jsonb_build_object(pg_temp.fx(21),1,pg_temp.fx(22),48)),
  ('post-count-inherited-on-review',public.get_floating_patrol_scope_v2(pg_temp.fx(52),pg_temp.fx(3))
    @> jsonb_build_object('postRevision',6,'hitCounts',jsonb_build_object(pg_temp.fx(21),1,pg_temp.fx(22),48))),
  ('post-count-readback-audited',exists(select 1 from private.audit_events where table_name = 'floating_patrol_post_policies'
    and new_record->'revision' = '6'::jsonb and new_record->'hitCounts' = jsonb_build_object(pg_temp.fx(21),1,pg_temp.fx(22),48))),
  ('stale-post-rejected', pg_temp.expect_failure('PT409',$test$select pg_temp.save_counts(5,'{}')$test$)),
  ('stale-shift-rejected', pg_temp.expect_failure('PT409',$test$select pg_temp.save_exact_counts(50,2,null,'{}',null)$test$)),
  ('stale-inheritance-rejected', pg_temp.expect_failure('PT409',$test$select pg_temp.save_exact_counts(52,3,null,'{}',5)$test$)),
  ('native-route-still-wins', pg_temp.expect_failure('PT409',$test$select pg_temp.save_exact_counts(55,2,null,'{}',6)$test$));

set local fixture.role = 'service_role';
insert into results values
  ('picker-reflects-approved-counts',pg_temp.guard_counts(3,52) = jsonb_build_object(pg_temp.fx(21),1,pg_temp.fx(22),48)),
  ('writer-reflects-approved-counts',pg_temp.required_hits(3,52,21) = 1 and pg_temp.required_hits(3,52,22) = 48),
  ('unapproved-count-not-exposed',pg_temp.required_hits(3,52,23) is null),
  ('revocation-hides-counts', pg_temp.guard_counts(2,51) = '{}'::jsonb and pg_temp.required_hits(2,51,21) is null),
  ('other-employee-denied-counts',pg_temp.guard_counts(2,52) is null and pg_temp.required_hits(2,52,21) is null),
  ('native-route-denied-counts',pg_temp.guard_counts(2,55) is null and pg_temp.required_hits(2,55,21) is null),
  ('superseded-shift-denied-counts',pg_temp.required_hits(2,57,21) is null);
update public.sites set client_id=pg_temp.fx(10) where id=pg_temp.fx(22);
insert into results values
  ('client-change-removes-count',pg_temp.guard_counts(3,52) = jsonb_build_object(pg_temp.fx(21),1)
    and pg_temp.required_hits(3,52,22) is null),
  ('client-change-blocks-stale-shift-override', pg_temp.expect_failure('PT409',
    $test$select pg_temp.save_exact_counts(52,3,null,jsonb_build_object(pg_temp.fx(22),7),6)$test$));
update public.sites set client_id=pg_temp.fx(11) where id=pg_temp.fx(22);

-- Pin this synthetic pending shift to the last approval before its end.
update public.shifts set ends_at=(select approved_at + interval '1 microsecond'
  from private.floating_patrol_post_policies where post_id=pg_temp.fx(30) and revision=6) where id=pg_temp.fx(56);
set local fixture.role = 'authenticated';
select pg_temp.save_counts(6,jsonb_build_object(pg_temp.fx(21),7));
set local fixture.role = 'service_role';
insert into results values
  ('pending-shift-retains-end-counts',pg_temp.guard_counts(2,56) = jsonb_build_object(pg_temp.fx(21),1,pg_temp.fx(22),48)
    and pg_temp.required_hits(2,56,22) = 48),
  ('current-shift-uses-edited-counts-and-default', pg_temp.guard_counts(3,52) = jsonb_build_object(pg_temp.fx(21),7)
    and pg_temp.required_hits(3,52,22) is null);
set local fixture.role = 'authenticated';
select pg_temp.save_post(7,21,22);
insert into results values ('legacy-post-writer-retains-count',
  public.get_floating_patrol_post_scope_v2(pg_temp.fx(30))->'hitCounts' = jsonb_build_object(pg_temp.fx(21),7));

select set_config('fixture.actor', pg_temp.fx(4)::text, true);
insert into results values
  ('assignment-manager-cannot-edit-post', pg_temp.expect_failure('42501',$test$select pg_temp.save_counts(8,'{}')$test$)),
  ('assignment-manager-can-edit-shift', pg_temp.save_exact_counts(52,3,null,jsonb_build_object(pg_temp.fx(22),4),8)
    @> jsonb_build_object('revision',1,'postRevision',null,'hitCounts',jsonb_build_object(pg_temp.fx(22),4)));
insert into results values
  ('shift-audit-includes-counts', exists(select 1 from private.audit_events where table_name='floating_patrol_scope_approvals'
    and employee_id=pg_temp.fx(4) and new_record->'hitCounts' = jsonb_build_object(pg_temp.fx(22),4))),
  ('shift-count-readback',public.get_floating_patrol_scope_v2(pg_temp.fx(52),pg_temp.fx(3))->'hitCounts'
    = jsonb_build_object(pg_temp.fx(22),4)),
  ('post-count-history-immutable',pg_temp.expect_failure('42501',$test$update private.floating_patrol_post_policy_properties set hit_count=1$test$)),
  ('shift-count-history-immutable',pg_temp.expect_failure('42501',$test$update private.floating_patrol_scope_properties set hit_count=1$test$));
select public.save_floating_patrol_scope_v1(pg_temp.fx(52),pg_temp.fx(3),array[pg_temp.fx(21),pg_temp.fx(22)],1,'Retain both sites through older client');
set local fixture.role = 'service_role';
insert into results values
  ('legacy-shift-writer-retains-count',pg_temp.required_hits(3,52,22) = 4),
  ('shift-blank-does-not-inherit-post-count',pg_temp.required_hits(3,52,21) is null
    and pg_temp.guard_counts(3,52) = jsonb_build_object(pg_temp.fx(22),4));

-- Simulate the separately owned resolver being installed after SygShift.
-- A shared run was enrolled with a different count and cannot gain sites.
create function private.sygilant_floating_run_counts_v1(uuid,uuid,integer,uuid[])
returns jsonb language sql stable security invoker set search_path = '' as $$
  select private.floating_patrol_hit_counts_v1($1,$2,$3,$4) ||
    case when $1=pg_temp.fx(3) and $2=pg_temp.fx(52) and pg_temp.fx(22)=any($4)
      then jsonb_build_object(pg_temp.fx(22),6) else '{}'::jsonb end
$$;
insert into results values
  ('shared-run-pins-picker-and-writer', pg_temp.guard_counts(3,52) = jsonb_build_object(pg_temp.fx(22),6)
    and pg_temp.required_hits(3,52,22) = 6),
  ('shared-run-never-expands-scope', pg_temp.required_hits(3,52,23) is null and pg_temp.required_hits(3,52,21) is null),
  ('shared-run-does-not-pin-editor',public.get_floating_patrol_scope_v2(pg_temp.fx(52),pg_temp.fx(3))->'hitCounts'
    = jsonb_build_object(pg_temp.fx(22),4));
set local fixture.role = 'authenticated';
select pg_temp.save_exact_counts(52,3,2,'{}',null);
insert into results values ('explicit-clear-restores-site-default',
  public.get_floating_patrol_scope_v2(pg_temp.fx(52),pg_temp.fx(3))->'hitCounts' = '{}'::jsonb);
select public.save_floating_patrol_scope_v2(pg_temp.fx(52),pg_temp.fx(3),'{}',3,'Revoke this one approval','{}',null);
set local fixture.role = 'service_role';
insert into results values
  ('exact-revocation-preserved-no-fallback',pg_temp.guard_counts(3,52) = '{}'::jsonb and pg_temp.required_hits(3,52,21) is null),
  ('original-count-preserved',exists(select 1 from private.floating_patrol_scope_properties
    where shift_id=pg_temp.fx(52) and revision=1 and site_id=pg_temp.fx(22) and hit_count=4)),
  ('counts-do-not-write-schedules-payroll-clock-or-native', (select state from protected_before) = (select state from protected_state));
