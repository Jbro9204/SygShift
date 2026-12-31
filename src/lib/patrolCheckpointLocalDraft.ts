import { sha256 } from '@noble/hashes/sha2.js'
import { bytesToHex } from '@noble/hashes/utils.js'
import { z } from 'zod'
import type { PatrolAssignment, PatrolHit, PatrolMakeupObligation, PatrolObligation } from '../data/patrol'
import type { ScopedRecovery } from './scopedRecovery'

type Stop = PatrolObligation | PatrolMakeupObligation
export type DraftBase = Pick<PatrolHit, 'id' | 'clientRecordedAt' | 'outcome' | 'note' | 'extraReason'>
export interface CheckpointTarget {
  assignment: PatrolAssignment
  obligation: Stop | null
  repeat?: boolean
  base?: DraftBase
}

// Use only the tab's authenticated recovery binding. It owns the employee,
// session, permission generation, sensitive-text filter, expiry and sign-out.
// Never persist files, GPS, upload tokens or an instruction to submit.
const fields = z.object({
  stopId: z.string().uuid(),
  idempotencyKey: z.string().uuid(),
  observedAt: z.string().datetime({ offset: true }).nullable(),
  outcome: z.enum(['', 'secure', 'attention_needed', 'incident', 'unable_to_access', 'other']),
  note: z.string(),
  extraReason: z.string(),
}).strict()

export function checkpointLocalDraftKey({ assignment: a, obligation, repeat, base }: CheckpointTarget, stop: Stop) {
  // Include the published stop and server draft revision, without exposing
  // the original text in a storage key. A changed draft must win on reopen.
  const revision = [
    a.employeeId, a.id, a.shiftId, a.startsAt, a.endsAt, a.serviceDate, a.timeZone, a.routeId, a.routeVersionId,
    obligation?.id, 'makeupAssignmentId' in stop ? stop.makeupAssignmentId : null, Boolean(repeat),
    stop.stopId, stop.requirementId, stop.hitNumber, stop.dueStartAt, stop.dueEndAt,
    stop.locationConfigured, stop.requireEvidence, stop.allowPhotos, stop.allowVideos,
    base?.id, base?.outcome, base?.note, base?.extraReason,
    base?.clientRecordedAt ? Date.parse(base.clientRecordedAt) : null,
  ]
  return 'patrol:checkpoint:v1:' + bytesToHex(sha256(new TextEncoder().encode(JSON.stringify(revision))))
}

export function readLocalCheckpointDraft(recovery: ScopedRecovery, target: CheckpointTarget, extraStopId?: string) {
  const { assignment, obligation, base } = target
  if (!recovery.scopeKey || assignment.status !== 'active') return null
  // New extra visits can be for a non-default stop. Look up only currently
  // assigned stops and restore the exact pair (stop, fields), never a fallback.
  const stops = obligation ? [obligation] : assignment.obligations.filter(stop =>
    !extraStopId || stop.stopId === extraStopId)
  for (const stop of stops) {
    const parsed = fields.safeParse(recovery.read(checkpointLocalDraftKey(target, stop)))
    if (!parsed.success || parsed.data.stopId !== stop.stopId || (!base && !parsed.data.observedAt)) continue
    return parsed.data
  }
  return null
}
