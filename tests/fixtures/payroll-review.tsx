import { createRoot } from 'react-dom/client'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { TimePayrollPage } from '../../src/time/TimePayrollPage'
import { TimeTeamAttendancePage } from '../../src/time/TimeTeamAttendancePage'
import { TimeWorkspace } from '../../src/time/TimeWorkspace'
import { parseTimekeepingReview } from '../../src/data/timekeeping'
import { setPayrollRefresh } from './scheduler-qa-data'
import '../../src/index.css'
import '../../src/App.css'
import '../../src/theme.css'
import '../../src/styles/form-controls.css'

// Local scheduler fixture only. Synthetic timecard before test-account enrollment.
// The server's registration boundary and real export are exercised separately in PostgreSQL.
const day = '2026-12-20'
const prior = '2026-12-19'
const params = new URLSearchParams(location.search)
const carry = params.has('carry')
const scenario = params.get('scenario')
const focused = carry ? prior : day
const from = carry ? '2026-12-18' : prior
const to = carry ? day : '2026-12-21'
const through = '2026-12-26'
const employeeId = 'bb88e823-ecf5-4ac1-b33e-000000000000'
const id = (n: number) => '00000000-0000-4000-8000-' + String(n).padStart(12, '0')
const start = '2026-12-21T01:00:00Z'
const finish = '2026-12-21T14:00:00Z'
const early = '2026-12-20T14:00:00Z'
const serverTimestamp = '2026-12-24T15:00:00Z'
const published = {
  shiftId: id(17), scheduleRevision: 17, scheduleStatus: 'published', operationalDate: day,
  startsAt: start, endsAt: finish, timeZone: 'America/Denver', siteName: 'Site T', locationName: 'Site T',
  siteCode: 'T', postName: 'Overnight', requiresArmed: false, isOvertime: false, headcountRequired: 1,
  assignedEmployees: [], selectedEmployeeAssigned: true, workType: 'post',
}
const employee = { employeeId, employeeName: 'Test McTester', username: 'tmctester', employmentType: 'hourly' }
function punch(n: number, revision: number, kind: string, source: string, recordedAt: string, effectiveAt: string) {
  return {
    ...published, ...employee, id: id(100 + n), shiftId: id(revision), scheduleRevision: revision,
    scheduleStatus: 'superseded', occurrenceKey: 'rev-' + revision, assignmentAnchor: start,
    kind, recordedAt, effectiveAt, source, pendingCorrectionCount: 0, voided: false,
    payrollCategory: 'regular', payrollCategoryLabel: 'Regular',
    latestAction: source === 'system' ? 'automatic_clock_out' : recordedAt === effectiveAt ? 'manual_add' : 'time_adjust',
  }
}
const events = [
  { ...punch(0, 2, 'clock_in', 'web', '2026-12-20T00:57:45Z', '2026-12-20T00:57:45Z'),
    operationalDate: prior, startsAt: '2026-12-20T01:00:00Z', endsAt: '2026-12-20T09:00:00Z',
    latestAction: null, postName: 'Night patrol', assignmentAnchor: '2026-12-20T01:00:00Z' },
  punch(1, 3, 'clock_in', 'web', '2026-12-21T01:02:30Z', early),
  punch(2, 14, 'clock_out', 'supervisor', finish, start),
  punch(3, 3, 'clock_out', 'system', finish, finish),
  punch(4, 14, 'clock_out', 'supervisor', finish, finish),
]
const row = {
  payrollOccurrenceKey: 'shift:' + id(3) + ':employee:' + employeeId,
  payrollOccurrenceFingerprint: 'overnight-review', payrollNotes: [],
  ...published, ...employee, shiftId: id(3), scheduleRevision: 3, operationalDate: focused,
  firstClockIn: carry ? early : null, lastClockOut: carry ? null : finish,
  scheduledStartsAt: start, scheduledEndsAt: finish, eventCount: 1,
  eventTimeline: [events[carry ? 1 : 3]], punchConflictEventIds: events.map(event => event.id),
  punchConflictReasons: ['duplicate_clock_out', 'duplicate_clock_in', 'overlap'],
  exceptionCodes: ['invalid_sequence'], detectedExceptionCodes: ['invalid_sequence'],
  exceptionDetails: [{ code: 'invalid_sequence', policy: 'hard', status: 'unresolved', fingerprint: 'unpaired' }],
  rowKind: 'time_event', payrollReady: false, reviewStatus: 'unresolved', breakMinutes: 0, grossMinutes: 0,
  overtimeMinutes: 0, regularMinutes: 0, paidMinutes: 0, timeOffMinutes: 0,
  payrollBatchWeekStartsOn: day, payrollBatchWeekEndsOn: through, payrollAssignmentSource: 'scheduled_shift',
  payrollAssignmentCandidates: [], payrollCategory: 'regular', workedSegments: [], unpaidGaps: [],
}
const review = {
  fromDate: day, throughDate: through, serverTimestamp, operationalTimeZone: 'America/Denver',
  rows: [row], exceptionResolutionHistory: [], pendingCorrections: [], summary: { rowCount: 1, exceptionCount: 1 },
}

