import { useState } from 'react'
import { initialGuardView } from '../schedule/schedulerView'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { scheduleEmployeeName, type ScheduleBuilderEmployee } from '../data/schedule'
import { getSchedulerRoster, useSchedulerRoster, type RosterData, type RosterEmployee } from '../data/schedulerRoster'
import { RosterOptions, RosterStatus, SchedulerRoster } from './SchedulerRoster'

const rpc = vi.hoisted(() => vi.fn())
vi.mock('../lib/supabase', () => ({ getSupabaseClient: () => ({ rpc }) }))

const siteId = '10000000-0000-4000-8000-000000000001'
const ownerId = '10000000-0000-4000-8000-000000000002'
const shiftId = '10000000-0000-4000-8000-000000000003'
const weekKey = '2026-12-20'
const request = { ownerId, siteId, shiftId, weekKey }
const employees: ScheduleBuilderEmployee[] = ['Ari', 'Bo', 'Cy', 'Dee'].map((first_name, index) => ({
  id: '20000000-0000-4000-8000-00000000000' + index,
  first_name, last_name: 'Example', preferred_name: null, employee_number: 'G' + index,
  role: index === 3 ? 'admin' : 'guard', employment_type: 'hourly', time_zone: 'America/Denver',
  has_armed_guard_credential: index === 0,
}))

function rows(): RosterEmployee[] {
  return employees.map(({ id }, index) => ({
    employeeId: id, fieldStaff: index !== 3, hasWorkedHere: !index, trained: !index,
    expiresOn: !index ? '2026-12-31' : null, expired: false,
    status: !index ? 'preferred' : index === 2 ? 'restricted' : 'default',
    currentMinutes: !index ? 2160 : 120, overtimeMinutes: 0, available: index !== 2, qualified: true,
    blockers: index === 2 ? ['This employee is restricted.'] : [], warnings: index === 0 ? ['Adds overtime.'] : [],
    projection: !index ? {
      employeeId: id, shiftId, weekStartsOn: weekKey, weekEndsOn: '2026-12-26', proposedMinutes: 480,
      currentMinutes: 2160, resultingMinutes: 2640, overtimeMinutes: 240, additionalOvertimeMinutes: 240,
      requiresOverride: true,
    } : null,
  }))
}

let roster: RosterData
const assign = vi.fn()
beforeEach(() => {
  roster = { siteId, mode: 'standard', canManage: true, employees: rows(), review: [] }
  assign.mockClear()
  rpc.mockReset().mockImplementation(() => ({ abortSignal: async () => ({ data: roster, error: null }) }))
})

function Example({ selectedId }: { selectedId?: string }) {
  const query = useSchedulerRoster(request)
  const [view, setView] = useState(initialGuardView)
  if (selectedId !== undefined) return (
    <>
      <select aria-label="Employee" value={selectedId} onChange={() => undefined}>
        <option value="">Leave open</option>
        <RosterOptions employees={employees} label={scheduleEmployeeName} roster={query} selectedId={selectedId} />
      </select>
      <RosterStatus roster={query} selectedId={selectedId} employees={employees} />
      <button disabled={query.blocksSelection(selectedId)} type="button">Save shift</button>
    </>
  )
  return <SchedulerRoster view={view} onViewChange={setView} employees={employees} roster={query} siteName="Test site" onAssign={assign} />
}

function show(selectedId?: string) {
  const client = new QueryClient()
  render(<QueryClientProvider client={client}><Example selectedId={selectedId} /></QueryClientProvider>)
  return client
}

