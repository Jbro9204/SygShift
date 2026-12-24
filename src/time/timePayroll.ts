import {
  payrollCategoryAllocation,
  payrollCategoryLabel,
  type TimekeepingReview,
  type TimekeepingReviewRow,
} from '../data/timekeeping'
import { hasPunchConflict, payrollEvidenceIssue } from './payrollEvidence'

export const ACTIVE_CLOCK_IN_REVIEW_LIMIT_HOURS = 14
export const SCHEDULED_CLOCK_OUT_GRACE_HOURS = 2

const punchConflictLabels = {
  duplicate_clock_in: 'Duplicate clock-in',
  duplicate_clock_out: 'Duplicate clock-out',
  overlap: 'Possible overlap',
  invalid_sequence: 'Invalid punch sequence',
}

export const punchConflictGuidance = 'Verify the actual times and shift links across schedule revisions. Correct or void the wrong punch. Closing an attendance alert does not correct a timecard.'

export function punchConflictLabel(row: TimekeepingReviewRow): string {
  return row.punchConflictReasons?.filter((reason) => reason !== 'invalid_sequence')
    .map((reason) => punchConflictLabels[reason]).join(' · ') || punchConflictLabels.invalid_sequence
}

// A resolved attendance alert or stale ready flag cannot clear a hard punch finding.
function retainPunchConflict(row: TimekeepingReviewRow): TimekeepingReviewRow {
  if (!hasPunchConflict(row)) return row
  return {
    ...row,
    payrollReady: false,
    reviewStatus: 'unresolved',
    exceptionCodes: row.exceptionCodes.includes('invalid_sequence') ? row.exceptionCodes : [...row.exceptionCodes, 'invalid_sequence'],
  }
}

export function isWorkedTimeRow(row: TimekeepingReviewRow): boolean {
  return row.rowKind === 'time_event' && row.employmentType !== 'salary'
}

export function isExportableWorkedTimeRow(row: TimekeepingReviewRow): boolean {
  return isWorkedTimeRow(row)
    && Boolean(row.firstClockIn)
    && Boolean(row.lastClockOut)
    && row.payrollReady
    && !hasPunchConflict(row)
    && row.exceptionCodes.length === 0
    && !row.mixedWorkTypes
    && !row.mixedPayrollCategories
    && row.paidMinutes > 0
}

export function openShiftReviewAt(row: TimekeepingReviewRow): number {
  const startedAt = Date.parse(row.firstClockIn ?? '')
  const scheduledEnd = row.scheduledEndsAt ? Date.parse(row.scheduledEndsAt) : Number.NaN
  const hardLimitUntil = startedAt + ACTIVE_CLOCK_IN_REVIEW_LIMIT_HOURS * 60 * 60 * 1000
  const scheduledGraceUntil = Number.isNaN(scheduledEnd)
    ? Number.NaN
    : scheduledEnd + SCHEDULED_CLOCK_OUT_GRACE_HOURS * 60 * 60 * 1000
  return Number.isNaN(scheduledGraceUntil)
    ? hardLimitUntil
    : Math.max(hardLimitUntil, scheduledGraceUntil)
}

function isCurrentOpenShift(row: TimekeepingReviewRow, now: Date): boolean {
  if (row.rowKind !== 'time_event' || !row.firstClockIn || row.lastClockOut) return false
  if (hasPunchConflict(row) || row.mixedPayrollCategories || row.mixedWorkTypes || row.payrollCategoryResolved === false) return false
  if (row.exceptionCodes.some((code) => code !== 'missing_clock_out' && code !== 'zero_paid_minutes')) return false
  return Date.parse(row.firstClockIn) <= now.getTime() && now.getTime() < openShiftReviewAt(row)
}

export function isActiveInProgressTimeRow(row: TimekeepingReviewRow, now = new Date()): boolean {
  return isWorkedTimeRow(row) && isCurrentOpenShift(row, now)
}

export function isPayrollRowReady(row: TimekeepingReviewRow): boolean {
  return row.payrollReady && row.exceptionCodes.length === 0 && !row.mixedPayrollCategories
    && !row.mixedWorkTypes && row.payrollCategoryResolved !== false && !hasPunchConflict(row)
}

