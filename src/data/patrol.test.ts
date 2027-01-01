import { beforeEach, describe, expect, it, vi } from 'vitest'
import { getFloatingPatrolPostScope, getFloatingPatrolScope, getPatrolWorkspace, PatrolRouteSaveError, PatrolWindowError, reconcilePatrolScheduleConnection, saveFloatingPatrolPostScope, saveFloatingPatrolScope, savePatrolHit, savePatrolRoute, unlinkPatrolRouteShift, type PatrolRouteInput } from './patrol'

const { rpc } = vi.hoisted(() => ({ rpc: vi.fn() }))
vi.mock('../lib/supabase', () => ({ getSupabaseClient: () => ({ rpc }) }))

function input(): PatrolRouteInput {
  return { id: null, idempotencyKey: crypto.randomUUID(), expectedVersionId: null, changeReason: 'New patrol route', code: 'new-route', effectiveFrom: null, effectiveThrough: null, name: 'New route', requiresArmed: false, status: 'draft', stops: [], timeZone: 'America/Denver' }
}

describe('patrol route data contracts', () => {
  beforeEach(() => vi.resetAllMocks())

  it('loads a linked property without requiring a post', async () => {
    const location = { siteId: crypto.randomUUID(), siteName: 'Property', siteCode: null, clientId: crypto.randomUUID(), clientName: 'Client', postId: null, postName: null, requiresArmed: false, addressLine1: null, city: null, region: null, postalCode: null, timeZone: 'America/Denver' }
    rpc.mockImplementation(async (name: string) => ({ error: null, data: name === 'get_patrol_makeup_work' ? [] : { actor: { employeeId: crypto.randomUUID(), canExportReports: false, canManageAssignments: false, canManageExceptions: false, canManageRoutes: false, canViewEvidence: false, canViewOperations: false }, assignments: [], locations: [location], makeupQueue: [], routes: [], scheduleCandidates: [] } }))
    expect((await getPatrolWorkspace()).locations).toEqual([location])
  })

  it('retains and validates every flagged connection beyond the original hundred-item limit', async () => {
    const continuityIssues = Array.from({ length: 101 }, (_, index) => ({
      id: String(crypto.randomUUID()), assignmentId: crypto.randomUUID(), sourceShiftId: crypto.randomUUID(),
      targetShiftId: null, scheduleId: crypto.randomUUID(), employeeId: crypto.randomUUID(), employeeName: 'Guard ' + index,
      routeId: crypto.randomUUID(), routeName: 'Test route', reason: 'shift_removed', createdAt: '2027-01-01T10:00:00Z',
    }))
    rpc.mockImplementation(async (name: string) => ({ error: null, data: name === 'get_patrol_makeup_work' ? [] : {
      actor: { employeeId: crypto.randomUUID(), canExportReports: false, canManageAssignments: true, canManageExceptions: false,
        canManageRoutes: true, canViewEvidence: false, canViewOperations: true },
      assignments: [], locations: [], makeupQueue: [], routes: [], scheduleCandidates: [], continuityIssues, continuityIssuesTruncated: false,
    } }))
    expect((await getPatrolWorkspace()).continuityIssues).toEqual(continuityIssues)
    continuityIssues[100].id = 'invalid'
    await expect(getPatrolWorkspace()).rejects.toThrow()
  })

  it('keeps operational scheduling posts independent from reportable locations', async () => {
    const post = { postId: crypto.randomUUID(), postName: 'Patrol Agent', siteName: 'PATROL LIBRARY', siteCode: null }
    rpc.mockImplementation(async (name: string) => ({ error: null, data: name === 'get_patrol_makeup_work' ? [] : {
      actor: { employeeId: crypto.randomUUID(), canExportReports: false, canManageAssignments: true, canManageExceptions: false,
        canManageRoutes: true, canViewEvidence: false, canViewOperations: true },
      assignments: [], locations: [], operationalPosts: [post], makeupQueue: [], routes: [], scheduleCandidates: [],
    } }))
    expect(await getPatrolWorkspace()).toMatchObject({ operationalPosts: [post], locations: [] })
  })

  it('preserves the server clock and original draft observations without inventing missing instants', async () => {
    const employeeId = crypto.randomUUID()
    const serverTimestamp = '2026-09-07T04:00:00.000Z'
    const clientRecordedAt = '2026-09-07T03:59:00.000Z'
    const hit = { id: crypto.randomUUID(), stopId: crypto.randomUUID(), obligationId: crypto.randomUUID(), classification: 'required',
      status: 'draft', outcome: 'secure', locationLabel: 'Sample stop', note: null, extraReason: null, locationStatus: 'not_configured',
      submittedAt: null, evidence: [] }
    rpc.mockImplementation(async (name: string) => ({ error: null, data: name === 'get_patrol_makeup_work' ? [] : {
      serverTimestamp, actor: { employeeId, canExportReports: false, canManageAssignments: false, canManageExceptions: false,
        canManageRoutes: false, canViewEvidence: false, canViewOperations: false },
      assignments: [{ id: crypto.randomUUID(), employeeId, employeeName: 'Sample', routeId: crypto.randomUUID(), routeName: 'Route',
        routeVersionId: crypto.randomUUID(), shiftId: crypto.randomUUID(), requiresArmed: false, serviceDate: '09/06/2026',
        startsAt: clientRecordedAt, endsAt: serverTimestamp, status: 'active', timeZone: 'America/Denver', obligations: [],
        hits: [{ ...hit, clientRecordedAt }, { ...hit, id: crypto.randomUUID(), clientRecordedAt: null }, { ...hit, id: crypto.randomUUID() }] }],
      locations: [], makeupQueue: [], routes: [], scheduleCandidates: [],
    } }))
    const parsed = await getPatrolWorkspace()
    expect(parsed.serverTimestamp).toBe(serverTimestamp)
    expect(parsed.assignments[0].hits.map(item => item.clientRecordedAt)).toEqual([clientRecordedAt, null, undefined])
  })

  it('maps canonical makeup obligation IDs without substituting the makeup or assignment ID', async () => {
    const employeeId = crypto.randomUUID()
    const assignmentId = crypto.randomUUID()
    const makeup = {
      assignmentId, makeupAssignmentId: crypto.randomUUID(), obligationId: crypto.randomUUID(), stopId: crypto.randomUUID(),
      locationLabel: 'Test property', requirementId: crypto.randomUUID(), requirementLabel: 'Gate check', hitNumber: 2,
      dueStartAt: '2026-12-31T16:30:00Z', dueEndAt: '2026-12-31T17:00:00Z', status: 'assigned',
      allowPhotos: true, allowVideos: false, requireEvidence: true, evidenceInstructions: null, locationConfigured: false,
      reason: 'Recheck gate', originalServiceDate: '2026-12-31', originalEmployeeName: 'Test guard',
    }
    rpc.mockImplementation(async (name: string) => ({ error: null, data: name === 'get_patrol_makeup_work'
      ? [makeup, { ...makeup, assignmentId: crypto.randomUUID() }]
      : {
          actor: { employeeId, canExportReports: false, canManageAssignments: false, canManageExceptions: false,
            canManageRoutes: false, canViewEvidence: false, canViewOperations: false },
          assignments: [{ id: assignmentId, employeeId, employeeName: 'Test', routeId: crypto.randomUUID(), routeName: 'Route',
            routeVersionId: crypto.randomUUID(), shiftId: crypto.randomUUID(), requiresArmed: false, serviceDate: '12/31/2026',
            startsAt: makeup.dueStartAt, endsAt: makeup.dueEndAt, timeZone: 'America/Denver', status: 'active', obligations: [],
            hits: [{ id: crypto.randomUUID(), stopId: makeup.stopId, obligationId: makeup.obligationId, classification: 'makeup',
              status: 'submitted', officerFiled: false, outcome: 'secure', locationLabel: makeup.locationLabel, note: null,
              extraReason: null, locationStatus: 'not_configured', submittedAt: makeup.dueEndAt, evidence: [] }] }],
          locations: [], makeupQueue: [], routes: [], scheduleCandidates: [],
        } }))
    const [assignment] = (await getPatrolWorkspace()).assignments
    expect(assignment.hits[0].officerFiled).toBe(false)
    expect(assignment.makeupObligations).toEqual([expect.objectContaining({
      assignmentId, makeupAssignmentId: makeup.makeupAssignmentId, id: makeup.obligationId, completedHitId: null,
    })])
  })

  it('passes the exact request identity and expected version to the backend', async () => {
    const route = { ...input(), id: crypto.randomUUID(), expectedVersionId: crypto.randomUUID() }
    rpc.mockResolvedValue({ error: null, data: route.id })
    await expect(savePatrolRoute(route)).resolves.toBe(route.id)
    expect(rpc).toHaveBeenCalledWith('save_patrol_route', { target_route: route })
  })

  it.each(['The required checkpoint is not open yet.', 'This checkpoint needs an original observation at or after the window opens. Keep the draft and contact Dispatch.'])('distinguishes a confirmed window rejection from lost responses: %s', async message => {
    const hit = { assignmentId: crypto.randomUUID(), classification: 'required', idempotencyKey: crypto.randomUUID(),
      locationStatus: 'not_configured', note: 'Sample note from the checkpoint.', outcome: 'secure', stopId: crypto.randomUUID(), submit: true } as const
    rpc.mockResolvedValue({ error: { message, code: '22023' }, data: null })
    await expect(savePatrolHit(hit)).rejects.toBeInstanceOf(PatrolWindowError)
    await expect(savePatrolHit({ ...hit, classification: 'makeup' })).rejects.not.toBeInstanceOf(PatrolWindowError)
    rpc.mockResolvedValue({ error: { message }, data: null })
    await expect(savePatrolHit(hit)).rejects.not.toBeInstanceOf(PatrolWindowError)
  })

  it('requests automatic allocation only on create and reuses the exact request key', async () => {
    const route = input()
    const createdId = crypto.randomUUID()
    rpc.mockResolvedValue({ error: null, data: createdId })
    await expect(savePatrolRoute(route)).resolves.toBe(createdId)
    expect(rpc).toHaveBeenCalledWith('save_patrol_route', { target_route: { ...route, autoCode: true } })
  })

  it.each([
    { idempotencyKey: '' },
    { id: crypto.randomUUID(), expectedVersionId: null },
    { expectedVersionId: crypto.randomUUID() },
  ])('rejects missing or inconsistent concurrency metadata before making a request: %j', async (changes) => {
    await expect(savePatrolRoute({ ...input(), ...changes })).rejects.toMatchObject({ kind: 'rejected' })
    expect(rpc).not.toHaveBeenCalled()
  })

  it('preserves version conflicts as explicit conflicts', async () => {
    rpc.mockResolvedValue({ error: { code: 'PT409', message: 'Changed', details: 'patrol_route_version_conflict' }, data: null })
    await expect(savePatrolRoute(input())).rejects.toMatchObject({ kind: 'conflict' })
  })

  it.each(['42501', '22023', '23514'])('keeps definitive rejection %s distinct from an uncertain save', async (code) => {
    rpc.mockResolvedValue({ error: { code, message: 'Save rejected' }, data: null })
    await expect(savePatrolRoute(input())).rejects.toMatchObject({ kind: 'rejected', message: 'Save rejected' })
  })

  it.each([
    { error: { code: 'PGRST000', message: 'Connection lost' }, data: null },
    { error: null, data: 'not-a-route-id' },
  ])('does not claim a failed or malformed response proves no save occurred', async (response) => {
    rpc.mockResolvedValue(response)
    await expect(savePatrolRoute(input())).rejects.toBeInstanceOf(PatrolRouteSaveError)
    await expect(savePatrolRoute(input())).rejects.toMatchObject({ kind: 'uncertain' })
  })

  it('classifies a transport exception as uncertain', async () => {
    rpc.mockRejectedValue(new TypeError('Network failed'))
    await expect(savePatrolRoute(input())).rejects.toMatchObject({ kind: 'uncertain' })
  })

  it('uses the exact continuity receipt and employee for a reviewed connection', async () => {
    const continuityId = crypto.randomUUID(), employeeId = crypto.randomUUID(), assignmentId = crypto.randomUUID()
    rpc.mockResolvedValue({ error: null, data: { status: 'reconnected', assignmentId } })
    await expect(reconcilePatrolScheduleConnection(continuityId, employeeId, 'Reviewed the current assignment.')).resolves.toEqual({ status: 'reconnected', assignmentId })
    expect(rpc).toHaveBeenCalledExactlyOnceWith('reconcile_patrol_schedule_connection_v1', { target_continuity_id: continuityId, target_employee_id: employeeId, target_reason: 'Reviewed the current assignment.' })
  })

  it('does not report success for an unconfirmed reconciliation response', async () => {
    rpc.mockResolvedValue({ error: null, data: { accepted: true } })
    await expect(reconcilePatrolScheduleConnection(crypto.randomUUID(), null, 'Reviewed removed shift.')).rejects.toThrow('result could not be confirmed')
  })

  it('uses the exact employee, published shift and inherited post revision for floating approvals', async () => {
    const target = { shiftId: crypto.randomUUID(), employeeId: crypto.randomUUID() }
    const siteIds = [crypto.randomUUID(), crypto.randomUUID()]
    const hitCounts = { [siteIds[0]]: 48 }
    const saved = { ...target, approvedSiteIds: siteIds, siteIds, hitCounts, managedSiteIds: [], postRevision: null, revision: 1, active: true, configured: true, eligible: true, status: 'ready' }
    rpc.mockResolvedValue({ error: null, data: saved })
    await expect(saveFloatingPatrolScope(target, { siteIds, hitCounts, revision: null, postRevision: 7, reason: 'Updated Dispatch properties' })).resolves.toEqual(saved)
    expect(rpc).toHaveBeenCalledExactlyOnceWith('save_floating_patrol_scope_v2', {
      target_shift_id: target.shiftId, target_employee_id: target.employeeId, target_site_ids: siteIds, target_expected_revision: null,
      target_expected_post_revision: 7, target_hit_counts: hitCounts, target_reason: 'Updated Dispatch properties',
    })
    rpc.mockResolvedValue({ error: null, data: { ...saved, employeeId: crypto.randomUUID() } })
    await expect(getFloatingPatrolScope(target)).rejects.toThrow('does not match the selected employee and shift')
    expect(rpc).toHaveBeenLastCalledWith('get_floating_patrol_scope_v2', { target_shift_id: target.shiftId, target_employee_id: target.employeeId })
    const inherited = { ...saved, revision: null, postRevision: 7, approvedSiteIds: [], siteDefaultHitCounts: { [siteIds[0]]: 2, [siteIds[1]]: 1 } }
    rpc.mockResolvedValue({ error: null, data: inherited })
    await expect(getFloatingPatrolScope(target)).resolves.toEqual(inherited)
  })

  it('fences reusable property reads and approvals to the selected post and version', async () => {
    const postId = crypto.randomUUID()
    const siteIds = [crypto.randomUUID()]
    const hitCounts = { [siteIds[0]]: 1 }
    const saved = { postId, active: true, revision: 2, siteIds, approvedSiteIds: siteIds, hitCounts, managedSiteIds: [], siteDefaultHitCounts: { [siteIds[0]]: 3 } }
    rpc.mockResolvedValue({ error: null, data: saved })
    await expect(saveFloatingPatrolPostScope(postId, { siteIds, hitCounts, revision: 1, reason: 'Recurring dispatch coverage' })).resolves.toEqual(saved)
    expect(rpc).toHaveBeenCalledExactlyOnceWith('save_floating_patrol_post_scope_v2', {
      target_post_id: postId, target_site_ids: siteIds, target_expected_revision: 1, target_hit_counts: hitCounts, target_reason: 'Recurring dispatch coverage',
    })
    rpc.mockResolvedValue({ error: null, data: { ...saved, postId: crypto.randomUUID() } })
    await expect(getFloatingPatrolPostScope(postId)).rejects.toThrow('does not match the selected scheduling post')
    expect(rpc).toHaveBeenLastCalledWith('get_floating_patrol_post_scope_v2', { target_post_id: postId })
    for (const malformed of [
      { hitCounts: undefined }, { hitCounts: { [crypto.randomUUID()]: 1 } }, { managedSiteIds: siteIds },
      { siteDefaultHitCounts: { [crypto.randomUUID()]: 3 } }, { siteDefaultHitCounts: { [siteIds[0]]: 49 } },
      { hitCounts: {}, managedSiteIds: siteIds }, { active: false, siteIds: [] },
    ]) {
      rpc.mockResolvedValue({ error: null, data: { ...saved, ...malformed } })
      await expect(getFloatingPatrolPostScope(postId)).rejects.toThrow('could not be verified')
    }
  })

  it('sends the unlink request with the assignment and reviewed reason', async () => {
    const assignmentId = crypto.randomUUID()
    const shiftId = crypto.randomUUID()
    rpc.mockResolvedValue({ error: null, data: assignmentId })
    await expect(unlinkPatrolRouteShift(assignmentId, shiftId, 'Route no longer required.')).resolves.toBe(assignmentId)
    expect(rpc).toHaveBeenCalledWith('unlink_patrol_route_shift', {
      target_assignment_id: assignmentId, target_shift_id: shiftId, target_reason: 'Route no longer required.',
    })
    await expect(unlinkPatrolRouteShift(assignmentId, shiftId, 'short')).rejects.toThrow()
    rpc.mockResolvedValue({ error: null, data: crypto.randomUUID() })
    await expect(unlinkPatrolRouteShift(assignmentId, shiftId, 'Route no longer required.')).rejects.toThrow(/receipt did not match/)
  })

  it('rejects out-of-scope, fractional and out-of-bounds hits before requesting a write', async () => {
    const target = { shiftId: crypto.randomUUID(), employeeId: crypto.randomUUID() }
    const site = crypto.randomUUID()
    for (const hitCounts of [{ [crypto.randomUUID()]: 2 }, { [site]: 0 }, { [site]: 2.5 }, { [site]: 49 }]) {
      const change = { siteIds: [site], hitCounts, revision: null, reason: 'Updated report hits' }
      await expect(saveFloatingPatrolScope(target, { ...change, postRevision: null })).rejects.toThrow()
      await expect(saveFloatingPatrolPostScope(crypto.randomUUID(), change)).rejects.toThrow()
    }
    expect(rpc).not.toHaveBeenCalled()
  })
})
