import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { sourceFunction } from './time-correction-permission-fixture.mjs'

// Assemble both production readers with the same isolated, rolled-back write fixture.
export function reconciliationSql(root) {
  const read = file => readFileSync(join(root, 'supabase', file), 'utf8').replaceAll('\r\n','\n').trim()
  const [setup, cases] = read('tests/timecard_reconciliation.sql').split('-- Install reconciliation here.')
  const context = read('migrations/20260821174500_payroll_review_context_equivalence.sql').split('$replacement$')[1]
  const migration = read('migrations/20261223174140_timecard_reconciliation.sql')
  assert(context && cases && migration.startsWith('begin;') && migration.endsWith('commit;'))
  return [
    setup,
    sourceFunction(root,'20260824224500_authoritative_overnight_occurrence_resolution.sql','private.get_effective_time_events'),
    sourceFunction(root,'20261026142700_bound_payroll_effective_event_source.sql','private.get_effective_time_events_bounded'),
    sourceFunction(root,'20261006130458_event_payroll_classification.sql','public.create_payroll_export_batch'),
    `create function private.get_timekeeping_review_operations_base(date,date)
    returns jsonb language plpgsql as $$
    declare base_row jsonb:='{"eventCount":1,"paidMinutes":0,"sequenceComplete":false}'; occurrence_context jsonb;
    begin
      ${context}
      return occurrence_context;
    end $$;`,
    migration.slice(6,-7),
    cases,
  ].join('\n')
}
