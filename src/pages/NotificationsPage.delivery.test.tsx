import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
const mocks = vi.hoisted(() => ({ process: vi.fn(), center: vi.fn(), inbox: vi.fn() }))
vi.mock('../lib/supabase', () => ({ isSupabaseConfigured: true }))
vi.mock('../data/operations', async (original) => ({ ...await original<typeof import('../data/operations')>(), processNotificationBatch: mocks.process, getNotificationCenter: mocks.center }))
vi.mock('../data/notifications', async (original) => ({ ...await original<typeof import('../data/notifications')>(), getMyNotifications: mocks.inbox }))
vi.mock('../components/NotificationPreferences', () => ({ NotificationPreferences: () => null }))
import { NotificationsPage } from './NotificationsPage'
import { HeaderNotificationButton } from '../components/HeaderNotificationButton'
const id = '10000000-0000-4000-8000-000000000001'
beforeEach(() => {
  HTMLDialogElement.prototype.showModal = function () { this.open = true }
  HTMLDialogElement.prototype.close = function () { this.open = false }
  mocks.inbox.mockResolvedValue({ permissions: { canSend: true, canManageDelivery: true }, summary: { unread: 0, requiresAction: 0, urgent: 0 }, notifications: [], page: { total: 0, totalPages: 1 } })
  mocks.center.mockResolvedValue({ summary: { pending: 1, delivered: 0, failed: 0 }, batches: [], page: { total: 0, totalPages: 1 } })
  mocks.process.mockReset()
})
it('names the SygShift inbox without changing the bell count, accessible name, or destination', async () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  client.setQueryData(['my-notifications', 'badge'], { unread: 11, requiresAction: 1, urgent: 0 })
  render(<QueryClientProvider client={client}><MemoryRouter initialEntries={['/notifications']}>
    <HeaderNotificationButton enabled={false} /><NotificationsPage />
  </MemoryRouter></QueryClientProvider>)
  const link = screen.getByRole('link', { name: 'Open notifications: 11 unread, action required' })
  expect(link).toHaveAttribute('href', '/notifications')
  expect(link).toHaveAttribute('title', 'SygShift employee notifications: 11 unread, action required')
  expect(link).toHaveTextContent('11')
  expect(await screen.findByText(/Sygilant counts alerts and required notices separately/)).toBeVisible()
})

describe('manual notification delivery outcomes', () => {
  it.each(['held', 'suppressed', 'no_recipients'])('shows guidance without a retry button for %s', async (status) => {
    mocks.center.mockResolvedValue({
      summary: { pending: 0, delivered: 1, failed: 0, held: 1, suppressed: 2, noRecipients: 3 },
      page: { total: 1, totalPages: 1 },
      batches: [{ id, status, subject: 'Coverage alert', messageType: 'shift_coverage', recipientCount: 1,
        channels: ['Email'], createdAt: '2026-12-24T12:00:00Z', guidance: 'Check the source notice.' }],
    })
    const user = userEvent.setup()
    render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><MemoryRouter initialEntries={['/notifications?view=delivery']}><NotificationsPage /></MemoryRouter></QueryClientProvider>)
    expect(await screen.findByText(/Held for review: 1 · Suppressed: 2 · No recipients: 3/)).toBeVisible()
    await user.click(screen.getByRole('button', { name: 'View details' }))
    expect(await screen.findByText('Check the source notice.')).toBeVisible()
    expect(screen.queryByRole('button', { name: /Retry/ })).not.toBeInTheDocument()
    expect(mocks.process).not.toHaveBeenCalled()
  })

  it('requires explicit confirmation before a bulk retry across filters', async () => {
    mocks.center.mockResolvedValue({ summary: { pending: 0, delivered: 1, failed: 2 }, page: { total: 0, totalPages: 1 }, batches: [] })
    const user = userEvent.setup()
    render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><MemoryRouter initialEntries={['/notifications?view=delivery']}><NotificationsPage /></MemoryRouter></QueryClientProvider>)
    await user.click(await screen.findByRole('button', { name: 'Retry failed' }))
    expect(await screen.findByText(/including jobs outside the current filters/)).toBeVisible()
    await user.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(mocks.process).not.toHaveBeenCalled()
  })
  it.each([
    { label: 'held', delivered: [], held: [id], suppressed: [], failed: [], processed: 1, expected: '1 held for review (not automatically resent)' },
    { label: 'accepted', delivered: [id], held: [], suppressed: [], failed: [], processed: 1, expected: '1 delivered' },
    { label: 'partial', delivered: [id], held: [id], suppressed: [id], failed: [], processed: 3, expected: '1 delivered, 1 suppressed (not sent), 1 held for review' },
    { label: 'zero', delivered: [], held: [], suppressed: [], failed: [], processed: 0, expected: 'No queued email jobs were waiting to process.' },
  ])('renders the confirmed $label result without claiming the queue was sent', async (result) => {
    mocks.process.mockResolvedValue({ ...result, requestId: 'test', requestedBy: 'admin' })
    render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><MemoryRouter initialEntries={['/notifications?view=delivery']}><NotificationsPage /></MemoryRouter></QueryClientProvider>)
    await userEvent.setup().click(await screen.findByRole('button', { name: 'Process queued' }))
    expect(await screen.findByRole('status')).toHaveTextContent(result.expected)
    expect(mocks.process).toHaveBeenCalledTimes(1)
    expect(screen.queryByText(/notification sent/i)).not.toBeInTheDocument()
  })
})
