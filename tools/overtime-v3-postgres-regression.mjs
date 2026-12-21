import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import net from 'node:net'

// No environment connection string is read and no existing database is used.
// The sole database is created under this process's disposable local cluster.
const root = resolve(import.meta.dirname, '..')
const bin = process.env.POSTGRES_BIN ?? (process.platform === 'win32' ? 'C:/Program Files/PostgreSQL/18/bin' : '/usr/lib/postgresql/18/bin')
const extension = process.platform === 'win32' ? '.exe' : ''
assert(existsSync(join(bin, 'initdb' + extension)), 'Native isolated PostgreSQL binaries are required.')
const directory = mkdtempSync(join(tmpdir(), 'sygshift-overtime-v3-'))
const data = join(directory, 'data')
mkdirSync(data)
const socket = net.createServer()
await new Promise((resolve, reject) => { socket.once('error', reject); socket.listen(0, '127.0.0.1', resolve) })
const port = socket.address().port
await new Promise((resolve) => socket.close(resolve))
assert(port > 1024 && port !== 5432)
function run(name, args, options = {}) {
  const result = spawnSync(join(bin, name + extension), args, { encoding: 'utf8', windowsHide: true, timeout: 90_000, ...options })
  assert.equal(result.status, 0, `${name} failed: ${result.stderr || result.stdout}`)
  return result.stdout
}
const database = 'sygshift_overtime_v3_fixture'
function sql(source) {
  return run('psql', ['-X', '-h', '127.0.0.1', '-p', String(port), '-U', 'postgres', '-d', database, '-v', 'ON_ERROR_STOP=1', '-At', '-f', '-'], { input: source })
}
let started = false
try {
  run('initdb', ['-D', data, '-U', 'postgres', '--auth-local=trust', '--auth-host=trust', '--encoding=UTF8', '--locale=C'])
  writeFileSync(join(data, 'postgresql.auto.conf'), "unix_socket_directories = ''\n")
  started = true
  run('pg_ctl', ['-D', data, '-l', join(directory, 'postgres.log'), '-o', `-p ${port} -h 127.0.0.1 -c max_connections=10`, '-w', 'start'], { stdio: 'ignore' })
  run('createdb', ['-h', '127.0.0.1', '-p', String(port), '-U', 'postgres', database])
  const migration = name => readFileSync(join(root, 'supabase/migrations', name+'.sql'), 'utf8').replaceAll('\r','')
  function definition(file, name) {
    const src = migration(file)
    const start = src.indexOf('function private.' + name + '(')
    const end = src.indexOf('\n$$;',start)
    assert(start>0 && end>start, name)
    return 'create '+src.slice(start,end+4)+'\n'
  }
  const batch = '20260818170000_payroll_batch_week_assignment'
  const elapsed = '20261008125500_payroll_week_elapsed_time_allocation'
  const candidate = migration('20261221164000_overtime_minutes_v3')
  assert(!/^(?:begin|commit|rollback)\s*;/im.test(candidate))
  const fixture = readFileSync(join(root,'supabase/tests/overtime_v3_isolated.sql'),'utf8')
  const [schema, tests] = fixture.split('-- RUN ENGINE')
  // Use stand-in employee event sources only. Exercise the exact new functions,
  // with the production predecessor checks tested in the full release rehearsal.
  const body = candidate.replace(/do \$preflight\$[\s\S]*?\$preflight\$;/u,'')
  assert(body!==candidate && tests)
  const result = sql('begin;\n'+schema+'\n'+definition(batch,'payroll_week_bounds')+
    definition(batch,'get_payroll_batch_week')+definition(elapsed,'get_payroll_boundary_minute_slices')+
    body+'\n'+tests+'\nrollback;')
  assert.match(result,/OT_TESTS_PASSED/)
  console.log(result.trim().split('\n').slice(-4).join('\n'))
} finally {
  if (started) run('pg_ctl', ['-D', data, '-m', 'fast', '-w', 'stop'])
}
