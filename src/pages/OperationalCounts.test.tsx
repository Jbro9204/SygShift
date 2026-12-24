import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it, vi } from 'vitest'
import { ReportsPage } from './ReportsPage'
import { LicensingCenterPage } from './LicensingCenterPage'

const fixtures = vi.hoisted(() => ({
  report: vi.fn(), licenses: vi.fn(), submissions: vi.fn(),
}))
vi.mock('../lib/supabase', () => ({ isSupabaseConfigured: true }))
vi.mock('../data/auth', () => ({ getSessionContext: async () => ({ permissions: ['licensing.view', 'reports.view'] }) }))
vi.mock('../data/operations', () => ({ getOperationsReport: fixtures.report }))
vi.mock('../data/licensing', () => ({ getLicensingCenter: fixtures.licenses, getLicensingSubmissionWorklist: fixtures.submissions }))
vi.mock('../components/SecurePdfViewer', () => ({ SecurePdfViewer: () => null }))

function mount(page: React.ReactNode) {
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <MemoryRouter>{page}</MemoryRouter>
  </QueryClientProvider>)
}

describe('Operations dashboard populations', () => {
  it.each([true, false])('only splits the current active count if all three employment types were reconciled (%s)', async activeBreakdown => {
    fixtures.report.mockResolvedValue({
      people: { total: 97, active: 42, activeBreakdown, salary: activeBreakdown ? 5 : 9, hourly: activeBreakdown ? 35 : 84, flex: activeBreakdown ? 2 : 4, guards: 32, supervisors: 7 },
      schedule: {}, sites: {}, posts: {}, requests: {}, timekeeping: {}, notifications: {}, publishedWeeks: [],
    })
    mount(<ReportsPage />)
    const metrics = within(await screen.findByRole('region', { name: 'Reports overview' }))
    expect(metrics.getByText('42')).toBeVisible()
    expect(metrics.queryByText(/84 hourly/)).toBeNull()
    expect(metrics.getByText(activeBreakdown ? '35 hourly · 5 salary · 2 flex' : 'Active employment breakdown unavailable')).toBeVisible()
    if (activeBreakdown) expect(screen.getByText('Excludes training accounts.')).toBeVisible()
  })

  it('shows zero submissions alongside an active renewal; the renewal filter finds its employee, never a null or separated record', async () => {
    fixtures.submissions.mockResolvedValue({ items: [], summary: { pendingReview: 0, approved: 0, rejected: 0, correctionRequired: 0 }, pagination: { totalPages: 1 } })
    fixtures.licenses.mockResolvedValue({
      permissions: {}, credentialTypes: [], summary: { renewalsInProgress: 1 },
      employees: ['Renewing', 'Current', 'Separated'].map((firstName, index) => ({
        firstName, lastName: 'Guard', employeeId: firstName, jobTitle: 'Guard', username: firstName,
        employmentStatus: index === 2 ? 'separated' : 'active', overallCompliance: 'green', workEligibility: 'eligible',
        credentials: [{ status: index === 0 ? 'Under Review' : 'Active', renewalStatus: index === 1 ? null : 'started', credentialName: 'Guard license' }],
      })),
    })
    mount(<LicensingCenterPage />)
    expect(await screen.findByText('0 submitted for review')).toBeVisible()
    expect(screen.getByRole('button', { name: /Credential verification/ })).toHaveTextContent('0')
    expect(screen.getByText('Current Guard')).toBeVisible()
    fireEvent.click(screen.getByRole('button', { name: 'Renewals in progress · 1 active employee' }))
    expect(screen.getByText('Renewing Guard')).toBeVisible()
    expect(screen.queryByText('Current Guard')).toBeNull()
    expect(screen.queryByText('Separated Guard')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Show all active employees' }))
    expect(screen.getByText('Current Guard')).toBeVisible()
  })
})
