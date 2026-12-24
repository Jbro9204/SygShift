import type { PayrollWeekAllocation, TimekeepingReview, TimekeepingReviewRow } from '../data/timekeeping'
import { shiftDateKey } from './payrollBoundary'

const reasonFields = ['dailyOvertimeMinutes', 'consecutiveOvertimeMinutes', 'weeklyOvertimeMinutes'] as const

export function hasPunchConflict(row: TimekeepingReviewRow): boolean {
  return row.exceptionCodes.includes('invalid_sequence')
    || Boolean(row.punchConflictReasons?.length)
    || row.detectedExceptionCodes?.includes('invalid_sequence')
    || Boolean(row.exceptionDetails?.some((detail) => detail.code === 'invalid_sequence' && detail.status === 'unresolved'))
}

function hasOvertimeDetail(allocation: PayrollWeekAllocation) {
  return reasonFields.every((field) => Number.isSafeInteger(allocation[field]) && allocation[field]! >= 0)
}

export function hasOvertimeEvidence(row: TimekeepingReviewRow): boolean {
  return Boolean(row.payrollWeekAllocations?.length && row.payrollWeekAllocations.every(hasOvertimeDetail))
}

// Retain historic notes verbatim when the corresponding snapshot predates reason-level minutes.
export function payrollReviewNotes(row: TimekeepingReviewRow): string[] {
  return hasOvertimeEvidence(row)
    ? row.payrollNotes.filter((note) => !/^(?:(?:daily|consecutive|weekly) OT:|OT included:)/i.test(note.trim()))
    : row.payrollNotes
}

export function scopedPayrollNotes(row: TimekeepingReviewRow, allocation?: PayrollWeekAllocation): string[] {
  if (!hasOvertimeEvidence(row)) return row.payrollNotes
  const allocations = allocation ? [allocation] : row.payrollWeekAllocations!
  const reasons = reasonFields.flatMap((field, index) => {
    const minutes = allocations.reduce((sum, part) => sum + part[field]!, 0)
    return minutes > 0 ? [`${['daily', 'consecutive', 'weekly'][index]} ${minutes} min`] : []
  })
  const notes = payrollReviewNotes(row)
  return reasons.length ? [...notes, `OT included: ${reasons.join(' · ')}.`] : notes
}

function dayOfWeek(date: string) {
  return new Date(date + 'T00:00:00Z').getUTCDay()
}

export function isPartialPayrollWeek(from: string, through: string, startDay = 0): boolean {
  return dayOfWeek(from) !== startDay || dayOfWeek(through) !== (startDay + 6) % 7
}

export const partialWeekWarning = 'Partial payroll week. Only minutes in this range are included. Earlier work can affect overtime. Review full payroll weeks before locking.'

const minutesFields = ['grossMinutes', 'breakMinutes', 'unpaidGapMinutes', 'paidMinutes', 'regularMinutes', 'overtimeMinutes'] as const

