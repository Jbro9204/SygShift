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
const directory = mkdtempSync(join(tmpdir(), 'sygshift-announcement-sla-'))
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
const db = 'announcement_sla_fixture'
const sql = (input, database = db) => run('psql', ['-X', '--no-password', '-h', '127.0.0.1', '-p', String(port), '-U', 'postgres', '-d', database, '-v', 'ON_ERROR_STOP=1', '-qAt', '-f', '-'], { input })
const read = (file) => readFileSync(file, 'utf8').replaceAll('\r\n', '\n')
const migration = (file) => read('supabase/migrations/' + file + '.sql')
const transaction = file => {
  const source = migration(file)
  assert.deepEqual(source.match(/^(?:begin|commit|rollback);$/gimu), ['begin;', 'commit;'])
  return source.slice(source.indexOf('begin;')+6,source.lastIndexOf('commit;'))
}

const inbox = migration('20260906133034_employee_notification_center')
const schema = inbox.slice(inbox.indexOf('create table public.employee_notification_campaigns'), inbox.indexOf('alter table public.employee_notification_campaigns'))
const insertNotice = inbox.slice(inbox.indexOf('create or replace function private.create_employee_notification('), inbox.indexOf('create or replace function private.mirror_support_ticket_notification()'))
const rehearsal = [
  'begin;',
  read('supabase/tests/announcement_sla_fixture.sql'),
  schema, insertNotice,
  transaction('20261223221000_announcement_expiration_validation'),
  transaction('20261223222000_support_first_response_overdue'),
  read('supabase/tests/announcement_sla_regression.sql'),
  'rollback;',
].join('\n')
assert.deepEqual(rehearsal.match(/^\s*(?:begin|commit|rollback);/gimu)?.map(s => s.trim()), ['begin;', 'rollback;'])

let started = false, priorError
try {
  run('initdb', ['-D', data, '-U', 'postgres', '--auth-local=trust', '--auth-host=trust', '--encoding=UTF8', '--locale=C'])
  startIsolatedPostgres({ data, directory, port, run, utc: true })
  started = true
  sql('create database announcement_sla_fixture;', 'postgres')
  sql(rehearsal)
  assert.equal(sql("select to_regclass('public.support_tickets') is null and to_regclass('private.support_first_response_overdue_receipts') is null;"), 't')
  console.log('Announcement deadlines and bounded in-app first response notices passed in isolated PostgreSQL. All fixture data rolled back.')
} catch (error) { priorError = error; throw error } finally { stopIsolatedPostgres({ data, run, started, priorError }) }
