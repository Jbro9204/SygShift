import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { PatrolRouteSaveError, PatrolWindowError, type PatrolRouteInput, type PatrolWorkspace } from '../data/patrol'
import { PatrolPage } from './PatrolPage'
import { RecoveryContext } from '../hooks/useScopedRecovery'
import { bindRecoveryOwner, clearScopedRecovery, createScopedRecovery } from '../lib/scopedRecovery'

const dataMocks = vi.hoisted(() => ({
  findPatrolSubmissions: vi.fn(),
  assignPatrolMakeup: vi.fn(),
  getPatrolWorkspace: vi.fn(),
  linkPatrolRouteShift: vi.fn(),
  unlinkPatrolRouteShift: vi.fn(),
  reconcilePatrolScheduleConnection: vi.fn(),
  savePatrolHit: vi.fn(),
  getPatrolVisitReceipts: vi.fn(),
  signPatrolVisit: vi.fn(),
  submitPatrolAssignment: vi.fn(),
  duty: vi.fn(),
  uploadPatrolEvidence: vi.fn(),
  savePatrolRoute: vi.fn(),
}))

vi.mock('../lib/supabase', () => ({ isSupabaseConfigured: true }))
vi.mock('../data/timekeeping', async loadOriginal => ({
  ...await loadOriginal<typeof import('../data/timekeeping')>(), getTimekeepingDashboard: dataMocks.duty,
}))
vi.mock('../patrol/VacancyPatrolRecoveryWorkspace', () => ({
  VacancyPatrolRecoveryWorkspace: () => <section><h2>Vacancy Patrol recovery</h2></section>,
}))
vi.mock('../data/patrol', async (loadOriginal) => {
  const original = await loadOriginal<typeof import('../data/patrol')>()
  return {
    ...original,
    findPatrolSubmissions: dataMocks.findPatrolSubmissions,
    assignPatrolMakeup: dataMocks.assignPatrolMakeup,
    getPatrolWorkspace: dataMocks.getPatrolWorkspace,
    linkPatrolRouteShift: dataMocks.linkPatrolRouteShift,
    unlinkPatrolRouteShift: dataMocks.unlinkPatrolRouteShift,
    reconcilePatrolScheduleConnection: dataMocks.reconcilePatrolScheduleConnection,
    savePatrolHit: dataMocks.savePatrolHit,
    uploadPatrolEvidence: dataMocks.uploadPatrolEvidence,
    savePatrolRoute: dataMocks.savePatrolRoute,
    getPatrolReleaseReadiness: vi.fn().mockResolvedValue({ checks: [], routes: [], summary: {}, readyForBroadRelease: false }),
    getPatrolVisitReceipts: dataMocks.getPatrolVisitReceipts,
    signPatrolVisit: dataMocks.signPatrolVisit,
    submitPatrolAssignment: dataMocks.submitPatrolAssignment,
  }
})

const propertyId = '00000000-0000-4000-8000-000000000011'
const otherPropertyId = '00000000-0000-4000-8000-000000000012'
const postId = '00000000-0000-4000-8000-000000000013'
function routeWorkspace() {
  const value = workspace()
  const location = { addressLine1: '10 Main St', city: 'Denver', clientId: crypto.randomUUID(), clientName: 'Test Client', postId: null, postName: null, postalCode: '80202', region: 'CO', requiresArmed: false, siteCode: 'TEST', siteId: propertyId, siteName: 'Property without a post', timeZone: 'America/Denver' }
  value.locations = [location, { ...location, siteId: otherPropertyId, siteName: 'Other property', postId, postName: 'Lobby' }]
  return value
}

function renderRoutes(value = routeWorkspace()) {
  dataMocks.getPatrolWorkspace.mockResolvedValue(value)
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  const result = render(<QueryClientProvider client={queryClient}><MemoryRouter initialEntries={['/patrol/routes']}><Routes><Route path="/patrol/:patrolTab" element={<PatrolPage />} /></Routes></MemoryRouter></QueryClientProvider>)
  return { ...result, queryClient }
}

function persistedRoute(input: PatrolRouteInput, id: string): PatrolWorkspace['routes'][number] {
  return { ...input, id, versionId: crypto.randomUUID(), versionNumber: 2, stops: input.stops.map((stop, index) => ({ ...stop, id: crypto.randomUUID(), sequence: index + 1, requirements: stop.requirements.map((requirement) => ({ ...requirement, id: crypto.randomUUID() })) })) }
}

async function fillDraft(user: ReturnType<typeof userEvent.setup>) {
  await user.click(await screen.findByRole('button', { name: 'Build route' }))
  await user.type(screen.getByLabelText('Route name'), 'New patrol route')
  expect(screen.getByLabelText('Route code')).toHaveValue('new-patrol-route')
  expect(screen.getByLabelText('Route code')).toHaveAttribute('readonly')
  await user.click(screen.getByText('New patrol stop'))
  await user.type(screen.getByLabelText('Location name'), 'Draft stop')
}

