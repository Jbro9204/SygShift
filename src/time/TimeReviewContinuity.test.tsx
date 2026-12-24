import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { TimeMaintenanceFocusRequest } from '../pages/TimePage'
import { DailyAttendanceReviewPage } from './DailyAttendanceReviewPage'
import { TimeExceptionsPage } from './TimeExceptionsPage'

const api = vi.hoisted(() => ({
  daily: vi.fn(), review: vi.fn(), resolve: vi.fn(), focus: vi.fn(),
}))
vi.mock('../lib/supabase', () => ({ isSupabaseConfigured: true }))
vi.mock('../data/auth', () => ({
  getSessionContext: async () => ({ permissions: ['time.manage', 'time.resolve_exceptions'] }),
}))
vi.mock('../data/timekeeping', async (load) => ({
  ...await load<typeof import('../data/timekeeping')>(),
  getPayrollRules: async () => null,
  getDailyAttendanceReview: api.daily,
  getTimekeepingReview: api.review,
  resolveTimekeepingException: api.resolve,
}))
vi.mock('../pages/TimePage', () => ({
  TimeMaintenanceWorkbench: ({ focusRequest, onSaved }: { focusRequest: TimeMaintenanceFocusRequest; onSaved: (message: string) => void }) => {
    api.focus(focusRequest)
    return <button onClick={() => onSaved('Verified punch saved.')}>Save punch</button>
  },
}))

const day = '2026-11-14'
const range = { fromDate: day, throughDate: day }
const scope = `from=${day}&through=${day}&employee=person-a`
const start = '2026-11-15T02:00:00Z'
const end = '2026-11-15T14:00:00Z'
const person = { employeeId: 'person-a', employeeName: 'Test Worker' }
const focus = { ...range, employeeId: person.employeeId, shiftId: 'shift-a' }
const blocker = {
  ...person, shiftId: focus.shiftId, operationalDate: day, locationName: 'Test post', timeZone: 'America/Denver',
  firstClockIn: null, lastClockOut: end, scheduledStartsAt: start, scheduledEndsAt: end, reviewStatus: 'unresolved',
  rowKind: 'time_event', employmentType: 'hourly', paidMinutes: 0, unpaidGapMinutes: 0, payrollReady: false,
  exceptionCodes: ['missing_clock_in', 'zero_paid_minutes'], payrollNotes: [], eventTimeline: [], unpaidGaps: [],
  exceptionDetails: [{ code: 'missing_clock_in', policy: 'hard', status: 'unresolved', fingerprint: 'initial' }],
  workedSegments: [{ segmentNumber: 1, startsAt: start, endsAt: end, paidMinutes: 1440 }],
}
const review = {
  ...range, serverTimestamp: '2026-11-16T10:00:00Z', pendingCorrections: [], rows: [blocker],
  exceptionResolutionHistory: [{ id: 'other', employeeId: 'someone-else', reason: 'Not in scope' }],
}
const shift = {
  ...blocker, startsAt: start, endsAt: end, reviewStatus: 'unresolved', occurrenceFingerprint: 'snapshot',
  scheduledEmployees: [{ ...person, assignmentStatus: 'assigned' }], actualEmployees: [], callOffs: [],
  discrepancyCodes: ['missing_recorded_time'], scheduledCoverageMinutes: 720, actualPaidMinutes: 0, varianceMinutes: -720,
}

function mount(path = '/time/review') {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } })
  render(<QueryClientProvider client={client}>
    <MemoryRouter initialEntries={[`${path}?${scope}`]}>
      <Routes>
        <Route path="/time/review" element={<TimeExceptionsPage />} />
        <Route path="/time/daily-review" element={<DailyAttendanceReviewPage />} />
      </Routes>
    </MemoryRouter>
  </QueryClientProvider>)
  return client
}

beforeEach(() => {
  HTMLDialogElement.prototype.showModal = vi.fn(function showModal(this: HTMLDialogElement) { this.open = true })
  HTMLDialogElement.prototype.close = vi.fn(function close(this: HTMLDialogElement) { this.open = false })
  api.review.mockReset().mockResolvedValue(review)
  api.daily.mockReset().mockResolvedValue({ rows: [shift], graceMinutes: 120 })
  api.resolve.mockReset().mockResolvedValue({})
  api.focus.mockReset()
})

