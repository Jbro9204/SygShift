import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { TimeMaintenanceWorkbench, type TimeMaintenanceFocusRequest } from './TimePage'

const mocks = vi.hoisted(() => ({
  add: vi.fn(), correct: vi.fn(), move: vi.fn(), restore: vi.fn(), saved: vi.fn(),
  events: [] as Array<Record<string, unknown>>,
}))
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
  ...shift, employeeId, id: 'start', employeeName: 'Test Alpha', username: 'alpha', kind: 'clock_in',
  occurrenceKey: 'occurrence', assignmentAnchor: shift.startsAt, effectiveAt: shift.startsAt, recordedAt: shift.startsAt,
  pendingCorrectionCount: 0, source: 'web', voided: false, payrollCategory: 'regular', payrollCategoryLabel: 'Regular',
}
const end = {
  ...start, id: 'end', kind: 'clock_out', effectiveAt: shift.endsAt, recordedAt: shift.endsAt,
  latestAction: 'automatic_clock_out',
}

vi.mock('../lib/supabase', () => ({ isSupabaseConfigured: true }))
vi.mock('../data/auth', () => ({ getSessionContext: async () => ({ employeeId: 'manager', role: 'admin', permissions: ['time.manage'], hasMfa: true }) }))
vi.mock('../data/timekeeping', async (original) => ({
  ...await original<typeof import('../data/timekeeping')>(),
  getTeamAttendanceSummary: async () => ({ rows: [] }),
  getLiveTimeRoster: async () => ({ rows: [] }),
  getTimekeepingReview: async () => ({ rows: [], pendingCorrections: [], ...period }),
  getTimeMaintenance: async () => ({
    ...period, operationalTimeZone: 'America/Denver', serverTimestamp: '2026-11-02T16:00:00.000Z',
    employees: [{ id: employeeId, displayName: 'Test Alpha', username: 'alpha' }, { id: 'beta', displayName: 'Test Beta', username: 'beta' }],
    events: mocks.events,
  }),
  getTimeMaintenanceLocationOptions: async () => [],
  getTimeMaintenanceShiftOptions: async () => [
    shift, { ...shift, shiftId: 'south', postName: 'South' },
    { ...shift, shiftId: 'unassigned', postName: 'West', selectedEmployeeAssigned: false },
  ],
  supervisorRecordTimeEvent: mocks.add,
  supervisorCorrectTimeEvent: mocks.correct,
  reconcileTimecardPunch: mocks.move,
  restoreTimecardPunch: mocks.restore,
}))

function mount(locked = true, focusRequest: Partial<TimeMaintenanceFocusRequest> | null = locked ? { shiftId: shift.shiftId } : null) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  const invalidate = vi.spyOn(client, 'invalidateQueries')
  render(<QueryClientProvider client={client}><MemoryRouter>
    <TimeMaintenanceWorkbench defaultDate={day} defaultPeriod={period} initialEmployeeId={employeeId}
      lockEmployeeFilter={locked} onSaved={mocks.saved}
      focusRequest={focusRequest ? { ...period, employeeId, requestId: 1, ...focusRequest } : null} />
  </MemoryRouter></QueryClientProvider>)
  return { client, invalidate }
}

async function editor(buttonName = 'Correct punch') {
  fireEvent.click(await screen.findByRole('button', { name: buttonName }))
  return within(await screen.findByRole('dialog', { name: 'Correct punch' }))
}

