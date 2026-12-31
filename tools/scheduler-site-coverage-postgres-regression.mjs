import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync } from 'node:fs'
import net from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { isolatedPostgresRuntime, startIsolatedPostgres, stopIsolatedPostgres } from './isolated-postgres-startup.mjs'

// Loopback-only, disposable PostgreSQL cluster. No application configuration,
// service credentials, external database arguments or real records are used.
assert.equal(process.versions.node, '24.19.0')
assert.equal(process.argv.length, 2)
const environment = Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^PG|^(?:DATABASE_URL|SUPABASE_)/iu.test(key)))
const { bin, extension } = isolatedPostgresRuntime({ platform: process.platform, environment })
const directory = mkdtempSync(join(tmpdir(), 'sygshift-scheduler-coverage-'))
const data = join(directory, 'data')
const socket = net.createServer()
await new Promise((yes, no) => { socket.once('error', no); socket.listen(0, '127.0.0.1', yes) })
const port = socket.address().port
await new Promise((yes) => socket.close(yes))
const run = (name, args, options = {}) => {
  const result = spawnSync(join(bin, name + extension), args, { encoding: 'utf8', env: environment, windowsHide: true,
    timeout: 45_000, maxBuffer: 8 * 1024 * 1024, ...(name === 'pg_ctl' ? { stdio: 'ignore' } : {}), ...options })
  assert.equal(result.status, 0, result.error?.message ?? result.stderr ?? result.stdout)
  return (result.stdout ?? '').trim()
}
const db = 'sygshift_scheduler_fixture'
const sql = (input, database = db) => run('psql', ['-X', '--no-password', '-h', '127.0.0.1', '-p', String(port), '-U', 'postgres', '-d', database, '-v', 'ON_ERROR_STOP=1', '-qAt', '-f', '-'], { input })
const read = (file) => readFileSync(file, 'utf8').replaceAll('\r\n', '\n')
const migration = (file) => read('supabase/migrations/' + file + '.sql')
const extract = (file, name) => {
  const match = migration(file).match(new RegExp('create(?: or replace)? function ' + name.replaceAll('.', '\\.') + '\\([^]*?\\n\\$(?:ot|function)?\\$\\s*;', 'iu'))
  assert(match, 'Missing canonical function ' + name)
  return match[0]
}
const intervals = '20261221164001_scheduled_overtime_alignment'
const leave = '20260928203430_rebuild_time_off_request_center'
const fixture = [
  read('supabase/tests/scheduler_site_coverage_fixture.sql'),
  extract('20261019235642_preserve_employee_urgent_maintenance_access', 'private.enforce_maintenance_feature_write'),
  extract('20260821203000_permission_enforcement_integrity', 'private.can_manage_schedule_drafts'),
  extract('202607030001_foundation', 'public.has_valid_credential'),
  extract('20260723143000_flex_directory_availability_overrides', 'private.assignment_availability_conflict'),
  extract(leave, 'private.time_off_local_instant'),
  extract(leave, 'private.time_off_window'),
  extract('20261106172037_approved_time_off_early_return', 'private.effective_time_off_window'),
  extract('20260925182312_enforce_schedule_dst_boundaries', 'private.validate_schedule_wall_clock_range'),
  extract('20261221164000_overtime_minutes_v3', 'private.overtime_minutes_v3'),
  extract(intervals, 'private.scheduled_intervals_v3'),
  extract(intervals, 'private.scheduled_projection_v3'),
]

// Verify source transaction boundaries before stripping only the expected
// outer statements. An accidental COMMIT must never reach the rehearsal.
const body = (source, terminal) => {
  assert.deepEqual(source.match(/^(?:begin|commit|rollback);$/gimu), ['begin;', terminal])
  assert(source.trimEnd().endsWith(terminal))
  return source.slice(source.indexOf('begin;') + 6, source.lastIndexOf(terminal))
}
const rehearsal = [
  'begin;',
  ...fixture,
  body(migration('20261222220916_scheduler_site_coverage'), 'commit;'),
  body(migration('20261225020100_weekly_coverage_parity'), 'commit;'),
  body(migration('20261231012816_scheduler_diagnostics'), 'commit;'),
  body(read('supabase/tests/scheduler_site_coverage_regression.sql'), 'rollback;'),
  read('supabase/tests/hr_manager_schedule_fixture.sql'),
  extract('20260921153502_sygsphere_communications_checkpoint_inbound_access', 'private.employee_effective_permissions'),
  extract('20261109154616_password_change_requirements_and_verified_completion', 'public.get_effective_permissions'),
  extract('20260727203000_access_control_center', 'public.has_effective_permission'),
  ...Array(2).fill(body(migration('20261223164055_hr_manager_schedule_access'), 'commit;')),
  body(read('supabase/tests/hr_manager_schedule_regression.sql'), 'rollback;'),
  'rollback;',
].join('\n')
assert.deepEqual(rehearsal.match(/^\s*(?:begin|commit|rollback);/gimu)?.map(s => s.trim()), ['begin;', 'rollback;'])

let started = false, priorError
try {
  run('initdb', ['-D', data, '-U', 'postgres', '--auth-local=trust', '--auth-host=trust', '--encoding=UTF8', '--locale=C'])
  startIsolatedPostgres({ data, directory, port, run, utc: true })
  started = true
  sql('create database sygshift_scheduler_fixture;', 'postgres')
  sql(rehearsal)
  assert.equal(sql("select to_regclass('public.shift_assignments') is null and to_regclass('private.scheduler_site_clearances') is null;"), 't')
  console.log('Site clearance, assignment protections, Denver hours, conflicts, draft review and HR Manager permissions passed in isolated PostgreSQL. All fixture data rolled back.')
} catch (error) { priorError = error; throw error } finally { stopIsolatedPostgres({ data, run, started, priorError }) }
