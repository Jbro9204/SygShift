import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { RequestsPage } from './RequestsPage'
import type { TimeOffRequest } from '../data/requests'

const dataMocks = vi.hoisted(() => ({
  reportCallOff: vi.fn(),
  releaseApprovedLeaveDates: vi.fn(),
  cancelApprovedTimeOff: vi.fn(),
  endApprovedTimeOffNow: vi.fn(),
  getCallOffCoverageWorkspace: vi.fn(),
  getRequestCenter: vi.fn(),
  getTimeOffRequestPage: vi.fn(),
  getSessionContextWithSignal: vi.fn(),
  getTimeOffRequestContext: vi.fn(),
  submitTimeOffRequestV2: vi.fn(),
  getTimeOffReviewContext: vi.fn(),
  resolveCallOffCoverage: vi.fn(),
  withdrawTimeOff: vi.fn(),
}))

vi.mock('../lib/supabase', () => ({ isSupabaseConfigured: true }))
vi.mock('../data/auth', () => ({ getSessionContextWithSignal: dataMocks.getSessionContextWithSignal }))
vi.mock('../data/requests', async (loadOriginal) => {
  const original = await loadOriginal<typeof import('../data/requests')>()
  return {
    ...original,
    reportCallOff: dataMocks.reportCallOff,
    releaseApprovedLeaveDates: dataMocks.releaseApprovedLeaveDates,
    cancelApprovedTimeOff: dataMocks.cancelApprovedTimeOff,
    endApprovedTimeOffNow: dataMocks.endApprovedTimeOffNow,
    getCallOffCoverageWorkspace: dataMocks.getCallOffCoverageWorkspace,
    getRequestCenter: dataMocks.getRequestCenter,
    getTimeOffRequestPage: dataMocks.getTimeOffRequestPage,
    getTimeOffRequestContext: dataMocks.getTimeOffRequestContext,
    submitTimeOffRequestV2: dataMocks.submitTimeOffRequestV2,
    getTimeOffReviewContext: dataMocks.getTimeOffReviewContext,
    resolveCallOffCoverage: dataMocks.resolveCallOffCoverage,
    withdrawTimeOff: dataMocks.withdrawTimeOff,
  }
})

const callOffId = '10000000-0000-4000-8000-000000000001'
const shiftId = '20000000-0000-4000-8000-000000000001'
const absentEmployeeId = '30000000-0000-4000-8000-000000000001'
const replacementEmployeeId = '30000000-0000-4000-8000-000000000002'
const managerEmployeeId = '40000000-0000-4000-8000-000000000001'
const timeOffRequestId = '80000000-0000-4000-8000-000000000001'

function requestCenter() {
  const shift = {
    id: shiftId,
    starts_at: '2026-09-15T00:00:00.000Z',
    ends_at: '2026-09-15T08:00:00.000Z',
    time_zone: 'America/Denver',
    title: 'Night security',
    location: 'Central Site',
    post: null,
    event: null,
  }
  return {
    employeeId: managerEmployeeId,
    employeeTimeZone: 'America/Denver',
    role: 'supervisor' as const,
    permissions: { canManage: true },
    timeOffHistory: { managerHistoryLimit: 100, truncated: false },
    timeOff: [],
    shiftRequests: [],
    callOffs: [{
      id: callOffId,
      employee_id: absentEmployeeId,
      reason: 'Vehicle breakdown reported to Dispatch.',
      reported_at: '2026-09-14T18:00:00.000Z',
      acknowledged_at: null,
      announcement_id: null,
      resolved_at: null,
      employee: { id: absentEmployeeId, first_name: 'Alex', last_name: 'Guard', preferred_name: null },
      shift,
    }],
    upcomingAssignments: [],
  }
}

function timeOffRequest(overrides: Record<string, unknown> = {}) {
  return {
    id: timeOffRequestId,
    employee_id: absentEmployeeId,
    employee_number: 'SYG-1041',
    starts_on: '2026-10-12',
    ends_on: '2026-10-14',
    partial_day_start: null,
    partial_day_end: null,
    request_type: 'sick_time' as const,
    employment_type_snapshot: 'hourly' as const,
    pay_treatment: 'sick_policy' as const,
    requested_minutes: 960,
    return_on: '2026-10-15',
    affected_shift_count: 1,
    affected_shifts: [{
      shiftId,
      assignmentId: '90000000-0000-4000-8000-000000000001',
      workday: '2026-10-12',
      startsAt: '2026-10-12T14:00:00.000Z',
      endsAt: '2026-10-12T22:00:00.000Z',
      timeZone: 'America/Denver',
      siteCode: 'CENTRAL',
      siteName: 'Central Site',
      postName: 'Front Desk',
      eventName: null,
      location: 'Central Site',
      estimatedMinutes: 480,
    }],
    reason: 'Medical appointment and recovery time.',
    status: 'pending' as const,
    decision_note: null,
    decided_at: null,
    decided_by_name: null,
    updated_at: '2026-09-28T15:00:00.000Z',
    created_at: '2026-09-28T15:00:00.000Z',
    cancellationContext: {
      phase: 'future', canCancel: true, canEndNow: false, blockReason: null,
      startsAt: '2099-10-12T06:00:00Z', endsAt: '2099-10-15T06:00:00Z', timeZone: 'America/Denver',
    },
    employee: { id: absentEmployeeId, first_name: 'Alex', last_name: 'Guard', preferred_name: null },
    ...overrides,
  }
}

function activeUnpaidLeave() {
  return timeOffRequest({
    status: 'approved', starts_on: '2026-11-06', ends_on: '2026-11-08', return_on: '2026-11-09',
    request_type: 'unpaid_time_off', pay_treatment: 'unpaid', decision_note: 'Original approval remains.',
    cancellationContext: {
      phase: 'in_progress', canCancel: false, canEndNow: true, blockReason: null,
      startsAt: '2026-11-06T07:00:00Z', endsAt: '2026-11-09T07:00:00Z', timeZone: 'America/Denver',
    },
  })
}

const earlyReturn = {
  endedAt: '2026-11-06T20:05:00Z', recordedAt: '2026-11-06T20:05:00Z',
  endedByName: 'Morgan Manager', note: 'Available starting now, including tonight.', timeZone: 'America/Denver',
}