describe('Scheduler roster', () => {
  it('shows non-field roles without bypassing blockers or treating a missing BFN as an empty permission result', async () => {
    roster.employees[1].guardLicenseNumber = 'QA-519'
    roster.employees[3].guardLicenseNumber = null
    show()
    const list = within(await screen.findByRole('list'))
    expect(list.getByText(/No BFN on file/)).toHaveTextContent('Non-field role')
    expect(list.getAllByText(/No BFN on file/)).toHaveLength(1)
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'qa-519' } })
    expect(list.getAllByRole('listitem')).toHaveLength(1)
    expect(list.getByText('Bo Example')).toBeVisible()
  })

  it('shows a blocked overnight conflict with its own week, revision and exact Scheduler target', async () => {
    roster.employees[2].blockers = ['Another assignment overlaps this shift.']
    roster.employees[2].overlaps = [{
      shiftId, week: '2026-12-13', status: 'published', revision: 7,
      startsAt: '2026-12-19T23:00:00-07:00', endsAt: '2026-12-20T07:00:00-07:00',
      timeZone: 'America/Denver', location: 'Synthetic / East',
    }]
    show(employees[2].id)
    fireEvent.click(await screen.findByText('Overlapping assignments · Cy Example'))
    expect(screen.getByText('Cy Example · Synthetic / East')).toBeVisible()
    expect(screen.getByText(/published revision 7/)).toHaveTextContent(/12\/19\/2026.*12\/20\/2026.*MST/)
    expect(screen.getByRole('link', { name: /Review conflicting shift/ })).toHaveAttribute(
      'href', '/scheduler?week=2026-12-13&conflict=' + shiftId + '&revision=7&state=published')
    expect(screen.getByRole('button', { name: 'Save shift' })).toBeDisabled()
  })

  it('orders by weekly minutes and combines search, OT, training, qualification and availability filters', async () => {
    show()
    const list = within(await screen.findByRole('list'))
    expect(list.getAllByRole('listitem')[0]).toHaveTextContent('Bo Example')
    expect(list.getByText('36h → 44h projected +4h OT')).toBeVisible()
    expect(list.getByText('Projected OT')).toBeVisible()
    expect(list.getByText(/Through 12\/31\/2026/)).toBeVisible()
    fireEvent.click(screen.getByRole('button', { name: 'No OT' }))
    expect(list.queryByText('Ari Example')).not.toBeInTheDocument()
    for (const name of ['No OT', 'Previous here', 'Armed', 'Available', 'Qualified', 'Site trained']) {
      fireEvent.click(screen.getByRole('button', { name }))
    }
    expect(list.getAllByRole('listitem')).toHaveLength(1)
    fireEvent.click(list.getByRole('button', { name: 'Assign Ari Example' }))
    expect(assign).toHaveBeenCalledWith(employees[0].id)
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'G2' } })
    expect(screen.getByText(/No matches/)).toBeVisible()
  })

  it('reveals reasons without enabling blocked employees or site writes', async () => {
    roster.canManage = false
    show()
    await screen.findByRole('list')
    expect(screen.queryByText('Manage site clearance')).not.toBeInTheDocument()
    expect(screen.getByText('Dee Example')).toBeVisible()
    expect(screen.queryByText('Cy Example')).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Show all' }))
    expect(screen.getByText('Dee Example')).toBeVisible()
    expect(screen.getByText('This employee is restricted.')).toBeVisible()
    expect(screen.getByRole('button', { name: 'Assign Cy Example' })).toBeDisabled()
  })

  it('keeps an existing blocked selection visible and disabled in edit', async () => {
    show(employees[2].id)
    expect(await screen.findByText('This employee is restricted.')).toBeVisible()
    expect(screen.getByRole('option', { name: /Cy Example/ })).toBeDisabled()
    expect(screen.getByRole('combobox')).toHaveValue(employees[2].id)
    expect(screen.getByRole('button', { name: 'Save shift' })).toBeDisabled()
  })

  it('does not block leaving a shift open or disclose provider errors', async () => {
    rpc.mockReturnValueOnce({ abortSignal: async () => ({ error: { message: 'internal details' } }) })
    show('')
    expect(await screen.findByRole('alert')).toHaveTextContent('Unable to check eligibility')
    expect(screen.getByRole('button', { name: 'Save shift' })).toBeEnabled()
    fireEvent.click(screen.getByRole('button', { name: 'Retry roster' }))
    expect(await screen.findByRole('option', { name: /Bo Example/ })).toBeEnabled()
  })

  it('saves site mode and employee clearance separately and refreshes both', async () => {
    show()
    fireEvent.click(await screen.findByRole('button', { name: 'Manage site clearance' }))
    roster = { ...roster, mode: 'restricted' }
    fireEvent.change(screen.getByLabelText('Site access'), { target: { value: 'restricted' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save site access' }))
    expect(await screen.findByText('Site access saved.')).toBeVisible()
    expect(screen.getByText('Restricted site')).toBeVisible()
    expect(rpc).toHaveBeenCalledWith('save_scheduler_coverage_v1', { target_site_id: siteId, target_mode: 'restricted' })
    fireEvent.change(screen.getByLabelText('Employee clearance'), { target: { value: employees[1].id } })
    fireEvent.change(screen.getByLabelText('Clearance'), { target: { value: 'approved' } })
    fireEvent.click(screen.getByRole('checkbox', { name: 'Site trained' }))
    fireEvent.change(screen.getByLabelText(/Last valid date/), { target: { value: '2027-02-04' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save clearance' }))
    expect(await screen.findByText('Employee clearance saved.')).toBeVisible()
    expect(rpc).toHaveBeenCalledWith('save_scheduler_coverage_v1', {
      target_site_id: siteId, target_employee_id: employees[1].id, target_status: 'approved',
      target_trained: true, target_expires_on: '2027-02-04',
    })
    expect(rpc).toHaveBeenCalledTimes(5)
  })

  it('fails closed on mismatched site and employee projections', async () => {
    roster.siteId = ownerId
    await expect(getSchedulerRoster(request)).rejects.toThrow('Could not verify')
    roster.siteId = siteId
    roster.employees[0].projection!.employeeId = ownerId
    await expect(getSchedulerRoster(request)).rejects.toThrow('Could not verify')
  })

  it('keeps one set of clearance controls when the roster refreshes and access changes', async () => {
    const client = show()
    const control = 'Manage site clearance'
    await screen.findByText(control)
    for (const canManage of [false, true]) {
      roster = { ...roster, canManage }
      await act(async () => { await client.invalidateQueries({ queryKey: ['scheduler-roster'] }) })
      if (canManage) expect(await screen.findByText(control)).toBeVisible()
      else await waitFor(() => expect(screen.queryByText(control)).not.toBeInTheDocument())
    }
    expect(screen.getAllByRole('list')).toHaveLength(1)
  })

  it('dates adjacent payroll weeks and flags scheduled overtime separately', async () => {
    const row = roster.employees[0]
    const preview = row.projection!
    row.overtimeMinutes = 45
    preview.affectedWeeks = [
      { ...preview, weekStartsOn: '2026-12-27', weekEndsOn: '2027-01-02', resultingMinutes: 300, overtimeMinutes: 0, additionalOvertimeMinutes: 0 },
      { ...preview },
    ]
    show()
    expect(await screen.findByText('0h 45m scheduled OT')).toBeVisible()
    expect(screen.getByText(/12\/20\/2026 44h projected \+4h OT · 12\/27\/2026 5h projected \+0h OT/)).toBeVisible()
  })

  it('times out even when a session lookup never settles', async () => {
    vi.useFakeTimers()
    try {
      rpc.mockReturnValueOnce({ abortSignal: () => new Promise(() => undefined) })
      const timedOut = expect(getSchedulerRoster(request)).rejects.toThrow('timed out')
      await vi.advanceTimersByTimeAsync(15_001)
      await timedOut
    } finally {
      vi.useRealTimers()
    }
  })
})