export function workedTimeRows(rows: TimekeepingReviewRow[]): TimekeepingReviewRow[] {
  return rows.filter(isWorkedTimeRow)
}

export function exportableWorkedTimeRows(rows: TimekeepingReviewRow[]): TimekeepingReviewRow[] {
  return rows.filter(isExportableWorkedTimeRow)
}

function sumRows(rows: TimekeepingReviewRow[], field: 'breakMinutes' | 'grossMinutes' | 'overtimeMinutes' | 'paidMinutes' | 'regularMinutes'): number {
  return rows.reduce((total, row) => total + row[field], 0)
}

export function workedTimePayrollReview(review: TimekeepingReview | undefined): TimekeepingReview | undefined {
  if (!review) return undefined
  const serverNow = new Date(review.serverTimestamp)
  const rows = workedTimeRows(review.rows)
    .filter((row) => !isActiveInProgressTimeRow(row, serverNow))
    .map(retainPunchConflict)
    .map((row) => row.payrollCategory || row.payrollCategoryResolved === false ? row : {
      ...row,
      payrollCategory: 'regular' as const,
      payrollCategoryLabel: payrollCategoryLabel('regular'),
    })
  const readyCount = rows.filter(isPayrollRowReady).length
  const categoryTotals = rows.reduce((totals, row) => {
    const allocation = payrollCategoryAllocation(row)
    totals.regularCategoryMinutes += allocation.regularCategoryMinutes
    totals.epMinutes += allocation.epMinutes
    totals.truepMinutes += allocation.truepMinutes
    totals.unclassifiedCategoryMinutes += allocation.unclassifiedCategoryMinutes
    return totals
  }, {
    epMinutes: 0,
    regularCategoryMinutes: 0,
    truepMinutes: 0,
    unclassifiedCategoryMinutes: 0,
  })

  return {
    ...review,
    rows,
    summary: {
      exceptionCount: rows.length - readyCount,
      grossMinutes: sumRows(rows, 'grossMinutes'),
      overtimeMinutes: sumRows(rows, 'overtimeMinutes'),
      paidMinutes: sumRows(rows, 'paidMinutes'),
      pendingCorrectionCount: review.pendingCorrections.length,
      readyCount,
      ...categoryTotals,
      regularMinutes: sumRows(rows, 'regularMinutes'),
      rowCount: rows.length,
      salaryDefaultMinutes: 0,
      timeOffMinutes: 0,
    },
  }
}

function serverReconciliationIssue(workedReview: TimekeepingReview) {
  if (workedReview.reconciliation && !workedReview.reconciliation.passed) {
    const issues: string[] = []
    if (workedReview.reconciliation.overtimeEvidenceVerified === false) {
      issues.push('overtime evidence has not been verified')
    }
    if (workedReview.reconciliation.payrollWeekAllocationsMatchPaid === false) {
      issues.push('payroll-week allocation minutes do not reconcile to the selected-range paid minutes')
    }
    if (workedReview.reconciliation.categoryMinutesMatchPaid === false) {
      issues.push('Regular, EP, TRUEP, and legacy-unclassified minutes do not equal paid minutes')
    }
    if ((workedReview.reconciliation.unclassifiedCategoryMinutes ?? 0) > 0) {
      issues.push(`${workedReview.reconciliation.unclassifiedCategoryMinutes} paid minute${workedReview.reconciliation.unclassifiedCategoryMinutes === 1 ? '' : 's'} still need a Regular, EP, or TRUEP classification`)
    }
    if (!workedReview.reconciliation.regularPlusOvertimeMatchesPaid) {
      issues.push('non-overtime plus overtime minutes do not equal paid minutes')
    }
    if (workedReview.reconciliation.duplicateOccurrenceCount > 0) {
      issues.push(`${workedReview.reconciliation.duplicateOccurrenceCount} duplicate worked-time occurrence${workedReview.reconciliation.duplicateOccurrenceCount === 1 ? '' : 's'}`)
    }
    if (workedReview.reconciliation.unresolvedAssignmentCount > 0) {
      issues.push(`${workedReview.reconciliation.unresolvedAssignmentCount} unresolved payroll week assignment${workedReview.reconciliation.unresolvedAssignmentCount === 1 ? '' : 's'}`)
    }
    return issues.length > 0
      ? `Payroll reconciliation failed: ${issues.join('; ')}. Resolve these issues before locking payroll.`
      : 'Payroll reconciliation failed. Refresh the review and resolve its reconciliation issues before locking payroll.'
  }
  return ''
}

