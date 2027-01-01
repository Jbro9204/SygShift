import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { isolatedPostgresRuntime, startIsolatedPostgres, stopIsolatedPostgres } from './isolated-postgres-startup.mjs'

// Synthetic, loopback-only PostgreSQL. Never inherit a hosted connection.
const environment = Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^PG|^(?:DATABASE_URL|SUPABASE_)/iu.test(key)))
const { bin, extension } = isolatedPostgresRuntime({ platform: process.platform, environment })
const directory = mkdtempSync(join(tmpdir(), 'sygshift-patrol-evidence-'))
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
const original = read('migrations/20260902110000_enterprise_patrol_operations.sql')
const vacancy = read('migrations/20260928021235_vacancy_patrol_service_recovery.sql')
const continuity = read('migrations/20261118134218_activate_patrol_schedule_continuity.sql')
const routes = read('migrations/20261117182334_patrol_route_builder_integrity.sql')
const posts = read('migrations/20261223194850_floating_patrol_operational_posts.sql')
const actionHistory = read('migrations/20260902080000_action_center_history.sql')
const mandatoryActions = read('migrations/20260912120000_mandatory_required_actions_checkpoint.sql')
const announcements = read('migrations/20261211235500_sygshift_work_email_delivery_pilot.sql')
const between = (start, end, source = original) => {
  const index = source.indexOf(start)
  const stop = source.indexOf(end, index)
  assert(index >= 0 && stop > index)
  return source.slice(index, stop)
}
const migration = read('migrations/20261228193000_patrol_checkpoint_evidence_recovery.sql')
const facts = read('migrations/20261228201028_patrol_checkpoint_fact_guards.sql')
const windowProposal = read('migrations/20261229160000_patrol_required_window.sql')
assert.match(windowProposal, /^begin;[\s\S]*\bcommit;\s*$/iu)
assert.match(facts, /^begin;[\s\S]*\bcommit;\s*$/iu)
assert.match(migration, /^begin;[\s\S]*\bcommit;\s*$/iu)
function migrationBody(path) {
  const source = read(path)
  assert.match(source, /^begin;[\s\S]*\bcommit;\s*$/iu)
  const body = source.replace(/^begin;/iu, '').replace(/\bcommit;\s*$/iu, '')
  assert.doesNotMatch(body, /^\s*(?:begin|commit|rollback)\s*;/imu)
  return body
}
const rehearsal = [
  'begin;', 'set local plpgsql.check_asserts=on;',
  read('tests/patrol_evidence_fixture.sql'),
  between('create table public.patrol_hit_evidence (', '\n);') + '\n);',
  between('create or replace function public.save_patrol_hit(', 'create or replace function public.assign_patrol_makeup('),
  between('do $patch_patrol_evidence_predicate$', 'do $vacancy_patrol_release_checks$', vacancy),
  'do $$ declare definition text; begin',
  between("  definition:=pg_get_functiondef('public.save_patrol_hit(", '  -- Record the normalizer', continuity),
  'end $$;',
  between('create or replace function public.save_patrol_hit(', 'revoke all on function public.save_patrol_hit(', continuity),
  between('create or replace function public.service_begin_patrol_evidence_upload(', 'create or replace function public.service_fail_patrol_evidence_upload('),
  read('tests/patrol_evidence_before.sql'),
  migration.replace(/^begin;/iu, '').replace(/\bcommit;\s*$/iu, ''),
  facts.replace(/^begin;/iu, '').replace(/\bcommit;\s*$/iu, ''),
  between('create or replace function private.reconcile_patrol_obligations()', 'create or replace function public.save_patrol_route('),
  between('do $patch_patrol_workspace$', 'create or replace function private.get_vacancy_patrol_recovery_payload(', vacancy),
  between('do $locations$', '$locations$;', routes) + '$locations$;',
  'do $$ declare definition text; begin',
  between("  definition:=pg_get_functiondef('public.get_patrol_workspace(", "  definition:=pg_get_functiondef('public.link_patrol_route_shift(", continuity),
  'end $$;',
  between('create or replace function public.get_patrol_workspace()', '-- Match the exact site', posts),
  read('tests/patrol_required_window_before.sql'),
  windowProposal.replace(/^begin;/iu, '').replace(/\bcommit;\s*$/iu, ''),
  migrationBody('migrations/20261231012853_patrol_supplemental_video.sql'),
  read('tests/patrol_evidence_recovery.sql'), read('tests/patrol_checkpoint_facts.sql'),
  read('tests/patrol_required_window.sql'),
  read('tests/tamara_time_zone_rehearsal.sql'),
  read('tests/patrol_field_first_fixture.sql'),
  migrationBody('migrations/20261231013141_checkpoint_review.sql'),
  migrationBody('migrations/20261231022000_guard_workflow_flags_and_conflict_reviews.sql'),
  migrationBody('migrations/20261231023000_patrol_field_first_save_and_flag.sql'),
  migrationBody('migrations/20261231034000_patrol_hit_submit_replay_idempotency.sql'),
  read('tests/patrol_field_first.sql'),
  read('tests/patrol_visit_fixture.sql'),
  'alter table public.patrol_hits add ' + between('constraint patrol_hits_extra_reason_check', ',\n') + ' not valid;',
  between('create or replace function public.get_employee_action_center()', 'revoke all on function public.get_employee_action_history(', actionHistory),
  between('create or replace function private.employee_required_action_checkpoint_rows(', 'create or replace function private.employee_has_blocking_required_actions(', mandatoryActions),
  'alter function private.employee_required_action_checkpoint_rows(uuid) rename to employee_required_action_checkpoint_base_rows;',
  between('create or replace function private.announcement_visible_to_current_user(', 'create or replace function private.operational_email_address(', announcements),
  migrationBody('migrations/20261231235100_patrol_field_visit_submit_and_scope.sql'),
  read('tests/patrol_visit_submit.sql'),
  migrationBody('migrations/20261231235400_patrol_hit_credit_and_timing.sql'),
  migrationBody('migrations/20270101150058_jan_patrol_evidence_and_timing.sql'),
  read('tests/patrol_hit_credit_and_timing.sql'),
  read('tests/jan_patrol_media.sql'),
  migrationBody('migrations/20270101150109_patrol_activity_receipt_index.sql'),
  read('tests/patrol_activity_receipt_index.sql'),
  between('create or replace function public.assign_patrol_makeup(', 'create or replace function public.get_patrol_report_supplement(', read('migrations/20260902130000_patrol_makeup_and_complete_reporting.sql')),
  between('create or replace function public.get_patrol_report(', 'create or replace function public.authorize_patrol_report_export('),
  migrationBody('migrations/20270101150542_jan_patrol_joint_service.sql'),
  read('tests/jan_patrol_joint.sql'),
  'rollback;',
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
  assert.equal(sql("select to_regclass('private.guard_workflow_exceptions') is null"), 't')
  assert.equal(sql("select to_regclass('private.patrol_assignment_submissions') is null"), 't')
  assert.equal(sql("select to_regclass('private.patrol_hit_timing') is null"), 't')
  console.log('Patrol filing, timed receipts, signed edits and scoped review passed.')
  console.log('Patrol visit signatures, supplements, scoped review, employee notices and schedules passed.')
  console.log('Field-first checkpoints: exception credit isolation, exact retries, verified proof and scoped supervisor review passed.')
  assert.equal(sql(['begin;', 'set local plpgsql.check_asserts=on;',
    read('tests/checkpoint_review_fixture.sql'),
    migrationBody('migrations/20261231013141_checkpoint_review.sql'),
    read('tests/checkpoint_review.sql'), 'rollback;'].join('\n')), '')
  assert.equal(sql("select to_regprocedure('public.patrol_checkpoint_review_v1(uuid[],boolean)') is null"), 't')
  assert.equal(sql("select to_regclass('public.patrol_hit_evidence') is null and to_regprocedure('public.get_patrol_workspace()') is null"), 't')
  console.log('Patrol evidence: valid photos, existing video, size limits, replay, rejection, ownership, stored receipts, duty checks, required window proposal and temporary TAMARA zone proposal passed; rolled back; no production connections.')
} catch (error) {
  failure = error
  throw error
} finally {
  stopIsolatedPostgres({ data, run, started, priorError: failure })
  rmSync(directory, { recursive: true, force: true })
}
