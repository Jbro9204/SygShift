import { MutationCache, QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { TimeOperationsWorkspace } from '../data/timeOperations'
import { TimeOperationsPage } from './TimeOperationsPage'

const employeeId = 'd1000000-0000-4000-8000-000000000001'
const postId = 'd2000000-0000-4000-8000-000000000001'
const shiftId = 'd3000000-0000-4000-8000-000000000001'
const manualEntry = {
  id: 'd4000000-0000-4000-8000-000000000001', employeeId, employeeName: 'DST Test Guard',
  workDate: '2026-11-01', clockInAt: '2026-11-01T08:30:47.125Z', clockOutAt: '2026-11-01T10:30:42.321Z',
  shiftId, postId, reason: 'Original test entry.', notes: null, approvalStatus: 'approved',
  createdBy: 'Test reviewer', createdAt: '2026-11-01T11:00:00.000Z', lastEditedBy: null, lastEditedAt: null, history: [],
}
const state = vi.hoisted(() => ({
  workspace: {} as TimeOperationsWorkspace,
  create: vi.fn(), rpc: vi.fn(), adjustment: vi.fn(), callOff: vi.fn(), resolve: vi.fn(),
}))

vi.mock('../lib/supabase', () => ({ isSupabaseConfigured: true, getSupabaseClient: () => ({ rpc: state.rpc }) }))
vi.mock('../data/auth', () => ({ getSessionContext: async () => ({ employeeId: 'd1000000-0000-4000-8000-000000000001', permissions: ['time.manage'] }) }))
vi.mock('../pages/RequestsPage', () => ({ CoverageWorkflowDialog: () => null }))
vi.mock('../data/timekeeping', async (original) => ({
  ...await original<typeof import('../data/timekeeping')>(),
  getPendingTimeEventCorrections: async () => [],
}))
vi.mock('../data/timeOperations', async (original) => ({
  ...await original<typeof import('../data/timeOperations')>(),
  getMissingTimeRequestWorkspace: async () => ({ requests: [] }),
  getTimekeepingOperationsWorkspace: async () => state.workspace,
  createManualTimeEntry: state.create,
  submitTimeAdjustmentRequest: state.adjustment,
  reportEmployeeCallOff: state.callOff,
  resolveOperationalException: state.resolve,
}))

function renderPage(onMutate?: () => Promise<void>) {
  render(<QueryClientProvider client={new QueryClient({
    defaultOptions: { queries: { retry: false } },
    mutationCache: onMutate ? new MutationCache({ onMutate }) : undefined,
  })}>
    <MemoryRouter><TimeOperationsPage /></MemoryRouter>
  </QueryClientProvider>)
}

beforeEach(() => {
  HTMLDialogElement.prototype.showModal = vi.fn(function showModal(this: HTMLDialogElement) { this.open = true })
  HTMLDialogElement.prototype.close = vi.fn(function close(this: HTMLDialogElement) { this.open = false })
  state.create.mockReset().mockResolvedValue({ id: 'new-entry' })
  state.rpc.mockReset().mockResolvedValue({ data: { id: manualEntry.id, warningCodes: [], lastEditedAt: '2026-11-02T12:00:00Z' }, error: null })
  state.adjustment.mockReset().mockResolvedValue({ id: 'request' })
  state.callOff.mockReset().mockResolvedValue({ id: 'call-off' })
  state.resolve.mockReset().mockResolvedValue(null)
  state.workspace = {
    adjustmentRequestActions: [], adjustmentRequests: [], alerts: [], callOffReports: [],
    canCreateManualEntry: true, canEditManualEntry: true, canReportCallOff: true,
    canResolveExceptions: false, canReviewAdjustments: true, canViewOperations: true,
    employees: [{ id: employeeId, name: 'DST Test Guard', username: 'dst-test', employmentType: 'hourly', timeZone: 'America/Denver' }],
    exceptions: [], manualEntries: [],
    posts: [{ id: postId, siteId: postId, postName: 'Test post', siteName: 'DST Test Site', siteCode: 'DST', timeZone: 'America/Denver' }],
    serverTimestamp: '2026-11-01T13:30:47.125Z',
    shifts: [{ shiftId, employeeId, startsAt: '2026-11-01T00:00:00.000Z', endsAt: '2026-11-01T13:00:00.000Z', timeZone: 'America/Denver', location: 'DST Test Site', postId }],
  }
})

describe('Time Operations manual DST boundaries', () => {
  function openMissedStart() {
    state.workspace.canResolveExceptions = true
    state.workspace.exceptions = [{
      id: 'exception-a', employeeId, employeeName: 'DST Test Guard', shiftId, status: 'unresolved',
      exceptionCode: 'missing_clock_in', severity: 'blocking', location: 'DST Test Site', sourceTimeEventId: null,
      scheduledStartAt: state.workspace.shifts[0].startsAt, scheduledEndAt: state.workspace.shifts[0].endsAt,
      resolutionMethod: null, resolutionNote: null, resolvedAt: null, resolvedBy: null, detectedAt: '2026-11-01T00:15:00Z',
    }]
  }

  it('requires a deliberate, audited operational decision and links to the Mountain start day without creating punches', async () => {
    openMissedStart()
    renderPage()
    fireEvent.click(await screen.findByRole('button', { name: 'Review' }))
    const dialog = within(await screen.findByRole('dialog'))
    expect(dialog.getByRole('link', { name: 'Check payroll blockers' })).toHaveAttribute('href',
      `/time/review?from=2026-10-31&through=2026-10-31&employee=${employeeId}`)
    const save = dialog.getByRole('button', { name: 'Save resolution' })
    expect(save).toBeDisabled()
    fireEvent.change(dialog.getByLabelText('Resolution'), { target: { value: 'resolved_adjustment' } })
    expect(save).toBeDisabled()
    fireEvent.change(dialog.getByLabelText('Documented reason'), { target: { value: 'Verified correction in punch history.' } })
    fireEvent.click(save)
    await waitFor(() => expect(state.resolve).toHaveBeenCalledWith(expect.objectContaining({
      id: 'exception-a', method: 'resolved_adjustment', action: 'resolved', note: 'Verified correction in punch history.',
    }), expect.anything()))
    expect(state.create).not.toHaveBeenCalled()
    expect(await screen.findByText(/Operational decision recorded/)).toBeVisible()
  })

  it('only offers a matching missed start and clears the pair and authorizations when changing employees', async () => {
    openMissedStart()
    const other = 'd1000000-0000-4000-8000-000000000002'
    state.workspace.employees.push({ id: other, name: 'Other Guard', username: 'other', employmentType: 'hourly' })
    const missedStart = state.workspace.exceptions[0]
    state.workspace.exceptions.push(
      { ...missedStart, id: 'wrong-shift', shiftId: 'old-shift' },
      { ...missedStart, id: 'wrong-employee', employeeId: other },
      { ...missedStart, id: 'wrong-type', exceptionCode: 'automatic_clock_out' },
      { ...missedStart, id: 'closed', status: 'resolved' },
    )
    renderPage()
    fireEvent.click(await screen.findByRole('button', { name: 'Add manual time' }))
    const dialog = within(await screen.findByRole('dialog'))
    fireEvent.change(dialog.getByLabelText('Employee'), { target: { value: employeeId } })
    expect(dialog.queryByLabelText('Exception being resolved')).toBeNull()
    fireEvent.change(dialog.getByLabelText('Related scheduled shift'), { target: { value: shiftId } })
    expect(dialog.getByLabelText('Work date')).toHaveValue('2026-10-31')
    const exceptions = dialog.getByLabelText('Exception being resolved')
    expect(within(exceptions).getAllByRole('option').map((option) => option.getAttribute('value'))).toEqual(['', 'exception-a'])
    fireEvent.change(exceptions, { target: { value: 'exception-a' } })
    fireEvent.change(dialog.getByLabelText('Clock-in'), { target: { value: '2026-10-31T18:00' } })
    fireEvent.change(dialog.getByLabelText('Entry reason'), { target: { value: 'Original employee shift' } })
    fireEvent.click(dialog.getByRole('checkbox'))
    fireEvent.change(dialog.getByLabelText('Employee'), { target: { value: other } })
    expect(dialog.getByLabelText('Clock-in')).toHaveValue('')
    expect(dialog.getByLabelText('Entry reason')).toHaveValue('')
    expect(dialog.queryByLabelText('Exception being resolved')).toBeNull()
    expect(dialog.getByRole('checkbox')).not.toBeChecked()
    expect(state.create).not.toHaveBeenCalled()
  })
  it('requires the selected occurrence before adding manual time and sends that exact instant', async () => {
    renderPage()
    fireEvent.click(await screen.findByRole('button', { name: 'Add manual time' }))
    const dialog = within(await screen.findByRole('dialog'))
    fireEvent.change(dialog.getByLabelText('Employee'), { target: { value: employeeId } })
    fireEvent.change(dialog.getByLabelText(/^Site \/ post/), { target: { value: postId } })
    fireEvent.change(dialog.getByLabelText('Work date'), { target: { value: '2026-11-01' } })
    fireEvent.change(dialog.getByLabelText('Clock-in', { exact: true }), { target: { value: '2026-11-01T01:30' } })
    expect(dialog.getByText(/employee’s Mountain time\. Site time is for reference only/)).toBeVisible()
    expect(dialog.getByText(/This time occurs twice in Mountain Time/)).toBeVisible()
    expect(dialog.queryByText(/America\//)).toBeNull()
    expect(dialog.getByText(/^Choose the site and post/)).toHaveTextContent(/^Choose the site and post where the employee worked\. Use a general patrol post only for a general patrol assignment\.$/)
    fireEvent.change(dialog.getByLabelText('Clock-out', { exact: true }), { target: { value: '2026-11-01T03:30' } })
    fireEvent.change(dialog.getByLabelText('Entry reason'), { target: { value: 'Controlled DST regression.' } })
    expect(dialog.getByRole('button', { name: 'Save manual entry' })).toBeDisabled()
    fireEvent.click(dialog.getByRole('checkbox'))
    fireEvent.click(dialog.getByRole('button', { name: 'Save manual entry' }))
    expect(state.create).not.toHaveBeenCalled()
    fireEvent.change(dialog.getByRole('combobox', { name: 'Clock-in clock occurrence' }), { target: { value: '2026-11-01T08:30:00.000Z' } })
    fireEvent.click(dialog.getByRole('checkbox'))
    fireEvent.click(dialog.getByRole('button', { name: 'Save manual entry' }))
    await waitFor(() => expect(state.create).toHaveBeenCalledWith(expect.objectContaining({
      clockInAt: '2026-11-01T08:30:00.000Z', clockOutAt: '2026-11-01T10:30:00.000Z',
    })))
  })

  it('keeps a spring-gap manual entry in its modal without sending a mutation', async () => {
    renderPage()
    fireEvent.click(await screen.findByRole('button', { name: 'Add manual time' }))
    const element = await screen.findByRole('dialog')
    const dialog = within(element)
    fireEvent.change(dialog.getByLabelText('Employee'), { target: { value: employeeId } })
    fireEvent.change(dialog.getByLabelText(/^Site \/ post/), { target: { value: postId } })
    fireEvent.change(dialog.getByLabelText('Clock-in', { exact: true }), { target: { value: '2026-03-08T02:30' } })
    fireEvent.change(dialog.getByLabelText('Clock-out', { exact: true }), { target: { value: '2026-03-08T04:30' } })
    fireEvent.change(dialog.getByLabelText('Entry reason'), { target: { value: 'Controlled gap regression.' } })
    fireEvent.submit(element.querySelector('form')!)
    expect(await dialog.findByRole('alert')).toHaveTextContent('does not exist')
    expect(state.create).not.toHaveBeenCalled()
    expect(dialog.getByLabelText('Clock-in', { exact: true })).toHaveValue('2026-03-08T02:30')
  })

  it.each([
    { originalShift: shiftId, change: 'reason only' },
    { originalShift: shiftId, change: 'clock-out' },
    { originalShift: null, change: 'unlinked Site/Post' },
  ])('keeps shift ownership and original second-fold seconds when editing $change', async ({ originalShift, change }) => {
    const alternatePost = 'd2000000-0000-4000-8000-000000000002'
    state.workspace.posts.push({ ...state.workspace.posts[0], id: alternatePost, postName: 'Other location' })
    const lastEditedAt = change === 'clock-out' ? '2026-11-01T11:07:03.123456+00:00' : null
    state.workspace.manualEntries = [{ ...manualEntry, shiftId: originalShift, lastEditedAt }]
    renderPage()
    fireEvent.click(await screen.findByRole('button', { name: 'Edit' }))
    const dialog = within(await screen.findByRole('dialog'))
    expect(dialog.getByRole('combobox', { name: 'Clock-in clock occurrence' })).toHaveValue('2026-11-01T08:30:00.000Z')
    const assignment = dialog.getByLabelText('Related scheduled shift')
    expect(assignment).toBeDisabled()
    expect(assignment).toHaveValue(originalShift ?? '')
    expect(within(assignment).getAllByRole('option')).toHaveLength(1)
    const location = dialog.getByLabelText(/^Site \/ post/)
    if (originalShift) {
      expect(location).toBeDisabled()
      expect(dialog.getByText(/pair stays on its original shift/)).toBeVisible()
      if (change === 'clock-out') fireEvent.change(dialog.getByLabelText('Clock-out'), { target: { value: '2026-11-01T04:30' } })
    } else {
      expect(location).toBeEnabled()
      expect(dialog.getByText(/pair stays unlinked/)).toBeVisible()
      fireEvent.change(location, { target: { value: alternatePost } })
    }
    fireEvent.change(dialog.getByLabelText('Edit reason'), { target: { value: `Verified change: ${change}.` } })
    expect(dialog.getByRole('button', { name: 'Save correction' })).toBeDisabled()
    fireEvent.click(dialog.getByRole('checkbox'))
    fireEvent.click(dialog.getByRole('button', { name: 'Save correction' }))
    await waitFor(() => expect(state.rpc).toHaveBeenCalledWith('edit_manual_time_entry_checked', {
      target_manual_entry_id: manualEntry.id,
      expected_clock_in_at: manualEntry.clockInAt, expected_clock_out_at: manualEntry.clockOutAt,
      expected_last_edited_at: lastEditedAt,
      target_shift_id: originalShift, target_post_id: originalShift ? postId : alternatePost,
      target_clock_in_at: manualEntry.clockInAt, target_clock_out_at: change === 'clock-out' ? '2026-11-01T11:30:00.000Z' : manualEntry.clockOutAt,
      target_reason: `Verified change: ${change}.`, target_notes: null, target_confirm_warnings: false,
    }))
    expect(await screen.findByText(/Manual time correction saved/)).toBeVisible()
  })

  it('edits a historical pair missing from the picker in employee time, with an updating site preview and retained link', async () => {
    state.workspace.shifts = []
    state.workspace.manualEntries = [{ ...manualEntry, employeeTimeZone: 'America/Denver',
      linkedShiftAvailable: true, linkedShiftTimeZone: 'America/Chicago', linkedShiftStart: manualEntry.clockInAt }]
    renderPage()
    fireEvent.click(await screen.findByRole('button', { name: 'Edit' }))
    const dialog = within(await screen.findByRole('dialog'))
    expect(dialog.getByText(/employee’s Mountain time/)).toBeVisible()
    expect(dialog.queryByText(/America\//)).toBeNull()
    expect(dialog.getByLabelText('Related scheduled shift')).toHaveValue(shiftId)
    expect(dialog.getByLabelText('Clock-out')).toHaveValue('2026-11-01T03:30')
    fireEvent.change(dialog.getByLabelText('Clock-out'), { target: { value: '2026-11-01T04:30' } })
    expect(dialog.getByText(/Site time: .*5:30.*CST/)).toBeVisible()
    fireEvent.change(dialog.getByLabelText('Edit reason'), { target: { value: 'Verified historical shift' } })
    fireEvent.click(dialog.getByRole('checkbox'))
    fireEvent.click(dialog.getByRole('button', { name: 'Save correction' }))
    await waitFor(() => expect(state.rpc).toHaveBeenCalledWith('edit_manual_time_entry_checked', expect.objectContaining({
      target_shift_id: shiftId, target_clock_in_at: manualEntry.clockInAt, target_clock_out_at: '2026-11-01T11:30:00.000Z',
    })))
  })

  it('does not submit a canceled historical pair or detach the original shift', async () => {
    state.workspace.shifts = []
    state.workspace.manualEntries = [{ ...manualEntry, linkedShiftAvailable: false }]
    renderPage()
    fireEvent.click(await screen.findByRole('button', { name: 'Edit' }))
    const dialog = within(await screen.findByRole('dialog'))
    expect(dialog.getByRole('alert')).toHaveTextContent('Ask Payroll')
    fireEvent.click(dialog.getByRole('checkbox'))
    expect(dialog.getByRole('button', { name: 'Save correction' })).toBeDisabled()
    expect(state.rpc).not.toHaveBeenCalled()
  })

  it('blocks retry of a stale pair and opens fresh values without carrying the discarded edit forward', async () => {
    state.workspace.manualEntries = [manualEntry]
    const message = 'This manual entry changed. Close this window and reopen the updated entry before saving.'
    state.rpc.mockResolvedValueOnce({ data: null, error: { code: '23514', message } })
    renderPage()
    fireEvent.click(await screen.findByRole('button', { name: 'Edit' }))
    const element = await screen.findByRole('dialog')
    const dialog = within(element)
    fireEvent.change(dialog.getByLabelText('Edit reason'), { target: { value: 'Discarded draft' } })
    fireEvent.click(dialog.getByRole('checkbox'))
    state.workspace = { ...state.workspace, manualEntries: [{ ...manualEntry, clockOutAt: '2026-11-01T11:30:00Z', lastEditedAt: '2026-11-01T11:45:00Z' }] }
    fireEvent.click(dialog.getByRole('button', { name: 'Save correction' }))
    expect(await dialog.findByRole('alert')).toHaveTextContent(message)
    expect(dialog.getByRole('button', { name: 'Save correction' })).toBeDisabled()
    fireEvent.submit(element.querySelector('form')!)
    expect(state.rpc).toHaveBeenCalledTimes(1)
    fireEvent.click(dialog.getByRole('button', { name: 'Cancel' }))
    fireEvent.click(screen.getByRole('button', { name: 'Edit' }))
    const reopened = within(await screen.findByRole('dialog'))
    expect(reopened.getByLabelText('Clock-out')).toHaveValue('2026-11-01T04:30')
    expect(reopened.getByLabelText('Edit reason')).toHaveValue('')
    expect(reopened.getByRole('checkbox')).not.toBeChecked()
  })

  it('never grants blanket warning approval for a new or changed manual entry', async () => {
    const warning = new Error('Confirmation required: unusually_long_shift')
    state.create.mockRejectedValueOnce(warning).mockRejectedValueOnce(warning)
    renderPage()
    fireEvent.click(await screen.findByRole('button', { name: 'Add manual time' }))
    const dialog = within(await screen.findByRole('dialog'))
    fireEvent.change(dialog.getByLabelText('Employee'), { target: { value: employeeId } })
    fireEvent.change(dialog.getByLabelText(/^Site \/ post/), { target: { value: postId } })
    fireEvent.change(dialog.getByLabelText('Work date'), { target: { value: '2026-10-31' } })
    fireEvent.change(dialog.getByLabelText('Clock-in'), { target: { value: '2026-10-31T06:00' } })
    fireEvent.change(dialog.getByLabelText('Clock-out'), { target: { value: '2026-10-31T22:00' } })
    fireEvent.change(dialog.getByLabelText('Entry reason'), { target: { value: 'Reported shift' } })
    const save = dialog.getByRole('button', { name: 'Save manual entry' })
    for (const attempt of [0, 1]) {
      expect(save).toBeDisabled()
      fireEvent.click(dialog.getByRole('checkbox'))
      fireEvent.click(save)
      expect(await dialog.findByRole('alert')).toHaveTextContent('unusually long shift')
      expect(state.create.mock.calls[attempt][0].confirmWarnings).toBe(false)
      expect(save).toBeDisabled()
      if (attempt === 0) {
        fireEvent.click(dialog.getByRole('checkbox'))
        fireEvent.change(dialog.getByLabelText('Clock-out'), { target: { value: '2026-10-31T21:00' } })
        expect(dialog.queryByRole('alert')).toBeNull()
      }
    }
    fireEvent.click(dialog.getByRole('checkbox'))
    fireEvent.click(save)
    await waitFor(() => expect(state.create.mock.calls[2][0].confirmWarnings).toBe(true))
  })

  it('requires another confirmation when a manual edit discloses a warning', async () => {
    state.workspace.manualEntries = [manualEntry]
    state.rpc.mockResolvedValueOnce({ data: null, error: { message: 'Confirmation required: outside_scheduled_shift' } })
    renderPage()
    fireEvent.click(await screen.findByRole('button', { name: 'Edit' }))
    const dialog = within(await screen.findByRole('dialog'))
    fireEvent.change(dialog.getByLabelText('Edit reason'), { target: { value: 'Checked shift' } })
    const save = dialog.getByRole('button', { name: 'Save correction' })
    fireEvent.click(dialog.getByRole('checkbox'))
    fireEvent.click(save)
    expect(await dialog.findByRole('alert')).toHaveTextContent('outside scheduled shift')
    expect(state.rpc.mock.calls[0][1].target_confirm_warnings).toBe(false)
    expect(save).toBeDisabled()
    fireEvent.click(dialog.getByRole('checkbox'))
    fireEvent.click(save)
    await waitFor(() => expect(state.rpc.mock.calls[1][1].target_confirm_warnings).toBe(true))
  })

  it('requires an audited reason and locks the paired void action to the selected snapshot', async () => {
    state.workspace.manualEntries = [{ ...manualEntry, employeeId: 'd1000000-0000-4000-8000-000000000002' }]
    state.rpc.mockResolvedValueOnce({ data: { id: manualEntry.id, voided: true }, error: null })
    renderPage()
    fireEvent.click(await screen.findByRole('button', { name: 'Void pair' }))
    const dialog = within(await screen.findByRole('dialog'))
    const save = dialog.getByRole('button', { name: 'Void both punches' })
    expect(save).toBeDisabled()
    fireEvent.change(dialog.getByLabelText(/^Reason for voiding/), { target: { value: 'Duplicate pair verified.' } })
    expect(save).toBeDisabled()
    fireEvent.click(dialog.getByRole('checkbox'))
    fireEvent.click(save)
    await waitFor(() => expect(state.rpc).toHaveBeenCalledWith('void_manual_time_entry_checked', {
      target_manual_entry_id: manualEntry.id, target_reason: 'Duplicate pair verified.',
      expected_clock_in_at: manualEntry.clockInAt, expected_clock_out_at: manualEntry.clockOutAt, expected_last_edited_at: null,
    }))
    expect(await screen.findByText(/Both punches voided/)).toBeVisible()
  })

  it('blocks future manual edits even when confirmed and disallows self-void', async () => {
    state.workspace.manualEntries = [manualEntry]
    renderPage()
    fireEvent.click(await screen.findByRole('button', { name: 'Edit' }))
    expect(screen.queryByRole('button', { name: 'Void pair' })).toBeNull()
    const dialog = within(await screen.findByRole('dialog'))
    fireEvent.change(dialog.getByLabelText('Clock-out'), { target: { value: '2026-11-01T06:47' } })
    fireEvent.change(dialog.getByLabelText('Edit reason'), { target: { value: 'Future time test.' } })
    fireEvent.click(dialog.getByRole('checkbox'))
    fireEvent.click(dialog.getByRole('button', { name: 'Save correction' }))
    expect(await dialog.findByRole('alert')).toHaveTextContent('15 minutes')
    expect(state.rpc).not.toHaveBeenCalled()
  })

  it('preserves the trusted second-fold call-received instant when its field is unchanged', async () => {
    state.workspace.serverTimestamp = '2026-11-01T08:30:47.125Z'
    renderPage()
    fireEvent.click(await screen.findByRole('button', { name: 'Report Sick / Call-Off' }))
    const dialog = within(await screen.findByRole('dialog'))
    fireEvent.change(dialog.getByLabelText('Employee'), { target: { value: employeeId } })
    fireEvent.change(dialog.getByLabelText('Scheduled shift'), { target: { value: shiftId } })
    fireEvent.change(dialog.getByLabelText('Reason', { exact: true }), { target: { value: 'Controlled call-received regression.' } })
    fireEvent.click(dialog.getByRole('button', { name: 'Record call-off' }))
    await waitFor(() => expect(state.callOff).toHaveBeenCalledWith(expect.objectContaining({ callReceivedAt: '2026-11-01T08:30:47.125Z' })))
  })

  it('records the explicitly chosen occurrence on an adjustment request without approving time', async () => {
    renderPage()
    fireEvent.click(await screen.findByRole('button', { name: 'Request a time change' }))
    const dialog = within(await screen.findByRole('dialog'))
    fireEvent.change(dialog.getByLabelText('Scheduled shift (optional)'), { target: { value: shiftId } })
    fireEvent.change(dialog.getByLabelText('Work date'), { target: { value: '2026-11-01' } })
    fireEvent.change(dialog.getByLabelText('Requested clock-in', { exact: true }), { target: { value: '2026-11-01T01:15' } })
    fireEvent.change(dialog.getByRole('combobox', { name: 'Requested clock-in clock occurrence' }), { target: { value: '2026-11-01T08:15:00.000Z' } })
    fireEvent.change(dialog.getByLabelText('Requested clock-out', { exact: true }), { target: { value: '2026-11-01T03:30' } })
    fireEvent.change(dialog.getByLabelText('Reason', { exact: true }), { target: { value: 'Controlled second-fold request.' } })
    fireEvent.click(dialog.getByRole('button', { name: 'Submit request' }))
    await waitFor(() => expect(state.adjustment).toHaveBeenCalledWith(expect.objectContaining({
      requestedClockInAt: '2026-11-01T08:15:00.000Z', requestedClockOutAt: '2026-11-01T10:30:00.000Z',
    })))
    expect(state.rpc).not.toHaveBeenCalled()
    expect(state.create).not.toHaveBeenCalled()
  })

  it('binds a queued save to its submitted employee, zone, values, and warning confirmation', async () => {
    const otherEmployeeId = 'd1000000-0000-4000-8000-000000000002'
    const otherPostId = 'd2000000-0000-4000-8000-000000000002'
    state.workspace.employees.push({ id: otherEmployeeId, name: 'Other Test Guard', username: 'other-test', employmentType: 'hourly' })
    state.workspace.posts.push({ id: otherPostId, siteId: otherPostId, postName: 'Eastern post', siteName: 'Eastern Test Site', timeZone: 'America/New_York' })
    let release!: () => void
    const gate = new Promise<void>((resolve) => { release = resolve })
    const onMutate = vi.fn(() => gate)
    renderPage(onMutate)
    fireEvent.click(await screen.findByRole('button', { name: 'Add manual time' }))
    const element = await screen.findByRole('dialog')
    const dialog = within(element)
    const employee = dialog.getByLabelText('Employee')
    const post = dialog.getByLabelText(/^Site \/ post/)
    const clockIn = dialog.getByLabelText('Clock-in', { exact: true })
    fireEvent.change(employee, { target: { value: employeeId } })
    fireEvent.change(post, { target: { value: postId } })
    fireEvent.change(clockIn, { target: { value: '2026-11-01T01:30' } })
    fireEvent.change(dialog.getByRole('combobox', { name: 'Clock-in clock occurrence' }), { target: { value: '2026-11-01T08:30:00.000Z' } })
    fireEvent.change(dialog.getByLabelText('Clock-out', { exact: true }), { target: { value: '2026-11-01T03:30' } })
    fireEvent.change(dialog.getByLabelText('Entry reason'), { target: { value: 'Queued snapshot regression.' } })
    fireEvent.click(dialog.getByRole('checkbox'))
    fireEvent.click(dialog.getByRole('button', { name: 'Save manual entry' }))
    fireEvent.submit(element.querySelector('form')!)
    await waitFor(() => expect(onMutate).toHaveBeenCalledTimes(1))
    expect(element.querySelector('form')).toHaveAttribute('inert')
    expect(state.create).not.toHaveBeenCalled()
    // Force late events to test snapshot binding even though real interaction is inert while saving.
    fireEvent.change(employee, { target: { value: otherEmployeeId } })
    fireEvent.change(post, { target: { value: otherPostId } })
    fireEvent.change(clockIn, { target: { value: '2026-11-01T03:00' } })
    await act(async () => { release() })
    expect(state.create).toHaveBeenCalledTimes(1)
    await waitFor(() => expect(state.create).toHaveBeenCalledWith(expect.objectContaining({
      employeeId, postId, shiftId: null, confirmWarnings: false,
      clockInAt: '2026-11-01T08:30:00.000Z', clockOutAt: '2026-11-01T10:30:00.000Z',
    })))
  })
})