function coverageWorkspace() {
  return {
    actionable: true,
    nonActionableReason: null,
    callOff: {
      id: callOffId,
      employeeId: absentEmployeeId,
      employeeName: 'Alex Guard',
      reason: 'Vehicle breakdown reported to Dispatch.',
      reportedAt: '2026-09-14T18:00:00.000Z',
      replacementNeeded: true,
    },
    shift: {
      id: shiftId,
      startsAt: '2026-09-15T00:00:00.000Z',
      endsAt: '2026-09-15T08:00:00.000Z',
      timeZone: 'America/Denver',
      title: 'Night security',
      location: 'Central Site',
      requiresArmed: false,
      isOpen: false,
    },
    coverageCase: null,
    candidates: [{
      id: replacementEmployeeId,
      name: 'Frankie Flex',
      employeeNumber: 'SYG-1042',
      employmentType: 'flex' as const,
      workClassification: 'flex',
      isFlex: true,
      available: true,
      noOverlap: true,
      armedReady: true,
      overtimeMinutes: 0,
      requiresOvertimeApproval: false,
      eligible: true,
      recommended: true,
      blockReason: null,
    }],
    actions: [],
    attendancePolicy: { pointsActive: false, message: 'No attendance-point policy is currently active.' },
    patrolFallback: { available: true, message: 'Dispatch can review this site for a one-night patrol plan.' },
  }
}

function renderPage(initialEntry = '/time-off?tab=call-offs', queryClient = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })) {
  return render(<QueryClientProvider client={queryClient}><MemoryRouter initialEntries={[initialEntry]}><RequestsPage /></MemoryRouter></QueryClientProvider>)
}

