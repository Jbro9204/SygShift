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
const directory = mkdtempSync(join(tmpdir(), 'sygshift-scheduler-leave-'))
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
const db = 'scheduler_leave_fixture'
const sql = (input, database = db) => run('psql', ['-X', '--no-password', '-h', '127.0.0.1', '-p', String(port), '-U', 'postgres', '-d', database, '-v', 'ON_ERROR_STOP=1', '-qAt', '-f', '-'], { input })
const read = (file) => readFileSync(file, 'utf8').replaceAll('\r\n', '\n')
const migration = (file) => read('supabase/migrations/' + file + '.sql')
const extract = (file, name) => {
  const match = migration(file).match(new RegExp('create(?: or replace)? function ' + name.replaceAll('.', '\\.') + '\\([^]*?\\n\\$(?:ot|function)?\\$\\s*;', 'iu'))
  assert(match, 'Missing canonical function ' + name)
  return match[0]
}
const leave = '20260928203430_rebuild_time_off_request_center'
const history = migration('20261112210145_time_off_history_keyset_reader')
const reader = history.slice(history.indexOf('create function private.time_off_history_action_context_v1('), history.indexOf('notify pgrst,'))
const base = [
  read('tests/fixtures/time-off-cancellation-postgres.sql'),
  read('tests/fixtures/time-off-early-return-postgres.sql'),
  ...['private.lock_employee_schedule_time_off','private.time_off_local_instant','private.time_off_window',
    'public.withdraw_time_off_request','private.enforce_assignment_capacity_and_overlap','public.submit_time_off_request_v2'].map(name => extract(leave, name)),
  extract('20260929133936_salaried_shift_presence_consistency_repair','private.salaried_shift_assignment_has_approved_time_off'),
  extract('20260906162426_attendance_reporting_and_classification','private.get_attendance_events'),
  extract('20260825190000_maintenance_release_controls','private.enforce_maintenance_feature_write'),
  extract('20260925182312_enforce_schedule_dst_boundaries','public.replace_schedule_week_draft_from_revision'),
  extract('20260828180000_home_time_off_request_workflow','private.protect_time_off_submission_snapshot'),
  'create trigger submission_immutable before update on public.time_off_requests for each row execute function private.protect_time_off_submission_snapshot();',
  'create trigger assignment_guard before insert or update on public.shift_assignments for each row execute function private.enforce_assignment_capacity_and_overlap();',
  extract('20261222220916_scheduler_site_coverage','private.scheduler_candidate_checks_v1'),
  extract('20261005123949_call_off_alert_lifecycle_retirement','public.get_call_off_coverage_workspace'),
].join('\n')
const transaction = file => {
  const source = migration(file)
  assert.deepEqual(source.match(/^(?:begin|commit|rollback);$/gimu), ['begin;', 'commit;'])
  return source.slice(source.indexOf('begin;')+6,source.lastIndexOf('commit;'))
}
const rehearsal = [
  'begin;', base,
  ...['20260930195833_schedule_week_copy_timezone_lookup_cache','20260930201111_schedule_week_copy_approved_time_off_skip',
    '20261105185646_approved_time_off_cancellation','20261106172037_approved_time_off_early_return'].map(transaction),
  reader, transaction('20261223194813_scheduler_leave_dates_and_advisories'),
  read('supabase/tests/scheduler_leave_dates_regression.sql'),
  'rollback;',
].join('\n')
assert.deepEqual(rehearsal.match(/^\s*(?:begin|commit|rollback);/gimu)?.map(s => s.trim()), ['begin;', 'rollback;'])

let started = false, priorError
try {
  run('initdb', ['-D', data, '-U', 'postgres', '--auth-local=trust', '--auth-host=trust', '--encoding=UTF8', '--locale=C'])
  startIsolatedPostgres({ data, directory, port, run, utc: true })
  started = true
  sql('create database scheduler_leave_fixture;', 'postgres')
  sql(rehearsal)
  assert.equal(sql("select to_regclass('public.shift_assignments') is null and to_regclass('private.time_off_date_releases') is null;"), 't')
  console.log('Approved date release, overnight assignment, effective history and staffing advisories passed in isolated PostgreSQL. All fixture data rolled back.')
} catch (error) { priorError = error; throw error } finally { stopIsolatedPostgres({ data, run, started, priorError }) }
