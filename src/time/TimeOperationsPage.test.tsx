import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, waitFor, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { TimeOperationsPage } from './TimeOperationsPage'

type AlertFixture = {
  id: string
  alertType: string
  priority: 'normal' | 'high' | 'urgent'
  title: string
  summary: string
  employeeId: string | null
  shiftId: string | null
  directPath: string | null
  createdAt: string
  acknowledgedAt: string | null
  active?: boolean
  lifecycleStatus?: 'active_operations' | 'payroll_review' | 'resolved'
  liveUntil?: string | null
}

type CallOffFixture = {
  id: string
  employeeId: string
  employeeName: string
  shiftId: string
  startsAt: string
  endsAt: string
  timeZone: string
  location: string
  callOffType: 'sick' | 'other'
  reason: string
  callReceivedAt: string
  receivedBy: string
  replacementNeeded: boolean
  operationalDetails: string | null
  reportedAt: string
  resolvedAt: string | null
  coverageStatus: string | null
}

const workspaceState = vi.hoisted(() => ({
  alerts: [] as AlertFixture[],
  callOffReports: [] as CallOffFixture[],
  exceptions: [] as Array<Record<string, string>>,
  permissions: ['time.manage'],
  missing: vi.fn(),
  queue: vi.fn(),
  workspace: vi.fn(),
  decideMissing: vi.fn(),
}))

const reviewDecision = vi.hoisted(() => vi.fn())
vi.mock('../lib/supabase', () => ({ isSupabaseConfigured: true }))
vi.mock('../data/auth', () => ({
  getSessionContext: async () => ({ permissions: workspaceState.permissions, employeeId: '4c94b87b-2ac2-4abc-9d3f-46bd82e1989c' }),
}))
vi.mock('../data/timeOperations', async (original) => ({
  ...await original<typeof import('../data/timeOperations')>(),
  getMissingTimeRequestWorkspace: workspaceState.missing,
  reviewMissingTimeRequest: workspaceState.decideMissing,
  reviewTimeAdjustmentRequest: reviewDecision,
  getTimekeepingOperationsWorkspace: async (from: string, through: string, training: boolean) => ({
    ...workspaceState.workspace(from,through,training),
    adjustmentRequestActions: [],
    adjustmentRequests: training ? [] : [{
      employeeId: 'f62ca89e-66fb-4d7c-bdf3-922d3b4e04a9',
      employeeName: 'Jason Douglass',
      id: '95b19ab2-5af6-483f-89cf-106e438cf3d1',
      issueType: 'clock_out',
      reason: 'Clock-out was late after an incident.',
      status: 'submitted',
      workDate: '2026-09-08',
    }],
    alerts: workspaceState.alerts,
    callOffReports: workspaceState.callOffReports,
    canCreateManualEntry: false,
    canEditManualEntry: false,
    canReportCallOff: false,
    canResolveExceptions: false,
    canReviewAdjustments: true,
    canViewOperations: true,
    employees: [],
    exceptions: workspaceState.exceptions,
    manualEntries: [],
    posts: [],
    serverTimestamp: '2026-10-05T12:00:00.000Z',
    shifts: [],
  }),
}))
vi.mock('../data/timekeeping', async (original) => ({
  ...await original<typeof import('../data/timekeeping')>(),
  getPendingTimeEventCorrections: async (range: {training:boolean}) => workspaceState.queue(range) ?? [{
    employeeId: 'f62ca89e-66fb-4d7c-bdf3-922d3b4e04a9',
    employeeName: 'Jason Douglass',
    id: '679e0c0a-f4e8-4894-b8d3-6cda8d09f1cb',
    kind: 'clock_in',
    reason: 'Clock-in needs correction.',
    recordedAt: '2026-09-07T12:10:00Z',
    replacementTime: '2026-09-07T12:00:00Z',
    requestedAt: '2026-09-07T18:00:00Z',
    requestedBy: 'f62ca89e-66fb-4d7c-bdf3-922d3b4e04a9',
    shiftId: null,
    timeEventId: '3ab90149-dd94-4ac6-912a-c1e585487ded',
    username: 'jdouglass',
    voided: false,
  }],
}))

