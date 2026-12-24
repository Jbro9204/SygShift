import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { sourceFunction } from './time-correction-permission-fixture.mjs'

// Replay the actual event readers, exception evaluation, assignment, category,
// overtime and lock functions. Never supply precomputed rows or payrollReady.
export function payrollPunchSql({ root, schema, seed, install, guards, migration, between, body }) {
  const test = name => readFileSync(join(root, 'supabase/tests', name), 'utf8').replaceAll('\r\n','\n')
  const [setup, cases] = test('payroll_punch_sequence_review.sql').split('-- Install payroll guards here.')
  assert(cases)
  const definition = (file, name) => sourceFunction(root, file, name).replaceAll('\r\n','\n')
  const batch = '20260818170000_payroll_batch_week_assignment.sql'
  const exceptions = '20260810143000_timekeeping_exception_resolution.sql'
  const classifications = '20261006130458_event_payroll_classification.sql'
  const elapsed = '20261008125500_payroll_week_elapsed_time_allocation.sql'
  const authorization = '20260821203000_permission_enforcement_integrity.sql'
  const overtime = migration('20261221164000_overtime_minutes_v3.sql')
  const tables = between(migration('20260704014125_payroll_export_batches.sql'), 'create extension', 'create or replace function')
  const operations = definition(exceptions, 'public.get_timekeeping_review')
  const context = migration('20260821174500_payroll_review_context_equivalence.sql').split('$replacement$')[1]
  const reviewStart = overtime.indexOf('CREATE OR REPLACE FUNCTION public.get_timekeeping_review(')
  assert(context && reviewStart > 0 && overtime.includes('do $preflight$'))
  const patch = name => `select pg_temp.replace_function_authorization(\n  '${name}(`
  return [
    // Use the full export tables instead of the smaller write-lock doubles.
    schema.replace(between(schema, 'create table private.payroll_export_rows', 'create table private.system_settings'),
      () => 'create schema extensions;\n' + tables),
    ...install, between(seed, 'insert into public.permission_catalog', 'insert into public.schedules'),
    between(test('timecard_reconciliation.sql'), 'alter table public.time_events', '-- Install reconciliation here.'),
    setup,
    // Legacy duplicates must be seeded BEFORE the modern insert protections.
    ...guards,
    definition('20260824224500_authoritative_overnight_occurrence_resolution.sql', 'private.get_effective_time_events'),
    definition('20261026142700_bound_payroll_effective_event_source.sql', 'private.get_effective_time_events_bounded'),
    between(migration('20260716171500_payroll_rules_salary_defaults.sql'), 'create table', 'drop trigger'),
    between(migration(batch), 'alter table private.payroll_rules', 'insert into public.permission_catalog'),
    between(migration(batch), 'create table if not exists private.payroll_batch_assignments', 'create table if not exists public.payroll_batch_assignment_history'),
    between(migration(batch), 'create or replace function private.payroll_week_bounds', 'create or replace function private.get_timekeeping_occurrence_key'),
    between(migration(exceptions), 'create table public.timekeeping_exception_resolutions', 'alter function public.get_timekeeping_review'),
    between(migration(batch), 'do $create_manual_occurrence_context_overload$', 'do $patch_operations_review_for_manual_occurrence$'),
    body('20260821175500_set_based_occurrence_identity.sql'),
    body('20260823123000_time_maintenance_operational_workday.sql'),
    body('20260824230000_time_maintenance_canonical_occurrence_display.sql'),
    operations.replace(between(operations, 'occurrence_context := private.', 'select coalesce(array_agg(value)'), () => context),
    between(migration('20260818122000_timekeeping_reporting_and_audit.sql'), 'alter function public.get_timekeeping_review', 'create function public.get_timekeeping_review'),
    definition(batch, 'public.get_timekeeping_review'),
    between(migration('20260821173000_payroll_review_set_based_performance.sql'), 'do $reuse_payroll_assignment_identity$', 'notify pgrst'),
    definition('20260730214500_payroll_export_worked_time_only.sql', 'public.create_payroll_export_batch'),
    between(migration(batch), 'alter table private.payroll_export_batches', 'revoke all on function private.payroll_week_bounds'),
    definition(authorization, 'pg_temp.replace_function_authorization'),
    between(migration(authorization), patch('private.get_timekeeping_review_operations_base'), patch('public.decide_availability_request')),
    between(migration('20260826220000_user_accounts_legal_name_boundary.sql'), 'create or replace function private.legalize_timekeeping_employee_array', 'comment on function public.get_timekeeping_review'),
    migration('20260913211117_exclude_salary_from_hourly_payroll_review.sql'),
    between(migration(classifications), 'create table public.time_event_payroll_category_corrections', 'create function private.shift_location_supports_ep_truep_payroll'),
    definition(classifications, 'private.get_effective_time_event_payroll_categories'),
    definition(classifications, 'public.get_time_payroll_category_map'),
    definition(classifications, 'private.lock_payroll_category_occurrence'),
    between(migration(classifications), 'alter function public.get_timekeeping_review', 'create function public.scheduler_create_typed_open_shift'),
    between(migration(elapsed), 'alter table private.payroll_rules', 'create function public.get_timekeeping_review'),
    body('20261019230743_collect_timekeeping_review_rows_once.sql'),
    body('20261019234005_group_timekeeping_payroll_categories_by_employee.sql'),
    // Only the reviewed v3 function bodies; its historical preflight requires
    // a full predecessor deployment, including unrelated Team Attendance.
    overtime.split('do $preflight$')[0],
    overtime.slice(reviewStart),
    body('20261026143200_canonical_timekeeping_review_contract.sql'),
    body('20261223174140_timecard_reconciliation.sql'),
    body('20261224132602_isolate_training_activity.sql'),
    body('20261224153738_payroll_punch_sequence_review.sql'),
    body('20261224214511_shift_time_editor.sql'),
    test('shift_time_editor_conflicts.sql'),
    cases,
  ].join('\n')
}
