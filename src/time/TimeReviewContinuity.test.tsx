import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { TimeMaintenanceFocusRequest } from '../pages/TimePage'
import { DailyAttendanceReviewPage } from './DailyAttendanceReviewPage'
import { TimeExceptionsPage } from './TimeExceptionsPage'
import { TimePayrollPage } from './TimePayrollPage'

const api = vi.hoisted(() => ({
  permissions: ['time.manage', 'time.resolve_exceptions', 'time.export_payroll'], decision: vi.fn(),
  daily: vi.fn(), review: vi.fn(), resolve: vi.fn(), focus: vi.fn(), training: vi.fn(), lock: vi.fn(),
}))
vi.mock('../lib/supabase', () => ({ isSupabaseConfigured: true }))
vi.mock('../data/auth', () => ({
  getSessionContext: async () => ({ permissions: api.permissions, employeeId: 'reviewer' }),
}))
vi.mock('../data/timekeeping', async (load) => ({
  ...await load<typeof import('../data/timekeeping')>(),
  getPayrollRules: async () => null,
  getPayrollAccountabilityEvents: async () => [],
  getPayrollExportHistory: async () => [],
  getTrainingPayrollPreview: api.training,
  reviewTimeEventCorrection: api.decision,
  createPayrollExportBatch: api.lock,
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

const overnightDay = '2026-12-20'
const overnightScope = 'from=2026-12-20&through=2027-01-02'
const overnightStart = '2026-12-21T01:00:00Z'
const overnightEnd = '2026-12-21T14:00:00Z'
const conflictIds = ['prior-night', 'early', 'at-start', 'automatic', 'supervisor']
const conflict = {
  ...blocker, employeeName: 'Test McTester', username: 'mctester', shiftId: 'stone-3',
  operationalDate: overnightDay, locationName: 'Stone Cliff', scheduledStartsAt: overnightStart, scheduledEndsAt: overnightEnd,
  firstClockIn: null, lastClockOut: overnightEnd, workedSegments: [],
  grossMinutes: 0, paidMinutes: 0, regularMinutes: 0, overtimeMinutes: 0, breakMinutes: 0,
  payrollOccurrenceKey: 'stone-3', payrollAssignmentCandidates: [], payrollAssignmentSource: 'scheduled_shift',
  exceptionDetails: [{ code: 'invalid_sequence', policy: 'hard', status: 'unresolved', fingerprint: 'conflict' }],
  exceptionCodes: ['invalid_sequence'], punchConflictReasons: ['duplicate_clock_out', 'invalid_sequence'], punchConflictEventIds: conflictIds,
  eventTimeline: [
    { id: 'automatic', kind: 'clock_out', effectiveAt: overnightEnd },
  ],
}
const conflictReview = {
  ...review, fromDate: overnightDay, throughDate: '2027-01-02', serverTimestamp: '2026-12-24T10:00:00Z', rows: [conflict],
  exceptionResolutionHistory: [],
}

function mount(path = '/time/review', query = scope) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } })
  render(<QueryClientProvider client={client}>
    <MemoryRouter initialEntries={[`${path}?${query}`]}>
      <Routes>
        <Route path="/time/review" element={<TimeExceptionsPage />} />
        <Route path="/time/daily-review" element={<DailyAttendanceReviewPage />} />
        <Route path="/payroll/*" element={<TimePayrollPage />} />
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
  api.training.mockReset().mockResolvedValue(conflictReview)
  api.permissions = ['time.manage', 'time.resolve_exceptions', 'time.export_payroll']
  api.decision.mockReset().mockResolvedValue({})
  api.lock.mockReset()
})

