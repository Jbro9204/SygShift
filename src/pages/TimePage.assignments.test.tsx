import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { zonedLocalDateTimeToUtc } from '../data/timeOperations'
import { previewMissingPunches } from '../time/assignmentRepair'
import { TimeMaintenanceWorkbench } from './TimePage'

const manager = 'f1100000-0000-4000-8000-000000000001'
const employeeId = 'f2200000-0000-4000-8000-000000000001'
const day = '2026-12-19'
const period = { fromDate: day, throughDate: day }
const timeZone = 'America/Denver'
const serverTimestamp = '2026-12-21T12:00:00.000Z'
const first = {
  shiftId: 'f3300000-0000-4000-8000-000000000001', employeeId,
  startsAt: '2026-12-20T01:00:00.000Z', endsAt: '2026-12-20T05:00:00.000Z',
  location: 'Fixture · North', postId: 'f4400000-0000-4000-8000-000000000001', timeZone,
}
const second = { ...first, shiftId: 'f5500000-0000-4000-8000-000000000002', startsAt: first.endsAt, endsAt: '2026-12-20T13:00:00.000Z' }
const person = { id: employeeId, name: 'Test Alpha', displayName: 'Test Alpha', username: 'test-alpha', employmentType: 'hourly', timeZone }
const namesake = { ...person, id: 'f2200000-0000-4000-8000-000000000002', username: 'test-alpha-other' }

function punch(shift: typeof first, n: number, kind: string, effectiveAt: string) {
  return {
    id: 'f6600000-0000-4000-8000-00000000000' + n, employeeId, shiftId: shift.shiftId, displayShiftId: shift.shiftId,
    occurrenceKey: 'shift:' + shift.shiftId + ':employee:' + employeeId, assignmentAnchor: shift.startsAt,
    operationalDate: day, kind, effectiveAt, recordedAt: effectiveAt, locationName: shift.location, timeZone,
    employeeName: person.name, username: person.username, source: n === 2 ? 'system' : 'web', voided: false,
    latestAction: n === 2 ? 'automatic_clock_out' : null, pendingCorrectionCount: 0,
  }
}

const original = [punch(first, 1, 'clock_in', first.startsAt), punch(first, 2, 'clock_out', first.endsAt)]
const added = [punch(second, 3, 'clock_in', second.startsAt), punch(second, 4, 'clock_out', second.endsAt)]
const state = vi.hoisted(() => ({
  rpc: vi.fn(), addSingle: vi.fn(), permissions: [] as string[], events: [] as ReturnType<typeof punch>[],
  snapshot: {} as Record<string, unknown>, save: vi.fn(), completed: false, active: false,
}))
vi.mock('../lib/supabase', () => ({ isSupabaseConfigured: true, getSupabaseClient: () => ({ rpc: state.rpc }) }))
vi.mock('../data/auth', () => ({ getSessionContext: async () => ({ employeeId: manager, permissions: state.permissions, hasMfa: true }) }))
vi.mock('../data/timekeeping', async originalModule => ({
  ...await originalModule<typeof import('../data/timekeeping')>(),
  getTimeMaintenance: async () => ({ ...period, employees: [person, namesake],
    serverTimestamp: state.active ? '2026-12-20T01:01:00Z' : serverTimestamp, events: state.events }),
  // The location picker returns only one same-post option, even on a double.
  getTimeMaintenanceShiftOptions: async () => [{
    ...first, operationalDate: day, locationName: first.location, scheduleStatus: 'published',
    selectedEmployeeAssigned: true, assignedEmployees: [], scheduleRevision: 3,
  }],
  getTimeMaintenanceLocationOptions: async () => [],
  supervisorRecordTimeEvent: state.addSingle,
}))

function mount(shiftId: string | null = second.shiftId) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  const invalidate = vi.spyOn(client, 'invalidateQueries')
  render(<QueryClientProvider client={client}><MemoryRouter>
    <TimeMaintenanceWorkbench defaultDate={day} defaultPeriod={period} initialEmployeeId={employeeId}
      lockEmployeeFilter focusRequest={{ ...period, employeeId, requestId: 1, shiftId }} />
  </MemoryRouter></QueryClientProvider>)
  return { client, invalidate }
}

async function open(label = 'Add missing shift') {
  await waitFor(() => expect(screen.getByRole('button', { name: label })).toBeEnabled())
  fireEvent.click(screen.getByRole('button', { name: label }))
  return within(await screen.findByRole('dialog'))
}

function fill(dialog: ReturnType<typeof within>, pair = true) {
  if (pair) fireEvent.change(dialog.getByLabelText('Actual clock-in'), { target: { value: '2026-12-19T22:00' } })
  fireEvent.change(dialog.getByLabelText('Actual clock-out'), { target: { value: '2026-12-20T06:00' } })
  fireEvent.change(dialog.getByLabelText(/Verified reason/), { target: { value: 'Verified synthetic work interval.' } })
  const submit = dialog.getByRole('button', { name: /Save missing/ })
  expect(submit).toBeDisabled()
  fireEvent.click(dialog.getByRole('checkbox'))
  return submit
}