// Check the raw review, not its worked-only projection: reconciliation includes salary
// defaults, whereas allocation totals cover time events only.
export function payrollEvidenceIssue(review: TimekeepingReview): string {
  const { payrollRules: rules, reconciliation } = review
  const events = review.rows.filter((row) => row.rowKind === 'time_event')
  const isCurrent = (policy?: string) => Boolean(policy && policy !== 'historical' && policy !== 'payroll-batch-v1')
  if (!isCurrent(reconciliation?.policyVersion) && !isCurrent(rules?.payrollCalculationPolicyVersion)
    && !events.some((row) => isCurrent(row.payrollPolicyVersion) || row.payrollWeekAllocations?.length)) return ''
  const occurrences = new Set<string>()
  const keys = new Set<string>()
  const weeks = new Map<string, { employee: string; start: string; end: string; eligible: number; weekly: number }>()
  const weekStartDay = rules?.weekStartsOn ?? 0
  for (const row of events) {
    const who = `${row.employeeName} (${row.operationalDate})`
    if (!row.payrollOccurrenceKey) return `${who}: missing shift identifier.`
    if (occurrences.has(row.payrollOccurrenceKey)) return `${who}: duplicate shift.`
    occurrences.add(row.payrollOccurrenceKey)
    const allocations = row.payrollWeekAllocations
    if (!allocations?.length) {
      if (!row.paidMinutes && !row.lastClockOut) continue
      return `${who}: missing payroll-week allocation.`
    }
    for (const allocation of allocations) {
      if (row.overtimeEvidenceVerified !== true || allocation.overtimeEvidenceVerified !== true) {
        return `${who}: unverified overtime allocation.`
      }
      const { allocationKey, weekStartsOn: start, weekEndsOn: end, paidMinutes, overtimeMinutes } = allocation
      if (keys.has(allocationKey)) return `${who}: duplicate payroll-week allocation.`
      keys.add(allocationKey)
      if (allocationKey !== `${row.payrollOccurrenceKey}|${start}`
        || dayOfWeek(start) !== weekStartDay || shiftDateKey(start, 6) !== end
        || end < review.fromDate || start > review.throughDate) {
        return `${who}: allocation does not match this shift and payroll week.`
      }
      if (!hasOvertimeDetail(allocation)) return `${who}: missing overtime breakdown.`
      if (allocation.regularMinutes + overtimeMinutes !== paidMinutes
        || reasonFields.reduce((sum, field) => sum + allocation[field]!, 0) !== overtimeMinutes) {
        return `${who}: overtime reasons do not reconcile with the paid minutes.`
      }
      if (allocation.regularCategoryMinutes !== (row.payrollCategory === 'regular' ? paidMinutes : 0)
        || allocation.epMinutes !== (row.payrollCategory === 'ep' ? paidMinutes : 0)
        || allocation.truepMinutes !== (row.payrollCategory === 'truep' ? paidMinutes : 0)
        || allocation.unclassifiedCategoryMinutes > 0 || row.payrollCategoryResolved === false) {
        return `${who}: payroll category does not match allocated minutes.`
      }
      const key = row.employeeId + '|' + start
      const week = weeks.get(key) ?? { employee: row.employeeName, start, end, eligible: 0, weekly: 0 }
      week.eligible += paidMinutes - allocation.dailyOvertimeMinutes! - allocation.consecutiveOvertimeMinutes!
      week.weekly += allocation.weeklyOvertimeMinutes!
      weeks.set(key, week)
    }
    if (minutesFields.some((field) => allocations.reduce((sum, allocation) => sum + allocation[field], 0) !== row[field])) {
      return `${who}: payroll-week allocations do not match the selected period.`
    }
    if (reasonFields.some((field) => row[field] !== undefined
      && allocations.reduce((sum, allocation) => sum + allocation[field]!, 0) !== row[field])) {
      return `${who}: shift and payroll-week overtime reasons do not match.`
    }
  }
  // For a partial week, earlier worked minutes may be outside the requested period.
  // Do not recompute that threshold using just the visible rows.
  if (rules && rules.overtimeWeekStartsOn === weekStartDay && rules.overtimeTimeZone === rules.timeZone
    && rules.overtimeWeekStartTime === rules.payrollWeekStartTime) {
    for (const week of weeks.values()) {
      if (week.start < review.fromDate || week.end > review.throughDate) continue
      if (week.weekly !== Math.max(0, week.eligible - rules.weeklyOvertimeMinutes)) {
        return `${week.employee}: weekly overtime does not match the full week starting ${week.start}.`
      }
    }
  }
  if (!reconciliation?.overtimeEvidenceVerified) return 'Overtime evidence has not been verified.'
  const totalsMatch = (['regularMinutes', 'overtimeMinutes', 'paidMinutes'] as const).every((field) =>
    review.rows.reduce((sum, row) => sum + row[field], 0) === reconciliation[field])
  if (!totalsMatch || reconciliation.rowCount !== review.rows.length
    || reconciliation.uniqueOccurrenceCount !== review.rows.length || reconciliation.duplicateOccurrenceCount
    || reconciliation.unresolvedAssignmentCount || !reconciliation.regularPlusOvertimeMatchesPaid
    || !reconciliation.payrollWeekAllocationsMatchPaid || !reconciliation.payrollWeekAllocationsReadyForLock
    || reconciliation.payrollWeekAllocationCount !== keys.size
    || reconciliation.payrollWeekAllocationOvertimeMinutes !== events.reduce((sum, row) => sum + row.overtimeMinutes, 0)
    || reconciliation.payrollWeekAllocationPaidMinutes !== events.reduce((sum, row) => sum + row.paidMinutes, 0)
    || reconciliation.payrollWeekAllocationRegularMinutes !== events.reduce((sum, row) => sum + row.regularMinutes, 0)) {
    return 'The payroll review and verified allocation totals do not match.'
  }
  return ''
}
