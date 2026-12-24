import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { SupportHelpButton } from '../components/SupportHelpButton'
import { RecoveryContext } from '../hooks/useScopedRecovery'
import { bindRecoveryOwner, createScopedRecovery } from '../lib/scopedRecovery'
import { newTicketDraft, recoverTicketDraft, ticketDraftKey } from '../lib/supportTicketRecovery'
import { SupportTicketsPage } from './SupportTicketsPage'

const service = vi.hoisted(() => ({
  submitSupportTicket: vi.fn(), getSupportWorkspace: vi.fn(), getSupportTicket: vi.fn(),
  getSupportTicketAssignees: vi.fn(), markSupportTicketRead: vi.fn(), addSupportTicketMessage: vi.fn(),
  updateSupportTicket: vi.fn(),
}))
vi.mock('../lib/supabase', () => ({ isSupabaseConfigured: true }))
vi.mock('../data/support', () => service)

function ticket(id: string, subject: string) {
  return {
    id, ticketNumber: 'TKT-' + subject, subject, category: 'schedule', subcategory: 'Missing shift',
    confidential: false, status: 'new', priority: 'normal', submittedBy: { name: 'Test requester' },
    createdAt: '2026-12-21T12:00:00Z', updatedAt: '2026-12-21T13:00:00Z', description: 'Synthetic ticket.',
    canManage: false, events: [], messages: [],
  }
}
const first = ticket(crypto.randomUUID(), 'First')
const second = ticket(crypto.randomUUID(), 'Second')
const owner = 'employee-a-session-1'

function mount(path = '/', id = first.id, actor = owner) {
  bindRecoveryOwner(actor)
  const recovery = createScopedRecovery(actor, path)
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  const view = render(
    <RecoveryContext.Provider value={recovery}>
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={[path === '/support' && id ? path + '?ticket=' + id : path]}>
          <SupportHelpButton />
          {path === '/support' ? <SupportTicketsPage /> : null}
        </MemoryRouter>
      </QueryClientProvider>
    </RecoveryContext.Provider>,
  )
  return { ...view, recovery, client }
}
const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }))
const change = (name: string | RegExp, value: string) => fireEvent.change(screen.getByLabelText(name), { target: { value } })
const sample = 'Please check my assigned shift for this weekend.'
function draft(entry = 'Need Help?') {
  click(entry)
  fireEvent.click(screen.getByRole('radio', { name: /Schedule or assigned shift/ }))
  click('Continue')
  change('Specific issue', 'Missing shift')
  change('Subject', 'Weekend schedule')
  change('Complete description', sample)
}

beforeEach(() => {
  sessionStorage.clear()
  vi.resetAllMocks()
  HTMLDialogElement.prototype.showModal = function () { this.setAttribute('open', '') }
  HTMLDialogElement.prototype.close = function () { this.removeAttribute('open') }
  service.getSupportWorkspace.mockResolvedValue({
    tickets: [first, second], permissions: { staffAccess: false }, page: { number: 1, totalPages: 1, total: 2 },
  })
  service.getSupportTicket.mockImplementation(async (id) => id === first.id ? first : second)
  service.getSupportTicketAssignees.mockResolvedValue([])
  service.addSupportTicketMessage.mockResolvedValue(1)
  service.submitSupportTicket.mockResolvedValue(first)
})

