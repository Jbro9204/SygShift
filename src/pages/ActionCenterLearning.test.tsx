import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ActionCenterPage } from './ActionCenterPage'

const rpc = vi.hoisted(() => vi.fn())
vi.mock('../lib/supabase', () => ({ isSupabaseConfigured: true, getSupabaseClient: () => ({ rpc }) }))
vi.mock('../data/auth', () => ({
  getSessionContext: async () => ({ permissions: ['actions.self.view'], hasMfa: false }),
  notifySessionContextChanged: vi.fn(),
}))
vi.mock('../data/hrAutomation', () => ({ getMyHrAutomationTasks: async () => ({ tasks: [] }) }))
vi.mock('../data/correctiveActions', () => ({ getMyGuidedCorrectiveActions: async () => ({ items: [] }) }))

const task = {
  id: '10000000-0000-4000-8000-000000000001',
  courseId: '20000000-0000-4000-8000-000000000001',
  versionId: '30000000-0000-4000-8000-000000000001',
  assignedAt: '2026-12-16T15:00:00Z', completedAt: null, status: 'assigned', version: 1,
  title: 'Annual review', description: null, instructions: 'Legacy instructions.', effectiveOn: '2026-12-16',
  dueAt: null, viewedAt: null, contentType: 'external_link', contentUrl: 'https://example.org/reading',
}
function fixture(training: object[]) {
  return { data: {
    training, summary: { trainingCount: training.length, announcementCount: 0, scheduleCount: 0 },
    serverTimestamp: task.assignedAt, announcements: [], schedules: [],
  }, error: null }
}
function mount() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 30_000 } } })
  render(<QueryClientProvider client={client}><ActionCenterPage /></QueryClientProvider>)
}

describe('Action Center learning handoff', () => {
  beforeEach(() => rpc.mockReset())

  it.each([
    { cycleOn: '2027-01-01', interactive: false, status: 'assigned' },
    { cycleOn: null, interactive: true, status: 'in_progress' },
  ])('uses a fixed private handoff and never mutates $status training', async (fields) => {
    rpc.mockResolvedValue(fixture([{ ...task, ...fields }]))
    mount()
    if (fields.status === 'in_progress') fireEvent.click(await screen.findByRole('button', { name: /In Progress/ }))
    const link = await screen.findByRole('link', { name: /Open in Sygilant/ })
    expect(link).toHaveAttribute('href', 'https://sygilant.us/hr/learning')
    expect(link).toHaveAttribute('rel', 'noopener noreferrer')
    expect(link).toHaveAttribute('target', '_blank')
    expect(screen.queryByText('Legacy instructions.')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /I completed/ })).not.toBeInTheDocument()
    expect(screen.getAllByRole('link')).toHaveLength(1)
    if (fields.cycleOn) expect(screen.getByText(/Cycle 01\/01\/2027/)).toBeVisible()
    fireEvent.click(screen.getByRole('heading', { name: task.title }))
    fireEvent.click(link)
    expect(rpc.mock.calls.map(([name]) => name)).toEqual(['get_employee_action_center'])
    rpc.mockResolvedValue(fixture([]))
    document.dispatchEvent(new Event('visibilitychange', { bubbles: true }))
    await waitFor(() => expect(screen.queryByRole('link')).not.toBeInTheDocument())
    expect(rpc.mock.calls.map(([name]) => name)).toEqual(['get_employee_action_center', 'get_employee_action_center'])
  })

  it('still opens and completes undated, noninteractive training through the original RPCs', async () => {
    rpc.mockResolvedValue(fixture([task]))
    mount()
    const article = within((await screen.findByRole('heading', { name: task.title })).closest('article')!)
    expect(article.getByRole('link')).toHaveAttribute('href', task.contentUrl)
    fireEvent.click(article.getByRole('heading', { name: task.title }))
    await waitFor(() => expect(rpc).toHaveBeenCalledWith('mark_employee_action_viewed', {
      target_action_id: task.id, target_action_type: 'training',
    }))
    const button = await article.findByRole('button', { name: /I completed/ })
    await waitFor(() => expect(button).toBeEnabled())
    fireEvent.click(button)
    await waitFor(() => expect(rpc).toHaveBeenCalledWith('complete_employee_action', {
      target_action_id: task.id, target_action_type: 'training',
      target_attestation: 'I completed and reviewed this training.',
    }))
  })
})
