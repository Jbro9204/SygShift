import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync } from 'node:fs'
import net from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { isolatedPostgresRuntime, startIsolatedPostgres, stopIsolatedPostgres } from './isolated-postgres-startup.mjs'

assert.equal(process.argv.length, 2)
const environment = Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^(PG|DATABASE_URL|SUPABASE_)/iu.test(key)))
const { bin, extension } = isolatedPostgresRuntime({ platform: process.platform, environment })
const root = join(import.meta.dirname, '..')
const migration = readFileSync(join(root, 'supabase/migrations/20261230143000_guard_acceptance_patrol_training_isolation.sql'), 'utf8').replaceAll('\r\n', '\n')
assert(migration.startsWith('begin;') && migration.trimEnd().endsWith('commit;'))

function sourceBlock(name, start, end) {
  const text = readFileSync(join(root, 'supabase/migrations', name + '.sql'), 'utf8').replaceAll('\r\n', '\n')
  const a = text.indexOf(start)
  const b = text.indexOf(end, a)
  assert(a >= 0 && b > a, 'Missing local patrol fixture: ' + name)
  return text.slice(a, b)
}

function documentRoutine(name, routine) {
  const source = readFileSync(join(root, 'supabase/migrations', name + '.sql'), 'utf8').replaceAll('\r\n', '\n')
  const start = source.indexOf('function ' + routine + '(')
  const end = source.indexOf('$$;', start)
  assert(start >= 0 && end > start, 'Missing local document routine: ' + routine)
  let definition = 'create ' + source.slice(start, end + 3)
  if (routine === 'public.service_consume_hr_document_access_grant') {
    const vault = sourceBlock('20261209202826_protected_hr_separation_vault',
      '$after$  if document_record.vault_code = \'hr-separation\' and grant_record.authorization_source', '$after$, 1);')
    definition = definition.replace("  if grant_record.authorization_source='permission' then", () => vault.slice('$after$'.length))
  }
  return definition + '\nrevoke all on function ' + routine + ' from public,anon,authenticated;'
    + (routine.startsWith('public.') ? '\ngrant execute on function ' + routine + ' to service_role;' : '')
}

const documents = [
  readFileSync(join(root, 'tools/fixtures/guard-649-documents-schema.sql'), 'utf8'),
  documentRoutine('20260830200000_hris_stage4_document_workflows', 'private.service_require_active_hr_document_employee'),
  documentRoutine('20260830200000_hris_stage4_document_workflows', 'public.service_get_my_hr_document_workspace'),
  documentRoutine('20260912100000_unified_thirty_minute_hr_mfa_window', 'private.document_studio_require_recent_mfa'),
  documentRoutine('20260912100000_unified_thirty_minute_hr_mfa_window', 'public.service_issue_my_hr_document_access_grant'),
  documentRoutine('20260912100000_unified_thirty_minute_hr_mfa_window', 'public.service_complete_hr_document_assignment'),
  documentRoutine('20260902202948_enterprise_document_studio', 'private.document_studio_require_service'),
  documentRoutine('20260902202948_enterprise_document_studio', 'private.document_studio_require_actor'),
  documentRoutine('20260902202948_enterprise_document_studio', 'public.service_get_my_signature_workspace'),
  documentRoutine('20260902202948_enterprise_document_studio', 'public.service_get_my_document_action_count'),
  documentRoutine('20260902202948_enterprise_document_studio', 'public.service_issue_my_signature_document_access_grant'),
  documentRoutine('20260902202948_enterprise_document_studio', 'public.service_get_signature_audit_certificate_access'),
  documentRoutine('20260902202948_enterprise_document_studio', 'public.service_consume_hr_document_access_grant'),
  documentRoutine('20260909220000_employee_writeup_and_signature_delivery', 'public.service_record_signature_action'),
].join('\n')

