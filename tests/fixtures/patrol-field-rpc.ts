// Used only by the loopback Guard fixture. All four visits share one stop.
import type { PatrolAssignment, PatrolWorkspace } from '../../src/data/patrol'

const employeeId = '10000000-0000-4000-8000-000000000001'
const stopId = '10000000-0000-4000-8000-000000000002'
const now = '2026-09-06T16:00:00Z'
const assignment: PatrolAssignment = {
  employeeId, employeeName: 'Test McTester', hits: [], id: crypto.randomUUID(), makeupObligations: [],
  requiresArmed: false, routeId: crypto.randomUUID(), routeName: 'Field exercise', routeVersionId: crypto.randomUUID(),
  serviceDate: '2026-09-06', shiftId: crypto.randomUUID(), status: 'active', timeZone: 'America/Denver',
  startsAt: '2026-09-06T15:00:00Z', endsAt: '2026-09-06T23:00:00Z',
  obligations: [1, 2, 3, 4].map(hitNumber => ({
    allowPhotos: true, allowVideos: false, completedHitId: null, dueEndAt: '2026-09-06T22:00:00Z',
    dueStartAt: hitNumber === 4 ? '2026-09-06T21:00:00Z' : '2026-09-06T15:00:00Z',
    evidenceInstructions: null, hitNumber, id: crypto.randomUUID(), locationConfigured: false,
    locationLabel: 'Site T', requireEvidence: hitNumber === 1, requirementId: crypto.randomUUID(),
    requirementLabel: 'Perimeter', status: hitNumber === 4 ? 'scheduled' : 'due', stopId,
  })),
}
const workspace: PatrolWorkspace = {
  actor: { employeeId, canExportReports: false, canManageAssignments: false, canManageExceptions: false,
    canManageRoutes: false, canViewEvidence: false, canViewOperations: false },
  assignments: [assignment], locations: [], makeupQueue: [], routes: [], scheduleCandidates: [], serverTimestamp: now,
}

export function patrolFieldRpc(name: string, input: Record<string, unknown> = {}) {
  if (name === 'get_patrol_workspace') return { data: structuredClone(workspace), error: null }
  if (name === 'get_patrol_makeup_work') return { data: [], error: null }
  const stop = assignment.obligations.find(item => item.id === input.target_obligation_id)
  if (name !== 'save_patrol_hit' || !stop || input.target_assignment_id !== assignment.id || input.target_stop_id !== stopId
    || input.target_classification !== 'required' || input.target_outcome !== 'secure' || typeof input.target_note !== 'string'
    || typeof input.target_client_recorded_at !== 'string' || stop.completedHitId) throw new Error('Wrong visit or duplicate submission')
  let hit = assignment.hits.find(item => item.obligationId === stop.id)
  if (!hit) {
    if (input.target_hit_id || input.target_submit) throw new Error('Missing draft')
    hit = { id: crypto.randomUUID(), obligationId: stop.id, stopId, outcome: 'secure', note: input.target_note,
      clientRecordedAt: input.target_client_recorded_at, classification: 'required', status: 'draft',
      evidence: [], extraReason: null, locationLabel: stop.locationLabel, locationStatus: 'not_configured', submittedAt: null }
    assignment.hits.push(hit)
  } else if (input.target_hit_id !== hit.id || input.target_client_recorded_at !== hit.clientRecordedAt || input.target_note !== hit.note) {
    throw new Error('Draft was replaced or assigned to the wrong visit')
  }
  if (input.target_submit) {
    if (stop.status === 'scheduled') throw new Error('Future hit submitted')
    hit.status = 'submitted'
    hit.submittedAt = now
    stop.status = 'completed'
    stop.completedHitId = hit.id
  }
  document.body.dataset.visitCount = String(assignment.hits.length)
  return { data: hit.id, error: null }
}