describe('Time review continuity', () => {
  it('keeps scope and shift through navigation, refresh and successful correction, without labeling inconsistent segments as paid', async () => {
    const client = mount()
    fireEvent.click(await screen.findByRole('button', { name: 'Review blocker' }))
    const dialog = within(screen.getByRole('dialog'))
    expect(api.review).toHaveBeenCalledWith(range)
    expect(screen.queryByText('Not in scope')).toBeNull()
    expect(dialog.getByText(/Segment times do not match/)).toBeVisible()
    expect(dialog.queryByText(/24.00 paid hr/)).toBeNull()
    expect(dialog.queryByRole('button', { name: 'Approve valid exception' })).toBeNull()
    fireEvent.click(dialog.getByRole('button', { name: 'Correct punches' }))
    expect(api.focus).toHaveBeenCalledWith(expect.objectContaining({
      ...focus, eventIds: [], scheduledStartsAt: start, scheduledEndsAt: end, exceptionCodes: ['missing_clock_in', 'zero_paid_minutes'],
    }))
    const initialFocus = api.focus.mock.calls[0][0]
    await act(async () => { client.setQueryData(['time-exceptions-review', day, day], { ...review, rows: [] }) })
    expect(api.focus.mock.calls.at(-1)?.[0]).toBe(initialFocus)
    fireEvent.click(screen.getByRole('button', { name: 'Save punch' }))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(screen.getByText('Verified punch saved.')).toBeVisible()
    expect(screen.queryByRole('button', { name: 'Review blocker' })).toBeNull()
    fireEvent.click(screen.getByRole('link', { name: /Daily Reconciliation/ }))
    fireEvent.click(await screen.findByRole('button', { name: 'Review shift' }))
    expect(api.daily).toHaveBeenCalledWith({ ...range, includeResolved: true })
    fireEvent.click(screen.getByRole('button', { name: /Add or correct Test Worker/ }))
    expect(api.focus).toHaveBeenLastCalledWith(expect.objectContaining(focus))
    fireEvent.click(screen.getByRole('button', { name: 'Save punch' }))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(screen.getByRole('link', { name: /Correction Requests/ })).toHaveAttribute('href', `/time/review?show=pending_correction&${scope}`)
  })

  it('drops an obsolete decision on refresh instead of applying it to a new fingerprint', async () => {
    const detail = { code: 'unscheduled', status: 'unresolved', policy: 'reviewable', fingerprint: 'previous' }
    const row = { ...blocker, exceptionCodes: ['unscheduled'], exceptionDetails: [detail], workedSegments: [] }
    api.review.mockResolvedValue({ ...review, rows: [row] })
    const client = mount()
    fireEvent.click(await screen.findByRole('button', { name: 'Review blocker' }))
    fireEvent.click(screen.getByRole('button', { name: 'Approve valid exception' }))
    fireEvent.change(screen.getByLabelText('Required reason'), { target: { value: 'Checked the earlier event.' } })
    act(() => { client.setQueryData(['time-exceptions-review', day, day], {
      ...review, rows: [{ ...row, exceptionDetails: [{ ...detail, fingerprint: 'current' }] }],
    }) })
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(api.resolve).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Review blocker' }))
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss false positive' }))
    expect(screen.getByLabelText('Required reason')).toHaveValue('')
    fireEvent.change(screen.getByLabelText('Required reason'), { target: { value: 'Verified a new event.' } })
    fireEvent.click(screen.getByRole('button', { name: 'Confirm audited decision' }))
    await waitFor(() => expect(api.resolve).toHaveBeenCalledWith({
      action: 'dismissed_false_positive', employeeId: person.employeeId, exceptionCode: 'unscheduled',
      occurrenceFingerprint: 'current', operationalDate: day, reason: 'Verified a new event.', shiftId: focus.shiftId,
    }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  })

  it('refreshes exception, payroll and attendance queries after an audited decision', async () => {
    const detail = { code: 'unscheduled', status: 'unresolved', policy: 'reviewable', fingerprint: 'current' }
    api.review.mockResolvedValue({ ...review, rows: [{ ...blocker, exceptionCodes: ['unscheduled'], exceptionDetails: [detail], workedSegments: [] }] })
    const client = mount()
    const invalidate = vi.spyOn(client, 'invalidateQueries')
    fireEvent.click(await screen.findByRole('button', { name: 'Review blocker' }))
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss false positive' }))
    fireEvent.change(screen.getByLabelText('Required reason'), { target: { value: 'Verified a new event.' } })
    fireEvent.click(screen.getByRole('button', { name: 'Confirm audited decision' }))
    await waitFor(() => expect(api.resolve).toHaveBeenCalledOnce())
    for (const key of ['time-exceptions-review', 'time-payroll-review', 'timekeeping-review', 'time-operations-workspace', 'daily-attendance-review', 'time-maintenance', 'time-operations-shell-alerts']) {
      expect(invalidate).toHaveBeenCalledWith({ queryKey: [key] })
    }
  })
})
