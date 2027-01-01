import type { PatrolAssignment, PatrolMakeupObligation, PatrolObligation, PatrolWorkspace } from '../data/patrol'
import type { TimekeepingDashboard } from '../data/timekeeping'

export function openPatrol(assignment: PatrolAssignment) {
  return assignment.status === 'active'
}

export function outstanding(obligation: PatrolObligation) {
  return !obligation.completedHitId && (['scheduled', 'due', 'late'].includes(obligation.status)
    || (obligation.status === 'missed' && obligation.lateFilingAllowed === true))
}

// Only compare published instants, never a viewer-local clock string or an
// interval inferred from the number of visits. Old drafts can lack an instant;
// null is deliberately different from a new visit (undefined).
export function checkpointInstant(value: string | null) {
  return value && /(?:Z|[+-]\d{2}:\d{2})$/i.test(value) ? Date.parse(value) : NaN
}

export function checkpointDraftReason(stop: PatrolObligation, serverTimestamp?: string, observedAt?: string | null) {
  const opens = checkpointInstant(stop.dueStartAt)
  const observation = observedAt === undefined ? Date.now() : checkpointInstant(observedAt)
  if (!Number.isFinite(opens)) return 'The opening time could not be verified.'
  if (!Number.isFinite(observation)) return 'The original observation time could not be verified.'
  if (observedAt !== undefined && observation < opens) return 'This observation was before opening.'
  if (stop.status !== 'due' && stop.status !== 'late') return 'The checkpoint is not open for completion.'
  if (observation < opens || (serverTimestamp !== undefined && !(checkpointInstant(serverTimestamp) >= opens))) {
    return 'The opening time has not been confirmed on both clocks.'
  }
  return ''
}

// The assigned revision, not the route builder's current version, owns all
// stop rules. An older assignment may legitimately use a retired stop.
export function requireCurrentStop(workspace: PatrolWorkspace, original: PatrolAssignment,
  obligation: PatrolObligation | PatrolMakeupObligation | null, expectedStop: PatrolObligation | PatrolMakeupObligation) {
  const current = workspace.assignments.find(item => item.id === original.id)
  if (!current || !openPatrol(current) || current.employeeId !== workspace.actor.employeeId
    || current.employeeId !== original.employeeId || current.shiftId !== original.shiftId
    || current.startsAt !== original.startsAt || current.endsAt !== original.endsAt
    || current.serviceDate !== original.serviceDate || current.timeZone !== original.timeZone
    || current.routeId !== original.routeId || current.routeVersionId !== original.routeVersionId) {
    throw new Error('Your patrol assignment changed or closed. Refresh My Patrol and ask Operations to verify the assigned route.')
  }
  const stop = obligation && 'makeupAssignmentId' in obligation
    ? current.makeupObligations.find(item => item.id === obligation.id && item.makeupAssignmentId === obligation.makeupAssignmentId
      && item.assignmentId === current.id && item.status === 'assigned')
    : current.obligations.find(item => item.stopId === expectedStop.stopId && (!obligation || (item.id === obligation.id && outstanding(item))))
  if (!stop || stop.stopId !== expectedStop.stopId || stop.allowPhotos !== expectedStop.allowPhotos
    || (obligation && (stop.requirementId !== obligation.requirementId || stop.hitNumber !== obligation.hitNumber))
    || stop.allowVideos !== expectedStop.allowVideos || stop.requireEvidence !== expectedStop.requireEvidence
    || stop.locationConfigured !== expectedStop.locationConfigured) {
    throw new Error('The assigned stop changed or is no longer available. Refresh My Patrol or contact Dispatch. No other stop was substituted.')
  }
  return stop
}

export function dutyEvent(dashboard: TimekeepingDashboard, target: PatrolAssignment) {
  const event = dashboard.lastEvent
  if (dashboard.employee.id !== target.employeeId || !event || event.voided || event.shiftId !== target.shiftId
    || !['clock_in','break_end'].includes(event.kind)
    || !dashboard.eligibleShifts.some(s => s.shiftId === target.shiftId && ['assigned','confirmed'].includes(s.status))) return null
  return event.id
}

export function evidenceFileIssue(file: File) {
  if (!file.size) return 'The selected file is empty.'
  const name = file.name.toLowerCase()
  if (file.type === 'image/heic' || file.type === 'image/heif' || name.endsWith('.heic') || name.endsWith('.heif')) {
    return 'HEIC photos are not supported. Choose a JPEG, PNG or WebP photo.'
  }
  if (!['image/jpeg', 'image/png', 'image/webp', 'video/mp4', 'video/quicktime', 'video/webm'].includes(file.type)) {
    return 'Choose a JPEG, PNG or WebP photo, or an MP4, MOV or WebM video.'
  }
  if (file.type.startsWith('image/') && file.size > 26_214_400) return 'Checkpoint photos must be 25 MiB or smaller.'
  if (file.size > 524_288_000) return 'Checkpoint videos must be 500 MiB or smaller.'
  return ''
}
