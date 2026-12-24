import type {
  LiveTimeRoster,
  LiveTimeRosterRow,
  PayrollExportBatch,
  PayrollRules,
  TimekeepingDashboard,
  TimekeepingReview,
  TimekeepingReviewRow,
} from '../data/timekeeping'
import { activeTimeState } from '../data/timekeeping'
import type { SessionContext } from '../data/auth'
import type { TimeOperationsWorkspace } from '../data/timeOperations'
import { DEFAULT_TIME_RULES, TIME_RISK_THRESHOLDS, currentPayrollPeriod, type TimePeriod } from './timeRules'
import { ACTIVE_CLOCK_IN_REVIEW_LIMIT_HOURS, payrollReviewStatus } from './timePayroll'
import { payrollAllocatedPaidMinutesForWeek, payrollOccurrenceMinutes, payrollWeekAllocationsForRow } from './payrollAllocations'
import { payrollWeekStartForDate, shiftDateKey } from './payrollBoundary'
export { canExportPayroll, canViewTeamTime } from './timePermissions'

export type TimeCommandRoleMode = 'employee' | 'salary' | 'operations' | 'admin'

export interface TimeCommandCenterModel {
  clockedIn: {
    atScheduledLocation: number
    atUnexpectedLocation: number
    count: number
    longShiftCount: number
  }
  exceptions: {
    adminAction: number
    awaitingEmployeeOrSupervisor: number
    highPriority: number
    total: number
  }
  missingPunches: {
    correctionsAwaitingReview: number
    incompleteShifts: number
    missingReviewRows: number
    liveMissingClockIns: Array<{
      employeeName: string
      id: string
      location: string
      scheduledStartAt: string
    }>
    missingClockIns: number
    missingClockOuts: number
  }
  overtimeRisk: {
    alreadyInOvertime: number
    approachingDaily: number
    approachingWeekly: number
    projected: null
  }
  payrollReadiness: {
    awaitingApproval: number
    blocked: number
    onHold: boolean
    waitingOnly: boolean
    inProgress: number
    percent: number | null
    ready: number
    total: number
    unresolvedExceptions: number
  }
  period: TimePeriod
  roleMode: TimeCommandRoleMode
  self: {
    clockState: ReturnType<typeof activeTimeState>
    displayName: string
    employmentType: string
    pendingCorrections: number
    todayPaidMinutes: number
    payPeriodPaidMinutes: number
    weeklyPaidMinutes: number
  }
}

export function commandRoleMode(session: SessionContext | null | undefined, dashboard: TimekeepingDashboard | null | undefined): TimeCommandRoleMode {
  const role = session?.role ?? dashboard?.employee.role
  if (role === 'admin') return 'admin'
  if (role && ['dispatcher', 'scheduler', 'supervisor'].includes(role)) return 'operations'
  if (dashboard?.employee.employmentType === 'salary') return 'salary'
  return 'employee'
}

export function buildTimeCommandCenterModel(input: {
  dashboard: TimekeepingDashboard
  exportHistory?: PayrollExportBatch[]
  liveRoster?: LiveTimeRoster
  payrollRules?: PayrollRules
  payrollPeriod?: TimePeriod
  operationsWorkspace?: TimeOperationsWorkspace
  review?: TimekeepingReview
  session?: SessionContext | null
}): TimeCommandCenterModel {
  const period = input.payrollPeriod ?? currentPayrollPeriod(undefined, input.payrollRules)
  const rows = input.review?.rows ?? []
  const payroll = input.review ? payrollReviewStatus(input.review) : undefined
  const workedReview = payroll?.review
  const latestExport = input.exportHistory?.find((batch) => batch.fromDate === period.fromDate && batch.throughDate === period.throughDate)
  const periodStatus = latestExport ? 'exported' : period.status
  const selfRows = rows.filter((row) => row.employeeId === input.dashboard.employee.id)
  const todayRows = selfRows.filter((row) => row.operationalDate === input.dashboard.operationalDate)

  return {
    clockedIn: summarizeClockedIn(input.liveRoster),
    exceptions: summarizeExceptions(workedReview),
    missingPunches: summarizeMissingPunches(workedReview, input.operationsWorkspace),
    overtimeRisk: summarizeOvertimeRisk(workedReview),
    payrollReadiness: summarizePayrollReadiness(payroll),
    period: {
      ...period,
      status: periodStatus,
    },
    roleMode: commandRoleMode(input.session, input.dashboard),
    self: {
      clockState: activeTimeState(input.dashboard.lastEvent),
      displayName: input.dashboard.employee.displayName,
      employmentType: input.dashboard.employee.employmentType,
      payPeriodPaidMinutes: sumMinutes(selfRows),
      pendingCorrections: input.dashboard.pendingCorrectionCount,
      todayPaidMinutes: todayRows.reduce((sum, row) => sum + payrollOccurrenceMinutes(row).paidMinutes, 0),
      weeklyPaidMinutes: sumWeeklyMinutes(selfRows, input.dashboard.operationalDate, input.review?.payrollRules?.weekStartsOn),
    },
  }
}