describe('Supervisor timecard workflows', () => {
  it('opens the focused ledger without a second payroll review, keeping verified totals available on demand', async () => {
    const { client } = mount()
    const load = await screen.findByRole('button', { name: 'Show verified totals' })
    const key = ['time-maintenance-review-summary', day, day]
    expect(client.getQueryState(key)?.fetchStatus).toBe('idle')
    expect(client.getQueryState(key)?.dataUpdateCount).toBe(0)
    expect(client.getQueryState(['time-maintenance-overview', day, day])?.dataUpdateCount).toBe(0)
    expect(screen.queryByLabelText('Time maintenance totals')).not.toBeInTheDocument()
    fireEvent.click(load)
    expect(await screen.findByLabelText('Time maintenance totals')).toBeVisible()
    expect(client.getQueryState(key)?.dataUpdateCount).toBe(1)
  })

  beforeEach(() => {
    HTMLDialogElement.prototype.showModal = vi.fn(function showModal(this: HTMLDialogElement) { this.open = true })
    HTMLDialogElement.prototype.close = vi.fn(function close(this: HTMLDialogElement) { this.open = false })
    HTMLElement.prototype.scrollIntoView = vi.fn()
    mocks.events = [start]
    mocks.add.mockReset().mockResolvedValue(end)
    mocks.correct.mockReset().mockResolvedValue({})
    mocks.move.mockReset().mockResolvedValue(true)
    mocks.restore.mockReset().mockResolvedValue(true)
    mocks.saved.mockReset()
  })

  it('locks the requested employee and scheduled workday, offering only the missing overnight endpoint', async () => {
    const { invalidate } = mount()
    await waitFor(() => expect(screen.getByLabelText('Punch type')).toHaveValue('clock_out'))
    expect(screen.getByLabelText('Employee')).toBeDisabled()
    expect(screen.getByLabelText('Workday')).toBeDisabled()
    expect(screen.getByLabelText('Punch date')).toHaveValue('2026-11-01')
    expect(screen.getByText(/Estimated worked time: 9h 0m/)).toBeInTheDocument()
    fireEvent.change(screen.getByLabelText('Reason'), { target: { value: 'Verified actual time' } })
    fireEvent.click(screen.getByRole('button', { name: 'Add time event' }))
    await waitFor(() => expect(mocks.saved).toHaveBeenCalledOnce())
    expect(mocks.add).toHaveBeenCalledWith(expect.objectContaining({
      employeeId, kind: 'clock_out', shiftId: shift.shiftId, effectiveAt: shift.endsAt,
    }))
    for (const key of ['time-operations-workspace', 'time-command-operations-workspace', 'daily-attendance-review', 'time-exceptions-review', 'time-operations-shell-alerts']) {
      expect(invalidate).toHaveBeenCalledWith({ queryKey: [key] })
    }
  })

  it('never offers a second endpoint for a closed occurrence, but lets a manager correct the automatic out', async () => {
    mocks.events = [end, start]
    mount()
    const timeline = within(await screen.findByRole('region', { name: 'Current timecards' }))
    expect(timeline.queryByText(/Add missing/)).not.toBeInTheDocument()
    fireEvent.click(timeline.getByRole('button', { name: /Automatic/ }))
    const dialog = within(await screen.findByRole('dialog', { name: 'Correct punch' }))
    fireEvent.change(dialog.getByLabelText('New time / Mountain'), { target: { value: '05:30' } })
    fireEvent.change(dialog.getByLabelText('Reason'), { target: { value: 'Correct actual end' } })
    fireEvent.click(dialog.getByRole('button', { name: 'Save corrected punch' }))
    await waitFor(() => expect(mocks.correct).toHaveBeenCalledOnce())
    expect(mocks.correct).toHaveBeenCalledWith(expect.objectContaining({
      timeEventId: 'end', expectedAt: shift.endsAt, expectedKind: 'clock_out', replacementTime: '2026-11-01T12:30:00.000Z',
    }))
    expect(mocks.add).not.toHaveBeenCalled()
  })

  it('clears the old target, time and reason when changing employee', async () => {
    mount(false)
    fireEvent.click(await screen.findByRole('button', { name: 'Add missing clock-out' }))
    fireEvent.change(screen.getByLabelText('Reason'), { target: { value: 'Alpha assignment verified' } })
    fireEvent.change(screen.getByLabelText('Employee filter'), { target: { value: 'beta' } })
    await waitFor(() => expect(screen.getByLabelText('Employee')).toHaveValue('beta'))
    expect(screen.getByLabelText('Reason')).toHaveValue('')
    expect(screen.getByLabelText('Punch type')).toHaveValue('clock_in')
    expect(screen.getByLabelText(/^Site\/Post/)).toHaveValue('')
    expect(screen.queryByRole('region', { name: 'Current timecards' })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Add time event' })).toBeDisabled()
  })

  it('refreshes after a duplicate conflict without resubmitting, then prevents stale re-adds', async () => {
    mocks.add.mockImplementationOnce(async () => {
      mocks.events = [start, end]
      throw new Error('This session already has a clock-out.')
    })
    const { invalidate } = mount()
    await waitFor(() => expect(screen.getByLabelText('Punch type')).toHaveValue('clock_out'))
    fireEvent.change(screen.getByLabelText('Reason'), { target: { value: 'Verified actual time' } })
    fireEvent.click(screen.getByRole('button', { name: 'Add time event' }))
    await screen.findByText('This session already has a clock-out.')
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['time-maintenance'] })
    expect(screen.getByRole('button', { name: 'Add time event' })).toBeDisabled()
    expect(mocks.add).toHaveBeenCalledOnce()
    expect(mocks.saved).not.toHaveBeenCalled()
  })

  it('requires an assigned destination and explicit confirmation before moving one punch', async () => {
    mount()
    expect(await screen.findByText('#start')).toHaveStyle({ userSelect: 'all' })
    const dialog = await editor()
    expect(dialog.getByText(/Event #start/)).toBeVisible()
    fireEvent.click(dialog.getByLabelText('Move to assigned shift'))
    const destination = await dialog.findByLabelText(/^Assigned destination shift/)
    await waitFor(() => expect(destination).toBeEnabled())
    expect(dialog.queryByRole('option', { name: /West/ })).not.toBeInTheDocument()
    fireEvent.change(destination, { target: { value: 'south' } })
    fireEvent.change(dialog.getByLabelText('Reason'), { target: { value: 'Wrong shift verified' } })
    const submit = dialog.getByRole('button', { name: 'Move punch' })
    expect(submit).toBeDisabled()
    fireEvent.click(dialog.getByRole('checkbox'))
    fireEvent.click(submit)
    await waitFor(() => expect(mocks.move).toHaveBeenCalledOnce())
    expect(mocks.move).toHaveBeenCalledWith(expect.objectContaining({
      eventId: 'start', shiftId: 'south', expectedShiftId: shift.shiftId, expectedKind: 'clock_in', expectedAt: shift.startsAt,
    }))
    expect(mocks.add).not.toHaveBeenCalled()
    expect(mocks.correct).not.toHaveBeenCalled()
  })

  it('blocks a stale correction when a concurrent change arrives while editing', async () => {
    const { client } = mount()
    const dialog = await editor()
    fireEvent.change(dialog.getByLabelText('New time / Mountain'), { target: { value: '22:15' } })
    fireEvent.change(dialog.getByLabelText('Reason'), { target: { value: 'Verified the entry' } })
    const submit = dialog.getByRole('button', { name: 'Save corrected punch' })
    expect(submit).toBeEnabled()
    mocks.events = [{ ...start, effectiveAt: '2026-11-01T04:30:00.000Z' }]
    await act(async () => client.invalidateQueries({ queryKey: ['time-maintenance'] }))
    await dialog.findByText(/changed while open/)
    expect(submit).toBeDisabled()
    fireEvent.submit(submit.closest('form')!)
    expect(mocks.correct).not.toHaveBeenCalled()
  })

  it('allows a real move to a display-only Site/Post while checking the original displayed ID', async () => {
    mocks.events = [{ ...start, shiftId: 'south', occurrenceKey: 'shift:overnight:employee:alpha' }]
    mount()
    await waitFor(() => expect(screen.getByLabelText('Punch type')).toHaveValue('clock_out'))
    const dialog = await editor()
    fireEvent.click(dialog.getByLabelText('Move to assigned shift'))
    const destination = await dialog.findByLabelText(/^Assigned destination shift/)
    await waitFor(() => expect(destination).toBeEnabled())
    expect(dialog.queryByRole('option', { name: /North/ })).not.toBeInTheDocument()
    expect(dialog.getByRole('option', { name: /South/ })).toBeInTheDocument()
    fireEvent.change(destination, { target: { value: 'south' } })
    fireEvent.change(dialog.getByLabelText('Reason'), { target: { value: 'Assignment confirmed by supervisor' } })
    fireEvent.click(dialog.getByRole('checkbox'))
    fireEvent.click(dialog.getByRole('button', { name: 'Move punch' }))
    await waitFor(() => expect(mocks.move).toHaveBeenCalledOnce())
    expect(mocks.move).toHaveBeenCalledWith(expect.objectContaining({
      eventId: 'start', shiftId: 'south', expectedShiftId: 'south',
    }))
  })

  it('keeps voiding separate and sends only a confirmed audited void, never another punch', async () => {
    mount()
    const dialog = await editor()
    fireEvent.click(dialog.getByLabelText('Void duplicate/accidental'))
    fireEvent.change(dialog.getByLabelText('Reason'), { target: { value: 'Verified duplicate' } })
    const submit = dialog.getByRole('button', { name: 'Void punch' })
    expect(submit).toBeDisabled()
    fireEvent.click(dialog.getByRole('checkbox'))
    fireEvent.click(submit)
    await waitFor(() => expect(mocks.correct).toHaveBeenCalledOnce())
    expect(mocks.correct).toHaveBeenCalledWith(expect.objectContaining({
      timeEventId: 'start', expectedAt: shift.startsAt, expectedKind: 'clock_in', replacementKind: null,
      replacementTime: null, voided: true, reason: 'Verified duplicate',
    }))
    expect(mocks.add).not.toHaveBeenCalled()
  })

  it('opens the exact overnight clock-in for a missing clock-in on that assignment', async () => {
    mocks.events = [start]
    mount(true, {
      shiftId: shift.shiftId, eventIds: ['start'], scheduledStartsAt: shift.startsAt, scheduledEndsAt: shift.endsAt,
      exceptionCodes: ['missing_clock_in'],
    })
    expect(await screen.findByRole('dialog', { name: 'Correct punch' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Choose this punch' })).not.toBeInTheDocument()
  })

  it('requires a punch choice when the exception has no shift or two punches share the workday', async () => {
    const other = { ...start, id: 'other', shiftId: 'south', occurrenceKey: 'shift:south:employee:alpha', postName: 'South', locationName: 'Depot' }
    mocks.events = [start, other]
    mount(true, { shiftId: null, exceptionCodes: ['missing_clock_in'] })
    expect(await screen.findByRole('group', { name: 'Choose the punch or assignment to correct' })).toBeInTheDocument()
    expect(screen.queryByRole('dialog', { name: 'Correct punch' })).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /Choose punch start/ }))
    expect(await screen.findByRole('dialog', { name: 'Correct punch' })).toBeInTheDocument()
  })

  it('distinguishes two identical clock-out times by source and correction status before selecting a punch', async () => {
    mocks.events = [start, end, { ...start, id: 'prior', operationalDate: '2026-10-30' }, { ...end, id: 'void', voided: true }, {
      ...end, shiftId: 'south', occurrenceKey: 'shift:south:employee:alpha', id: 'corrected-out',
      source: 'supervisor', recordedAt: shift.startsAt, latestAction: 'time_adjust',
    }]
    const { client } = mount(true, {
      shiftId: 'latest-revision', punchConflictEventIds: ['prior', 'start', 'end', 'corrected-out'], exceptionCodes: ['invalid_sequence'],
    })
    const chooser = within(await screen.findByRole('group', { name: 'Choose the punch or assignment to correct' }))
    expect(client.getQueryData(['time-maintenance', '2026-10-30', '2026-11-01', employeeId])).toBeDefined()
    expect(chooser.getByRole('button', { name: /Workday 10\/30\/2026.*Choose punch prior/ })).toBeVisible()
    expect(screen.queryByRole('button', { name: 'Add time event' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Restore punch' })).toBeNull()
    expect(chooser.getByRole('button', { name: /Employee.*Choose punch start/ })).toBeVisible()
    expect(chooser.getByRole('button', { name: /Automatic \/ system.*Choose punch end/ })).toBeVisible()
    fireEvent.click(chooser.getByRole('button', { name: /Supervisor · Corrected.*Choose punch corrected-out/ }))
    expect(await screen.findByRole('dialog', { name: 'Correct punch' })).toBeVisible()
    expect(mocks.add).not.toHaveBeenCalled()
    expect(mocks.correct).not.toHaveBeenCalled()
  })

  it('requires confirmation and restores only the voided event on its original assignment', async () => {
    mocks.events = [{ ...start, voided: true }]
    mount()
    const dialog = await editor('Restore punch')
    const submit = dialog.getByRole('button', { name: 'Restore punch' })
    fireEvent.change(dialog.getByLabelText('Reason'), { target: { value: 'Wrongly voided punch' } })
    expect(submit).toBeDisabled()
    fireEvent.click(dialog.getByRole('checkbox'))
    fireEvent.click(submit)
    await waitFor(() => expect(mocks.restore).toHaveBeenCalledOnce())
    expect(mocks.restore).toHaveBeenCalledWith(expect.objectContaining({ eventId: 'start', expectedShiftId: shift.shiftId, expectedAt: shift.startsAt }))
    expect(mocks.add).not.toHaveBeenCalled()
  })
})