describe('support intake refresh recovery', () => {
  it('labels staff targets from server state; never guesses a deadline for untracked tickets', async () => {
    service.getSupportWorkspace.mockResolvedValueOnce({
      tickets: [
        { ...first, responseTarget: { state: 'overdue', dueAt: '2026-12-24T13:00:00Z' } },
        { ...second, responseTarget: { state: 'answered', dueAt: '2026-12-24T14:00:00Z' } },
        ticket(crypto.randomUUID(), 'Legacy'),
      ],
      permissions: { staffAccess: true }, page: { number: 1, totalPages: 1, total: 3 },
    })
    mount('/support', '')
    expect(await screen.findByText('First response overdue')).toBeVisible()
    expect(screen.getByText('First response recorded')).toBeVisible()
    expect(screen.getByRole('button', { name: /Legacy/ })).not.toHaveTextContent('First response')
    expect(service.getSupportTicket).not.toHaveBeenCalled()
  })

  it('keeps the same input while searching, ignores late responses and does not open or mark the first ticket read', async () => {
    const user = userEvent.setup()
    const page = { number: 1, totalPages: 1, total: 1 }
    let resolveLate!: (result: unknown) => void
    service.getSupportWorkspace.mockImplementation(async ({ search }) => {
      if (search === 'TKT') return new Promise(resolve => { resolveLate = resolve })
      return { tickets: search ? [second] : [first, second], page, permissions: { staffAccess: true } }
    })
    mount('/support', '')
    await screen.findByText('First')
    const input = screen.getByLabelText('Search tickets')
    await user.type(input, 'TKT')
    await waitFor(() => expect(service.getSupportWorkspace).toHaveBeenCalledWith(expect.objectContaining({ search: 'TKT' })))
    expect(screen.getByLabelText('Search tickets')).toHaveFocus()
    await user.keyboard('-000042')
    await screen.findByText('Second')
    expect(input).toHaveValue('TKT-000042')
    expect(input).toHaveFocus()
    await act(async () => resolveLate({ tickets: [first], page, permissions: { staffAccess: true } }))
    expect(screen.queryByText('First')).toBeNull()
    expect(service.getSupportTicket).not.toHaveBeenCalled()
    expect(service.markSupportTicketRead).not.toHaveBeenCalled()
    await user.click(screen.getByText('Second'))
    expect(await screen.findByLabelText('Reply to ticket')).toBeVisible()
    expect(service.getSupportTicket).toHaveBeenCalledWith(second.id)
  })

  it('offers all statuses for missing tickets and keeps the filters usable after a failed search', async () => {
    const user = userEvent.setup()
    service.getSupportWorkspace.mockResolvedValueOnce({ tickets: [], page: { number: 1, totalPages: 1, total: 0 }, permissions: { staffAccess: true } })
    service.getSupportWorkspace.mockRejectedValueOnce(new Error('Could not load tickets'))
    mount('/support', '')
    await user.click(await screen.findByRole('button', { name: 'Search all statuses' }))
    expect(await screen.findByText('Could not load tickets')).toBeVisible()
    expect(screen.getByLabelText('Search tickets')).toBeVisible()
    await user.click(screen.getByRole('button', { name: 'Try again' }))
    expect(await screen.findByText('First')).toBeVisible()
    expect(service.getSupportWorkspace).toHaveBeenLastCalledWith(expect.objectContaining({ status: 'all', page: 1 }))
    expect(service.markSupportTicketRead).not.toHaveBeenCalled()
  })

  it.each(['/', '/schedule', '/support'])('restores a single Need Help? dialog at %s and clears it on cancel', async (path) => {
    const before = mount(path)
    draft()
    change('Subject', 'QA')
    before.unmount()
    const restored = mount(path)
    expect(screen.getAllByRole('dialog')).toHaveLength(1)
    expect(screen.getByLabelText('Subject')).toHaveValue('QA')
    expect(screen.getByLabelText('Complete description')).toHaveValue(sample)
    expect(screen.getByRole('button', { name: 'Continue' })).toBeDisabled()
    expect(service.submitSupportTicket).not.toHaveBeenCalled()
    click('Back')
    click('Cancel')
    expect(restored.recovery.read(ticketDraftKey)).toBeNull()
    restored.unmount()
    mount(path)
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('retains the review and request ID through failure, refresh, explicit retry and success', async () => {
    const before = mount('/support')
    await screen.findByLabelText('Search tickets')
    change('Search tickets', 'Weekend')
    draft('New support ticket')
    change(/When did this happen/, '2026-12-20')
    change(/Related record/, 'Shift or schedule')
    change(/Record, date/, 'Weekend')
    click('Continue')
    fireEvent.click(screen.getByLabelText(/An upcoming shift/))
    change('Number of people affected', '2')
    click('Continue')
    service.submitSupportTicket.mockRejectedValueOnce(new Error('Offline'))
    click('Submit Support Ticket')
    expect(await screen.findByText('Offline')).toBeVisible()
    const attempt = service.submitSupportTicket.mock.calls[0][0]
    before.unmount()
    const after = mount('/support')
    expect(screen.getAllByRole('dialog')).toHaveLength(1)
    expect(screen.getByText('Review your request')).toBeVisible()
    expect(await screen.findByLabelText('Search tickets')).toHaveValue('Weekend')
    expect(service.submitSupportTicket).toHaveBeenCalledTimes(1)
    click('Submit Support Ticket')
    await screen.findByText('Support ticket submitted')
    expect(service.submitSupportTicket.mock.calls[1][0]).toMatchObject({
      requestId: attempt.requestId, description: sample, occurredOn: '2026-12-20',
      impact: { affectedPeople: 2, upcomingShiftAffected: true },
      relatedContext: { type: 'Shift or schedule', reference: 'Weekend' },
    })
    expect(after.recovery.read(ticketDraftKey)).toBeNull()
    after.unmount()
    mount('/support')
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('does not let a late success erase a newer ticket', async () => {
    let complete!: (ticket: typeof first) => void
    const pending = new Promise<typeof first>((resolve) => { complete = resolve })
    service.submitSupportTicket.mockReturnValueOnce(pending)
    const before = mount()
    draft()
    click('Continue')
    click('Continue')
    click('Submit Support Ticket')
    await waitFor(() => expect(service.submitSupportTicket).toHaveBeenCalledTimes(1))
    before.unmount()
    const after = mount()
    click('Close dialog')
    draft()
    change('Subject', 'A different ticket')
    await act(async () => { complete(first); await pending })
    after.unmount()
    mount()
    expect(screen.getByLabelText('Subject')).toHaveValue('A different ticket')
  })

  it('isolates paths and employees; switching users cannot restore the previous draft', () => {
    const before = mount()
    draft()
    before.unmount()
    const otherPath = mount('/schedule')
    expect(screen.queryByRole('dialog')).toBeNull()
    otherPath.unmount()
    mount('/', first.id, 'employee-b-session-1')
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(JSON.stringify(sessionStorage)).not.toContain(sample)
  })

  it('drops previous copies for restricted details, confidential routing or a private category', () => {
    const before = mount()
    draft()
    change('Subject', 'MFA: 000000')
    expect(before.recovery.read(ticketDraftKey)).toBeNull()
    change('Subject', 'Schedule help')
    click('Continue')
    fireEvent.click(screen.getByLabelText(/This is a private HR/))
    expect(before.recovery.read(ticketDraftKey)).toBeNull()
    expect(screen.getByText(/For privacy/)).toBeVisible()
    fireEvent.click(screen.getByLabelText(/This is a private HR/))
    expect(before.recovery.read(ticketDraftKey)).toBeNull()
    click('Back')
    click('Back')
    fireEvent.click(screen.getByRole('radio', { name: /HR or employment question/ }))
    click('Continue')
    change('Subject', 'Private request')
    expect(JSON.stringify(sessionStorage)).not.toContain('Private request')
    before.unmount()
    mount()
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('rejects malformed, oversized, wrong-entry, incomplete and out-of-policy snapshots', () => {
    const value = { ...newTicketDraft(), category: 'schedule', step: 2 }
    for (const changes of [{ category: 'payroll' }, { step: 4 }, { subject: 'x'.repeat(161) }, { requestId: 'invalid' },
      { subcategory: 'Unsupported' }, { sourcePath: '/private' }, { attachments: ['data'] }]) {
      expect(recoverTicketDraft({ entry: 'sidebar', draft: { ...value, ...changes } }, 'sidebar')).toBeNull()
    }
    expect(recoverTicketDraft({ entry: 'workspace', draft: value }, 'sidebar')).toBeNull()
  })
})

describe('support replies', () => {
  it('restores only the selected ticket’s public reply, never sends on restore, and discards on request', async () => {
    const before = mount('/support')
    await screen.findByLabelText('Reply to ticket')
    change('Reply to ticket', sample)
    fireEvent.click(screen.getByText('Second'))
    expect(await screen.findByLabelText('Reply to ticket')).toHaveValue('')
    change('Reply to ticket', 'Second response')
    before.unmount()
    const after = mount('/support')
    expect(await screen.findByLabelText('Reply to ticket')).toHaveValue(sample)
    expect(service.addSupportTicketMessage).not.toHaveBeenCalled()
    click('Discard')
    after.unmount()
    const firstView = mount('/support')
    expect(await screen.findByLabelText('Reply to ticket')).toHaveValue('')
    firstView.unmount()
    mount('/support', second.id)
    expect(await screen.findByLabelText('Reply to ticket')).toHaveValue('Second response')
  })

  it('keeps failed replies, clears in-flight work and does not offer a successful reply again', async () => {
    const before = mount('/support')
    await screen.findByLabelText('Reply to ticket')
    change('Reply to ticket', sample)
    service.addSupportTicketMessage.mockRejectedValueOnce(new Error('Reply rejected'))
    click('Send reply')
    await screen.findByText('Reply rejected')
    before.unmount()
    const after = mount('/support')
    expect(await screen.findByLabelText('Reply to ticket')).toHaveValue(sample)
    click('Send reply')
    expect(JSON.stringify(sessionStorage)).not.toContain(sample)
    expect(await screen.findByText(/Reply added/)).toBeVisible()
    expect(service.addSupportTicketMessage).toHaveBeenCalledTimes(2)
    expect(service.addSupportTicketMessage).toHaveBeenLastCalledWith(first.id, sample, false)
    after.unmount()
    mount('/support')
    expect(await screen.findByLabelText('Reply to ticket')).toHaveValue('')
  })

  it('removes the public copy immediately when a manager selects internal; no note leaks to public', async () => {
    service.getSupportTicket.mockResolvedValueOnce({ ...first, canManage: true })
    const before = mount('/support')
    await screen.findByLabelText('Reply to ticket')
    change('Reply to ticket', sample)
    fireEvent.click(screen.getByLabelText(/Add as an internal note/))
    change('Internal note', 'Staff only')
    expect(screen.getByText(/For privacy/)).toBeVisible()
    expect(JSON.stringify(sessionStorage)).not.toContain(sample)
    expect(JSON.stringify(sessionStorage)).not.toContain('Staff only')
    before.unmount()
    mount('/support')
    expect(await screen.findByLabelText('Reply to ticket')).toHaveValue('')
    expect(service.addSupportTicketMessage).not.toHaveBeenCalled()
  })

  it('opens a ticket from a TKT number and keeps the same access failure for a denied ticket', async () => {
    service.getSupportTicket.mockImplementation(async (id) => {
      if (id === 'TKT-000043' || id === first.id) return first
      throw new Error('This support ticket is not available to your account.')
    })
    mount('/support', 'TKT-000043')
    expect(await screen.findByText(first.subject)).toBeVisible()
    expect(service.getSupportTicket).toHaveBeenCalledWith('TKT-000043')
  })

  it('does not restore when the server rejects the ticket or the audience has changed', async () => {
    const before = mount('/support')
    await screen.findByLabelText('Reply to ticket')
    change('Reply to ticket', sample)
    before.unmount()
    service.getSupportTicket.mockRejectedValueOnce(new Error('Access denied'))
    const denied = mount('/support')
    await screen.findByText('Access denied')
    expect(screen.queryByLabelText('Reply to ticket')).toBeNull()
    denied.unmount()
    service.getSupportTicket.mockResolvedValueOnce({ ...first, confidential: true })
    mount('/support')
    expect(await screen.findByLabelText('Reply to ticket')).toHaveValue('')
    change('Reply to ticket', 'Private response')
    expect(JSON.stringify(sessionStorage)).not.toContain('Private response')
    expect(service.addSupportTicketMessage).not.toHaveBeenCalled()
  })
})
