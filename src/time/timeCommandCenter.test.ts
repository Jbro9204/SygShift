import { describe, expect, it } from 'vitest'
import type { SessionContext } from '../data/auth'
import type { LiveTimeRoster, TimekeepingDashboard, TimekeepingReview } from '../data/timekeeping'
import type { TimeOperationsWorkspace } from '../data/timeOperations'
import { buildTimeCommandCenterModel, canViewTeamTime } from './timeCommandCenter'
import { canResolveTimeExceptions, canUseOwnTimeClock, canViewOwnTime } from './timePermissions'

const dashboard: TimekeepingDashboard = {
  eligibleShifts: [],
  employee: {
    displayName: 'Zach Ward',
    employmentType: 'flex',
    id: '73000000-0000-4000-8000-000000000001',
    role: 'guard',
    timeZone: 'America/Chicago',
    username: 'zward',
  },
  lastEvent: {
    id: '73000000-0000-4000-8000-000000000002',
    kind: 'clock_in',
    recordedAt: '2026-07-30T14:00:00.000Z',
    shiftId: null,
    source: 'web',
    workType: 'post',
  },
  operationalDate: '2026-07-30',
  operationalTimeZone: 'America/Denver',
  pendingCorrectionCount: 1,
  recentEvents: [],
  serverTimestamp: '2026-07-30T16:00:00.000Z',
}

const review: TimekeepingReview = {
  exceptionResolutionHistory: [],
  fromDate: '2026-07-26',
  operationalTimeZone: 'America/Denver',
  payrollRules: {
    crossBoundaryGroupingPolicy: 'scheduled_shift_start',
    dailyOvertimeMinutes: 720,
    defaultBreakMinutes: 30,
    overtimePolicyVersion: 'colorado-daily-weekly-v1',
    overtimeTimeZone: 'America/Denver',
    overtimeWeekStartTime: '00:00:00',
    overtimeWeekStartsOn: 0,
    payDateAnchor: '2026-07-31',
    payFrequency: 'biweekly',
    payrollCalculationPolicyVersion: 'payroll-batch-v1',
    payrollConfigurationVersion: 1,
    payrollPolicyEffectiveFrom: '2026-08-16',
    payrollWeekStartTime: '00:00:00',
    salaryTimeOffReducesDefault: true,
    salaryWeeklyDefaultMinutes: 2400,
    timeZone: 'America/Denver',
    unpaidBreaks: true,
    weeklyOvertimeMinutes: 2400,
    weekStartsOn: 0,
    weekStartsOnLabel: 'Sunday',
  },
  pendingCorrections: [{
    employeeId: dashboard.employee.id,
    employeeName: 'Zach Ward',
    id: '73000000-0000-4000-8000-000000000004',
    kind: 'clock_in',
    reason: 'Forgot to clock in.',
    recordedAt: '2026-07-30T14:00:00.000Z',
    replacementTime: null,
    requestedAt: '2026-07-30T15:00:00.000Z',
    requestedBy: dashboard.employee.id,
    shiftId: null,
    timeEventId: '73000000-0000-4000-8000-000000000002',
    username: 'zward',
    voided: false,
  }],
  rows: [{
    breakMinutes: 30,
    employeeId: dashboard.employee.id,
    employeeName: 'Zach Ward',
    employmentType: 'flex',
    eventCount: 1,
    eventName: null,
    exceptionCodes: ['missing_clock_out'],
    detectedExceptionCodes: ['missing_clock_out'],
    exceptionDetails: [],
    eventTimeline: [],
    firstClockIn: '2026-07-30T14:00:00.000Z',
    grossMinutes: 660,
    isOvertime: false,
    lastClockOut: null,
    locationName: 'Administrative',
    operationalDate: '2026-07-30',
    overtimeMinutes: 0,
    paidMinutes: 630,
    payrollNotes: [],
    payrollOccurrenceKey: 'unscheduled:73000000-0000-4000-8000-000000000001:2026-07-30',
    payrollAssignmentSource: 'unscheduled_actual_punch',
    payrollAssignmentStatus: 'derived',
    payrollAssignmentExplanation: 'Unscheduled work follows the actual clock-in.',
    payrollAssignmentCandidates: [],
    crossesPayrollBoundary: false,
    payrollGroupingPolicy: 'scheduled_shift_start',
    payrollPolicyVersion: 'payroll-batch-v1',
    payrollConfigurationVersion: 1,
    overtimePolicyVersion: 'colorado-daily-weekly-v1',
    manualAdjustment: false,
    payrollReady: false,
    reviewStatus: 'unresolved',
    postName: 'Recruiting and Licensure',
    regularMinutes: 630,
    requiresArmed: false,
    role: 'guard',
    rowKind: 'time_event',
    salaryDefaultMinutes: 0,
    scheduledEndsAt: null,
    scheduledStartsAt: null,
    shiftId: null,
    siteCode: 'ADMIN',
    siteName: 'Administrative',
    timeOffMinutes: 0,
    timeZone: 'America/Denver',
    unpaidGapMinutes: 0,
    unpaidGaps: [],
    username: 'zward',
    weekEndsOn: '2026-08-01',
    weekStartsOn: '2026-07-26',
    workedSegments: [],
    workType: 'post',
    workTypeLabel: 'Post Time',
    payCode: 'POST',
    workTypePaid: true,
    workTypeOvertimeEligible: true,
    workTypeRateSource: 'employee_base_rate',
    mixedWorkTypes: false,
  }],
  serverTimestamp: '2026-07-30T16:00:00.000Z',
  summary: {
    exceptionCount: 1,
    grossMinutes: 660,
    overtimeMinutes: 0,
    paidMinutes: 630,
    pendingCorrectionCount: 1,
    readyCount: 0,
    regularMinutes: 630,
    rowCount: 1,
    salaryDefaultMinutes: 0,
    timeOffMinutes: 0,
  },
  throughDate: '2026-08-08',
}