describe('Requests absence coverage workflow', () => {
  beforeEach(() => {
    HTMLDialogElement.prototype.showModal = vi.fn(function showModal(this: HTMLDialogElement) { this.open = true })
    HTMLDialogElement.prototype.close = vi.fn(function close(this: HTMLDialogElement) { this.open = false })
    dataMocks.getRequestCenter.mockResolvedValue(requestCenter())
    dataMocks.getSessionContextWithSignal.mockImplementation(async () => {
      const data = await dataMocks.getRequestCenter()
      return { employeeId: data.employeeId, accessGeneration: 1, timeZone: data.employeeTimeZone,
        permissions: data.permissions.canManage ? ['requests.manage'] : [] }
    })
    dataMocks.getTimeOffRequestPage.mockImplementation(async (input) => {
      const data = await dataMocks.getRequestCenter()
      const today = new Intl.DateTimeFormat('en-CA', { timeZone: data.employeeTimeZone ?? 'America/Denver', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date())
      const displayStatus = (row: TimeOffRequest) => row.earlyReturn ? 'ended_early' : row.status
      const upcoming = (row: TimeOffRequest) => !row.earlyReturn && row.ends_on >= today && ['pending', 'approved'].includes(row.status)
      const closed = (row: TimeOffRequest) => ['declined', 'withdrawn', 'canceled', 'ended_early'].includes(displayStatus(row))
      const rows: TimeOffRequest[] = data.timeOff.filter((row: TimeOffRequest) => !input.requestId || row.id === input.requestId)
      const count = (predicate: (row: TimeOffRequest) => boolean) => rows.filter(predicate).length
      const items = rows.filter((row: TimeOffRequest) => (!input.status || input.status === 'all' || displayStatus(row) === input.status)
        && (!input.bucket || input.bucket === 'all' || (input.bucket === 'pending' ? row.status === 'pending' : input.bucket === 'history' ? row.status !== 'pending' : input.bucket === 'upcoming' ? upcoming(row) : !upcoming(row))))
      return { employeeId: data.employeeId, employeeTimeZone: data.employeeTimeZone, permissions: data.permissions, items,
        counts: { all: rows.length, pending: count((row) => row.status === 'pending'), approved: count((row) => displayStatus(row) === 'approved'),
          declined: 0, withdrawn: 0, canceled: 0, endedEarly: 0, closed: count(closed), pastOrClosed: count((row) => row.ends_on < today || closed(row)), upcoming: count(upcoming), history: count((row) => !upcoming(row)) },
        page: { limit: input.limit ?? 20, total: items.length, currentCursor: {}, nextCursor: null, hasMore: false, asOf: '2026-11-12T00:00:00.000000Z' },
        filters: { search: '', status: input.status ?? 'all', bucket: input.bucket ?? 'all', requestId: input.requestId ?? null } }
    })
    dataMocks.getTimeOffRequestContext.mockResolvedValue({
      employee: {
        id: managerEmployeeId,
        employeeNumber: 'SYG-1000',
        name: 'Morgan Manager',
        employmentType: 'salary',
        timeZone: 'America/Denver',
        status: 'active',
      },
      allowedTypes: ['paid_vacation', 'sick_time', 'unpaid_time_off'],
      affectedShifts: [],
      requestedMinutes: 0,
      recentRequests: [],
    })
    dataMocks.getCallOffCoverageWorkspace.mockResolvedValue(coverageWorkspace())
    dataMocks.resolveCallOffCoverage.mockReset().mockResolvedValue({
      coverageCaseId: '50000000-0000-4000-8000-000000000001',
      status: 'assigned',
      coverageMode: 'assigned_guard',
      coverageShiftId: '20000000-0000-4000-8000-000000000002',
      announcementId: null,
      replacementAssignmentId: '60000000-0000-4000-8000-000000000001',
      idempotentReplay: false,
    })
    dataMocks.withdrawTimeOff.mockResolvedValue(undefined)
    dataMocks.submitTimeOffRequestV2.mockReset().mockResolvedValue(timeOffRequestId)
    dataMocks.releaseApprovedLeaveDates.mockReset().mockResolvedValue(undefined)
    dataMocks.cancelApprovedTimeOff.mockReset().mockResolvedValue(undefined)
    dataMocks.endApprovedTimeOffNow.mockReset().mockResolvedValue(undefined)
  })

  it('confirms the chosen published shift ID, not the assignment ID or a matching label', async () => {
    const user = userEvent.setup()
    const center = requestCenter()
    const otherShift = '20000000-0000-4000-8000-000000000099'
    dataMocks.reportCallOff.mockResolvedValue(callOffId)
    dataMocks.getRequestCenter.mockResolvedValue({
      ...center, role: 'guard', employeeId: absentEmployeeId, permissions: { canManage: false }, callOffs: [],
      upcomingAssignments: [
        { id: 'published-a', shift: center.callOffs[0].shift },
        { id: 'published-b', shift: { ...center.callOffs[0].shift, id: otherShift } },
      ],
    })
    renderPage('/requests?tab=call-offs')
    const selector = await screen.findByLabelText('Assigned shift')
    expect(within(selector).getAllByRole('option', { name: /Night security/ })).toHaveLength(2)
    await user.selectOptions(selector, 'published-b')
    await user.type(screen.getByLabelText('Reason'), 'Synthetic only')
    await user.click(screen.getByRole('button', { name: 'Review call-off' }))
    expect(dataMocks.reportCallOff).not.toHaveBeenCalled()
    await user.click(await screen.findByRole('button', { name: 'Confirm call-off' }))
    await waitFor(() => expect(dataMocks.reportCallOff).toHaveBeenCalledWith(otherShift, 'Synthetic only'))
    expect(dataMocks.reportCallOff).toHaveBeenCalledTimes(1)
  })

  it('shows McTester both dates for the same assignment through call-off review without submitting', async () => {
    const user = userEvent.setup()
    const center = requestCenter()
    const shift = { ...center.callOffs[0].shift, starts_at: '2026-09-15T04:30:00Z' }
    dataMocks.getRequestCenter.mockResolvedValue({
      ...center, role: 'guard', employeeId: absentEmployeeId, employeeTimeZone: 'America/New_York',
      permissions: { canManage: false }, callOffs: [], upcomingAssignments: [{ id: 'assignment-mctester', shift }],
    })
    renderPage()
    const selector = await screen.findByLabelText('Assigned shift')
    const option = within(selector).getByRole('option', { name: /Night security/ })
    expect(option).toHaveTextContent('Your time: Tue, 09/15/2026 · 12:30 AM (00:30) – 4:00 AM (04:00) EDT')
    expect(option).toHaveTextContent('Shift time: Mon, 09/14/2026 · 10:30 PM (22:30) – Tue, 09/15/2026 · 2:00 AM (02:00) MDT')
    await user.selectOptions(selector, 'assignment-mctester')
    await user.type(screen.getByLabelText('Reason'), 'Synthetic review only')
    await user.click(screen.getByRole('button', { name: 'Review call-off' }))
    const summary = await screen.findByRole('dialog', { name: 'Confirm this call-off' })
    expect(summary).toHaveTextContent(/Your time: Tue, 09\/15\/2026.*Shift time: Mon, 09\/14\/2026/)
    await user.click(within(summary).getByRole('button', { name: 'Go back' }))
    expect(selector).toHaveValue('assignment-mctester')
  })

  it.each([['Approve & assign', 'Confirm approval'], ['Decline', 'Confirm decline']])('keeps the requested decision specific after %s', async (action, confirmation) => {
    const center = requestCenter()
    const { shift, employee, employee_id } = center.callOffs[0]
    dataMocks.getRequestCenter.mockResolvedValue({
      ...center, callOffs: [], shiftRequests: [{
        id: '80000000-0000-4000-8000-000000000011', employee_id, status: 'pending', employee_note: null,
        decision_note: null, created_at: '2026-09-14T17:00:00.000Z', shift, employee,
      }],
    })
    renderPage('/time-off?tab=shift-requests')
    fireEvent.click(await screen.findByRole('button', { name: action }))
    const dialog = within(await screen.findByRole('dialog'))
    expect(dialog.getByRole('button', { name: confirmation })).toBeVisible()
    expect(dialog.queryByRole('button', { name: 'Confirm decision' })).toBeNull()
    fireEvent.change(dialog.getByRole('textbox'), { target: { value: 'Fixture note' } })
    expect(dialog.getByRole('button', { name: confirmation })).toBeVisible()
  })

  it('keeps manager time-off work in a dedicated review and decision-history view', async () => {
    dataMocks.getRequestCenter.mockResolvedValue({
      ...requestCenter(),
      callOffs: [],
      timeOff: [
        timeOffRequest(),
        timeOffRequest({
          id: '80000000-0000-4000-8000-000000000002',
          employee_id: managerEmployeeId,
          employee_number: 'SYG-1000',
          employee: { id: managerEmployeeId, first_name: 'Morgan', last_name: 'Manager', preferred_name: null },
        }),
        timeOffRequest({
          id: '80000000-0000-4000-8000-000000000003',
          status: 'approved',
          decision_note: 'Coverage is confirmed.',
          decided_at: '2026-09-29T16:00:00.000Z',
          decided_by_name: 'Taylor Supervisor',
        }),
      ],
    })

    renderPage('/time-off?tab=time-off')

    expect(await screen.findByRole('heading', { name: 'Pending Time Off review' })).toBeVisible()
    expect(screen.getByRole('heading', { name: 'Decision history' })).toBeVisible()
    expect(screen.getByRole('button', { name: /New time-off request/i })).toBeVisible()
    expect(await screen.findAllByText('1 published shift')).toHaveLength(3)
    expect(screen.getByText(/Your request is waiting for a different authorized reviewer/)).toBeVisible()
    expect(screen.getAllByRole('button', { name: 'Review request' })).toHaveLength(1)
    expect(screen.getByText('Coverage is confirmed.')).toBeVisible()
    expect(screen.getByText(/Taylor Supervisor/)).toBeVisible()
  })

  it('opens a manager time-off review from the canonical deep link', async () => {
    dataMocks.getRequestCenter.mockResolvedValue({
      ...requestCenter(),
      callOffs: [],
      timeOff: [timeOffRequest()],
    })
    dataMocks.getTimeOffReviewContext.mockResolvedValue({
      id: timeOffRequestId,
      employee: { id: absentEmployeeId, employeeNumber: 'SYG-1041', name: 'Alex Guard' },
      requestType: 'sick_time',
      employmentType: 'hourly',
      payTreatment: 'sick_policy',
      startsOn: '2026-10-12',
      endsOn: '2026-10-14',
      partialStart: null,
      partialEnd: null,
      returnOn: '2026-10-15',
      requestedMinutes: 960,
      reason: 'Medical appointment and recovery time.',
      status: 'pending',
      createdAt: '2026-09-28T15:00:00.000Z',
      affectedShifts: timeOffRequest().affected_shifts,
      decisionNote: null,
      decisionSnapshot: null,
    })

    renderPage(`/time-off?tab=time-off&request=${timeOffRequestId}`)

    expect(await screen.findByRole('heading', { name: 'Review Time-Off Request' })).toBeVisible()
    expect(await screen.findByText('Alex Guard')).toBeVisible()
    expect(screen.getByText('Return 10/15/2026')).toBeVisible()
  })

  it('releases a final date from Time Off and does not present the old return or affected shifts as current', async () => {
    const ctx = {
      ...timeOffRequest().cancellationContext, revision: 0, canReleaseDates: true, firstReleasableOn: '2099-10-12',
      remaining: [{ from: '2099-10-12', through: '2099-10-14', startsAt: '2099-10-12T06:00:00Z', endsAt: '2099-10-15T06:00:00Z' }],
    }
    const approved = timeOffRequest({status: 'approved', request_type: 'unpaid_time_off', pay_treatment: 'unpaid',
      starts_on: '2099-10-12', ends_on: '2099-10-14', return_on: '2099-10-15', cancellationContext: ctx,
      employee: { id: absentEmployeeId, first_name: 'Test', last_name: 'McTester', preferred_name: null }})
    dataMocks.getRequestCenter.mockResolvedValue({ ...requestCenter(), callOffs: [], timeOff: [approved] })
    dataMocks.releaseApprovedLeaveDates.mockImplementationOnce(async () => {
      dataMocks.getRequestCenter.mockResolvedValue({ ...requestCenter(), callOffs: [], timeOff: [{ ...approved, cancellationContext: {
        ...ctx, revision: 1, remaining: [{ ...ctx.remaining[0], through: '2099-10-13', endsAt: '2099-10-14T06:00:00Z' }],
        released: [{ from: '2099-10-14', through: '2099-10-14', recordedAt: '2099-10-01T12:00:00Z' }],
      }}] })
    })
    const user = userEvent.setup()
    renderPage('/time-off')
    expect(await screen.findByText('This leave has not started. Release just the dates you need, or cancel the entire request.')).toBeVisible()
    await user.click(await screen.findByRole('button', { name: 'Release selected dates' }))
    const dialog = screen.getByRole('dialog', { name: 'Release selected dates' })
    expect(dialog).toHaveTextContent('Test McTester')
    fireEvent.change(within(dialog).getByLabelText('First date to release'), { target: { value: '2099-10-14' } })
    await user.type(within(dialog).getByLabelText('Reason for releasing these dates'), 'Confirmed return')
    await user.click(within(dialog).getByRole('button', { name: 'Confirm date release' }))
    await user.click(await within(dialog).findByRole('button', { name: 'Done' }))
    expect(dataMocks.releaseApprovedLeaveDates).toHaveBeenCalledExactlyOnceWith({
      requestId: timeOffRequestId, employeeId: absentEmployeeId, revision: 0,
      from: '2099-10-14', through: '2099-10-14', reason: 'Confirmed return',
    })
    expect(dataMocks.cancelApprovedTimeOff).not.toHaveBeenCalled()
    expect(await screen.findByText('Still approved: 10/12/2099 – 10/13/2099')).toBeVisible()
    expect(screen.getByText('Released dates: 10/14/2099')).toBeVisible()
    expect(screen.getByText('Original expected return')).toBeVisible()
    expect(screen.getByText('Original requested time')).toBeVisible()
    expect(screen.getByText('Originally affected shifts')).toBeVisible()
  })

  it('confirms a reason before canceling approved leave and refreshes scheduling availability without assigning a shift', async () => {
    const approved = timeOffRequest({ status: 'approved', starts_on: '2099-10-12', ends_on: '2099-10-14', decision_note: 'Original coverage approval.' })
    dataMocks.getRequestCenter.mockResolvedValue({ ...requestCenter(), callOffs: [], timeOff: [approved] })
    const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
    const invalidate = vi.spyOn(client, 'invalidateQueries')
    const user = userEvent.setup()
    renderPage('/time-off', client)
    await user.click(await screen.findByRole('button', { name: 'Cancel approved time off' }))
    const dialog = screen.getByRole('dialog', { name: 'Cancel approved time off?' })
    const confirm = within(dialog).getByRole('button', { name: 'Confirm cancellation' })
    expect(confirm).toBeDisabled()
    expect(within(dialog).getByText(/does not assign a shift, change published schedules/)).toBeVisible()
    const reason = within(dialog).getByRole('textbox', { name: 'Cancellation reason' })
    await waitFor(() => expect(reason).toHaveFocus())
    await user.type(reason, 'Employee no longer needs the leave.')
    const cancellation = { canceledAt: '2026-11-05T18:00:00Z', canceledByName: 'Morgan Manager', note: 'Employee no longer needs the leave.' }
    dataMocks.getRequestCenter.mockResolvedValue({ ...requestCenter(), callOffs: [], timeOff: [{ ...approved, status: 'canceled', cancellation }] })
    await user.click(confirm)
    await waitFor(() => expect(dataMocks.cancelApprovedTimeOff).toHaveBeenCalledExactlyOnceWith(timeOffRequestId, cancellation.note))
    expect(await screen.findByText(/The employee can be considered for scheduling again/)).toBeVisible()
    expect(screen.getByText('Original coverage approval.')).toBeVisible()
    expect(screen.getByText(cancellation.note)).toBeVisible()
    expect(screen.queryByRole('dialog', { name: 'Cancel approved time off?' })).not.toBeInTheDocument()
    for (const key of ['request-center', 'weekly-schedule', 'personal-schedule-range', 'availability-workspace', 'scheduler-roster']) {
      expect(invalidate).toHaveBeenCalledWith({ queryKey: [key] })
    }
  })

  it('ends only the remaining leave using server eligibility and shows the exact cutoff without rewriting the approval', async () => {
    const approved = activeUnpaidLeave()
    dataMocks.getRequestCenter.mockResolvedValue({ ...requestCenter(), callOffs: [], timeOff: [approved] })
    const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
    const invalidate = vi.spyOn(client, 'invalidateQueries')
    const user = userEvent.setup()
    renderPage('/time-off', client)
    expect(await screen.findByText('End leave now means the employee is returning immediately. It releases all unused leave on this request.')).toBeVisible()
    await user.click(await screen.findByRole('button', { name: 'End leave now' }))
    expect(screen.queryByRole('button', { name: 'Cancel approved time off' })).not.toBeInTheDocument()
    const dialog = screen.getByRole('dialog', { name: 'End approved leave now?' })
    const reason = within(dialog).getByRole('textbox', { name: 'Early-return reason' })
    const confirm = within(dialog).getByRole('button', { name: 'Confirm end leave now' })
    await waitFor(() => expect(reason).toHaveFocus())
    expect(confirm).toBeDisabled()
    expect(within(dialog).getByText(/server records the end time when you confirm/)).toBeVisible()
    expect(within(dialog).getByText(/Leave time zone: America\/Denver/)).toBeVisible()
    expect(dialog.querySelector('input[type="date"], input[type="datetime-local"]')).toBeNull()
    await user.type(reason, earlyReturn.note)
    dataMocks.getRequestCenter.mockResolvedValue({ ...requestCenter(), callOffs: [], timeOff: [{ ...approved, earlyReturn }] })
    await user.click(confirm)
    await waitFor(() => expect(dataMocks.endApprovedTimeOffNow).toHaveBeenCalledExactlyOnceWith(timeOffRequestId, earlyReturn.note))
    expect(dataMocks.cancelApprovedTimeOff).not.toHaveBeenCalled()
    expect(await screen.findByText(/Leave ended now and its earlier approved portion was retained/)).toBeVisible()
    expect(screen.getByText('Original approval remains.')).toBeVisible()
    expect(screen.getByText('Originally approved: 11/06/2026 – 11/08/2026')).toBeVisible()
    expect(screen.getByText('11/06/2026, 1:05 PM MST')).toBeVisible()
    expect(screen.getByText('Ended early', { selector: '.status-badge' })).toBeVisible()
    expect(screen.queryByRole('button', { name: 'End leave now' })).not.toBeInTheDocument()
    for (const key of ['request-center', 'open-opportunities', 'weekly-schedule', 'personal-schedule-range', 'availability-workspace', 'scheduler-roster']) {
      expect(invalidate).toHaveBeenCalledWith({ queryKey: [key] })
    }
    await user.selectOptions(screen.getByRole('combobox', { name: 'Status' }), 'ended_early')
    expect(screen.getByText(earlyReturn.note)).toBeVisible()
    await user.selectOptions(screen.getByRole('combobox', { name: 'Status' }), 'approved')
    expect(screen.queryByText(earlyReturn.note)).not.toBeInTheDocument()
  })

  it('keeps an ended-early approved record in employee history instead of upcoming leave', async () => {
    dataMocks.getRequestCenter.mockResolvedValue({
      ...requestCenter(), employeeId: absentEmployeeId, permissions: { canManage: false }, callOffs: [],
      timeOff: [{ ...activeUnpaidLeave(), ends_on: '2099-11-08', earlyReturn }],
    })
    renderPage('/time-off')
    const history = (await screen.findByRole('heading', { name: 'Past and closed requests' })).closest('section')!
    const upcoming = screen.getByRole('heading', { name: 'Upcoming requests' }).closest('section')!
    expect(await within(history).findByText('Ended early')).toBeVisible()
    expect(within(upcoming).queryByText('Ended early')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'End leave now' })).not.toBeInTheDocument()
  })

  it.each([
    'Salary leave requires HR or Payroll reconciliation.',
    'Paid or unclassified leave requires HR reconciliation.',
    'This request is linked to an HR leave case.',
    'A locked payroll export requires reconciliation.',
  ])('honors the server reconciliation hold: %s', async (blockReason) => {
    const approved = activeUnpaidLeave()
    dataMocks.getRequestCenter.mockResolvedValue({ ...requestCenter(), callOffs: [], timeOff: [{ ...approved, cancellationContext: { ...approved.cancellationContext, canEndNow: false, blockReason } }] })
    renderPage('/time-off')
    expect(await screen.findByText(blockReason)).toBeVisible()
    expect(screen.queryByRole('button', { name: 'End leave now' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Cancel approved time off' })).not.toBeInTheDocument()
  })

  it('fails closed when leave-change eligibility is absent and never offers a manager their own early return', async () => {
    dataMocks.getRequestCenter.mockResolvedValue({ ...requestCenter(), callOffs: [], timeOff: [
      { ...activeUnpaidLeave(), cancellationContext: undefined },
      { ...activeUnpaidLeave(), id: '80000000-0000-4000-8000-000000000002', employee_id: managerEmployeeId },
    ] })
    renderPage('/time-off')
    expect(await screen.findByText(/Leave changes are unavailable until eligibility is verified/)).toBeVisible()
    expect(screen.queryByRole('button', { name: 'End leave now' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Cancel approved time off' })).not.toBeInTheDocument()
  })

  it('retains the early-return reason and prevents duplicate saves, then stops on an already-ended refresh', async () => {
    const approved = activeUnpaidLeave()
    dataMocks.getRequestCenter.mockResolvedValue({ ...requestCenter(), callOffs: [], timeOff: [approved] })
    let fail: (reason: Error) => void = () => undefined
    dataMocks.endApprovedTimeOffNow.mockImplementationOnce(() => new Promise<void>((_resolve, reject) => { fail = reject }))
    const user = userEvent.setup()
    renderPage('/time-off')
    await user.click(await screen.findByRole('button', { name: 'End leave now' }))
    const dialog = screen.getByRole('dialog', { name: 'End approved leave now?' })
    const reason = within(dialog).getByRole('textbox', { name: 'Early-return reason' })
    await waitFor(() => expect(reason).toHaveFocus())
    await user.type(reason, earlyReturn.note)
    await user.click(within(dialog).getByRole('button', { name: 'Confirm end leave now' }))
    expect(within(dialog).getByRole('button', { name: 'Ending leave…' })).toBeDisabled()
    expect(within(dialog).getByRole('button', { name: 'Keep approved time off' })).toBeDisabled()
    dataMocks.getRequestCenter.mockResolvedValue({ ...requestCenter(), callOffs: [], timeOff: [{ ...approved, earlyReturn }] })
    fail(new Error('Ending leave could not be confirmed. Refresh the request status before trying again.'))
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('Ending leave could not be confirmed.')
    expect(reason).toHaveValue(earlyReturn.note)
    expect(await within(dialog).findByText(/The refreshed record already ended early/)).toBeVisible()
    expect(within(dialog).getByRole('button', { name: 'Confirm end leave now' })).toBeDisabled()
    expect(dataMocks.endApprovedTimeOffNow).toHaveBeenCalledTimes(1)
    await user.click(within(dialog).getByRole('button', { name: 'Close' }))
    expect(dialog).not.toBeInTheDocument()
  })

  it.each([false, true])('never offers approved self-cancellation when manager is %s', async (canManage) => {
    dataMocks.getRequestCenter.mockResolvedValue({ ...requestCenter(), employeeId: absentEmployeeId, permissions: { canManage }, callOffs: [], timeOff: [timeOffRequest({ status: 'approved' })] })
    renderPage('/time-off')
    expect(await screen.findByText('Medical appointment and recovery time.')).toBeVisible()
    expect(screen.queryByRole('button', { name: 'Cancel approved time off' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Withdraw request' })).not.toBeInTheDocument()
  })

  it('holds salary cancellation for Payroll reconciliation with a clear explanation', async () => {
    dataMocks.getRequestCenter.mockResolvedValue({ ...requestCenter(), callOffs: [], timeOff: [timeOffRequest({ status: 'approved', employment_type_snapshot: 'salary', cancellationContext: undefined })] })
    renderPage('/time-off')
    expect(await screen.findByText(/Salary time off requires HR or Payroll reconciliation/)).toBeVisible()
    expect(screen.queryByRole('button', { name: 'Cancel approved time off' })).not.toBeInTheDocument()
  })

  it('retains the cancellation reason on failure and disables duplicate submissions while saving', async () => {
    dataMocks.getRequestCenter.mockResolvedValue({ ...requestCenter(), callOffs: [], timeOff: [timeOffRequest({ status: 'approved' })] })
    let fail: (reason: Error) => void = () => undefined
    dataMocks.cancelApprovedTimeOff.mockImplementationOnce(() => new Promise<void>((_resolve, reject) => { fail = reject }))
    const user = userEvent.setup()
    renderPage('/time-off')
    await user.click(await screen.findByRole('button', { name: 'Cancel approved time off' }))
    const dialog = screen.getByRole('dialog', { name: 'Cancel approved time off?' })
    const reason = within(dialog).getByRole('textbox', { name: 'Cancellation reason' })
    await waitFor(() => expect(reason).toHaveFocus())
    await user.type(reason, 'Employee changed plans.')
    await user.click(within(dialog).getByRole('button', { name: 'Confirm cancellation' }))
    expect(within(dialog).getByRole('button', { name: 'Canceling…' })).toBeDisabled()
    expect(within(dialog).getByRole('button', { name: 'Keep approved time off' })).toBeDisabled()
    fail(new Error('Cancellation could not be confirmed. Refresh the request status before trying again.'))
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('Cancellation could not be confirmed.')
    expect(reason).toHaveValue('Employee changed plans.')
    expect(dataMocks.cancelApprovedTimeOff).toHaveBeenCalledTimes(1)
  })

  it('does not resubmit when a failed response is followed by a refreshed already-canceled record', async () => {
    const approved = timeOffRequest({ status: 'approved' })
    dataMocks.getRequestCenter.mockResolvedValue({ ...requestCenter(), callOffs: [], timeOff: [approved] })
    dataMocks.cancelApprovedTimeOff.mockRejectedValueOnce(new Error('Cancellation could not be confirmed. Refresh the request status before trying again.'))
    const user = userEvent.setup()
    renderPage('/time-off')
    await user.click(await screen.findByRole('button', { name: 'Cancel approved time off' }))
    const dialog = screen.getByRole('dialog', { name: 'Cancel approved time off?' })
    const reason = within(dialog).getByRole('textbox', { name: 'Cancellation reason' })
    await waitFor(() => expect(reason).toHaveFocus())
    await user.type(reason, 'Employee changed plans.')
    dataMocks.getRequestCenter.mockResolvedValue({ ...requestCenter(), callOffs: [], timeOff: [{ ...approved, status: 'canceled', cancellation: { canceledAt: '2026-11-05T18:00:00Z', canceledByName: 'Morgan Manager', note: 'Employee changed plans.' } }] })
    await user.click(within(dialog).getByRole('button', { name: 'Confirm cancellation' }))
    expect(await within(dialog).findByText(/The refreshed record is already canceled/)).toBeVisible()
    expect(within(dialog).getByRole('button', { name: 'Confirm cancellation' })).toBeDisabled()
    await user.click(within(dialog).getByRole('button', { name: 'Confirm cancellation' }))
    expect(dataMocks.cancelApprovedTimeOff).toHaveBeenCalledTimes(1)
    await user.click(within(dialog).getByRole('button', { name: 'Close' }))
    expect(screen.queryByRole('dialog', { name: 'Cancel approved time off?' })).not.toBeInTheDocument()
  })

  it('highlights a completed manager deep link without opening a stale decision form', async () => {
    const completedRequestId = '80000000-0000-4000-8000-000000000009'
    dataMocks.getTimeOffReviewContext.mockClear()
    dataMocks.getRequestCenter.mockResolvedValue({
      ...requestCenter(),
      callOffs: [],
      timeOff: [timeOffRequest({
        id: completedRequestId,
        status: 'approved',
        decision_note: 'Coverage is confirmed.',
      })],
    })

    const { container } = renderPage(`/time-off?tab=time-off&request=${completedRequestId}`)

    expect(await screen.findByText('Coverage is confirmed.')).toBeVisible()
    await waitFor(() => expect(container.querySelector(`#request-${completedRequestId}`)).toHaveClass('time-off-record--highlighted'))
    expect(screen.queryByRole('heading', { name: 'Review Time-Off Request' })).not.toBeInTheDocument()
    expect(dataMocks.getTimeOffReviewContext).not.toHaveBeenCalled()
  })

  it('highlights an employee deep link without treating it as a review action', async () => {
    dataMocks.getTimeOffReviewContext.mockClear()
    dataMocks.getRequestCenter.mockResolvedValue({
      ...requestCenter(),
      employeeId: absentEmployeeId,
      role: 'guard',
      permissions: { canManage: false },
      callOffs: [],
      timeOff: [timeOffRequest()],
    })

    const { container } = renderPage(`/time-off?tab=time-off&request=${timeOffRequestId}`)

    expect(await screen.findByText('Medical appointment and recovery time.')).toBeVisible()
    await waitFor(() => expect(container.querySelector(`#request-${timeOffRequestId}`)).toHaveClass('time-off-record--highlighted'))
    expect(screen.queryByRole('heading', { name: 'Review Time-Off Request' })).not.toBeInTheDocument()
    expect(dataMocks.getTimeOffReviewContext).not.toHaveBeenCalled()
  })

  it('confirms before an employee withdraws a pending request', async () => {
    dataMocks.getRequestCenter.mockResolvedValue({
      ...requestCenter(),
      employeeId: absentEmployeeId,
      role: 'guard',
      permissions: { canManage: false },
      callOffs: [],
      timeOff: [timeOffRequest()],
    })
    const user = userEvent.setup()
    renderPage('/time-off')

    await user.click(await screen.findByRole('button', { name: 'Withdraw request' }))
    const dialog = screen.getByRole('dialog', { name: 'Withdraw time-off request?' })
    expect(within(dialog).getByText('10/12/2026 – 10/14/2026')).toBeVisible()
    await user.click(within(dialog).getByRole('button', { name: 'Withdraw request' }))

    await waitFor(() => expect(dataMocks.withdrawTimeOff).toHaveBeenCalledWith(timeOffRequestId))
    expect(await screen.findByText(/was withdrawn and remains in your history/)).toBeVisible()
  })

  it('keeps raw withdrawal errors out of the Time Off workspace', async () => {
    dataMocks.getRequestCenter.mockResolvedValue({
      ...requestCenter(),
      employeeId: absentEmployeeId,
      role: 'guard',
      permissions: { canManage: false },
      callOffs: [],
      timeOff: [timeOffRequest()],
    })
    dataMocks.withdrawTimeOff.mockRejectedValueOnce(new Error('PostgREST 500: private.time_off_secret was unavailable'))
    const user = userEvent.setup()
    renderPage('/time-off')

    await user.click(await screen.findByRole('button', { name: 'Withdraw request' }))
    const dialog = screen.getByRole('dialog', { name: 'Withdraw time-off request?' })
    await user.click(within(dialog).getByRole('button', { name: 'Withdraw request' }))

    expect(await within(dialog).findByText('The request could not be withdrawn. Refresh its status and try again.')).toBeVisible()
    expect(screen.queryByText(/private\.time_off_secret/i)).not.toBeInTheDocument()
  })

  it('uses the viewer employee zone when grouping requests at an Eastern and Denver date boundary', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2099-10-12T04:30:00.000Z'))
    try {
      dataMocks.getRequestCenter.mockResolvedValue({
        ...requestCenter(),
        employeeId: absentEmployeeId,
        employeeTimeZone: 'America/New_York',
        role: 'guard',
        permissions: { canManage: false },
        callOffs: [],
        timeOff: [timeOffRequest({
          starts_on: '2099-10-11',
          ends_on: '2099-10-11',
          status: 'approved',
          reason: 'Eastern boundary request.',
        })],
      })

      renderPage('/time-off')

      const historySection = (await screen.findByRole('heading', { name: 'Past and closed requests' })).closest('section')
      const upcomingSection = screen.getByRole('heading', { name: 'Upcoming requests' }).closest('section')
      expect(historySection).not.toBeNull()
      expect(upcomingSection).not.toBeNull()
      expect(await within(historySection!).findByText('Eastern boundary request.')).toBeVisible()
      expect(within(upcomingSection!).queryByText('Eastern boundary request.')).not.toBeInTheDocument()
    } finally {
      vi.useRealTimers()
    }
  })

  it('defaults new request dates to today in the viewer employee zone', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2099-10-12T04:30:00.000Z'))
    try {
      dataMocks.getRequestCenter.mockResolvedValue({
        ...requestCenter(),
        employeeTimeZone: 'America/New_York',
        callOffs: [],
      })
      dataMocks.getTimeOffRequestContext.mockResolvedValue({
        employee: {
          id: managerEmployeeId,
          employeeNumber: 'SYG-1000',
          name: 'Morgan Manager',
          employmentType: 'salary',
          timeZone: 'America/New_York',
          status: 'active',
        },
        allowedTypes: ['paid_vacation', 'sick_time', 'unpaid_time_off'],
        affectedShifts: [],
        requestedMinutes: 0,
        recentRequests: [],
      })
      const user = userEvent.setup()
      renderPage('/time-off')

      await user.click(await screen.findByRole('button', { name: /New time-off request/i }))
      const firstDay = await screen.findByLabelText('First day off')
      expect(firstDay).toHaveValue('2099-10-12')
      expect(firstDay).toHaveAttribute('min', '2099-10-12')
    } finally {
      vi.useRealTimers()
    }
  })

  it('requires a deliberate treatment even after reopening, and submits exactly the selected unpaid type once after a date change', async () => {
    const user = userEvent.setup()
    const guard = {
      employee: { id: managerEmployeeId, name: 'Test McTester', employmentType: 'hourly', timeZone: 'America/Denver' },
      affectedShifts: [], requestedMinutes: null, allowedTypes: ['sick_time', 'unpaid_time_off'],
    }
    dataMocks.getTimeOffRequestContext.mockResolvedValue(guard)
    renderPage('/time-off?new=time-off')
    const submit = await screen.findByRole('button', { name: 'Submit Time-Off Request' })
    expect(submit).toBeDisabled()
    expect(screen.getByRole('radio', { name: /Sick Time/ })).not.toBeChecked()
    await user.click(screen.getByRole('radio', { name: /Unpaid Time Off/ }))
    fireEvent.change(screen.getByLabelText('Last day off'), { target: { value: '2099-02-11' } })
    fireEvent.change(screen.getByLabelText('First day off'), { target: { value: '2099-02-10' } })
    await waitFor(() => expect(submit).toBeEnabled())
    expect(screen.getByText(/Unpaid Time Off · 02\/10\/2099 – 02\/11\/2099 · Unpaid time off/)).toBeVisible()
    expect(screen.getByRole('radio', { name: /Unpaid Time Off/ })).toBeChecked()
    const form = submit.closest('form')!
    fireEvent.submit(form)
    fireEvent.submit(form)
    expect(await screen.findByRole('heading', { name: 'Time-off request submitted' })).toBeVisible()
    expect(dataMocks.submitTimeOffRequestV2).toHaveBeenCalledTimes(1)
    expect(dataMocks.submitTimeOffRequestV2).toHaveBeenCalledWith(expect.objectContaining({
      requestType: 'unpaid_time_off', startsOn: '2099-02-10', endsOn: '2099-02-11',
    }))
    expect(screen.getByText('Unpaid Time Off')).toBeVisible()
    await user.click(screen.getByRole('button', { name: 'Done' }))
    await user.click(screen.getByRole('button', { name: /New time-off request/i }))
    expect(await screen.findByRole('button', { name: 'Submit Time-Off Request' })).toBeDisabled()
  })

  it('never substitutes another treatment after delayed eligibility changes or form submission during refresh', async () => {
    const user = userEvent.setup()
    renderPage('/time-off?new=time-off')
    await user.click(await screen.findByRole('radio', { name: /Paid Vacation/ }))
    const submit = screen.getByRole('button', { name: 'Submit Time-Off Request' })
    let finish!: (value: unknown) => void
    dataMocks.getTimeOffRequestContext.mockReturnValueOnce(new Promise(resolve => { finish = resolve }))
    fireEvent.change(screen.getByLabelText('Last day off'), { target: { value: '2099-02-11' } })
    expect(submit).toBeDisabled()
    fireEvent.submit(submit.closest('form')!)
    finish({ employee: { id: managerEmployeeId, name: 'Test McTester' }, affectedShifts: [], allowedTypes: ['sick_time', 'unpaid_time_off'] })
    expect(await screen.findByText(/previous choice is no longer available/)).toBeVisible()
    expect(submit).toBeDisabled()
    expect(screen.getByRole('radio', { name: /Sick Time/ })).not.toBeChecked()
    expect(dataMocks.submitTimeOffRequestV2).not.toHaveBeenCalled()
  })

  it('uses the authoritative DST-aware requested minutes for a spring-forward partial day', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-03-08T05:15:00.000Z'))
    try {
      dataMocks.getRequestCenter.mockResolvedValue({
        ...requestCenter(),
        employeeTimeZone: 'America/New_York',
        callOffs: [],
      })
      type Context = Awaited<ReturnType<typeof dataMocks.getTimeOffRequestContext>>
      let resolveExactPreview: ((context: Context) => void) | undefined
      const context = (requestedMinutes: number): Context => ({
        employee: {
          id: managerEmployeeId,
          employeeNumber: 'SYG-1000',
          name: 'Morgan Manager',
          employmentType: 'salary',
          timeZone: 'America/New_York',
          status: 'active',
        },
        allowedTypes: ['paid_vacation', 'sick_time', 'unpaid_time_off'],
        affectedShifts: [],
        requestedMinutes,
        recentRequests: [],
      })
      dataMocks.getTimeOffRequestContext.mockImplementation((
        _startsOn: string,
        _endsOn: string,
        partialStart: string | null,
        partialEnd: string | null,
      ) => {
        if (partialStart === '00:30' && partialEnd === '04:30') {
          return new Promise<Context>((resolve) => { resolveExactPreview = resolve })
        }
        return Promise.resolve(context(partialStart && partialEnd ? 240 : 0))
      })
      const user = userEvent.setup()
      renderPage('/time-off')

      await user.click(await screen.findByRole('button', { name: /New time-off request/i }))
      await user.click(await screen.findByRole('radio', { name: /Unpaid Time Off/ }))
      await user.click(await screen.findByRole('checkbox', { name: 'Part of one day' }))
      fireEvent.change(screen.getByLabelText('Start time'), { target: { value: '00:30' } })
      fireEvent.change(screen.getByLabelText('End time'), { target: { value: '04:30' } })

      await waitFor(() => expect(dataMocks.getTimeOffRequestContext).toHaveBeenLastCalledWith(
        '2026-03-08',
        '2026-03-08',
        '00:30',
        '04:30',
      ))
      const submitButton = screen.getByRole('button', { name: 'Submit Time-Off Request' })
      expect(submitButton).toBeDisabled()
      resolveExactPreview?.(context(180))
      expect(await screen.findByText('3 hr')).toBeVisible()
      expect(screen.queryByText('4 hr')).not.toBeInTheDocument()
      await waitFor(() => expect(submitButton).toBeEnabled())
    } finally {
      vi.useRealTimers()
    }
  })

  it('walks a manager through preserving and assigning coverage', async () => {
    const user = userEvent.setup()
    renderPage()

    await user.click(await screen.findByRole('button', { name: 'Review coverage' }))
    expect(await screen.findByText('The original schedule will not disappear')).toBeVisible()
    await user.click(screen.getByRole('button', { name: 'Continue' }))
    await user.click(screen.getByText('Coverage already found'))
    await user.click(screen.getByText('Frankie Flex'))
    await user.click(screen.getByRole('button', { name: 'Continue' }))
    await user.type(screen.getByLabelText('Required management note'), 'Frankie confirmed availability with Dispatch.')
    await user.click(screen.getByRole('button', { name: 'Save coverage plan' }))

    await waitFor(() => expect(dataMocks.resolveCallOffCoverage).toHaveBeenCalledWith(
      expect.objectContaining({
        callOffId,
        mode: 'assigned_guard',
        replacementEmployeeId,
        allowOvertime: false,
        reason: 'Frankie confirmed availability with Dispatch.',
      }),
      expect.anything(),
    ))
    expect(await screen.findByText('Replacement assigned and original schedule preserved.')).toBeVisible()
  })

  it('shows history without coverage actions after the live response window closes', async () => {
    dataMocks.getCallOffCoverageWorkspace.mockResolvedValue({
      ...coverageWorkspace(),
      actionable: false,
      nonActionableReason: 'The live coverage window ended one hour after the scheduled shift.',
      candidates: [],
      patrolFallback: { available: false, message: 'Coverage is closed.' },
    })
    const user = userEvent.setup()
    renderPage()

    await user.click(await screen.findByRole('button', { name: 'Review coverage' }))

    expect(await screen.findByRole('heading', { name: 'This coverage window is closed' })).toBeVisible()
    expect(screen.getByText('The live coverage window ended one hour after the scheduled shift.')).toBeVisible()
    expect(screen.queryByRole('button', { name: 'Continue' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Save coverage plan' })).not.toBeInTheDocument()
    expect(dataMocks.resolveCallOffCoverage).not.toHaveBeenCalled()
  })

  it('shows every qualified non-Flex employee after the Flex recommendations', async () => {
    const baseWorkspace = coverageWorkspace()
    const flexCandidates = Array.from({ length: 15 }, (_, index) => ({
      ...baseWorkspace.candidates[0],
      id: `70000000-0000-4000-8000-${String(index).padStart(12, '0')}`,
      name: `Flex Guard ${String(index + 1).padStart(2, '0')}`,
      employeeNumber: `SYG-F${index + 1}`,
    }))
    dataMocks.getCallOffCoverageWorkspace.mockResolvedValue({
      ...baseWorkspace,
      candidates: [
        ...flexCandidates,
        {
          ...baseWorkspace.candidates[0],
          id: '70000000-0000-4000-8000-000000000101',
          name: 'Regular Available Guard',
          employeeNumber: 'SYG-R101',
          employmentType: 'hourly',
          workClassification: null,
          isFlex: false,
        },
      ],
    })

    const user = userEvent.setup()
    renderPage()

    await user.click(await screen.findByRole('button', { name: 'Review coverage' }))
    await user.click(screen.getByRole('button', { name: 'Continue' }))
    await user.click(screen.getByText('Coverage already found'))

    expect(screen.getByRole('heading', { name: 'Recommended Flex' })).toBeVisible()
    expect(screen.getByRole('heading', { name: 'Available employees' })).toBeVisible()
    expect(screen.getByText('Regular Available Guard')).toBeVisible()
    expect(screen.getByText('SYG-R101 · hourly · No shift conflict · No projected overtime')).toBeVisible()
    expect(screen.getByText('16', { selector: '.coverage-candidate-summary strong' })).toBeVisible()
    expect(screen.getByText(/eligible for this shift/, { selector: '.coverage-candidate-summary span' })).toBeVisible()
  })

  it('requires acknowledgement before continuing with an overtime candidate', async () => {
    const baseWorkspace = coverageWorkspace()
    dataMocks.getCallOffCoverageWorkspace.mockResolvedValue({
      ...baseWorkspace,
      candidates: [{
        ...baseWorkspace.candidates[0],
        id: '70000000-0000-4000-8000-000000000201',
        name: 'Qualified Overtime Guard',
        employeeNumber: 'SYG-OT1',
        overtimeMinutes: 150,
        requiresOvertimeApproval: true,
        recommended: false,
        blockReason: 'This assignment would create scheduled overtime.',
      }],
    })

    const user = userEvent.setup()
    renderPage()

    await user.click(await screen.findByRole('button', { name: 'Review coverage' }))
    await user.click(screen.getByRole('button', { name: 'Continue' }))
    await user.click(screen.getByText('Coverage already found'))
    await user.click(screen.getByText('Qualified Overtime Guard'))

    const continueButton = screen.getByRole('button', { name: 'Continue' })
    expect(continueButton).toBeDisabled()
    await user.click(screen.getByText('Overtime is approved for this replacement'))
    expect(continueButton).toBeEnabled()
  })
})
