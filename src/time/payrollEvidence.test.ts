import { describe, expect, it, vi } from 'vitest'
import { parseTimekeepingReview } from '../data/timekeeping'
import { payrollEvidenceIssue } from './payrollEvidence'

function sampleReview() {
  return parseTimekeepingReview({
    serverTimestamp: '2026-12-24T19:00:00Z', operationalTimeZone: 'America/Denver',
    fromDate: '2026-12-13', throughDate: '2026-12-26', pendingCorrections: [],
    summary: {
      rowCount: 1, readyCount: 1, exceptionCount: 0, pendingCorrectionCount: 0,
      grossMinutes: 480, paidMinutes: 480, regularMinutes: 480, overtimeMinutes: 0,
    },
    rows: [{
      employeeId: '73000000-0000-4000-8000-000000000099', employeeName: 'Test McTester',
      username: 'tmctester', role: 'guard', employmentType: 'hourly',
      shiftId: null, siteName: 'Site T', siteCode: 'T', locationName: 'Site T', postName: null, eventName: null,
      operationalDate: '2026-12-20', scheduledStartsAt: null, scheduledEndsAt: null, timeZone: 'America/Denver',
      firstClockIn: '2026-12-20T15:00:00Z', lastClockOut: '2026-12-20T23:00:00Z',
      eventCount: 2, requiresArmed: false, isOvertime: false, payrollReady: true, exceptionCodes: [],
      grossMinutes: 480, breakMinutes: 0, paidMinutes: 480, regularMinutes: 480, overtimeMinutes: 0,
      payrollCategory: 'regular', overtimeEvidenceVerified: true, payrollOccurrenceKey: 'shift:test',
      payrollWeekAllocations: [{
        allocationKey: 'shift:test|2026-12-20', weekStartsOn: '2026-12-20', weekEndsOn: '2026-12-26',
        grossMinutes: 480, breakMinutes: 0, unpaidGapMinutes: 0, paidMinutes: 480, regularMinutes: 480, overtimeMinutes: 0,
        dailyOvertimeMinutes: 0, consecutiveOvertimeMinutes: 0, weeklyOvertimeMinutes: 0, overtimeEvidenceVerified: true,
        regularCategoryMinutes: 480, epMinutes: 0, truepMinutes: 0, unclassifiedCategoryMinutes: 0,
      }],
    }],
    reconciliation: {
      policyVersion: 'payroll-batch-v2', configurationVersion: 2, passed: true, overtimeEvidenceVerified: true,
      rowCount: 1, uniqueOccurrenceCount: 1, duplicateOccurrenceCount: 0, unresolvedAssignmentCount: 0,
      regularPlusOvertimeMatchesPaid: true, regularMinutes: 480, paidMinutes: 480, overtimeMinutes: 0,
      payrollWeekAllocationCount: 1, payrollWeekAllocationsMatchPaid: true, payrollWeekAllocationsReadyForLock: true,
      payrollWeekAllocationPaidMinutes: 480, payrollWeekAllocationRegularMinutes: 480, payrollWeekAllocationOvertimeMinutes: 0,
    },
  })
}