beforeEach(() => {
  HTMLDialogElement.prototype.showModal = vi.fn(function showModal(this: HTMLDialogElement) { this.open = true })
  HTMLDialogElement.prototype.close = vi.fn(function close(this: HTMLDialogElement) { this.open = false })
  HTMLElement.prototype.scrollIntoView = vi.fn()
  state.events = [...original]
  state.completed = false
  state.active = false
  state.permissions = ['time.manage', 'time.manual_entry.create']
  state.snapshot = { ...second, assignedShiftId: second.shiftId, operationalDate: day, version: 'empty', blocked: null }
  state.addSingle.mockReset()
  state.save.mockReset().mockImplementation(async () => {
    state.events = [...original, ...added]
    return { data: { saved: true, changed: 2 } }
  })
  state.rpc.mockReset().mockImplementation(async (name: string, args: unknown) => {
    if (name === 'get_timekeeping_operations_workspace') return { data: {
      serverTimestamp, canViewOperations: true, canCreateManualEntry: true, canReviewAdjustments: false,
      canResolveExceptions: false, canReportCallOff: false, employees: [person, namesake],
      shifts: state.completed ? [] : [first, second, { ...second, employeeId: namesake.id }],
      exceptions: [], adjustmentRequests: [], alerts: [],
    } }
    if (name === 'get_shift_time_editor') return { data: {
      events: state.events.filter(event => event.shiftId === second.shiftId), ...state.snapshot,
    } }
    if (name === 'save_shift_time_edits') return state.save(args)
    throw new Error('Unexpected synthetic RPC: ' + name)
  })
})

