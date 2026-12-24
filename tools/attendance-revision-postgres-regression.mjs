import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync } from 'node:fs'
import net from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { isolatedPostgresRuntime, startIsolatedPostgres, stopIsolatedPostgres } from './isolated-postgres-startup.mjs'
import { sourceFunction } from './time-correction-permission-fixture.mjs'

// Read only local sources. No application settings, connections, arguments
// or external identities are used in this rollback-only acceptance run.
assert.equal(process.argv.length, 2)
const root = join(import.meta.dirname, '..')
const read = file => readFileSync(join(root, 'supabase', file),'utf8').replaceAll('\r\n','\n').trim()
const migration = name => read('migrations/' + name)
const definition = (file,name) => sourceFunction(root,file,name).replaceAll('\r\n','\n')
const slice = (sql, first, last) => {
  const start = sql.indexOf(first)
  const end = sql.indexOf(last,start)
  assert(start >= 0 && end > start, 'Missing historical boundary ' + first)
  return sql.slice(start,end)
}
const boundaries = source => source.match(/^\s*(?:begin|commit|rollback|start transaction|end transaction)\s*;/gimu)?.map(x => x.trim().toLowerCase())
const body = file => {
  const sql = migration(file)
  assert.deepEqual(boundaries(sql), ['begin;','commit;'])
  assert(sql.startsWith('begin;') && sql.endsWith('commit;'))
  return sql.slice(6,-7)
}
const daily = '20260816120000_daily_attendance_reconciliation.sql'
const grouped = '20260816170000_attendance_review_coverage_grouping.sql'
const guardrails = '20260831050000_timekeeping_release_guardrails.sql'
const projection = '20261026142700_bound_payroll_effective_event_source.sql'
const batch = '20260818170000_payroll_batch_week_assignment.sql'
const overtime = migration('20261221164000_overtime_minutes_v3.sql')
const [schema, cases] = read('tests/attendance_revision_integrity.sql').split('-- Install reviewed readers here.')
assert(cases)
const script = [
  'begin;', schema,
  slice(migration(projection),'create table private.timekeeping_effective_event_projection','-- Recompute exactly one'),
  definition(projection,'private.refresh_timekeeping_effective_event_projection'),
  definition(projection,'private.refresh_timekeeping_effective_event_projection_trigger'),
  slice(migration(projection),'create trigger zzz_refresh_timekeeping_effective_projection','do $catch_up_effective_event_projection$'),
  definition(projection,'private.get_effective_time_events_bounded'),
  definition('20260824224500_authoritative_overnight_occurrence_resolution.sql','private.get_effective_time_events'),
  definition('20260821175500_set_based_occurrence_identity.sql','private.get_effective_time_events_with_occurrence'),
  definition(batch,'private.payroll_week_bounds'),definition(batch,'private.get_payroll_batch_week'),
  definition(batch,'private.get_timekeeping_occurrence_key'),definition(batch,'private.get_payroll_assignment_anchor'),
  definition('20261008125500_payroll_week_elapsed_time_allocation.sql','private.get_payroll_boundary_minute_slices'),
  definition('20261018225038_repair_team_attendance_overnight_summary.sql','public.get_team_attendance_summary'),
  overtime.split('do $preflight$')[0],
  slice(overtime,'CREATE OR REPLACE FUNCTION public.get_team_attendance_totals(', 'CREATE OR REPLACE FUNCTION public.get_timekeeping_review('),
  definition('20261223174114_timecard_write_integrity.sql','private.timecard_same_assignment'),
  definition('20260810143000_timekeeping_exception_resolution.sql','private.get_timekeeping_occurrence_context'),
  slice(migration(daily),'create table public.attendance_reconciliation_decisions','create trigger attendance_reconciliation_decisions_audit'),
  definition(daily,'private.get_attendance_reconciliation_snapshot'),migration(grouped),
  body('20260817120000_attendance_review_missing_time_fast_path.sql'),
  slice(migration('20260820143000_overnight_occurrence_and_schedule_publication_integrity.sql'),
    'do $patch_attendance_review_publication_scope$', '-- Add scheduled minutes'),
  body('20260820170000_attendance_overnight_session_reconciliation.sql'),
  body('20260820173000_attendance_occurrence_performance.sql'),
  slice(migration(guardrails),'create or replace function private.resolve_routine_automatic_clock_out()', 'with resolved as ('),
  slice(migration('20261005123949_call_off_alert_lifecycle_retirement.sql'),
    'create or replace function private.prepare_operational_alert_lifecycle()', '-- Replace the narrow prior trigger'),
  body('20261224214500_attendance_revision_integrity.sql'),
  cases, 'rollback;',
].join('\n')
assert.deepEqual(boundaries(script),['begin;','rollback;'])
const environment = Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^PG|^(?:DATABASE_URL|SUPABASE_)/iu.test(key)))
const {bin, extension} = isolatedPostgresRuntime({platform:process.platform,environment})
const directory = mkdtempSync(join(tmpdir(), 'sygshift-attendance-revision-'))
const data = join(directory,'data')
const socket = net.createServer()
await new Promise((yes,no) => {socket.once('error',no); socket.listen(0,'127.0.0.1',yes)})
const port = socket.address().port
await new Promise(yes => socket.close(yes))
const run = (tool,args,options={}) => {
  const result = spawnSync(join(bin,tool+extension),args,{
    encoding:'utf8',env:environment,timeout:45_000,windowsHide:true,
    ...(tool === 'pg_ctl' ? {stdio:'ignore'} : {}),...options,
  })
  assert.equal(result.status,0,[result.stderr,result.error?.message].filter(Boolean).join('\n') || result.stdout)
  return (result.stdout ?? '').trim()
}
const sql = (input,db='attendance_revision_fixture') => run('psql',[
  '-X','--no-password','-h','127.0.0.1','-p',String(port),'-U','postgres','-d',db,'-v','ON_ERROR_STOP=1','-qAt','-f','-',
], {input})
let started = false, priorError
try {
  run('initdb',['-D',data,'-U','postgres','--auth-host=trust','--auth-local=trust','--encoding=UTF8','--locale=C'])
  startIsolatedPostgres({data,directory,port,run,utc:true})
  started = true
  assert.equal(sql('show data_directory;', 'postgres').replaceAll('\\','/'), data.replaceAll('\\','/'))
  sql('create database attendance_revision_fixture;','postgres')
  sql(script)
  assert.equal(sql("select to_regnamespace('private') is null and to_regclass('public.time_events') is null;"), 't')
  console.log('Daily attendance, revision matching, active shifts, automatic alert audit and rollback passed in isolated PostgreSQL.')
} catch (error) { priorError = error; throw error } finally { stopIsolatedPostgres({data,run,started,priorError}) }
