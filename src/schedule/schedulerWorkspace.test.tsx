import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { SchedulePage } from '../pages/SchedulePage'

const fixture = vi.hoisted(() => ({
  owner: '11111111-1111-4111-8111-111111111111',
  permissions: ['scheduler.view'],
  getSchedulerWeek: vi.fn(),
  openDraft: vi.fn(),
  publish: vi.fn(),
}))

vi.mock('../lib/supabase', () => ({
  isSupabaseConfigured: true,
  getSupabaseClient: () => ({
    channel: () => ({ on() { return this }, subscribe() { return this } }),
    removeChannel: vi.fn(),
    rpc: async () => ({ data: [], error: null }),
  }),
}))
vi.mock('../data/auth', async (original) => ({
  ...await original<typeof import('../data/auth')>(),
  getSessionContext: async () => ({
    employeeId: fixture.owner, permissions: fixture.permissions, role: 'guard', timeZone: 'America/Denver',
  }),
}))
vi.mock('../data/schedule', async (original) => ({
  ...await original<typeof import('../data/schedule')>(),
  getScheduleBuilderOptions: async () => ({ employees: [], posts: [] }),
  getSchedulerWeek: fixture.getSchedulerWeek,
  ensureScheduleDraft: fixture.openDraft,
  publishScheduleDraft: fixture.publish,
}))
vi.mock('../data/availability', () => ({ getAvailabilityWorkspace: async () => ({ availability: [] }) }))
vi.mock('../data/maintenance', () => ({ getMaintenanceStatus: async () => ({ serverTime: '2026-12-22T10:00:00Z' }) }))

function mount(detached = false) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const view = render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[`/scheduler?week=2099-01-04${detached ? '&grid=1' : ''}`]}>
        <SchedulePage mode="scheduler" />
      </MemoryRouter>
    </QueryClientProvider>,
  )
  return { ...view, client, elements: within(view.container) }
}

function enableLocks() {
  const held = new Set<string>()
  const request = async (name: string, options: LockOptions, run: (lock: Lock | null) => Promise<void>) => {
    expect(options.ifAvailable).toBe(true)
    if (held.has(name)) return run(null)
    held.add(name)
    try { await run({ name, mode: 'exclusive' }) } finally { held.delete(name) }
  }
  Object.defineProperty(navigator, 'locks', { configurable: true, value: { request } })
  return held
}

const originalLocks = Object.getOwnPropertyDescriptor(navigator, 'locks')

