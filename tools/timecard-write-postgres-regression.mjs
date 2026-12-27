import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync } from 'node:fs'
import net from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { isolatedPostgresRuntime, startIsolatedPostgres, stopIsolatedPostgres } from './isolated-postgres-startup.mjs'

import { correctionPermissionMigration, sourceFunction, timeCorrectionPermissionFixture } from './time-correction-permission-fixture.mjs'
import { reconciliationSql } from './timecard-reconciliation-fixture.mjs'
import { payrollPunchSql } from './payroll-punch-fixture.mjs'

// No connection input: create a private disposable PostgreSQL cluster on loopback.
assert.equal(process.argv.length, 2)
const environment = Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^PG|^(?:DATABASE_URL|SUPABASE_)/iu.test(key)))
const { bin, extension } = isolatedPostgresRuntime({ platform: process.platform, environment })
const read = (file) => readFileSync(file, 'utf8').replaceAll('\r\n', '\n')
const root = join(import.meta.dirname, '..')
const migration = (name) => read(join(root, 'supabase/migrations', name)).trim()
const fixture = timeCorrectionPermissionFixture(root)
const projection = migration('20261026142700_bound_payroll_effective_event_source.sql')
const between = (text, first, last) => {
  const start = text.indexOf(first)
  const end = text.indexOf(last, start)
  assert(start >= 0 && end > start)
  return text.slice(start, end)
}
const boundaries = (sql) => sql.match(/^\s*(?:begin|commit|rollback|end transaction|start transaction)\s*;/gimu)?.map(s => s.trim().toLowerCase())
const body = (name) => {
  const source = migration(name)
  assert.deepEqual(boundaries(source), ['begin;', 'commit;'])
  assert(source.startsWith('begin;') && source.endsWith('commit;'))
  return source.slice(6, -7)
}
const [schema, seed, scenarios] = read(join(root,'supabase/tests/timecard_write_integrity.sql')).split('-- Install reviewed functions here.')
assert(scenarios)
const workflows = '20260818121000_timekeeping_operations_workflows.sql'
const requestRouting = '20260910110000_time_segments_and_request_notifications.sql'
const trainingRequests = read(join(root,'supabase/tests/training_request_boundary.sql'))
assert.equal(trainingRequests.split('-- Install training delivery here.').length,2)
// Reconstruct the deployed job from versioned fragments, not a live snapshot.
const molecular = migration('20261026165219_scheduled_runtime_molecular_repair.sql')
let automation = sourceFunction(root,'20260826100000_auto_clock_out_revision_continuity.sql',
  'public.service_run_timekeeping_automation').replaceAll('\r\n','\n')
  .replace("and event.shift_id = shift.id\n          and event.kind = 'clock_in'",
    "and private.same_scheduled_occurrence(event.shift_id, shift.id)\n          and private.current_effective_time_event_kind(event.id) = 'clock_in'")
  .replace('where event.shift_id = exception.shift_id','where private.same_scheduled_occurrence(event.shift_id, exception.shift_id)')
const replaceBlock = (source,section) => {
  const readBlock = variant => {
    const marker = '$' + variant + '$'
    const prefix = section + '_' + variant + ' constant text := ' + marker
    return between(molecular,prefix,marker+';').slice(prefix.length)
  }
  return source.replace(readBlock('old'),readBlock('new'))
}
for (const section of ['automatic_header','automatic_join','automatic_filter','missing_header','missing_join','missing_filter','missing_event','resolve_event']) {
  automation = replaceBlock(automation,section)
}
const attendance = '20260912020000_attendance_alert_schedule_refresh.sql'
const safety = replaceBlock(sourceFunction(root,attendance,'private.refresh_attendance_alert_schedule_state')
  .replaceAll('\r\n','\n').replace("alert.active or alert.lifecycle_state <> 'resolved'", "alert.active or alert.lifecycle_state = 'active_operations'"),'attendance_anchor')
