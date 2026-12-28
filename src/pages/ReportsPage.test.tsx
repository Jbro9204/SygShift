import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { createMemoryRouter, RouterProvider } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { operationalReportDefinitions } from '../reports/reportDefinitions'
import { ReportsPage } from './ReportsPage'

const api = vi.hoisted(() => ({
  session: vi.fn(), totals: vi.fn(), page: vi.fn(), patrol: vi.fn(), authorize: vi.fn(), download: vi.fn(),
  licensing: vi.fn(), licenseExport: vi.fn(), shortNotice: vi.fn(), attendance: vi.fn(), workbook: vi.fn(),
}))
vi.mock('../data/licensing', () => ({ getLicensingCenter: api.licensing, authorizeLicensingStatusExport: api.licenseExport }))
vi.mock('../data/shortNoticeCallOutReport', () => ({ getShortNoticeCallOutReport: api.shortNotice }))
vi.mock('../data/accountability', () => ({ getAttendanceReport: api.attendance }))
vi.mock('../lib/xlsxWorkbook', () => ({ downloadXlsxWorkbook: api.workbook }))
vi.mock('../lib/supabase', () => ({ isSupabaseConfigured: true }))
vi.mock('../data/auth', () => ({ getSessionContext: api.session }))
vi.mock('../data/operations', () => ({ getOperationsReport: api.totals }))
vi.mock('../data/timeOperations', () => ({ getTimekeepingOperationsReportPage: api.page }))
vi.mock('../data/patrol', () => ({ getPatrolReport: api.patrol, authorizePatrolReportExport: api.authorize }))
vi.mock('../reports/patrolReportExport', async (loadOriginal) => ({
  ...await loadOriginal<typeof import('../reports/patrolReportExport')>(), downloadPatrolPdf: api.download,
}))

const range = 'from=2026-11-01&through=2026-11-02'
const preference = 'sygshift-reports-range'

function open(path: string, permissions: string[], cachedSummary = false) {
  api.session.mockResolvedValue({ permissions, timeZone: 'America/Denver' })
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  if (cachedSummary) client.setQueryData(['operations-report'], { schedule: { weeks: 99 } })
  const router = createMemoryRouter([{ path: '/reports/:reportKey?', element: <ReportsPage /> }], { initialEntries: [path] })
  render(<QueryClientProvider client={client}><RouterProvider router={router} /></QueryClientProvider>)
  return router
}

beforeEach(() => {
  vi.resetAllMocks()
  api.page.mockImplementation(async (request) => ({
    ...request, activeCount: 1, archiveCount: 0, totalPages: 1, totalCount: 1,
    rows: [{ employeeName: 'Test Officer', scheduledStartAt: '2026-11-01T08:30:00Z' }],
  }))
})
afterEach(() => { localStorage.removeItem(preference) })

