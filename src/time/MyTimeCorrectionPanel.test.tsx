import { render, screen, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import type { TimeAdjustmentRequest } from '../data/timeOperations'
import type { PendingCorrection } from '../data/timekeeping'
import { CorrectionPanel } from './MyTimePage'

const correction: PendingCorrection = {
  id: '10000000-0000-4000-8000-000000000001',
  timeEventId: '20000000-0000-4000-8000-000000000001',
  employeeId: '30000000-0000-4000-8000-000000000001',
  employeeName: 'Zachary Alexander Ward',
  username: 'zward',
  kind: 'clock_in',
  recordedAt: '2026-09-16T12:55:00.000Z',
  replacementTime: '2026-09-16T13:00:00.000Z',
  voided: false,
  reason: 'Clock-in time needs review.',
  requestedBy: '30000000-0000-4000-8000-000000000001',
  requestedAt: '2026-09-16T14:00:00.000Z',
  shiftId: null,
}

const missingRequest: TimeAdjustmentRequest = {
  id: '40000000-0000-4000-8000-000000000001',
  employeeId: '30000000-0000-4000-8000-000000000001',
  employeeName: 'Zachary Alexander Ward',
  shiftId: null,
  workDate: '2026-09-10',
  issueType: 'missing_shift',
  requestedClockInAt: '2026-09-11T00:00:00.000Z',
  requestedClockOutAt: '2026-09-11T02:19:00.000Z',
  requestedPostId: null,
  requestedLocation: 'MPP · MG Properties Patrol-Unarmed',
  requestedTimeZone: 'America/Denver',
  requestedUnpaidBreakMinutes: 0,
  appliedTimeEventIds: [],
  reason: 'Missing worked time for the changed schedule.',
  notes: null,
  status: 'submitted',
  submittedAt: '2026-09-16T14:00:00.000Z',
  reviewedAt: null,
  decisionNote: null,
  reviewer: null,
}

describe('My Time correction status identity', () => {
  it('keeps McTester’s Dec 26 missing-time request out of the new pay period until switching back', () => {
    const panel = (fromDate: string, throughDate: string) => (
      <CorrectionPanel
        corrections={[]}
        employeeTimeZone="America/Denver"
        employeeUsername="test.guard"
        selectedPeriod={{ fromDate, throughDate }}
        loading={false}
        missingRequests={[{ ...missingRequest, id: 'c8ad0baf-test', employeeName: 'Test McTester',
          workDate: '2026-12-27', employeeWorkDate: '2026-12-26', requestedClockInAt: null, requestedClockOutAt: null }]}
      />
    )
    const { rerender } = render(panel('2026-12-27', '2027-01-09'))
    expect(screen.getByText('No pending correction requests for this period')).toBeVisible()
    expect(screen.getByRole('region', { name: 'Pending missing time in other pay periods' })).toHaveTextContent('Request #c8ad0baf')
    rerender(panel('2026-12-13', '2026-12-26'))
    expect(screen.queryByText(/No pending correction requests/)).toBeNull()
    expect(screen.queryByRole('region', { name: 'Pending missing time in other pay periods' })).toBeNull()
    expect(screen.getByText('Request #c8ad0baf')).toBeVisible()
  })

  it('attaches employee identity to punch corrections and missing-time requests', () => {
    render(
      <CorrectionPanel
        corrections={[correction]}
        employeeTimeZone="America/New_York"
        employeeUsername="zward"
        loading={false}
        missingRequests={[missingRequest]}
      />,
    )

    const cards = document.querySelectorAll('.my-time-correction-card')
    expect(cards).toHaveLength(2)
    for (const card of cards) {
      expect(within(card as HTMLElement).getByText('Employee')).toBeInTheDocument()
      expect(within(card as HTMLElement).getByText('Zachary Alexander Ward')).toBeInTheDocument()
      expect(within(card as HTMLElement).getByText('@zward')).toBeInTheDocument()
    }
    expect(screen.getByText('Clocked in')).toBeInTheDocument()
    expect(screen.getByText('09/16/2026, 9:00 AM (09:00) EDT')).toBeInTheDocument()
    expect(screen.getByText('Missing worked time')).toBeInTheDocument()
  })
})
