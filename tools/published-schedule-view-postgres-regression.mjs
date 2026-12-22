import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempDisposableSync, readFileSync } from 'node:fs'
import net from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { isolatedPostgresRuntime, startIsolatedPostgres, stopIsolatedPostgres } from './isolated-postgres-startup.mjs'

// Disposable fixture only. Never read application configuration or connect to a configured database.
assert.equal(process.versions.node, '24.19.0')
const environment = Object.fromEntries(Object.entries(process.env)
  .filter(([key]) => !/^(?:PG|DATABASE_URL|SUPABASE_)/iu.test(key)))
const { bin, extension } = isolatedPostgresRuntime({ platform: process.platform, environment, override: process.env.SCHEDULE_TEST_POSTGRES_BIN })
const socket = net.createServer()
await new Promise((yes, no) => { socket.once('error', no); socket.listen(0, '127.0.0.1', yes) })
const port = socket.address().port
await new Promise((yes) => socket.close(yes))
const run = (name, args, options = {}) => {
  const result = spawnSync(join(bin, name + extension), args, {
    encoding: 'utf8', env: environment, windowsHide: true, timeout: 45_000,
    maxBuffer: 4 * 1024 * 1024, ...(name === 'pg_ctl' ? { stdio: 'ignore' } : {}), ...options,
  })
  assert.equal(result.status, 0, result.error?.message ?? result.stderr ?? result.stdout)
  return (result.stdout ?? '').trim()
}
const read = (file) => readFileSync(new URL('../supabase/' + file, import.meta.url), 'utf8').replaceAll('\r\n', '\n')

function sourceFunction(file, name) {
  const definitions = [...read('migrations/' + file).matchAll(/^create (?:or replace )?function ([\w.]+)\([\s\S]*?^\$(?:function)?\$\s*;/gimu)]
  const exact = definitions.filter((item) => item[1] === name)
  assert.equal(exact.length, 1, 'Could not isolate exactly one definition for ' + name)
  return exact[0][0]
}

// Exercise the actual Scheduler selector alongside the new published-only read.
const copyOnWrite = read('migrations/20261026151000_schedule_edit_copy_on_write.sql')
const first = copyOnWrite.indexOf('create function private.schedule_shift_version_token(')
const end = copyOnWrite.indexOf('create function private.materialize_schedule_draft_revision(')
assert(first >= 0 && end > first)
const migration = read('migrations/20261222183424_schedule_published_view.sql')
assert.match(migration, /^begin;[\s\S]*\bcommit;\s*$/iu)
const body = migration.replace(/^begin;/iu, '').replace(/\bcommit;\s*$/iu, '')
const rehearsal = [
  read('tests/published_schedule_view_fixture.sql'),
  sourceFunction('20260727203000_access_control_center.sql', 'public.has_effective_permission'),
  sourceFunction('20260821203000_permission_enforcement_integrity.sql', 'public.has_any_effective_permission'),
  sourceFunction('20260906162428_historical_standalone_dispatch_timekeeping.sql', 'private.same_scheduled_occurrence'),
  sourceFunction('20260925175035_explicit_employee_time_zone_and_misty_repair.sql', 'public.get_weekly_schedule_payload'),
  copyOnWrite.slice(first, end),
  body,
  read('tests/published_schedule_view_checks.sql'),
].join('\n')
assert(!/^\s*(?:begin|commit|rollback);/imu.test(rehearsal), 'Unexpected transaction control in published schedule rehearsal')

const cluster = mkdtempDisposableSync(join(tmpdir(), 'sygshift-published-schedule-'))
const directory = cluster.path
const data = join(directory, 'data')
let started = false
let priorError
try {
  run('initdb', ['-D', data, '-U', 'postgres', '-A', 'trust', '--no-locale', '-E', 'UTF8'])
  startIsolatedPostgres({ data, directory, port, run, utc: true })
  started = true
  const result = run('psql', ['-X', '--no-password', '-h', '127.0.0.1', '-p', String(port), '-U', 'postgres',
    '-d', 'postgres', '-v', 'ON_ERROR_STOP=1', '-qAt', '-f', '-'], {
    input: ['begin;', rehearsal, 'rollback;',
      "select to_regprocedure('public.get_published_weekly_schedule_payload(date)') is null;"].join('\n'),
  })
  assert.equal(result, 't', 'Published Schedule rehearsal did not roll back cleanly')
  console.log('Published Schedule PostgreSQL: revision isolation, mappings, permissions and rollback passed (synthetic only).')
} catch (error) {
  priorError = error
  throw error
} finally {
  stopIsolatedPostgres({ data, run, started, priorError })
  cluster.remove()
}
