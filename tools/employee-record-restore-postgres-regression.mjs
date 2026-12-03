import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync } from 'node:fs'
import net from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { isolatedPostgresRuntime, startIsolatedPostgres, stopIsolatedPostgres } from './isolated-postgres-startup.mjs'

// Assemble the real migration against the already-existing table and RPC contracts.
// Only synthetic fixture data and a freshly initialized loopback server are used.
const environment = Object.fromEntries(Object.entries(process.env)
  .filter(([key]) => !/^(?:PG|DATABASE_URL|SUPABASE_)/iu.test(key)))
const { bin, extension } = isolatedPostgresRuntime({
  platform: process.platform, environment, override: process.env.EMPLOYEE_RESTORE_TEST_POSTGRES_BIN,
})
const directory = mkdtempSync(join(tmpdir(), 'sygshift-employee-record-restore-'))
const data = join(directory, 'data')
const socket = net.createServer()
await new Promise((resolve, reject) => { socket.once('error', reject); socket.listen(0, '127.0.0.1', resolve) })
const port = socket.address().port
await new Promise((resolve, reject) => socket.close((error) => error ? reject(error) : resolve()))

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8').replaceAll('\r\n', '\n')
const migration = (filename) => read(`supabase/migrations/${filename}.sql`)
const foundation = migration('202607030001_foundation')
const adminBase = migration('20260729091500_admin_dashboard_permission_and_deletion_repair')
const removal = migration('20260803173000_controlled_employee_removal')
const auth = migration('20260821203000_permission_enforcement_integrity')
const permissionBase = migration('20260727203000_access_control_center')
const directoryBase = migration('20260812133000_new_user_invites_permission')
const restore = migration('20261203213517_employee_record_restore')

function exactDefinition(source, pattern, name) {
  const definitions = [...source.matchAll(pattern)]
  const findings = definitions.filter((match) => match[1] === name)
  assert.equal(findings.length, 1, `Expected one canonical definition for ${name}`)
  return findings[0][0]
}
const rpc = (source, name) => exactDefinition(source,
  /^create (?:or replace )?function ([\w.]+)\([\s\S]*?^\$\$;/gimu, name)
const table = (source, name) => exactDefinition(source,
  /^create table(?: if not exists)? ([\w.]+) \([\s\S]*?^\);/gimu, name)

assert.match(restore, /^begin;[\s\S]*\bcommit;\s*$/iu)
const restoreBody = restore.replace(/^begin;/iu, '').replace(/\bcommit;\s*$/iu, '')
assert.doesNotMatch(restoreBody, /^(?:begin|commit|rollback);/imu)
const fixture = read('tests/fixtures/employee-record-restore-postgres.sql')
const [setup, seed, checks] = fixture.split(/^-- Fixture subsection$/gmu)
assert(setup && seed && checks)
const sql = [
  "begin; set local statement_timeout = '30s';",
  setup,
  table(adminBase, 'private.recently_deleted_records'),
  table(removal, 'private.removed_employee_records'),
  rpc(foundation, 'private.prevent_append_only_change'),
  rpc(permissionBase, 'public.has_effective_permission'),
  rpc(auth, 'private.require_any_user_admin_permission'),
  rpc(adminBase, 'private.require_user_admin_permission'),
  rpc(auth, 'private.require_sites_manager'),
  rpc(adminBase, 'public.get_recently_deleted_records'),
  rpc(directoryBase, 'public.get_admin_user_directory'),
  rpc(removal, 'public.admin_remove_separated_employee'),
  seed,
  restoreBody,
  checks,
  "rollback; select to_regclass('private.employee_record_restorations') is null and to_regclass('public.employees') is null;",
].join('\n')

function run(name, args, options = {}) {
  const result = spawnSync(join(bin, name + extension), args, {
    encoding: 'utf8', env: environment, windowsHide: true, timeout: 45_000,
    maxBuffer: 4 * 1024 * 1024, ...(name === 'pg_ctl' ? { stdio: 'ignore' } : {}), ...options,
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
  const output = run('psql', ['-X', '--no-password', '-h', '127.0.0.1', '-p', String(port), '-U', 'postgres', '-d', 'postgres',
    '-v', 'ON_ERROR_STOP=1', '-qAt', '-f', '-'], { input: sql }).split(/\r?\n/u)
  assert.equal(output.at(-1), 't', 'Synthetic migration and fixture must both roll back')
  const result = JSON.parse(output.findLast((line) => line.startsWith('{"checks"')))
  assert(result.checks >= 26, 'Expected all synthetic employee restore regression checks to run')
  console.log(JSON.stringify({ ...result, passed: true, syntheticOnly: true, rolledBack: true, productionConnections: 0 }))
} catch (error) { priorError = error; throw error }
finally { stopIsolatedPostgres({ data, run, started, priorError }) }