describe('Assigned timecard repairs', () => {
  it('shows excluded overnight voids only on the original assignment with restore review or verified manual pair', async () => {
    state.snapshot.events = added.map(event => ({ ...event, voided: true }))
    state.events = [...original, ...added.map(event => ({ ...event, voided: true })),
      { ...added[1], id: 'other-day', operationalDate: '2026-12-20', voided: true },
      { ...added[1], id: 'other-person', employeeId: namesake.id, voided: true }]
    mount()
    const schedule = within(await screen.findByRole('region', { name: 'Scheduled assignments' }))
    expect(await schedule.findByText('No effective punches')).toBeVisible()
    expect(schedule.getByText(/Complete records: 4h 0m worked/)).toBeVisible()
    const history = schedule.getByText('Voided punches · 2 excluded from worked time')
    fireEvent.click(history)
    await waitFor(() => expect(schedule.getByRole('button', { name: 'Add missing shift' })).toBeEnabled())
    expect(schedule.getAllByRole('button', { name: /Review restore/ })).toHaveLength(2)
    fireEvent.click(schedule.getByRole('button', { name: /Review restore · Clock-out/ }))
    const dialog = within(await screen.findByRole('dialog'))
    expect(dialog.getByRole('button', { name: 'Restore punch' })).toBeDisabled()
    expect(state.save).not.toHaveBeenCalled()
    expect(state.addSingle).not.toHaveBeenCalled()
  })
  it('does not let a manual pair bypass a void changed since the timeline was read', async () => {
    state.events = [...original, ...added.map(event => ({ ...event, voided: true }))]
    state.snapshot.events = [{ ...added[0], voided: true }, added[1]]
    mount()
    expect(await screen.findByText(/Punches differ from this assignment/)).toBeVisible()
    expect(screen.getByRole('button', { name: 'Add missing shift' })).toBeDisabled()
    expect(state.save).not.toHaveBeenCalled()
  })
  it('recovers an omitted void-only assignment without allowing an ambiguous exception to write', async () => {
    state.completed = true
    state.events = [...original, ...added.map(event => ({ ...event, voided: true }))]
    mount(null)
    expect(await screen.findByText('Voided punches · 2 excluded from worked time')).toBeVisible()
    expect(screen.getByRole('button', { name: 'Add missing shift' })).toBeDisabled()
    expect(state.save).not.toHaveBeenCalled()
  })
  it('opens a blank pair only after checking the exact voided assignment', async () => {
    state.completed = true
    state.events = [...original, ...added.map(event => ({ ...event, voided: true }))]
    mount()
    const dialog = await open()
    expect(dialog.getByText(/Voided history exists/)).toBeVisible()
    expect(dialog.getByLabelText('Actual clock-in')).toHaveValue('')
    expect(dialog.getByLabelText('Actual clock-out')).toHaveValue('')
    expect(fill(dialog)).toBeEnabled()
    expect(state.save).not.toHaveBeenCalled()
  })

  it('counts nine elapsed hours on a 22–06 Denver fall-back assignment and never guesses a repeated hour', () => {
    const startsAt = zonedLocalDateTimeToUtc('2026-10-31T22:00', timeZone)
    const endsAt = zonedLocalDateTimeToUtc('2026-11-01T06:00', timeZone)
    expect(previewMissingPunches({ ...second, startsAt, endsAt }, [], [], [
      { kind: 'clock_in', effectiveAt: startsAt }, { kind: 'clock_out', effectiveAt: endsAt },
    ])).toEqual({ minutes: 540, outside: false, long: false })
    expect(() => zonedLocalDateTimeToUtc('2026-11-01T01:30', timeZone)).toThrow(/occurs twice/)
    for (const occurrenceInstant of ['2026-11-01T07:30:00.000Z', '2026-11-01T08:30:00.000Z']) {
      expect(zonedLocalDateTimeToUtc('2026-11-01T01:30', timeZone, { occurrenceInstant })).toBe(occurrenceInstant)
    }
  })

  it('keeps the verified single punch available while the assignment is still in progress', async () => {
    state.active = true
    state.events = []
    state.snapshot.blocked = 'This shift has not ended. Refresh after clock-out.'
    mount(first.shiftId)
    await waitFor(() => expect(screen.getByLabelText('Time / Mountain')).toHaveValue('18:00'))
    fireEvent.change(screen.getByLabelText('Reason'), { target: { value: 'Verified active clock-in.' } })
    expect(screen.getByRole('button', { name: 'Add time event' })).toBeEnabled()
    expect(state.save).not.toHaveBeenCalled()
  })

  it('does not let an ambiguous exception target an unrelated assignment', async () => {
    mount(null)
    expect(await screen.findByText(/Select the original punch or open the exact assignment/)).toBeVisible()
    expect(screen.getByRole('button', { name: 'Add missing shift' })).toBeDisabled()
    expect(state.save).not.toHaveBeenCalled()
  })

  it.each([
    { start: second.startsAt, end: second.endsAt, expected: /Scheduled.*12\/19\/2026.*23:00.*12\/20\/2026.*07:00.*CST/ },
    { start: '2026-12-20T06:30:00.000Z', end: '2026-12-20T14:30:00.000Z', expected: /Scheduled.*12\/20\/2026.*00:30.*08:30.*CST/ },
  ])('recovers an omitted Chicago slot by exact ID on the Denver workday at $start', async ({ start, end, expected }) => {
    state.completed = true
    Object.assign(state.snapshot, { startsAt: start, endsAt: end, timeZone: 'America/Chicago' })
    mount()
    const dialog = await open()
    expect(dialog.getByText(expected)).toBeVisible()
    expect(dialog.getByText(/Workday 12\/19\/2026/)).toBeVisible()
    expect(dialog.getByText(/Enter actual punches.*Mountain/)).toBeVisible()
    expect(state.rpc).toHaveBeenCalledWith('get_shift_time_editor', {
      target_employee_id: employeeId, target_operational_date: day, target_shift_id: second.shiftId,
    })
    expect(state.save).not.toHaveBeenCalled()
  })

  it('resets verification after a time change and requires separate approval for work outside the window', async () => {
    mount()
    const dialog = await open()
    const save = fill(dialog)
    fireEvent.change(dialog.getByLabelText('Actual clock-out'), { target: { value: '2026-12-20T06:30' } })
    const [verify, warning] = dialog.getAllByRole('checkbox')
    expect(verify).not.toBeChecked()
    fireEvent.click(verify)
    expect(save).toBeDisabled()
    fireEvent.click(warning)
    expect(save).toBeEnabled()
    expect(state.save).not.toHaveBeenCalled()
  })

  it('keeps an automatic 18–22 pair and adds only the verified overnight 22–06 pair on the same post', async () => {
    const { invalidate } = mount()
    const dialog = await open()
    const schedule = within(screen.getByRole('region', { name: 'Scheduled assignments' }))
    expect(schedule.getByText(/Scheduled.*12\/19\/2026.*18:00.*22:00.*MST/)).toBeVisible()
    expect(schedule.getByText(/Scheduled.*12\/19\/2026.*22:00.*12\/20\/2026.*06:00.*MST/, { selector: 'span' })).toBeVisible()
    expect(schedule.getByRole('button', { name: /Automatic/ })).toBeVisible()
    expect(dialog.getByLabelText('Actual clock-in')).toHaveValue('')
    expect(dialog.getByLabelText('Actual clock-out')).toHaveValue('')
    const submit = fill(dialog)
    expect(dialog.getByText('Worked time: 8h 0m')).toBeVisible()
    expect(submit).toBeEnabled()
    fireEvent.click(submit)
    fireEvent.submit(submit.closest('form')!)
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(state.save).toHaveBeenCalledExactlyOnceWith({
      target_employee_id: employeeId, target_shift_id: second.shiftId, target_operational_date: day,
      target_version: 'empty', target_reason: 'Verified synthetic work interval.', target_confirmed: true,
      target_edits: added.map(({ kind, effectiveAt }) => ({ kind, effectiveAt, voided: false })),
    })
    expect(state.rpc.mock.calls.some(([, args]) => args?.target_employee_id === namesake.id)).toBe(false)
    expect(schedule.getByText(/Complete records: 12h 0m worked/)).toBeVisible()
    expect(schedule.getByRole('button', { name: /Automatic/ })).toBeVisible()
    expect(schedule.queryByText('Add missing shift')).toBeNull()
    expect(state.addSingle).not.toHaveBeenCalled()
    for (const key of ['time-maintenance', 'daily-attendance-review', 'time-operations-workspace', 'time-shift-repair']) {
      expect(invalidate).toHaveBeenCalledWith({ queryKey: [key] })
    }
  })

  it('rejects a one-second overlap without claiming scheduled time was worked', async () => {
    state.events = [original[0], { ...original[1], effectiveAt: '2026-12-20T05:00:01.000Z' }]
    mount()
    const dialog = await open()
    const submit = fill(dialog)
    expect(dialog.getByRole('alert')).toHaveTextContent(/overlap recorded work/)
    expect(submit).toBeDisabled()
    fireEvent.submit(submit.closest('form')!)
    expect(state.save).not.toHaveBeenCalled()
  })

  it('routes a missing end to a single edit and excludes existing unpaid breaks from the workday', async () => {
    state.events = [...original, punch(first, 5, 'break_start', '2026-12-20T02:00:00Z'),
      punch(first, 6, 'break_end', '2026-12-20T02:30:00Z'), added[0]]
    state.save.mockResolvedValue({ data: { saved: true, changed: 1 } })
    mount()
    const dialog = await open('Add missing clock-out')
    expect(screen.queryByRole('button', { name: 'Add missing shift' })).toBeNull()
    expect(screen.getByText(/Complete records: 3h 30m worked/)).toBeVisible()
    expect(dialog.queryByLabelText('Actual clock-in')).toBeNull()
    fireEvent.click(fill(dialog, false))
    await waitFor(() => expect(state.save).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
      target_edits: [{ kind: 'clock_out', effectiveAt: second.endsAt, voided: false }],
    })))
  })

  it.each([
    [{ blocked: 'Payroll has locked this time.' }, /Payroll has locked/],
    [{ assignedShiftId: first.shiftId }, /assignment changed or is ambiguous/],
    [{ endsAt: '2026-12-20T14:00:00Z' }, /assignment changed or is ambiguous/],
    [{ events: original }, /earlier revisions and corrections/],
  ] as const)('explains blocked or mismatched assignment %j', async (change, message) => {
    Object.assign(state.snapshot, change)
    mount()
    expect(await screen.findByText(message)).toBeVisible()
    expect(screen.getByRole('button', { name: 'Add missing shift' })).toBeDisabled()
    expect(state.save).not.toHaveBeenCalled()
  })

  it('requires the manual entry permission as well as time management', async () => {
    state.permissions = ['time.manage']
    mount()
    expect(await screen.findByText(/manual entry permission/)).toBeVisible()
    expect(screen.getByRole('button', { name: 'Add missing shift' })).toBeDisabled()
    expect(state.rpc).not.toHaveBeenCalledWith('get_shift_time_editor', expect.anything())
  })

  it('pins the version reviewed when the editor opened', async () => {
    const { client } = mount()
    const dialog = await open()
    const submit = fill(dialog)
    state.snapshot.version = 'new-publication'
    await act(async () => client.invalidateQueries({ queryKey: ['time-shift-repair'] }))
    await dialog.findByText(/assignment or punches changed/)
    fireEvent.submit(submit.closest('form')!)
    expect(submit).toBeDisabled()
    expect(state.save).not.toHaveBeenCalled()
  })

  it('refreshes after an uncertain save and never automatically retries it', async () => {
    state.save.mockImplementationOnce(async () => {
      state.events = [...original, ...added]
      throw new Error('Connection interrupted.')
    })
    mount()
    const dialog = await open()
    fireEvent.click(fill(dialog))
    expect(await dialog.findByText(/Connection interrupted/)).toBeVisible()
    fireEvent.click(dialog.getByRole('button', { name: 'Cancel' }))
    expect(screen.queryByRole('button', { name: 'Add missing shift' })).toBeNull()
    expect(screen.getByText(/Complete records: 12h 0m worked/)).toBeVisible()
    expect(state.save).toHaveBeenCalledOnce()
  })
})