const liveRoster: LiveTimeRoster = {
  breakCount: 0,
  rows: [{
    assignedSupervisor: null,
    clockedInAt: '2026-07-30T14:00:00.000Z',
    elapsedMinutes: 120,
    employeeId: dashboard.employee.id,
    employeeName: 'Zach Ward',
    employmentType: 'flex',
    eventName: null,
    locationName: 'Administrative',
    postName: null,
    role: 'guard',
    scheduledEndsAt: null,
    siteCode: null,
    siteName: null,
    status: 'working',
    statusSince: '2026-07-30T14:00:00.000Z',
    timeZone: 'America/Denver',
    username: 'zward',
  }],
  serverTimestamp: '2026-07-30T16:00:00.000Z',
  totalCount: 1,
  workingCount: 1,
}

const operationsWorkspace: TimeOperationsWorkspace = {
  adjustmentRequestActions: [],
  adjustmentRequests: [],
  alerts: [],
  callOffReports: [],
  canCreateManualEntry: true,
  canEditManualEntry: true,
  canReportCallOff: true,
  canResolveExceptions: true,
  canReviewAdjustments: true,
  canViewOperations: true,
  employees: [],
  exceptions: [{
    detectedAt: '2026-07-30T14:16:00.000Z',
    employeeId: '73000000-0000-4000-8000-000000000005',
    employeeName: 'Randy Meiddinger',
    exceptionCode: 'missing_clock_in',
    id: '73000000-0000-4000-8000-000000000006',
    location: 'PERA - Armed',
    resolutionMethod: null,
    resolutionNote: null,
    resolvedAt: null,
    resolvedBy: null,
    scheduledEndAt: '2026-07-30T22:00:00.000Z',
    scheduledStartAt: '2026-07-30T14:00:00.000Z',
    severity: 'blocking',
    shiftId: '73000000-0000-4000-8000-000000000007',
    sourceTimeEventId: null,
    status: 'unresolved',
  }],
  manualEntries: [],
  posts: [],
  serverTimestamp: '2026-07-30T16:00:00.000Z',
  shifts: [],
}

