import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { useLayoutEffect } from 'react'
import { Link, MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { OverviewPage } from './OverviewPage'
import { EventsPage } from './EventsPage'
import { SchedulePage } from './SchedulePage'

const mocks = vi.hoisted(() => {
  const channel: Record<string, ReturnType<typeof vi.fn>> = {}
  channel.on = vi.fn(() => channel)
  channel.subscribe = vi.fn(() => channel)
  return {
    channel,
    getSessionContext: vi.fn(),
    getSchedulerWeek: vi.fn(),
    getWeeklySchedule: vi.fn(),
    getEmployeeActionCenter: vi.fn(),
    downloadScheduleCalendar: vi.fn(),
    rpc: vi.fn(),
    removeChannel: vi.fn(),
    sessionEmployeeId: '11111111-1111-4111-8111-111111111111',
    sessionPermissions: [] as string[],
  }
})

vi.mock('../data/actionCenter', async (load) => ({
  ...await load<typeof import('../data/actionCenter')>(),
  getEmployeeActionCenter: mocks.getEmployeeActionCenter,
}))
vi.mock('../lib/supabase', () => ({
  getSupabaseClient: () => ({
    channel: vi.fn(() => mocks.channel),
    removeChannel: mocks.removeChannel,
    rpc: mocks.rpc,
  }),
  isSupabaseConfigured: true,
}))

vi.mock('../data/auth', async (original) => ({
  ...await original<typeof import('../data/auth')>(),
  getSessionContext: mocks.getSessionContext,
}))

vi.mock('../data/maintenance', async (original) => ({
  ...await original<typeof import('../data/maintenance')>(),
  getMaintenanceStatus: async () => ({
    active: [],
    recentlyCompleted: [],
    serverTime: '2026-10-14T16:00:00.000Z',
    upcoming: [],
  }),
}))

vi.mock('../data/availability', () => ({ getAvailabilityWorkspace: async () => ({ availability: [] }) }))
vi.mock('../schedule/calendar', () => ({ downloadScheduleCalendar: mocks.downloadScheduleCalendar }))

vi.mock('../data/schedule', async (original) => ({
  ...await original<typeof import('../data/schedule')>(),
  getScheduleBuilderOptions: async () => ({ employees: [], posts: [] }),
  getSchedulerWeek: mocks.getSchedulerWeek,
  getWeeklySchedule: mocks.getWeeklySchedule,
}))

function LocationProbe() {
  const location = useLocation()
  return <output data-testid="location">{location.pathname}{location.search}</output>
}

function sessionContext() {
  return {
    displayName: 'Test Employee',
    employeeId: mocks.sessionEmployeeId,
    hasMfa: false,
    mfaEnrolledAt: null,
    mfaRequired: false,
    mustChangePassword: false,
    passwordChangedAt: null,
    permissions: mocks.sessionPermissions,
    role: 'guard' as const,
    timeZone: 'America/New_York',
    username: 'test.employee',
  }
}

function createQueryClient() {
  return new QueryClient({ defaultOptions: { queries: { retry: false } } })
}

describe('Schedule date retention', () => {
  beforeAll(() => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-10-19T16:00:00.000Z'))
    vi.stubGlobal('ResizeObserver', class {
      disconnect() {}
      observe() {}
      unobserve() {}
    })
  })

  afterAll(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  beforeEach(() => {
    window.sessionStorage.clear()
    mocks.sessionEmployeeId = '11111111-1111-4111-8111-111111111111'
    mocks.sessionPermissions = []
    mocks.getSessionContext.mockReset()
    mocks.getSessionContext.mockImplementation(async () => sessionContext())
    mocks.getEmployeeActionCenter.mockReset().mockResolvedValue({ schedules: [] })
    mocks.downloadScheduleCalendar.mockReset()
    mocks.rpc.mockReset()
    const publishedWeek = async (weekStartsOn: string) => ({
      id: '22222222-2222-4222-8222-222222222222',
      published_at: '2026-10-01T12:00:00.000Z',
      revision: 1,
      shifts: [],
      status: 'published',
      week_starts_on: weekStartsOn,
    })
    mocks.getWeeklySchedule.mockReset().mockImplementation(publishedWeek)
    mocks.getSchedulerWeek.mockReset().mockImplementation(publishedWeek)
    mocks.removeChannel.mockReset()
  })

  it.each(['pending', 'viewed'])('shows only McTester’s %s schedule action in the selected range', async status => {
    mocks.sessionPermissions = ['schedule.self.view', 'actions.self.view']
    const item = { id: 'my-action', weekStartsOn: '2026-10-11', scheduleRevision: 29, status }
    mocks.getEmployeeActionCenter.mockResolvedValue({ schedules: [
      item, { ...item, id: 'done', status: 'acknowledged' }, { ...item, id: 'outdated', status: 'superseded' },
      { ...item, id: 'other-week', weekStartsOn: '2026-09-06' },
    ] })
    render(<QueryClientProvider client={createQueryClient()}><MemoryRouter initialEntries={['/schedule']}><SchedulePage /></MemoryRouter></QueryClientProvider>)
    expect(await screen.findByRole('region', { name: 'Schedule acknowledgment' })).toHaveTextContent('Revision 29')
    expect(screen.getByRole('link', { name: 'Review in Actions' })).toHaveAttribute('href', status === 'viewed' ? '/actions?tab=in_progress' : '/actions')
  })

  it('replaces a superseded acknowledgment after republish and clears it once acknowledged', async () => {
    mocks.sessionPermissions = ['schedule.self.view', 'actions.self.view']
    const client = createQueryClient()
    const first = { id: 'first', weekStartsOn: '2026-10-11', scheduleRevision: 29, status: 'pending' }
    const next = { ...first, id: 'next', scheduleRevision: 30 }
    mocks.getEmployeeActionCenter.mockResolvedValue({ schedules: [first] })
    render(<QueryClientProvider client={client}><MemoryRouter initialEntries={['/schedule']}><SchedulePage /></MemoryRouter></QueryClientProvider>)
    expect(await screen.findByRole('region', { name: 'Schedule acknowledgment' })).toHaveTextContent('Revision 29')
    const refresh = () => client.invalidateQueries({ queryKey: ['employee-action-center', 'schedule'] })
    mocks.getEmployeeActionCenter.mockResolvedValue({ schedules: [{ ...first, status: 'superseded' }, next] })
    await act(refresh)
    await waitFor(() => expect(screen.getByRole('region', { name: 'Schedule acknowledgment' })).toHaveTextContent('Revision 30'))
    expect(screen.getByRole('region', { name: 'Schedule acknowledgment' })).not.toHaveTextContent('Revision 29')
    mocks.getEmployeeActionCenter.mockResolvedValue({ schedules: [{ ...next, status: 'acknowledged' }] })
    await act(refresh)
    await waitFor(() => expect(screen.queryByRole('region', { name: 'Schedule acknowledgment' })).toBeNull())
  })

  it('shows McTester’s published card in employee time with the recorded shift date alongside', async () => {
    const assignment = {
      id: '44444444-4444-4444-8444-444444444444',
      starts_at: '2026-10-15T04:30:00Z', ends_at: '2026-10-15T12:30:00Z',
      time_zone: 'America/Denver', headcount_required: 1, is_open: false, is_overtime: false,
      requires_armed: false, payrollCategory: 'regular', notes: null, event: null,
      post: { name: 'Gate', site: { code: 'T', name: 'Site T' } },
      assignments: [{ employee: { id: mocks.sessionEmployeeId, first_name: 'Test', last_name: 'McTester' } }],
    }
    mocks.getWeeklySchedule.mockImplementation(async (week: string) => ({
      week_starts_on: week, revision: 1, status: 'published',
      shifts: week === '2026-10-11' ? [assignment] : [],
    }))
    render(<QueryClientProvider client={createQueryClient()}><MemoryRouter initialEntries={['/schedule']}><SchedulePage /></MemoryRouter></QueryClientProvider>)
    const times = await screen.findByText(/Your time: 12:30 AM/)
    expect(times).toHaveTextContent('8:30 AM (08:30) EDT · Shift time: Wed, 10/14/2026 · 10:30 PM (22:30)')
    expect(times.closest('.employee-schedule-day')).toHaveTextContent('10/15/2026')
    // The server says October 14 even though this device says October 19.
    expect(screen.getByText('Next: 10/15/2026')).toBeVisible()
    expect(mocks.getSchedulerWeek).not.toHaveBeenCalled()
  })

  it.each([
    ['2026-10-14T15:59:59Z', 'No upcoming shifts in range'],
    ['2026-10-14T16:00:00Z', 'No upcoming shifts in range'],
    ['2026-10-14T17:00:00Z', 'In scheduled shift window'],
  ])('does not label a started McTester shift ending %s as Next', async (endsAt, expected) => {
    mocks.getWeeklySchedule.mockImplementation(async (week: string) => ({
      week_starts_on: week, revision: 1, status: 'published',
      shifts: [{
        id: '44444444-4444-4444-8444-444444444444',
        starts_at: '2026-10-14T12:00:00Z', ends_at: endsAt,
        time_zone: 'America/New_York', headcount_required: 1, is_open: false, is_overtime: false,
        requires_armed: false, payrollCategory: 'regular', notes: null, event: null,
        post: { name: 'Gate', site: { code: 'T', name: 'Site T' } },
        assignments: [{ employee: { id: mocks.sessionEmployeeId, first_name: 'Test', last_name: 'McTester' } }],
      }],
    }))
    render(<QueryClientProvider client={createQueryClient()}><MemoryRouter initialEntries={['/schedule?week=2026-10-11&range=1w']}>
      <SchedulePage />
    </MemoryRouter></QueryClientProvider>)
    expect(await screen.findByText(expected)).toBeVisible()
    expect(screen.queryByText(/^Next:/)).toBeNull()
  })

  it('restores the exact personal-schedule week and range after navigation and background refresh', async () => {
    const queryClient = createQueryClient()
    render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter initialEntries={['/schedule']}>
          <LocationProbe />
          <Routes>
            <Route path="/schedule" element={<><Link to="/other">Leave Schedule</Link><SchedulePage /></>} />
            <Route path="/other" element={<Link to="/schedule">Return to Schedule</Link>} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    )

    await screen.findByText('10/11/2026 - 10/24/2026')
    fireEvent.click(screen.getByRole('button', { name: '1 week' }))
    await screen.findByText('10/11/2026 - 10/17/2026')
    fireEvent.click(screen.getByRole('button', { name: 'Previous week' }))

    await screen.findByText('10/04/2026 - 10/10/2026')
    expect(screen.getByTestId('location')).toHaveTextContent('/schedule?week=2026-10-04&range=1w')
    await waitFor(() => expect(mocks.getWeeklySchedule).toHaveBeenCalledWith('2026-10-04'))

    fireEvent.click(screen.getByRole('link', { name: 'Leave Schedule' }))
    fireEvent.click(await screen.findByRole('link', { name: 'Return to Schedule' }))

    expect(await screen.findByText('10/04/2026 - 10/10/2026')).toBeVisible()
    expect(screen.getByRole('button', { name: '1 week' })).toHaveClass('is-active')
    expect(screen.getByTestId('location')).toHaveTextContent('/schedule?week=2026-10-04&range=1w')

    const historicalFetchCount = mocks.getWeeklySchedule.mock.calls
      .filter(([weekStartsOn]) => weekStartsOn === '2026-10-04').length
    document.dispatchEvent(new Event('visibilitychange'))
    window.dispatchEvent(new Event('focus'))
    await queryClient.invalidateQueries({ queryKey: ['weekly-schedule'] })
    await queryClient.invalidateQueries({ queryKey: ['personal-schedule-range'] })

    await waitFor(() => expect(mocks.getWeeklySchedule.mock.calls
      .filter(([weekStartsOn]) => weekStartsOn === '2026-10-04').length).toBeGreaterThan(historicalFetchCount))
    expect(screen.getByText('10/04/2026 - 10/10/2026')).toBeVisible()

    fireEvent.click(screen.getByRole('button', { name: 'This week' }))
    expect(await screen.findByText('10/11/2026 - 10/17/2026')).toBeVisible()
    expect(screen.getByTestId('location')).toHaveTextContent('/schedule?week=2026-10-11&range=1w')
    await waitFor(() => expect(mocks.getWeeklySchedule).toHaveBeenCalledWith('2026-10-11'))
    expect(mocks.getSchedulerWeek).not.toHaveBeenCalled()
  })

  it('shows McTester’s exact draft-only assignment to management and clears it after a publication refresh', async () => {
    mocks.sessionPermissions = ['schedule.view', 'schedule.publish']
    const queryClient = createQueryClient()
    const checkedAt = '2026-10-19T16:00:00Z'
    mocks.rpc.mockResolvedValue({ data: { checkedAt, total: 1, warnings: [{
      assignmentId: '33333333-3333-4333-8333-333333333333', employeeName: 'Test McTester', location: 'Site T · Gate',
      startsAt: '2026-10-19T17:00:00Z', endsAt: '2026-10-20T01:00:00Z', timeZone: 'America/Denver',
      weekStart: '2026-10-18',
    }] }, error: null })
    render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter initialEntries={['/scheduler']}>
          <SchedulePage mode="scheduler" />
        </MemoryRouter>
      </QueryClientProvider>,
    )
    fireEvent.click(await screen.findByText('1 assignment is still draft-only'))
    expect(screen.getByText('Test McTester')).toBeVisible()
    expect(screen.getByText(/Week of 10\/18\/2026/)).toBeVisible()
    mocks.rpc.mockResolvedValue({ data: { checkedAt, total: 0, warnings: [] }, error: null })
    vi.setSystemTime(new Date('2026-10-19T16:01:00.000Z'))
    await queryClient.invalidateQueries({ queryKey: ['weekly-schedule'] })
    await waitFor(() => expect(screen.queryByText('Test McTester')).toBeNull())
    expect(mocks.rpc).toHaveBeenCalledWith('sygilant_schedule_publish_warnings_v1')
    expect([...new Set(mocks.rpc.mock.calls.map(([name]) => name))].sort()).toEqual(['get_scheduler_roster_v1', 'sygilant_schedule_publish_warnings_v1'])
    expect(mocks.rpc).toHaveBeenCalledWith('get_scheduler_roster_v1', expect.objectContaining({
      target_week_starts_on: '2026-10-18', target_site_id: null, target_shift_id: null,
    }))
    vi.setSystemTime(new Date('2026-10-19T16:00:00.000Z'))
  })

  it('keeps McTester’s filtered published week, heading and seven columns together across New Year and slow reads', async () => {
    mocks.sessionPermissions = ['schedule.view', 'scheduler.view']
    const site = { id: '66666666-6666-4666-8666-666666666666', code: 'T', name: 'Site T' }
    const week = (start: string, revision: number) => ({
      id: '22222222-2222-4222-8222-222222222222', week_starts_on: start, revision, status: 'published',
      published_at: '2026-12-19T12:00:00Z', shifts: [{
        id: '44444444-4444-4444-8444-444444444444',
        starts_at: start + 'T16:00:00Z', ends_at: start + 'T20:00:00Z',
        time_zone: 'America/Denver', headcount_required: 1, is_open: false, is_overtime: false,
        requires_armed: false, payrollCategory: 'regular', notes: null, event: null,
        assignments: [{ id: '33333333-3333-4333-8333-333333333333', employee: { id: mocks.sessionEmployeeId, first_name: 'Test', last_name: 'McTester' } }],
        post: { id: '55555555-5555-4555-8555-555555555555', name: 'Gate', site },
      }],
    })
    let complete!: (payload: ReturnType<typeof week>) => void
    const delayed = new Promise<ReturnType<typeof week>>(resolve => { complete = resolve })
    mocks.getWeeklySchedule.mockImplementation(async (start: string) =>
      start === '2026-12-27' ? delayed : week(start, 31))
    const queryClient = createQueryClient()
    // Even with a keep-previous default, the published summary must not describe the last week.
    queryClient.setQueryDefaults(['weekly-schedule'], { placeholderData: (previous: unknown) => previous })
    const firstPaints: string[] = []
    function WeekPaintProbe() {
      const location = useLocation()
      useLayoutEffect(() => {
        if (location.search.includes('week=2026-12-27')) firstPaints.push(document.querySelector('.schedule-admin-summary')?.textContent ?? '')
      }, [location])
      return null
    }
    render(<QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={['/schedule?week=2026-12-20']}>
        <LocationProbe /><SchedulePage /><WeekPaintProbe />
      </MemoryRouter>
    </QueryClientProvider>)
    await screen.findByText('Revision 31')
    fireEvent.click(screen.getByRole('button', { name: 'Site coverage' }))
    fireEvent.change(screen.getByRole('combobox', { name: 'Filter by site' }), { target: { value: site.id } })
    const nextWeek = ['12/27/2026', '12/28/2026', '12/29/2026', '12/30/2026', '12/31/2026', '01/01/2027', '01/02/2027']
    function expectNextWeek() {
      expect(screen.getByTestId('location')).toHaveTextContent('/schedule?week=2026-12-27')
      const heading = screen.getByRole('heading', { name: '12/27/2026 – 01/02/2027' })
      expect(heading).toBeVisible()
      expect(heading).toHaveAttribute('aria-atomic', 'true')
      const table = screen.getByRole('table', { name: 'Weekly schedule' })
      expect(within(table).getAllByRole('columnheader').slice(1).map(cell => cell.querySelector('strong')?.textContent)).toEqual(nextWeek)
      expect(screen.queryByText('12/20/2026 – 12/26/2026')).toBeNull()
      expect(screen.queryByText('Revision 31')).toBeNull()
    }
    fireEvent.click(screen.getByRole('button', { name: 'Next week' }))
    await waitFor(() => expect(mocks.getWeeklySchedule).toHaveBeenCalledWith('2026-12-27'))
    expect(firstPaints.length).toBeGreaterThan(0)
    expect(firstPaints.every(text => !text.includes('Revision 31'))).toBe(true)
    expectNextWeek()
    await act(async () => { complete(week('2026-12-27', 32)) })
    await screen.findByText('Revision 32')
    expectNextWeek()
    expect(screen.getByRole('combobox', { name: 'Filter by site' })).toHaveValue(site.id)
    const mobile = screen.getByRole('region', { name: 'Mobile schedule view' })
    expect([...mobile.querySelectorAll('header strong')].map(cell => cell.textContent)).toEqual(nextWeek)
    expect(screen.getAllByText(/McTester/).length).toBeGreaterThan(0)
    expect(mocks.getSchedulerWeek).not.toHaveBeenCalled()
  })

  it.each(['published&revision=31', 'published&revision=30', 'draft&revision=31'])(
    'opens only the exact conflicting week, shift and revision, read-only for a viewer: %s', async selection => {
      mocks.sessionPermissions = ['schedule.view', 'scheduler.view']
      const shift = '44444444-4444-4444-8444-444444444444'
      mocks.getSchedulerWeek.mockImplementation(async (week: string) => ({
        id: '22222222-2222-4222-8222-222222222222', week_starts_on: week, revision: 31, status: 'published',
        published_at: '2026-12-19T12:00:00Z', shifts: [{
          id: shift, starts_at: '2027-01-01T06:00:00Z', ends_at: '2027-01-01T14:00:00Z',
          time_zone: 'America/Denver', headcount_required: 1, is_open: false, is_overtime: false,
          requires_armed: false, payrollCategory: 'regular', notes: null, event: null,
          assignments: [{ id: '33333333-3333-4333-8333-333333333333',
            employee: { id: mocks.sessionEmployeeId, first_name: 'Sample', last_name: 'One' } }],
          post: { name: 'Gate', site: { id: '66666666-6666-4666-8666-666666666666', code: 'QA', name: 'Fixture Site' } },
        }],
      }))
      render(<QueryClientProvider client={createQueryClient()}>
        <MemoryRouter initialEntries={['/scheduler?week=2026-12-27&conflict=' + shift + '&state=' + selection]}>
          <LocationProbe />
          <SchedulePage mode="scheduler" />
        </MemoryRouter>
      </QueryClientProvider>)
      const region = within(await screen.findByRole('region', { name: 'Conflicting assignment' }))
      if (selection === 'published&revision=31') {
        expect(await region.findByText(/Fixture Site.*Gate.*published revision 31/)).toBeVisible()
        expect(region.getByText(/12\/31\/2026.*01\/01\/2027.*MST/)).toBeVisible()
      } else {
        expect(await region.findByRole('alert')).toHaveTextContent('no longer available')
      }
      expect(region.queryByRole('button', { name: 'Review assignment' })).toBeNull()
      expect(mocks.getSchedulerWeek).toHaveBeenCalledWith('2026-12-27')
      fireEvent.click(screen.getByRole('button', { name: 'Next week' }))
      await waitFor(() => expect(screen.getByTestId('location')).not.toHaveTextContent('conflict='))
    },
  )

  it('keeps Schedule and Scheduler week selections independent across route remounts', async () => {
    mocks.sessionPermissions = ['schedule.view', 'scheduler.view']
    const queryClient = createQueryClient()
    render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter initialEntries={['/schedule']}>
          <LocationProbe />
          <Routes>
            <Route path="/schedule" element={<><Link to="/scheduler">Go to Scheduler route</Link><SchedulePage /></>} />
            <Route path="/scheduler" element={<><Link to="/schedule">Go to Schedule route</Link><SchedulePage mode="scheduler" /></>} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    )

    await screen.findByRole('heading', { name: '10/18/2026 – 10/24/2026' })
    await waitFor(() => expect(mocks.getWeeklySchedule).toHaveBeenCalledWith('2026-10-18'))
    fireEvent.click(screen.getByRole('button', { name: 'Previous week' }))
    expect(await screen.findByRole('heading', { name: '10/11/2026 – 10/17/2026' })).toBeVisible()
    await waitFor(() => expect(mocks.getWeeklySchedule).toHaveBeenCalledWith('2026-10-11'))

    fireEvent.click(screen.getByRole('link', { name: 'Go to Scheduler route' }))
    expect(await screen.findByRole('heading', { name: '10/18/2026 – 10/24/2026' })).toBeVisible()
    expect(screen.getByTestId('location')).toHaveTextContent('/scheduler?week=2026-10-18')

    fireEvent.click(screen.getByRole('button', { name: 'Previous week' }))
    await screen.findByRole('heading', { name: '10/11/2026 – 10/17/2026' })
    fireEvent.click(screen.getByRole('button', { name: 'Previous week' }))
    expect(await screen.findByRole('heading', { name: '10/04/2026 – 10/10/2026' })).toBeVisible()
    await waitFor(() => expect(mocks.getSchedulerWeek).toHaveBeenCalledWith('2026-10-04'))

    fireEvent.click(screen.getByRole('link', { name: 'Go to Schedule route' }))
    expect(await screen.findByRole('heading', { name: '10/11/2026 – 10/17/2026' })).toBeVisible()
    expect(screen.getByTestId('location')).toHaveTextContent('/schedule?week=2026-10-11&range=2w')
    expect(mocks.rpc).not.toHaveBeenCalledWith('sygilant_schedule_publish_warnings_v1')
  })

  it('keeps a fresh Scheduler draft out of Schedule and calendar exports for the same manager and week', async () => {
    mocks.sessionPermissions = ['schedule.view', 'scheduler.view']
    const queryClient = createQueryClient()
    queryClient.setDefaultOptions({ queries: { retry: false, staleTime: Infinity } })
    const week = '2026-10-18'
    const published = {
      id: '22222222-2222-4222-8222-222222222222', week_starts_on: week, revision: 4,
      status: 'published', published_at: '2026-10-17T12:00:00Z',
      shifts: [{
        id: '44444444-4444-4444-8444-444444444444',
        starts_at: '2026-10-19T17:00:00Z', ends_at: '2026-10-20T01:00:00Z',
        time_zone: 'America/Denver', headcount_required: 1, is_open: false, is_overtime: false,
        requires_armed: false, payrollCategory: 'regular', notes: null, event: null, assignments: [],
        post: { id: '55555555-5555-4555-8555-555555555555', name: 'Gate',
          site: { id: '66666666-6666-4666-8666-666666666666', code: 'T', name: 'Published site' } },
      }],
    }
    const draft = {
      ...published, id: '33333333-3333-4333-8333-333333333333',
      status: 'draft', published_at: null, revision: 5,
      shifts: [{ ...published.shifts[0], is_open: true, post: {
        ...published.shifts[0].post, site: { ...published.shifts[0].post.site, name: 'Unpublished site' },
      } }],
    }
    mocks.getSchedulerWeek.mockResolvedValue(draft)
    mocks.getWeeklySchedule.mockResolvedValue(published)
    render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter initialEntries={['/scheduler']}>
          <Routes>
            <Route path="/scheduler" element={<><Link to="/schedule">Go to Schedule</Link><SchedulePage mode="scheduler" /></>} />
            <Route path="/schedule" element={<SchedulePage />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    )
    expect(await screen.findByText('Working draft is open')).toBeVisible()
    expect(screen.queryByText(/Draft revision 5|Draft · Revision 5/i)).toBeNull()
    expect(screen.getByText('Draft changes are not live')).toBeVisible()
    expect(screen.getAllByText('Unpublished site').length).toBeGreaterThan(0)
    expect(screen.queryByRole('button', { name: 'Add to calendar' })).toBeNull()
    expect(mocks.getWeeklySchedule).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('link', { name: 'Go to Schedule' }))
    expect(await screen.findByText('Published shifts')).toBeVisible()
    expect(screen.queryByText('Draft shifts')).toBeNull()
    expect(screen.queryByText('Unpublished site')).toBeNull()
    expect(screen.getAllByText('Published site').length).toBeGreaterThan(0)
    expect(screen.getAllByText('Closed')).toHaveLength(2)
    expect(screen.queryByText('1 open')).toBeNull()
    expect(screen.getByText('Open slots').parentElement).toHaveTextContent('Open slots0')
    expect(screen.getByText('Revision 4')).toBeVisible()
    fireEvent.click(screen.getByRole('button', { name: 'Add to calendar' }))
    expect(mocks.downloadScheduleCalendar).toHaveBeenCalledExactlyOnceWith(published, { calendarName: 'SygShift Team Schedule' })
    expect(mocks.getWeeklySchedule).toHaveBeenCalledExactlyOnceWith(week)
    expect(mocks.getSchedulerWeek).toHaveBeenCalledExactlyOnceWith(week)

    mocks.getWeeklySchedule.mockResolvedValue(null)
    await queryClient.invalidateQueries({ queryKey: ['weekly-schedule', week] })
    expect(await screen.findByText('No published schedule exists for this selected week.')).toBeVisible()
    expect(screen.getByText('No published schedule for this week')).toBeVisible()
    expect(screen.queryByText('Checking schedule data')).toBeNull()
    expect(screen.queryByRole('button', { name: 'Add to calendar' })).toBeNull()
    expect(screen.queryByText('Draft shifts')).toBeNull()

    fireEvent.click(screen.getByRole('link', { name: 'Open Scheduler' }))
    expect(await screen.findByText('Working draft is open')).toBeVisible()
    expect(screen.queryByText(/Draft revision 5|Draft · Revision 5/i)).toBeNull()
  })

  it('drops the previous employee range and falls back to the current employee-local week on account change', async () => {
    const queryClient = createQueryClient()
    render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter initialEntries={['/schedule']}>
          <LocationProbe />
          <Routes>
            <Route path="/schedule" element={<SchedulePage />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    )

    await screen.findByText('10/11/2026 - 10/24/2026')
    fireEvent.click(screen.getByRole('button', { name: '1 week' }))
    fireEvent.click(screen.getByRole('button', { name: 'Previous week' }))
    await screen.findByText('10/04/2026 - 10/10/2026')

    mocks.sessionEmployeeId = '33333333-3333-4333-8333-333333333333'
    queryClient.setQueryData(['session-context'], sessionContext())

    expect(await screen.findByText('10/11/2026 - 10/24/2026')).toBeVisible()
    await waitFor(() => expect(screen.queryByText('10/04/2026 - 10/10/2026')).not.toBeInTheDocument())
    expect(screen.getByRole('button', { name: '2 weeks' })).toHaveClass('is-active')
    await waitFor(() => expect(screen.getByTestId('location'))
      .toHaveTextContent('/schedule?week=2026-10-11&range=2w'))
  })

  it('refetches fresh cached coverage after narrower grants, an access reset or an employee switch', async () => {
    mocks.sessionPermissions = ['schedule.view']
    const queryClient = createQueryClient()
    queryClient.setDefaultOptions({ queries: { retry: false, staleTime: Infinity } })
    render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter initialEntries={['/schedule']}>
          <SchedulePage />
        </MemoryRouter>
      </QueryClientProvider>,
    )
    expect(await screen.findByText('Published shifts')).toBeVisible()
    expect(mocks.getWeeklySchedule).toHaveBeenCalledTimes(1)
    mocks.getWeeklySchedule.mockResolvedValue(null)
    mocks.sessionPermissions = ['schedule.delete_shift']
    queryClient.setQueryData(['session-context'], sessionContext())
    expect(await screen.findByText('No published schedule exists for this selected week.')).toBeVisible()
    expect(mocks.getWeeklySchedule).toHaveBeenCalledTimes(2)

    queryClient.setQueryData(['session-context'], { ...sessionContext(), accessGeneration: 2 })
    await waitFor(() => expect(mocks.getWeeklySchedule).toHaveBeenCalledTimes(3))
    mocks.sessionEmployeeId = '33333333-3333-4333-8333-333333333333'
    queryClient.setQueryData(['session-context'], { ...sessionContext(), accessGeneration: 2 })
    await waitFor(() => expect(mocks.getWeeklySchedule).toHaveBeenCalledTimes(4))
    expect(mocks.getSchedulerWeek).not.toHaveBeenCalled()
  })

  it('shows the same employee and shift ranges on Home and Events without mixing time zones', async () => {
    mocks.sessionPermissions = ['events.view']
    const client = createQueryClient()
    client.setDefaultOptions({ queries: { retry: false, staleTime: Infinity } })
    client.setQueryData(['session-context'], { ...sessionContext(), displayName: 'Test McTester' })
    client.setQueryData(['active-announcement-banners', 'home'], [])
    client.setQueryData(['my-document-action-count'], 0)
    const openings = {
      employeeId: mocks.sessionEmployeeId, role: 'guard', opportunities: [{
        id: '44444444-4444-4444-8444-444444444444',
        starts_at: '2026-10-21T17:00:00Z', ends_at: '2026-10-22T01:00:00Z', time_zone: 'America/Los_Angeles',
        assignments: [], requests: [], headcount_required: 1, requires_armed: false, notes: null,
        post: { name: 'Gate', site: { code: 'T', name: 'Site T' } }, event: null,
      }],
    }
    client.setQueryData(['open-opportunities', 'home'], openings)
    client.setQueryData(['open-opportunities'], openings)
    render(<QueryClientProvider client={client}><MemoryRouter>
      <Routes>
        <Route path="/" element={<OverviewPage />} />
        <Route path="/events" element={<EventsPage />} />
      </Routes>
    </MemoryRouter></QueryClientProvider>)
    const range = 'Your time: Wed, 10/21/2026 · 1:00 PM (13:00) – 9:00 PM (21:00) EDT · Shift time: Wed, 10/21/2026 · 10:00 AM (10:00) – 6:00 PM (18:00) PDT'
    expect(await screen.findByText(range, { exact: false })).toBeVisible()
    fireEvent.click(screen.getByRole('link', { name: 'View shift' }))
    expect(await screen.findByText(range)).toBeVisible()
    expect(mocks.getSessionContext).not.toHaveBeenCalled()
  })

  it('shows no publication on Operations Home instead of treating a draft-only week as fully covered', async () => {
    mocks.sessionPermissions = ['home.operations.view', 'operations.view', 'schedule.view', 'scheduler.view']
    mocks.getWeeklySchedule.mockResolvedValue(null)
    const queryClient = createQueryClient()
    queryClient.setDefaultOptions({ queries: { retry: false, staleTime: Infinity } })
    queryClient.setQueryData(['overview-metrics'], {})
    queryClient.setQueryData(['request-center', 'home'], { callOffs: [], timeOff: [], shiftRequests: [] })
    queryClient.setQueryData(['active-announcement-banners', 'home'], [])
    queryClient.setQueryData(['my-document-action-count'], 0)
    render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter>
          <OverviewPage />
        </MemoryRouter>
      </QueryClientProvider>,
    )
    expect(await screen.findByText('No schedule has been published for this week.')).toBeVisible()
    expect(screen.queryByText('No immediate coverage gaps.')).toBeNull()
    expect(mocks.getWeeklySchedule).toHaveBeenCalledExactlyOnceWith('2026-10-18')
    expect(mocks.getSchedulerWeek).not.toHaveBeenCalled()
  })
})
