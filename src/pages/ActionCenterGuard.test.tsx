import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ActionCenterPage } from './ActionCenterPage'

const mock = vi.hoisted(() => ({ rpc: vi.fn(), verify: vi.fn(), fetch: vi.fn() }))
vi.mock('../lib/supabase', () => ({
  isSupabaseConfigured: true,
  getSupabaseClient: () => ({
    rpc: mock.rpc,
    auth: { getSession: async () => ({ data: { session: { access_token: 'synthetic-guard' } } }) },
  }),
}))
vi.mock('../lib/protectedSessionHeaders', () => ({ appendProtectedSessionHeaders: (headers: Headers) => headers }))
vi.mock('../lib/identityVerificationCoordinator', () => ({ requestIdentityVerification: mock.verify }))
vi.mock('../data/auth', () => ({
  getSessionContext: async () => ({ employeeId: 'McTester', role: 'guard', permissions: ['actions.self.view'], hasMfa: false, timeZone: 'America/New_York' }),
  notifySessionContextChanged: vi.fn(),
}))

const timestamp = '2026-12-22T14:30:00Z'
const notice = {
  id: '00000000-0000-4000-8000-000000000001', announcementId: '00000000-0000-4000-8000-000000000002',
  version: 1, assignedAt: timestamp, dueAt: null, viewedAt: null, acknowledgedAt: null, status: 'pending',
  title: 'Welcome to SygShift', body: 'Site link: https://sygshift.sygilant.workers.dev',
}

function actions(pending: boolean) {
  return { data: {
    serverTimestamp: timestamp, announcements: pending ? [notice] : [], training: [], schedules: [],
    summary: { announcementCount: pending ? 1 : 0, trainingCount: 0, scheduleCount: 0 },
  }, error: null }
}

function mount() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(<QueryClientProvider client={client}><ActionCenterPage /></QueryClientProvider>)
}