const definitions = [
  automation,
  'revoke all on function public.service_run_timekeeping_automation(uuid) from public,anon,authenticated;',
  'grant execute on function public.service_run_timekeeping_automation(uuid) to service_role;',
  sourceFunction(root, '20260906154620_dispatch_primary_shift_timekeeping.sql', 'private.shift_assignment_type'),
  safety,
  sourceFunction(root,'20260826210000_operational_alert_lifecycle_reconciliation.sql','public.service_reconcile_operational_alert_lifecycle')
    .replaceAll('\r\n','\n').replace('public.service_reconcile_operational_alert_lifecycle(', 'private.service_reconcile_operational_alert_lifecycle_pre_call_off('),
  sourceFunction(root, workflows, 'private.timekeeping_require_permission'),
  sourceFunction(root, workflows, 'public.create_manual_time_entry'),
  sourceFunction(root, '20260818122000_timekeeping_reporting_and_audit.sql', 'public.edit_manual_time_entry'),
  sourceFunction(root, '20260818120000_timekeeping_operations_expansion.sql', 'private.timekeeping_setting_integer'),
  sourceFunction(root, '20260818170000_payroll_batch_week_assignment.sql', 'private.payroll_assignment_is_locked'),
  sourceFunction(root, '20260716163000_time_maintenance_workbench.sql', 'public.supervisor_record_time_event'),
  sourceFunction(root, '20260825103000_historical_manual_clock_in_reconciliation.sql', 'public.supervisor_record_time_event_with_location'),
  sourceFunction(root, '20260906162428_historical_standalone_dispatch_timekeeping.sql', 'private.same_scheduled_occurrence'),
  sourceFunction(root, '20260906162428_historical_standalone_dispatch_timekeeping.sql', 'private.prevent_duplicate_revision_clock_in'),
  'create trigger time_events_prevent_duplicate_revision_clock_in before insert on public.time_events for each row execute function private.prevent_duplicate_revision_clock_in();',
  between(projection,'create table private.timekeeping_effective_event_projection','-- Recompute exactly one'),
  sourceFunction(root, '20261026142700_bound_payroll_effective_event_source.sql', 'private.refresh_timekeeping_effective_event_projection'),
  sourceFunction(root, '20261026142700_bound_payroll_effective_event_source.sql', 'private.refresh_timekeeping_effective_event_projection_trigger'),
  between(projection,'create trigger zzz_refresh_timekeeping_effective_projection','do $catch_up_effective_event_projection$'),
]
// PG16 includes parser offsets in pg_proc.proargdefaults. Define the three
// default-bearing fixture functions in the canonical form a replay uses, so
// byte-for-byte checks cover real metadata, not the fixture's indentation.
// Both immutable migrations and their security postconditions run unchanged.
const canonicalFixture = `do $fixture_defaults$
declare
  f regprocedure;
  original text;
begin
  foreach f in array array[
    'public.supervisor_correct_time_event_details(uuid,timestamptz,public.time_event_kind,boolean,text)'::regprocedure,
    'private.refresh_attendance_alert_schedule_state(date,uuid,boolean)'::regprocedure,
    'private.service_reconcile_operational_alert_lifecycle_pre_call_off(boolean)'::regprocedure
  ] loop
    original := pg_get_functiondef(f);
    execute original;
    if pg_get_functiondef(f) is distinct from original then raise exception 'Fixture definition changed: %',f; end if;
  end loop;
end $fixture_defaults$;`
const base = [
  'begin;',fixture.schema.replace("'active','inactive'", "'active','inactive','leave'").replace("'web','supervisor'", "'web','supervisor','system'"),
  fixture.functions,fixture.protection,
]
const install = [...definitions,canonicalFixture,body(correctionPermissionMigration)]
const guards = [body('20261223174114_timecard_write_integrity.sql'),body('20261223183121_timecard_boundary_integrity.sql')]
const mailHealth = [
  ...base,schema,...install,seed,
  sourceFunction(root,'20260825190000_maintenance_release_controls.sql','private.require_maintenance_admin'),
  body('20261225160300_microsoft_mail_health.sql'),
  read(join(root,'supabase/tests/microsoft_mail_health.sql')),
  'rollback;',
].join('\n')
assert.deepEqual(boundaries(mailHealth), ['begin;', 'rollback;'])
const rehearsal = [
  ...base,schema,...install,seed,...guards,body('20261225010000_manual_pair_controls.sql'),
  sourceFunction(root,'20260910110000_time_segments_and_request_notifications.sql','private.route_request_workflow_notification'),
  read(join(root,'supabase/tests/time_request_notice_routing.sql')).replace('-- Install routing here.', () => [
    body('20261225160000_time_request_notice_routing.sql'),scenarios,
    read(join(root,'supabase/tests/manual_pair_void.sql')),
  ].join('\n')),
  reconciliationSql(root),
  sourceFunction(root,attendance,'private.attendance_exception_has_current_required_assignment'),
  read(join(root,'supabase/tests/timecard_automation_integrity.sql')),
  'alter table public.shifts add column requires_armed boolean not null default false;',
  sourceFunction(root,'20260821175500_set_based_occurrence_identity.sql','private.get_effective_time_events_with_occurrence'),
  body('20261224214511_shift_time_editor.sql'),
  read(join(root,'supabase/tests/shift_time_editor.sql')),
  read(join(root,'supabase/tests/employee_missing_time_basis.sql'))
    .replace('-- Install time request profile here.', () => [
      body('20260826180000_employee_missing_time_requests.sql'), body('20261225010200_employee_missing_time_basis.sql'),
    ].join('\n')),
  body('20260823123000_time_maintenance_operational_workday.sql'),
  body('20260824230000_time_maintenance_canonical_occurrence_display.sql'),
  body('20261225000500_punch_edit_history.sql'),
  read(join(root,'supabase/tests/punch_edit_history.sql')),
  read(join(root,'supabase/tests/manual_entry_employee_time.sql')).replace('-- Install workspace here.', () => [
    sourceFunction(root,'20261005123949_call_off_alert_lifecycle_retirement.sql','public.get_timekeeping_operations_workspace'),
    body('20261225160100_manual_entry_employee_time.sql'),
  ].join('\n')),
  trainingRequests.replace('-- Install scoped requests here.', () => [
    sourceFunction(root,'20261224132602_isolate_training_activity.sql','private.payroll_account_scope'),
    sourceFunction(root,'20260910060000_unify_time_correction_workflow.sql','public.get_pending_time_event_corrections'),
    sourceFunction(root,'20260818123000_timekeeping_operations_integrity_hardening.sql','public.review_time_adjustment_request'),
    sourceFunction(root,'20260910110000_time_segments_and_request_notifications.sql','private.create_workflow_notification'),
    body('20261225221000_training_request_boundary.sql'),
  ].join('\n')).replace('-- Install training delivery here.', () => [
    read(join(root,'supabase/tests/training_notification_isolation.sql')).replace('-- Install delivery guards here.', () => [
      sourceFunction(root,requestRouting,'private.resolve_workflow_notifications'),
      sourceFunction(root,'20260908143000_support_notification_routing_and_session_foundation.sql','private.signal_notification_update'),
      sourceFunction(root,requestRouting,'private.notify_authorized_workflow_reviewers'),
      sourceFunction(root,requestRouting,'private.notify_workflow_status'),
      sourceFunction(root,'20260906133034_employee_notification_center.sql','private.create_employee_notification'),
      sourceFunction(root,'20260925175035_explicit_employee_time_zone_and_misty_repair.sql','public.get_timekeeping_dashboard'),
      between(migration('20261007182434_restore_future_calloff_shift_visibility.sql'),
        'do $restore_next_call_off_shift$', '-- Accountability history filters'),
      body('20261226180000_training_delivery_and_pending_counts.sql'),
    ].join('\n')),
  ].join('\n')),
  'rollback;',
].join('\n')
assert.deepEqual(boundaries(rehearsal), ['begin;', 'rollback;'])
const payroll = [
  ...base, payrollPunchSql({ root, schema, seed, install, guards, migration, between, body }), 'rollback;',
].join('\n')
assert.deepEqual(boundaries(payroll), ['begin;', 'rollback;'])

