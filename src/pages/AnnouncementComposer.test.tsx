import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { CommunicationWorkspace } from '../data/announcements'
import { ComposerModal } from './AnnouncementsPage'

const calls = vi.hoisted(() => ({ preview: vi.fn(), save: vi.fn(), publish: vi.fn() }))
vi.mock('../data/announcements', async (load) => ({
  ...await load<typeof import('../data/announcements')>(),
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