describe('time command center model', () => {
  it('directs an active-only pay period to clock-out instead of marking it ready or missing', () => {
    const active = {
      ...review.rows[0], firstClockIn: '2026-07-30T15:00:00.000Z', lastClockOut: null,
      payrollReady: false, exceptionCodes: ['missing_clock_out' as const], paidMinutes: 0,
    }
    const model = buildTimeCommandCenterModel({
      dashboard, review: { ...review, serverTimestamp: '2026-07-30T16:00:00Z', rows: [active], pendingCorrections: [] },
    })
    expect(model.payrollReadiness).toMatchObject({ onHold: true, waitingOnly: true, inProgress: 1, blocked: 0, percent: null })
    expect(model.missingPunches.missingClockOuts).toBe(0)
  })

  it('counts one blocked occurrence once across multiple missing codes, pending requests and a live alert', () => {
    const live = operationsWorkspace.exceptions[0]
    const model = buildTimeCommandCenterModel({
      dashboard,
      operationsWorkspace,
      review: {
        ...review,
        rows: [{
          ...review.rows[0], employeeId: live.employeeId, shiftId: live.shiftId, firstClockIn: null,
          exceptionCodes: ['missing_clock_in', 'missing_clock_out', 'pending_correction'],
        }],
        pendingCorrections: [{ ...review.pendingCorrections[0], employeeId: live.employeeId, shiftId: live.shiftId }],
      },
    })
    expect(model.exceptions.total).toBe(1)
    expect(model.exceptions.adminAction).toBe(1)
    expect(model.missingPunches.incompleteShifts).toBe(1)
    expect(model.missingPunches.missingReviewRows).toBe(1)
    expect(model.missingPunches.liveMissingClockIns).toEqual([])
  })

  it('summarizes real review and live-roster data without depending on historical attendance status', () => {
    const model = buildTimeCommandCenterModel({ dashboard, liveRoster, review })

    expect(model.self.clockState).toBe('working')
    expect(model.clockedIn.count).toBe(1)
    expect(model.clockedIn.atUnexpectedLocation).toBe(1)
    expect(model.missingPunches.missingClockOuts).toBe(0)
    expect(model.payrollReadiness.percent).toBeNull()
    expect(model.overtimeRisk.approachingDaily).toBe(0)
  })

  it('only warns for active clock-ins once they reach the fourteen-hour guardrail', () => {
    const thirteenHourRoster: LiveTimeRoster = {
      ...liveRoster,
      rows: liveRoster.rows.map((row) => ({ ...row, elapsedMinutes: 13 * 60 + 59 })),
    }
    const fourteenHourRoster: LiveTimeRoster = {
      ...liveRoster,
      rows: liveRoster.rows.map((row) => ({ ...row, elapsedMinutes: 14 * 60 })),
    }

    expect(buildTimeCommandCenterModel({ dashboard, liveRoster: thirteenHourRoster, review }).clockedIn.longShiftCount).toBe(0)
    expect(buildTimeCommandCenterModel({ dashboard, liveRoster: fourteenHourRoster, review }).clockedIn.longShiftCount).toBe(1)
  })

  it('does not turn a historical final-day clock-in into a current live employee', () => {
    const historicalReview: TimekeepingReview = {
      ...review,
      rows: review.rows.map((row) => ({
        ...row,
        firstClockIn: '2026-10-18T02:00:59.000Z',
        lastClockOut: '2026-10-18T10:00:05.000Z',
        operationalDate: '2026-10-17',
      })),
    }
    const emptyLiveRoster: LiveTimeRoster = {
      breakCount: 0,
      rows: [],
      serverTimestamp: '2026-10-18T18:00:00.000Z',
      totalCount: 0,
      workingCount: 0,
    }

    expect(buildTimeCommandCenterModel({ dashboard, liveRoster: emptyLiveRoster, review: historicalReview }).clockedIn).toEqual({
      atScheduledLocation: 0,
      atUnexpectedLocation: 0,
      count: 0,
      longShiftCount: 0,
    })
  })

  it('shows an unresolved scheduled no-show while the shift is in progress', () => {
    const model = buildTimeCommandCenterModel({ dashboard, liveRoster, operationsWorkspace, review })

    expect(model.missingPunches.missingClockIns).toBe(1)
    expect(model.missingPunches.incompleteShifts).toBe(1)
    expect(model.missingPunches.liveMissingClockIns).toEqual([{
      employeeName: 'Randy Meiddinger',
      id: '73000000-0000-4000-8000-000000000006',
      location: 'PERA - Armed',
      scheduledStartAt: '2026-07-30T14:00:00.000Z',
    }])
  })

  it('keeps a past missed start in operations history without showing it as a current dispatch no-show', () => {
    const pastWorkspace = { ...operationsWorkspace, serverTimestamp: '2026-07-30T23:00:00.000Z' }
    const model = buildTimeCommandCenterModel({ dashboard, liveRoster, operationsWorkspace: pastWorkspace, review })

    expect(model.missingPunches.missingClockIns).toBe(0)
    expect(model.missingPunches.liveMissingClockIns).toEqual([])
  })

  it('keeps employee access separate from team-wide access', () => {
    const guardSession: SessionContext = {
      accessGeneration: 1,
      displayName: 'Zach Ward',
      employeeId: dashboard.employee.id,
      hasMfa: false,
      mfaEnrolledAt: null,
      mfaRequired: false,
      mustChangePassword: false,
      passwordChangedAt: null,
      permissions: ['time.self.view'],
      role: 'guard',
      timeZone: 'America/Chicago',
      username: 'zward',
    }

    expect(canViewOwnTime(guardSession)).toBe(true)
    expect(canUseOwnTimeClock(guardSession)).toBe(false)
    expect(canViewTeamTime(guardSession)).toBe(false)
    expect(canViewTeamTime({ ...guardSession, role: 'supervisor' })).toBe(false)
    expect(canUseOwnTimeClock({ ...guardSession, permissions: ['time.punch'] })).toBe(true)
    expect(canViewTeamTime({ ...guardSession, permissions: ['time.view'] })).toBe(true)
    expect(canResolveTimeExceptions(guardSession)).toBe(false)
    expect(canResolveTimeExceptions({ ...guardSession, hasMfa: true, permissions: ['time.resolve_exceptions'] })).toBe(true)
  })
})
