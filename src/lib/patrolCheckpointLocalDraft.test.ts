import { afterEach, describe, expect, it, vi } from 'vitest'
import type { PatrolAssignment, PatrolObligation } from '../data/patrol'
import { checkpointLocalDraftKey, readLocalCheckpointDraft } from './patrolCheckpointLocalDraft'
import { bindRecoveryOwner, clearScopedRecovery, createScopedRecovery } from './scopedRecovery'

function fixture() {
  const stop: PatrolObligation = {
    id: crypto.randomUUID(), stopId: crypto.randomUUID(), requirementId: crypto.randomUUID(), hitNumber: 1,
    dueStartAt: '2026-09-06T15:00:00Z', dueEndAt: '2026-09-06T23:00:00Z', status: 'due',
    allowPhotos: true, allowVideos: true, requireEvidence: true, locationConfigured: false,
    completedHitId: null, evidenceInstructions: null, locationLabel: 'Test site', requirementLabel: 'Visit',
  }
  const assignment: PatrolAssignment = {
    employeeId: crypto.randomUUID(), employeeName: 'Test Guard', hits: [], id: crypto.randomUUID(),
    makeupObligations: [], obligations: [stop], requiresArmed: false, timeZone: 'America/Denver',
    routeId: crypto.randomUUID(), routeName: 'Field exercise', routeVersionId: crypto.randomUUID(),
    serviceDate: '2026-09-06', shiftId: crypto.randomUUID(), status: 'active',
    startsAt: stop.dueStartAt, endsAt: stop.dueEndAt,
  }
  const base = { id: crypto.randomUUID(), clientRecordedAt: stop.dueStartAt, note: 'Original', extraReason: null, outcome: 'secure' as const }
  const target = { assignment, obligation: stop, base }
  const key = checkpointLocalDraftKey(target, stop)
  const owner = assignment.employeeId + ':' + crypto.randomUUID()
  bindRecoveryOwner(owner)
  const recovery = createScopedRecovery(owner, '/patrol/my-patrol')
  const edits = { note: 'Unsent edits', extraReason: '', observedAt: stop.dueStartAt, outcome: 'incident',
    stopId: stop.stopId, idempotencyKey: crypto.randomUUID() }
  recovery.write(key, edits)
  expect(readLocalCheckpointDraft(recovery, target)).toEqual(edits)
  return { assignment, stop, target, base, recovery, key, edits }
}

describe('patrol checkpoint recovery boundary', () => {
  afterEach(() => { clearScopedRecovery(); vi.restoreAllMocks() })

  it.each(['same guard new session', 'other guard', 'sign-out', 'expiry'])('rejects stale recovery after %s', scenario => {
    const { assignment, target, recovery, key, edits } = fixture()
    if (scenario === 'expiry') {
      vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 8 * 60 * 60 * 1000)
    } else if (scenario === 'sign-out') {
      clearScopedRecovery()
    } else {
      const owner = (scenario === 'other guard' ? crypto.randomUUID() : assignment.employeeId) + ':' + crypto.randomUUID()
      bindRecoveryOwner(owner)
      recovery.write(key, edits)
      expect(readLocalCheckpointDraft(createScopedRecovery(owner, '/patrol/my-patrol'), target)).toBeNull()
    }
    expect(readLocalCheckpointDraft(recovery, target)).toBeNull()
  })

  it('does not rebase edits onto changed assignments, stop requirements, repeat visits or a newer server draft', () => {
    const { assignment, stop, target, base, recovery } = fixture()
    for (const change of [{ employeeId: crypto.randomUUID() }, { id: crypto.randomUUID() }, { shiftId: crypto.randomUUID() },
      { routeVersionId: crypto.randomUUID() }, { endsAt: stop.dueStartAt }]) {
      expect(readLocalCheckpointDraft(recovery, { ...target, assignment: { ...assignment, ...change } })).toBeNull()
    }
    for (const change of [{ stopId: crypto.randomUUID() }, { id: crypto.randomUUID() }, { hitNumber: 2 }, { requireEvidence: false }]) {
      expect(readLocalCheckpointDraft(recovery, { ...target, obligation: { ...stop, ...change } })).toBeNull()
    }
    expect(readLocalCheckpointDraft(recovery, { ...target, repeat: true })).toBeNull()
    expect(readLocalCheckpointDraft(recovery, { ...target, base: { ...base, note: 'Edited elsewhere' } })).toBeNull()
  })

  it('rejects malformed, cross-stop, credential-bearing or over-specified recovery records', () => {
    const { target, recovery, key, edits } = fixture()
    for (const change of [{ outcome: 'bogus' }, { stopId: crypto.randomUUID() }, { note: 'password: test' },
      { latitude: 37 }, { submit: true }, { observedAt: 'not a timestamp' }]) {
      recovery.write(key, { ...edits, ...change })
      expect(readLocalCheckpointDraft(recovery, target)).toBeNull()
    }
  })
})