const sql = `
begin;
set local plpgsql.check_asserts = on;
create schema private;
create schema auth;
create role anon; create role authenticated; create role service_role;
create type public.schedule_status as enum ('draft','published','superseded','archived');
create table public.employees(id uuid primary key, first_name text, last_name text, status text);
create table public.clients(id uuid primary key, display_name text);
create table public.sites(id uuid primary key, client_id uuid, code text, name text);
create table public.posts(id uuid primary key, site_id uuid);
create table public.events(id uuid primary key, site_id uuid);
create table public.schedules(
  id uuid primary key, week_starts_on date, revision integer, status public.schedule_status,
  previous_revision_id uuid, published_at timestamptz, published_by uuid, publication_revision integer, updated_at timestamptz default now()
);
create table public.shifts(
  id uuid primary key, schedule_id uuid, post_id uuid, event_id uuid, starts_at timestamptz, ends_at timestamptz,
  time_zone text, time_zone_source text, time_zone_employee_id uuid, requires_armed boolean, work_type text,
  assignment_type text, payroll_category text, coverage_source_shift_id uuid, canceled_at timestamptz
);
create table public.shift_assignments(
  id uuid primary key, shift_id uuid, employee_id uuid, status text, canceled_at timestamptz
);
create table public.shift_requests(id uuid primary key default gen_random_uuid(), shift_id uuid, employee_id uuid, employee_note text);
create table public.patrol_assignments(
  id uuid primary key, route_id uuid, route_version_id uuid, shift_id uuid, employee_id uuid,
  service_date date, status text, assigned_by uuid, canceled_at timestamptz, cancellation_reason text
);
create table private.training_accounts(employee_id uuid primary key);
create table private.audit_events(
  id uuid primary key default gen_random_uuid(), auth_user_id uuid, employee_id uuid,
  schema_name text, table_name text, operation text, row_id text, new_record jsonb
);
create table private.schedule_shift_revision_links(
  draft_schedule_id uuid, source_schedule_id uuid, source_shift_id uuid, draft_shift_id uuid, created_by uuid,
  primary key (draft_schedule_id, source_shift_id),
  constraint schedule_shift_revision_links_distinct_shift check (source_shift_id <> draft_shift_id)
);
create table private.patrol_schedule_continuity(
  id uuid primary key default gen_random_uuid(), assignment_id uuid, source_shift_id uuid, target_shift_id uuid,
  target_schedule_id uuid, employee_id uuid, status text, reason text, created_by uuid, created_at timestamptz default now()
);
create unique index patrol_schedule_continuity_receipt_key on private.patrol_schedule_continuity
  (assignment_id, target_schedule_id, coalesce(target_shift_id, '00000000-0000-0000-0000-000000000000'::uuid));
create table private.patrol_schedule_resolution_receipts(continuity_id uuid primary key);
create function private.current_employee_id() returns uuid language sql stable as $$ select nullif(current_setting('fixture.actor', true), '')::uuid $$;
create function auth.uid() returns uuid language sql stable as $$ select private.current_employee_id() $$;
create function public.has_effective_permission(code text) returns boolean language sql stable as $$
 select code = 'patrol.assignments.manage' and private.current_employee_id() = '10000000-0000-4000-8000-000000000001'
$$;
create function private.patrol_can_manage() returns boolean language sql stable as $$ select false $$;
create table public.patrol_hit_obligations(id uuid primary key, assignment_id uuid, status text, completed_hit_id uuid, due_start_at timestamptz, reconciled_at timestamptz);
create table public.patrol_hits(assignment_id uuid);
create table public.patrol_makeup_assignments(assigned_patrol_assignment_id uuid, obligation_id uuid);
create table public.time_events(shift_id uuid);
create table public.sygilant_reports(shift_id uuid, assignment_id uuid);
${sourceBlock('20261118133316_patrol_schedule_continuity', 'create function private.patrol_schedule_targets_v1(', 'create function public.service_get_patrol_reporting_bindings_v1(')}
${sourceBlock('20261118134218_activate_patrol_schedule_continuity', 'create function private.reconcile_patrol_schedule_publication_v1()', 'create or replace function public.get_patrol_workspace()')}
${['private.published_weekly_schedule_payload', 'public.get_weekly_schedule_payload_unversioned_20261026'].map(name => `
create function ${name}(target_week_starts_on date)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('shifts', coalesce(jsonb_agg(jsonb_build_object('id', shift.id)), '[]'::jsonb))
  from public.shifts shift, public.schedules target_schedule
  where shift.schedule_id = target_schedule.id and target_schedule.week_starts_on = target_week_starts_on;