describe('protected report navigation and recovery', () => {
  it('matches the fully authorized report catalog to the field acceptance workflows', async () => {
    // Overview is /reports itself. The legacy /hr/reporting handoff is not a catalog card.
    const operational = ['timekeepingExceptions', 'automaticClockOuts', 'manualTimeEntryAudit', 'timeAdjustmentRequests',
      'attendanceCallOffs', 'scheduledVsActual', 'coverageUnfilled', 'overtimePayrollRisk']
    const dedicated = ['licensingStatus', 'patrolActivity', 'scheduledOvertimeForecast', 'shortNoticeCallOuts',
      'userAccountActivity', 'vacancyPatrolFinance']
    expect(operationalReportDefinitions.map(({ key }) => key).sort()).toEqual([...operational].sort())
    api.totals.mockResolvedValue(null)
    const router = open('/reports', ['reports.view', 'time.reports.view', 'licensing.view', 'patrol.reports.view',
      'hr.reporting.view', 'reports.account_activity.view', 'patrol.recovery.finance.view', 'clients.view', 'clients.activity.view'])
    const catalog = await screen.findByRole('region', { name: 'Choose one report' })
    expect(router.state.location.pathname).toBe('/reports')
    const links = within(catalog).getAllByRole('link')
    for (const link of links) expect(link).toHaveAccessibleName('Open report')
    expect(links.map(link => link.getAttribute('href')?.split('?')[0]).sort()).toEqual([
      ...[...operational, ...dedicated].map(key => `/reports/${key}`), '/clients',
    ].sort())
  })

  it.each([
    { grants: ['clients.activity.view'], allowed: false },
    { grants: ['reports.view', 'clients.view'], allowed: false },
    { grants: ['clients.activity.view', 'clients.view'], allowed: true },
    { grants: ['clients.manage'], allowed: true },
  ])('requires both directory access and portfolio access for $grants', async ({ grants, allowed }) => {
    api.totals.mockResolvedValue(null)
    open('/reports', grants)
    if (allowed) {
      expect(await screen.findByText('Client Portfolio & Activity')).toBeVisible()
      expect(screen.getByRole('link', { name: 'Open report' })).toHaveAttribute('href', '/clients')
    } else {
      expect(await screen.findByText(/No report library items/)).toBeVisible()
      expect(screen.queryByText('Client Portfolio & Activity')).not.toBeInTheDocument()
    }
  })

  it.each([false, true])('only offers permitted destinations from a loaded snapshot (payroll access: %s)', async allowed => {
    api.totals.mockResolvedValue({
      schedule: { weeks: 2, shifts: 4, assignedSlots: 1, openShifts: 3, reviewNeeded: 1, armedOpenShifts: 0 },
      people: { active: 1 }, sites: { activeSites: 1 }, posts: { activePosts: 1 },
      requests: { timeOffPending: 0, shiftPending: 0, callOffsOpen: 0 },
      timekeeping: { timeEvents: 0, pendingCorrections: 0 }, notifications: { failed: 0 },
    })
    open('/reports', allowed ? ['reports.view', 'time.view'] : ['reports.view'])
    expect(await screen.findByText('Current activity')).toBeVisible()
    const payroll = screen.queryByRole('link', { name: 'Open Payroll' })
    if (allowed) expect(payroll).toHaveAttribute('href', '/payroll')
    else expect(payroll).not.toBeInTheDocument()
  })

  it.each(operationalReportDefinitions.filter(({ key }) => key !== 'scheduledVsActual' && key !== 'attendanceCallOffs'))(
    'opens $title with the selected dates and normalizes invalid page/filter parameters', async ({ key, title }) => {
      open(`/reports/${key}?${range}&filter=unknown&page=2.5&pageSize=8000&scope=unknown`, ['time.reports.view'])
      expect(await screen.findByRole('heading', { name: '1 record' })).toBeVisible()
      expect(screen.getByRole('heading', { name: title })).toBeVisible()
      expect(api.page).toHaveBeenCalledWith(expect.objectContaining({
        reportKey: key, fromDate: '2026-11-01', throughDate: '2026-11-02', scope: 'active',
        filterValue: '', sort: 'priority', page: 1, pageSize: 10,
      }))
      expect(api.totals).not.toHaveBeenCalled()
    },
  )

  it('withholds old rows and detail on scope changes and refuses a different report returned by the server', async () => {
    HTMLDialogElement.prototype.showModal = vi.fn(function showModal(this: HTMLDialogElement) { this.setAttribute('open', '') })
    HTMLDialogElement.prototype.close = vi.fn(function close(this: HTMLDialogElement) { this.removeAttribute('open') })
    const router = open(`/reports/timekeepingExceptions?${range}`, ['time.reports.view'])
    expect(await screen.findByText('11/01/2026, 1:30 AM MST')).toBeVisible()
    fireEvent.click(screen.getByRole('button', { name: 'View details' }))
    expect(screen.getByRole('dialog')).toBeVisible()
    api.page.mockImplementationOnce(async (request) => ({ ...request, reportKey: 'manualTimeEntryAudit', rows: [{ employeeName: 'Wrong result' }] }))
    await act(() => router.navigate(`/reports/timekeepingExceptions?${range}&scope=archive`))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(screen.queryByText('Test Officer')).not.toBeInTheDocument()
    expect(await screen.findByText(/returned report did not match/)).toBeVisible()
    expect(screen.queryByText('Wrong result')).not.toBeInTheDocument()
  })

  it('does not expose a disabled operational summary from cache or load unauthorized time data', async () => {
    localStorage.setItem(preference, JSON.stringify({ from: '2026-02-30', through: '2026-03-01' }))
    open('/reports', ['licensing.view'], true)
    await screen.findByText('Guard Licensing Status')
    expect(screen.queryByText('Published weeks')).not.toBeInTheDocument()
    expect(api.page).not.toHaveBeenCalled()
    expect(api.totals).not.toHaveBeenCalled()
    expect(screen.getByLabelText('From')).not.toHaveValue('')
  })

  it('keeps the catalog usable when the independent overview fails and carries the explicit range to Patrol', async () => {
    api.totals.mockRejectedValue(new Error('Summary failed'))
    open(`/reports?${range}`, ['reports.view', 'patrol.reports.view'])
    await screen.findByText(/Operational totals unavailable/)
    expect(screen.getByRole('link', { name: 'Open report' })).toHaveAttribute('href', `/reports/patrolActivity?${range}`)
  })

  it('shows an unavailable licensing criterion instead of silently displaying All credential types', async () => {
    api.licensing.mockResolvedValue({ credentialTypes: [{ id: 'current', name: 'Current credential' }], employees: [] })
    open('/reports/licensingStatus?credential=retired', ['licensing.view', 'reports.export'])
    expect(await screen.findByRole('alert')).toHaveTextContent('credential type is unavailable')
    expect(screen.getByLabelText('Credential type')).toHaveValue('retired')
    expect(screen.getByRole('button', { name: 'Download Excel report' })).toBeDisabled()
    fireEvent.change(screen.getByLabelText('Credential type'), { target: { value: 'current' } })
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(api.licenseExport).not.toHaveBeenCalled()
  })

  it('does not show false zero HR totals or allow exports for 367 days or a denied request', async () => {
    api.shortNotice.mockRejectedValue(new Error('Review access denied'))
    open('/reports/shortNoticeCallOuts?from=2024-01-01&through=2025-01-01', ['hr.reporting.view', 'hr.reporting.export'])
    expect(await screen.findByRole('alert')).toHaveTextContent('366 days')
    expect(api.shortNotice).not.toHaveBeenCalled()
    expect(screen.getByRole('button', { name: 'Export PDF' })).toBeDisabled()
    fireEvent.change(screen.getByLabelText('Through'), { target: { value: '2024-12-31' } })
    await screen.findByText('Review access denied')
    expect(screen.queryByText('Short-notice events')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Export Excel' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Export PDF' })).toBeDisabled()
  })

  it('rejects an attendance export from a different period after a valid read', async () => {
    api.attendance.mockResolvedValueOnce({ fromDate: '2026-11-01', throughDate: '2026-11-02', events: [] })
      .mockResolvedValueOnce({ fromDate: '2026-10-01', throughDate: '2026-11-02', events: [] })
    open(`/reports/attendanceCallOffs?${range}`, ['time.reports.view', 'reports.export'])
    fireEvent.click(await screen.findByRole('button', { name: 'Export Excel' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('did not match your date range')
    expect(api.workbook).not.toHaveBeenCalled()
  })

  it('leaves both patrol date fields accessible through an invalid date and failed load, then exports the matching set after authorization', async () => {
    api.patrol.mockRejectedValueOnce(new Error('Patrol unavailable')).mockResolvedValue({
      canExport: true, generatedAt: '2026-11-01T08:30:00Z',
      rows: ['North', 'South'].map(routeName => ({
        routeName, recordId: routeName, serviceDate: '2026-11-01', completedAt: '2026-11-01T08:30:00Z',
        classification: 'required', status: 'completed', employeeName: 'Test Officer', evidenceCount: 1,
      })),
    })
    open('/reports/patrolActivity?from=&through=2026-11-02', ['patrol.reports.view'])
    expect(await screen.findByRole('alert')).toHaveTextContent('366 days')
    expect(api.patrol).not.toHaveBeenCalled()
    fireEvent.change(screen.getByLabelText('From'), { target: { value: '2026-11-01' } })
    await screen.findByText('Patrol unavailable')
    expect(screen.getByLabelText('Through')).toHaveValue('2026-11-02')
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
    await screen.findByText('2 patrol records')
    fireEvent.change(screen.getByLabelText('Route'), { target: { value: 'South' } })
    expect(screen.getByText('1 patrol record')).toBeVisible()
    expect(screen.getByText('11/01/2026, 1:30 AM MST')).toBeVisible()
    fireEvent.change(screen.getByLabelText('Export profile'), { target: { value: 'client' } })
    api.authorize.mockRejectedValueOnce(new Error('Permission no longer available'))
    fireEvent.click(screen.getByRole('button', { name: 'PDF' }))
    await screen.findByText('Permission no longer available')
    expect(api.download).not.toHaveBeenCalled()
    api.authorize.mockResolvedValueOnce({})
    api.download.mockResolvedValueOnce('matching.pdf')
    fireEvent.click(screen.getByRole('button', { name: 'PDF' }))
    await waitFor(() => expect(api.download).toHaveBeenCalledWith(
      expect.objectContaining({ rows: [expect.objectContaining({ routeName: 'South' })] }), 'client',
    ))
    expect(api.authorize).toHaveBeenCalledWith('2026-11-01', '2026-11-02', 'client', 'pdf')
  })
})
