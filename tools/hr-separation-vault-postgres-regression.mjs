import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync } from 'node:fs'
import net from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { isolatedPostgresRuntime, startIsolatedPostgres, stopIsolatedPostgres } from './isolated-postgres-startup.mjs'

const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^(?:PG|DATABASE_URL|SUPABASE_)/iu.test(key)))
const { bin, extension } = isolatedPostgresRuntime({ platform: process.platform, environment: env, override: process.env.HR_TEST_POSTGRES_BIN })
const root = mkdtempSync(join(tmpdir(), 'sygshift-hr-separation-'))
const data = join(root, 'data')
const server = net.createServer()
await new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve) })
const port = server.address().port
await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()))
const read = name => readFileSync(new URL('../' + name, import.meta.url), 'utf8').replaceAll('\r\n', '\n')
const migrate = name => read('supabase/migrations/' + name + '.sql')
function definition(source, name) {
  const matches = [...source.matchAll(/^create (?:or replace )?function ([\w.]+)\([\s\S]*?^\$\$;/gimu)].filter(match => match[1] === name)
  assert.equal(matches.length, 1, 'Expected exact predecessor for ' + name)
  return matches[0][0]
}
function migrationBody(sql) {
  assert.match(sql, /^begin;[\s\S]*\bcommit;\s*$/iu)
  const body = sql.replace(/^begin;/iu, '').replace(/\bcommit;\s*$/iu, '')
  assert.doesNotMatch(body, /^(?:begin|commit|rollback);/imu)
  return body
}

const [setup, inactiveCheck, checks] = read('tests/fixtures/hr-separation-vault-postgres.sql').split(/^-- Fixture subsection$/gmu)
assert(setup && inactiveCheck && checks)
const foundation = migrate('20260830043000_hris_stage4_document_foundation')
const roleGuards = migrate('20260903020750_restrict_document_studio_to_hr')
const workbook = migrate('20260830170000_hris_stage4_document_workspace')
const stored = migrate('20260930215000_document_upload_immediate_availability')
const sources = migrate('20260831030000_hris_stage6_onboarding_foundation')
const sql = [
  "begin; set local statement_timeout='30s';",
  setup,
  definition(foundation, 'private.require_hr_document_permission'),
  definition(foundation, 'private.hr_document_latest_scan_state'),
  definition(foundation, 'public.get_hr_document_vault_readiness'),
  definition(roleGuards, 'private.service_require_hr_document_permission'),
  definition(roleGuards, 'private.document_studio_can_view_document'),
  definition(workbook, 'public.service_get_hr_document_workspace'),
  definition(stored, 'public.service_begin_hr_document_upload'),
  definition(migrate('20260912100000_unified_thirty_minute_hr_mfa_window'), 'public.service_issue_hr_document_access_grant'),
  definition(migrate('20260902202948_enterprise_document_studio'), 'public.service_consume_hr_document_access_grant'),
  definition(migrate('20260831234500_hris_comprehensive_employee_file'), 'public.get_hr_people_record'),
  definition(sources, 'private.hr_onboarding_task_source_status'),
  definition(migrate('20260831230000_hris_onboarding_account_provisioning'), 'private.hr_onboarding_enforce_task_evidence'),
  migrationBody(migrate('20261209202826_protected_hr_separation_vault')),
  inactiveCheck,
  migrationBody(migrate('20261209202827_enable_protected_hr_separation_vault')),
  checks,
  "rollback; select to_regclass('private.hr_separation_admin_designations') is null and to_regclass('public.employees') is null;",
].join('\n')

function run(name, args, options = {}) {
  const result = spawnSync(join(bin, name + extension), args, {
    encoding: 'utf8', env, windowsHide: true, timeout: 45_000, maxBuffer: 4 * 1024 * 1024,
    ...(name === 'pg_ctl' ? { stdio: 'ignore' } : {}), ...options,
  })
  assert.equal(result.status, 0, result.error?.message ?? result.stderr ?? result.stdout)
  return (result.stdout ?? '').trim()
}

let started = false, priorError
try {
  run('initdb', ['-D', data, '-U', 'postgres', '--auth-local=trust', '--auth-host=trust', '--encoding=UTF8', '--locale=C'])
  startIsolatedPostgres({ data, directory: root, port, run, utc: true })
  started = true
  const lines = run('psql', ['-X', '--no-password', '-h', '127.0.0.1', '-p', String(port), '-U', 'postgres', '-d', 'postgres',
    '-v', 'ON_ERROR_STOP=1', '-qAt', '-f', '-'], { input: sql }).split(/\r?\n/u)
  assert.equal(lines.at(-1), 't', 'Synthetic migration and fixture must roll back together')
  const result = JSON.parse(lines.findLast(line => line.startsWith('{"checks"')))
  assert(result.checks >= 30)
  console.log(JSON.stringify({ ...result, passed: true, syntheticOnly: true, rolledBack: true, productionConnections: 0 }))
} catch (error) { priorError = error; throw error }
finally { stopIsolatedPostgres({ data, run, started, priorError }) }
