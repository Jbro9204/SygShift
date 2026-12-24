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

// Operational dates are calendar keys. Do not shift them to the viewer's time zone.
function payrollDate(value: string) {
  return value.replace(/^(\d{4})-(\d{2})-(\d{2})$/, '$2/$3/$1')
}

type EvidenceOptions = {
  // The queue can explain open shifts separately. Never defer unknown evidence or an actual discrepancy.
  deferReadiness?: boolean
  onRowIssue?: (row: TimekeepingReviewRow, reason: string) => void
}

// Check the raw review, not its worked-only projection: reconciliation includes salary
// defaults, whereas allocation totals cover time events only.
export function payrollEvidenceIssue(review: TimekeepingReview, options: EvidenceOptions = {}): string {
  const { payrollRules: rules, reconciliation } = review
  const events = review.rows.filter((row) => row.rowKind === 'time_event')
  const isCurrent = (policy?: string) => Boolean(policy && policy !== 'historical' && policy !== 'payroll-batch-v1')
  if (!isCurrent(reconciliation?.policyVersion) && !isCurrent(rules?.payrollCalculationPolicyVersion)
    && !events.some((row) => isCurrent(row.payrollPolicyVersion) || row.payrollWeekAllocations?.length)) return ''
  const occurrences = new Set<string>()
  const keys = new Set<string>()
  const weeks = new Map<string, { employee: string; start: string; end: string; eligible: number; weekly: number }>()
  const weekStartDay = rules?.weekStartsOn ?? 0
  function checkRow(row: TimekeepingReviewRow): string {
    if (!row.payrollOccurrenceKey) return 'missing shift identifier.'
    if (occurrences.has(row.payrollOccurrenceKey)) return 'duplicate shift.'
    occurrences.add(row.payrollOccurrenceKey)
    const allocations = row.payrollWeekAllocations
    if (!allocations?.length) {
      if (!row.paidMinutes && !row.lastClockOut) return ''
      return 'missing payroll-week allocation.'
    }
    for (const allocation of allocations) {
      if (row.overtimeEvidenceVerified !== true || allocation.overtimeEvidenceVerified !== true) {
        return 'unverified overtime allocation.'
      }
      const { allocationKey, weekStartsOn: start, weekEndsOn: end, paidMinutes, overtimeMinutes } = allocation
      if (keys.has(allocationKey)) return 'duplicate payroll-week allocation.'
      keys.add(allocationKey)
      if (allocationKey !== `${row.payrollOccurrenceKey}|${start}`
        || dayOfWeek(start) !== weekStartDay || shiftDateKey(start, 6) !== end
        || end < review.fromDate || start > review.throughDate) {
        return 'allocation does not match this shift and payroll week.'
      }
      if (!hasOvertimeDetail(allocation)) return 'missing overtime breakdown.'
      if (allocation.regularMinutes + overtimeMinutes !== paidMinutes
        || reasonFields.reduce((sum, field) => sum + allocation[field]!, 0) !== overtimeMinutes) {
        return 'overtime reasons do not reconcile with the paid minutes.'
      }
      if (allocation.regularCategoryMinutes !== (row.payrollCategory === 'regular' ? paidMinutes : 0)
        || allocation.epMinutes !== (row.payrollCategory === 'ep' ? paidMinutes : 0)
        || allocation.truepMinutes !== (row.payrollCategory === 'truep' ? paidMinutes : 0)
        || allocation.unclassifiedCategoryMinutes > 0 || row.payrollCategoryResolved === false) {
        return 'payroll category does not match allocated minutes.'
      }
      const key = row.employeeId + '|' + start
      const week = weeks.get(key) ?? { employee: row.employeeName, start, end, eligible: 0, weekly: 0 }
      week.eligible += paidMinutes - allocation.dailyOvertimeMinutes! - allocation.consecutiveOvertimeMinutes!
      week.weekly += allocation.weeklyOvertimeMinutes!
      weeks.set(key, week)
    }
    for (const field of minutesFields) {
      const allocated = allocations.reduce((sum, allocation) => sum + allocation[field], 0)
      if (allocated !== row[field]) {
        const label = field.replace('Minutes', '').replace('unpaidGap', 'unpaid gap')
        return `payroll-week allocations do not match the selected period: ${row[field]} ${label} min on the timecard, ${allocated} min allocated.`
      }
    }
    if (reasonFields.some((field) => row[field] !== undefined
      && allocations.reduce((sum, allocation) => sum + allocation[field]!, 0) !== row[field])) {
      return 'shift and payroll-week overtime reasons do not match.'
    }
    return ''
  }
  let firstRowIssue = ''
  for (const row of events) {
    const reason = checkRow(row)
    if (!reason) continue
    options.onRowIssue?.(row, reason)
    if (!firstRowIssue) firstRowIssue = `${row.employeeName} (${payrollDate(row.operationalDate)}): ${reason}`
  }
  if (firstRowIssue) return firstRowIssue
  // For a partial week, earlier worked minutes may be outside the requested period.
  // Do not recompute that threshold using just the visible rows.
  if (rules && rules.overtimeWeekStartsOn === weekStartDay && rules.overtimeTimeZone === rules.timeZone
    && rules.overtimeWeekStartTime === rules.payrollWeekStartTime) {
    for (const week of weeks.values()) {
      if (week.start < review.fromDate || week.end > review.throughDate) continue
      const expected = Math.max(0, week.eligible - rules.weeklyOvertimeMinutes)
      if (week.weekly !== expected) {
        return `${week.employee}: weekly overtime does not match the full week starting ${payrollDate(week.start)}: ${expected} min expected, ${week.weekly} min allocated.`
      }
    }
  }
  if (!reconciliation?.overtimeEvidenceVerified) return 'Overtime evidence has not been verified.'
  const issues: string[] = []
  const { rowCount, uniqueOccurrenceCount, duplicateOccurrenceCount, unresolvedAssignmentCount,
    payrollWeekAllocationCount, payrollWeekAllocationsReadyForLock, payrollWeekAllocationBlockedRowCount } = reconciliation
  if (duplicateOccurrenceCount) issues.push(`${duplicateOccurrenceCount} duplicate payroll record${duplicateOccurrenceCount === 1 ? '' : 's'}.`)
  if (unresolvedAssignmentCount) issues.push(`${unresolvedAssignmentCount} unresolved payroll week assignment${unresolvedAssignmentCount === 1 ? '' : 's'}.`)
  if (rowCount !== review.rows.length || uniqueOccurrenceCount !== review.rows.length) {
    issues.push(`Row counts do not match: ${review.rows.length} in review, ${rowCount} reported, ${uniqueOccurrenceCount} unique.`)
  }
  if (payrollWeekAllocationCount !== keys.size) {
    issues.push(`Weekly allocations: ${keys.size} in review, ${payrollWeekAllocationCount ?? 'count not provided'} in reconciliation.`)
  }
  for (const [label, field, allocationField] of [
    ['Paid', 'paidMinutes', 'payrollWeekAllocationPaidMinutes'],
    ['Regular', 'regularMinutes', 'payrollWeekAllocationRegularMinutes'],
    ['Overtime', 'overtimeMinutes', 'payrollWeekAllocationOvertimeMinutes'],
  ] as const) {
    const reviewed = review.rows.reduce((sum, row) => sum + row[field], 0)
    const worked = events.reduce((sum, row) => sum + row[field], 0)
    const allocated = reconciliation[allocationField]
    if (reviewed !== reconciliation[field]) {
      issues.push(`${label} totals do not match: ${reviewed} min in review, ${reconciliation[field]} min in reconciliation.`)
    }
    if (allocated === undefined) {
      issues.push(`${label} minutes missing from weekly allocation totals.`)
    } else if (worked !== allocated) {
      issues.push(`${label} totals do not match: ${worked} min on timecards, ${allocated} min in weekly allocations.`)
    }
  }
  if (!reconciliation.regularPlusOvertimeMatchesPaid) issues.push('Regular and overtime minutes do not add up to paid minutes.')
  if (reconciliation.payrollWeekAllocationsMatchPaid === false) issues.push('Weekly allocations failed the paid minutes check.')
  if (reconciliation.payrollWeekAllocationsMatchPaid == null) issues.push('Weekly allocation verification is missing.')
  if (issues.length) return issues.join(' ')

  // A shift in progress can prevent a lock with perfectly balanced minute totals.
  if (payrollWeekAllocationsReadyForLock == null) return 'Weekly allocation readiness has not been verified.'
  if (payrollWeekAllocationsReadyForLock && payrollWeekAllocationBlockedRowCount) {
    return 'Weekly allocation readiness conflicts with the blocked timecard count.'
  }
  if (!payrollWeekAllocationsReadyForLock && !options.deferReadiness) {
    return payrollWeekAllocationBlockedRowCount
      ? `Payroll allocations not ready to lock: ${payrollWeekAllocationBlockedRowCount} timecard${payrollWeekAllocationBlockedRowCount === 1 ? '' : 's'} still open or awaiting review.`
      : 'Payroll allocations are not ready to lock.'
  }
  return ''
}