describe('Patrol route editor', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    HTMLDialogElement.prototype.showModal = function () { this.setAttribute('open', '') }
    HTMLDialogElement.prototype.close = function () { this.removeAttribute('open') }
  })
  it('shows a code preview and verifies the database-allocated suffix without asking for a code', async () => {
    const user = userEvent.setup()
    const value = routeWorkspace()
    renderRoutes(value)
    await fillDraft(user)
    fireEvent.change(screen.getByLabelText('Route name'), { target: { value: 'Cherry Tree — Overnight!' } })
    expect(screen.getByLabelText('Route code')).toHaveValue('cherry-tree-overnight')
    const id = crypto.randomUUID()
    dataMocks.savePatrolRoute.mockImplementationOnce(async (input: PatrolRouteInput) => {
      const saved = persistedRoute({ ...input, code: 'cherry-tree-overnight-2' }, id)
      dataMocks.getPatrolWorkspace.mockResolvedValue({ ...value, routes: [...value.routes, saved] })
      return id
    })
    await user.click(screen.getByRole('button', { name: 'Save route version' }))
    await screen.findByText(/Route version saved and verified/)
    expect(screen.getByText(/cherry-tree-overnight-2 · Version/)).toBeVisible()
    expect(dataMocks.savePatrolRoute).toHaveBeenCalledTimes(1)
  })
  it('names incomplete property links before opening an active route without making changes', async () => {
    const value = routeWorkspace()
    value.routes[0].stops = [persistedRoute({ ...emptyRouteInput(), stops: [{ ...emptyRouteInput().stops[0], locationLabel: 'Unlinked stop' }] }, value.routes[0].id).stops[0]]
    renderRoutes(value)
    expect(await screen.findByText('Sample Route: property setup incomplete')).toBeInTheDocument()
    expect(screen.getByText('Stop 1 — Unlinked stop: Link an active property.')).toBeInTheDocument()
    expect(screen.getByText('Stop 1 — Unlinked stop: Add an active weekly hit requirement.')).toBeInTheDocument()
    expect(screen.getByText(/An Active label alone does not verify property setup/)).toBeInTheDocument()
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(dataMocks.savePatrolRoute).not.toHaveBeenCalled()
    expect(dataMocks.linkPatrolRouteShift).not.toHaveBeenCalled()
  })

  it('does not flag a linked property without a post when its weekly requirements are valid', async () => {
    const value = routeWorkspace()
    const input = emptyRouteInput()
    input.stops[0] = { ...input.stops[0], siteId: propertyId, requirements: [{ dayOfWeek: 1, label: 'Night patrol', minimumSpacingMinutes: null, requiredHits: 1, sequenceRequired: false, status: 'active', windowEnd: null, windowStart: null }] }
    value.routes[0].stops = persistedRoute(input, value.routes[0].id).stops
    renderRoutes(value)
    await screen.findByRole('button', { name: 'Edit route' })
    expect(screen.queryByText(/property setup incomplete/)).not.toBeInTheDocument()
    expect(dataMocks.savePatrolRoute).not.toHaveBeenCalled()
  })
  it('selects a property without a post and blocks activation until an active requirement exists', async () => {
    const user = userEvent.setup()
    renderRoutes()
    await user.click(await screen.findByRole('button', { name: 'Build route' }))
    await user.click(screen.getByText('New patrol stop'))
    await user.selectOptions(screen.getByLabelText('Property'), propertyId)
    expect(screen.getByText('Linked client: Test Client')).toBeInTheDocument()
    expect(screen.getByLabelText('Post (optional)')).toHaveValue('')
    expect(within(screen.getByLabelText('Post (optional)')).queryByRole('option', { name: 'Lobby' })).not.toBeInTheDocument()
    await user.selectOptions(screen.getByLabelText('Route status'), 'active')
    expect(screen.getByRole('button', { name: 'Save route version' })).toBeDisabled()
    await user.click(screen.getByRole('button', { name: 'Add requirement' }))
    expect(screen.getByRole('button', { name: 'Save route version' })).toBeEnabled()
  })

  it('saves an incomplete draft and retries an uncertain result with exactly the same immutable request', async () => {
    const user = userEvent.setup()
    const value = routeWorkspace()
    const routeId = crypto.randomUUID()
    renderRoutes(value)
    await fillDraft(user)
    dataMocks.savePatrolRoute.mockRejectedValueOnce(new PatrolRouteSaveError('Lost response', 'uncertain')).mockImplementationOnce(async (input: PatrolRouteInput) => {
      dataMocks.getPatrolWorkspace.mockResolvedValue({ ...value, routes: [...value.routes, persistedRoute(input, routeId)] })
      return routeId
    })
    await user.click(screen.getByRole('button', { name: 'Save route version' }))
    await screen.findByRole('button', { name: 'Retry same save' })
    expect(screen.getByLabelText('Route name')).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Close editor' })).toBeDisabled()
    await user.click(screen.getByRole('button', { name: 'Retry same save' }))
    await screen.findByText('Route version saved and verified. Existing assignments and historical patrol records were not changed.')
    const [first, second] = dataMocks.savePatrolRoute.mock.calls.map((call) => call[0] as PatrolRouteInput)
    expect(first).toEqual(second)
    expect(first.idempotencyKey).toMatch(/^[\da-f-]{36}$/)
    expect(first.expectedVersionId).toBeNull()
    expect(first.stops[0].siteId).toBeNull()
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('refreshes only after a committed save whose readback failed, keeping the editor and request intact', async () => {
    const user = userEvent.setup()
    const value = routeWorkspace()
    const routeId = crypto.randomUUID()
    renderRoutes(value)
    await fillDraft(user)
    dataMocks.savePatrolRoute.mockImplementationOnce(async () => {
      dataMocks.getPatrolWorkspace.mockRejectedValue(new Error('Offline'))
      return routeId
    })
    await user.click(screen.getByRole('button', { name: 'Save route version' }))
    await screen.findByRole('button', { name: 'Refresh saved route' })
    expect(screen.getByRole('dialog')).toBeInTheDocument()
    expect(screen.getByLabelText('Route name')).toHaveValue('New patrol route')
    const snapshot = dataMocks.savePatrolRoute.mock.calls[0][0] as PatrolRouteInput
    dataMocks.getPatrolWorkspace.mockResolvedValue({ ...value, routes: [...value.routes, persistedRoute(snapshot, routeId)] })
    await user.click(screen.getByRole('button', { name: 'Refresh saved route' }))
    await screen.findByText('Route version saved and verified. Existing assignments and historical patrol records were not changed.')
    expect(dataMocks.savePatrolRoute).toHaveBeenCalledTimes(1)
  })

  it('does not reset edits on a background refetch and requires explicit latest-version reconciliation after conflict', async () => {
    const user = userEvent.setup()
    const value = routeWorkspace()
    value.routes[0].status = 'draft'
    const { queryClient } = renderRoutes(value)
    await user.click(await screen.findByRole('button', { name: 'Edit route' }))
    await user.clear(screen.getByLabelText('Route name'))
    await user.type(screen.getByLabelText('Route name'), 'My unsaved changes')
    await user.type(screen.getByLabelText('Change reason'), 'Update properties')
    const newer = { ...value.routes[0], name: 'Newer route', versionId: crypto.randomUUID(), versionNumber: 2 }
    dataMocks.getPatrolWorkspace.mockResolvedValue({ ...value, routes: [newer] })
    await act(async () => { await queryClient.invalidateQueries({ queryKey: ['patrol-workspace'] }) })
    expect(screen.getByLabelText('Route name')).toHaveValue('My unsaved changes')
    dataMocks.savePatrolRoute.mockRejectedValueOnce(new PatrolRouteSaveError('Version changed', 'conflict'))
    await user.click(screen.getByRole('button', { name: 'Save route version' }))
    await screen.findByRole('button', { name: 'Load latest route for review' })
    expect(dataMocks.savePatrolRoute.mock.calls[0][0]).toMatchObject({ expectedVersionId: value.routes[0].versionId, name: 'My unsaved changes' })
    expect(dataMocks.savePatrolRoute.mock.calls[0][0].code).toBe(value.routes[0].code)
    expect(screen.getByLabelText('Route name')).toBeDisabled()
    await user.click(screen.getByRole('button', { name: 'Load latest route for review' }))
    await waitFor(() => expect(screen.getByLabelText('Route name')).toHaveValue('Newer route'))
    expect(screen.getByLabelText('Change reason')).toHaveValue('')
    await user.type(screen.getByLabelText('Change reason'), 'Reviewed latest changes')
    dataMocks.savePatrolRoute.mockImplementationOnce(async (input: PatrolRouteInput) => {
      dataMocks.getPatrolWorkspace.mockResolvedValue({ ...value, routes: [persistedRoute(input, newer.id)] })
      return newer.id
    })
    await user.click(screen.getByRole('button', { name: 'Save route version' }))
    await screen.findByText('Route version saved and verified. Existing assignments and historical patrol records were not changed.')
    expect(dataMocks.savePatrolRoute.mock.calls[1][0].expectedVersionId).toBe(newer.versionId)
    expect(dataMocks.savePatrolRoute.mock.calls[1][0].idempotencyKey).not.toBe(dataMocks.savePatrolRoute.mock.calls[0][0].idempotencyKey)
  })

  it('blocks activation for unavailable property links and preserves the original selection for review', async () => {
    const user = userEvent.setup()
    const value = routeWorkspace()
    const stop = persistedRoute({ id: null, expectedVersionId: null, idempotencyKey: crypto.randomUUID(), changeReason: 'Existing', code: 'test', name: 'Old route', status: 'active', timeZone: 'America/Denver', effectiveFrom: null, effectiveThrough: null, requiresArmed: false, stops: [{ addressLine1: null, allowPhotos: true, allowVideos: true, city: null, evidenceInstructions: null, geofenceRadiusMeters: null, incidentVideoLimitSeconds: 900, instructions: null, latitude: null, locationLabel: 'Old property', longitude: null, postalCode: null, postId: crypto.randomUUID(), region: null, requireEvidence: false, siteId: crypto.randomUUID(), stableKey: crypto.randomUUID(), standardVideoLimitSeconds: 180, requirements: [] }] }, value.routes[0].id).stops[0]
    value.routes[0].stops = [stop]
    renderRoutes(value)
    await user.click(await screen.findByRole('button', { name: 'Edit route' }))
    await user.click(screen.getByText('Old property', { selector: 'strong' }))
    expect(screen.getByLabelText('Property')).toHaveValue(stop.siteId)
    expect(screen.getByLabelText('Post (optional)')).toHaveValue(stop.postId)
    expect(screen.getByRole('button', { name: 'Save route version' })).toBeDisabled()
    expect(dataMocks.savePatrolRoute).not.toHaveBeenCalled()
  })

  it('does not expose the route editor when the actor lacks route management access', async () => {
    const value = routeWorkspace()
    value.actor.canManageRoutes = false
    renderRoutes(value)
    await screen.findByRole('heading', { name: 'Patrol Command Center' })
    expect(screen.queryByRole('button', { name: 'Build route' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Edit route' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Delete Route' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Archived routes' })).not.toBeInTheDocument()
    expect(dataMocks.savePatrolRoute).not.toHaveBeenCalled()
  })

  it('archives the confirmed legacy route as a version, keeps its stops and restores as a draft without changing assignments', async () => {
    const user = userEvent.setup()
    const value = routeWorkspace()
    const original = persistedRoute(emptyRouteInput(), value.routes[0].id)
    value.routes = [original]
    value.assignments[0] = { ...value.assignments[0], routeId: original.id, routeVersionId: original.versionId, status: 'active' }
    const { queryClient } = renderRoutes(value)
    let latest = original
    const persist = async (input: PatrolRouteInput) => {
      latest = persistedRoute(input, original.id)
      dataMocks.getPatrolWorkspace.mockResolvedValue({ ...value, routes: [latest] })
      return original.id
    }
    dataMocks.savePatrolRoute.mockImplementationOnce(persist).mockImplementationOnce(persist)
    await user.click(await screen.findByRole('button', { name: 'Delete Route' }))
    const dialog = within(screen.getByRole('dialog', { name: 'Delete Sample Route?' }))
    expect(dialog.getByText(/1 active assignment in this workspace keeps its original route version/)).toBeInTheDocument()
    await user.click(dialog.getByText('Review route stops'))
    expect(dialog.getByText('Sample stop')).toBeVisible()
    const submit = dialog.getByRole('button', { name: 'Confirm Delete Route' })
    const name = dialog.getByLabelText(/Type “Sample Route”/)
    await user.type(name, 'Sample')
    await user.type(dialog.getByLabelText(/Reason for deleting/), 'Retire obsolete route')
    expect(submit).toBeDisabled()
    expect(dataMocks.savePatrolRoute).not.toHaveBeenCalled()
    await user.type(name, ' Route')
    await user.click(submit)
    expect(await screen.findByText(/Route archived and verified/)).toBeInTheDocument()
    expect(dataMocks.savePatrolRoute).toHaveBeenCalledTimes(1)
    expect(dataMocks.savePatrolRoute.mock.calls[0][0]).toMatchObject({
      id: original.id, expectedVersionId: original.versionId, changeReason: 'Retire obsolete route', status: 'archived',
      stops: [expect.objectContaining({ stableKey: original.stops[0].stableKey, siteId: null, requirements: [] })],
    })
    expect(screen.queryByRole('button', { name: 'Edit route' })).not.toBeInTheDocument()
    const archivedVersion = latest.versionId
    await user.click(screen.getByRole('button', { name: 'Archived routes' }))
    expect(screen.queryByRole('button', { name: 'Delete Route' })).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Edit and restore' }))
    expect(screen.getByLabelText('Route status')).toHaveValue('draft')
    for (const label of ['Route name', 'Route code', 'Operational time zone', 'Armed route']) {
      expect(screen.getByLabelText(label)).toBeDisabled()
    }
    await user.type(screen.getByLabelText('Change reason'), '     ')
    expect(screen.getByRole('button', { name: 'Restore route' })).toBeDisabled()
    await user.type(screen.getByLabelText('Change reason'), 'Review restored stops')
    await user.click(screen.getByRole('button', { name: 'Restore route' }))
    await screen.findByText(/Route version saved and verified/)
    expect(dataMocks.savePatrolRoute).toHaveBeenCalledTimes(2)
    expect(dataMocks.savePatrolRoute.mock.calls[1][0]).toMatchObject({ status: 'draft', id: original.id, expectedVersionId: archivedVersion, changeReason: 'Review restored stops', name: original.name, requiresArmed: original.requiresArmed })
    expect(screen.getByRole('button', { name: 'Edit route' })).toBeInTheDocument()
    expect(queryClient.getQueryData<PatrolWorkspace>(['patrol-workspace'])?.assignments).toEqual(value.assignments)
    expect(dataMocks.linkPatrolRouteShift).not.toHaveBeenCalled()
  })

  it('requires confirmation again after a stale delete and allows cancellation with no further write', async () => {
    const user = userEvent.setup()
    const value = routeWorkspace()
    renderRoutes(value)
    await user.click(await screen.findByRole('button', { name: 'Delete Route' }))
    await user.type(screen.getByLabelText(/Type “Sample Route”/), 'Sample Route')
    await user.type(screen.getByLabelText(/Reason for deleting/), 'Retire obsolete route')
    dataMocks.savePatrolRoute.mockRejectedValueOnce(new PatrolRouteSaveError('Version changed', 'conflict'))
    await user.click(screen.getByRole('button', { name: 'Confirm Delete Route' }))
    dataMocks.getPatrolWorkspace.mockResolvedValue({ ...value, routes: [{ ...value.routes[0], versionId: crypto.randomUUID(), name: 'Current Route' }] })
    await user.click(await screen.findByRole('button', { name: 'Load latest route for review' }))
    expect(await screen.findByLabelText(/Type “Current Route”/)).toHaveValue('')
    expect(screen.getByLabelText(/Reason for deleting/)).toHaveValue('')
    expect(screen.getByRole('button', { name: 'Confirm Delete Route' })).toBeDisabled()
    await user.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(dataMocks.savePatrolRoute).toHaveBeenCalledTimes(1)
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('cancels an unsaved draft without a mutation', async () => {
    const user = userEvent.setup()
    renderRoutes()
    await fillDraft(user)
    await user.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(dataMocks.savePatrolRoute).not.toHaveBeenCalled()
  })

  it.each([true, false])('removes the editor on account change without resending an uncertain request (new manager=%s)', async (canManageRoutes) => {
    const user = userEvent.setup()
    const value = routeWorkspace()
    const { queryClient } = renderRoutes(value)
    await fillDraft(user)
    dataMocks.savePatrolRoute.mockRejectedValueOnce(new PatrolRouteSaveError('Lost response', 'uncertain'))
    await user.click(screen.getByRole('button', { name: 'Save route version' }))
    await screen.findByRole('button', { name: 'Retry same save' })
    dataMocks.getPatrolWorkspace.mockResolvedValue({ ...value, actor: { ...value.actor, employeeId: crypto.randomUUID(), canManageRoutes } })
    await act(async () => { await queryClient.invalidateQueries({ queryKey: ['patrol-workspace'] }) })
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(dataMocks.savePatrolRoute).toHaveBeenCalledTimes(1)
  })

  it('blocks repeat clicks while one save is pending', async () => {
    const user = userEvent.setup()
    renderRoutes()
    await fillDraft(user)
    let rejectSave: (error: Error) => void = () => undefined
    dataMocks.savePatrolRoute.mockImplementationOnce(() => new Promise((_resolve, reject) => { rejectSave = reject }))
    await user.dblClick(screen.getByRole('button', { name: 'Save route version' }))
    expect(dataMocks.savePatrolRoute).toHaveBeenCalledTimes(1)
    expect(screen.getByLabelText('Route name')).toBeDisabled()
    await act(async () => rejectSave(new PatrolRouteSaveError('Lost response', 'uncertain')))
    await screen.findByRole('button', { name: 'Retry same save' })
  })

  it('verifies a native database readback with normalized optional text and time-window seconds', async () => {
    const user = userEvent.setup()
    const value = routeWorkspace()
    renderRoutes(value)
    await fillDraft(user)
    await user.type(screen.getByLabelText('Address (optional)'), '   ')
    await user.click(screen.getByRole('button', { name: 'Add requirement' }))
    await user.click(screen.getByText('Optional time window, spacing, and sequence'))
    await user.type(screen.getByLabelText('Start time'), '22:00')
    await user.type(screen.getByLabelText('End time'), '23:30')
    dataMocks.savePatrolRoute.mockImplementationOnce(async (input: PatrolRouteInput) => {
      const saved = persistedRoute(input, crypto.randomUUID())
      saved.stops[0].addressLine1 = null
      saved.stops[0].requirements[0].windowStart = '22:00:00'
      saved.stops[0].requirements[0].windowEnd = '23:30:00'
      dataMocks.getPatrolWorkspace.mockResolvedValue({ ...value, routes: [saved] })
      return saved.id
    })
    await user.click(screen.getByRole('button', { name: 'Save route version' }))
    await screen.findByText('Route version saved and verified. Existing assignments and historical patrol records were not changed.')
    expect(dataMocks.savePatrolRoute).toHaveBeenCalledTimes(1)
  })

  it('reconciles an accepted new route superseded before readback without automatically creating another version', async () => {
    const user = userEvent.setup()
    const value = routeWorkspace()
    const routeId = crypto.randomUUID()
    let latest: PatrolWorkspace['routes'][number] | undefined
    renderRoutes(value)
    await fillDraft(user)
    dataMocks.savePatrolRoute.mockImplementationOnce(async (input: PatrolRouteInput) => {
      latest = { ...persistedRoute(input, routeId), name: 'Later manager version', versionNumber: 3 }
      dataMocks.getPatrolWorkspace.mockResolvedValue({ ...value, routes: [latest] })
      return routeId
    })
    await user.click(screen.getByRole('button', { name: 'Save route version' }))
    await screen.findByRole('button', { name: 'Review latest route' })
    expect(screen.getByLabelText('Route name')).toHaveValue('New patrol route')
    dataMocks.getPatrolWorkspace.mockRejectedValueOnce(new Error('Network interrupted'))
    await user.click(screen.getByRole('button', { name: 'Review latest route' }))
    await screen.findByRole('button', { name: 'Review latest route' })
    expect(screen.getByLabelText('Route name')).toBeDisabled()
    expect(dataMocks.savePatrolRoute).toHaveBeenCalledTimes(1)
    await user.click(screen.getByRole('button', { name: 'Review latest route' }))
    await waitFor(() => expect(screen.getByLabelText('Route name')).toHaveValue('Later manager version'))
    expect(screen.getByLabelText('Change reason')).toHaveValue('')
    expect(dataMocks.savePatrolRoute).toHaveBeenCalledTimes(1)
    await user.type(screen.getByLabelText('Change reason'), 'Reviewed newer version')
    dataMocks.savePatrolRoute.mockRejectedValueOnce(new PatrolRouteSaveError('Test rejection', 'rejected'))
    await user.click(screen.getByRole('button', { name: 'Save route version' }))
    await waitFor(() => expect(dataMocks.savePatrolRoute).toHaveBeenCalledTimes(2))
    expect(dataMocks.savePatrolRoute.mock.calls[1][0]).toMatchObject({ id: routeId, expectedVersionId: latest?.versionId })
    expect(dataMocks.savePatrolRoute.mock.calls[1][0].idempotencyKey).not.toBe(dataMocks.savePatrolRoute.mock.calls[0][0].idempotencyKey)
  })

  it.each([false, true])('normalizes requirement order while preserving required-hit differences (changed=%s)', async (changedHits) => {
    const user = userEvent.setup()
    const value = routeWorkspace()
    renderRoutes(value)
    await fillDraft(user)
    await user.click(screen.getByRole('button', { name: 'Add requirement' }))
    await user.selectOptions(screen.getByLabelText('Day'), '2')
    await user.click(screen.getByRole('button', { name: 'Add requirement' }))
    dataMocks.savePatrolRoute.mockImplementationOnce(async (input: PatrolRouteInput) => {
      const saved = persistedRoute(input, crypto.randomUUID())
      saved.stops[0].requirements.reverse()
      if (changedHits) saved.stops[0].requirements[0].requiredHits = 9
      dataMocks.getPatrolWorkspace.mockResolvedValue({ ...value, routes: [saved] })
      return saved.id
    })
    await user.click(screen.getByRole('button', { name: 'Save route version' }))
    if (changedHits) {
      await screen.findByRole('button', { name: 'Review latest route' })
      expect(screen.queryByText('Route version saved and verified. Existing assignments and historical patrol records were not changed.')).not.toBeInTheDocument()
    } else {
      await screen.findByText('Route version saved and verified. Existing assignments and historical patrol records were not changed.')
    }
    expect(dataMocks.savePatrolRoute).toHaveBeenCalledTimes(1)
  })
})

const obligation = (status: string) => ({
  allowPhotos: true, allowVideos: true, completedHitId: null, dueEndAt: '2999-01-01T02:00:00.000Z',
  dueStartAt: '2000-01-01T00:00:00.000Z', evidenceInstructions: null, hitNumber: 1,
  id: crypto.randomUUID(), locationConfigured: true, locationLabel: 'Sample stop', requireEvidence: false,
  requirementId: crypto.randomUUID(), requirementLabel: 'Required patrol', status, stopId: crypto.randomUUID(),
})

const assignment = (name: string, overrides: Record<string, unknown> = {}) => ({
  employeeId: crypto.randomUUID(), employeeName: name, endsAt: '2999-01-01T02:00:00.000Z', hits: [],
  id: crypto.randomUUID(), makeupObligations: [], obligations: [obligation('due')], requiresArmed: false,
  routeId: crypto.randomUUID(), routeName: 'Sample Route', routeVersionId: crypto.randomUUID(),
  serviceDate: '09/07/2026', shiftId: crypto.randomUUID(), startsAt: '2000-01-01T00:00:00.000Z',
  status: 'active', timeZone: 'America/Denver', ...overrides,
})

function workspace(canManage = true): PatrolWorkspace {
  const sharedShift = crypto.randomUUID()
  return {
    actor: {
      canExportReports: false, canManageAssignments: canManage, canManageExceptions: canManage,
      canManageRoutes: canManage, canViewEvidence: true, canViewOperations: true, employeeId: crypto.randomUUID(),
    },
    assignments: [
      assignment('Current Guard'),
      assignment('Completed Guard', { obligations: [obligation('completed')], status: 'completed' }),
      assignment('Review Guard', { obligations: [obligation('missed')] }),
      assignment('Future Guard', { startsAt: '2998-12-31T22:00:00.000Z' }),
      assignment('Configuration Guard', { obligations: [] }),
    ],
    locations: [],
    makeupQueue: [{
      assignmentId: crypto.randomUUID(), dueEndAt: '2026-09-07T02:00:00.000Z', employeeId: crypto.randomUUID(),
      employeeName: 'Review Guard', locationLabel: 'Sample stop', obligationId: crypto.randomUUID(),
      routeName: 'Sample Route', serviceDate: '09/07/2026', status: 'missed',
    }],
    routes: [{
      changeReason: 'Current route', code: 'sample', effectiveFrom: null, effectiveThrough: null,
      id: crypto.randomUUID(), name: 'Sample Route', requiresArmed: false, status: 'active', stops: [],
      timeZone: 'America/Denver', versionId: crypto.randomUUID(), versionNumber: 1,
    }],
    scheduleCandidates: [
      { employeeId: '00000000-0000-4000-8000-000000000001', employeeName: 'Employee A', endsAt: '2999-01-01T02:00:00.000Z', postName: 'Patrol', requiresArmed: false, shiftId: sharedShift, siteName: 'Site A', startsAt: '2999-01-01T00:00:00.000Z', timeZone: 'America/Denver' },
      { employeeId: '00000000-0000-4000-8000-000000000002', employeeName: 'Employee B', endsAt: '2999-01-01T02:00:00.000Z', postName: 'Patrol', requiresArmed: false, shiftId: sharedShift, siteName: 'Site A', startsAt: '2999-01-01T00:00:00.000Z', timeZone: 'America/Denver' },
    ],
  } as PatrolWorkspace
}

function emptyRouteInput(): PatrolRouteInput {
  return {
    id: null, idempotencyKey: crypto.randomUUID(), expectedVersionId: null,
    code: 'sample', name: 'Sample Route', changeReason: 'Test fixture', status: 'active', requiresArmed: false,
    effectiveFrom: null, effectiveThrough: null, timeZone: 'America/Denver',
    stops: [{ addressLine1: null, allowPhotos: true, allowVideos: true, city: null, evidenceInstructions: null,
      geofenceRadiusMeters: null, incidentVideoLimitSeconds: 900, instructions: null, latitude: null,
      locationLabel: 'Sample stop', longitude: null, postalCode: null, postId: null, region: null,
      requireEvidence: false, siteId: null, stableKey: crypto.randomUUID(), standardVideoLimitSeconds: 180, requirements: [] }],
  }
}

function renderOperations(path = '/patrol/operations', cachedWorkspace?: PatrolWorkspace, owner = '') {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  if (cachedWorkspace) {
    queryClient.setQueryDefaults(['patrol-workspace'], { staleTime: Infinity })
    queryClient.setQueryData(['patrol-workspace'], cachedWorkspace)
  }
  if (owner) bindRecoveryOwner(owner)
  const result = render(<QueryClientProvider client={queryClient}>
    <RecoveryContext.Provider value={createScopedRecovery(owner, path)}>
      <MemoryRouter initialEntries={[path]}><Routes><Route path="/patrol/:patrolTab?" element={<PatrolPage />} /></Routes></MemoryRouter>
    </RecoveryContext.Provider>
  </QueryClientProvider>)
  return { ...result, queryClient }
}

function renderRecovery(canManage = true) {
  dataMocks.getPatrolWorkspace.mockResolvedValue(workspace(canManage))
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  return render(<QueryClientProvider client={queryClient}><MemoryRouter initialEntries={['/patrol/recovery']}><Routes><Route path="/patrol/:patrolTab" element={<PatrolPage />} /></Routes></MemoryRouter></QueryClientProvider>)
}

describe('Tamarac / ZW Test Route checkpoint recovery', () => {
  const hitId = crypto.randomUUID()
  const note = 'Nothing to report, all clear'
  beforeEach(() => {
    vi.clearAllMocks()
    dataMocks.savePatrolHit.mockReset().mockResolvedValue(hitId)
    dataMocks.getPatrolVisitReceipts.mockReset().mockResolvedValue({ officerName: 'Test Officer', reports: [], visits: [] })
    dataMocks.signPatrolVisit.mockReset()
    dataMocks.submitPatrolAssignment.mockReset()
    dataMocks.uploadPatrolEvidence.mockReset()
    HTMLDialogElement.prototype.showModal = function () { this.setAttribute('open', '') }
    HTMLDialogElement.prototype.close = function () { this.removeAttribute('open') }
  })
  async function open(required: boolean, files: File[], intent: 'submit' | 'draft' = 'submit') {
    const user = userEvent.setup()
    const fixture = workspace(false)
    const active = fixture.assignments[0]
    active.employeeId = fixture.actor.employeeId
    active.routeName = 'ZW Test Route'
    active.obligations[0].locationLabel = 'Tamarac'
    active.obligations[0].requireEvidence = required
    active.obligations[0].locationConfigured = false
    dataMocks.getPatrolWorkspace.mockResolvedValue(fixture)
    const view = renderOperations('/patrol/my-patrol', fixture)
    await user.click(await screen.findByRole('button', { name: 'Complete hit' }))
    await user.selectOptions(screen.getByLabelText('Outcome'), 'secure')
    fireEvent.change(screen.getByRole('textbox'), { target: { value: note } })
    await user.upload(document.querySelector<HTMLInputElement>('input[type="file"]')!, files)
    await user.click(screen.getByRole('button', { name: intent === 'draft' ? 'Save checkpoint draft' : 'Submit patrol hit' }))
    if (dataMocks.uploadPatrolEvidence.mock.calls.length && dataMocks.savePatrolHit.mock.calls.length === 1) reflectDraft(active)
    return { user, active, view }
  }
  function reflectDraft(active: PatrolWorkspace['assignments'][number]) {
    const stop = active.obligations[0]
    active.hits.push({ id: hitId, classification: 'required', evidence: [], extraReason: null,
      locationLabel: stop.locationLabel, locationStatus: 'not_configured', note, obligationId: stop.id,
      outcome: 'secure', status: 'draft', stopId: stop.stopId, submittedAt: null })
  }

  const photo = (value: string) => new File([value], '603.jpg', { type: 'image/jpeg' })
  function patrolFixture() {
    const fixture=workspace(false)
    const active=fixture.assignments[0]
    active.employeeId=fixture.actor.employeeId
    dataMocks.getPatrolWorkspace.mockResolvedValue(fixture)
    const duty = {employee:{id:active.employeeId},lastEvent:{id:crypto.randomUUID(),kind:'clock_in',shiftId:active.shiftId},
      eligibleShifts:[{shiftId:active.shiftId,status:'confirmed'}]}
    dataMocks.duty.mockReset().mockResolvedValue(duty)
    return {fixture,active,duty}
  }
  afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks() })
  const opening = '2026-09-07T04:00:00.000Z'
  const oneMinuteEarly = '2026-09-07T03:59:00.000Z'
  function windowFixture(serverTimestamp: string, status: 'scheduled' | 'due' | 'late' = 'due') {
    const { fixture, active } = patrolFixture()
    const stop = active.obligations[0]
    Object.assign(stop, { locationConfigured: false, hitNumber: 2, dueStartAt: opening, dueEndAt: '2026-09-07T05:00:00.000Z', status })
    fixture.serverTimestamp = serverTimestamp
    const clock = vi.spyOn(Date, 'now').mockReturnValue(Date.parse(serverTimestamp))
    return { fixture, active, stop, clock }
  }
  function enterObservation() {
    fireEvent.change(screen.getByLabelText('Outcome'), { target: { value: 'secure' } })
    fireEvent.change(screen.getByLabelText(/Patrol note/), { target: { value: note } })
  }
  it('queues camera evidence before an outcome and retries on reconnect without filing or transferring it twice', async () => {
    const { fixture, active } = windowFixture(opening)
    const file = photo('camera')
    dataMocks.uploadPatrolEvidence.mockRejectedValueOnce(Object.assign(new Error('Transfer unavailable'), { status: 503 }))
    renderOperations('/patrol/my-patrol', fixture)
    fireEvent.click(await screen.findByRole('button', { name: 'Complete hit' }))
    const camera = screen.getByLabelText('Take photo')
    expect(camera).toHaveAttribute('capture', 'environment')
    expect(screen.getAllByText('Choose from library').length).toBeGreaterThan(0)
    fireEvent.change(camera, { target: { files: [file] } })
    expect(dataMocks.savePatrolHit).not.toHaveBeenCalled()
    enterObservation()
    await screen.findByText(/draft will retry automatically/)
    reflectDraft(active)
    for (let index = 0; index < 24; index++) fireEvent(window, new Event('online'))
    await screen.findByText(/Evidence saved to draft/)
    expect(dataMocks.savePatrolHit.mock.calls.every(([input]) => !input.submit)).toBe(true)
    expect(dataMocks.uploadPatrolEvidence.mock.calls.map(([id, selected]) => [id, selected]))
      .toEqual([[hitId, file], [hitId, file]])
    fireEvent.click(screen.getByRole('button', { name: 'Submit patrol hit' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(dataMocks.uploadPatrolEvidence).toHaveBeenCalledTimes(2)
    expect(dataMocks.savePatrolHit.mock.calls.filter(([input]) => input.submit)).toHaveLength(1)
  })

  it('groups every file under its true hit and attaches new evidence to the unsigned report set only', async () => {
    const { fixture, active, stop } = windowFixture(opening)
    stop.hitNumber = 1
    for (let i = 1; i < 4; i++) active.obligations.push({ ...stop, id: crypto.randomUUID(),
      requirementId: crypto.randomUUID(), dueStartAt: new Date(Date.parse(opening) + i * 600_000).toISOString() })
    reflectDraft(active)
    const filed = active.hits[0]
    Object.assign(filed, { status: 'submitted', submittedAt: opening, obligationId: active.obligations[3].id })
    for (let i = 0; i < 8; i++) filed.evidence.push({ id: crypto.randomUUID(), filename: 'proof-' + i + '.jpg',
      status: 'stored', kind: 'photo', byteSize: 100, createdAt: opening, durationSeconds: null, mimeType: 'image/jpeg' })
    dataMocks.getPatrolVisitReceipts.mockResolvedValue({ officerName: 'Test Officer', reports: [],
      visits: [{ hitId, signedAt: opening }] })
    renderOperations('/patrol/my-patrol', fixture)
    const evidence = await screen.findByRole('region', { name: 'Hit 4 evidence' })
    expect(within(evidence).getAllByRole('button', { name: 'View' })).toHaveLength(8)
    expect(within(evidence).getByText('proof-7.jpg')).toBeVisible()
    fireEvent.click(await screen.findByRole('button', { name: 'Edit hit' }))
    dataMocks.getPatrolVisitReceipts.mockResolvedValue({ officerName: 'Test Officer', reports: [],
      visits: [{ hitId, signedAt: null }] })
    const added = photo('new proof')
    fireEvent.change(screen.getByLabelText('Choose from library'), { target: { files: [added] } })
    await screen.findByText(/Evidence saved: 603.jpg/)
    expect(dataMocks.uploadPatrolEvidence).toHaveBeenCalledExactlyOnceWith(hitId, added, expect.any(Function))
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(await screen.findByRole('button', { name: 'Sign this visit' })).toBeDisabled()
    expect(dataMocks.signPatrolVisit).not.toHaveBeenCalled()
  })
  describe('offline tab recovery', () => {
    const path = '/patrol/my-patrol'
    afterEach(clearScopedRecovery)

    it.each([false, true])('restores unsent edits and original time without sending, even on a server draft (%s)', async existing => {
      const { fixture, active, stop, clock } = windowFixture(opening)
      const owner = active.employeeId + ':session-1'
      const original = 'Original server observation at this stop'
      if (existing) active.hits.push({ id: hitId, classification: 'required', clientRecordedAt: opening,
        evidence: [], extraReason: null, locationLabel: stop.locationLabel, locationStatus: 'not_configured',
        note: original, obligationId: stop.id, outcome: 'incident', status: 'draft', stopId: stop.stopId, submittedAt: null })
      const openForm = async () => {
        const view = renderOperations(path, fixture, owner)
        fireEvent.click(await screen.findByRole('button', { name: 'Complete hit' }))
        return view
      }
      const first = await openForm()
      const online = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false)
      enterObservation()
      fireEvent.change(document.querySelector<HTMLInputElement>('input[name=proof]')!, { target: { files: [photo('private bytes')] } })
      expect(JSON.stringify(sessionStorage)).not.toContain('603.jpg')
      expect(JSON.stringify(localStorage)).not.toContain(note)
      first.unmount()
      online.mockReturnValue(true)
      clock.mockReturnValue(Date.parse(opening) + 120_000)
      await openForm()
      fireEvent(window, new Event('online'))
      expect(screen.getByText(/Unsent checkpoint edits restored/)).toBeVisible()
      expect(screen.getByLabelText(/Patrol note/)).toHaveValue(note)
      expect(screen.getByLabelText('Outcome')).toHaveValue('secure')
      expect(dataMocks.savePatrolHit).not.toHaveBeenCalled()
      expect(dataMocks.uploadPatrolEvidence).not.toHaveBeenCalled()
      fireEvent.click(screen.getByRole('button', { name: 'Save checkpoint draft' }))
      await screen.findByText('Draft saved. No completion credit recorded.')
      expect(dataMocks.savePatrolHit).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
        submit: false, hitId: existing ? hitId : null, note, clientRecordedAt: opening,
      }))
      expect(JSON.stringify(sessionStorage)).not.toContain(note)
    })

    it('reopens the exact non-default extra stop and clears its edits when switching or cancelling', async () => {
      const { fixture, active, stop } = windowFixture(opening)
      const second = { ...stop, id: crypto.randomUUID(), stopId: crypto.randomUUID(), locationLabel: 'Second stop' }
      active.obligations.push(second)
      const openForm = async () => {
        const view = renderOperations(path, fixture, active.employeeId + ':session-1')
        fireEvent.click(await screen.findByRole('button', { name: 'Record extra hit' }))
        return view
      }
      const first = await openForm()
      fireEvent.change(screen.getByLabelText('Patrol stop'), { target: { value: second.stopId } })
      enterObservation()
      fireEvent.change(screen.getByLabelText(/Reason for extra hit/), { target: { value: 'Dispatch requested this visit' } })
      first.unmount()
      await openForm()
      expect(screen.getByLabelText('Patrol stop')).toHaveValue(second.stopId)
      expect(screen.getByLabelText(/Patrol note/)).toHaveValue(note)
      fireEvent.change(screen.getByLabelText('Patrol stop'), { target: { value: stop.stopId } })
      fireEvent.click(screen.getByRole('button', { name: 'Switch and clear entries' }))
      expect(screen.getByLabelText(/Patrol note/)).toHaveValue('')
      expect(JSON.stringify(sessionStorage)).not.toContain(note)
      enterObservation()
      fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
      expect(JSON.stringify(sessionStorage)).not.toContain(note)
      expect(dataMocks.savePatrolHit).not.toHaveBeenCalled()
    })
  })
  it.each(['required', 'makeup', 'extra'] as const)('saves %s without missing evidence credit, then restores and attaches to the exact visit', async kind => {
    const { fixture, active, stop } = windowFixture(opening)
    const extraReason = 'Requested by Dispatch'
    stop.requireEvidence = true
    const makeup = { ...stop, id: crypto.randomUUID(), makeupAssignmentId: crypto.randomUUID(), assignmentId: active.id,
      originalServiceDate: '09/06/2026', originalEmployeeName: 'Sample Guard', reason: 'Follow up', status: 'assigned' as const }
    if (kind === 'makeup') active.makeupObligations.push(makeup)
    const obligationId = kind === 'extra' ? null : kind === 'makeup' ? makeup.id : stop.id
    const button = kind === 'required' ? 'Complete hit' : kind === 'makeup' ? 'Complete makeup' : 'Record extra hit'
    const saved = structuredClone(fixture)
    saved.assignments[0].hits.push({ id: hitId, classification: kind, clientRecordedAt: kind === 'required' ? opening : null,
      extraReason: kind === 'extra' ? extraReason : null, evidence: [], locationLabel: stop.locationLabel,
      locationStatus: 'not_configured', note, obligationId, outcome: 'secure', status: 'draft', stopId: stop.stopId, submittedAt: null })
    dataMocks.savePatrolHit.mockImplementationOnce(async () => {
      dataMocks.getPatrolWorkspace.mockResolvedValue(saved)
      return hitId
    })
    renderOperations('/patrol/my-patrol', fixture)
    fireEvent.click(await screen.findByRole('button', { name: button }))
    enterObservation()
    if (kind === 'extra') fireEvent.change(screen.getByLabelText(/Reason for extra hit/), { target: { value: extraReason } })
    const save = screen.getByRole('button', { name: 'Save checkpoint draft' })
    fireEvent.click(save)
    fireEvent.click(save)
    await screen.findByText('Draft saved. No completion credit recorded.')
    expect(dataMocks.savePatrolHit).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
      classification: kind, submit: false, note, obligationId, hitId: null,
    }))
    expect(dataMocks.uploadPatrolEvidence).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Close' }))
    expect(screen.getByText('Saved draft · not submitted')).toBeVisible()
    fireEvent.click(screen.getByRole('button', { name: kind === 'extra' ? 'Resume extra visit' : button }))
    expect(screen.getByLabelText(/Patrol note/)).toHaveValue(note)
    if (kind === 'extra') {
      expect(screen.getByLabelText(/Reason for extra hit/)).toHaveValue(extraReason)
      expect(screen.getByLabelText('Patrol stop')).toBeDisabled()
    }
    expect(screen.getByText(/Submitting without verified proof/)).toBeVisible()
    fireEvent.change(document.querySelector<HTMLInputElement>('input[type="file"]')!, { target: { files: [photo('proof')] } })
    fireEvent.click(screen.getByRole('button', { name: 'Submit patrol hit' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(dataMocks.uploadPatrolEvidence).toHaveBeenCalledExactlyOnceWith(hitId, expect.any(File), expect.any(Function))
    expect(dataMocks.savePatrolHit.mock.calls.map(([input]) => [input.hitId, input.submit, input.obligationId]))
      .toEqual([[null, false, obligationId], [hitId, false, obligationId], [hitId, true, obligationId]])
  })
  it('never edits an extra visit that was already submitted on another device', async () => {
    const { fixture, active, stop } = windowFixture(opening)
    active.hits.push({ id: hitId, classification: 'extra', evidence: [], extraReason: 'Requested by Dispatch',
      locationLabel: stop.locationLabel, locationStatus: 'not_configured', note, obligationId: null,
      outcome: 'secure', status: 'draft', stopId: stop.stopId, submittedAt: null })
    const fresh = structuredClone(fixture)
    fresh.assignments[0].hits[0].status = 'submitted'
    dataMocks.getPatrolWorkspace.mockResolvedValue(fresh)
    renderOperations('/patrol/my-patrol', fixture)
    fireEvent.click(await screen.findByRole('button', { name: 'Resume extra visit' }))
    fireEvent.click(screen.getByRole('button', { name: 'Submit patrol hit' }))
    expect(await screen.findByText(/checkpoint draft changed/)).toBeVisible()
    expect(dataMocks.savePatrolHit).not.toHaveBeenCalled()
  })
  it('refuses a second draft when another tab has already saved the same visit', async () => {
    const { fixture, stop } = windowFixture(opening)
    const fresh = structuredClone(fixture)
    fresh.assignments[0].hits.push({ id: hitId, classification: 'required', clientRecordedAt: opening, evidence: [],
      extraReason: null, locationLabel: stop.locationLabel, locationStatus: 'not_configured', note, obligationId: stop.id,
      outcome: 'secure', status: 'draft', stopId: stop.stopId, submittedAt: null })
    dataMocks.getPatrolWorkspace.mockResolvedValue(fresh)
    renderOperations('/patrol/my-patrol', fixture)
    fireEvent.click(await screen.findByRole('button', { name: 'Complete hit' }))
    enterObservation()
    fireEvent.change(document.querySelector<HTMLInputElement>('input[type="file"]')!, { target: { files: [photo('proof')] } })
    fireEvent.click(screen.getByRole('button', { name: 'Submit patrol hit' }))
    expect(await screen.findByText(/checkpoint draft changed/)).toBeVisible()
    expect(dataMocks.savePatrolHit).not.toHaveBeenCalled()
    expect(dataMocks.uploadPatrolEvidence).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(await screen.findByText('Saved draft · not submitted')).toBeVisible()
  })
  it('protects an early scheduled observation and evidence across the boundary and an upload retry', async () => {
    const { fixture, stop, clock } = windowFixture(oneMinuteEarly, 'scheduled')
    const fresh = structuredClone(fixture)
    fresh.assignments[0].obligations[0].status = 'due'
    fresh.serverTimestamp = opening
    dataMocks.getPatrolWorkspace.mockResolvedValue(fresh)
    dataMocks.uploadPatrolEvidence.mockRejectedValueOnce(new Error('network')).mockResolvedValueOnce(undefined)
    renderOperations('/patrol/my-patrol', fixture)
    fireEvent.click(await screen.findByRole('button', { name: 'Complete hit' }))
    const dialog = screen.getByRole('dialog')
    expect(dialog).toHaveTextContent('Sample stop · Hit 2')
    expect(dialog).toHaveTextContent('Scheduled · Site time (America/Denver)')
    expect(dialog).toHaveTextContent('09/06/2026, 10:00:00 PM (22:00:00) MDT')
    enterObservation()
    fireEvent.change(document.querySelector<HTMLInputElement>('input[type="file"]')!, { target: { files: [photo('gate')] } })
    clock.mockReturnValue(Date.parse(opening))
    expect(dialog).toHaveTextContent('09/06/2026, 9:59:00 PM (21:59:00) MDT')
    expect(dialog).not.toHaveTextContent('repeat the visit at or after opening')
    fireEvent.click(screen.getByRole('button', { name: 'Submit patrol hit' }))
    await screen.findByText(/Draft saved. 603.jpg pending/)
    reflectDraft(fresh.assignments[0])
    clock.mockReturnValue(Date.parse(opening) + 300_000)
    fireEvent(window, new Event('online'))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(dataMocks.uploadPatrolEvidence).toHaveBeenCalledTimes(2)
    expect(dataMocks.savePatrolHit.mock.calls.at(-1)?.[0]).toMatchObject({ submit: true, obligationId: stop.id, clientRecordedAt: oneMinuteEarly, finishedAt: opening, continuous: true, note })
  })
  it.each([opening, '2026-09-07T04:00:00.001Z'])('accepts an open required window at %s', async instant => {
    const { fixture } = windowFixture(instant)
    renderOperations('/patrol/my-patrol', fixture)
    fireEvent.click(await screen.findByRole('button', { name: 'Complete hit' }))
    enterObservation()
    fireEvent.click(screen.getByRole('button', { name: 'Submit patrol hit' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(dataMocks.savePatrolHit.mock.calls.map(([input]) => [input.submit, input.clientRecordedAt]))
      .toEqual([[false, instant], [true, instant]])
  })
  it.each([oneMinuteEarly, null, undefined])('never promotes a restored draft (%s); repeat visits begin empty', async original => {
    const { fixture, active, stop } = windowFixture(opening)
    stop.requireEvidence = true
    active.hits.push({ id: hitId, classification: 'required', clientRecordedAt: original, extraReason: null,
      locationLabel: stop.locationLabel, locationStatus: 'not_configured', note, obligationId: stop.id, outcome: 'secure',
      status: 'draft', stopId: stop.stopId, submittedAt: null, evidence: [{ id: crypto.randomUUID(), status: 'stored',
        filename: 'original.jpg', kind: 'photo', mimeType: 'image/jpeg', byteSize: 10, durationSeconds: null, createdAt: opening }] })
    renderOperations('/patrol/my-patrol', fixture)
    fireEvent.click(await screen.findByRole('button', { name: 'Complete hit' }))
    expect(screen.getByRole('dialog')).toHaveTextContent(original ? 'Original observation:' : 'Original observation: Unavailable')
    expect(screen.getByRole('dialog')).toHaveTextContent('1 verified attachments')
    expect(screen.getByRole('button', { name: 'Submit patrol hit' })).toBeVisible()
    fireEvent.change(screen.getByLabelText(/Patrol note/), { target: { value: note + ' on arrival.' } })
    fireEvent.click(screen.getByRole('button', { name: 'Submit patrol hit' }))
    await waitFor(() => expect(dataMocks.savePatrolHit).toHaveBeenCalledWith(expect.objectContaining({
      submit: true, hitId, continuous: false, clientRecordedAt: original ?? null, obligationId: stop.id, note: note + ' on arrival.',
    })))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    fireEvent.click(screen.getByRole('button', { name: 'Record repeat visit' }))
    expect(screen.getByLabelText('Outcome')).toHaveValue('')
    expect(screen.getByLabelText(/Patrol note/)).toHaveValue('')
  })
  it.each(['scheduled', 'server behind', 'changed opening', 'missing opening', 'earlier opening', 'changed deadline'])('honors fresh %s even after an eligible cached view', async change => {
    const { fixture } = windowFixture(opening)
    const fresh = structuredClone(fixture)
    const stop = fresh.assignments[0].obligations[0]
    if (change === 'scheduled') stop.status = 'scheduled'
    if (change === 'server behind') fresh.serverTimestamp = oneMinuteEarly
    if (change === 'changed opening') stop.dueStartAt = '2026-09-07T04:01:00.000Z'
    if (change === 'missing opening') stop.dueStartAt = ''
    if (change === 'earlier opening') stop.dueStartAt = oneMinuteEarly
    if (change === 'changed deadline') stop.dueEndAt = '2026-09-07T05:30:00.000Z'
    dataMocks.getPatrolWorkspace.mockResolvedValue(fresh)
    renderOperations('/patrol/my-patrol', fixture)
    fireEvent.click(await screen.findByRole('button', { name: 'Complete hit' }))
    enterObservation()
    fireEvent.click(screen.getByRole('button', { name: 'Submit patrol hit' }))
    await waitFor(() => expect(dataMocks.savePatrolHit).toHaveBeenCalledWith(expect.objectContaining({ submit: true, clientRecordedAt: opening })))
  })
  it('resumes an interrupted repeat visit, not the earlier same-stop draft or its evidence', async () => {
    const { fixture, active, stop } = windowFixture(opening)
    stop.requireEvidence = true
    const original = crypto.randomUUID()
    const draft = { classification: 'required', extraReason: null, locationLabel: stop.locationLabel, locationStatus: 'not_configured',
      obligationId: stop.id, outcome: 'secure', status: 'draft', stopId: stop.stopId, submittedAt: null } as const
    active.hits.push(
      { ...draft, id: original, note: 'Early observation with photo.', clientRecordedAt: oneMinuteEarly,
        evidence: [{ id: crypto.randomUUID(), status: 'stored', filename: 'original.jpg', kind: 'photo',
          mimeType: 'image/jpeg', byteSize: 10, durationSeconds: null, createdAt: oneMinuteEarly }] },
      { ...draft, id: crypto.randomUUID(), obligationId: crypto.randomUUID(), note: 'Other required visit.', clientRecordedAt: opening, evidence: [] },
      { ...draft, id: hitId, note, clientRecordedAt: opening, evidence: [] },
    )
    renderOperations('/patrol/my-patrol', fixture)
    fireEvent.click(await screen.findByRole('button', { name: 'Complete hit' }))
    expect(screen.getByLabelText(/Patrol note/)).toHaveValue(note)
    expect(screen.getByRole('dialog')).toHaveTextContent('0 verified attachments')
    expect(screen.getByText(/Submitting without verified proof/)).toBeVisible()
    fireEvent.click(screen.getByRole('button', { name: 'Submit patrol hit' }))
    await waitFor(() => expect(dataMocks.savePatrolHit).toHaveBeenCalledWith(expect.objectContaining({ submit: true, hitId })))
    expect(dataMocks.savePatrolHit.mock.calls.map(([input]) => [input.hitId, input.submit, input.clientRecordedAt]))
      .toEqual([[hitId, false, opening], [hitId, true, opening]])
  })
  it.each([
    ['Complete hit', 'required', 'incident'],
    ['Complete makeup', 'makeup', 'unable_to_access'],
    ['Record extra hit', 'extra', 'attention_needed'],
  ] as const)('requires an explicit outcome for %s before a draft, upload or submission', async (button, classification, choice) => {
    const { fixture, active } = patrolFixture()
    const stop = active.obligations[0]
    stop.locationConfigured = false
    if (classification !== 'required') {
      stop.status = 'scheduled'
      stop.dueStartAt = '2999-01-01T00:30:00.000Z'
    }
    active.makeupObligations.push({ ...stop, id: crypto.randomUUID(), status: 'assigned', assignmentId: active.id,
      makeupAssignmentId: crypto.randomUUID(), reason: 'Review the limited access area', originalEmployeeName: 'Sample Guard',
      originalServiceDate: '09/07/2026' })
    renderOperations('/patrol/my-patrol', fixture)
    fireEvent.click(await screen.findByRole('button', { name: button }))
    const outcome = screen.getByRole('combobox', { name: 'Outcome' })
    expect(outcome).toBeRequired()
    expect(outcome).toHaveValue('')
    if (classification === 'extra') fireEvent.change(screen.getByLabelText(/Reason for extra hit/), { target: { value: 'Requested by Dispatch' } })
    fireEvent.change(screen.getByLabelText(/Patrol note/), { target: { value: 'Found restricted access at the south entrance.' } })
    fireEvent.change(document.querySelector<HTMLInputElement>('input[type="file"]')!, { target: { files: [photo('gate')] } })
    const submit = screen.getByRole('button', { name: 'Submit patrol hit' })
    fireEvent.click(submit)
    expect(screen.getByRole('alert')).toHaveTextContent('Choose the outcome for this checkpoint')
    expect(outcome).toHaveFocus()
    expect(dataMocks.savePatrolHit).not.toHaveBeenCalled()
    expect(dataMocks.uploadPatrolEvidence).not.toHaveBeenCalled()
    expect(screen.getByRole('region', { name: 'Visit media' })).toHaveTextContent('603.jpg')
    fireEvent.change(outcome, { target: { value: choice } })
    fireEvent.click(submit)
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(dataMocks.uploadPatrolEvidence).toHaveBeenCalledTimes(1)
    expect(dataMocks.savePatrolHit.mock.calls.map(([input]) => input)).toEqual([
      expect.objectContaining({ classification, outcome: choice, submit: false }),
      expect.objectContaining({ classification, outcome: choice, submit: true, hitId }),
    ])
  })
  it.each(['secure', 'unable_to_access', null] as const)('reopens the exact draft outcome without filling a missing choice (%s)', async outcome => {
    const { fixture, active } = patrolFixture()
    const stop = active.obligations[0]
    stop.locationConfigured = false
    active.hits.push({ id: hitId, classification: 'required', clientRecordedAt: opening, evidence: [], extraReason: null, locationLabel: stop.locationLabel,
      locationStatus: 'not_configured', note, obligationId: stop.id, outcome, status: 'draft', stopId: stop.stopId, submittedAt: null })
    renderOperations('/patrol/my-patrol', fixture)
    fireEvent.click(await screen.findByRole('button', { name: 'Complete hit' }))
    expect(screen.getByLabelText('Outcome')).toHaveValue(outcome ?? '')
    expect(screen.getByLabelText(/Patrol note/)).toHaveValue(note)
    if (!outcome) {
      fireEvent.click(screen.getByRole('button', { name: 'Submit patrol hit' }))
      expect(screen.getByLabelText('Outcome')).toHaveFocus()
    }
    expect(dataMocks.savePatrolHit).not.toHaveBeenCalled()
  })
  it.each(['break_start','clock_out','sign_out','wrong_shift','other_device'])('drops checkpoint coordinates when duty changes: %s', async change => {
    const {fixture,duty}=patrolFixture()
    const sample=vi.fn()
    vi.stubGlobal('navigator',{geolocation:{getCurrentPosition:sample}})
    renderOperations('/patrol/my-patrol',fixture)
    fireEvent.click(await screen.findByRole('button',{name:'Complete hit'}))
    fireEvent.click(screen.getByRole('button',{name:'Verify location'}))
    await waitFor(()=>expect(sample).toHaveBeenCalledTimes(1))
    if (change === 'sign_out') dataMocks.duty.mockRejectedValueOnce(new Error('Signed out'))
    else dataMocks.duty.mockResolvedValueOnce({...duty,lastEvent:{ ...duty.lastEvent,
      ...(change === 'wrong_shift' ? {shiftId:crypto.randomUUID()} : change === 'other_device' ? {id:crypto.randomUUID()} : {kind:change}),
    }})
    await act(async()=>sample.mock.calls[0][0]({coords:{latitude:10,longitude:20,accuracy:15},timestamp:Date.now()}))
    expect(await screen.findByText(/GPS or active duty could not be verified/)).toBeVisible()
    expect(screen.queryByText(/Single reading/)).toBeNull()
    expect(dataMocks.savePatrolHit).not.toHaveBeenCalled()
  })
  it('checks duty before requesting GPS and does not sample during a break', async () => {
    const {fixture,duty}=patrolFixture()
    dataMocks.duty.mockResolvedValue({...duty,lastEvent:{...duty.lastEvent,kind:'break_start'}})
    const sample=vi.fn()
    vi.stubGlobal('navigator',{geolocation:{getCurrentPosition:sample}})
    renderOperations('/patrol/my-patrol',fixture)
    fireEvent.click(await screen.findByRole('button',{name:'Complete hit'}))
    fireEvent.click(screen.getByRole('button',{name:'Verify location'}))
    expect(await screen.findByText(/GPS or active duty could not be verified/)).toBeVisible()
    expect(sample).not.toHaveBeenCalled()
  })
  it('checks the same duty event at capture, receipt and save without exposing coordinates', async () => {
    const {fixture}=patrolFixture()
    const sample=vi.fn((ok: PositionCallback) => ok({coords:{latitude:10.12345,longitude:20.12345,accuracy:15},timestamp:Date.now()} as GeolocationPosition))
    vi.stubGlobal('navigator',{geolocation:{getCurrentPosition:sample}})
    renderOperations('/patrol/my-patrol',fixture)
    fireEvent.click(await screen.findByRole('button',{name:'Complete hit'}))
    fireEvent.change(screen.getByLabelText('Outcome'), { target: { value: 'secure' } })
    fireEvent.change(screen.getByRole('textbox'),{target:{value:note}})
    fireEvent.click(screen.getByRole('button',{name:'Verify location'}))
    expect(await screen.findByText(/approximate accuracy 15 m/)).toBeVisible()
    expect(screen.queryByText(/10.12345|20.12345/)).toBeNull()
    fireEvent.click(screen.getByRole('button',{name:'Submit patrol hit'}))
    await waitFor(()=>expect(dataMocks.savePatrolHit).toHaveBeenCalledTimes(2))
    expect(dataMocks.duty).toHaveBeenCalledTimes(3)
    expect(dataMocks.savePatrolHit.mock.calls[0][0]).toMatchObject({latitude:10.12345,longitude:20.12345,accuracyMeters:15})
    expect(sample).toHaveBeenCalledTimes(1)
  })
  it('allows only server-confirmed late filing and refuses a newly claimed makeup before writing', async () => {
    const { fixture, stop } = windowFixture(opening)
    stop.status = 'missed'
    stop.lateFilingAllowed = true
    const claimed = structuredClone(fixture)
    claimed.assignments[0].obligations[0].lateFilingAllowed = false
    renderOperations('/patrol/my-patrol', fixture)
    fireEvent.click(await screen.findByRole('button', { name: 'Complete hit' }))
    enterObservation()
    dataMocks.getPatrolWorkspace.mockResolvedValueOnce(claimed)
    fireEvent.click(screen.getByRole('button', { name: 'Submit patrol hit' }))
    expect(await screen.findByText(/assigned stop changed/)).toBeVisible()
    expect(dataMocks.savePatrolHit).not.toHaveBeenCalled()
  })
  it('does not record waived, missed or closed obligations as performed', async () => {
    const {fixture,active}=patrolFixture()
    active.obligations[0].status='waived'
    active.obligations.push({...active.obligations[0],id:crypto.randomUUID(),status:'missed'})
    active.status='completed'
    renderOperations('/patrol/my-patrol',fixture)
    expect(await screen.findByText(/Waived · no visit/)).toBeVisible()
    expect(screen.getByText(/Missed · ask Operations/)).toBeVisible()
    expect(screen.queryByRole('button',{name:/Complete hit|Record extra hit/})).toBeNull()
    expect(dataMocks.savePatrolHit).not.toHaveBeenCalled()
  })
  it('focuses the first missing trimmed field and rechecks a stale stop before writing or uploading', async () => {
    const {fixture, active}=patrolFixture()
    active.obligations[0].requireEvidence=true
    renderOperations('/patrol/my-patrol',fixture)
    fireEvent.click(await screen.findByRole('button',{name:'Record extra hit'}))
    fireEvent.change(screen.getByLabelText('Outcome'), { target: { value: 'secure' } })
    const reason=screen.getByLabelText(/Reason for extra hit/)
    const finding=screen.getByLabelText(/Patrol note/)
    const submit=screen.getByRole('button',{name:'Submit patrol hit'})
    fireEvent.change(reason,{target:{value:'OK'}})
    fireEvent.change(finding,{target:{value:'OK'}})
    fireEvent.click(submit)
    expect(screen.getByRole('button',{name:'Verify location'})).toHaveFocus()
    expect(dataMocks.savePatrolHit).not.toHaveBeenCalled()
    fireEvent.change(reason,{target:{value:'Requested by Dispatch'}})
    fireEvent.change(finding,{target:{value:note}})
    fireEvent.click(screen.getByRole('button',{name:'Decline GPS'}))

    dataMocks.getPatrolWorkspace.mockResolvedValueOnce({...fixture,assignments:[{...active,routeVersionId:crypto.randomUUID()}]})
    fireEvent.click(submit)
    expect(await screen.findByText(/assignment changed or closed/)).toBeVisible()
    expect(dataMocks.savePatrolHit).not.toHaveBeenCalled()
    expect(dataMocks.uploadPatrolEvidence).not.toHaveBeenCalled()
  })
  it('requires explicit switch, retains edits on cancel and rejects the old stop’s late GPS callback', async () => {
    const {fixture,active}=patrolFixture()
    const next={...active.obligations[0],id:crypto.randomUUID(),stopId:crypto.randomUUID(),locationLabel:'Second stop',requireEvidence:true}
    active.obligations.push(next)
    const sample=vi.fn()
    vi.stubGlobal('navigator',{geolocation:{getCurrentPosition:sample}})
    renderOperations('/patrol/my-patrol',fixture)
    fireEvent.click(await screen.findByRole('button',{name:'Record extra hit'}))
    fireEvent.change(screen.getByLabelText('Outcome'), { target: { value: 'secure' } })
    fireEvent.change(screen.getByLabelText('Patrol stop'), { target: { value: next.stopId } })
    fireEvent.click(screen.getByRole('button',{name:'Keep this stop'}))
    expect(screen.getByLabelText('Outcome')).toHaveValue('secure')
    fireEvent.change(screen.getByLabelText(/Reason for extra hit/),{target:{value:'Dispatch requested this check'}})
    fireEvent.change(screen.getByLabelText(/Patrol note/),{target:{value:note}})
    fireEvent.change(document.querySelector<HTMLInputElement>('input[type="file"]')!,{target:{files:[photo('proof')]}})
    fireEvent.click(screen.getByRole('button',{name:'Verify location'}))
    await waitFor(()=>expect(sample).toHaveBeenCalledTimes(1))
    const select=screen.getByLabelText('Patrol stop')
    fireEvent.change(select,{target:{value:next.stopId}})
    fireEvent.click(screen.getByRole('button',{name:'Keep this stop'}))
    expect(screen.getByRole('region', { name: 'Visit media' })).toHaveTextContent('603.jpg')
    fireEvent.change(select,{target:{value:next.stopId}})
    fireEvent.click(screen.getByRole('button',{name:'Switch and clear entries'}))
    await act(async()=>sample.mock.calls[0][0]({coords:{latitude:1,longitude:2,accuracy:9},timestamp:Date.now()}))
    expect(screen.queryByText(/Single reading/)).toBeNull()
    expect(screen.queryByText('603.jpg')).toBeNull()
    expect(screen.getByLabelText('Outcome')).toHaveValue('')
    expect(screen.getByLabelText(/Patrol note/)).toHaveValue('')
    expect(screen.getByLabelText(/Reason for extra hit/)).toHaveValue('')
    expect(screen.getByText('Add required evidence')).toBeVisible()
    expect(dataMocks.savePatrolHit).not.toHaveBeenCalled()
  })
  it('submits an unknown-length video without blocking the guard while server flags missing verified proof', async () => {
    const video = new File(['fixture'], 'walkthrough.mp4', { type: 'video/mp4' })
    dataMocks.uploadPatrolEvidence.mockImplementationOnce(async (_id, _file, progress) => {
      progress(100)
      return 'supplemental'
    })
    const { active } = await open(true, [video])
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(dataMocks.uploadPatrolEvidence).toHaveBeenCalledExactlyOnceWith(hitId, video, expect.any(Function))
    expect(dataMocks.savePatrolHit).toHaveBeenCalledTimes(2)
    expect(dataMocks.savePatrolHit.mock.calls[0][0]).toMatchObject({ submit: false, obligationId: active.obligations[0].id })
    expect(dataMocks.savePatrolHit.mock.calls[1][0]).toMatchObject({ submit: true, hitId, obligationId: active.obligations[0].id })
  })

  it('accepts a verified photo beside a supplemental video for the same required checkpoint', async () => {
    dataMocks.uploadPatrolEvidence.mockResolvedValueOnce('supplemental').mockResolvedValueOnce(undefined)
    const { active } = await open(true, [new File(['fixture'], 'walkthrough.mp4', { type: 'video/mp4' }), photo('proof')])
    await waitFor(() => expect(dataMocks.savePatrolHit).toHaveBeenCalledTimes(2))
    expect(dataMocks.uploadPatrolEvidence).toHaveBeenCalledTimes(2)
    expect(dataMocks.savePatrolHit.mock.calls[1][0]).toMatchObject({ submit: true, hitId, obligationId: active.obligations[0].id })
  })

  it.each(['manual', 'online', 'timer'])('retains explicit draft intent after a %s retry with all fields complete', async retry => {
    dataMocks.uploadPatrolEvidence.mockRejectedValueOnce(new TypeError('Failed to fetch')).mockResolvedValueOnce(undefined)
    const { user } = await open(false, [photo('capture')], 'draft')
    const button = await screen.findByRole('button', { name: 'Retry saving draft' })
    expect(screen.queryByRole('button', { name: 'Complete without pending files' })).toBeNull()
    if (retry === 'manual') await user.click(button)
    else if (retry === 'online') fireEvent(window, new Event('online'))
    await screen.findByText('Draft saved. No completion credit recorded.', {}, { timeout: 3200 })
    expect(dataMocks.uploadPatrolEvidence).toHaveBeenCalledTimes(2)
    expect(dataMocks.savePatrolHit.mock.calls.map(([input]) => [input.hitId, input.submit]))
      .toEqual([[null, false], [hitId, false]])
    expect(screen.getByRole('dialog')).toBeVisible()
  })

  it('backs off without online events, keeping the exact draft key and never filing', async () => {
    const { fixture } = windowFixture(opening)
    dataMocks.savePatrolHit.mockRejectedValueOnce(new TypeError('Load failed'))
      .mockRejectedValueOnce(new Error('Gateway timeout'))
    renderOperations('/patrol/my-patrol', fixture)
    fireEvent.click(await screen.findByRole('button', { name: 'Complete hit' }))
    enterObservation()
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    try {
      fireEvent.click(screen.getByRole('button', { name: 'Save checkpoint draft' }))
      const tick = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms) })
      await tick(100)
      expect(screen.getByText(/draft will retry automatically/)).toBeVisible()
      await tick(1300)
      expect(dataMocks.savePatrolHit).toHaveBeenCalledTimes(1)
      await tick(250)
      expect(dataMocks.savePatrolHit).toHaveBeenCalledTimes(2)
      await tick(3200)
      expect(dataMocks.savePatrolHit).toHaveBeenCalledTimes(2)
      await tick(400)
      await tick(20)
      expect(dataMocks.savePatrolHit).toHaveBeenCalledTimes(3)
      const calls = dataMocks.savePatrolHit.mock.calls.map(([input]) => input)
      expect(calls).toEqual([calls[0], calls[0], calls[0]])
      expect(calls[0].submit).toBe(false)
    } finally { vi.useRealTimers() }
  })

  it('recovers proof on a signal dip without a new automatic final submission', async () => {
    dataMocks.uploadPatrolEvidence.mockRejectedValueOnce(new Error('Evidence transfer was interrupted.'))
      .mockImplementationOnce(async () => {
        fireEvent(window, new Event('online'))
        throw new TypeError('Load failed')
      })
    await open(true, [photo('original')])
    await screen.findByText(/Draft recovered/, {}, { timeout: 3200 })
    expect(dataMocks.savePatrolHit.mock.calls.map(([input]) => input.submit)).toEqual([false, false, false])
    expect(dataMocks.uploadPatrolEvidence).toHaveBeenCalledTimes(3)
    expect(screen.getByRole('button', { name: 'Submit patrol hit' })).toBeEnabled()
  })

  it('bounds draft attempts and stops immediately on a permission denial', async () => {
    const { fixture } = windowFixture(opening)
    dataMocks.savePatrolHit.mockRejectedValue(new Error('offline'))
    renderOperations('/patrol/my-patrol', fixture)
    fireEvent.click(await screen.findByRole('button', { name: 'Complete hit' }))
    enterObservation()
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    try {
      fireEvent.click(screen.getByRole('button', { name: 'Save checkpoint draft' }))
      const tick = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms) })
      for (const ms of [50, 1550, 3550, 8050, 15050, 30050, 60000]) await tick(ms)
      fireEvent(window, new Event('online'))
      await tick(100)
      expect(dataMocks.savePatrolHit).toHaveBeenCalledTimes(6)
      dataMocks.savePatrolHit.mockRejectedValueOnce(Object.assign(new Error('Network access denied'), { status: 403 }))
      fireEvent.click(screen.getByRole('button', { name: 'Retry saving draft' }))
      await tick(100)
      fireEvent(window, new Event('online'))
      await tick(60000)
      expect(dataMocks.savePatrolHit).toHaveBeenCalledTimes(7)
    } finally { vi.useRealTimers() }
  })

  it('rejects an automatic retry after another officer takes over a draft', async () => {
    dataMocks.uploadPatrolEvidence.mockRejectedValueOnce(new TypeError('Failed to fetch'))
    const { active } = await open(true, [photo('original')], 'draft')
    active.hits[0].officerFiled = false
    fireEvent(window, new Event('online'))
    await screen.findByText(/This checkpoint draft changed/)
    expect(dataMocks.savePatrolHit).toHaveBeenCalledTimes(1)
    expect(dataMocks.uploadPatrolEvidence).toHaveBeenCalledTimes(1)
  })

  it.each(['required', 'makeup', 'extra'] as const)('accepts a later photo on the same %s draft after supplemental-only video', async kind => {
    const { fixture, active, stop } = windowFixture(opening)
    stop.requireEvidence = true
    if (kind === 'makeup') active.makeupObligations.push({
      ...stop, id: crypto.randomUUID(), makeupAssignmentId: crypto.randomUUID(), assignmentId: active.id,
      originalServiceDate: '09/06/2026', originalEmployeeName: 'Fixture Guard', reason: 'Follow up', status: 'assigned',
    })
    dataMocks.uploadPatrolEvidence.mockResolvedValueOnce('supplemental').mockResolvedValueOnce(undefined)
    renderOperations('/patrol/my-patrol', fixture)
    const label = kind === 'extra' ? 'Record extra hit' : kind === 'makeup' ? 'Complete makeup' : 'Complete hit'
    fireEvent.click(await screen.findByRole('button', { name: label }))
    enterObservation()
    if (kind === 'extra') fireEvent.change(screen.getByLabelText(/Reason for extra hit/), { target: { value: 'Requested by Dispatch' } })
    const input = document.querySelector<HTMLInputElement>('input[type="file"]')!
    fireEvent.change(input, { target: { files: [new File(['fixture'], 'clip.mov', { type: 'video/quicktime' })] } })
    fireEvent.click(screen.getByRole('button', { name: 'Save checkpoint draft' }))
    await screen.findByText('Draft saved. No completion credit recorded.')
    expect(screen.getByText(/Add a photo or a video with a readable length/)).toBeVisible()
    expect(dataMocks.savePatrolHit).toHaveBeenCalledTimes(1)
    fireEvent.change(input, { target: { files: [photo('receipt')] } })
    expect(screen.queryByText(/Add a photo or a video with a readable length/)).toBeNull()
    expect(screen.getByText(/Video saved as supporting evidence/)).toBeVisible()
    fireEvent.click(screen.getByRole('button', { name: 'Submit patrol hit' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(dataMocks.uploadPatrolEvidence).toHaveBeenCalledTimes(2)
    expect(dataMocks.savePatrolHit.mock.calls.map(([input]) => [input.hitId, input.submit, input.classification]))
      .toEqual([[null, false, kind], [hitId, false, kind], [hitId, true, kind]])
  })

  it('keeps one draft, time and first receipt on reconnect with same-name photos', async () => {
    dataMocks.uploadPatrolEvidence.mockImplementationOnce(async (_id, _file, progress) => progress(100))
      .mockRejectedValueOnce(new TypeError('Failed to fetch')).mockResolvedValueOnce(undefined)
    await open(true, [photo('A'), photo('B')])
    expect(await screen.findByText(/Draft saved. 603.jpg pending/)).toBeVisible()
    expect(screen.getByText('Submit without pending files')).toBeInTheDocument()
    expect(dataMocks.savePatrolHit).toHaveBeenCalledTimes(1)
    fireEvent(window, new Event('online'))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    const calls = dataMocks.savePatrolHit.mock.calls.map(([input]) => input)
    expect(calls.map(input => input.submit)).toEqual([false, false, true])
    expect(calls[2]).toMatchObject({ hitId, note })
    expect(new Set(calls.map(input => input.idempotencyKey)).size).toBe(1)
    expect(new Set(calls.map(input => input.clientRecordedAt)).size).toBe(1)
    expect(dataMocks.uploadPatrolEvidence).toHaveBeenCalledTimes(3)
  })

  it('keeps the first observation for this extra visit, never the previous stop, stop selection or later submission', async () => {
    const { fixture, active, stop, clock } = windowFixture(oneMinuteEarly)
    const next = { ...stop, id: crypto.randomUUID(), stopId: crypto.randomUUID(), locationLabel: 'Second stop', requireEvidence: false }
    active.obligations.push(next)
    renderOperations('/patrol/my-patrol', fixture)
    fireEvent.click(await screen.findByRole('button', { name: 'Record extra hit' }))
    fireEvent.change(screen.getByLabelText('Outcome'), { target: { value: 'secure' } })
    expect(screen.getByText(/Original observation:/)).toBeVisible()
    fireEvent.change(screen.getByLabelText('Patrol stop'), { target: { value: next.stopId } })
    fireEvent.click(screen.getByRole('button', { name: 'Switch and clear entries' }))
    expect(screen.queryByText(/Original observation:/)).toBeNull()
    clock.mockReturnValue(Date.parse(opening))
    enterObservation()
    clock.mockReturnValue(Date.parse(opening) + 60_000)
    fireEvent.change(screen.getByLabelText(/Reason for extra hit/), { target: { value: 'Dispatch requested this visit' } })
    fireEvent.click(screen.getByRole('button', { name: 'Submit patrol hit' }))
    await waitFor(() => expect(dataMocks.savePatrolHit).toHaveBeenCalledTimes(2))
    for (const [input] of dataMocks.savePatrolHit.mock.calls) {
      expect(input).toMatchObject({ classification: 'extra', stopId: next.stopId, obligationId: null, clientRecordedAt: opening })
    }
  })

  it.each(['requirementId', 'hitNumber', 'endsAt'] as const)(
    'rejects a changed assigned %s even when the stop and obligation ids are unchanged', async field => {
      const { fixture, active, stop } = windowFixture(opening)
      stop.requireEvidence = false
      renderOperations('/patrol/my-patrol', fixture)
      fireEvent.click(await screen.findByRole('button', { name: 'Complete hit' }))
      enterObservation()
      const revised = structuredClone(active)
      if (field === 'endsAt') revised.endsAt = opening
      else if (field === 'hitNumber') revised.obligations[0].hitNumber++
      else revised.obligations[0].requirementId = crypto.randomUUID()
      dataMocks.getPatrolWorkspace.mockResolvedValueOnce({ ...fixture, assignments: [revised] })
      fireEvent.click(screen.getByRole('button', { name: 'Submit patrol hit' }))
      expect(await screen.findByText(/assignment changed or closed|assigned stop changed/)).toBeVisible()
      expect(dataMocks.savePatrolHit).not.toHaveBeenCalled()
      expect(dataMocks.uploadPatrolEvidence).not.toHaveBeenCalled()
    },
  )

  function visibility(state: DocumentVisibilityState) {
    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue(state)
    fireEvent(document, new Event('visibilitychange'))
  }

  it('saves a short note and reason with a gentle warning, without inventing a GPS refusal', async () => {
    const { fixture, stop } = windowFixture(opening)
    stop.requireEvidence = false
    renderOperations('/patrol/my-patrol', fixture)
    fireEvent.click(await screen.findByRole('button', { name: 'Record extra hit' }))
    fireEvent.change(screen.getByLabelText('Outcome'), { target: { value: 'secure' } })
    fireEvent.change(screen.getByLabelText(/Reason for extra hit/), { target: { value: 'Go' } })
    fireEvent.change(screen.getByLabelText(/Patrol note/), { target: { value: 'TEST ONLY Jan1 visit 1 corrected' } })
    expect(screen.getByText(/Short notes save/)).toBeVisible()
    expect(screen.getByRole('button', { name: 'Submit patrol hit' })).toBeEnabled()
    fireEvent.change(screen.getByLabelText(/Patrol note/), { target: { value: 'OK' } })
    expect(screen.getByText(/Short reasons save/)).toBeVisible()
    expect(screen.getByText(/Short notes save/)).toBeVisible()
    expect(screen.getByText('Location verification not configured')).toBeVisible()
    expect(screen.queryByText(/supervisor review|without completion credit/)).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Submit patrol hit' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(dataMocks.savePatrolHit).toHaveBeenLastCalledWith(expect.objectContaining({
      classification: 'extra', extraReason: 'Go', note: 'OK', locationStatus: 'not_configured', submit: true,
    }))
  })

  it.each(['preflight','draft','final'] as const)('resumes the exact %s network interruption on reconnect', async phase => {
    const { fixture, active, stop } = windowFixture(opening)
    stop.requireEvidence = false
    const offline = new TypeError('Failed to fetch')
    if (phase === 'preflight') dataMocks.getPatrolWorkspace.mockRejectedValueOnce(offline)
    if (phase === 'final') dataMocks.savePatrolHit.mockResolvedValueOnce(hitId)
    if (phase !== 'preflight') dataMocks.savePatrolHit.mockRejectedValueOnce(offline)
    renderOperations('/patrol/my-patrol', fixture)
    fireEvent.click(await screen.findByRole('button', { name: 'Complete hit' }))
    enterObservation()
    const intent = phase === 'final' ? 'Submit patrol hit' : 'Save checkpoint draft'
    fireEvent.click(screen.getByRole('button', { name: intent }))
    await screen.findByText(/Connection interrupted/)
    expect(screen.getByLabelText(/Patrol note/)).toBeEnabled()
    if (phase === 'final') active.hits.push({ id: hitId, classification: 'required', evidence: [], extraReason: null,
      locationLabel: stop.locationLabel, locationStatus: 'not_configured', note, obligationId: stop.id,
      outcome: 'secure', status: 'draft', stopId: stop.stopId, submittedAt: null })
    fireEvent(window, new Event('online'))
    if (phase === 'final') await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    else await screen.findByText('Draft saved. No completion credit recorded.')
    const calls = dataMocks.savePatrolHit.mock.calls.map(([input]) => input)
    expect(calls.map(input => input.submit)).toEqual(phase === 'final' ? [false,true,true] : phase === 'draft' ? [false,false] : [false])
    expect(new Set(calls.map(input => input.idempotencyKey)).size).toBe(1)
  })

  it('counts teammate filing once, keeps the personal draft and leaves disputed work open', async () => {
    const { fixture, active, stop } = windowFixture(opening)
    active.sharedPatrolId = crypto.randomUUID()
    stop.sharedFiled = true
    active.obligations.push({ ...stop, id: crypto.randomUUID(), requirementId: crypto.randomUUID(), sharedDisputed: true })
    reflectDraft(active)
    renderOperations('/patrol/my-patrol', fixture)
    expect(await screen.findByText('50%')).toBeVisible()
    expect(screen.getByText(/Shared visit filed. Credit pending/)).toBeVisible()
    expect(screen.getByText(/Shared visit disputed/)).toBeVisible()
    expect(screen.getByText('Saved draft · not submitted')).toBeVisible()
    expect(screen.getAllByRole('button', { name: /Complete hit|Resume draft/ }).length).toBeGreaterThan(0)
    expect(dataMocks.getPatrolVisitReceipts).not.toHaveBeenCalled()
  })

  it('excludes non-officer hits from progress, drafts and the personal signature panel', async () => {
    const { fixture, active, stop } = windowFixture(opening)
    const other = { officerFiled: false, classification: 'required', extraReason: null, locationLabel: stop.locationLabel,
      locationStatus: 'not_configured', note: 'Manager observation', obligationId: stop.id,
      outcome: 'secure', stopId: stop.stopId } as const
    active.hits.push({ ...other, id: hitId, evidence: [], status: 'submitted', submittedAt: opening },
      { ...other, id: crypto.randomUUID(), evidence: [], status: 'draft', submittedAt: null })
    renderOperations('/patrol/my-patrol', fixture)
    expect(await screen.findByText('0%')).toBeVisible()
    expect(screen.queryByRole('region', { name: 'Visit signatures' })).toBeNull()
    expect(dataMocks.getPatrolVisitReceipts).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Complete hit' }))
    expect(screen.getByLabelText(/Patrol note/)).toHaveValue('')
  })

  it('signs with the server name, refreshes receipts, then submits only the new visit after a remount', async () => {
    const { fixture, active, stop } = windowFixture(opening)
    const another = crypto.randomUUID()
    const visit = { id: hitId, classification: 'required', evidence: [], extraReason: null, locationLabel: stop.locationLabel,
      locationStatus: 'not_configured', note, obligationId: stop.id, outcome: 'secure', status: 'submitted',
      stopId: stop.stopId, submittedAt: opening } as const
    active.hits.push({ ...visit, evidence: [] })
    const signed = new Set<string>()
    const reports: Array<{ reportNumber: string; submittedAt: string; status: string; hitIds: string[] }> = []
    dataMocks.getPatrolVisitReceipts.mockImplementation(async () => ({
      officerName: 'Preferred Officer', reports: [...reports],
      visits: active.hits.map(hit => ({ hitId: hit.id, signedAt: signed.has(hit.id) ? opening : null })),
    }))
    dataMocks.signPatrolVisit.mockImplementation(async id => { signed.add(id) })
    dataMocks.submitPatrolAssignment.mockImplementation(async (_id, hitIds) => {
      const report = { reportNumber: reports.length ? 'PAT-1-S1' : 'PAT-1', submittedAt: opening, status: 'in_review', hitIds }
      reports.push(report)
      return report
    })
    for (const supplement of [false, true]) {
      if (supplement) active.hits.push({ ...visit, id: another, evidence: [] })
      const view = renderOperations('/patrol/my-patrol', fixture)
      const name = await screen.findByLabelText(/Type your name exactly as shown: Preferred Officer/)
      const sign = screen.getByRole('button', { name: 'Sign this visit' })
      fireEvent.change(name, { target: { value: active.employeeName } })
      expect(sign).toBeDisabled()
      fireEvent.change(name, { target: { value: 'Preferred Officer' } })
      fireEvent.click(sign)
      const submit = screen.getByRole('button', { name: supplement ? 'Submit patrol supplement' : 'Submit patrol for review' })
      await waitFor(() => expect(submit).toBeEnabled())
      fireEvent.click(submit)
      await screen.findByText(supplement ? 'Patrol submitted for review as PAT-1-S1.' : 'Patrol submitted for review as PAT-1.')
      await waitFor(() => expect(screen.queryByRole('button', { name: /Submit patrol/ })).toBeNull())
      view.unmount()
    }
    expect(reports.map(report => report.hitIds)).toEqual([[hitId], [another]])
  })

  it('defers a hidden reconnect until the first online foreground and submits just one unchanged visit', async () => {
    dataMocks.uploadPatrolEvidence.mockRejectedValueOnce(new TypeError('Failed to fetch')).mockResolvedValueOnce(undefined)
    await open(true, [photo('original')])
    await screen.findByText(/Draft saved. 603.jpg pending/)
    visibility('hidden')
    visibility('visible')
    visibility('hidden')
    fireEvent(window, new Event('online'))
    fireEvent(window, new Event('online'))
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false)
    visibility('visible')
    expect(dataMocks.savePatrolHit).toHaveBeenCalledTimes(1)
    visibility('hidden')
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true)
    fireEvent(window, new Event('online'))
    visibility('visible')
    visibility('visible')
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    const writes = dataMocks.savePatrolHit.mock.calls.map(([input]) => input)
    expect(writes.map(input => input.submit)).toEqual([false, false, true])
    expect(writes[2]).toMatchObject({ ...writes[0], submit: true, hitId })
    expect(dataMocks.uploadPatrolEvidence).toHaveBeenCalledTimes(2)
    expect(dataMocks.uploadPatrolEvidence.mock.calls[1][1]).toBe(dataMocks.uploadPatrolEvidence.mock.calls[0][1])
  })

  it.each(['edit', 'replace photo', 'cancel', 'leave', 'pagehide'])('discards an interrupted retry on %s before foregrounding', async action => {
    dataMocks.uploadPatrolEvidence.mockRejectedValueOnce(new TypeError('Failed to fetch'))
    const { view } = await open(true, [photo('original')])
    await screen.findByText(/Draft saved. 603.jpg pending/)
    visibility('hidden')
    fireEvent(window, new Event('online'))
    if (action === 'edit') fireEvent.change(screen.getByRole('textbox'), { target: { value: 'Revised patrol entry after interruption.' } })
    if (action === 'replace photo') fireEvent.change(document.querySelector<HTMLInputElement>('input[name=proof]')!, { target: { files: [photo('replacement')] } })
    if (action === 'cancel') fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    if (action === 'leave') view.unmount()
    if (action === 'pagehide') fireEvent(window, new Event('pagehide'))
    await act(async () => {
      visibility('visible')
      fireEvent(window, new Event('online'))
    })
    expect(dataMocks.uploadPatrolEvidence).toHaveBeenCalledTimes(1)
    expect(dataMocks.savePatrolHit).toHaveBeenCalledTimes(1)
  })

  it('does not resume on a tab change alone and checks for a closed stop after reconnection', async () => {
    dataMocks.uploadPatrolEvidence.mockRejectedValueOnce(new TypeError('Failed to fetch'))
    const { active } = await open(true, [photo('original')])
    await screen.findByText(/Draft saved. 603.jpg pending/)
    await act(async () => {
      visibility('hidden')
      visibility('visible')
    })
    expect(dataMocks.savePatrolHit).toHaveBeenCalledTimes(1)
    visibility('hidden')
    fireEvent(window, new Event('online'))
    active.obligations[0].completedHitId = crypto.randomUUID()
    visibility('visible')
    expect(await screen.findByText(/assigned stop changed or is no longer available/i)).toBeVisible()
    expect(dataMocks.uploadPatrolEvidence).toHaveBeenCalledTimes(1)
    expect(dataMocks.savePatrolHit).toHaveBeenCalledTimes(1)
  })

  it('does not automatically credit a hit after the officer leaves during the resumed upload', async () => {
    let finish!: () => void
    const transfer = new Promise<void>(resolve => { finish = resolve })
    dataMocks.uploadPatrolEvidence.mockRejectedValueOnce(new TypeError('Failed to fetch')).mockReturnValueOnce(transfer)
    const { view } = await open(true, [photo('original')])
    await screen.findByText(/Draft saved. 603.jpg pending/)
    fireEvent(window, new Event('online'))
    await waitFor(() => expect(dataMocks.uploadPatrolEvidence).toHaveBeenCalledTimes(2))
    view.unmount()
    await act(async () => { finish(); await transfer })
    expect(dataMocks.savePatrolHit.mock.calls.map(([input]) => input.submit)).toEqual([false, false])
  })

  it('does not automatically retry a policy rejection and permits an explicit optional skip', async () => {
    dataMocks.uploadPatrolEvidence.mockRejectedValue(new Error('This stop does not allow photos.'))
    const { user } = await open(false, [photo('file')])
    expect(await screen.findByText(/This stop does not allow photos/)).toBeVisible()
    fireEvent(window, new Event('online'))
    await user.click(screen.getByRole('button', { name: 'Complete without pending files' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(dataMocks.uploadPatrolEvidence).toHaveBeenCalledTimes(1)
    expect(dataMocks.savePatrolHit.mock.calls.map(([input]) => input.submit)).toEqual([false, false, true])
  })

  it.each([false, true])('retries only the final write after a lost response, refusing a mismatched stop (%s)', async changed => {
    dataMocks.savePatrolHit.mockResolvedValueOnce(hitId).mockRejectedValueOnce(new TypeError('network'))
    const { user, active } = await open(true, [photo('original')])
    await screen.findByText(/Completion not confirmed/)
    const stop = active.obligations[0]
    active.hits.push({ id: hitId, classification: 'required', evidence: [], extraReason: null, locationLabel: stop.locationLabel,
      locationStatus: 'not_configured', note, obligationId: stop.id, outcome: 'secure', status: 'draft',
      stopId: changed ? crypto.randomUUID() : stop.stopId, submittedAt: null })
    await user.click(screen.getByRole('button', { name: 'Check and retry' }))
    if (changed) {
      await screen.findByText(/previous submission could not be confirmed/)
      expect(dataMocks.savePatrolHit).toHaveBeenCalledTimes(2)
    } else {
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
      const calls = dataMocks.savePatrolHit.mock.calls.map(([input]) => input)
      expect(calls.map(input => input.submit)).toEqual([false, true, true])
      expect(calls[2]).toEqual(calls[1])
    }
    expect(dataMocks.uploadPatrolEvidence).toHaveBeenCalledTimes(1)
  })

  it('reads back the exact submitted visit after a dropped response without submitting twice', async () => {
    dataMocks.savePatrolHit.mockResolvedValueOnce(hitId).mockRejectedValueOnce(new TypeError('network'))
    const { user, active } = await open(false, [])
    expect(await screen.findByText(/Completion not confirmed/)).toBeVisible()
    active.obligations[0].status = 'scheduled'
    active.obligations[0].dueStartAt = '2999-01-01T00:30:00.000Z'
    active.hits.push({ id: hitId, classification: 'required', evidence: [], extraReason: null, locationLabel: 'Tamarac', locationStatus: 'not_configured',
      note, obligationId: active.obligations[0].id, outcome: 'secure', status: 'submitted', stopId: active.obligations[0].stopId, submittedAt: new Date().toISOString() })
    await user.click(screen.getByRole('button', { name: 'Check and retry' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(dataMocks.savePatrolHit).toHaveBeenCalledTimes(2)
  })
  it('keeps the saved draft and explains a definitive server window rejection without retrying completion', async () => {
    const { fixture } = windowFixture(opening)
    dataMocks.savePatrolHit.mockResolvedValueOnce(hitId).mockRejectedValueOnce(new PatrolWindowError('The required checkpoint is not open yet.'))
    renderOperations('/patrol/my-patrol', fixture)
    fireEvent.click(await screen.findByRole('button', { name: 'Complete hit' }))
    enterObservation()
    fireEvent.click(screen.getByRole('button', { name: 'Submit patrol hit' }))
    await screen.findByText('Draft saved. No completion credit recorded.')
    expect(screen.getByRole('dialog')).toHaveTextContent('The required checkpoint is not open yet.')
    expect(screen.getByRole('dialog')).toHaveTextContent('repeat the visit at or after opening')
    expect(screen.queryByRole('button', { name: 'Check and retry' })).toBeNull()
    fireEvent.change(screen.getByLabelText(/Patrol note/), { target: { value: note + ' on arrival.' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save checkpoint draft' }))
    await screen.findByText('Draft saved. No completion credit recorded.')
    expect(dataMocks.savePatrolHit.mock.calls.map(([input]) => input.submit)).toEqual([false, true, false])
  })
})

describe('Patrol Activity report access', () => {
  it('finds a PAT across assignment pages only in the selected register', async () => {
    const value = workspace()
    dataMocks.getPatrolWorkspace.mockResolvedValue(value)
    const number = 'PAT-20261231-4'
    const { queryClient } = renderOperations('/patrol/operations', value)
    dataMocks.findPatrolSubmissions.mockImplementation(async (_term, training) => training ? [{
      assignmentId: value.assignments[0].id, serviceDate: '2027-01-01', routeName: 'Overnight training',
      employeeName: 'Test officer', reports: [{ reportNumber: number, visitCount: 4 }], completed: 4, required: 4,
    }] : [])
    await act(async () => { queryClient.setQueryData(['session-context'], { employeeId: value.actor.employeeId, permissions: ['patrol.manage'] }) })
    fireEvent.change(await screen.findByRole('searchbox', { name: 'Search Patrol' }), { target: { value: number } })
    expect(await screen.findByText('No matching submissions in this register.')).toBeVisible()
    fireEvent.change(screen.getByLabelText('Search register'), { target: { value: 'training' } })
    expect(await screen.findByText(number)).toBeVisible()
    expect(await screen.findByText('4/4 required hits credited')).toBeVisible()
    expect(dataMocks.findPatrolSubmissions).toHaveBeenCalledWith(number.toLowerCase(), true)
  })
  it('keeps self-service patrol available without advertising an unauthorized report', async () => {
    const value = workspace(false)
    const { queryClient } = renderOperations('/patrol', value)
    const employeeId = value.actor.employeeId
    const setAccess = (id: string, permissions: string[]) => act(async () => {
      queryClient.setQueryData(['session-context'], { employeeId: id, permissions })
    })
    expect(await screen.findByRole('button', { name: 'Open My Patrol' })).toBeEnabled()
    expect(screen.queryByRole('link', { name: 'Open report' })).not.toBeInTheDocument()
    await setAccess(employeeId, ['patrol.self.view'])
    expect(screen.queryByText('Patrol Activity report')).not.toBeInTheDocument()
    await setAccess(employeeId, ['patrol.reports.view'])
    expect(await screen.findByRole('link', { name: 'Open report' })).toHaveAttribute('href', '/reports/patrolActivity')
    await setAccess(employeeId, ['reports.view', 'patrol.operations.view'])
    await waitFor(() => expect(screen.queryByRole('link', { name: 'Open report' })).not.toBeInTheDocument())
    await setAccess(employeeId, ['patrol.manage'])
    expect(await screen.findByRole('link', { name: 'Open report' })).toBeVisible()
    await setAccess(crypto.randomUUID(), ['patrol.manage'])
    await waitFor(() => expect(screen.queryByRole('link', { name: 'Open report' })).not.toBeInTheDocument())
  })
})

describe('Patrol schedule connection review', () => {
  function reviewWorkspace(removed = false) {
    const value = workspace(true)
    const candidate = value.scheduleCandidates[0]
    value.continuityIssues = [{
      id: crypto.randomUUID(), assignmentId: crypto.randomUUID(), sourceShiftId: crypto.randomUUID(),
      targetShiftId: removed ? null : candidate.shiftId, scheduleId: crypto.randomUUID(),
      employeeId: candidate.employeeId, employeeName: candidate.employeeName, routeId: value.routes[0].id,
      routeName: value.routes[0].name, reason: removed ? 'shift_removed' : 'shift_changed', createdAt: '2026-11-18T13:00:00Z',
    }]
    return value
  }

  beforeEach(() => {
    vi.clearAllMocks()
    dataMocks.reconcilePatrolScheduleConnection.mockReset()
    HTMLDialogElement.prototype.showModal = function () { this.setAttribute('open', '') }
    HTMLDialogElement.prototype.close = function () { this.removeAttribute('open') }
  })

  it('pages every flagged assignment independently and opens the exact last item without linking', async () => {
    const value = reviewWorkspace()
    const issue = value.continuityIssues![0]
    value.continuityIssues = Array.from({ length: 101 }, (_, index) => ({
      ...issue, id: crypto.randomUUID(), assignmentId: crypto.randomUUID(), employeeName: 'Review #' + (index + 1),
    }))
    const { queryClient } = renderOperations('/patrol/operations', value)
    const list = within(await screen.findByRole('region', { name: 'Patrol connections needing review' }))
    expect(list.getByText('Page 1 of 11')).toBeVisible()
    expect(list.getAllByRole('article')).toHaveLength(10)
    for (let n = 0; n < 10; n++) fireEvent.click(list.getByRole('button', { name: 'Next' }))
    expect(list.getByText('Page 11 of 11')).toBeVisible()
    expect(list.getByRole('button', { name: 'Next' })).toBeDisabled()
    expect(list.getAllByRole('article')).toHaveLength(1)
    fireEvent.click(list.getByRole('button', { name: 'Review connection' }))
    expect(within(screen.getByRole('dialog')).getByText(/Review #101/)).toBeVisible()
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Cancel' }))
    await act(async () => { queryClient.setQueryData(['patrol-workspace'], { ...value, continuityIssues: [issue] }) })
    expect(await list.findByText(/Employee A · Sample Route/)).toBeVisible()
    expect(list.queryByRole('button', { name: 'Next' })).toBeNull()
    expect(dataMocks.reconcilePatrolScheduleConnection).not.toHaveBeenCalled()
  })

  it.each(['published shift started', 'completed source', 'started removed shift'])('shows retained history without a replacement action: %s', async mode => {
    const value = reviewWorkspace(mode === 'started removed shift')
    value.serverTimestamp = '2027-01-01T13:00:00Z'
    if (mode === 'published shift started') value.scheduleCandidates[0].startsAt = value.serverTimestamp
    else value.continuityIssues![0].assignmentId = value.assignments[mode === 'completed source' ? 1 : 0].id
    renderOperations('/patrol/operations', value)
    const list = within(await screen.findByRole('region', { name: 'Patrol connections needing review' }))
    expect(list.getByText(/Retained history · Read only/)).toBeVisible()
    expect(list.queryByRole('button', { name: 'Review connection' })).toBeNull()
    expect(dataMocks.reconcilePatrolScheduleConnection).not.toHaveBeenCalled()
  })

  it('reviews and explicitly confirms the exact current employee without automatically linking on open', async () => {
    const value = reviewWorkspace()
    const issue = value.continuityIssues![0]
    dataMocks.getPatrolWorkspace.mockResolvedValue(value)
    dataMocks.reconcilePatrolScheduleConnection.mockImplementation(async () => {
      dataMocks.getPatrolWorkspace.mockResolvedValue({ ...value, continuityIssues: [] })
      return { status: 'reconnected', assignmentId: crypto.randomUUID() }
    })
    const user = userEvent.setup()
    renderOperations()
    await user.click(await screen.findByRole('button', { name: 'Review connection' }))
    expect(dataMocks.reconcilePatrolScheduleConnection).not.toHaveBeenCalled()
    expect(screen.getByLabelText('Scheduled employee')).toHaveValue(issue.employeeId)
    await user.type(screen.getByLabelText('Review reason'), 'Confirmed the changed shift and route.')
    await user.click(screen.getByRole('button', { name: 'Confirm patrol reconnection' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(dataMocks.reconcilePatrolScheduleConnection).toHaveBeenCalledExactlyOnceWith(issue.id, issue.employeeId, 'Confirmed the changed shift and route.')
    expect(dataMocks.linkPatrolRouteShift).not.toHaveBeenCalled()
  })

  it('retains the review reason after rejection and does not falsely show success', async () => {
    const value = reviewWorkspace()
    dataMocks.getPatrolWorkspace.mockResolvedValue(value)
    dataMocks.reconcilePatrolScheduleConnection.mockRejectedValue(new Error('Existing report protects this patrol work.'))
    const user = userEvent.setup()
    renderOperations()
    await user.click(await screen.findByRole('button', { name: 'Review connection' }))
    await user.type(screen.getByLabelText('Review reason'), 'Review the revised shift.')
    await user.click(screen.getByRole('button', { name: 'Confirm patrol reconnection' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Existing report protects this patrol work.')
    expect(screen.getByLabelText('Review reason')).toHaveValue('Review the revised shift.')
    expect(screen.getByRole('dialog')).toBeInTheDocument()
    expect(screen.queryByText(/Patrol reconnected to the reviewed/)).not.toBeInTheDocument()
  })

  it('requires explicit confirmation to close unused removed work without choosing a replacement', async () => {
    const value = reviewWorkspace(true)
    const issue = value.continuityIssues![0]
    dataMocks.getPatrolWorkspace.mockResolvedValue(value)
    dataMocks.reconcilePatrolScheduleConnection.mockResolvedValue({ status: 'closed', assignmentId: null })
    const user = userEvent.setup()
    renderOperations()
    await user.click(await screen.findByRole('button', { name: 'Review connection' }))
    expect(screen.queryByLabelText('Scheduled employee')).not.toBeInTheDocument()
    expect(screen.getByText(/No replacement shift will be created/)).toBeInTheDocument()
    await user.type(screen.getByLabelText('Review reason'), 'The future shift was removed.')
    await user.click(screen.getByRole('button', { name: 'Close unworked patrol' }))
    await waitFor(() => expect(dataMocks.reconcilePatrolScheduleConnection).toHaveBeenCalledExactlyOnceWith(issue.id, null, 'The future shift was removed.'))
  })

  it('keeps review-only Operations users out of the reconciliation action', async () => {
    const value = reviewWorkspace()
    value.actor.canManageAssignments = false
    dataMocks.getPatrolWorkspace.mockResolvedValue(value)
    renderOperations()
    await screen.findByRole('heading', { name: 'Patrol connections needing review' })
    expect(screen.queryByRole('button', { name: 'Review connection' })).not.toBeInTheDocument()
    expect(dataMocks.reconcilePatrolScheduleConnection).not.toHaveBeenCalled()
  })

  it('keeps changed patrol history visible and still lets the assigned guard record a hit', async () => {
    const value = workspace(false)
    value.assignments[0].employeeId = value.actor.employeeId
    value.assignments[0].continuityStatus = 'review_required'
    dataMocks.getPatrolWorkspace.mockResolvedValue(value)
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
    render(<QueryClientProvider client={queryClient}><MemoryRouter initialEntries={['/patrol/my-patrol']}><Routes><Route path="/patrol/:patrolTab" element={<PatrolPage />} /></Routes></MemoryRouter></QueryClientProvider>)
    await screen.findByText('Patrol schedule changes need review')
    expect(screen.getByText('Sample stop')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Record extra hit' })).toBeVisible()
    expect(screen.getByRole('button', { name: 'Complete hit' })).toBeVisible()
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(screen.getByText(/Operations must confirm these changed connections/)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Complete hit' }))
    expect(screen.getByRole('dialog')).toBeVisible()
  })
})

describe('Patrol Operations page', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    dataMocks.linkPatrolRouteShift.mockResolvedValue(crypto.randomUUID())
    HTMLDialogElement.prototype.showModal = function () { this.setAttribute('open', '') }
    HTMLDialogElement.prototype.close = function () { this.removeAttribute('open') }
  })

  it.each([true, false])('counts one shared plan across officer searches and holds disputed credit (disputed=%s)', async disputed => {
    const value = workspace()
    const first = value.assignments[0]
    const slot = { ...first.obligations[0], status: 'completed' as const, sharedCredited: !disputed, sharedDisputed: disputed }
    value.assignments = value.assignments.slice(0, 2).map((member, index) => ({
      ...first, employeeName: member.employeeName, employeeId: member.employeeId, id: member.id,
      sharedPatrolId: first.id, obligations: [{ ...slot, id: crypto.randomUUID() }],
      hits: [{ id: crypto.randomUUID(), status: 'submitted', officerFiled: index === 0 }] as typeof first.hits,
    }))
    dataMocks.getPatrolWorkspace.mockResolvedValue(value)
    renderOperations('/patrol/operations', value)
    const stats = screen.getByRole('region', { name: 'Patrol status' })
    expect(within(stats).getByText('Required hits').nextElementSibling).toHaveTextContent('1')
    expect(within(stats).getByText('Completed').nextElementSibling).toHaveTextContent(disputed ? '0' : '1')
    fireEvent.change(screen.getByRole('searchbox', { name: 'Search Patrol' }), { target: { value: 'Completed Guard' } })
    const row = within(screen.getByText('Shared patrol').closest('.patrol-operation-row') as HTMLElement)
    expect(row.getByText('Current Guard · 1 visit filed')).toBeVisible()
    expect(row.getByText('Completed Guard · 0 visits filed')).toBeVisible()
    expect(row.getByText(disputed ? '0/1' : '1/1')).toBeVisible()
    expect(row.getByText(disputed ? 'Needs review' : 'Completed')).toBeVisible()
  })

  it('selects the exact employee on a shared shift and reports truthful assignment states', async () => {
    dataMocks.getPatrolWorkspace.mockResolvedValue(workspace(true))
    const user = userEvent.setup()
    renderOperations()

    const shiftPicker = await screen.findByLabelText('Published assigned shift')
    const employeeB = screen.getByRole('option', { name: /Employee B/ }) as HTMLOptionElement
    const employeeA = screen.getByRole('option', { name: /Employee A/ }) as HTMLOptionElement
    expect(employeeA.value).not.toBe(employeeB.value)
    await user.selectOptions(screen.getByLabelText('Active route'), screen.getByRole('option', { name: 'Sample Route' }))
    await user.selectOptions(shiftPicker, employeeB)
    await user.click(screen.getByRole('button', { name: 'Connect patrol' }))
    await waitFor(() => expect(dataMocks.linkPatrolRouteShift).toHaveBeenCalledWith(expect.any(String), expect.any(String), '00000000-0000-4000-8000-000000000002'))

    for (const label of ['In progress', 'Completed', 'Needs review', 'Scheduled', 'No requirements']) {
      expect(screen.getByText(label, { selector: '.patrol-operation-row .patrol-status' })).toBeInTheDocument()
    }
  })

  it('shows retained route-version links and blocks silent reconnection to a newer version', async () => {
    const value = workspace(true)
    value.assignments[0] = { ...value.assignments[0], employeeId: value.scheduleCandidates[0].employeeId, shiftId: value.scheduleCandidates[0].shiftId, routeId: value.routes[0].id, routeVersionId: crypto.randomUUID(), status: 'completed' }
    dataMocks.getPatrolWorkspace.mockResolvedValue(value)
    const user = userEvent.setup()
    renderOperations()
    await screen.findByLabelText('Published assigned shift')
    await user.selectOptions(screen.getByLabelText('Active route'), screen.getByRole('option', { name: 'Sample Route' }))
    await user.selectOptions(screen.getByLabelText('Published assigned shift'), screen.getByRole('option', { name: /Employee A/ }))
    expect(screen.getByText(/Version reference:/)).toHaveTextContent(value.assignments[0].routeVersionId)
    expect(screen.getByText(/Operations must reconcile/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Connect patrol' })).toBeDisabled()
    expect(dataMocks.linkPatrolRouteShift).not.toHaveBeenCalled()
  })

  it('identifies an unconnected exact employee and shift without inventing a patrol assignment', async () => {
    const value = workspace(true)
    const candidate = value.scheduleCandidates[0]
    value.assignments[0] = { ...value.assignments[0], employeeId: value.scheduleCandidates[1].employeeId, shiftId: candidate.shiftId }
    dataMocks.getPatrolWorkspace.mockResolvedValue(value)
    const user = userEvent.setup()
    renderOperations()
    await user.selectOptions(await screen.findByLabelText('Published assigned shift'), screen.getByRole('option', { name: /Employee A/ }))
    expect(screen.getByText('No patrol route is connected to this employee and shift.')).toBeInTheDocument()
    expect(screen.getByText(/Employee A has a published schedule assignment/)).toBeInTheDocument()
    expect(screen.getByText(/Unchanged schedule revisions retain verified connections/)).toBeInTheDocument()
    expect(dataMocks.linkPatrolRouteShift).not.toHaveBeenCalled()
    await user.selectOptions(screen.getByLabelText('Published assigned shift'), screen.getByRole('option', { name: /Employee B/ }))
    expect(screen.queryByText('No patrol route is connected to this employee and shift.')).not.toBeInTheDocument()
    expect(dataMocks.linkPatrolRouteShift).not.toHaveBeenCalled()
  })

  it('lets a manager unlink an active route from a published shift', async () => {
    const value = workspace(true)
    const candidate = value.scheduleCandidates[0]
    value.assignments[0] = { ...value.assignments[0], employeeId: candidate.employeeId, employeeName: candidate.employeeName, shiftId: candidate.shiftId, routeId: value.routes[0].id, status: 'active', startsAt: candidate.startsAt,
      obligations: [{ ...value.assignments[0].obligations[0], status: 'scheduled', dueStartAt: candidate.startsAt }] }
    dataMocks.getPatrolWorkspace.mockResolvedValue(value)
    dataMocks.unlinkPatrolRouteShift.mockResolvedValue(value.assignments[0].id)
    const user = userEvent.setup()
    renderOperations()
    await user.selectOptions(await screen.findByLabelText('Published assigned shift'), screen.getByRole('option', { name: /Employee A/ }))
    await user.click(screen.getAllByRole('button', { name: 'Unlink route' })[0])
    const dialog = await screen.findByRole('dialog', { name: 'Unlink patrol route' })
    await user.type(within(dialog).getByLabelText('Unlink reason'), 'Route no longer required for this published shift.')
    await user.click(within(dialog).getByRole('button', { name: 'Unlink route' }))
    await waitFor(() => expect(dataMocks.unlinkPatrolRouteShift).toHaveBeenCalledWith(value.assignments[0].id, candidate.shiftId, 'Route no longer required for this published shift.'))
  })

  it('does not mistake a restricted location catalog for missing property links', async () => {
    const value = workspace(true)
    value.actor.canManageRoutes = false
    value.locations = []
    dataMocks.getPatrolWorkspace.mockResolvedValue(value)
    const user = userEvent.setup()
    renderOperations()
    await user.selectOptions(await screen.findByLabelText('Active route'), screen.getByRole('option', { name: 'Sample Route' }))
    expect(screen.queryByText(/property setup incomplete/)).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Edit route' })).not.toBeInTheDocument()
    expect(dataMocks.linkPatrolRouteShift).not.toHaveBeenCalled()
  })

  it('does not show mutation controls to an Operations viewer without management permissions', async () => {
    const value = workspace(false)
    value.makeupQueue[0].dueEndAt = new Date(Date.now() - 60_000).toISOString()
    dataMocks.getPatrolWorkspace.mockResolvedValue(value)
    renderOperations()

    await screen.findByRole('heading', { name: 'Patrol assignments' })
    expect(screen.queryByRole('heading', { name: 'Connect route to published shift' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Assign makeup' })).not.toBeInTheDocument()
    expect(screen.getByText('Awaiting assignment')).toBeInTheDocument()
  })

  it('opens the focused vacancy recovery worklist only for assignment managers', async () => {
    const { unmount } = renderRecovery(true)

    expect(await screen.findByRole('heading', { name: 'Vacancy Patrol recovery' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Vacancy Recovery' })).toHaveClass('is-active')
    unmount()

    renderRecovery(false)
    expect(await screen.findByRole('heading', { name: 'Patrol Command Center' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Vacancy Recovery' })).not.toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Vacancy Patrol recovery' })).not.toBeInTheDocument()
  })
})

const fourteenDays = 14 * 24 * 60 * 60 * 1000

function missedHit(locationLabel: string, overrides: Partial<PatrolWorkspace['makeupQueue'][number]> = {}): PatrolWorkspace['makeupQueue'][number] {
  return {
    assignmentId: crypto.randomUUID(), dueEndAt: '2020-09-30T06:30:00.000Z', employeeId: crypto.randomUUID(),
    employeeName: 'History Officer', locationLabel, obligationId: crypto.randomUUID(),
    routeName: 'History Route', serviceDate: '2020-09-29', status: 'missed', ...overrides,
  }
}

function olderMissedHits(count: number) {
  const summary = screen.getByText(new RegExp('^Older missed hits\\s*[·:]?\\s*' + count + '\\s+unresolved$', 'i'))
  const details = summary.closest('details')
  if (!details) throw new Error('Missing older missed hits disclosure')
  return { summary, details, history: within(details) }
}

describe('Patrol missed-hit queue aging', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    HTMLDialogElement.prototype.showModal = function () { this.setAttribute('open', '') }
    HTMLDialogElement.prototype.close = function () { this.removeAttribute('open') }
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('retains the exact 14-day UTC deadline and moves a hit to history while the page stays open', async () => {
    // This rolling window crosses the fall DST transition. These offset timestamps
    // are separated by one millisecond even though both use the old civil offset.
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] })
    vi.setSystemTime(new Date('2026-11-08T06:00:00.000Z'))
    const value = workspace(false)
    value.makeupQueue = [
      missedHit('Exact-boundary property', { dueEndAt: '2026-10-25T00:00:00.000-06:00' }),
      missedHit('Already-older property', { dueEndAt: '2026-10-24T23:59:59.999-06:00' }),
      missedHit('Unknown deadline property', { dueEndAt: 'invalid timestamp' }),
    ]
    const snapshot = structuredClone(value.makeupQueue)
    const { queryClient, unmount } = renderOperations('/patrol/operations', value)
    try {
      expect(screen.getByText('Exact-boundary property')).toBeVisible()
      expect(screen.getByText('Unknown deadline property')).toBeVisible()
      expect(olderMissedHits(1).details).not.toHaveAttribute('open')

      await act(async () => { await vi.advanceTimersByTimeAsync(1) })

      const older = olderMissedHits(2)
      expect(older.details).not.toHaveAttribute('open')
      expect(screen.getByText('Unknown deadline property')).toBeVisible()
      expect(older.history.getByText('Exact-boundary property')).not.toBeVisible()
      expect(queryClient.getQueryData<PatrolWorkspace>(['patrol-workspace'])?.makeupQueue).toEqual(snapshot)
      expect(dataMocks.getPatrolWorkspace).not.toHaveBeenCalled()
      expect(dataMocks.assignPatrolMakeup).not.toHaveBeenCalled()
    } finally {
      unmount()
    }
  })

  it('keeps an older-only unresolved count on Overview without presenting old hits as live work', async () => {
    const value = workspace(false)
    value.makeupQueue = [missedHit('Older-only property')]
    dataMocks.getPatrolWorkspace.mockResolvedValue(value)
    const user = userEvent.setup()
    renderOperations('/patrol')

    await screen.findByText(/^Older missed hits.*1 unresolved$/i)
    expect(screen.queryByText('Older-only property')).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Review queue' }))
    expect(screen.getByRole('heading', { name: 'Missed hits awaiting makeup' })).toBeVisible()
    const older = olderMissedHits(1)
    expect(older.details).not.toHaveAttribute('open')
    expect(screen.queryByRole('button', { name: 'Assign makeup' })).not.toBeInTheDocument()
    await user.click(older.summary)
    expect(older.history.getByText('Older-only property')).toBeVisible()
    expect(dataMocks.assignPatrolMakeup).not.toHaveBeenCalled()
  })

  it('searches every historical page by property, route, guard, and both date formats without changing the unresolved total', async () => {
    const value = workspace(false)
    value.makeupQueue = Array.from({ length: 42 }, (_, index) =>
      missedHit('Past property ' + (index + 1), {
        dueEndAt: new Date(Date.UTC(2020, 10, 15) - index * 86_400_000).toISOString(),
        serviceDate: '2020-10-15',
      }))
    value.makeupQueue[41] = {
      ...value.makeupQueue[41], employeeName: 'Unique Guard', locationLabel: 'Distinct Property',
      routeName: 'Canyon Loop', serviceDate: '2020-09-29',
    }
    const snapshot = structuredClone(value.makeupQueue)
    dataMocks.getPatrolWorkspace.mockResolvedValue(value)
    const user = userEvent.setup()
    renderOperations()
    await screen.findByText(/^Older missed hits.*42 unresolved$/i)
    const older = olderMissedHits(42)
    await user.click(older.summary)
    expect(older.history.getByText('Past property 1')).toBeVisible()
    expect(older.history.queryByText('Distinct Property')).not.toBeInTheDocument()
    for (let page = 1; page < 5; page += 1) {
      await user.click(older.history.getByRole('button', { name: 'Next' }))
    }
    expect(older.history.getByText('Distinct Property')).toBeVisible()
    expect(older.history.getByRole('button', { name: 'Next' })).toBeDisabled()

    const search = older.history.getByRole('searchbox', { name: 'Search older missed hits' })
    for (const term of ['distinct PROPERTY', 'canyon loop', 'unique GUARD', '2020-09-29', '09/29/2020']) {
      await user.clear(search)
      await user.type(search, term)
      expect(older.history.getByText('Distinct Property')).toBeVisible()
      expect(older.history.getByText(/09\/29\/2020/)).toBeVisible()
      expect(older.history.queryByText('Past property 1')).not.toBeInTheDocument()
      expect(older.summary).toHaveTextContent('42 unresolved')
    }
    await user.clear(search)
    await user.type(search, 'no matching property')
    expect(older.history.getByText('No older missed hits match your search.')).toBeVisible()
    expect(older.summary).toHaveTextContent('42 unresolved')
    expect(dataMocks.assignPatrolMakeup).not.toHaveBeenCalled()
    expect(value.makeupQueue).toEqual(snapshot)
  })

  it('does not expose Operations missed-hit history or totals to a Guard', async () => {
    const value = workspace(false)
    value.actor.canViewOperations = false
    // Test the component gate even if a stale query snapshot contains rows.
    value.makeupQueue = [missedHit('Restricted history property')]
    dataMocks.getPatrolWorkspace.mockResolvedValue(value)
    renderOperations('/patrol/operations')

    await screen.findByRole('heading', { name: 'Patrol Command Center' })
    expect(screen.queryByText(/Older missed hits/i)).not.toBeInTheDocument()
    expect(screen.queryByText('Restricted history property')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Review queue' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Assign makeup' })).not.toBeInTheDocument()
    expect(dataMocks.assignPatrolMakeup).not.toHaveBeenCalled()
  })

  it('reports both queues empty with zero unresolved instead of implying cleanup completed any work', async () => {
    const value = workspace(false)
    value.makeupQueue = []
    dataMocks.getPatrolWorkspace.mockResolvedValue(value)
    const user = userEvent.setup()
    renderOperations()

    expect(await screen.findByText('No recent missed patrol hits are waiting for makeup.')).toBeVisible()
    const older = olderMissedHits(0)
    await user.click(older.summary)
    expect(older.history.getByText('No older missed hits are unresolved.')).toBeVisible()
    expect(older.history.queryByRole('button', { name: 'Assign makeup' })).not.toBeInTheDocument()
    expect(dataMocks.assignPatrolMakeup).not.toHaveBeenCalled()
  })

  it('keeps explicit makeup assignment available with a valid source and never turns history into a mutation', async () => {
    const value = workspace(true)
    const [source, target] = value.assignments
    value.assignments[1] = { ...target, routeVersionId: source.routeVersionId, status: 'active' }
    value.makeupQueue = [
      missedHit('Live makeup property', { assignmentId: source.id, dueEndAt: new Date(Date.now() - 60_000).toISOString() }),
      missedHit('Older linked property', { assignmentId: source.id, dueEndAt: new Date(Date.now() - fourteenDays - 60_000).toISOString() }),
      missedHit('Older unlinked property'),
    ]
    dataMocks.getPatrolWorkspace.mockResolvedValue(value)
    const user = userEvent.setup()
    renderOperations()

    const liveRow = (await screen.findByText('Live makeup property')).closest('.patrol-operation-row') as HTMLElement
    await user.click(within(liveRow).getByRole('button', { name: 'Assign makeup' }))
    const dialog = within(screen.getByRole('dialog', { name: 'Assign makeup patrol hit' }))
    expect(dialog.getByRole('option', { name: /Completed Guard/ })).toBeInTheDocument()
    expect(dataMocks.assignPatrolMakeup).not.toHaveBeenCalled()
    await user.click(dialog.getByRole('button', { name: 'Cancel' }))

    const older = olderMissedHits(2)
    await user.click(older.summary)
    expect(older.history.getByText('Older unlinked property')).toBeVisible()
    expect(older.history.getByText('Older linked property')).toBeVisible()
    expect(older.history.getAllByRole('button', { name: 'Assign makeup' })).toHaveLength(1)
    expect(dataMocks.assignPatrolMakeup).not.toHaveBeenCalled()

    dataMocks.assignPatrolMakeup.mockResolvedValueOnce(crypto.randomUUID())
    await user.click(older.history.getByRole('button', { name: 'Assign makeup' }))
    const olderDialog = within(screen.getByRole('dialog', { name: 'Assign makeup patrol hit' }))
    await user.selectOptions(olderDialog.getByRole('combobox', { name: /Current or upcoming assignment on the same route/ }), target.id)
    await user.click(olderDialog.getByRole('button', { name: 'Assign makeup' }))
    await waitFor(() => expect(dataMocks.assignPatrolMakeup).toHaveBeenCalledExactlyOnceWith(value.makeupQueue[1].obligationId, target.id, expect.any(String)))
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Assign makeup patrol hit' })).not.toBeInTheDocument())
    expect(value.makeupQueue.every((item) => item.status === 'missed')).toBe(true)
  })
})
