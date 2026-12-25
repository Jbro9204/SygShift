import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { getLiveNotifications } from '../data/liveNotifications'
import { EventsPage } from './EventsPage'
import { NotificationsPage } from './NotificationsPage'

const mock = vi.hoisted(() => ({ rpc: vi.fn() }))
vi.mock('../lib/supabase', () => ({ isSupabaseConfigured: true, getSupabaseClient: () => mock }))
vi.mock('../components/NotificationPreferences', () => ({ NotificationPreferences: () => null }))

const employeeId = '12000000-0000-4000-8000-000000000001'
const otherId = '12000000-0000-4000-8000-000000000002'
const opening = {
  starts_at: '2099-12-24T22:00:00Z', ends_at: '2099-12-25T06:00:00Z', time_zone: 'America/Denver',
  headcount_required: 1, requires_armed: false, is_overtime: false, schedules: { status: 'published' },
  event: null, assignments: [], requests: [],
  post: { id: employeeId, name: 'Training', site: { id: otherId, name: 'Site T', code: 'STET' } },
}
const notice = {
  id: employeeId, sourceType: 'corrective_action', sourceId: otherId, senderName: 'Private Employee',
  actionPath: '/private', title: 'Private information', body: 'Private text', actionLabel: 'Private action',
  priority: 'important', createdAt: '2026-12-24T20:00:00Z', requiresAcknowledgement: true, actionRequired: true,
  resolvedAt: null, readAt: null, acknowledgedAt: null, expiresAt: null,
}
function openPage(path: string) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  client.setQueryData(['session-context'], { employeeId, role: 'guard', displayName: 'Test McTester', timeZone: 'America/Denver' })
  render(<QueryClientProvider client={client}><MemoryRouter initialEntries={[path]}>
    {path === '/events' ? <EventsPage /> : <NotificationsPage />}
  </MemoryRouter></QueryClientProvider>)
  return client
}

beforeEach(() => mock.rpc.mockReset())

describe('McTester personal feeds on a rolling upgrade', () => {
  it('keeps qualified openings, rates and review state, not names, user IDs or private notes', async () => {
    mock.rpc.mockResolvedValueOnce({ data: { role: 'guard', employeeId, opportunities: [
      { ...opening, id: employeeId, notes: 'Pay: $25/hr\r\nSupervisor resolution: assigned by ' + otherId + '\nSupervisor note: Private Employee\nPrivate continuation' },
      { ...opening, id: otherId, notes: 'Imported schedule assignee: Private Employee\nAssignment status: needs supervisor review\nRate: Private Employee' },
    ] } })
    const client = openPage('/events')
    expect(await screen.findByText('$25/hr')).toBeVisible()
    expect(screen.getByText('Supervisor review required')).toBeVisible()
    expect(screen.getByRole('button', { name: 'Request to work' })).toBeVisible()
    expect(document.body.textContent).not.toMatch(/Private|Supervisor resolution|Original assignee|12000000-/)
    expect(JSON.stringify(client.getQueryData(['open-opportunities']))).not.toMatch(/Private|Supervisor resolution|Imported schedule assignee/)
  })

  it('preserves the action and acknowledgment but not another staff name, and uses the date of the notice', async () => {
    mock.rpc.mockResolvedValueOnce({ data: {
      permissions: { canSend: false, canManageDelivery: false }, summary: { unread: 2, requiresAction: 1, urgent: 0 },
      page: { number: 1, size: 10, total: 2, totalPages: 1 }, notifications: [notice,
        { ...notice, id: otherId, sourceType: 'accountability_writeup', requiresAcknowledgement: false, actionRequired: false,
          createdAt: '2026-07-07T20:00:00Z' }],
    } })
    openPage('/notifications')
    expect(await screen.findByText('Protected employment notice')).toBeVisible()
    expect(screen.getByText('Attendance record updated')).toBeVisible()
    expect(screen.getByText(/12\/24\/2026.*MST/)).toBeVisible()
    expect(screen.getByText(/07\/07\/2026.*MDT/)).toBeVisible()
    expect(screen.getByRole('button', { name: 'Acknowledge' })).toBeVisible()
    expect(screen.getByRole('link', { name: 'Review and respond' })).toHaveAttribute('href', '/actions?checkpoint=required')
    expect(document.body.textContent).not.toMatch(/Private Employee|Private information|Private text/)
  })

  it('distinguishes pages from the total and updates a stale bell without treating action as read', async () => {
    mock.rpc.mockResolvedValueOnce({ data: {
      permissions: { canSend: false, canManageDelivery: false }, summary: { unread: 17, requiresAction: 1, urgent: 0 },
      page: { number: 1, size: 10, total: 22, totalPages: 3 },
      notifications: [notice, { ...notice, id: otherId, readAt: '2026-12-25T16:00:00Z' }],
    } })
    const client = openPage('/notifications')
    expect(await screen.findByText(/1 unread on this page · 17 unread across all pages/)).toBeVisible()
    expect(screen.getAllByRole('button', { name: 'Mark read' })).toHaveLength(1)
    expect(screen.getByRole('button', { name: 'Show all unread' })).toBeVisible()
    expect(client.getQueryData(['my-notifications', 'badge'])).toMatchObject({ unread: 17, requiresAction: 1 })
  })

  it('redacts live toasts while preserving the guided personal route and unrelated notices', async () => {
    const direct = { ...notice, sourceType: 'direct', title: 'Personal message' }
    mock.rpc.mockResolvedValueOnce({ data: {
      serverTime: '2026-12-24T20:01:00Z',
      notifications: [{ ...notice, actionPath: '/hr/my-tasks' }, direct],
    } })
    const result = await getLiveNotifications(null)
    expect(result.notifications[0]).toMatchObject({
      title: 'Protected employment notice', actionPath: '/hr/my-tasks', sourceId: otherId,
    })
    expect(result.notifications[1].title).toBe('Personal message')
  })
})
