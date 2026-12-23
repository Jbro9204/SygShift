import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync } from 'node:fs'
import net from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { isolatedPostgresRuntime, startIsolatedPostgres, stopIsolatedPostgres } from './isolated-postgres-startup.mjs'

// No connection input: create a private disposable PostgreSQL cluster on loopback.
assert.equal(process.versions.node, '24.19.0')
assert.equal(process.argv.length, 2)
const environment = Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^PG|^(?:DATABASE_URL|SUPABASE_)/iu.test(key)))
const { bin, extension } = isolatedPostgresRuntime({ platform: process.platform, environment })
const read = (file) => readFileSync(file, 'utf8').replaceAll('\r\n', '\n')
const migration = read('supabase/migrations/20261223000500_active_coverage_notices.sql').trim()
const fixture = read('supabase/tests/scheduler_notice_fixture.sql').split('-- Install the candidate here.')
assert.equal(fixture.length, 2)
const counter = read('supabase/migrations/20260730124500_schedule_open_state_normalization.sql')
  .match(/create or replace function private\.active_shift_assignment_count\([^]*?\n\$\$;/iu)
assert(counter, 'Missing production seat counter')

// Rehearse the original body inside one transaction; reject any new transaction boundaries.
const boundaries = (sql) => sql.match(/^\s*(?:begin|commit|rollback|end transaction|start transaction)\s*;/gimu)?.map(s => s.trim().toLowerCase())
assert.deepEqual(boundaries(migration), ['begin;', 'commit;'])
assert(/^begin;/iu.test(migration) && /commit;$/iu.test(migration))
const rehearsal = [
  'begin;', fixture[0], counter[0], migration.slice(6, -7), fixture[1], 'rollback;',
].join('\n')
assert.deepEqual(boundaries(rehearsal), ['begin;', 'rollback;'])

const directory = mkdtempSync(join(tmpdir(), 'sygshift-scheduler-notices-'))
const data = join(directory, 'data')
const socket = net.createServer()
await new Promise((yes, no) => { socket.once('error', no); socket.listen(0, '127.0.0.1', yes) })
const port = socket.address().port
await new Promise((yes) => socket.close(yes))
const run = (name, args, options = {}) => {
  const result = spawnSync(join(bin, name + extension), args, {
    encoding: 'utf8', env: environment, windowsHide: true, timeout: 45_000,
    ...(name === 'pg_ctl' ? { stdio: 'ignore' } : {}), ...options,
  })
  assert.equal(result.status, 0, result.error?.message ?? result.stderr ?? result.stdout)
  return (result.stdout ?? '').trim()
}
const db = 'sygshift_notice_fixture'
const sql = (input, database = db) => run('psql', [
  '-X', '--no-password', '-h', '127.0.0.1', '-p', String(port), '-U', 'postgres',
  '-d', database, '-v', 'ON_ERROR_STOP=1', '-qAt', '-f', '-',
], { input })

let started = false, priorError
try {
  run('initdb', ['-D', data, '-U', 'postgres', '--auth-local=trust', '--auth-host=trust', '--encoding=UTF8', '--locale=C'])
  startIsolatedPostgres({ data, directory, port, run, utc: true })
  started = true
  assert.equal(sql('show data_directory;', 'postgres').replaceAll('\\', '/'), data.replaceAll('\\', '/'))
  sql('create database sygshift_notice_fixture;', 'postgres')
  sql(rehearsal)
  assert.equal(sql("select to_regclass('public.announcements') is null and to_regnamespace('private') is null;"), 't')
  console.log('Active coverage, mixed partners, visibility, history and rollback passed in isolated PostgreSQL.')
} catch (error) { priorError = error; throw error } finally { stopIsolatedPostgres({ data, run, started, priorError }) }