// The raw review includes open shifts. Their allocations are not ready to lock,
// but the minute totals for completed shifts still balance.
function dayShift(date: string, open: boolean) {
  const shiftId = id(Number(date.slice(-2)))
  const firstClockIn = date + 'T14:00:00Z'
  const scheduledEndsAt = date + 'T22:00:00Z'
  const payrollOccurrenceKey = 'shift:' + shiftId + ':employee:' + employeeId
  const paidMinutes = open ? 0 : 480
  const minutes = {
    paidMinutes, grossMinutes: paidMinutes, regularMinutes: paidMinutes, regularCategoryMinutes: paidMinutes,
    breakMinutes: 0, unpaidGapMinutes: 0, overtimeMinutes: 0, dailyOvertimeMinutes: 0, weeklyOvertimeMinutes: 0,
    consecutiveOvertimeMinutes: 0, epMinutes: 0, truepMinutes: 0, unclassifiedCategoryMinutes: 0,
  }
  return {
    ...employee, ...minutes, role: 'guard', rowKind: 'time_event', operationalDate: date, shiftId,
    scheduledStartsAt: firstClockIn, scheduledEndsAt, firstClockIn, lastClockOut: open ? null : scheduledEndsAt,
    timeZone: 'America/Denver', siteName: 'Site T', siteCode: 'T', postName: 'Day patrol', locationName: 'Site T',
    eventName: null, eventCount: open ? 1 : 2, requiresArmed: false, isOvertime: false,
    payrollReady: !open, reviewStatus: open ? 'unresolved' : 'ready',
    exceptionCodes: open ? ['missing_clock_out', 'zero_paid_minutes'] : [],
    payrollOccurrenceKey, payrollAssignmentStatus: 'derived', payrollAssignmentSource: 'scheduled_shift',
    payrollCategory: 'regular', payrollCategoryResolved: true, overtimeEvidenceVerified: true,
    payrollBatchWeekStartsOn: day, payrollBatchWeekEndsOn: through, payrollPolicyVersion: 'payroll-batch-v2',
    payrollWeekAllocations: open ? [] : [{
      ...minutes, allocationKey: payrollOccurrenceKey + '|' + day, overtimeEvidenceVerified: true,
      weekStartsOn: day, weekEndsOn: through,
    }],
  }
}

function periodReview(state: string) {
  const open = state !== 'closed'
  const mismatch = state === 'mismatch'
  const rows = [dayShift('2026-12-23', false), dayShift('2026-12-24', open)]
  const readyCount = open ? 1 : 2
  const paidMinutes = readyCount * 480
  const totals = { paidMinutes, regularMinutes: paidMinutes, overtimeMinutes: 0, rowCount: rows.length }
  return parseTimekeepingReview({
    ...review, rows, serverTimestamp: state === 'overdue' ? '2026-12-25T04:00:00Z' : open ? serverTimestamp : '2026-12-24T22:01:00Z',
    summary: { ...totals, readyCount, exceptionCount: Number(open), pendingCorrectionCount: 0, grossMinutes: paidMinutes },
    reconciliation: {
      ...totals, policyVersion: 'payroll-batch-v2', configurationVersion: 2,
      passed: true, overtimeEvidenceVerified: true, regularPlusOvertimeMatchesPaid: true, categoryMinutesMatchPaid: true,
      uniqueOccurrenceCount: rows.length, duplicateOccurrenceCount: 0, unresolvedAssignmentCount: 0,
      payrollWeekAllocationsMatchPaid: true, payrollWeekAllocationsReadyForLock: !open,
      payrollWeekAllocationCount: readyCount, payrollWeekAllocationBlockedRowCount: Number(open),
      payrollWeekAllocationPaidMinutes: mismatch ? paidMinutes - 1 : paidMinutes,
      payrollWeekAllocationRegularMinutes: paidMinutes, payrollWeekAllocationOvertimeMinutes: 0,
    },
  })
}