function summarizePayrollReadiness(payroll?: ReturnType<typeof payrollReviewStatus>): TimeCommandCenterModel['payrollReadiness'] {
  if (!payroll) {
    return {
      awaitingApproval: 0,
      blocked: 0,
      onHold: false,
      waitingOnly: false,
      inProgress: 0,
      percent: null,
      ready: 0,
      total: 0,
      unresolvedExceptions: 0,
    }
  }

  const { review, inProgress, waitingOnly } = payroll
  const total = review.summary.rowCount
  const onHold = Boolean(payroll.lockBlockedReason) && (total > 0 || !!inProgress.length || !!review.pendingCorrections.length)
    && total === review.summary.readyCount
  return {
    awaitingApproval: review.summary.pendingCorrectionCount,
    blocked: payroll.blockers.length,
    onHold,
    waitingOnly,
    inProgress: inProgress.length,
    percent: total > 0 && !onHold ? Math.round((review.summary.readyCount / total) * 100) : null,
    ready: review.summary.readyCount,
    total,
    unresolvedExceptions: review.summary.exceptionCount,
  }
}

function summarizeExceptions(review?: TimekeepingReview): TimeCommandCenterModel['exceptions'] {
  if (!review) return { adminAction: 0, awaitingEmployeeOrSupervisor: 0, highPriority: 0, total: 0 }
  const uniqueRows = review.rows.filter((row) => row.exceptionCodes.length > 0)
  return {
    adminAction: review.pendingCorrections.length,
    awaitingEmployeeOrSupervisor: uniqueRows.filter((row) => row.exceptionCodes.includes('missing_clock_out') || row.exceptionCodes.includes('missing_clock_in')).length,
    highPriority: uniqueRows.filter((row) => row.exceptionCodes.includes('invalid_sequence') || row.exceptionCodes.includes('missing_clock_out')).length,
    // A pending request is a separate decision, not an additional blocked time row.
    total: review.summary.exceptionCount,
  }
}

function summarizeMissingPunches(
  review?: TimekeepingReview,
  operationsWorkspace?: TimeOperationsWorkspace,
): TimeCommandCenterModel['missingPunches'] {
  const serverNow = operationsWorkspace ? new Date(operationsWorkspace.serverTimestamp).getTime() : Number.NaN
  const missingRows = review?.rows.filter((row) =>
    row.exceptionCodes.includes('missing_clock_in') || row.exceptionCodes.includes('missing_clock_out'),
  ) ?? []
  const liveMissingClockIns = operationsWorkspace?.exceptions
    .filter((exception) => (
      exception.exceptionCode === 'missing_clock_in'
      && exception.status === 'unresolved'
      && serverNow >= new Date(exception.scheduledStartAt).getTime()
      && serverNow < new Date(exception.scheduledEndAt).getTime()
      && !missingRows.some((row) => row.employeeId === exception.employeeId && row.shiftId === exception.shiftId)
    ))
    .map((exception) => ({
      employeeName: exception.employeeName,
      id: exception.id,
      location: exception.location,
      scheduledStartAt: exception.scheduledStartAt,
    })) ?? []

  const reviewMissingClockIns = review ? countRowsWithException(review.rows, 'missing_clock_in') : 0
  const missingClockOuts = review ? countRowsWithException(review.rows, 'missing_clock_out') : 0
  const missingClockIns = reviewMissingClockIns + liveMissingClockIns.length
  return {
    correctionsAwaitingReview: review?.pendingCorrections.length ?? 0,
    incompleteShifts: missingRows.length + liveMissingClockIns.length,
    missingReviewRows: missingRows.length,
    liveMissingClockIns,
    missingClockIns,
    missingClockOuts,
  }
}

