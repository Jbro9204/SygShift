import { createRoot } from 'react-dom/client'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router-dom'
import { TimePayrollPage } from '../../src/time/TimePayrollPage'
import '../../src/index.css'
import '../../src/App.css'
import '../../src/theme.css'
import '../../src/styles/form-controls.css'

// Local scheduler fixture only. Synthetic timecard before test-account enrollment.
// The server's registration boundary and real export are exercised separately in PostgreSQL.
const day = '2026-12-20'
const prior = '2026-12-19'
const carry = new URLSearchParams(location.search).has('carry')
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
const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity, refetchOnMount: false } } })
client.setQueryData(['session-context'], {
  employeeId: 'reviewer', role: 'admin', displayName: 'Test payroll reviewer', hasMfa: true,
  permissions: ['time.manage', 'time.export_payroll'],
})
client.setQueryData(['time-payroll-rules'], null)
client.setQueryData(['time-payroll-review', day, through], review)
client.setQueryData(['time-payroll-accountability', day, through], [])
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
createRoot(document.getElementById('root')!).render(
  <QueryClientProvider client={client}>
    <MemoryRouter initialEntries={['/payroll/review?from=' + day + '&through=' + through]}>
      <TimePayrollPage />
    </MemoryRouter>
  </QueryClientProvider>,
)
