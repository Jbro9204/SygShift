import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync } from 'node:fs'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { isolatedPostgresRuntime, startIsolatedPostgres, stopIsolatedPostgres } from './isolated-postgres-startup.mjs'

// Synthetic, loopback-only PostgreSQL. Never inherit a hosted connection.
const environment = Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^PG|^(?:DATABASE_URL|SUPABASE_)/iu.test(key)))
const { bin, extension } = isolatedPostgresRuntime({ platform: process.platform, environment })
const directory = mkdtempSync(join(tmpdir(), 'sygshift-guard-feed-'))
const data = join(directory, 'data')
const listener = createServer()
await new Promise((resolve, reject) => { listener.once('error', reject); listener.listen(0, '127.0.0.1', resolve) })
const { port } = listener.address()
await new Promise((resolve, reject) => listener.close(error => error ? reject(error) : resolve()))
const run = (name, args, input) => {
  const result = spawnSync(join(bin, name + extension), args, {
    input, encoding: 'utf8', env: environment, windowsHide: true, timeout: 30000,
    ...(name === 'pg_ctl' ? { stdio: 'ignore' } : {}),
  })
  assert.equal(result.status, 0, result.stderr || result.error?.message)
  return (result.stdout ?? '').trim()
}
const sql = input => run('psql', ['-X', '--no-password', '-h', '127.0.0.1', '-p', String(port), '-U', 'postgres',
  '-d', 'postgres', '-v', 'ON_ERROR_STOP=1', '-qAt', '-f', '-'], input)
const read = file => readFileSync('supabase/' + file, 'utf8').replaceAll('\r\n', '\n')
const prior = (file, fn) => {
  const src = read('migrations/' + file + '.sql')
  const start = src.indexOf('function ' + fn + '(')
  const end = src.indexOf('$$;', start)
  assert(start > 0 && end > start, fn)
  return 'create ' + src.slice(start, end + 3)
}
const work = '20260910110000_time_segments_and_request_notifications'
const notices = '20260906133034_employee_notification_center'
const coverage = '20261224215426_notification_delivery_evidence'
const coverageProjection = read('migrations/' + coverage + '.sql').split('execute replace(definition,needle,$projection$')[1].split('$projection$);')[0]
const openings = prior('20260727103000_scheduler_shift_removal', 'public.get_open_opportunities_payload')
  .replace("viewer_role in ('dispatcher', 'scheduler', 'supervisor', 'admin')",
    "public.has_effective_permission('events.manage') or public.has_effective_permission('shift_pool.manage') or public.has_effective_permission('requests.manage')")
const migration = read('migrations/20261225000000_guard_feed_privacy.sql')
assert.match(migration, /^begin;[\s\S]*\bcommit;\s*$/iu)
const rehearsal = [
  'begin;', 'set local plpgsql.check_asserts=on;',
  read('tests/guard_feed_fixture.sql'), openings,
  prior('20260704195500_actionable_schedule_review_counts', 'public.is_actionable_schedule_review_note'),
  prior(coverage, 'private.coverage_start_display'), prior(coverage, 'private.coverage_notice_display'),
  prior(work, 'public.get_my_notification_badge'),
  prior(work, 'public.get_my_notifications').replace("'body', notification.body,", coverageProjection),
  prior('20260906190358_realtime_notification_delivery', 'public.get_my_live_notifications'),
  prior(notices, 'public.mark_my_notification_read'), prior(notices, 'public.acknowledge_my_notification'),
  prior(work, 'public.dismiss_my_notification'), prior(work, 'public.clear_my_notifications'),
  migration.replace(/^begin;/iu, '').replace(/\bcommit;\s*$/iu, ''),
  read('tests/guard_feed_privacy.sql'), 'rollback;',
].join('\n')
for (const [keyword, expected] of [['begin;',1], ['commit;',0], ['rollback;',1]]) {
  assert.equal(rehearsal.split('\n').filter(line => line.trim().toLowerCase() === keyword).length, expected, keyword)
}
let started = false
let failure
try {
  run('initdb', ['-D', data, '-U', 'postgres', '-A', 'trust', '--no-locale', '-E', 'UTF8'])
  startIsolatedPostgres({ data, directory, port, run, utc:true })
  started = true
  assert.equal(sql(rehearsal), '')
  assert.equal(sql("select to_regclass('private.guard_personal_notices') is null"), 't')
  console.log('Guard opening, inbox, reconnect, badge and ownership checks passed; rolled back; no production connections.')
} catch (error) {
  failure = error
  throw error
} finally {
  stopIsolatedPostgres({ data, run, started, priorError: failure })
}
