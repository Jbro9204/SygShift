import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import { once } from 'node:events'
import { mkdtempSync, readFileSync, realpathSync, rmSync } from 'node:fs'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import { setTimeout as delay } from 'node:timers/promises'
import { isolatedPostgresRuntime, startIsolatedPostgres, stopIsolatedPostgres } from './isolated-postgres-startup.mjs'

const read = name => readFileSync('supabase/' + name + '.sql', 'utf8').replaceAll('\r\n', '\n')
const original = read('migrations/20260717110000_critical_production_hardening')
const overrides = read('migrations/20260723143000_flex_directory_availability_overrides')
const repair = read('migrations/20260729113000_permission_route_rpc_repair')
const permission = read('migrations/20260821203000_permission_enforcement_integrity')
const notices = read('migrations/20260910110000_time_segments_and_request_notifications')
const training = read('migrations/20261226180000_training_delivery_and_pending_counts')
const migration = read('migrations/20261229170000_availability_self_active_preference')
const checks = read('tests/availability_self_cases')
const between = (sql, start, stop) => {
  const a = sql.indexOf(start)
  const b = sql.indexOf(stop, a + start.length)
  assert(a >= 0 && b > a, start)
  return sql.slice(a, b)
}
const submitter = '11111111-1111-4111-8111-111111111111'
const guard = "set role authenticated; set fixture.actor = '" + submitter + "';"
const authorization = [...permission.matchAll(/select pg_temp\.replace_function_authorization\(\n  'public\.(?:submit_availability_request|decide_availability_request|get_availability_workspace|cancel_employee_availability)\([\s\S]*?\n\);/g)].map(m => m[0])
assert.equal(authorization.length, 4)
const route = between(notices, 'create or replace function private.route_request_workflow_notification()', 'drop trigger if exists notify_time_off_request_workflow')
const isolate = training.match(/\$isolate\$([\s\S]+?)\$isolate\$/)[1]
const anchor = 'perform private.resolve_workflow_notifications(source_type, source_id);'
assert.equal(route.split(anchor).length, 2)
// Exercise the actual table, RPCs, original grants, permission repairs and
// notification trigger with synthetic identity helpers and no external sinks.
const fixture = [
  read('tests/availability_self_fixture'),
  between(original, 'create table if not exists public.employee_availability', 'create or replace function public.get_sites_payload'),
  between(original, 'create or replace function public.get_availability_workspace', 'create or replace function public.get_schedule_builder_options'),
  ...original.split('\n').filter(line => /^(?:revoke|grant) .* on function public\.[a-z_]*availability/.test(line)),
  between(overrides, 'create or replace function public.cancel_employee_availability', 'grant execute on function public.cancel_employee_availability'),
  'grant execute on function public.cancel_employee_availability(uuid, text) to authenticated;',
  between(repair, 'create or replace function private.apply_permission_fragment_repair', "select private.apply_permission_fragment_repair(\n  'public.get_open_opportunities_payload"),
  between(permission, 'create or replace function pg_temp.replace_function_authorization', 'select pg_temp.replace_function_authorization('),
  ...authorization,
  route.replace(anchor, anchor + isolate),
  between(notices, 'create trigger notify_employee_availability_workflow', 'drop trigger if exists notify_shift_request_workflow'),
  read('tests/availability_self_client'),
].join('\n')
const boundaries = sql => sql.match(/^\s*(begin|commit|rollback);/gimu)?.map(line => line.trim().toLowerCase())
assert.deepEqual(boundaries(migration), ['begin;', 'commit;'])
const rehearsal = migration.replace(/^commit;$/m, 'rollback;')
for (const sql of [rehearsal, checks]) assert.deepEqual(boundaries(sql), ['begin;', 'rollback;'])

const environment = Object.fromEntries(Object.entries(process.env).filter(([key]) =>
  /^(?:path|systemroot|temp|tmp|tmpdir|windir|comspec|pathext|lang|lc_all)$/iu.test(key)))
const { bin, extension } = isolatedPostgresRuntime({ platform: process.platform, environment })
const listener = createServer()
listener.listen(0, '127.0.0.1')
await once(listener, 'listening')
const { port } = listener.address()
await new Promise(resolve => listener.close(resolve))
const directory = mkdtempSync(join(tmpdir(), 'sygshift-availability-'))
const data = join(directory, 'data')
const tool = name => join(bin, name + extension)
const run = (name, args, input, expected = 0) => {
  const result = spawnSync(tool(name), args, {
    input, encoding: 'utf8', env: environment, windowsHide: true, timeout: 30000,
    ...(name === 'pg_ctl' ? { stdio: 'ignore' } : {}),
  })
  assert.equal(result.status, expected, result.stderr || result.error?.message)
  return ((expected ? result.stderr : result.stdout) ?? '').trim()
}
const args = ['-X', '--no-password', '-h', '127.0.0.1', '-p', String(port), '-U', 'postgres',
  '-d', 'postgres', '-v', 'ON_ERROR_STOP=1', '-qAt', '-f', '-']
const sql = (input, expected) => run('psql', args, input, expected)
const snapshot = () => sql("select coalesce(jsonb_agg(to_jsonb(a) order by id),'[]') from public.employee_availability a;")
const indexPresent = () => sql("select to_regclass('public.employee_availability_self_active_preference_uq') is not null;")
const rpcIdentity = 'public.submit_availability_request(uuid,date,date,integer,time,time,text,text)'
const definition = () => sql("select pg_get_functiondef('" + rpcIdentity + "'::regprocedure);").replaceAll('\r\n', '\n')
const rpcState = () => sql("select encode(sha256(convert_to(pg_get_functiondef(oid),'UTF8')),'hex'), proowner, proacl, proconfig from pg_proc where oid='" + rpcIdentity + "'::regprocedure;")
function client() {
  const proc = spawn(tool('psql'), args, { env: environment, windowsHide: true, timeout: 40000 })
  const closed = once(proc, 'close')
  let detail = ''
  proc.stderr.on('data', chunk => { detail += chunk })
  const lines = createInterface({ input: proc.stdout, crlfDelay: Infinity })[Symbol.asyncIterator]()
  return {
    async send(statement) {
      proc.stdin.write(statement + '\n')
      const line = await lines.next()
      assert(!line.done, detail || 'Session ended without a result')
      return line.value
    },
    async close() {
      proc.stdin.end()
      assert.equal((await closed)[0], 0, detail)
    },
  }
}

const uuid = /^[0-9a-f-]{36}$/u
async function race(offset, followers, commitFirst, guarded) {
  const first = client()
  const others = Array.from({ length: followers }, client)
  try {
    const id = await first.send(guard + " begin; select public.fixture_attempt(" + offset + ",'Original',false);")
    assert.match(id, uuid)
    const replies = Promise.all(others.map((c, i) => c.send(guard +
      " set application_name='availability_follower'; set statement_timeout='20s'; " +
      "select public.fixture_attempt(" + offset + ",'Follow-up " + i + "'," + (i % 2 === 0) + ");")))
    // Require a genuine overlapping write, not just several sequential requests.
    if (guarded) {
      const deadline = Date.now() + 12000
      while (sql("select count(*) from pg_stat_activity where application_name='availability_follower' and wait_event_type='Lock';") !== String(followers)) {
        if (Date.now() > deadline) throw new Error('Followers did not wait for an uncommitted insert')
        await delay(20)
      }
    } else {
      for (const reply of await replies) assert.match(reply, uuid)
    }
    await first.send((commitFirst ? 'commit' : 'rollback') + "; select 'done';")
    const received = await replies
    const winners = received.filter(r => uuid.test(r))
    assert.equal(winners.length, guarded ? Number(!commitFirst) : followers)
    assert.equal(received.filter(r => r === '23505').length, followers - winners.length)
    const summary = sql("select count(*), count(distinct a.id), count(b.request_id), count(n.request_id) " +
      "from public.employee_availability a left join private.fixture_audit b on b.request_id=a.id and b.operation='INSERT' " +
      "left join private.fixture_deliveries n on n.request_id=a.id and n.kind='review' " +
      "where a.approval_status='pending' and a.starts_on=current_date+" + offset + ";")
    assert.equal(summary, guarded ? '1|1|1|1' : '2|2|2|2')
    if (guarded) {
      const expected = commitFirst ? id + '|Original' : winners[0] + '|Follow-up ' + received.indexOf(winners[0])
      assert.equal(sql("select id,note from public.employee_availability where approval_status='pending' and starts_on=current_date+" + offset + ";"), expected)
    }
  } finally {
    await first.close()
    await Promise.all(others.map(c => c.close()))
  }
}

let started = false
let failure
try {
  run('initdb', ['-D', data, '-U', 'postgres', '-A', 'trust', '--no-locale', '-E', 'UTF8'])
  startIsolatedPostgres({ data, directory, port, run, utc: true })
  started = true
  assert.equal(realpathSync(sql('show data_directory;')), realpathSync(data))
  sql(fixture)
  const priorRpc = definition()
  const beforeRpc = rpcState()
  assert.equal(beforeRpc.split('|')[0], '40cd0742479884647fe7d2dae024ba7a7ee3bf29b7ee622253da31bc1f8ba008')
  await race(7, 1, true, false)
  const prior = snapshot()
  assert.match(sql(migration, 3), /Existing duplicate active self-submissions/)
  assert.equal(indexPresent(), 'f')
  assert.equal(snapshot(), prior)
  assert.equal(rpcState(), beforeRpc)

  // Close only the synthetic reproducer's two rows, retaining their notes.
  sql("update public.employee_availability set approval_status='withdrawn';")
  const historical = snapshot()
  sql(rehearsal)
  assert.equal(indexPresent(), 'f')
  assert.equal(snapshot(), historical)
  assert.equal(rpcState(), beforeRpc)
  sql(migration)
  assert.equal(indexPresent(), 't')
  assert.equal(snapshot(), historical)
  assert.equal(definition(), priorRpc.replace('target_ends_on < current_date',
    "target_ends_on < (statement_timestamp() at time zone 'America/Denver')::date"))
  const afterRpc = rpcState()
  assert.deepEqual(afterRpc.split('|').slice(1), beforeRpc.split('|').slice(1))
  assert.equal(afterRpc.split('|')[0], '8332b17d3bad10eaed0341141d0ad13a73c9da393297ae40e5053a4a131a0384')
  await race(7, 15, true, true)
  await race(21, 15, false, true)
  const before = snapshot()
  sql(checks)
  assert.equal(snapshot(), before)
  assert.equal(rpcState(), afterRpc)
  console.log('Availability: reproduced two pre-migration rows. Duplicate refusal and rehearsal rollback preserved history. Two 16-session races, six Denver date boundaries, exact RPC definitions and access, audit, synthetic notification routing and key lifecycle passed. No production connections.')
} catch (error) {
  failure = error
  throw error
} finally {
  stopIsolatedPostgres({ data, run, started, priorError: failure })
  rmSync(directory, { recursive: true, force: true })
}