// The queue and every lock control must use the same snapshot. Never drop open
// timecards from reconciliation, even though they are not completed hours.
export function payrollReviewStatus(source: TimekeepingReview) {
  const now = new Date(source.serverTimestamp)
  const review = workedTimePayrollReview(source)!
  const evidenceByRow = new Map<TimekeepingReviewRow, string>()
  const allocation = source.reconciliation
  const events = source.rows.filter(row => row.rowKind === 'time_event')
  const unready = events.filter(row => !row.payrollReady)
  const readinessHold = allocation?.payrollWeekAllocationsReadyForLock === false
  const identifiedHold = readinessHold && unready.length > 0
    && (allocation.payrollWeekAllocationBlockedRowCount === undefined
      || allocation.payrollWeekAllocationBlockedRowCount === unready.length)
  const issue = payrollEvidenceIssue(source, {
    deferReadiness: identifiedHold,
    onRowIssue: (row, reason) => evidenceByRow.set(row, reason),
  })
  const inProgress: TimekeepingReviewRow[] = []
  const blockers: TimekeepingReviewRow[] = []
  for (const row of events) {
    // Salary defaults are not punch corrections. Include a salary time event
    // only when the server counts it against allocation readiness.
    if (!isWorkedTimeRow(row) && !(readinessHold && !row.payrollReady) && !evidenceByRow.has(row)) continue
    if (isCurrentOpenShift(row, now) && !evidenceByRow.has(row)) inProgress.push(row)
    else if (!isPayrollRowReady(row) || evidenceByRow.has(row)) blockers.push(row)
  }
  const serverIssue = serverReconciliationIssue(source)
  const evidenceIssue = issue && !evidenceByRow.size ? issue : ''
  const reconciliationIssue = [serverIssue, evidenceIssue].filter(Boolean).join(' ')
  const pending = review.pendingCorrections.length
  const waitingOnly = inProgress.length > 0 && !blockers.length && !pending && !reconciliationIssue
  function lockReason() {
    if (blockers.some(hasPunchConflict)) return 'Correct invalid punch sequences before locking payroll. Closing an attendance alert does not correct a timecard.'
    if (pending) return 'Resolve every pending correction request first.'
    if (blockers.some(row => row.mixedWorkTypes)) return 'Resolve every row with conflicting worked-time and training classifications before locking payroll.'
    if (blockers.some(row => row.mixedPayrollCategories)) return 'Resolve every row with conflicting Regular, EP, or TRUEP payroll categories before locking payroll.'
    if (serverIssue) return serverIssue
    if (issue) return `Payroll reconciliation failed: ${issue} Refresh the review and verify the source timecards before locking payroll.`
    if (blockers.length) return 'Fix every worked-time row marked Needs review before locking payroll.'
    if (inProgress.length) return `${inProgress.length} shift${inProgress.length === 1 ? ' is' : 's are'} still in progress. Refresh the review after clock-out before locking payroll.`
    if (!review.summary.rowCount) return 'There are no SygShift clock-in/out time records in this range yet.'
    if (review.summary.readyCount !== review.summary.rowCount || readinessHold) return 'Every worked-time row must be marked Ready before payroll can be locked.'
    return ''
  }
  return { review, inProgress, blockers, waitingOnly, evidenceByRow, reconciliationIssue, lockBlockedReason: lockReason() }
}

export function payrollLockBlocker(review: TimekeepingReview | undefined): string {
  return review ? payrollReviewStatus(review).lockBlockedReason : 'Load the payroll review before locking an export.'
}

export function payrollExportFileName(fromDate: string, throughDate: string, kind = 'preview'): string {
  return `sygshift-payroll-${kind}-${fromDate}-to-${throughDate}.xlsx`
}

export function payrollReadinessPercent(review: TimekeepingReview | undefined): number | null {
  const workedReview = workedTimePayrollReview(review)
  if (!workedReview || workedReview.summary.rowCount === 0) return null
  return Math.round((workedReview.summary.readyCount / workedReview.summary.rowCount) * 100)
}
