import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { CommunicationWorkspace } from '../data/announcements'
import { AnnouncementsPage, ComposerModal } from './AnnouncementsPage'

const calls = vi.hoisted(() => ({ pilot: vi.fn(), preview: vi.fn(), save: vi.fn(), publish: vi.fn() }))
vi.mock('../data/announcements', async (load) => ({
  ...await load<typeof import('../data/announcements')>(),
  getCommunicationWorkspace: async () => ({ ...workspace, permissions: { ...workspace.permissions, canManageBanners: false } }),
  getAnnouncementHistory: async () => ({ items: [], page: { number: 1, total: 0, totalPages: 1 } }),
  getAnnouncementWorkItems: async () => ({ items: [], page: { number: 1, total: 0, totalPages: 1 } }),
  workEmailDeliveryPilot: calls.pilot,
  previewAnnouncementWorkItem: calls.preview,
  saveAnnouncementWorkItem: calls.save,
  publishAnnouncementWorkItem: calls.publish,
}))
vi.mock('../lib/supabase', () => ({ isSupabaseConfigured: true }))

const workspace: CommunicationWorkspace = {
  permissions: { canSend: true, canManageAcknowledgments: true, canManageBanners: true, hasMfa: true },
  summary: { activeBanners: 0, draftsScheduled: 0, awaitingAcknowledgment: 0 },
  roles: ['admin'], posts: [], overview: { active: [], drafts: [], recent: [] },
  templates: [{ key: 'qa', name: 'Test notice', description: 'Internal test', kind: 'general', requiredFields: [], recipientRoles: ['guard'], displayOrder: 1 }],
}

it('shows a previously queued work email only in history and never sends from navigation', async () => {
  calls.pilot.mockResolvedValue({ state: 'queued' })
  render(<QueryClientProvider client={new QueryClient()}>
    <AnnouncementsPage />
  </QueryClientProvider>)
  fireEvent.click(await screen.findByRole('button', { name: /History & Acknowledgments/ }))
  const note = await screen.findByText(/work email test was previously queued/i)
  expect(note.closest('[role="alert"], .inline-alert')).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'Overview' }))
  expect(screen.queryByText(/work email test was previously queued/i)).toBeNull()
  expect(calls.pilot.mock.calls).toEqual([[false]])
})

describe('announcement composer timing', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    HTMLDialogElement.prototype.showModal = function () { this.open = true }
    HTMLDialogElement.prototype.close = function () { this.open = false }
    render(<QueryClientProvider client={new QueryClient()}>
      <ComposerModal workspace={workspace} onClose={vi.fn()} />
    </QueryClientProvider>)
    fireEvent.click(screen.getByRole('button', { name: /Test notice/ }))
  })

  it('recovers one publication after a lost receipt without creating a second draft or selecting email', async () => {
    calls.preview.mockResolvedValue({ title: 'Isolated preview', body: 'Fixture', recipientCount: 1 })
    calls.save.mockResolvedValue({ id: 'synthetic-draft', recipientCount: 1 })
    const receipts = new Set<string>()
    calls.publish.mockImplementation(async (draftId: string) => {
      if (receipts.has(draftId)) return { id: 'synthetic-announcement', alreadyPublished: true }
      receipts.add(draftId)
      throw new Error('offline after commit')
    })
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }))
    fireEvent.click(screen.getByLabelText('Email'))
    fireEvent.click(screen.getByRole('button', { name: 'Preview audience' }))
    const publish = await screen.findByRole('button', { name: 'Publish now' })
    await act(async () => { for (let i = 0; i < 30; i++) publish.click() })
    expect(await screen.findByRole('alert')).toHaveTextContent('Publication was not confirmed')
    expect(calls.publish).toHaveBeenCalledTimes(1)
    fireEvent.click(publish)
    await waitFor(() => expect(calls.publish).toHaveBeenCalledTimes(2))
    expect(calls.save).toHaveBeenCalledTimes(1)
    expect(calls.save).toHaveBeenCalledWith(expect.objectContaining({ deliveryChannels: ['employee_home'] }))
    expect(receipts.size).toBe(1)
  })

  it('refuses to publish when the saved audience no longer matches the preview', async () => {
    calls.preview.mockResolvedValue({ title: 'Preview', body: 'Fixture', recipientCount: 1 })
    calls.save.mockResolvedValue({ id: 'isolated-draft', recipientCount: 2 })
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }))
    fireEvent.click(screen.getByRole('button', { name: 'Preview audience' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Publish now' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('The audience changed')
    expect(calls.publish).not.toHaveBeenCalled()
  })

  it('blocks Continue and direct navigation for stale or equal expiry, but accepts an open-ended notice', async () => {
    const expires = screen.getByLabelText('Visible until (optional)')
    fireEvent.change(expires, { target: { value: '2000-02-10T17:00' } })
    expect(screen.getByRole('alert')).toHaveTextContent('Visible until must be after the publish time.')
    expect(screen.getByRole('button', { name: 'Continue' })).toBeDisabled()
    expect(screen.getByRole('button', { name: /Audience/ })).toBeDisabled()
    expect(screen.getByRole('button', { name: /Preview/ })).toBeDisabled()
    fireEvent.change(screen.getByLabelText('Schedule for (optional)'), { target: { value: '2099-02-10T18:00' } })
    fireEvent.change(expires, { target: { value: '2099-02-10T18:00' } })
    expect(screen.getByRole('button', { name: 'Continue' })).toBeDisabled()
    expect(calls.preview).not.toHaveBeenCalled()
    fireEvent.change(expires, { target: { value: '' } })
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }))
    calls.preview.mockResolvedValue({ title: 'Preview only', body: 'Internal test', recipientCount: 1 })
    fireEvent.click(screen.getByRole('button', { name: 'Preview audience' }))
    expect(await screen.findByText('Preview only')).toBeVisible()
    expect(calls.preview).toHaveBeenCalledWith(expect.objectContaining({ expiresAt: null }))
    expect(calls.save).not.toHaveBeenCalled()
    expect(calls.publish).not.toHaveBeenCalled()
  })
})