function summarizeOvertimeRisk(review?: TimekeepingReview): TimeCommandCenterModel['overtimeRisk'] {
  if (!review) return { alreadyInOvertime: 0, approachingDaily: 0, approachingWeekly: 0, projected: null }
  const weekTotals = new Map<string, number>()
  const dailyTotals = new Map<string, number>()
  const alreadyInOvertime = new Set<string>()
  const weeklyLimit = review.payrollRules?.weeklyOvertimeMinutes ?? DEFAULT_TIME_RULES.weeklyOvertimeMinutes
  const dailyLimit = review.payrollRules?.dailyOvertimeMinutes ?? DEFAULT_TIME_RULES.dailyOvertimeMinutes
  for (const row of review.rows) {
    if (row.overtimeMinutes > 0) alreadyInOvertime.add(row.employeeId)
    const dayKey = `${row.employeeId}:${row.operationalDate}`
    dailyTotals.set(dayKey, (dailyTotals.get(dayKey) ?? 0) + payrollOccurrenceMinutes(row).paidMinutes)
    const start = payrollWeekStartForDate(row.operationalDate, review.payrollRules?.weekStartsOn)
    for (const part of payrollWeekAllocationsForRow(row, { weekStartsOn: start, weekEndsOn: shiftDateKey(start, 6) })) {
      const weekKey = `${row.employeeId}:${part.weekStartsOn}`
      const eligible = part.paidMinutes - (part.dailyOvertimeMinutes ?? 0) - (part.consecutiveOvertimeMinutes ?? 0)
      weekTotals.set(weekKey, (weekTotals.get(weekKey) ?? 0) + eligible)
    }
  }
  return {
    alreadyInOvertime: alreadyInOvertime.size,
    approachingDaily: [...dailyTotals.values()].filter((minutes) => minutes >= TIME_RISK_THRESHOLDS.dailyApproachingOvertimeMinutes && minutes <= dailyLimit).length,
    approachingWeekly: [...weekTotals.values()].filter((minutes) => minutes >= TIME_RISK_THRESHOLDS.weeklyApproachingOvertimeMinutes && minutes <= weeklyLimit).length,
    projected: null,
  }
}

function summarizeClockedIn(liveRoster?: LiveTimeRoster): TimeCommandCenterModel['clockedIn'] {
  if (!liveRoster) return { atScheduledLocation: 0, atUnexpectedLocation: 0, count: 0, longShiftCount: 0 }
  const activeRows = liveRoster.rows
  return {
    atScheduledLocation: activeRows.filter(isAtScheduledLocation).length,
    atUnexpectedLocation: activeRows.filter((row) => !isAtScheduledLocation(row)).length,
    count: liveRoster.totalCount,
    longShiftCount: activeRows.filter((row) => row.elapsedMinutes >= ACTIVE_CLOCK_IN_REVIEW_LIMIT_HOURS * 60).length,
  }
}

function isAtScheduledLocation(row: LiveTimeRosterRow): boolean {
  return Boolean(row.siteCode || row.siteName || row.postName || row.eventName)
}

function countRowsWithException(rows: TimekeepingReviewRow[], exception: TimekeepingReviewRow['exceptionCodes'][number]): number {
  return rows.filter((row) => row.exceptionCodes.includes(exception)).length
}

function sumMinutes(rows: TimekeepingReviewRow[]): number {
  return rows.reduce((total, row) => total + row.paidMinutes, 0)
}

function sumWeeklyMinutes(rows: TimekeepingReviewRow[], operationalDate: string, startDay?: number): number {
  const weekStart = payrollWeekStartForDate(operationalDate, startDay)
  return rows.reduce((sum, row) => {
    if (row.payrollWeekAllocations?.length || row.payrollBatchWeekStartsOn || row.weekStartsOn) {
      return sum + payrollAllocatedPaidMinutesForWeek([row], weekStart)
    }
    return sum + (payrollWeekStartForDate(row.operationalDate, startDay) === weekStart ? row.paidMinutes : 0)
  }, 0)
}
