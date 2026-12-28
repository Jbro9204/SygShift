import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync } from 'node:fs'
import net from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { isolatedPostgresRuntime, startIsolatedPostgres, stopIsolatedPostgres } from './isolated-postgres-startup.mjs'
import { sourceFunction, timeCorrectionPermissionFixture } from './time-correction-permission-fixture.mjs'

// Disposable loopback only. No connection strings, project configuration or external fixtures.
assert.equal(process.argv.length, 2)
const environment = Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^(PG|DATABASE_URL|SUPABASE_)/iu.test(key)))
const { bin, extension } = isolatedPostgresRuntime({ platform: process.platform, environment })
const root = join(import.meta.dirname, '..')
const read = file => readFileSync(join(root, 'supabase', file), 'utf8').replaceAll('\r\n', '\n').trim()
const migration = file => read(join('migrations', file))
const section = (file, begin, end) => {
  const source = migration(file)
  const a = source.indexOf(begin)
  const b = source.indexOf(end, a)
  assert(a >= 0 && b > a)
  return source.slice(a, b)
}
const rpc = (file, ...names) => names.map(name => sourceFunction(root, file, name)).join('\n')
const foundation = '202607030001_foundation.sql'
const numbering = '20260705233000_employee_numbers_and_titles.sql'
const zones = '20260925175035_explicit_employee_time_zone_and_misty_repair.sql'
const access = '20260930160000_atomic_primary_role_access_profiles.sql'
const training = '20261224132602_isolate_training_activity.sql'
const auth = timeCorrectionPermissionFixture(root)
const [schema, seed, checks, directoryChecks] = read('tests/training_account_setup.sql').split('-- Fixture boundary')
assert(schema && seed && checks && directoryChecks)
const update = migration('20261227210213_one_step_training_accounts.sql')
const labels = migration('20261227222702_training_directory_labels.sql')
const windows = migration('20261228014015_training_account_access_windows.sql')
for (const change of [update, labels, windows]) assert(change.startsWith('begin;') && change.endsWith('commit;'))
const invites = migration('20260812133000_new_user_invites_permission.sql')
const readerStart = invites.indexOf('create or replace function public.get_admin_user_directory()')
assert(readerStart >= 0 && invites.endsWith('grant execute on function public.get_admin_user_directory() to authenticated;'))
const sql = [
  'begin;', "set local statement_timeout = '30s';", 'set local plpgsql.check_asserts=on;',
  auth.schema.replace("'active','inactive'", "'active','inactive','leave','onboarding','separated'")
    .replace("'hourly','salary'", "'hourly','salary','flex'"),
  auth.functions, section(foundation, 'create type public.credential_kind', 'create type public.time_event_kind'), schema,
  // Match the effective access policy on both sides of the Guard cutover.
  // The isolated fixture has no pending password-recovery requests.
  'drop function private.employee_requires_mfa(uuid);',
  rpc('20260908143000_support_notification_routing_and_session_foundation.sql', 'private.employee_requires_mfa', 'public.get_session_context'),
  "create function private.password_change_session_requirement(uuid,uuid) returns jsonb language sql stable as $$select '{}'::jsonb$$;",
  rpc('20261109154616_password_change_requirements_and_verified_completion.sql', 'public.get_effective_permissions'),
  section(foundation, 'create table private.employee_contacts', 'create index employee_credentials_employee_idx'),
  section(numbering, 'alter table public.employees', 'with ordered_employees as'),
  rpc(foundation, 'private.assign_username', 'private.prevent_username_change', 'public.is_admin'),
  section(foundation, 'create trigger employees_assign_username', 'create trigger schedules_published_immutable'),
  rpc('20260727203000_access_control_center.sql', 'private.require_access_control_admin'),
  rpc('20260821203000_permission_enforcement_integrity.sql', 'private.require_any_user_admin_permission'),
  rpc('20260729091500_admin_dashboard_permission_and_deletion_repair.sql', 'private.require_user_admin_permission'),
  rpc('20260901190000_continental_employee_time_zones.sql', 'private.admin_user_record'),
  invites.slice(readerStart),
  rpc(access, 'private.canonical_system_access_role_id', 'private.replace_employee_additional_access_roles', 'public.admin_create_employee'),
  rpc(access, 'private.require_access_control_viewer', 'public.get_access_control_center'),
  rpc(zones, 'private.generate_username', 'public.admin_set_employee_time_zone', 'public.admin_create_employee_with_time_zone'),
  rpc('20261029225323_emergency_access_revocation_control_plane.sql', 'public.service_link_employee_auth_account'),
  rpc(numbering, 'public.service_get_employee_auth_target', 'public.service_get_employee_auth_targets'),
  rpc('20260823190000_personal_email_delivery_routing.sql', 'private.preferred_delivery_email'),
  rpc('20260823200000_mfa_aware_onboarding_email_targets.sql', 'public.service_get_employee_login_email_target', 'public.service_get_employee_login_email_targets'),
  section(training, 'create table private.training_accounts', 'insert into private.training_accounts'),
  rpc(training, 'private.payroll_account_scope'),
  section(training, 'create function private.require_operational_payroll_row', 'commit;'),
  seed, update.slice(6, -7),
  'create table private.emergency_access_authority(employee_id uuid primary key, auth_user_id uuid, access_state text, restored_at timestamptz);',
  // Populate real legacy shapes before installing the access restriction.
  checks, labels.slice(6, -7), directoryChecks, windows.slice(6, -7),
  read('tests/training_access_windows.sql'),
  'rollback;',
  "select to_regclass('private.training_account_setups') is null and to_regclass('public.employees') is null;",
].join('\n')
assert.deepEqual(sql.match(/^\s*(?:begin|commit|rollback|end transaction|start transaction)\s*;/gimu)?.map(s => s.trim().toLowerCase()), ['begin;', 'rollback;'])

const directory = mkdtempSync(join(tmpdir(), 'sygshift-test-accounts-'))
const data = join(directory, 'data')
const socket = net.createServer()
await new Promise((resolve, reject) => { socket.once('error', reject); socket.listen(0, '127.0.0.1', resolve) })
const port = socket.address().port
await new Promise((resolve, reject) => socket.close(error => error ? reject(error) : resolve()))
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
  assert.deepEqual(result.split(/\r?\n/u).slice(-3), ['training_setup_passed', 'training_windows_passed', 't'])
  console.log('Test Accounts: legacy isolation, non-Guard denials, 128 Guard setups, 26 permissions, access windows and payroll exclusion passed; rolled back.')
} catch (error) {
  priorError = error
  throw error
} finally {
  stopIsolatedPostgres({ data, run, started, priorError })
}