$$;`).join('\n')}
create function public.get_published_weekly_schedule_payload(target_week_starts_on date)
returns jsonb language sql stable security invoker set search_path = ''
return private.published_weekly_schedule_payload(target_week_starts_on);
revoke all on function private.published_weekly_schedule_payload(date) from public;
grant execute on function private.published_weekly_schedule_payload(date) to authenticated;
create function public.get_open_opportunities_payload()
returns jsonb language plpgsql stable as $$
begin
  return (
    select jsonb_build_object('opportunities', coalesce(jsonb_agg(jsonb_build_object('id', shift.id)), '[]'::jsonb))
    from public.shifts shift
    where shift.canceled_at is null
      and shift.ends_at > clock_timestamp()
  );
end;
$$;
create function public.submit_shift_request(target_shift_id uuid, request_note text default null)
returns uuid language plpgsql as $$
declare request_id uuid; target_shift public.shifts%rowtype;
begin
  select shift.* into target_shift from public.shifts shift where shift.id = target_shift_id;
  if not found then
    raise check_violation using message = 'This shift is no longer open for requests.';
  end if;
  insert into public.shift_requests(shift_id, employee_id) values (target_shift_id, private.current_employee_id()) returning id into request_id;
  return request_id;
end;
$$;
${documents}
${migration.replace(/^begin;\n/, '').replace(/commit;\s*$/, '')}

insert into public.employees values
  ('10000000-0000-4000-8000-000000000001', 'Pat', 'Manager', 'active'),
  ('10000000-0000-4000-8000-000000000002', 'Test', 'Guard', 'active');
insert into private.training_accounts values ('10000000-0000-4000-8000-000000000002');
insert into public.clients values
  ('20000000-0000-4000-8000-000000000001', 'T.Client'),
  ('20000000-0000-4000-8000-000000000002', 'Synthetic client');
insert into public.sites values
  ('30000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000001', 'STET', 'Site T'),
  ('30000000-0000-4000-8000-000000000002', '20000000-0000-4000-8000-000000000002', 'LIVE', 'Synthetic live site');
insert into public.posts values
  ('40000000-0000-4000-8000-000000000001', '30000000-0000-4000-8000-000000000001'),
  ('40000000-0000-4000-8000-000000000002', '30000000-0000-4000-8000-000000000002');
insert into public.schedules(id, week_starts_on, revision, status, previous_revision_id, published_at, published_by) values
  ('50000000-0000-4000-8000-000000000001', '2026-12-27', 1, 'superseded', null, now(), '10000000-0000-4000-8000-000000000001'),
  ('50000000-0000-4000-8000-000000000002', '2026-12-27', 2, 'published', '50000000-0000-4000-8000-000000000001', now(), '10000000-0000-4000-8000-000000000001');
insert into public.shifts(id, schedule_id, post_id, starts_at, ends_at, time_zone, requires_armed, work_type, assignment_type, payroll_category) values
  ('60000000-0000-4000-8000-000000000001', '50000000-0000-4000-8000-000000000001', '40000000-0000-4000-8000-000000000001', '2099-12-30 00:45+00', '2099-12-30 08:45+00', 'America/New_York', false, 'post', 'standard', 'regular'),
  ('60000000-0000-4000-8000-000000000002', '50000000-0000-4000-8000-000000000002', '40000000-0000-4000-8000-000000000001', '2099-12-30 00:45+00', '2099-12-30 08:45+00', 'America/New_York', false, 'post', 'standard', 'regular'),
  ('60000000-0000-4000-8000-000000000003', '50000000-0000-4000-8000-000000000002', '40000000-0000-4000-8000-000000000002', '2099-01-01 03:00+00', '2099-01-01 11:00+00', 'America/Denver', false, 'post', 'standard', 'regular');
insert into public.shift_assignments values
  ('70000000-0000-4000-8000-000000000001', '60000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000002', 'assigned', null),
  ('70000000-0000-4000-8000-000000000002', '60000000-0000-4000-8000-000000000002', '10000000-0000-4000-8000-000000000002', 'assigned', null);
insert into public.patrol_assignments(id, route_id, route_version_id, shift_id, employee_id, service_date, status, assigned_by) values
  ('80000000-0000-4000-8000-000000000001', '81000000-0000-4000-8000-000000000001', '82000000-0000-4000-8000-000000000001', '60000000-0000-4000-8000-000000000002', '10000000-0000-4000-8000-000000000002', '2099-12-29', 'active', '10000000-0000-4000-8000-000000000001');

set fixture.actor = '10000000-0000-4000-8000-000000000002';
do $denied$
begin
  perform public.unlink_patrol_route_shift('80000000-0000-4000-8000-000000000001', '60000000-0000-4000-8000-000000000002', 'No assignment management.');
  raise exception 'Guard unlinked a patrol';
exception when insufficient_privilege then null;
end
$denied$;
set fixture.actor = '10000000-0000-4000-8000-000000000001';
insert into public.patrol_hit_obligations(id,assignment_id,status,due_start_at)
  values(gen_random_uuid(),'80000000-0000-4000-8000-000000000001','scheduled','2099-12-30 01:00+00');
do $unlink$
begin
  begin
    perform public.unlink_patrol_route_shift('80000000-0000-4000-8000-000000000001', '60000000-0000-4000-8000-000000000002', 'short');
    raise exception 'short unlink reason was accepted';
  exception when invalid_parameter_value then null;
  end;
  begin
    perform public.unlink_patrol_route_shift('80000000-0000-4000-8000-000000000001', '60000000-0000-4000-8000-000000000003', 'Different reviewed shift.');
    raise exception 'Unlinked a different reviewed shift';
  exception when sqlstate 'PT409' then null;
  end;
  begin
    insert into public.patrol_hits values ('80000000-0000-4000-8000-000000000001');
    perform public.unlink_patrol_route_shift('80000000-0000-4000-8000-000000000001', '60000000-0000-4000-8000-000000000002', 'Should not change.');
    raise exception 'Unlinked a patrol with recorded hits';
  exception when sqlstate 'PT409' then null;
  end;
  perform public.unlink_patrol_route_shift('80000000-0000-4000-8000-000000000001', '60000000-0000-4000-8000-000000000002', 'Route no longer required.');
  assert (select status from public.patrol_assignments where id = '80000000-0000-4000-8000-000000000001') = 'canceled';
  perform public.unlink_patrol_route_shift('80000000-0000-4000-8000-000000000001', '60000000-0000-4000-8000-000000000002', 'Route no longer required.');
  assert (select count(*) from private.audit_events where operation='unlink_shift')=1;
  assert (select status from public.patrol_hit_obligations)='waived';
  begin
    perform public.unlink_patrol_route_shift('80000000-0000-4000-8000-000000000001', '60000000-0000-4000-8000-000000000002', 'Mismatched reason.');
    raise exception 'Unlink replay accepted another intent';
  exception when sqlstate 'PT409' then null;
  end;
end
$unlink$;

update public.schedules set status = 'published' where id = '50000000-0000-4000-8000-000000000002';
-- Force the lineage trigger path by republishing from superseded to published on a third revision.
insert into public.schedules(id, week_starts_on, revision, status, previous_revision_id, published_by) values
  ('50000000-0000-4000-8000-000000000003', '2026-12-27', 3, 'draft', '50000000-0000-4000-8000-000000000002', '10000000-0000-4000-8000-000000000001');
insert into public.shifts(id, schedule_id, post_id, starts_at, ends_at, time_zone, requires_armed, work_type, assignment_type, payroll_category) values
  ('60000000-0000-4000-8000-000000000004', '50000000-0000-4000-8000-000000000003', '40000000-0000-4000-8000-000000000001', '2099-12-30 00:45+00', '2099-12-30 08:45+00', 'America/New_York', false, 'post', 'standard', 'regular');
insert into public.shift_assignments values
  ('70000000-0000-4000-8000-000000000003', '60000000-0000-4000-8000-000000000004', '10000000-0000-4000-8000-000000000002', 'assigned', null);
insert into public.patrol_assignments(id, route_id, route_version_id, shift_id, employee_id, service_date, status, assigned_by) values
  ('80000000-0000-4000-8000-000000000002', '81000000-0000-4000-8000-000000000001', '82000000-0000-4000-8000-000000000001', '60000000-0000-4000-8000-000000000002', '10000000-0000-4000-8000-000000000002', '2099-12-29', 'active', '10000000-0000-4000-8000-000000000001');
update public.schedules set status = 'superseded' where id = '50000000-0000-4000-8000-000000000002';
update public.schedules set status = 'published', published_at = now(), published_by = '10000000-0000-4000-8000-000000000001'
  where id = '50000000-0000-4000-8000-000000000003';
do $carry$
begin
  assert not exists(select 1 from private.schedule_shift_revision_links), 'Patrol fallback changed schedule copy lineage';
  assert exists(
    select 1 from private.patrol_schedule_continuity
    where assignment_id = '80000000-0000-4000-8000-000000000002'
      and target_shift_id = '60000000-0000-4000-8000-000000000004'
      and status = 'linked'
  ), 'republish did not carry the patrol assignment to the new revision';
end
$carry$;

do $ambiguous$
declare
  source_id uuid := '60000000-0000-4000-8000-000000000002';
  destination_id uuid := '50000000-0000-4000-8000-000000000003';
  extra public.shifts%rowtype;
begin
  assert private.patrol_effective_shift_id_v1('80000000-0000-4000-8000-000000000002')
    = '60000000-0000-4000-8000-000000000004', 'Effective shift did not transfer';
  select * into extra from public.shifts where id=source_id;
  extra.id := gen_random_uuid();
  insert into public.shifts select extra.*;
  assert not exists(select from private.patrol_publication_targets_v1(source_id,destination_id)), 'Duplicate source accepted';
  update public.shifts set schedule_id=destination_id where id=extra.id;
  assert not exists(select from private.patrol_publication_targets_v1(source_id,destination_id)), 'Duplicate destination accepted';
  update public.shifts set canceled_at=clock_timestamp() where id=extra.id;
  assert exists(select from private.patrol_publication_targets_v1(source_id,destination_id)), 'Unique destination missing';
  update public.shifts set time_zone='America/Phoenix' where id=source_id;
  assert not exists(select from private.patrol_publication_targets_v1(source_id,destination_id)), 'Changed occurrence accepted';
  assert public.get_open_opportunities_payload()->'opportunities' @> '[{"id":"60000000-0000-4000-8000-000000000003"}]'::jsonb,
    'Ordinary staff lost live-client openings';
end
$ambiguous$;

set fixture.actor = '10000000-0000-4000-8000-000000000002';
do $training$
declare openings jsonb; schedule jsonb;
begin
  openings := public.get_open_opportunities_payload();
  assert openings->'opportunities' @> '[{"id":"60000000-0000-4000-8000-000000000003"}]' is not true
    or not exists (
      select 1 from jsonb_array_elements(openings->'opportunities') item
      where item->>'id' = '60000000-0000-4000-8000-000000000003'
    ), 'training account still sees a live-client opening';
  begin
    perform public.submit_shift_request('60000000-0000-4000-8000-000000000003', null);
    raise exception 'training account requested a live-client shift';
  exception when insufficient_privilege then null;
  end;
  schedule := public.get_published_weekly_schedule_payload('2026-12-27');
  assert has_function_privilege('authenticated', 'private.published_weekly_schedule_payload(date)', 'execute');
  assert schedule->'shifts' @> '[{"id":"60000000-0000-4000-8000-000000000004"}]'::jsonb, 'Authorized training shift hidden';
  assert not (schedule->'shifts' @> '[{"id":"60000000-0000-4000-8000-000000000003"}]'::jsonb), 'Published schedule exposed a live shift';
  schedule := public.get_weekly_schedule_payload_unversioned_20261026('2026-12-27');
  assert not (schedule->'shifts' @> '[{"id":"60000000-0000-4000-8000-000000000003"}]'::jsonb), 'Working schedule exposed a live shift';
  assert openings->'opportunities' @> '[{"id":"60000000-0000-4000-8000-000000000004"}]'::jsonb;
  perform public.submit_shift_request('60000000-0000-4000-8000-000000000004', null);
end
$training$;

${readFileSync(join(root, 'tools/fixtures/guard-649-documents-tests.sql'), 'utf8')}

rollback;
select to_regclass('public.patrol_assignments') is null;
`