describe('McTester guard Action Center', () => {
  beforeEach(() => {
    mock.verify.mockReset()
    vi.stubGlobal('fetch', mock.fetch.mockReset())
    mock.rpc.mockReset().mockImplementation(async (name: string) => {
      if (name === 'get_employee_action_center') return actions(true)
      if (name === 'complete_employee_action') return actions(false)
      if (name === 'get_my_guided_corrective_actions') return { data: { serverTimestamp: timestamp, items: [] } }
      throw new Error('Unexpected call: ' + name)
    })
  })
  afterEach(() => vi.unstubAllGlobals())

  it('keeps one notice confirmation in flight, refreshes an uncertain receipt and waits for a deliberate retry', async () => {
    mock.fetch.mockResolvedValue(Response.json({ enabled: true, total: 0, tasks: [] }))
    mount()
    const button = await screen.findByRole('button', { name: /I acknowledge/ })
    let reply!: (value: unknown) => void
    const pending = new Promise(resolve => { reply = resolve })
    mock.rpc.mockImplementationOnce(() => pending)
    const submissions = () => mock.rpc.mock.calls.filter(([name]) => name === 'complete_employee_action')
    await act(async () => { button.click(); button.click() })
    await waitFor(() => expect(submissions().length).toBeGreaterThan(0))
    await act(async () => reply(actions(true)))
    expect(submissions()).toHaveLength(1)
    expect(await screen.findByText(/acknowledgment was not confirmed/i)).toBeVisible()
    expect(mock.rpc.mock.calls.filter(([name]) => name === 'get_employee_action_center')).toHaveLength(2)
    fireEvent.click(await screen.findByRole('button', { name: /I acknowledge/ }))
    expect(await screen.findByText('Nothing needs your attention')).toBeVisible()
    expect(submissions()).toHaveLength(2)
  })

  it('does not resurrect another employee notice when concurrent acknowledgments resolve out of order', async () => {
    mock.fetch.mockResolvedValue(Response.json({ enabled: true, total: 0, tasks: [] }))
    const second = { ...notice, id: notice.announcementId, title: 'Second notice' }
    let reply!: (value: unknown) => void
    const firstReply = new Promise(resolve => { reply = resolve })
    mock.rpc.mockImplementation(async (name: string, body?: { target_action_id: string }) => {
      if (name === 'get_my_guided_corrective_actions') return { data: { serverTimestamp: timestamp, items: [] } }
      if (name === 'get_employee_action_center') return { data: { ...actions(true).data, announcements: [notice, second] } }
      if (name === 'complete_employee_action') return body?.target_action_id === notice.id ? firstReply : actions(false)
      throw new Error('Unexpected call ' + name)
    })
    mount()
    const [a, b] = await screen.findAllByRole('button', { name: /I acknowledge/ })
    await act(async () => { for (let i = 0; i < 25; i++) { a.click(); b.click() } })
    await waitFor(() => expect(screen.queryByText(second.title)).toBeNull())
    await act(async () => reply({ data: { ...actions(true).data, announcements: [second] } }))
    expect(await screen.findByText('Nothing needs your attention')).toBeVisible()
    expect(mock.rpc.mock.calls.filter(([name]) => name === 'complete_employee_action')).toHaveLength(2)
  })

  it('shows the employee and recorded shift time before acknowledging a schedule', async () => {
    mock.fetch.mockResolvedValue(Response.json({ enabled: true, total: 0, tasks: [] }))
    mock.rpc.mockImplementation(async (name: string) => {
      if (name === 'get_my_guided_corrective_actions') return { data: { serverTimestamp: timestamp, items: [] } }
      if (name !== 'get_employee_action_center') throw new Error('Unexpected call: ' + name)
      return { data: {
        ...actions(false).data,
        summary: { announcementCount: 0, trainingCount: 0, scheduleCount: 1 },
        schedules: [{
          id: notice.id, scheduleId: notice.announcementId, scheduleRevision: 1, weekStartsOn: '2026-12-20',
          publishedAt: timestamp, viewedAt: null, acknowledgedAt: null, status: 'pending',
          shifts: [{
            shiftId: '00000000-0000-4000-8000-000000000003', startsAt: timestamp, endsAt: '2026-12-22T22:30:00Z',
            timeZone: 'America/Denver', siteName: 'Site T', siteCode: 'T', postName: 'Gate', eventName: null,
            requiresArmed: false, isOvertime: false,
          }],
        }],
      } }
    })
    mount()
    const time = await screen.findByText(/Your time: Tue, 12\/22\/2026/)
    expect(screen.getByRole('heading', { name: 'Week of 12/20/2026' })).toBeVisible()
    expect(screen.getByText(/Published revision 1 on/)).toHaveTextContent('9:30 AM EST')
    expect(time).toHaveTextContent('9:30 AM (09:30) – 5:30 PM (17:30) EST · Shift time: Tue, 12/22/2026 · 7:30 AM (07:30) – 3:30 PM (15:30) MST')
    expect(screen.getByRole('button', { name: 'Acknowledge Schedule' })).toBeEnabled()
    expect(mock.rpc.mock.calls.some(([name]) => name === 'complete_employee_action')).toBe(false)
  })

  it('keeps acknowledgment usable during a 403, retries only after explicit verification and never rewrites history', async () => {
    mock.fetch.mockResolvedValueOnce(Response.json({ error: 'recent_hr_mfa_required' }, { status: 403 }))
      .mockResolvedValueOnce(Response.json({ enabled: true, total: 0, tasks: [] }))
    mock.verify.mockResolvedValue('authenticator')
    mount()
    const verify = await screen.findByRole('button', { name: 'Verify for HR actions' })
    expect(mock.verify).not.toHaveBeenCalled()
    expect(screen.getByText('Site link: https://app.sygilant.us')).toBeVisible()
    fireEvent.click(screen.getByRole('button', { name: /I acknowledge/ }))
    await waitFor(() => expect(mock.rpc).toHaveBeenCalledWith('complete_employee_action', {
      target_action_id: notice.id, target_action_type: 'announcement', target_attestation: null,
    }))
    expect(notice.body).toContain('workers.dev')
    expect(screen.queryByText('Nothing needs your attention')).not.toBeInTheDocument()
    fireEvent.click(verify)
    expect(await screen.findByText('Nothing needs your attention')).toBeVisible()
    expect(mock.verify).toHaveBeenCalledWith('hr')
    expect(mock.fetch).toHaveBeenCalledTimes(2)
  })

  it('does not block required reading on a pending optional request', async () => {
    mock.fetch.mockImplementation(() => new Promise(() => {}))
    mount()
    expect(await screen.findByRole('button', { name: /I acknowledge/ })).toBeEnabled()
    expect(screen.getByText('Checking HR actions…')).toBeVisible()
    expect(screen.queryByText('Loading Action Center')).not.toBeInTheDocument()
  })

  it('distinguishes authorization failures and never treats them as an MFA challenge', async () => {
    mock.fetch.mockResolvedValueOnce(Response.json({ error: 'forbidden' }, { status: 403 }))
    mount()
    expect(await screen.findByRole('button', { name: 'Retry HR actions' })).toBeVisible()
    expect(screen.getByRole('button', { name: /I acknowledge/ })).toBeEnabled()
    expect(mock.verify).not.toHaveBeenCalled()
  })

  it('keeps required actions usable when the HR verification window cannot be checked', async () => {
    mock.fetch.mockResolvedValueOnce(Response.json({ error: 'hr_mfa_window_failed' }, { status: 500 }))
    mount()
    expect(await screen.findByText(/HR verification could not be checked/)).toBeVisible()
    expect(screen.getByRole('button', { name: 'Retry HR actions' })).toBeVisible()
    expect(screen.getByRole('button', { name: /I acknowledge/ })).toBeEnabled()
    expect(screen.queryByRole('button', { name: 'Verify for HR actions' })).not.toBeInTheDocument()
    expect(mock.verify).not.toHaveBeenCalled()
  })
})
