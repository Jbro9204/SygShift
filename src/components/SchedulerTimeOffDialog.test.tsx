import { onlineManager, QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { SchedulerTimeOffDialog } from './SchedulerTimeOffDialog'

const api = vi.hoisted(() => ({ page: vi.fn(), cancel: vi.fn(), end: vi.fn() }))
vi.mock('../data/requests', () => ({
  getTimeOffRequestPage: api.page, cancelApprovedTimeOff: api.cancel, endApprovedTimeOffNow: api.end,
}))

const props = {
  viewerId: 'manager', employeeId: 'target', employeeName: 'Test Guard', employeeNumber: 'TEST-1',
  startsAt: '2099-12-24T05:00:00Z', endsAt: '2099-12-24T13:00:00Z',
  onClose: vi.fn(), onResolved: vi.fn().mockResolvedValue(undefined),
}
const context = {
  phase: 'future', canCancel: true, canEndNow: false, blockReason: null, timeZone: 'America/Denver',
  startsAt: '2099-12-24T07:00:00Z', endsAt: '2099-12-28T07:00:00Z',
}
const row = {
  id: 'one', status: 'approved', employee_id: 'target', starts_on: '2099-12-24', ends_on: '2099-12-27',
  cancellationContext: context, request_type: 'unpaid_time_off', reason: 'Sensitive details',
}
function page(items: unknown[]) {
  return { items, permissions: { canManage: true }, employeeId: 'manager', page: { nextCursor: null } }
}
function mount(options = {}) {
  const client = new QueryClient()
  render(<QueryClientProvider client={client}><SchedulerTimeOffDialog {...props} {...options} /></QueryClientProvider>)
  return client
}
async function startCancel() {
  fireEvent.click(await screen.findByRole('button', { name: 'Cancel approved time off' }))
  expect(screen.getByRole('button', { name: 'Confirm cancellation' })).toBeDisabled()
  fireEvent.change(screen.getByLabelText('Cancellation reason'), { target: { value: '  Canceled by employee  ' } })
  return screen.getByRole('button', { name: 'Confirm cancellation' })
}

beforeEach(() => {
  vi.clearAllMocks()
  api.page.mockReset().mockResolvedValue(page([row]))
  api.cancel.mockReset().mockResolvedValue(undefined)
  api.end.mockReset().mockResolvedValue(undefined)
  HTMLDialogElement.prototype.showModal = vi.fn(function (this: HTMLDialogElement) { this.open = true })
  HTMLDialogElement.prototype.close = vi.fn(function (this: HTMLDialogElement) { this.open = false })
})

describe('Scheduler time off', () => {
  it('never queues a cancellation while offline or replays it on reconnect', async () => {
    mount()
    const confirm = await startCancel()
    try {
      onlineManager.setOnline(false)
      fireEvent.click(confirm)
      expect(await screen.findByText(/change could not be confirmed/)).toBeVisible()
      expect(api.cancel).not.toHaveBeenCalled()
    } finally {
      onlineManager.setOnline(true)
    }
    await waitFor(() => expect(confirm).toBeEnabled())
    expect(api.cancel).not.toHaveBeenCalled()
    expect(api.end).not.toHaveBeenCalled()
  })

  it('follows the cursor, matches exact ID and overnight overlap, and cancels only the confirmed request', async () => {
    api.page.mockResolvedValueOnce({
      ...page([
        { ...row, employee_id: 'other', id: 'other' },
        { ...row, id: 'before', cancellationContext: { ...context, startsAt: '2099-12-24T00:00:00Z', endsAt: props.startsAt } },
        { ...row, id: 'after', cancellationContext: { ...context, startsAt: props.endsAt } },
      ]), page: { nextCursor: { id: 'after' } },
    }).mockResolvedValueOnce(page([row])).mockResolvedValueOnce(page([row])).mockResolvedValue(page([]))
    const client = mount({ coverageSummary: 'Another guard is assigned.' })
    const confirm = await startCancel()
    expect(screen.getByText('Another guard is assigned.')).toBeInTheDocument()
    expect(screen.getByText(/12\/24\/2099 – 12\/27\/2099/)).toBeInTheDocument()
    expect(JSON.stringify(client.getQueryCache().getAll().map(query => query.state.data))).not.toContain('Sensitive details')
    expect(api.page).toHaveBeenNthCalledWith(2, expect.objectContaining({ search: 'TEST-1', employeeId: 'manager', cursor: { id: 'after' } }))
    expect(api.cancel).not.toHaveBeenCalled()
    fireEvent.click(confirm)
    expect(await screen.findByText('Time off canceled.')).toBeInTheDocument()
    expect(api.page).toHaveBeenNthCalledWith(3, expect.objectContaining({ requestId: 'one', employeeId: 'manager' }))
    expect(api.cancel).toHaveBeenCalledExactlyOnceWith('one', 'Canceled by employee')
    expect(api.end).not.toHaveBeenCalled()
    expect(props.onResolved).toHaveBeenCalledTimes(1)
    fireEvent.click(screen.getByRole('button', { name: 'Back to shift' }))
    expect(props.onClose).toHaveBeenCalledTimes(1)
  })

  it('matches a later selected window without including a gap and ends only an in-progress request', async () => {
    const inProgress = { ...row, cancellationContext: { ...context, phase: 'in_progress', canCancel: false, canEndNow: true } }
    api.page.mockResolvedValueOnce(page([
      inProgress,
      { ...row, id: 'gap', cancellationContext: { ...context, startsAt: '2099-12-23T05:00:00Z', endsAt: '2099-12-23T08:00:00Z' } },
    ])).mockResolvedValueOnce(page([inProgress])).mockResolvedValue(page([]))
    mount({ startsAt: '2099-12-22T01:00:00Z', endsAt: '2099-12-22T11:00:00Z', additionalWindows: [props] })
    const end = await screen.findByRole('button', { name: 'End leave now' })
    expect(screen.queryByText('Cancel approved time off')).toBeNull()
    fireEvent.click(end)
    fireEvent.change(screen.getByLabelText('Early-return reason'), { target: { value: '   ' } })
    expect(screen.getByText('Confirm end leave now')).toBeDisabled()
    fireEvent.change(screen.getByLabelText('Early-return reason'), { target: { value: 'Returned' } })
    fireEvent.click(screen.getByText('Confirm end leave now'))
    expect(await screen.findByText('Leave ended.')).toBeInTheDocument()
    expect(api.end).toHaveBeenCalledExactlyOnceWith('one', 'Returned')
    expect(api.cancel).not.toHaveBeenCalled()
  })

  it('blocks self-service and does not load any information', async () => {
    mount({ viewerId: 'target' })
    expect(screen.getByText(/Another authorized reviewer/)).toBeInTheDocument()
    expect(api.page).not.toHaveBeenCalled()
  })

  it('retains the confirmed result if a roster refresh fails and returns to the employee week', async () => {
    api.page.mockResolvedValueOnce(page([row])).mockResolvedValueOnce(page([row])).mockResolvedValue(page([]))
    props.onResolved.mockRejectedValueOnce(new Error('Roster offline'))
    mount({ weekOnly: true })
    const button = await startCancel()
    fireEvent.click(button)
    fireEvent.click(button)
    expect(await screen.findByText('Time off canceled.')).toBeInTheDocument()
    expect(screen.getByText(/Availability could not be rechecked/)).toBeInTheDocument()
    expect(api.cancel).toHaveBeenCalledTimes(1)
    fireEvent.click(screen.getByText('Back to schedule'))
    expect(props.onClose).toHaveBeenCalledTimes(1)
  })

  it('rechecks an ambiguous write without automatically retrying it', async () => {
    api.page.mockResolvedValueOnce(page([row])).mockResolvedValueOnce(page([row])).mockResolvedValue(page([]))
    api.cancel.mockRejectedValueOnce(new Error('Failed response'))
    mount()
    fireEvent.click(await startCancel())
    expect(await screen.findByText(/change could not be confirmed/)).toBeInTheDocument()
    expect(screen.getByText('Confirm cancellation')).toBeDisabled()
    expect(api.cancel).toHaveBeenCalledTimes(1)
    expect(props.onResolved).toHaveBeenCalledTimes(1)
  })

  it('preserves payroll and HR blocks and shows the server explanation', async () => {
    api.page.mockResolvedValue(page([{ ...row, cancellationContext: { ...context, canCancel: false, blockReason: 'Locked payroll' } }]))
    mount()
    expect(await screen.findByText('Locked payroll')).toBeInTheDocument()
    expect(screen.queryByText('Cancel approved time off')).toBeNull()
  })

  it.each([
    { ...page([row]), employeeId: 'someone else' },
    { ...page([row]), permissions: { canManage: false } },
    page([{ ...row, employee_id: 'different' }]),
    page([{ ...row, status: 'canceled' }]),
    page([{ ...row, cancellationContext: { ...context, endsAt: '2099-12-31T07:00:00Z' } }]),
    page([{ ...row, cancellationContext: { ...context, phase: 'in_progress', canCancel: false, canEndNow: true } }]),
  ])('rejects a changed request or lost access before mutation %#', async fresh => {
    api.page.mockResolvedValueOnce(page([row])).mockResolvedValueOnce(fresh)
    mount()
    fireEvent.click(await startCancel())
    expect(await screen.findByText(/change could not be confirmed/)).toBeInTheDocument()
    expect(api.cancel).not.toHaveBeenCalled()
    expect(api.end).not.toHaveBeenCalled()
    expect(screen.getByLabelText('Cancellation reason')).toHaveValue('  Canceled by employee  ')
  })

  it('does not expose unverified data and recovers after a lookup failure', async () => {
    api.page.mockRejectedValueOnce(new Error('Private internal detail'))
    mount()
    expect(await screen.findByText(/Could not verify/)).toBeInTheDocument()
    expect(screen.queryByText(/Private internal detail/)).toBeNull()
    fireEvent.click(screen.getByText('Refresh requests'))
    await waitFor(() => expect(screen.getByText('Cancel approved time off')).toBeInTheDocument())
  })
})