const directory = mkdtempSync(join(tmpdir(), 'sygshift-guard-649-'))
const data = join(directory, 'data')
const socket = net.createServer()
await new Promise((resolve, reject) => { socket.once('error', reject); socket.listen(0, '127.0.0.1', resolve) })
const port = socket.address().port
await new Promise((resolve) => socket.close(resolve))
function run(name, args, options = {}) {
  const result = spawnSync(join(bin, name + extension), args, {
    env: environment, encoding: 'utf8', timeout: 45_000, windowsHide: true,
    ...(name === 'pg_ctl' ? { stdio: 'ignore' } : {}), ...options,
  })
  assert.equal(result.status, 0, result.error?.message ?? result.stderr ?? result.stdout)
  return (result.stdout ?? '').trim()
}

let started = false
let priorError
try {
  run('initdb', ['-D', data, '-U', 'postgres', '--auth-local=trust', '--auth-host=trust', '--encoding=UTF8', '--locale=C'])
  startIsolatedPostgres({ data, directory, port, run, utc: true })
  started = true
  const result = run('psql', ['-X', '--no-password', '-h', '127.0.0.1', '-p', String(port), '-U', 'postgres', '-d', 'postgres',
    '-v', 'ON_ERROR_STOP=1', '-qAt', '-f', '-'], { input: sql })
  assert.equal(result.split(/\r?\n/u).at(-1), 't')
  console.log('Guard acceptance 649: unlink, republish carry-over, training isolation and assigned onboarding documents passed; rolled back.')
} catch (error) {
  priorError = error
  throw error
} finally {
  stopIsolatedPostgres({ data, run, started, priorError })
}
