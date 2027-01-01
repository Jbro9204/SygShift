import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it, vi } from 'vitest'
import { PatrolActivityReportWorkspace } from './PatrolActivityReportWorkspace'

const api = vi.hoisted(() => ({ load: vi.fn(), authorize: vi.fn(), preview: vi.fn() }))
vi.mock('../data/patrol', () => ({ getPatrolReport: api.load, authorizePatrolReportExport: api.authorize }))
vi.mock('../lib/supabase', () => ({ isSupabaseConfigured: true }))
vi.mock('./patrolReportExport', async loadOriginal => ({
  ...await loadOriginal<typeof import('./patrolReportExport')>(), patrolReportPdf: api.preview,
}))
vi.mock('../components/SecurePdfViewer', () => ({
  SecurePdfViewer: ({ title }: { title: string }) => <p>Verified PDF {title}</p>,
}))

describe('protected Patrol Activity', () => {
  it('authorizes a single PAT and previews its complete set of visits without mixing other records or scopes', async () => {
    HTMLDialogElement.prototype.showModal = function () { this.setAttribute('open', '') }
    HTMLDialogElement.prototype.close = function () { this.removeAttribute('open') }
    const number = 'PAT-20261231-4'
    const rows = Array.from({ length: 15 }, (_, i) => ({
      reportNumber: i < 14 ? number : 'PAT-20261231-40', completedAt: '2027-01-01T06:09:00Z',
      serviceDate: '2027-01-01', timeZone: 'America/New_York', employeeName: 'Officer ' + i, routeName: 'Eastern route',
      classification: 'required', status: 'completed', evidenceCount: 0, recordId: String(i), hitNumber: i + 1,
    }))
    api.load.mockImplementation(async (_from,_through,training) => ({ canExport: true, rows: training ? rows : [] }))
    api.preview.mockResolvedValue(Uint8Array.of(1,2,3))
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    render(<QueryClientProvider client={queryClient}><MemoryRouter>
      <PatrolActivityReportWorkspace from="2027-01-01" through="2027-01-02" onRangeChange={vi.fn()} />
    </MemoryRouter></QueryClientProvider>)
    await screen.findByText('No Patrol records match these filters.')
    fireEvent.change(screen.getByLabelText('Register'), { target: { value: 'training' } })
    await screen.findByText('15 patrol records')
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: number.toLowerCase() } })
    expect(screen.getByText('14 patrol records')).toBeVisible()
    expect(screen.getAllByText(/1:09 AM EST/)).toHaveLength(10)
    expect(screen.queryByRole('option', { name: 'Client-ready' })).toBeNull()
    fireEvent.click(screen.getAllByRole('button', { name: 'Preview ' + number + ' PDF' })[0])
    await waitFor(() => expect(api.authorize).toHaveBeenCalledWith('2027-01-01', '2027-01-02', 'internal', 'pdf'))
    expect(api.preview.mock.calls[0][0].rows).toEqual(rows.slice(0,14))
    expect(await screen.findByText('Verified PDF ' + number)).toBeVisible()
    fireEvent.click(screen.getByRole('button', { name: 'Close preview' }))
    await waitFor(() => expect(screen.queryByText('Verified PDF ' + number)).toBeNull())
  })
})