describe('Scheduler display and pop-out coordination', () => {
  beforeEach(() => {
    localStorage.clear()
    sessionStorage.clear()
    fixture.owner = '11111111-1111-4111-8111-111111111111'
    fixture.permissions = ['scheduler.view']
    fixture.getSchedulerWeek.mockReset().mockImplementation(async (week: string) => ({
      id: '22222222-2222-4222-8222-222222222222', status: 'published', revision: 3,
      shifts: [], week_starts_on: week,
    }))
    Object.defineProperty(navigator, 'locks', { configurable: true, value: undefined })
  })
  afterEach(() => {
    if (originalLocks) Object.defineProperty(navigator, 'locks', originalLocks)
    else Reflect.deleteProperty(navigator, 'locks')
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
    expect(fixture.openDraft).not.toHaveBeenCalled()
    expect(fixture.publish).not.toHaveBeenCalled()
  })

  it('remembers independent panel choices per user, while focus yields Escape to a modal first', async () => {
    const first = mount()
    await screen.findByLabelText('Published schedule summary')
    fireEvent.click(screen.getByRole('button', { name: 'Hide six-week planner' }))
    expect(screen.queryByLabelText('Six-week planning shortcuts')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Focus mode' }))
    expect(screen.queryByLabelText('Published schedule summary')).toBeNull()
    expect(screen.queryByLabelText('Scheduler workspace')).toBeNull()
    const dialog = document.createElement('dialog')
    dialog.open = true
    document.body.append(dialog)
    fireEvent.keyDown(dialog, { key: 'Escape' })
    expect(screen.getByRole('button', { name: 'Exit focus' })).toBeVisible()
    dialog.remove()
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(screen.getByLabelText('Published schedule summary')).toBeVisible()
    fireEvent.click(screen.getByRole('button', { name: 'Hide summary' }))
    first.unmount()
    const second = mount()
    await screen.findByRole('button', { name: 'Show summary' })
    expect(screen.getByRole('button', { name: 'Show six-week planner' })).toBeVisible()
    second.unmount()
    fixture.owner = '33333333-3333-4333-8333-333333333333'
    mount()
    expect(await screen.findByLabelText('Published schedule summary')).toBeVisible()
    expect(screen.getByLabelText('Six-week planning shortcuts')).toBeVisible()
  })

  it('uses the same authenticated week, allows only one writer and refreshes before handing back', async () => {
    const held = enableLocks()
    const signals: unknown[] = []
    const channels = new Set<SignalChannel>()
    class SignalChannel {
      onmessage?: (event: { data: unknown }) => void
      constructor() { channels.add(this) }
      close() { channels.delete(this) }
      postMessage(data: unknown) {
        signals.push(data)
        channels.forEach((channel) => { if (channel !== this) channel.onmessage?.({ data }) })
      }
    }
    vi.stubGlobal('BroadcastChannel', SignalChannel)
    fixture.permissions = ['scheduler.view', 'scheduler.manage']
    const open = vi.spyOn(window, 'open').mockReturnValue(null)
    const original = mount()
    await original.elements.findByText('Add shift or event')
    fireEvent.click(original.elements.getByText('Pop out grid'))
    expect(open).toHaveBeenCalledWith(expect.stringMatching(/^\/scheduler\?week=2099-01-04&grid=1&view=[a-f0-9-]{36}$/), '_blank', expect.stringContaining('noopener,noreferrer'))
    expect(original.elements.queryByText('Add shift or event')).toBeNull()
    const child = mount(true)
    expect(await child.elements.findByText('Exit focus')).toBeVisible()
    await child.elements.findByText('Add shift or event')
    const refresh = vi.spyOn(original.client, 'invalidateQueries')
    child.client.setQueryData(['weekly-schedule', '2099-01-04', 'scheduler', 'test'], { revision: 7 })
    expect(refresh).toHaveBeenCalledWith({ queryKey: ['weekly-schedule'] })
    expect(signals).toEqual(['refresh'])
    fireEvent.click(original.elements.getByText('Resume editing here'))
    await original.elements.findByText(/Finish editing and close/)
    expect(original.elements.queryByText('Add shift or event')).toBeNull()
    child.unmount()
    await waitFor(() => expect(held.size).toBe(0))
    const refetch = vi.spyOn(original.client, 'refetchQueries')
    fireEvent.click(original.elements.getByText('Resume editing here'))
    await original.elements.findByText('Add shift or event')
    expect(refetch).toHaveBeenCalled()
  })

  it('keeps inline site changes in place and warns before switching windows', async () => {
    fixture.permissions = ['scheduler.manage']
    const open = vi.spyOn(window, 'open').mockReturnValue(null)
    const view = mount()
    await screen.findByText('Add shift or event')
    const settings = document.createElement('div')
    settings.className = 'roster-settings__body'
    view.container.querySelector('.page--scheduler')!.append(settings)
    fireEvent.click(screen.getByText('Pop out grid'))
    expect(open).not.toHaveBeenCalled()
    expect(screen.getByText(/close site settings/)).toBeVisible()
    expect(settings).toBeInTheDocument()
  })

  it('does not enable an editor if the protected refresh fails', async () => {
    enableLocks()
    fixture.permissions = ['scheduler.manage']
    fixture.getSchedulerWeek.mockRejectedValue(new Error('Unavailable'))
    mount(true)
    await screen.findByText(/Could not verify the latest schedule/)
    expect(screen.queryByText('Add shift or event')).toBeNull()
  })

  it('keeps detached editing disabled without browser locks even after exiting focus', async () => {
    fixture.permissions = ['scheduler.manage']
    mount(true)
    await screen.findByText(/only supports editing in the original/)
    fireEvent.click(screen.getByText('Exit focus'))
    await waitFor(() => expect(screen.getByLabelText('Scheduler workspace')).toBeVisible())
    expect(screen.queryByText('Start schedule work')).toBeNull()
    expect(screen.queryByText('Add shift or event')).toBeNull()
  })

  it('does not grant edit controls to a view-only user in a pop-out', async () => {
    enableLocks()
    mount(true)
    await screen.findByText('Exit focus')
    expect(screen.queryByText(/Read-only\.|Checking for other editors/)).toBeNull()
    fireEvent.click(screen.getByText('Exit focus'))
    expect(screen.getByText('Hide six-week planner')).toBeVisible()
    expect(screen.queryByText(/Read-only\.|Checking for other editors/)).toBeNull()
    expect(screen.queryByText('Resume editing here')).toBeNull()
    expect(screen.queryByText('Add shift or event')).toBeNull()
  })
})