describe('Time Operations unified request queue', () => {
  beforeEach(() => {
    HTMLDialogElement.prototype.showModal = vi.fn(function showModal(this: HTMLDialogElement) { this.open = true })
    HTMLDialogElement.prototype.close = vi.fn(function close(this: HTMLDialogElement) { this.open = false })
    workspaceState.alerts = []
    workspaceState.callOffReports = []
    workspaceState.exceptions = []
    workspaceState.permissions = ['time.manage']
    workspaceState.missing.mockReset().mockResolvedValue({requests:[]})
    workspaceState.workspace.mockReset()
    workspaceState.queue.mockReset()
    workspaceState.decideMissing.mockReset()
  })

  function show(path: string) {
    render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={[path]}><TimeOperationsPage /></MemoryRouter>
    </QueryClientProvider>)
  }

  it('preserves the test queue and exact missing-shift decision across refreshes and switches back cleanly', async () => {
    workspaceState.permissions.push('time.export_payroll','time.adjustments.review')
    const missing = { id:'202380aa-0000-4000-8000-000000000001', issueType:'missing_shift', employeeId:'test',
      requestedPostId:'post', employeeName:'Test McTester', reason:'Practice shift', workDate:'2026-12-24',
      requestedClockInAt:'2026-12-24T16:00:00Z',requestedClockOutAt:'2026-12-24T21:00:00Z' }
    let status = 'submitted'
    workspaceState.missing.mockImplementation(async (_from,_through,scope)=> scope==='training'
      ? {requests:[{...missing,status}],punchDecisions:[{id:'test-punch',employeeName:'Test McTester',kind:'clock_in',
        approved:false,recordedAt:missing.requestedClockInAt,reviewedAt:missing.requestedClockOutAt,decisionNote:'Test history'}]}
      : {requests:[]})
    workspaceState.queue.mockImplementation(({training})=>training?[]:undefined)
    workspaceState.decideMissing.mockImplementation(async ()=>{status='rejected';return {status,id:missing.id}})
    show('/time/operations?scope=training&from=2026-12-23&through=2026-12-25&request='+missing.id)
    const dialog = within(await screen.findByRole('dialog'))
    expect(dialog.getByText(/Test account only/)).toBeVisible()
    expect(screen.queryByText('Jason Douglass')).toBeNull()
    expect(workspaceState.workspace).toHaveBeenCalledWith('2026-12-23','2026-12-25',true)
    expect(workspaceState.queue).toHaveBeenCalledWith(expect.objectContaining({training:true}))
    expect(workspaceState.missing).toHaveBeenCalledWith('2026-12-23','2026-12-25','training')
    fireEvent.change(dialog.getByRole('combobox'),{target:{value:'rejected'}})
    fireEvent.change(dialog.getByRole('textbox'),{target:{value:'Synthetic decision'}})
    fireEvent.click(dialog.getByRole('button',{name:'Save decision'}))
    expect(await screen.findByText('Reviewed requests (1)')).toBeVisible()
    expect(workspaceState.decideMissing).toHaveBeenCalledWith(expect.objectContaining({id:missing.id,training:true,status:'rejected'}))
    fireEvent.click(screen.getByText('Reviewed punches (1)'))
    expect(screen.getByText(/Test history/)).toBeVisible()
    fireEvent.click(screen.getByRole('link',{name:'Return to regular review'}))
    expect(await screen.findAllByText('Jason Douglass')).toHaveLength(2)
    expect(screen.queryByText(/Test McTester/)).toBeNull()
    expect(screen.queryByText(/Test history/)).toBeNull()
  })

  it.each(['training','training&scope=training','other'])('does not fetch any queue for denied or ambiguous scope %s', async scope=>{
    show('/time/operations?scope='+scope)
    expect(await screen.findByRole('alert')).toBeVisible()
    expect(workspaceState.workspace).not.toHaveBeenCalled()
    expect(workspaceState.missing).not.toHaveBeenCalled()
    expect(workspaceState.queue).not.toHaveBeenCalled()
  })

  it('counts only actual missing starts and keeps closed automatic clock-outs in read-only history',async()=>{
    workspaceState.exceptions=Array.from({length:182},(_,i)=>({
      id:String(i),employeeName:'Test '+i,location:'Test site',
      scheduledStartAt:'2026-12-23T14:00:00Z',scheduledEndAt:'2026-12-23T22:00:00Z',
      exceptionCode:i<27?'missing_clock_in':'automatic_clock_out',status:i<27?'unresolved':'resolved',
      resolutionMethod:'resolved_automatic',
    }))
    show('/time/operations')
    expect(await screen.findByText('Missing starts: 27 · Open automatic clock-outs: 0')).toBeVisible()
    const summary = screen.getByText('Resolved automatic clock-outs (155)')
    fireEvent.click(summary)
    const audit = within(summary.closest('details')!)
    expect(audit.getByText('Test 181 · Test site')).toBeVisible()
    expect(audit.queryByRole('button',{name:'Review'})).toBeNull()
  })

  it('distinguishes original and requested seconds in the McTester training queue and review dialog', async () => {
    workspaceState.permissions.push('time.export_payroll','time.adjustments.review')
    const id = 'be0f0476-0000-4000-8000-000000000001'
    workspaceState.queue.mockImplementation(({ training }) => training ? [{
      id, kind: 'clock_in', employeeName: 'Test McTester', employeeId: 'test', reason: 'Check seconds',
      recordedAt: '2026-12-25T19:33:07Z', replacementTime: '2026-12-25T19:33:57Z', voided: false,
    }] : [])
    show('/time/operations?scope=training&from=2026-12-23&through=2026-12-25&request=' + id)
    const dialog = within(await screen.findByRole('dialog', { name: 'Review punch correction' }))
    expect(dialog.getByText(/Original: .*12:33:07 PM .*MST/)).toBeVisible()
    expect(dialog.getByText(/Requested: .*12:33:57 PM .*MST/)).toBeVisible()
    expect(screen.getByText(/12:33:07 PM .*MST · #be0f0476/)).toBeVisible()
  })

  it('counts and displays adjustment and punch-correction requests together', async () => {
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter><TimeOperationsPage /></MemoryRouter>
      </QueryClientProvider>,
    )

    const waitingMetric = (await screen.findByText('Requests awaiting review')).closest('article')
    expect(waitingMetric).not.toBeNull()
    expect(within(waitingMetric!).getByText('2')).toBeVisible()
    expect(screen.getAllByText('Jason Douglass')).toHaveLength(2)

    const reviewLinks = screen.getAllByRole('link', { name: 'Review' })
    expect(reviewLinks).toHaveLength(1)
    expect(reviewLinks[0]).toHaveAttribute('href', expect.stringContaining('request=679e0c0a-f4e8-4894-b8d3-6cda8d09f1cb'))
    expect(reviewLinks[0]).toHaveAttribute('href', expect.stringContaining('show=pending_correction'))
    expect(reviewLinks[0]).toHaveAttribute('href', expect.stringContaining('from=2026-09-06&through=2026-09-08'))
    expect(reviewLinks[0]).toHaveAttribute('href', expect.stringContaining('employee=f62ca89e-66fb-4d7c-bdf3-922d3b4e04a9'))
  })

  it.each([false, true])('never pre-authorizes undisclosed warnings on approval (warning: %s)', async (warning) => {
    reviewDecision.mockReset().mockResolvedValue({})
    if (warning) reviewDecision.mockRejectedValueOnce(new Error('Review and confirm these warnings before approval: long_shift.'))
    render(<QueryClientProvider client={new QueryClient()}>
      <MemoryRouter initialEntries={['/time/operations?request=95b19ab2-5af6-483f-89cf-106e438cf3d1']}>
        <TimeOperationsPage />
      </MemoryRouter>
    </QueryClientProvider>)
    const dialog = within(await screen.findByRole('dialog'))
    const save = dialog.getByRole('button', { name: 'Save decision' })
    fireEvent.change(dialog.getByRole('combobox'), { target: { value: 'approved' } })
    fireEvent.change(dialog.getByRole('textbox'), { target: { value: 'Verified with supervisor' } })
    fireEvent.click(dialog.getByRole('checkbox'))
    fireEvent.click(save)
    await waitFor(() => expect(reviewDecision.mock.calls[0][0].confirmWarnings).toBe(false))
    if (warning) {
      expect(await dialog.findByRole('alert')).toHaveTextContent('long shift')
      expect(save).toBeDisabled()
      fireEvent.click(dialog.getByRole('checkbox'))
      fireEvent.click(save)
      await waitFor(() => expect(reviewDecision.mock.calls[1][0].confirmWarnings).toBe(true))
    }
  })

  it('opens the requested punch, not an unrelated adjustment, and requires a decision note', async () => {
    render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={['/time/operations?request=679e0c0a-f4e8-4894-b8d3-6cda8d09f1cb']}>
        <TimeOperationsPage />
      </MemoryRouter>
    </QueryClientProvider>)
    const dialog = within(await screen.findByRole('dialog'))
    expect(dialog.getByText('Clock-in needs correction.')).toBeVisible()
    const save = dialog.getByRole('button', { name: 'Save decision' })
    fireEvent.change(dialog.getByRole('combobox'), { target: { value: 'approve' } })
    expect(save).toBeDisabled()
    fireEvent.change(dialog.getByRole('textbox'), { target: { value: 'Verified with supervisor' } })
    expect(save).toBeEnabled()
  })

  it('keeps urgent and call-off queues limited to the current response window', async () => {
    workspaceState.alerts = [
      operationalAlert('Current urgent alert', { liveUntil: '2026-10-05T12:30:00.000Z' }),
      operationalAlert('Expired urgent alert', { id: '10000000-0000-4000-8000-000000000002', liveUntil: '2026-10-05T12:00:00.000Z' }),
      operationalAlert('Inactive urgent alert', { id: '10000000-0000-4000-8000-000000000003', active: false }),
      operationalAlert('Resolved urgent alert', { id: '10000000-0000-4000-8000-000000000004', lifecycleStatus: 'resolved' }),
    ]
    workspaceState.callOffReports = [
      callOffReport('Current Calloff Employee', '2026-10-05T11:30:00.000Z'),
      callOffReport('Historical Calloff Employee', '2026-10-05T11:00:00.000Z', '50000000-0000-4000-8000-000000000002'),
    ]

    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter><TimeOperationsPage /></MemoryRouter>
      </QueryClientProvider>,
    )

    const urgentQueue = await screen.findByRole('region', { name: 'Urgent operational alerts' })
    expect(within(urgentQueue).getAllByRole('article')).toHaveLength(1)
    expect(within(urgentQueue).getByText('Current urgent alert')).toBeVisible()
    expect(screen.queryByText('Expired urgent alert')).not.toBeInTheDocument()
    expect(screen.queryByText('Inactive urgent alert')).not.toBeInTheDocument()
    expect(screen.queryByText('Resolved urgent alert')).not.toBeInTheDocument()

    expect(await screen.findByText('Current Calloff Employee')).toBeVisible()
    expect(screen.queryByText('Historical Calloff Employee')).not.toBeInTheDocument()
    expect(screen.getByText('Active attendance')).toBeVisible()
    expect(screen.getByRole('heading', { name: 'Current sick and call-off records' })).toBeVisible()
  })
})