const directory = mkdtempSync(join(tmpdir(), 'sygshift-timecard-write-'))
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
  // ON_ERROR_STOP can close stdin early. Preserve the PostgreSQL diagnostic
  // even when the Node writer also reports EPIPE.
  assert.equal(result.status, 0, [result.stderr, result.error?.message].filter(Boolean).join('\n') || result.stdout)
  return (result.stdout ?? '').trim()
}
const db = 'sygshift_timecard_write_fixture'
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
  sql('create database sygshift_timecard_write_fixture;', 'postgres')
  const isolation = read(join(root,'supabase/tests/training_account_isolation.sql'))
    .replace('-- Install account boundary here.', () => [
      body('20261224132602_isolate_training_activity.sql'),
      "create function private.current_employee_id() returns uuid language sql as $$select nullif(current_setting('fixture.self',true),'')::uuid$$;",
      body('20261225010100_personal_worked_hours.sql'),
      read(join(root,'supabase/tests/personal_worked_hours.sql')),
    ].join('\n'))
    .replace('rollback;', () => read(join(root, 'supabase/tests/licensing_operational_scope.sql'))
      .replace('-- Install licensing readers here.', () => [
        sourceFunction(root,'20260727193000_recruiting_licensing_center.sql','public.get_licensing_center'),
        sourceFunction(root,'20260924213024_employee_licensing_center_self_service.sql','public.get_licensing_submission_worklist'),
      ].join('\n'))
      .replace('-- Scope licensing readers here.', () => body('20261224214518_licensing_operational_scope.sql')) + '\nrollback;')
  assert.deepEqual(boundaries(isolation), ['begin;', 'rollback;'])
  sql(isolation)
  sql(mailHealth)
  console.log('Microsoft mail health admin access and aggregate-only status passed in isolated PostgreSQL. All fixture data rolled back.')
  sql(payroll)
  sql(rehearsal)
  const handoff = migration('20261226180100_fire_watch_launch.sql')
  assert.match(handoff, /^begin;[\s\S]+commit;$/)
  const launchFixture = read(join(root, 'supabase/tests/fire_watch_launch.sql')).split('-- Install destination here.')
  assert.equal(launchFixture.length, 2)
  sql(launchFixture.join(handoff.slice(6, -7)))
  assert.equal(sql("select to_regclass('public.time_events') is null and to_regnamespace('private') is null;"), 't')
  console.log('Timecard writes, correction lifecycle, audit, payroll locks and rollback passed in isolated PostgreSQL.')
} catch (error) { priorError = error; throw error } finally { stopIsolatedPostgres({ data, run, started, priorError }) }