describe('Payroll evidence diagnostics', () => {
  it('does not mistake an open timecard with no allocated time for a totals mismatch', () => {
    const review = sampleReview()
    expect(payrollEvidenceIssue(review)).toBe('')
    review.rows.push({
      ...review.rows[0], payrollOccurrenceKey: 'shift:open', payrollWeekAllocations: [],
      operationalDate: '2026-12-24', firstClockIn: '2026-12-24T17:00:00Z', lastClockOut: null,
      eventCount: 1, grossMinutes: 0, paidMinutes: 0, regularMinutes: 0, payrollReady: false,
    })
    Object.assign(review.reconciliation!, {
      rowCount: 2, uniqueOccurrenceCount: 2,
      payrollWeekAllocationsReadyForLock: false, payrollWeekAllocationBlockedRowCount: 1,
    })
    expect(payrollEvidenceIssue(review)).toContain('not ready to lock: 1 timecard')
    expect(payrollEvidenceIssue(review, { deferReadiness: true })).toBe('')
    review.reconciliation!.payrollWeekAllocationRegularMinutes = 450
    expect(payrollEvidenceIssue(review, { deferReadiness: true })).toContain('480 min on timecards, 450 min in weekly allocations')
  })

  it('compares salary defaults only with the complete review, not the hours allocated from punches', () => {
    const review = sampleReview()
    review.rows.push({ ...review.rows[0], rowKind: 'salary_default', employmentType: 'salary', payrollWeekAllocations: [] })
    Object.assign(review.reconciliation!, { rowCount: 2, uniqueOccurrenceCount: 2, paidMinutes: 960, regularMinutes: 960 })
    expect(payrollEvidenceIssue(review)).toBe('')
    review.reconciliation!.paidMinutes = 959
    review.reconciliation!.payrollWeekAllocationOvertimeMinutes = 1
    const onRowIssue = vi.fn()
    const issue = payrollEvidenceIssue(review, { onRowIssue })
    expect(issue).toContain('Paid totals do not match: 960 min in review, 959 min in reconciliation.')
    expect(issue).toContain('Overtime totals do not match: 0 min on timecards, 1 min in weekly allocations.')
    expect(onRowIssue).not.toHaveBeenCalled()
  })

  it('reports counts, duplicates and missing assignments rather than claiming a minute error', () => {
    const review = sampleReview()
    Object.assign(review.reconciliation!, {
      rowCount: 3, uniqueOccurrenceCount: 2, duplicateOccurrenceCount: 1,
      unresolvedAssignmentCount: 2, payrollWeekAllocationCount: 0,
    })
    const issue = payrollEvidenceIssue(review)
    expect(issue).toContain('1 duplicate payroll record.')
    expect(issue).toContain('2 unresolved payroll week assignments.')
    expect(issue).toContain('1 in review, 3 reported, 2 unique.')
    expect(issue).toContain('Weekly allocations: 1 in review, 0 in reconciliation.')
    expect(issue).not.toContain('totals do not match')
  })

  it.each([
    [{ payrollWeekAllocationsReadyForLock: undefined }, 'readiness has not been verified'],
    [{ payrollWeekAllocationBlockedRowCount: 1 }, 'readiness conflicts'],
    [{ payrollWeekAllocationsMatchPaid: undefined }, 'verification is missing'],
    [{ payrollWeekAllocationsMatchPaid: false }, 'failed the paid minutes check'],
    [{ payrollWeekAllocationPaidMinutes: undefined }, 'Paid minutes missing'],
    [{ regularPlusOvertimeMatchesPaid: false }, 'do not add up'],
    [{ overtimeEvidenceVerified: false }, 'not been verified'],
  ] as const)('never defers missing or inconsistent verification: %j', (fields, message) => {
    const review = sampleReview()
    Object.assign(review.reconciliation!, fields)
    expect(payrollEvidenceIssue(review, { deferReadiness: true })).toContain(message)
  })

  it('points to each exact offending row, even for two shifts by the same employee on one day', () => {
    const review = sampleReview()
    const first = review.rows[0]
    first.paidMinutes = 470
    const second = { ...first, payrollOccurrenceKey: 'shift:second', payrollWeekAllocations: [] }
    review.rows.push(second)
    const onRowIssue = vi.fn()
    const issue = payrollEvidenceIssue(review, { onRowIssue })
    expect(issue).toContain('Test McTester (12/20/2026)')
    expect(onRowIssue).toHaveBeenCalledTimes(2)
    expect(onRowIssue).toHaveBeenNthCalledWith(1, first, expect.stringContaining('470 paid min on the timecard, 480 min allocated'))
    expect(onRowIssue).toHaveBeenNthCalledWith(2, second, 'missing payroll-week allocation.')
  })
})