const readOnly = params.has('readonly')
const initial = scenario === 'blocked-with-hours'
  ? { ...review, rows: [row, periodReview('closed').rows[0]], summary: { ...review.summary, rowCount: 2, readyCount: 1, exceptionCount: 1 } }
  : scenario === 'mixed'
  ? { ...review, rows: [row, periodReview('open').rows[1]], summary: { rowCount: 2, exceptionCount: 2 } }
  : scenario ? periodReview(scenario) : review
if (scenario === 'open') setPayrollRefresh(periodReview('closed'))
const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity, refetchOnMount: false } } })
client.setQueryData(['session-context'], {
  employeeId: 'reviewer', role: scenario ? 'supervisor' : 'admin', displayName: 'Test payroll reviewer', hasMfa: true,
  permissions: readOnly ? ['time.view'] : scenario === 'mixed' ? ['time.manage'] : ['time.manage', 'time.export_payroll'],
})
client.setQueryData(['time-payroll-rules'], null)
client.setQueryData(['time-payroll-review', day, through], initial)
client.setQueryData(['time-payroll-accountability', day, through], [])
client.setQueryData(['time-team-rules'], null)
client.setQueryData(['time-team-summary', day, through], {
  fromDate: day, throughDate: through, operationalTimeZone: 'America/Denver', serverTimestamp,
  rows: [{ ...dayShift('2026-12-24', true), scheduledShiftCount: 1, workedSegmentCount: 0, pendingCorrectionCount: 0 }],
})
client.setQueryData(['live-time-roster'], {
  rows: [{ ...employee, role: 'guard', status: 'working', locationName: 'Site T' }], workingCount: 1, breakCount: 0,
})
client.setQueryData(['payroll-export-history'], [])
client.setQueryData(['time-maintenance-review-summary', focused, focused], { ...review, fromDate: focused, throughDate: focused })
client.setQueryData(['time-maintenance', from, to, employeeId], {
  fromDate: from, throughDate: to, operationalTimeZone: 'America/Denver', serverTimestamp,
  employees: [{ id: employeeId, displayName: employee.employeeName, username: employee.username }],
  events: [...events, { ...events[0], id: id(199), postName: 'Unrelated patrol' }],
})
client.setQueryData(['time-maintenance-location-options'], [])
for (const key of ['time-maintenance-add-shift-options', 'time-maintenance-shift-options']) {
  client.setQueryData([key, focused, employeeId], [published])
}
if (params.has('guard-clock')) {
  client.setQueryData(['session-context'], {
    employeeId, role: 'guard', displayName: employee.employeeName, hasMfa: true,
    permissions: ['time.punch', 'time.self.view'],
  })
  client.setQueryData(['my-time-dashboard'], {
    employee: { id: employeeId, timeZone: 'America/Denver' },
    eligibleShifts: [], lastEvent: null, recentEvents: [], serverTimestamp,
  })
}
const initialEntry = params.has('guard-clock') ? '/time/my-time'
  : params.has('invalid-team') ? '/time/team?from=bad&through=' + through
  : '/payroll/review?from=' + day + '&through=' + through
createRoot(document.getElementById('root')!).render(
  <QueryClientProvider client={client}>
    <MemoryRouter initialEntries={[initialEntry]}>
      <Routes>
        <Route path="/time/my-time" element={<TimeWorkspace />} />
        <Route path="/payroll/*" element={<TimePayrollPage />} />
        <Route path="/time/team" element={<TimeTeamAttendancePage />} />
      </Routes>
    </MemoryRouter>
  </QueryClientProvider>,
)
