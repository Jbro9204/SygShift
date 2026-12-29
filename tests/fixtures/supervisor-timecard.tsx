import { createRoot } from 'react-dom/client'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router-dom'
import { TimeMaintenanceWorkbench } from '../../src/pages/TimePage'
import { ScheduledTimecards } from '../../src/time/ScheduledTimecards'
import '../../src/index.css'
import '../../src/App.css'
import '../../src/theme.css'
import '../../src/cursors.css'
import '../../src/documentStudio.css'
import '../../src/styles/platform-launchers.css'
import '../../src/styles/form-controls.css'

// One overnight shift across Denver's autumn clock change. Only synthetic cached data.
const employeeId = 'alpha'
const day = '2026-10-31'
const period = { fromDate: day, throughDate: day }
const shift = {
  shiftId: 'overnight', operationalDate: day, startsAt: '2026-11-01T04:00:00.000Z', endsAt: '2026-11-01T13:00:00.000Z',
  timeZone: 'America/Denver', siteName: 'Depot', locationName: 'Depot', siteCode: 'DT', postName: 'North',
  requiresArmed: false, isOvertime: false, headcountRequired: 1, scheduleStatus: 'published',
  scheduleRevision: 1, assignedEmployees: [], selectedEmployeeAssigned: true, workType: 'post',
}
const start = {
  ...shift, employeeId, id: 'start', employeeName: 'Test McTester', username: 'alpha', kind: 'clock_in',
  occurrenceKey: 'occurrence', assignmentAnchor: shift.startsAt, effectiveAt: shift.startsAt, recordedAt: shift.startsAt,
  pendingCorrectionCount: 0, source: 'web', voided: false, payrollCategory: 'regular', payrollCategoryLabel: 'Regular',
}
const end = {
  ...start, id: 'end', kind: 'clock_out', effectiveAt: shift.endsAt, recordedAt: shift.endsAt,
  latestAction: 'automatic_clock_out',
}

const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity, refetchOnMount: false } } })
client.setQueryData(['session-context'], {
  employeeId: 'manager', displayName: 'QA manager', role: 'admin', hasMfa: true, permissions: ['time.manage'],
})
client.setQueryData(['time-maintenance-review-summary', day, day], { rows: [], pendingCorrections: [], ...period })
client.setQueryData(['time-maintenance', day, day, employeeId], {
  ...period, operationalTimeZone: 'America/Denver', serverTimestamp: '2026-11-02T16:00:00.000Z',
  employees: [{ id: employeeId, displayName: 'Test McTester', username: 'alpha' }], events: [start, end],
})
client.setQueryData(['time-maintenance-location-options'], [])
for (const key of ['time-maintenance-add-shift-options', 'time-maintenance-shift-options']) {
  client.setQueryData([key, day, employeeId], [shift, { ...shift, shiftId: 'south', postName: 'South' }])
}

const repair = new URLSearchParams(location.search).has('missing-pair')
const assignment = { ...shift, employeeId, location: 'Depot · North', postId: null }
if (repair) {
  client.setQueryData(['time-shift-repair', 'manager', employeeId, day, shift.shiftId], {
    ...assignment, assignedShiftId: shift.shiftId, blocked: null, events: [], version: 'synthetic',
  })
}

document.documentElement.dataset.theme = 'light'
createRoot(document.getElementById('root')!).render(
  <QueryClientProvider client={client}>
    <MemoryRouter>
      {repair ? <ScheduledTimecards assignments={[assignment]} groups={[]} day={day}
        managerId="manager" employeeName="Test McTester" zone={shift.timeZone}
        canCreate busy={false} refresh={async () => {}} onCorrect={() => {}} onSaved={() => {}} />
        : <TimeMaintenanceWorkbench
        defaultDate={day}
        defaultPeriod={period}
        initialEmployeeId={employeeId}
        lockEmployeeFilter
        onSaved={() => undefined}
        focusRequest={{ ...period, employeeId, requestId: 1, shiftId: shift.shiftId }}
      />}
    </MemoryRouter>
  </QueryClientProvider>,
)