describe('Time review continuity', () => {
  it('keeps test requests separate across navigation and sends the exact McTester correction for review', async () => {
    api.review.mockResolvedValue({ ...review, exceptionResolutionHistory: [] })
    api.training.mockResolvedValue({ ...review, rows: [], exceptionResolutionHistory: [], pendingCorrections: [{
      ...person, employeeName: 'Test McTester', username: 'mctester', id: 'be0f0476-1234', kind: 'clock_in',
      recordedAt: start, replacementTime: end, voided: false, reason: 'Correct test punch',
    }] })
    mount()
    const toggle = await screen.findByRole('checkbox', { name: 'Review test accounts' })
    expect(toggle).not.toBeChecked()
    expect(api.training).not.toHaveBeenCalled()
    fireEvent.click(toggle)
    expect(await screen.findByText('Request #be0f0476')).toBeVisible()
    expect(api.training).toHaveBeenCalledWith(range)
    expect(screen.getByRole('link', { name: /Correction Requests/ }).getAttribute('href')).toContain('scope=training')
    expect(screen.queryByText('Test Worker')).toBeNull()
    fireEvent.change(screen.getByLabelText('Decision note'), { target: { value: 'Verified test' } })
    fireEvent.click(screen.getByRole('button', { name: 'Approve' }))
    await waitFor(() => expect(api.decision).toHaveBeenCalledWith({ approved: true, correctionId: 'be0f0476-1234', note: 'Verified test', training: true }))
    await waitFor(() => expect(screen.getByRole('checkbox', { name: 'Review test accounts' })).toBeEnabled())
    fireEvent.click(screen.getByRole('checkbox', { name: 'Review test accounts' }))
    expect(screen.queryByText('Request #be0f0476')).toBeNull()
    expect(api.lock).not.toHaveBeenCalled()
  })

  it('denies a training deep link without payroll access instead of silently switching to official records', async () => {
    api.permissions = ['time.manage']
    mount('/time/review', scope + '&scope=training')
    expect(await screen.findByText('Test account review is not available')).toBeVisible()
    expect(api.review).not.toHaveBeenCalled()
    expect(api.training).not.toHaveBeenCalled()
  })

  it('distinguishes future empty payroll from completed zero-hour payroll', async () => {
    api.review.mockResolvedValue({ ...review, rows: [] })
    mount('/payroll/review', 'from=2027-01-01&through=2027-01-05')
    expect(await screen.findByText('No time recorded for these dates yet.')).toBeVisible()
    expect(api.lock).not.toHaveBeenCalled()
  })
  it.each(['from=&through=', 'from=nonsense&through=2026-12-20', 'from=2026-12-20', 'from=2026-12-20&through=2026-12-20&through=2026-12-23'])(
    'does not silently review or lock the current payroll period for %s', async query => {
      mount('/payroll/review',query)
      expect(await screen.findByText(/Enter both dates in order/)).toBeVisible()
      expect(api.review).not.toHaveBeenCalled()
      expect(api.lock).not.toHaveBeenCalled()
      expect(screen.getByRole('button',{name:'Current open period'})).toBeEnabled()
    },
  )

  it('shows actual daily work in hours and minutes, including overnight coverage', async () => {
    api.daily.mockResolvedValue({ rows: [{...shift,actualPaidMinutes:573}], graceMinutes:120 })
    mount('/time/daily-review',scope)
    expect(await screen.findByText('9h 33m')).toBeVisible()
    expect(screen.getByText(/started or ended in this range/)).toBeVisible()
  })
  it('keeps invalid, cleared and reversed dates out of payroll review and loads once on correction', async () => {
    mount('/payroll/review', 'from=2026-10-01&through=2026-12-20')
    expect(await screen.findByText(/Choose a valid date range of up to 46 days/)).toBeVisible()
    const from = screen.getByLabelText('From')
    fireEvent.change(from, { target: { value: '' } })
    expect(screen.getByRole('button', { name: 'Next period' })).toBeDisabled()
    fireEvent.change(from, { target: { value: '2026-12-21' } })
    expect(screen.queryByRole('button', { name: 'Refresh review' })).not.toBeInTheDocument()
    expect(api.review).not.toHaveBeenCalled()
    fireEvent.change(from, { target: { value: '2026-12-20' } })
    await waitFor(() => expect(api.review).toHaveBeenCalledExactlyOnceWith({ fromDate: '2026-12-20', throughDate: '2026-12-20' }))
    expect(api.lock).not.toHaveBeenCalled()
  })

  it('shows an actionable review failure and retries only the same selected dates', async () => {
    api.review.mockRejectedValueOnce(Object.assign(new Error('private detail'), { status: 500, code: '57014' }))
    mount('/payroll/review', scope)
    expect(await screen.findByText(/took too long to load/)).toBeVisible()
    expect(screen.queryByText(/private detail/)).not.toBeInTheDocument()
    expect(api.review).toHaveBeenCalledTimes(1)
    fireEvent.click(screen.getByRole('button', { name: 'Retry review' }))
    await waitFor(() => expect(screen.queryByText(/took too long to load/)).not.toBeInTheDocument())
    expect(api.review).toHaveBeenCalledTimes(2)
    expect(api.review).toHaveBeenLastCalledWith(range)
    expect(api.lock).not.toHaveBeenCalled()
  })

  it('shows the punch conflict and requires correction even alongside a reviewable exception', async () => {
    api.review.mockResolvedValue({ ...conflictReview, rows: [{
      ...conflict, exceptionCodes: ['invalid_sequence', 'unscheduled'],
      exceptionDetails: [...conflict.exceptionDetails, { code: 'unscheduled', policy: 'reviewable', status: 'unresolved' }],
    }] })
    mount('/time/review', overnightScope + '&show=invalid_sequence')
    expect(await screen.findByText('Duplicate clock-out')).toBeVisible()
    fireEvent.click(screen.getByRole('button', { name: 'Review blocker' }))
    const dialog = within(screen.getByRole('dialog'))
    expect(dialog.getByText(/Closing an attendance alert/)).toBeVisible()
    expect(dialog.queryByRole('button', { name: 'Dismiss false positive' })).toBeNull()
    expect(dialog.queryByRole('button', { name: 'Approve valid exception' })).toBeNull()
    fireEvent.click(dialog.getByRole('button', { name: 'Fix blocker' }))
    expect(api.focus).toHaveBeenCalledWith(expect.objectContaining({
      employeeId: conflict.employeeId, fromDate: overnightDay, throughDate: overnightDay,
      eventIds: ['automatic'], punchConflictEventIds: conflictIds,
    }))
    expect(api.resolve).not.toHaveBeenCalled()
  })

  it('holds official export and opens the conflicting workday from the review queue', async () => {
    api.review.mockResolvedValue(conflictReview)
    mount('/payroll/export', overnightScope)
    fireEvent.change(await screen.findByLabelText('Export note'), { target: { value: 'Synthetic payroll check' } })
    const lock = screen.getByRole('button', { name: 'Lock official export' })
    expect(lock).toBeDisabled()
    fireEvent.click(lock)
    expect(api.lock).not.toHaveBeenCalled()
    expect(screen.getByText(/Correct invalid punch sequences/)).toBeVisible()
    fireEvent.click(screen.getByRole('link', { name: 'Review conflicting punches' }))
    expect(await screen.findByText('Duplicate clock-out')).toBeVisible()
    fireEvent.click(screen.getByRole('button', { name: 'Fix blocker' }))
    expect(api.focus).toHaveBeenCalledWith(expect.objectContaining({
      employeeId: conflict.employeeId, shiftId: 'stone-3', fromDate: overnightDay, throughDate: overnightDay,
      scheduledStartsAt: overnightStart, scheduledEndsAt: overnightEnd, punchConflictEventIds: conflictIds, exceptionCodes: ['invalid_sequence'],
    }))
  })

  it('keeps McTester conflicts visible only in the read-only test preview when operational payroll is empty', async () => {
    api.review.mockResolvedValue({ ...conflictReview, rows: [] })
    mount('/payroll/export', overnightScope)
    fireEvent.click(await screen.findByRole('button', { name: 'Preview test accounts' }))
    expect(await screen.findByText('Duplicate clock-out')).toBeVisible()
    expect(screen.getByText(/Test McTester · 12\/20\/2026/)).toBeVisible()
    expect(screen.queryByRole('link', { name: 'Review conflicting punches' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Fix blocker' })).toBeNull()
  })

  it('keeps scope and shift through navigation, refresh and successful correction, without labeling inconsistent segments as paid', async () => {
    const client = mount()
    fireEvent.click(await screen.findByRole('button', { name: 'Review blocker' }))
    const dialog = within(screen.getByRole('dialog'))
    expect(api.review).toHaveBeenCalledWith(range)
    expect(screen.queryByText('Not in scope')).toBeNull()
    expect(dialog.getByText(/Segment times do not match/)).toBeVisible()
    expect(dialog.queryByText(/24.00 paid hr/)).toBeNull()
    expect(dialog.queryByRole('button', { name: 'Approve valid exception' })).toBeNull()
    fireEvent.click(dialog.getByRole('button', { name: 'Fix blocker' }))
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

  it('anchors an after-midnight Central assignment to the preceding Mountain workday for correction', async () => {
    const startsAt = '2026-11-14T06:30:00Z'
    const endsAt = '2026-11-14T12:30:00Z'
    api.daily.mockResolvedValue({ rows: [{ ...shift, timeZone: 'America/Chicago', startsAt, endsAt }] })
    mount('/time/daily-review')
    fireEvent.click(await screen.findByRole('button', { name: 'Review shift' }))
    fireEvent.click(screen.getByRole('button', { name: /Add or correct Test Worker/ }))
    expect(api.focus).toHaveBeenLastCalledWith(expect.objectContaining({
      shiftId: shift.shiftId, fromDate: '2026-11-13', throughDate: '2026-11-13',
      scheduledStartsAt: startsAt, scheduledEndsAt: endsAt,
    }))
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
