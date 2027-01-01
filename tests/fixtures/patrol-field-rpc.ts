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

const signatures = new Set<string>()
const reports: Array<{ reportNumber: string; revision: number; status: string; submittedAt: string; hitIds: string[] }> = []
export function patrolFieldRpc(name: string, input: Record<string, unknown> = {}) {
  if (name === 'get_patrol_workspace') return { data: structuredClone(workspace), error: null }
  if (name === 'get_patrol_makeup_work') return { data: [], error: null }
  const filed = assignment.hits.filter(item => item.status === 'submitted')
  if (name === 'get_patrol_visit_receipts' && input.target_assignment_id === assignment.id) {
    return { data: {
      assignmentId: assignment.id, officerName: 'Test Officer', reports: structuredClone(reports),
      visits: filed.map(hit => ({ hitId: hit.id, signedAt: signatures.has(hit.id) ? now : null })),
    }, error: null }
  }
  if (name === 'revise_patrol_visit_v1') {
    const visit = filed.find(hit => hit.id === input.target_hit_id)
    if (!visit || reports.some(report => report.hitIds.includes(visit.id))
      || typeof input.target_note !== 'string' || input.target_outcome !== 'secure') throw new Error('Wrong visit edit')
    visit.note = input.target_note
    signatures.delete(visit.id)
    return { data: visit.id, error: null }
  }
  if (name === 'sign_patrol_visit_v2') {
    const visit = filed.find(hit => hit.id === input.target_hit_id)
    if (!visit || input.target_signed_name !== 'Test Officer' || !input.target_request_id) throw new Error('Wrong signer or visit')
    if ((input.expected_observation as { note: string }).note !== visit.note) throw new Error('Stale signature')
    signatures.add(visit.id)
    return { data: { hitId: visit.id, signedAt: now }, error: null }
  }
  if (name === 'submit_patrol_assignment') {
    const pending = filed.filter(hit => !reports.some(report => report.hitIds.includes(hit.id)))
    const ids = input.target_hit_ids
    if (!Array.isArray(ids) || !pending.length || pending.length !== ids.length || !input.target_request_id
      || input.target_assignment_id !== assignment.id || pending.some(hit => !ids.includes(hit.id) || !signatures.has(hit.id))) {
      throw new Error('Wrong patrol report or unsigned visit')
    }
    const report = { reportNumber: 'PAT-20260906-1' + (reports.length ? '-S' + reports.length : ''),
      revision: reports.length + 1, status: 'in_review', submittedAt: now, hitIds: pending.map(hit => hit.id) }
    reports.push(report)
    return { data: { ...report, assignmentId: assignment.id }, error: null }
  }
  if (name === 'file_patrol_visit_v1') {
    const draft = assignment.hits.find(hit => hit.id === input.target_hit_id && hit.status === 'draft')
    if (!draft || typeof input.target_finished_at !== 'string' || input.target_note !== draft.note) throw new Error('Wrong draft')
    input = { ...input, target_client_recorded_at: draft.clientRecordedAt, target_classification: draft.classification,
      target_stop_id: draft.stopId, target_submit: true, target_obligation_id: draft.obligationId }
    name = 'save_patrol_hit'
  }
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
    hit.status = 'submitted'
    hit.submittedAt = now
    if (stop.status !== 'scheduled' && input.target_note.trim().length >= 20) {
      stop.status = 'completed'
      stop.completedHitId = hit.id
    }
  }
  document.body.dataset.visitCount = String(assignment.hits.length)
  return { data: hit.id, error: null }
}