function operationalAlert(title: string, overrides: Partial<AlertFixture> = {}): AlertFixture {
  return {
    id: '10000000-0000-4000-8000-000000000001',
    alertType: 'employee_call_off',
    priority: 'urgent',
    title,
    summary: `${title} summary`,
    employeeId: '20000000-0000-4000-8000-000000000001',
    shiftId: '30000000-0000-4000-8000-000000000001',
    directPath: '/requests?callOff=40000000-0000-4000-8000-000000000001',
    createdAt: '2026-10-05T10:00:00.000Z',
    acknowledgedAt: null,
    active: true,
    lifecycleStatus: 'active_operations',
    ...overrides,
  }
}

function callOffReport(employeeName: string, endsAt: string, id = '50000000-0000-4000-8000-000000000001'): CallOffFixture {
  return {
    id,
    employeeId: '60000000-0000-4000-8000-000000000001',
    employeeName,
    shiftId: '70000000-0000-4000-8000-000000000001',
    startsAt: '2026-10-05T04:00:00.000Z',
    endsAt,
    timeZone: 'America/Denver',
    location: 'Central Site',
    callOffType: 'sick',
    reason: 'Unable to work the scheduled shift.',
    callReceivedAt: '2026-10-05T03:00:00.000Z',
    receivedBy: 'Dispatch',
    replacementNeeded: true,
    operationalDetails: null,
    reportedAt: '2026-10-05T03:00:00.000Z',
    resolvedAt: null,
    coverageStatus: null,
  }
}
