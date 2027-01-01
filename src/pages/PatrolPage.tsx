import { useRecoveredSearch, useScopedRecovery } from '../hooks/useScopedRecovery'
import { checkpointLocalDraftKey, readLocalCheckpointDraft, type DraftBase } from '../lib/patrolCheckpointLocalDraft'
import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  AlertTriangle, BadgeCheck, Camera, CheckCircle2, ChevronLeft, ChevronRight, ClipboardCheck,
  DatabaseZap, Download, FileBarChart, MapPin, MapPinned, Plus, Route as RouteIcon, Search,
  Shield, ShieldAlert, Video,
} from 'lucide-react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { hasAnyEffectivePermission, patrolActivityReportPermissions } from '../app/accessPolicy'
import { getSessionContext } from '../data/auth'
import { CheckpointReview } from '../patrol/CheckpointReview'
import { PatrolPhotoSlots } from '../patrol/PatrolPhotoSlots'
import { PatrolVisitEdit } from '../patrol/PatrolVisitEdit'
import { DataStatePanel } from '../components/DataStatePanel'
import { ModalDialog } from '../components/ModalDialog'
import {
  assignPatrolMakeup, findPatrolSubmissions, formatPatrolDateTime, getPatrolReleaseReadiness, getPatrolVisitReceipts, getPatrolWorkspace, linkPatrolRouteShift,
  openPatrolEvidence, PatrolRouteSaveError, PatrolWindowError, reconcilePatrolScheduleConnection, savePatrolHit, savePatrolRoute, signPatrolVisit, submitPatrolAssignment, unlinkPatrolRouteShift, uploadPatrolEvidence,
  type PatrolAssignment, type PatrolHit, type PatrolMakeupObligation, type PatrolObligation, type PatrolRoute, type PatrolRouteInput,
  type PatrolWorkspace, type SavePatrolHitInput,
} from '../data/patrol'
import { isSupabaseConfigured } from '../lib/supabase'
import { formatReviewPunch } from '../lib/time'
import {
  findPatrolScheduleCandidate, getPatrolOperationState, patrolOperationLabels, patrolOperationTones,
  patrolScheduleCandidateValue, type PatrolOperationState,
} from '../patrolOperations'
import { VacancyPatrolRecoveryWorkspace } from '../patrol/VacancyPatrolRecoveryWorkspace'
import { FloatingPatrolProperties } from '../patrol/FloatingPatrolProperties'
import { isAllocatedPatrolRouteCode, patrolRouteCode } from '../patrol/routeCode'
import { checkpointDraftReason, checkpointInstant, dutyEvent, evidenceFileIssue, openPatrol, outstanding, requireCurrentStop } from '../patrol/checkpointPolicy'
import { draftRetryDelays, transientDraftError } from '../lib/patrolDraftRetry'
import { patrolHitNumber } from '../lib/patrolHitNumber'
import { useCheckpointLocation } from '../patrol/useCheckpointLocation'
import { getTimekeepingDashboard } from '../data/timekeeping'
import {
  emptyPatrolMakeupQueue, formatMakeupServiceDate, matchesOlderMakeupSearch, usePatrolMakeupQueue,
  type PatrolMakeupQueueItem,
} from '../patrol/patrolMakeupQueue'

type PatrolTab = 'overview' | 'my-patrol' | 'operations' | 'recovery' | 'routes'
type Outcome = SavePatrolHitInput['outcome']
type HitAction = 'draft' | 'stage' | 'submit' | 'skip'
type PatrolOperationFilter = 'all' | PatrolOperationState

function operationCredit(stop: PatrolObligation): PatrolObligation['status'] {
  if (stop.sharedDisputed) return 'due'
  if (stop.sharedCredited) return 'completed'
  return stop.sharedCredited === false && stop.status === 'completed' ? 'due' : stop.status
}

function operationTeams(assignments: PatrolAssignment[], now: number) {
  const groups = new Map<string, PatrolAssignment[]>()
  for (const assignment of assignments) {
    const key = assignment.sharedPatrolId ?? assignment.id
    const members = groups.get(key)
    if (members) members.push(assignment)
    else groups.set(key, [assignment])
  }
  return Array.from(groups, ([key, members]) => {
    // Only the server can link an exact shared plan. Never infer a group by
    // shift, service date, employee or display name.
    const plan = members.reduce((a, b) => a.obligations.length >= b.obligations.length ? a : b)
    const obligations = plan.obligations.map(stop => ({ status: operationCredit(stop) }))
    const disputed = plan.obligations.some(stop => stop.sharedDisputed)
    const state: PatrolOperationState = disputed ? 'needs_review' : getPatrolOperationState({
      ...plan, status: plan.sharedPatrolId ? 'active' : plan.status, obligations,
    }, now)
    const credited = obligations.filter(item => item.status === 'completed').length
    return { key, members, state, credited, required: obligations.length }
  })
}

const dayLabels = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const pageSizes = [5, 10, 20] as const

function statusLabel(status: string): string {
  return status.replaceAll('_', ' ').replace(/\b\w/g, (letter) => letter.toUpperCase())
}

type ConnectionIssue = NonNullable<PatrolWorkspace['continuityIssues']>[number]

function continuityReason(reason: ConnectionIssue['reason']): string {
  const reasons = {
    unchanged: 'Verify the current patrol connection before continuing.',
    shift_changed: 'The shift time or location changed. Confirm the route still applies before connecting it.',
    employee_changed: 'The assigned employee changed. Confirm who should receive this patrol route.',
    shift_removed: 'The earlier shift was removed. Its patrol history is retained; no replacement is assumed.',
    lineage_missing: 'The new schedule revision has no verified connection to this earlier shift. Confirm the current assignment before making a replacement.',
    prior_review: 'An earlier revision still needs review. Confirm the current assignment and route.',
    ambiguous_lineage: 'More than one earlier connection could apply. Review them instead of combining patrol work.',
  }
  return reasons[reason]
}

function canUnlinkFuturePatrol(assignment: PatrolAssignment): boolean {
  return assignment.status === 'active' && Date.parse(assignment.startsAt) > Date.now()
    && !assignment.hits.length && !assignment.makeupObligations.length
    && assignment.obligations.every((item) => item.status === 'scheduled' && Date.parse(item.dueStartAt) > Date.now())
}

// Count each required visit once. This is filing progress only: an
// exception does not change the service-credit record in Operations.
function filed(assignment: PatrolAssignment, stop: PatrolObligation | PatrolMakeupObligation) {
  return assignment.hits.some(hit => hit.status === 'submitted' && hit.obligationId === stop.id
    && hit.stopId === stop.stopId && hit.classification === ('makeupAssignmentId' in stop ? 'makeup' : 'required'))
}

function sharedFiling(stop: PatrolObligation) {
  return !stop.sharedDisputed && (stop.sharedFiled || stop.sharedCredited)
}

function percentComplete(assignment: PatrolAssignment): number {
  if (!assignment.obligations.length) return 0
  const done = assignment.obligations.filter(stop => stop.status === 'completed' || filed(assignment, stop) || sharedFiling(stop))
  return Math.round(done.length / assignment.obligations.length * 100)
}

function emptyRoute(): PatrolRouteInput {
  return {
    idempotencyKey: crypto.randomUUID(), expectedVersionId: null,
    changeReason: 'Initial route configuration', code: '', effectiveFrom: null, effectiveThrough: null,
    id: null, name: '', requiresArmed: false, status: 'draft', timeZone: 'America/Denver',
    stops: [{
      addressLine1: null, allowPhotos: true, allowVideos: true, city: null,
      evidenceInstructions: null, geofenceRadiusMeters: null, incidentVideoLimitSeconds: 900,
      instructions: null, latitude: null, locationLabel: '', longitude: null, postalCode: null,
      postId: null, region: null, requireEvidence: false, siteId: null,
      stableKey: crypto.randomUUID(), standardVideoLimitSeconds: 180, requirements: [],
    }],
  }
}

function routeToInput(route: PatrolRoute): PatrolRouteInput {
  return {
    idempotencyKey: crypto.randomUUID(), expectedVersionId: route.versionId,
    changeReason: '', code: route.code, effectiveFrom: route.effectiveFrom, effectiveThrough: route.effectiveThrough,
    id: route.id, name: route.name, requiresArmed: route.requiresArmed, status: route.status, timeZone: route.timeZone,
    stops: route.stops.map((stop) => ({
      addressLine1: stop.addressLine1, allowPhotos: stop.allowPhotos, allowVideos: stop.allowVideos,
      city: stop.city, evidenceInstructions: stop.evidenceInstructions, geofenceRadiusMeters: stop.geofenceRadiusMeters,
      incidentVideoLimitSeconds: stop.incidentVideoLimitSeconds, instructions: stop.instructions,
      latitude: stop.latitude, locationLabel: stop.locationLabel, longitude: stop.longitude,
      postalCode: stop.postalCode, postId: stop.postId, region: stop.region, requireEvidence: stop.requireEvidence,
      siteId: stop.siteId, stableKey: stop.stableKey, standardVideoLimitSeconds: stop.standardVideoLimitSeconds,
      requirements: stop.requirements.map((requirement) => ({
        dayOfWeek: requirement.dayOfWeek, label: requirement.label,
        minimumSpacingMinutes: requirement.minimumSpacingMinutes, requiredHits: requirement.requiredHits,
        sequenceRequired: requirement.sequenceRequired, status: requirement.status,
        windowEnd: requirement.windowEnd, windowStart: requirement.windowStart,
      })),
    })),
  }
}

function checkpointTime(instant: string | null, zone: string) {
  return instant && Number.isFinite(checkpointInstant(instant)) ? formatReviewPunch(instant, zone) : 'Unavailable'
}

function checkpointDraft(assignment: PatrolAssignment, obligation: PatrolObligation | PatrolMakeupObligation) {
  const drafts = assignment.hits.filter((hit) => hit.officerFiled !== false && hit.status === 'draft'
    && hit.stopId === obligation.stopId && hit.obligationId === obligation.id
    && hit.classification === ('makeupAssignmentId' in obligation ? 'makeup' : 'required'))
  if ('makeupAssignmentId' in obligation) return drafts[0]
  // A repeat visit may be interrupted with both drafts still present. Restore
  // that visit with its own files, even if the early draft appears first.
  const opens = checkpointInstant(obligation.dueStartAt)
  return drafts.find(hit => checkpointInstant(hit.clientRecordedAt ?? null) >= opens) ?? drafts[0]
}

function CheckpointActions({ assignment, obligation, serverTimestamp, open }: {
  assignment: PatrolAssignment
  obligation: PatrolObligation
  serverTimestamp?: string
  open: (repeat: boolean) => void
}) {
  const draft = checkpointDraft(assignment, obligation)
  return <>
    <button className="primary-action primary-action--compact" onClick={() => open(false)} type="button">
      Complete hit
    </button>
    {draft && checkpointDraftReason(obligation, serverTimestamp, draft.clientRecordedAt ?? null) && !checkpointDraftReason(obligation, serverTimestamp) &&
      <button className="secondary-button" onClick={() => open(true)} type="button">Record repeat visit</button>}
  </>
}

type HitTarget = {
  assignment: PatrolAssignment
  obligation: PatrolObligation | PatrolMakeupObligation | null
  repeat?: boolean
  extraDraft?: PatrolHit
}

const missingVideoProof = 'Add a photo or a video with a readable length to complete this checkpoint.'

function HitDialog({ assignment, obligation, serverTimestamp, repeat, extraDraft, onClose }: HitTarget & {
  serverTimestamp?: string
  onClose: () => void
}) {
  const queryClient = useQueryClient()
  const existingDraft = obligation && !repeat ? checkpointDraft(assignment, obligation) : extraDraft
  const recovery = useScopedRecovery()
  const [base, setBase] = useState<DraftBase | undefined>(existingDraft)
  const [restored, setRestored] = useState(() =>
    readLocalCheckpointDraft(recovery, { assignment, obligation, repeat, base }, extraDraft?.stopId))
  const [localId, setLocalId] = useState<string>(() => restored?.idempotencyKey ?? crypto.randomUUID())
  const [edited, setEdited] = useState(false)
  const [stopId, setStopId] = useState(obligation?.stopId ?? extraDraft?.stopId ?? restored?.stopId ?? assignment.obligations[0]?.stopId ?? '')
  const [checkpoint, setCheckpoint] = useState(obligation && !('makeupAssignmentId' in obligation)
    ? { stop: obligation, serverTimestamp } : null)
  const [observedAt, setObservedAt] = useState(existingDraft ? existingDraft.clientRecordedAt ?? null : restored?.observedAt)
  const [serverIssue, setServerIssue] = useState('')
  const draftReason = serverIssue
  // Freeze the officer's action before uploads, offline waits or retries.
  const finish = useRef<{ version: number; at: string } | null>(null)
  const continuous = useRef(!existingDraft && !restored)
  const [draftSaved, setDraftSaved] = useState(false)
  const recordObservation = () => {
    setEdited(true)
    // First field observation, not the later save, upload or reconnect time.
    // A restored draft with no visible time keeps its server-owned original.
    if (observedAt === undefined) setObservedAt(new Date(Date.now()).toISOString())
  }
  const supplemental = useRef(new WeakSet<File>())
  const stored = existingDraft?.evidence.filter((file) => file.status === 'stored') ?? []
  const verified = stored.filter(file => file.kind !== 'video' || file.durationSeconds !== null)
  // Replacing a failed selection must not discard receipts for earlier files
  // already stored on this draft or turn an unreadable clip into proof.
  const [proofStored, setProofStored] = useState(verified.length > 0)
  const [supportStored, setSupportStored] = useState(stored.length > verified.length)
  const [outcome, setOutcome] = useState<Outcome | ''>(restored?.outcome ?? existingDraft?.outcome ?? '')
  const [note, setNote] = useState(restored?.note ?? existingDraft?.note ?? '')
  const [extraReason, setExtraReason] = useState(restored?.extraReason ?? existingDraft?.extraReason ?? '')
  const [files, setFiles] = useState<File[]>([])
  const stageRequested = useRef(false)
  const [progress, setProgress] = useState<Record<string, number>>({})
  const [switchTo, setSwitchTo] = useState('')
  const [validation, setValidation] = useState('')
  const selectedObligation = obligation ?? assignment.obligations.find((item) => item.stopId === stopId) ?? null
  const localKey = useMemo(() => selectedObligation
    ? checkpointLocalDraftKey({ assignment, obligation, repeat, base }, selectedObligation)
    : null, [assignment, obligation, repeat, base, selectedObligation])
  useEffect(() => {
    if (!edited || !localKey || observedAt === undefined) return
    recovery.write(localKey, { stopId, observedAt, outcome, note, extraReason, idempotencyKey: localId })
  }, [edited, recovery, localKey, stopId, observedAt, outcome, note, extraReason, localId])
  const needsEvidence = selectedObligation?.requireEvidence && !files.length && !proofStored
  const supportingOnly = selectedObligation?.requireEvidence && supportStored && !proofStored
    && files.every(file => supplemental.current.has(file))
  const gps = useCheckpointLocation(assignment, obligation, selectedObligation)
  const location = gps.reading.position
  const isExtra = obligation === null
  const isMakeup = obligation !== null && 'makeupAssignmentId' in obligation

  const writing = useRef(false)
  const requestId = useRef<string | null>(null)
  const observation = useRef<Pick<SavePatrolHitInput, 'accuracyMeters' | 'clientRecordedAt' | 'latitude' | 'locationStatus' | 'longitude'> | null>(null)
  const uncertainSubmit = useRef<{ version: number } | null>(null)
  const [draftHitId, setDraftHitId] = useState<string | null>(existingDraft?.id ?? null)
  const [pendingFile, setPendingFile] = useState('')
  // A retry by button, Enter or reconnect must retain the user's original
  // intent, even if a complete note and usable proof are now available.
  const retryIntent = useRef<HitAction>('submit')
  const resume = useRef<'waiting-for-network' | 'reconnected' | 'draft-due' | null>(null)
  const [retryAttempt, setRetryAttempt] = useState<number | null>(null)
  const automatic = useRef<'reconnected' | 'draft-due' | null>(null)
  const [draftRecovered, setDraftRecovered] = useState(false)
  const onlineEvents = useRef(0)
  const revision = useRef(0)
  const form = useRef<HTMLFormElement>(null)
  const abandonRetry = () => {
    resume.current = null
    setRetryAttempt(null)
    setDraftRecovered(false)
    if (retryIntent.current === 'skip' || retryIntent.current === 'stage') retryIntent.current = 'submit'
    revision.current++
  }
  const close = () => {
    abandonRetry()
    if (localKey) recovery.remove(localKey)
    onClose()
  }
  const retryWhenReady = () => {
    if (!resume.current || resume.current === 'waiting-for-network' || writing.current
      || !form.current?.isConnected || document.visibilityState !== 'visible' || navigator.onLine === false) return
    automatic.current = resume.current
    resume.current = null
    form.current.requestSubmit()
    automatic.current = null
  }
  useEffect(() => {
    if (retryAttempt === null) return
    const timer = window.setTimeout(() => {
      if (navigator.onLine !== false && resume.current === 'waiting-for-network') resume.current = 'draft-due'
      retryWhenReady()
    }, draftRetryDelays[retryAttempt])
    return () => window.clearTimeout(timer)
  }, [retryAttempt])
  useEffect(() => {
    // A phone can reconnect while the officer is in another app. A tab
    // switch alone must never retry a failed transfer or submit an edit.
    const foreground = () => {
      if (document.visibilityState !== 'visible' && !finish.current) continuous.current = false
      retryWhenReady()
    }
    const reconnect = () => {
      onlineEvents.current++
      if (resume.current === 'waiting-for-network') resume.current = 'reconnected'
      foreground()
    }
    window.addEventListener('online', reconnect)
    document.addEventListener('visibilitychange', foreground)
    window.addEventListener('pagehide', abandonRetry)
    return () => {
      resume.current = null
      window.removeEventListener('online', reconnect)
      document.removeEventListener('visibilitychange', foreground)
      window.removeEventListener('pagehide', abandonRetry)
    }
  }, [])

  const mutation = useMutation({
    // React Query's default offline pause would lock the entire dialog. Queue
    // only the exact intent while this form is still open and unmodified.
    networkMode: 'always',
    mutationFn: async ({ action, choice, version, replay }: {
      action: HitAction; choice: Outcome; version: number; onlineEvent: number
      replay: 'reconnected' | 'draft-due' | null; attempt: number
    }) => {
      const requireOpenVisit = () => {
        if (revision.current !== version || !form.current?.isConnected || document.visibilityState !== 'visible') {
          throw new Error('The checkpoint was interrupted. Review the visit and retry to submit it.')
        }
      }
      requireOpenVisit()
      if (navigator.onLine === false) throw new Error('Offline')
      if (!selectedObligation) throw new Error('Choose an assigned patrol stop.')
      const current = await getPatrolWorkspace()
      requireOpenVisit()
      const classification = isExtra ? 'extra' : isMakeup ? 'makeup' : 'required'
      const retrySubmit = uncertainSubmit.current
      if (retrySubmit) {
        const assigned = current.assignments.find(item => item.id === assignment.id)
        const hit = assigned?.hits.find(item => item.id === draftHitId && item.officerFiled !== false)
        if (!hit || assigned?.employeeId !== assignment.employeeId || current.actor.employeeId !== assignment.employeeId
          || hit.stopId !== stopId || hit.obligationId !== (obligation?.id ?? null) || hit.classification !== classification
          || hit.outcome !== choice || hit.note !== (note.trim() || null) || hit.extraReason !== (isExtra ? extraReason.trim() || null : null)
          || retrySubmit.version !== version) {
          throw new Error('The previous submission could not be confirmed. Contact Dispatch.')
        }
        if (hit.status === 'submitted') return
      }
      const stop = requireCurrentStop(current, assignment, obligation, selectedObligation)
      if (replay && !retrySubmit) {
        const assigned = current.assignments.find(item => item.id === assignment.id)!
        const saved = assigned.hits.find(hit => hit.id === draftHitId)
        // Lost draft receipts may leave either the original or the attempted
        // revision on the server. A different revision must never be overwritten.
        const sameFields = saved && ((saved.note === (note.trim() || null) && saved.outcome === choice
          && saved.extraReason === (isExtra ? extraReason.trim() : null))
          || (saved.id === base?.id && saved.note === base.note && saved.outcome === base.outcome
            && saved.extraReason === base.extraReason))
        const otherDraft = !draftHitId && obligation && checkpointDraft(assigned, obligation)
        if ((draftHitId && (!saved || !sameFields || saved.status !== 'draft' || saved.officerFiled === false
          || saved.stopId !== stopId || saved.classification !== classification || saved.obligationId !== (obligation?.id ?? null)))
          || (otherDraft && !assignment.hits.some(hit => hit.id === otherDraft.id)
            && (otherDraft.note !== (note.trim() || null) || otherDraft.outcome !== choice || !requestId.current))) {
          throw new Error('This checkpoint draft changed. Close and reopen it in My Patrol to review the saved visit.')
        }
      }
      // A stale list after a dropped response (or a second tab) must not
      // start another draft for the same visit. Retries already have a key.
      if (!requestId.current && (obligation || extraDraft)) {
        const assigned = current.assignments.find(item => item.id === assignment.id)!
        const latest = obligation ? checkpointDraft(assigned, obligation)
          : assigned.hits.find(hit => hit.id === extraDraft?.id && hit.officerFiled !== false && hit.status === 'draft' && hit.classification === 'extra' && hit.stopId === stopId)
        const original = obligation ? checkpointDraft(assignment, obligation) : extraDraft
        if (latest?.id !== original?.id || latest?.outcome !== original?.outcome || latest?.note !== original?.note
          || latest?.extraReason !== original?.extraReason) {
          throw new Error('This checkpoint draft changed. Close and reopen it in My Patrol to review the saved visit.')
        }
      }
      // Recheck the exact published obligation before writing. Never upgrade a
      // draft-only action to completion during a delayed request or reconnect.
      const revisedWindow = checkpoint && !('makeupAssignmentId' in stop)
        && (stop.dueStartAt !== checkpoint.stop.dueStartAt || stop.dueEndAt !== checkpoint.stop.dueEndAt)
      if (revisedWindow) setServerIssue('The assigned visit window changed. Verify the revised time before completing this visit.')
      if (revisedWindow) setCheckpoint({ stop, serverTimestamp: current.serverTimestamp })
      if (!draftHitId && !requestId.current && location && (document.visibilityState !== 'visible'
        || dutyEvent(await getTimekeepingDashboard(), assignment) !== location.dutyId
        || Date.now() - location.timestamp > 90_000 || document.visibilityState !== 'visible')) {
        gps.reset()
        throw new Error('GPS or duty changed. Check your location again or decline GPS.')
      }
      requireOpenVisit()
      requestId.current ??= localId
      observation.current ??= {
        accuracyMeters: location?.accuracy ?? null,
        clientRecordedAt: observedAt ?? null,
        latitude: location?.latitude ?? null,
        locationStatus: selectedObligation.locationConfigured ? gps.reading.status === 'declined' ? 'declined' : 'unavailable' : 'not_configured',
        longitude: location?.longitude ?? null,
      }
      const input: SavePatrolHitInput = {
        ...observation.current,
        assignmentId: assignment.id,
        classification,
        extraReason: isExtra ? extraReason.trim() : null,
        hitId: draftHitId,
        idempotencyKey: requestId.current,
        note: note.trim(),
        makeupAssignmentId: isMakeup ? obligation.makeupAssignmentId : null,
        obligationId: obligation?.id ?? null,
        outcome: choice,
        stopId,
        submit: false,
      }
      // On an uncertain final response, replay only the final RPC. The
      // readback can race a commit; never rewrite or re-upload that draft.
      const draftId = retrySubmit && draftHitId ? draftHitId : await savePatrolHit(input).catch((error: unknown) => {
        if (!draftHitId && error instanceof Error && /GPS requires active duty|checkpoint position is unavailable/i.test(error.message)) {
          gps.reset()
          requestId.current = null
          observation.current = null
        }
        throw error
      })
      if (draftHitId && draftId !== draftHitId) throw new Error('The checkpoint did not match. Contact Dispatch.')
      // The server now owns this revision, even if an attachment fails.
      // Subsequent offline edits must belong to this exact saved draft.
      if (localKey) recovery.remove(localKey)
      setEdited(false)
      setRestored(null)
      setBase({ id: draftId, outcome: choice, note: input.note || null,
        extraReason: input.extraReason ?? null, clientRecordedAt: input.clientRecordedAt })
      setDraftHitId(draftId)
      for (const [index, file] of files.entries()) {
        if (retrySubmit || action === 'skip' || progress[index] === 100) continue
        requireOpenVisit()
        try {
          const result = await uploadPatrolEvidence(draftId, file, (value) => setProgress((current) => ({ ...current, [index]: value })))
          setProgress(current => ({ ...current, [index]: 100 }))
          if (result === 'supplemental') {
            supplemental.current.add(file)
            setSupportStored(true)
          } else {
            setProofStored(true)
          }
        } catch (error) {
          setPendingFile(file.name)
          throw error
        }
      }
      requireOpenVisit()
      setPendingFile('')
      if (action === 'stage') return 'staged'
      if (action === 'draft') return 'draft'
      // Timer recovery protects a requested visit without authorizing a new
      // completion. Only a deliberate submit or its existing reconnect may file.
      if (replay === 'draft-due') return 'recovered'
      uncertainSubmit.current = { version }
      try {
        const saved = await savePatrolHit({ ...input, hitId: draftId, submit: true,
          finishedAt: finish.current?.at, continuous: continuous.current })
        if (saved !== draftId) throw new Error('The checkpoint did not match. Contact Dispatch.')
      } catch (error) {
        // Only a definite window rejection can confirm draft-only storage.
        // A lost response still needs the submitted-hit readback above.
        if (!checkpoint || !(error instanceof PatrolWindowError)) throw error
        uncertainSubmit.current = null
        setServerIssue(error.message)
        return 'draft'
      }
    },
    onSuccess: async (result) => {
      retryIntent.current = 'submit'
      setDraftRecovered(result === 'recovered')
      if (localKey) recovery.remove(localKey)
      await queryClient.invalidateQueries({ queryKey: ['patrol-workspace'] })
      if (result === 'staged') return
      if (result === 'draft' || result === 'recovered') {
        setDraftSaved(result === 'draft')
        return
      }
      if (form.current?.isConnected) onClose()
    },
    onError: (error, variables) => {
      // Covers preflight, draft, evidence and an uncertain final write. For a
      // lost final receipt the next pass reads back before attempting the RPC.
      if (revision.current === variables.version && variables.attempt < draftRetryDelays.length && transientDraftError(error)) {
        resume.current = onlineEvents.current !== variables.onlineEvent ? 'reconnected' : 'waiting-for-network'
        if (!uncertainSubmit.current && variables.action !== 'skip') setRetryAttempt(variables.attempt)
      }
      // The draft can be committed before a transfer fails. Reconcile the
      // list without holding the dialog's retry controls behind an outage.
      void queryClient.invalidateQueries({ queryKey: ['patrol-workspace'] })
    },
    onSettled: () => {
      writing.current = false
      if (resume.current === 'reconnected') window.requestAnimationFrame(retryWhenReady)
    },
  })
  const noteCount = [...note.trim()].length
  const nonSpaceCount = [...note.replace(/\s/g, '')].length
  const wordCount = note.trim() ? note.trim().split(/\s+/).length : 0
  const reasonCount = [...extraReason.trim()].length
  const submit = (action: HitAction) => {
    if (writing.current || draftSaved || !stopId || switchTo) return
    stageRequested.current = false
    const fail = (field: string, message: string) => {
      setValidation(message)
      form.current?.querySelector<HTMLElement>('[name="' + field + '"]')?.focus()
    }
    if (!outcome) return fail('outcome', 'Choose the outcome for this checkpoint before submitting.')
    if (!draftHitId && !requestId.current && selectedObligation?.locationConfigured && ['checking','idle'].includes(gps.reading.status)) {
      return fail('gps','Verify location or explicitly decline GPS before saving.')
    }
    if (action !== 'skip') for (const file of files) {
      const issue = evidenceFileIssue(file)
        || (file.type.startsWith('video/') && !allowedVideos ? 'This stop does not allow videos.' : '')
        || (file.type.startsWith('image/') && !allowedPhotos ? 'This stop does not allow photos.' : '')
      if (issue) return fail('proof', file.name + ': ' + issue)
    }
    setValidation('')
    resume.current = null
    setRetryAttempt(null)
    setDraftRecovered(false)
    retryIntent.current = action
    writing.current = true
    setPendingFile('')
    if (action !== 'draft' && action !== 'stage' && finish.current?.version !== revision.current) {
      finish.current = { version: revision.current, at: new Date(Date.now()).toISOString() }
    }
    mutation.mutate({ action, choice: outcome, version: revision.current, onlineEvent: onlineEvents.current,
      // A second failure during timer recovery cannot regain permission to
      // file when a later online event arrives. A deliberate tap starts over.
      replay: automatic.current && mutation.variables?.replay === 'draft-due' ? 'draft-due' : automatic.current,
      attempt: automatic.current ? (mutation.variables?.attempt ?? 0) + 1 : 0 })
  }

  const switchStop = (next: string) => {
    if (requestId.current || draftHitId || writing.current) return
    abandonRetry()
    if (localKey) recovery.remove(localKey)
    setEdited(false)
    setRestored(null)
    setLocalId(crypto.randomUUID())
    retryIntent.current = 'submit'
    gps.reset()
    observation.current = null
    setObservedAt(undefined)
    finish.current = null
    continuous.current = true
    setStopId(next)
    setSwitchTo('')
    setOutcome('')
    setNote('')
    setExtraReason('')
    setFiles([])
    setProgress({})
    setPendingFile('')
    setValidation('')
    mutation.reset()
  }

  const allowedPhotos = selectedObligation?.allowPhotos ?? true
  const allowedVideos = selectedObligation?.allowVideos ?? true
  // Coalesce consecutive picker changes. The officer must choose an outcome
  // and decide about GPS before the server can own the original observation.
  useEffect(() => {
    if (!stageRequested.current || !files.length || !outcome || switchTo || writing.current || uncertainSubmit.current
      || (!draftHitId && !requestId.current && selectedObligation?.locationConfigured && ['checking', 'idle'].includes(gps.reading.status))) return
    const start = () => {
      if (stageRequested.current && document.visibilityState === 'visible') submit('stage')
    }
    const timer = window.setTimeout(start, 250)
    document.addEventListener('visibilitychange', start)
    return () => {
      window.clearTimeout(timer)
      document.removeEventListener('visibilitychange', start)
    }
  })
  const retryingDraft = mutation.isError && mutation.variables?.action === 'draft'
  const draftOnly = Boolean(draftReason || supportingOnly)
  const accept = [allowedPhotos ? 'image/jpeg,image/png,image/webp' : '', allowedVideos ? 'video/mp4,video/webm,video/quicktime' : ''].filter(Boolean).join(',')

  return <ModalDialog busy={mutation.isPending} busyLabel="Saving patrol record and protecting evidence..." className="patrol-hit-dialog" description="Every submitted hit is time-stamped, tied to the assigned shift, and retained in Patrol reporting." onClose={close} title={isExtra ? 'Record extra patrol hit' : `${isMakeup ? 'Makeup · ' : ''}${obligation.locationLabel} · Hit ${'makeupAssignmentId' in obligation ? obligation.hitNumber : patrolHitNumber(assignment.obligations, obligation)}`}>
    <form className="patrol-form" ref={form} noValidate onChange={(event) => {
      if ((event.target as HTMLElement).getAttribute('name') !== 'patrolStop') recordObservation()
      abandonRetry()
      setValidation('')
      setDraftSaved(false)
    }} onSubmit={(event) => { event.preventDefault(); submit(retryIntent.current) }}>
      {checkpoint && <section className="patrol-form--wide" role="status">
        <strong>{checkpoint.stop.requirementLabel} · {statusLabel(checkpoint.stop.status)} · Site time ({assignment.timeZone})</strong>
        <div>Opens {checkpointTime(checkpoint.stop.dueStartAt, assignment.timeZone)} · Due {checkpointTime(checkpoint.stop.dueEndAt, assignment.timeZone)}</div>
        {observedAt !== undefined && <div>Original observation: {checkpointTime(observedAt, assignment.timeZone)}</div>}
        {repeat && <p>This is a separate visit. The earlier draft and its evidence stay on the original record.</p>}
        {draftReason && <p className="inline-alert"><strong>Check the time.</strong> {draftReason} You can submit this observation for review. For completion credit, repeat the visit at or after opening, or contact Dispatch.</p>}
      </section>}
      {restored && <div className="patrol-form--wide" role="status">Unsent checkpoint edits restored from this tab. Review the visit and reselect any pending files.</div>}
      {supportStored &&
          <p className="patrol-form--wide" role="status">Video saved as supporting evidence. Its length could not be read, so it does not satisfy a required attachment.</p>}
      {supportingOnly && <p className="inline-alert patrol-form--wide"><strong>Required evidence missing.</strong> {missingVideoProof} Attach it here. Reopen the draft in My Patrol if you leave this screen.</p>}
      {draftSaved && <strong className="patrol-form--wide" role="status">Draft saved. No completion credit recorded.</strong>}
      {draftRecovered && <strong className="patrol-form--wide" role="status">Draft recovered. Review and submit this visit to finish.</strong>}
      {existingDraft ? <div className="patrol-form--wide" role="status">Draft restored. {verified.length} verified attachments. Keep the original file for any pending uploads.</div> : null}
      {!checkpoint && observedAt && <div className="patrol-form--wide" role="status">
        Original observation: {checkpointTime(observedAt, assignment.timeZone)} · {assignment.timeZone}
      </div>}
      {isExtra && <label><span>Patrol stop</span><select name="patrolStop" disabled={!!draftHitId || mutation.isPending || !!requestId.current || !!switchTo}
        onChange={(event) => {
          if (note || extraReason || outcome || files.length || gps.reading.status !== 'idle') setSwitchTo(event.target.value)
          else switchStop(event.target.value)
        }} required value={stopId}>{Array.from(new Map(assignment.obligations.map((item) => [item.stopId,item])).values())
          .map((item) => <option key={item.stopId} value={item.stopId}>{item.locationLabel}</option>)}</select></label>}
      {switchTo && <div className="patrol-form--wide inline-alert" role="alert">
        <p>Switch to {assignment.obligations.find(item => item.stopId === switchTo)?.locationLabel}? The outcome, unsaved notes, selected files and GPS for {selectedObligation?.locationLabel} will be cleared. They cannot move to another stop.</p>
        <button type="button" className="secondary-button" onClick={() => setSwitchTo('')}>Keep this stop</button>
        <button type="button" className="secondary-button" onClick={() => switchStop(switchTo)}>Switch and clear entries</button>
      </div>}
      <label><span>Outcome</span><select name="outcome" required disabled={mutation.isPending} onChange={(event) => setOutcome(event.target.value as Outcome | '')} value={outcome}>
        <option value="">Choose an outcome</option>
        <option value="secure">Secure / no issue</option>
        <option value="attention_needed">Attention needed</option>
        <option value="incident">Incident</option>
        <option value="unable_to_access">Unable to access</option>
        <option value="other">Other</option>
      </select></label>
      {isExtra ? <label className="patrol-form--wide"><span>Reason for extra hit</span><input disabled={mutation.isPending} name="extraReason" onChange={(event) => setExtraReason(event.target.value)} placeholder="Why this additional hit was completed" value={extraReason} /><small>{reasonCount} characters. {reasonCount < 12 && 'Short reasons save. Add detail if you can.'}</small></label> : null}
      <label className="patrol-form--wide"><span>Patrol note</span><textarea disabled={mutation.isPending} name="patrolNote" onChange={(event) => setNote(event.target.value)} placeholder="Describe what you observed and the action taken." rows={4} value={note} /><small>{noteCount} characters · {wordCount} {wordCount === 1 ? 'word' : 'words'}. {(nonSpaceCount < 30 || wordCount < 4) && 'Short notes save. Add detail if you can.'}</small></label>

      {selectedObligation?.locationConfigured ? <section className="patrol-verification-card">
        <div><MapPin aria-hidden="true" size={20} /><div><strong>Location verification configured</strong>
          <span role="status">{draftHitId ? 'Original location status retained' + (existingDraft ? ': ' + statusLabel(existingDraft.locationStatus) : '.') : gps.reading.message}</span>
          <small>Verify your location if available, or decline GPS to continue.</small></div></div>
        {!draftHitId && !requestId.current && <>
          <button name="gps" className="secondary-button" disabled={mutation.isPending || gps.reading.status === 'checking'} onClick={() => { abandonRetry(); recordObservation(); void gps.verify() }} type="button">{location ? 'Refresh location' : 'Verify location'}</button>
          <button className="secondary-button" disabled={mutation.isPending} onClick={() => { abandonRetry(); recordObservation(); gps.decline() }} type="button">Decline GPS</button>
        </>}
      </section> : <section className="patrol-verification-card patrol-verification-card--neutral"><MapPin aria-hidden="true" size={20} /><div><strong>Location verification not configured</strong><span>Save this visit as usual.</span></div></section>}

      {(allowedPhotos || allowedVideos) ? <PatrolPhotoSlots
        accept={accept} allowedPhotos={allowedPhotos} allowedVideos={allowedVideos} required={!!selectedObligation?.requireEvidence}
        disabled={mutation.isPending} files={files} stopId={stopId}
        onFiles={selected => {
          abandonRetry()
          const issue = selected.map(file => evidenceFileIssue(file)).find(Boolean)
          if (issue) {
            setValidation(issue)
            return
          }
          setValidation('')
          setPendingFile('')
          setProgress(Object.fromEntries(selected.flatMap((file, index) =>
            progress[files.indexOf(file)] === 100 ? [[index, 100]] : [])))
          // A hidden replacement cancels the old transfer but cannot
          // inherit its pending foreground retry or filing intent.
          stageRequested.current = !pendingFile || document.visibilityState === 'visible'
          setFiles(selected)
        }}
      /> : <div className="patrol-verification-card patrol-verification-card--neutral"><Shield aria-hidden="true" size={20} /><div><strong>Evidence disabled for this stop</strong><span>Choose the outcome and add any observations.</span></div></div>}

      {selectedObligation?.evidenceInstructions && <p className="patrol-form--wide">Evidence instructions: {selectedObligation.evidenceInstructions}</p>}
      {files.length > 0 && (!outcome || (selectedObligation?.locationConfigured && !draftHitId && gps.reading.status === 'idle'))
        && <p role="status" className="patrol-form--wide">Files queued. Choose the outcome and finish any location check to start uploading.</p>}
      {mutation.data === 'staged' && <p role="status" className="patrol-form--wide">Evidence saved to draft. Submit the hit when ready.</p>}
      {needsEvidence && !draftReason && <small className="patrol-form--wide">No file yet? Save a draft and reopen it in My Patrol while the assignment is active. Submitting without verified proof still records this visit.</small>}
      {validation && <p className="inline-alert patrol-form--wide" role="alert">{validation}</p>}
      {files.length ? <div className="patrol-upload-list">{files.map((file, index) => <div key={index}><span>{file.type.startsWith('video/') ? <Video aria-hidden="true" size={17} /> : <Camera aria-hidden="true" size={17} />}{file.name}</span><strong>{supplemental.current.has(file) ? 'Supporting only' : progress[index] === 100 ? 'Verified' : progress[index] >= 95 ? 'Verifying' : progress[index] ? `${progress[index]}%` : `${(file.size / 1_048_576).toFixed(1)} MB`}</strong></div>)}</div> : null}
      {mutation.isError ? <div className="inline-alert" role="alert">
        {pendingFile ? `Draft saved. ${pendingFile} pending. Checkpoint not submitted. ` : uncertainSubmit.current ? 'Completion not confirmed. ' : 'Draft changes not confirmed. '}
        {retryAttempt !== null ? 'Connection interrupted. Keep this screen open. Your draft will retry automatically.'
          : transientDraftError(mutation.error) ? 'Connection interrupted. Keep this screen open and retry when connected.' : mutation.error.message}
        {pendingFile && retryAttempt === null && (retryingDraft || draftOnly ? ' Keep the original and retry the upload or contact Dispatch.' : selectedObligation?.requireEvidence ? ' Evidence is required. Retry or contact Dispatch.' : ' Keep the original for Dispatch if you finish without it.')}
      </div> : null}
      <div className="modal-actions">
        <button className="primary-action" disabled={mutation.isPending || !!switchTo || !stopId || draftSaved} type="submit"><ClipboardCheck aria-hidden="true" size={18} />{retryingDraft ? 'Retry saving draft' : pendingFile ? 'Retry upload' : mutation.isError ? 'Check and retry' : 'Submit patrol hit'}</button>
        {!retryingDraft && !uncertainSubmit.current && <button className="secondary-button" disabled={mutation.isPending || !!switchTo || !stopId || draftSaved} type="button" onClick={() => submit('draft')}>Save checkpoint draft</button>}
        {pendingFile && !retryingDraft ? <button className="secondary-button" disabled={mutation.isPending} type="button" onClick={() => { if (form.current?.reportValidity()) submit('skip') }}>{selectedObligation?.requireEvidence ? 'Submit without pending files' : 'Complete without pending files'}</button> : null}
        <button className="secondary-button" disabled={mutation.isPending} onClick={close} type="button">{draftSaved ? 'Close' : 'Cancel'}</button>
      </div>
    </form>
  </ModalDialog>
}

function routeStopIssues(stop: PatrolRouteInput['stops'][number], locations: PatrolWorkspace['locations']): string[] {
  const property = locations.find((location) => location.siteId === stop.siteId)
  const issues: string[] = []
  if (!property) issues.push('Link an active property.')
  else if (!property.clientId) issues.push('The property needs an active client connection.')
  if (stop.postId && !locations.some((location) => location.siteId === stop.siteId && location.postId === stop.postId)) issues.push('Choose a current post for this property or clear the post.')
  if (!stop.requirements.some((requirement) => requirement.status === 'active' && requirement.label.trim()
    && Number.isInteger(requirement.dayOfWeek) && requirement.dayOfWeek >= 0 && requirement.dayOfWeek <= 6
    && Number.isInteger(requirement.requiredHits) && requirement.requiredHits >= 1 && requirement.requiredHits <= 50)) issues.push('Add an active weekly hit requirement.')
  return issues
}

function PatrolVisitSignPanel({ assignment }: { assignment: PatrolAssignment }) {
  const queryClient = useQueryClient()
  const [signature, setSignature] = useState({ name: '', revision: '' })
  const [notice, setNotice] = useState('')
  const [editing, setEditing] = useState<PatrolHit | null>(null)
  const filed = assignment.hits.filter(hit => hit.status === 'submitted')
  const revision = JSON.stringify(filed.map(hit => [hit.id, hit.outcome, hit.note, hit.extraReason,
    hit.evidence.filter(item => item.status === 'stored').map(item => item.id).sort()]))
  const signedName = signature.revision === revision ? signature.name : ''
  const setSignedName = (name: string) => setSignature({ name, revision })
  const receiptKey = ['patrol-visit-receipts', assignment.employeeId, assignment.id]
  const receipts = useQuery({
    queryKey: [...receiptKey, filed.map(hit => hit.evidence.filter(item => item.status === 'stored').map(item => item.id).sort().concat(hit.id))],
    queryFn: () => getPatrolVisitReceipts(assignment.id),
    enabled: filed.length > 0,
    gcTime: 0, retry: false, refetchOnWindowFocus: true,
  })
  const refresh = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: receiptKey }),
      queryClient.invalidateQueries({ queryKey: ['patrol-workspace'] }),
      queryClient.invalidateQueries({ queryKey: ['checkpoint-review'] }),
    ])
  }
  const signing = useMutation({
    networkMode: 'always',
    mutationFn: (hit: PatrolHit) => signPatrolVisit(hit.id, signedName.trim(), crypto.randomUUID(), hit),
    onSuccess: () => {
      setSignedName('')
      setNotice('Visit signed. Other visits can stay open.')
    },
    onSettled: refresh,
  })
  const filing = useMutation({
    networkMode: 'always',
    mutationFn: (hitIds: string[]) => submitPatrolAssignment(assignment.id, hitIds, crypto.randomUUID()),
    onSuccess: result => setNotice(`Patrol submitted for review as ${result.reportNumber}.`),
    onSettled: refresh,
  })

  if (!filed.length) return null
  if (receipts.isError) return <div className="inline-alert" role="alert">{receipts.error.message}
    <button type="button" className="text-button" onClick={() => void receipts.refetch()}>Retry signatures</button></div>
  if (!receipts.data) return <p role="status">Checking visit signatures…</p>
  const { officerName, visits, reports } = receipts.data
  const assigned = filed.filter(hit => visits.some(item => item.hitId === hit.id))
  const remaining = assigned.filter(hit => !reports.some(report => report.hitIds.includes(hit.id)))
  const unsigned = remaining.filter(hit => !visits.find(item => item.hitId === hit.id)?.signedAt)
  const busy = signing.isPending || filing.isPending || receipts.isFetching
  if (!assigned.length) return null
  return <section aria-label="Visit signatures">
    <h3>Visit signatures</h3>
    <p>Sign your filed visits now. Open stops can go on a later supplement. Editing a visit requires a new signature.</p>
    {reports.map(report => <p key={report.reportNumber}><strong>{report.reportNumber}</strong> · {report.status.replaceAll('_', ' ')}
      {' · '}{formatPatrolDateTime(report.submittedAt, assignment.timeZone)}</p>)}
    {unsigned.length > 0 && <div className="patrol-form">
      <label className="patrol-form--wide"><span>Type your name exactly as shown: {officerName}</span>
        <input disabled={busy} value={signedName} onChange={event => setSignedName(event.target.value)} autoComplete="off" /></label>
    </div>}
    {assigned.map(hit => {
      const receipt = visits.find(item => item.hitId === hit.id)
      const report = reports.find(item => item.hitIds.includes(hit.id))
      const stop = assignment.obligations.find(item => item.id === hit.obligationId)
      return <div key={hit.id} className="patrol-obligation-row">
        <div><strong>{hit.locationLabel} · {stop ? `Hit ${patrolHitNumber(assignment.obligations, stop)}` : statusLabel(hit.classification)}</strong>
          <small>{hit.submittedAt && formatPatrolDateTime(hit.submittedAt, assignment.timeZone)} · {statusLabel(hit.outcome ?? 'Filed')}</small>
          <small>{hit.note || 'No observation note'}</small>
          {hit.extraReason && <small>Reason: {hit.extraReason}</small>}
        </div>
        <span>{receipt?.signedAt ? `Signed ${formatPatrolDateTime(receipt.signedAt, assignment.timeZone)}` : 'Awaiting signature'}</span>
        {!report && openPatrol(assignment) && <button className="secondary-button" type="button" disabled={busy}
          onClick={() => { setNotice(''); signing.reset(); filing.reset(); setSignedName(''); setEditing(hit) }}>Edit hit</button>}
        {report ? <strong>{report.reportNumber}</strong> : !receipt?.signedAt &&
          <button className="secondary-button" type="button" disabled={busy || signedName.trim() !== officerName}
            onClick={() => { setNotice(''); filing.reset(); signing.mutate(hit) }}>
            {signing.isPending && signing.variables?.id === hit.id ? 'Signing…' : 'Sign this visit'}
          </button>}
      </div>
    })}
    {remaining.length > 0 && <button className="primary-action" type="button" disabled={busy || unsigned.length > 0}
      onClick={() => { setNotice(''); signing.reset(); filing.mutate(remaining.map(hit => hit.id)) }}>
      {filing.isPending ? 'Submitting…' : reports.length ? 'Submit patrol supplement' : 'Submit patrol for review'}
    </button>}
    {notice && <p role="status">{notice}</p>}
    {editing && <PatrolVisitEdit key={editing.id} hit={editing} onClose={() => setEditing(null)}
      refresh={refresh}
      allowPhotos={assignment.obligations.find(stop => stop.stopId === editing.stopId)?.allowPhotos ?? true}
      allowVideos={assignment.obligations.find(stop => stop.stopId === editing.stopId)?.allowVideos ?? true}
      onSaved={async () => {
        await refresh()
        setEditing(null)
        setNotice('Visit updated. Review and sign it before submitting.')
      }} />}
    {signing.isError && <p className="inline-alert" role="alert">{signing.error.message}</p>}
    {filing.isError && <p className="inline-alert" role="alert">{filing.error.message}</p>}
  </section>
}

function RouteSetupNotice({ route, locations }: { route: PatrolRoute, locations: PatrolWorkspace['locations'] }) {
  const issues = route.stops.flatMap((stop, index) => routeStopIssues(stop, locations)
    .map((issue) => ({ key: `${stop.id}:${issue}`, text: `Stop ${index + 1} — ${stop.locationLabel || 'Unnamed stop'}: ${issue}` })))
  if (route.stops.length && !issues.length) return null
  return <div className="inline-alert" role="status">
    <strong>{route.name}: property setup incomplete</strong>
    {route.stops.length ? <ul>{issues.map((issue) => <li key={issue.key}>{issue.text}</li>)}</ul> : <p>Add at least one property and its weekly hit requirements.</p>}
    <p>Review these links in Routes &amp; Requirements before connecting the route. An Active label alone does not verify property setup or give a guard access.</p>
  </div>
}

function routeConfiguration(value: PatrolRouteInput): string {
  const nullableText = new Set(['addressLine1', 'city', 'region', 'postalCode', 'instructions', 'evidenceInstructions'])
  const normalize = (item: unknown, key = ''): unknown => {
    if (typeof item === 'string') {
      const text = item.trim()
      if (nullableText.has(key)) return text || null
      if (key === 'label') return text || 'Night patrol'
      if (key === 'windowStart' || key === 'windowEnd') {
        const time = /^(\d{2}):(\d{2})(?::(\d{2})(?:\.(\d+))?)?$/.exec(text)
        if (time) return `${time[1]}:${time[2]}:${time[3] ?? '00'}${time[4]?.replace(/0+$/, '') ? `.${time[4].replace(/0+$/, '')}` : ''}`
      }
      return text
    }
    if (Array.isArray(item)) {
      const normalized = item.map((entry) => normalize(entry))
      if (key === 'requirements') {
        return (normalized as Array<{ dayOfWeek: number, label: string }>).sort((left, right) => left.dayOfWeek - right.dayOfWeek
          || left.label.localeCompare(right.label) || JSON.stringify(left).localeCompare(JSON.stringify(right)))
      }
      return normalized
    }
    if (item && typeof item === 'object') return Object.fromEntries(Object.entries(item).sort(([a], [b]) => a.localeCompare(b)).map(([key, entry]) => [key, normalize(entry, key)]))
    return item
  }
  const { idempotencyKey: _key, expectedVersionId: _version, ...configuration } = value
  void _key
  void _version
  return JSON.stringify(normalize(configuration))
}

function RouteEditor({ deleting, workspace, onClose, onSaved, route }: {
  deleting: boolean; workspace: PatrolWorkspace; onClose: () => void; onSaved: (saved: PatrolRoute) => void; route: PatrolRoute | null
}) {
  const { locations } = workspace
  const activeLinks = workspace.assignments.filter((assignment) => assignment.routeId === route?.id && assignment.status === 'active').length
  const queryClient = useQueryClient()
  const restoring = route?.status === 'archived'
  const makeDraft = (source: PatrolRoute): PatrolRouteInput => ({
    ...routeToInput(source), status: deleting ? 'archived' : source.status === 'archived' ? 'draft' : source.status,
  })
  const [draft, setDraft] = useState<PatrolRouteInput>(() => route ? makeDraft(route) : emptyRoute())
  const [reviewVersion, setReviewVersion] = useState(route?.versionNumber)
  const [confirmation, setConfirmation] = useState('')
  const [stage, setStage] = useState<'editing' | 'saving' | 'uncertain' | 'refreshing' | 'refresh-needed' | 'conflict'>('editing')
  const [feedback, setFeedback] = useState('')
  const pendingSave = useRef<{ input: PatrolRouteInput, routeId: string | null } | null>(null)
  const running = useRef(false)
  const mutation = useMutation({ mutationFn: savePatrolRoute })
  const busy = stage === 'saving' || stage === 'refreshing'
  const locked = stage !== 'editing'
  const canClose = !busy && stage !== 'uncertain' && stage !== 'refresh-needed'
  const properties = [...new Map(locations.map((location) => [location.siteId, location])).values()]
  const activationIssues = draft.stops.flatMap((stop, index) => routeStopIssues(stop, locations).map((issue) => `Stop ${index + 1}: ${issue}`))
  const reasonMin = deleting ? 8 : 5
  const invalidReason = draft.changeReason.trim().length < reasonMin
  const blocked = invalidReason || (deleting
    ? !draft.id || confirmation.trim() !== draft.name.trim()
    : draft.status === 'active' && (activationIssues.length > 0 || !draft.stops.length))
  const refreshWorkspace = async () => {
    await queryClient.invalidateQueries({ queryKey: ['patrol-workspace'], refetchType: 'none' })
    return queryClient.fetchQuery({ queryKey: ['patrol-workspace'], queryFn: getPatrolWorkspace, staleTime: 0 })
  }
  const verifySaved = async () => {
    const pending = pendingSave.current
    if (!pending?.routeId) return
    setStage('refreshing')
    try {
      const latest = await refreshWorkspace()
      const saved = latest.routes.find((item) => item.id === pending.routeId)
      const expected = saved && pending.input.id === null && isAllocatedPatrolRouteCode(pending.input.name, saved.code)
        ? { ...pending.input, code: saved.code } : pending.input
      if (!saved || (pending.input.id && saved.id !== pending.input.id) || saved.versionId === pending.input.expectedVersionId
        || routeConfiguration({ ...routeToInput(saved), changeReason: saved.changeReason, id: pending.input.id }) !== routeConfiguration(expected)) {
        throw new Error('The saved version is not the current workspace version.')
      }
      onSaved(saved)
      onClose()
    } catch {
      setStage('refresh-needed')
      setFeedback('The server accepted this save, but the saved route could not be confirmed in the current workspace. Refresh the saved route; do not submit another version.')
    }
  }
  const save = async () => {
    if (running.current || (stage !== 'editing' && stage !== 'uncertain')) return
    if (stage === 'editing' && blocked) return
    running.current = true
    pendingSave.current ??= { input: structuredClone({ ...draft, changeReason: draft.changeReason.trim() }), routeId: null }
    setStage('saving')
    setFeedback('Saving this exact route version. Existing assignments are not changed.')
    try {
      pendingSave.current.routeId = await mutation.mutateAsync(pendingSave.current.input)
      await verifySaved()
    } catch (error) {
      const kind = error instanceof PatrolRouteSaveError ? error.kind : 'uncertain'
      setFeedback(error instanceof Error ? error.message : 'The save outcome could not be confirmed. Retry the same save request.')
      if (kind === 'rejected') {
        if (deleting) setFeedback('The route could not be archived. Check route management access and review the saved property and post links in Edit route. No route details were removed.')
        pendingSave.current = null
        setDraft((current) => ({ ...current, idempotencyKey: crypto.randomUUID() }))
        setStage('editing')
      } else setStage(kind === 'conflict' ? 'conflict' : 'uncertain')
    } finally {
      running.current = false
    }
  }
  const loadLatest = async () => {
    if (running.current) return
    running.current = true
    const acceptedSave = stage === 'refresh-needed'
    const targetId = pendingSave.current?.routeId ?? draft.id
    setStage('refreshing')
    try {
      const latest = await refreshWorkspace()
      const current = targetId ? latest.routes.find((item) => item.id === targetId) : null
      if (targetId && !current) throw new Error('This route is not present in the refreshed workspace. The save has not been reconciled; retry the read or contact Operations.')
      if (current && (current.status === 'archived') !== restoring) {
        setStage('conflict')
        setFeedback('The archive status changed. Close this editor and review the current or archived routes before continuing.')
        return
      }
      setDraft(current ? makeDraft(current) : { ...draft, idempotencyKey: crypto.randomUUID() })
      setReviewVersion(current?.versionNumber)
      setConfirmation('')
      pendingSave.current = null
      setFeedback(deleting ? 'The route changed. Review the latest version, then confirm the name and reason again.' : acceptedSave
        ? 'The earlier save was accepted. The latest route is now loaded for review and may include later changes. Review every stop and enter a new change reason before saving again.'
        : 'Latest route loaded. Review every stop and enter the change reason before saving.')
      setStage('editing')
    } catch (error) {
      setFeedback(error instanceof Error ? error.message : 'The latest route could not be loaded.')
      setStage(acceptedSave ? 'refresh-needed' : 'conflict')
    } finally {
      running.current = false
    }
  }
  const updateStop = (index: number, changes: Partial<PatrolRouteInput['stops'][number]>) => setDraft((current) => ({ ...current, stops: current.stops.map((stop, stopIndex) => stopIndex === index ? { ...stop, ...changes } : stop) }))
  const addStop = () => setDraft((current) => ({ ...current, stops: [...current.stops, emptyRoute().stops[0]] }))
  const addRequirement = (stopIndex: number) => updateStop(stopIndex, { requirements: [...draft.stops[stopIndex].requirements, { dayOfWeek: 1, label: 'Night patrol', minimumSpacingMinutes: null, requiredHits: 1, sequenceRequired: false, status: 'active', windowEnd: null, windowStart: null }] })
  const updateRequirement = (stopIndex: number, requirementIndex: number, changes: Partial<PatrolRouteInput['stops'][number]['requirements'][number]>) => updateStop(stopIndex, { requirements: draft.stops[stopIndex].requirements.map((requirement, index) => index === requirementIndex ? { ...requirement, ...changes } : requirement) })

  return <ModalDialog busy={busy} busyLabel="Saving a new audited route version..." className={deleting ? undefined : 'patrol-route-dialog'}
    description={deleting
      ? 'This archives the route so it cannot be assigned to new shifts. Current assignments, reports and history stay intact. You can restore it from Archived routes.'
      : 'Saving creates a new route version. Existing assignments and historical patrol records remain unchanged.'}
    dismissible={canClose} onClose={onClose} title={deleting ? `Delete ${draft.name}?` : restoring ? `Restore ${route.name}` : draft.id ? `Edit ${route?.name ?? draft.name}` : 'Build patrol route'}>
    <form className="patrol-form" onSubmit={(event) => { event.preventDefault(); void save() }}>
      <fieldset className="patrol-form patrol-route-fields patrol-form--wide" disabled={locked}>
      {activeLinks > 0 && (deleting || restoring) ? <p className="inline-alert patrol-form--wide" role="status">
        {activeLinks} active {activeLinks === 1 ? 'assignment in this workspace keeps its' : 'assignments in this workspace keep their'} original route version and hit requirements.
      </p> : null}
      {deleting ? <>
        <p className="patrol-form--wide">{draft.code} · Version {reviewVersion} · {draft.stops.length} {draft.stops.length === 1 ? 'stop' : 'stops'}</p>
        {draft.stops.length ? <details className="patrol-form--wide"><summary>Review route stops</summary><ol>{draft.stops.map((stop) => <li key={stop.stableKey}>{stop.locationLabel}</li>)}</ol></details> : null}
        <label className="patrol-form--wide"><span>Type “{draft.name}” to confirm</span><input autoComplete="off" required value={confirmation} onChange={(event) => setConfirmation(event.target.value)} /></label>
        <label className="patrol-form--wide"><span>Reason for deleting this route (at least {reasonMin} characters)</span><textarea minLength={reasonMin} maxLength={500} required rows={2} value={draft.changeReason} onChange={(event) => setDraft({ ...draft, changeReason: event.target.value })} /></label>
      </> : <>
      {restoring ? <p className="patrol-form--wide">Review the stops and choose a status. Draft keeps the route unavailable for new assignments. To change shared route details, use Edit route after restoring.</p> : null}
      <label><span>Route name</span><input disabled={restoring} onChange={(event) => {
        const name = event.target.value
        setDraft({ ...draft, name, code: draft.id ? draft.code : name.trim() ? patrolRouteCode(name) : '' })
      }} required value={draft.name} /></label>
      <label><span>Route code</span><input aria-label="Route code" disabled={restoring} readOnly placeholder="Generated from the route name" value={draft.code} />
        <small>{draft.id ? 'This permanent code stays the same when the route is renamed.' : 'Generated automatically. A number is added on save if this code is taken.'}</small>
      </label>
      <label><span>Route status</span><select onChange={(event) => setDraft({ ...draft, status: event.target.value as PatrolRouteInput['status'] })} value={draft.status}><option value="draft">Draft</option><option value="active">Active</option><option value="paused">Paused</option></select></label>
      <label><span>Operational time zone</span><select disabled={restoring} onChange={(event) => setDraft({ ...draft, timeZone: event.target.value })} value={draft.timeZone}><option value="America/New_York">Eastern</option><option value="America/Chicago">Central</option><option value="America/Denver">Mountain</option><option value="America/Los_Angeles">Pacific</option></select></label>
      <label><span>Effective from (optional)</span><input onChange={(event) => setDraft({ ...draft, effectiveFrom: event.target.value || null })} type="date" value={draft.effectiveFrom ?? ''} /></label>
      <label><span>Effective through (optional)</span><input onChange={(event) => setDraft({ ...draft, effectiveThrough: event.target.value || null })} type="date" value={draft.effectiveThrough ?? ''} /></label>
      <label className="patrol-check"><input disabled={restoring} checked={draft.requiresArmed} onChange={(event) => setDraft({ ...draft, requiresArmed: event.target.checked })} type="checkbox" /><span>Armed route</span></label>
      <label className="patrol-form--wide"><span>Change reason</span><input minLength={reasonMin} onChange={(event) => setDraft({ ...draft, changeReason: event.target.value })} placeholder={`Why this version is needed (at least ${reasonMin} characters)`} required value={draft.changeReason} /></label>

      <section className="patrol-route-stops patrol-form--wide">
        <div className="patrol-section-heading"><div><p className="eyebrow">Stops & requirements</p><h3>{draft.stops.length} route stop{draft.stops.length === 1 ? '' : 's'}</h3></div><button className="secondary-button" onClick={addStop} type="button"><Plus aria-hidden="true" size={17} />Add stop</button></div>
        {draft.stops.map((stop, stopIndex) => <details className="patrol-stop-editor" key={stop.stableKey}>
          <summary><span>Stop {stopIndex + 1}</span><strong>{stop.locationLabel || 'New patrol stop'}<small className="patrol-stop-readiness">{routeStopIssues(stop, locations).length ? 'Setup needed' : 'Ready to activate'}</small></strong></summary>
          <p className="patrol-empty-inline">{routeStopIssues(stop, locations).length ? `Setup needed: ${routeStopIssues(stop, locations).join(' ')}` : 'Property linked · weekly requirements ready'}</p>
          <div className="patrol-stop-editor-body"><header>{draft.stops.length > 1 ? <button className="text-button text-button--danger" onClick={() => setDraft({ ...draft, stops: draft.stops.filter((_, index) => index !== stopIndex) })} type="button">Remove this stop</button> : <span />}</header>
          <div className="patrol-stop-grid">
            <label className="patrol-stop-location-link"><span>Property</span><select onChange={(event) => {
              const location = properties.find((item) => item.siteId === event.target.value)
              updateStop(stopIndex, location ? {
                addressLine1: location.addressLine1, city: location.city, locationLabel: location.siteName,
                postId: null, postalCode: location.postalCode, region: location.region, siteId: location.siteId,
              } : { postId: null, siteId: null })
            }} value={stop.siteId ?? ''}><option value="">Not linked / draft only</option>{stop.siteId && !properties.some((item) => item.siteId === stop.siteId) ? <option value={stop.siteId}>Previously linked property — unavailable</option> : null}{properties.map((location) => <option key={location.siteId} value={location.siteId}>{location.siteName}{location.siteCode ? ` (${location.siteCode})` : ''}</option>)}</select></label>
            <label><span>Post (optional)</span><select disabled={!stop.siteId} onChange={(event) => updateStop(stopIndex, { postId: event.target.value || null })} value={stop.postId ?? ''}><option value="">Entire property / no specific post</option>{stop.postId && !locations.some((item) => item.siteId === stop.siteId && item.postId === stop.postId) ? <option value={stop.postId}>Previously linked post — unavailable</option> : null}{locations.filter((item) => item.siteId === stop.siteId && item.postId).map((location) => <option key={location.postId} value={location.postId ?? ''}>{location.postName}</option>)}</select></label>
            <p className="patrol-empty-inline">{stop.siteId ? `Linked client: ${properties.find((item) => item.siteId === stop.siteId)?.clientName ?? 'Connection unavailable'}` : 'Link the property to route reports to its client.'}</p>
            <label><span>Location name</span><input onChange={(event) => updateStop(stopIndex, { locationLabel: event.target.value })} required value={stop.locationLabel} /></label>
            <label><span>Address (optional)</span><input onChange={(event) => updateStop(stopIndex, { addressLine1: event.target.value || null })} placeholder="Add later if unknown" value={stop.addressLine1 ?? ''} /></label>
            <label><span>City</span><input onChange={(event) => updateStop(stopIndex, { city: event.target.value || null })} value={stop.city ?? ''} /></label>
            <label><span>State</span><input maxLength={2} onChange={(event) => updateStop(stopIndex, { region: event.target.value.toUpperCase() || null })} value={stop.region ?? ''} /></label>
            <label><span>Standard video limit</span><select onChange={(event) => updateStop(stopIndex, { standardVideoLimitSeconds: Number(event.target.value) })} value={stop.standardVideoLimitSeconds}><option value={180}>3 minutes</option><option value={300}>5 minutes</option><option value={600}>10 minutes</option><option value={900}>15 minutes</option></select></label>
            <label><span>Incident video limit</span><select onChange={(event) => updateStop(stopIndex, { incidentVideoLimitSeconds: Number(event.target.value) })} value={stop.incidentVideoLimitSeconds}><option value={300}>5 minutes</option><option value={900}>15 minutes</option><option value={1800}>30 minutes</option><option value={3600}>60 minutes</option></select></label>
          </div>
          <div className="patrol-evidence-options"><label className="patrol-check"><input checked={stop.allowPhotos} onChange={(event) => updateStop(stopIndex, { allowPhotos: event.target.checked })} type="checkbox" /><span>Allow photos</span></label><label className="patrol-check"><input checked={stop.allowVideos} onChange={(event) => updateStop(stopIndex, { allowVideos: event.target.checked })} type="checkbox" /><span>Allow videos</span></label><label className="patrol-check"><input checked={stop.requireEvidence} onChange={(event) => updateStop(stopIndex, { requireEvidence: event.target.checked })} type="checkbox" /><span>Require evidence</span></label></div>
          {stop.requireEvidence ? <label><span>Evidence instructions</span><textarea onChange={(event) => updateStop(stopIndex, { evidenceInstructions: event.target.value || null })} placeholder="Tell the guard exactly what must be shown." rows={2} value={stop.evidenceInstructions ?? ''} /></label> : null}
          <label><span>Guard instructions (optional)</span><textarea onChange={(event) => updateStop(stopIndex, { instructions: event.target.value || null })} rows={2} value={stop.instructions ?? ''} /></label>
          <details className="patrol-advanced-controls"><summary>Optional address and location verification</summary><div className="patrol-stop-grid"><label><span>Postal code</span><input onChange={(event) => updateStop(stopIndex, { postalCode: event.target.value || null })} value={stop.postalCode ?? ''} /></label><label><span>Latitude</span><input max={90} min={-90} onChange={(event) => updateStop(stopIndex, { latitude: event.target.value === '' ? null : Number(event.target.value) })} step="any" type="number" value={stop.latitude ?? ''} /></label><label><span>Longitude</span><input max={180} min={-180} onChange={(event) => updateStop(stopIndex, { longitude: event.target.value === '' ? null : Number(event.target.value) })} step="any" type="number" value={stop.longitude ?? ''} /></label><label><span>Geofence radius</span><input max={5000} min={25} onChange={(event) => updateStop(stopIndex, { geofenceRadiusMeters: event.target.value === '' ? null : Number(event.target.value) })} placeholder="250 meters by default" type="number" value={stop.geofenceRadiusMeters ?? ''} /></label></div></details>
          <div className="patrol-requirement-heading"><strong>Weekly hit requirements</strong><button className="secondary-button secondary-button--compact" onClick={() => addRequirement(stopIndex)} type="button"><Plus aria-hidden="true" size={15} />Add requirement</button></div>
          {stop.requirements.length === 0 ? <p className="patrol-empty-inline">No days configured yet. This stop will not generate required hits.</p> : <div className="patrol-requirement-list">{stop.requirements.map((requirement, requirementIndex) => <article className="patrol-requirement-item" key={`${stop.stableKey}-${requirementIndex}`}><div className="patrol-requirement-row">
            <select aria-label="Day" onChange={(event) => updateRequirement(stopIndex, requirementIndex, { dayOfWeek: Number(event.target.value) })} value={requirement.dayOfWeek}>{dayLabels.map((day, dayIndex) => <option key={day} value={dayIndex}>{day}</option>)}</select>
            <input aria-label="Requirement name" onChange={(event) => updateRequirement(stopIndex, requirementIndex, { label: event.target.value })} value={requirement.label} />
            <input aria-label="Required hits" max={50} min={1} onChange={(event) => updateRequirement(stopIndex, requirementIndex, { requiredHits: Number(event.target.value) })} type="number" value={requirement.requiredHits} />
            <select aria-label="Requirement status" onChange={(event) => updateRequirement(stopIndex, requirementIndex, { status: event.target.value as 'active' | 'paused' })} value={requirement.status}><option value="active">Active</option><option value="paused">On hold</option></select>
            <button aria-label="Remove requirement" className="text-button text-button--danger" onClick={() => updateStop(stopIndex, { requirements: stop.requirements.filter((_, index) => index !== requirementIndex) })} type="button">Remove</button>
          </div><details className="patrol-requirement-advanced"><summary>Optional time window, spacing, and sequence</summary><div><label><span>Start time</span><input onChange={(event) => updateRequirement(stopIndex, requirementIndex, { windowStart: event.target.value || null })} type="time" value={requirement.windowStart ?? ''} /></label><label><span>End time</span><input onChange={(event) => updateRequirement(stopIndex, requirementIndex, { windowEnd: event.target.value || null })} type="time" value={requirement.windowEnd ?? ''} /></label><label><span>Minimum spacing (minutes)</span><input max={720} min={1} onChange={(event) => updateRequirement(stopIndex, requirementIndex, { minimumSpacingMinutes: event.target.value === '' ? null : Number(event.target.value) })} type="number" value={requirement.minimumSpacingMinutes ?? ''} /></label><label className="patrol-check"><input checked={requirement.sequenceRequired} onChange={(event) => updateRequirement(stopIndex, requirementIndex, { sequenceRequired: event.target.checked })} type="checkbox" /><span>Require route sequence</span></label></div></details></article>)}</div>}
        </div></details>)}
      </section>
      </>}
      </fieldset>
      {invalidReason && draft.changeReason.length > 0 ? <p className="patrol-form--wide" role="status">Enter at least {reasonMin} characters, excluding leading and trailing spaces.</p> : null}
      {draft.status === 'active' && activationIssues.length ? <div className="inline-alert patrol-form--wide" role="status"><p>Complete route setup before activating. Incomplete routes can be saved as Draft.</p><ul>{activationIssues.map((issue) => <li key={issue}>{issue}</li>)}</ul></div> : null}
      {feedback ? <div className="inline-alert patrol-form--wide" role={stage === 'saving' || stage === 'refreshing' || stage === 'editing' ? 'status' : 'alert'}>{feedback}</div> : null}
      <div className="modal-actions patrol-form--wide">
        {stage === 'editing' && (deleting
          ? <button className="danger-primary" disabled={blocked} type="submit">Confirm Delete Route</button>
          : <button className="primary-action" disabled={blocked} type="submit"><BadgeCheck aria-hidden="true" size={18} />{restoring ? 'Restore route' : 'Save route version'}</button>)}
        {stage === 'uncertain' ? <button className="primary-action" onClick={() => void save()} type="button">Retry same save</button> : null}
        {stage === 'refresh-needed' ? <><button className="primary-action" onClick={() => { if (!running.current) { running.current = true; void verifySaved().finally(() => { running.current = false }) } }} type="button">Refresh saved route</button><button className="secondary-button" onClick={() => void loadLatest()} type="button">Review latest route</button></> : null}
        {stage === 'conflict' ? <button className="primary-action" onClick={() => void loadLatest()} type="button">Load latest route for review</button> : null}
        <button className="secondary-button" disabled={!canClose} onClick={onClose} type="button">{stage === 'editing' ? 'Cancel' : 'Close editor'}</button>
      </div>
      {stage === 'uncertain' || stage === 'refresh-needed' ? <p className="patrol-empty-inline patrol-form--wide">Keep this editor open until the save is confirmed. The same request is retained here so retrying cannot create an extra version.</p> : null}
    </form>
  </ModalDialog>
}

function Pagination({ page, pageSize, setPage, total }: { page: number, pageSize: number, setPage: (page: number) => void, total: number }) {
  const totalPages = Math.max(1, Math.ceil(total / pageSize))
  if (total <= pageSize) return null
  return <div className="reports-pagination"><button className="secondary-button" disabled={page <= 1} onClick={() => setPage(page - 1)} type="button"><ChevronLeft aria-hidden="true" size={17} />Previous</button><span>Page {page} of {totalPages}</span><button className="secondary-button" disabled={page >= totalPages} onClick={() => setPage(page + 1)} type="button">Next<ChevronRight aria-hidden="true" size={17} /></button></div>
}

// Only the database can verify unexposed history such as punches and reports.
// Do not offer to replace work that is already known to be protected.
function connectionReview(workspace: PatrolWorkspace, issue: ConnectionIssue) {
  const source = workspace.assignments.find(row => row.id === issue.assignmentId)
  const candidates = workspace.scheduleCandidates.filter(row => row.shiftId === issue.targetShiftId)
  const candidate = candidates.find(row => row.employeeId === issue.employeeId)
  const target = candidate ?? candidates[0]
  const serverNow = Date.parse(workspace.serverTimestamp ?? '')
  const now = Number.isFinite(serverNow) ? serverNow : Date.now()
  const retained = Boolean((target && Date.parse(target.startsAt) <= now)
    || (source && (source.status === 'completed' || Date.parse(source.startsAt) <= now || source.hits.length
      || source.makeupObligations.length || source.obligations.some(stop =>
        stop.status !== 'scheduled' || stop.completedHitId || Date.parse(stop.dueStartAt) <= now))))
  const canReview = !retained && workspace.actor.canManageAssignments
    && (!issue.targetShiftId || Boolean(target && workspace.routes.some(route => route.id === issue.routeId && route.status === 'active')))
  return { candidate, target, source, retained, canReview }
}

function ConnectionReviews({ workspace, onReview }: {
  workspace: PatrolWorkspace
  onReview: (issue: ConnectionIssue, employeeId: string) => void
}) {
  const [page, setPage] = useState(1)
  const issues = workspace.continuityIssues ?? []
  const pageSize = 10
  const visiblePage = Math.min(page, Math.max(1, Math.ceil(issues.length / pageSize)))
  if (!issues.length && !workspace.continuityIssuesTruncated) return null
  return <section className="operations-panel" aria-label="Patrol connections needing review">
    <div className="patrol-section-heading"><div><h2>Patrol connections needing review</h2>
      <p>{issues.length} flagged. Only unused future patrols can be replaced or closed. Existing reports, time entries and visits are protected.</p>
    </div></div>
    {issues.slice((visiblePage - 1) * pageSize, visiblePage * pageSize).map(issue => {
      const { candidate, target, source, retained, canReview } = connectionReview(workspace, issue)
      return <article className="inline-alert" key={issue.id}>
        <strong>{issue.employeeName} · {issue.routeName}</strong>
        {target ? <p>Published shift: {formatPatrolDateTime(target.startsAt, target.timeZone)}</p>
          : source && <p>Original shift: {formatPatrolDateTime(source.startsAt, source.timeZone)}</p>}
        <p>{continuityReason(issue.reason)}</p>
        {retained ? <p>Retained history · Read only. The shift has started or has recorded work. Review the original patrol with Operations.</p>
          : canReview ? <button className="secondary-button" type="button"
            onClick={() => onReview(issue, candidate?.employeeId ?? '')}>Review connection</button>
            : <p>Ask an assignment manager to confirm the current employee, published shift and route.</p>}
      </article>
    })}
    <Pagination page={visiblePage} pageSize={pageSize} setPage={setPage} total={issues.length} />
    {workspace.continuityIssuesTruncated ? <p role="status">More connections need review. Resolve the listed items and refresh to see the next group.</p> : null}
  </section>
}

function MakeupQueueRows({ items, emptyMessage, mayAssign, onAssign, status }: {
  items: readonly PatrolMakeupQueueItem[]
  emptyMessage: string
  mayAssign: (item: PatrolMakeupQueueItem) => boolean
  onAssign: (id: string) => void
  status: string
}) {
  const [page, setPage] = useState(1)
  const pageSize = 10
  const visiblePage = Math.min(page, Math.max(1, Math.ceil(items.length / pageSize)))
  const visibleItems = items.slice((visiblePage - 1) * pageSize, visiblePage * pageSize)
  return <>
    {visibleItems.map((item) => <div className="patrol-operation-row" key={item.obligationId}>
      <div><strong>{item.locationLabel}</strong><span>{item.routeName} · {item.employeeName} · {formatMakeupServiceDate(item.serviceDate)}</span></div>
      {mayAssign(item)
        ? <button className="secondary-button" onClick={() => onAssign(item.obligationId)} type="button">Assign makeup</button>
        : <span className="patrol-status patrol-status--missed">{status}</span>}
    </div>)}
    {items.length === 0 ? <p className="patrol-empty-inline">{emptyMessage}</p> : null}
    <Pagination page={visiblePage} pageSize={pageSize} setPage={setPage} total={items.length} />
  </>
}

function PatrolMakeupPanel({ recent, older, workspace, onAssign }: {
  recent: readonly PatrolMakeupQueueItem[]
  older: readonly PatrolMakeupQueueItem[]
  workspace: PatrolWorkspace
  onAssign: (id: string) => void
}) {
  const [olderSearch, setOlderSearch] = useState('')
  const olderTerm = olderSearch.trim().toLowerCase()
  const olderResults = olderTerm ? older.filter((item) => matchesOlderMakeupSearch(item, olderTerm)) : older
  return <section className="operations-panel patrol-makeup-panel" aria-labelledby="patrol-makeup-heading">
    <div className="patrol-section-heading">
      <div><p className="eyebrow">Exception queue</p><h2 id="patrol-makeup-heading">Missed hits awaiting makeup</h2><p>Hits due in the last 14 days.</p></div>
      <span className="patrol-count" aria-label={`${recent.length} recent unresolved`}>{recent.length}</span>
    </div>
    <MakeupQueueRows
      items={recent}
      emptyMessage="No recent missed patrol hits are waiting for makeup."
      mayAssign={() => workspace.actor.canManageExceptions}
      onAssign={onAssign}
      status="Awaiting assignment"
    />
    <details className="patrol-makeup-history">
      <summary>Older missed hits · {older.length} unresolved</summary>
      <p className="patrol-makeup-history__note">More than 14 days past due. These hits remain missed and unresolved.</p>
      <div className="patrol-form patrol-makeup-history__search"><label>
        <span>Search older missed hits</span>
        <input onChange={(event) => setOlderSearch(event.target.value)} placeholder="Property, route, guard, or date" type="search" value={olderSearch} />
      </label></div>
      <MakeupQueueRows
        key={olderTerm}
        items={olderResults}
        emptyMessage={older.length ? 'No older missed hits match your search.' : 'No older missed hits are unresolved.'}
        mayAssign={(item) => workspace.actor.canManageExceptions && workspace.assignments.some((assignment) => assignment.id === item.assignmentId)}
        onAssign={onAssign}
        status="Unresolved"
      />
    </details>
  </section>
}

export function PatrolPage() {
  const queryClient = useQueryClient()
  const session = useQuery({ queryKey: ['session-context'], queryFn: getSessionContext, enabled: false })
  const navigate = useNavigate()
  const { patrolTab } = useParams<{ patrolTab?: string }>()
  const requestedTab: PatrolTab = patrolTab === 'my-patrol' || patrolTab === 'operations' || patrolTab === 'recovery' || patrolTab === 'routes' ? patrolTab : 'overview'
  const [search, setSearch] = useRecoveredSearch('PatrolPage')
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState<(typeof pageSizes)[number]>(10)
  const { scopeKey } = useScopedRecovery()
  const [hitTarget, setHitTargetValue] = useState<(HitTarget & { scopeKey: string }) | null>(null)
  const [routeTarget, setRouteTargetValue] = useState<PatrolRoute | null | undefined>(undefined)
  const [deletingRoute, setDeletingRoute] = useState(false)
  const [showArchived, setShowArchived] = useState(false)
  const [routeOwnerId, setRouteOwnerId] = useState<string | null>(null)
  const [routeNotice, setRouteNotice] = useState('')
  const setHitTarget = (target: HitTarget | null) => {
    if (!target || openPatrol(target.assignment)) setHitTargetValue(target && { ...target, scopeKey })
  }
  const [linkRouteId, setLinkRouteId] = useState('')
  const [linkCandidate, setLinkCandidate] = useState('')
  const [continuityTarget, setContinuityTarget] = useState<ConnectionIssue | null>(null)
  const [continuityOwnerId, setContinuityOwnerId] = useState<string | null>(null)
  const [continuityEmployeeId, setContinuityEmployeeId] = useState('')
  const [continuityReviewReason, setContinuityReviewReason] = useState('')
  const [operationStatus, setOperationStatus] = useState<PatrolOperationFilter>('all')
  const [makeupAssignment, setMakeupAssignment] = useState('')
  const [makeupTarget, setMakeupTarget] = useState<string | null>(null)
  const [makeupReason, setMakeupReason] = useState('Missed patrol hit assigned for documented makeup completion.')
  const [unlinkTarget, setUnlinkTarget] = useState<PatrolAssignment | null>(null)
  const [unlinkReason, setUnlinkReason] = useState('')

  const workspaceQuery = useQuery({ queryKey: ['patrol-workspace'], queryFn: getPatrolWorkspace, enabled: isSupabaseConfigured,
    refetchOnReconnect: 'always', refetchOnWindowFocus: true })
  const setRouteTarget = (target: PatrolRoute | null | undefined, deleting = false) => {
    setDeletingRoute(deleting)
    if (target !== undefined) setRouteNotice('')
    setRouteOwnerId(workspaceQuery.data?.actor.employeeId ?? null)
    setRouteTargetValue(target)
  }
  const readinessQuery = useQuery({ queryKey: ['patrol-release-readiness'], queryFn: getPatrolReleaseReadiness, enabled: workspaceQuery.data?.actor.canManageRoutes === true })
  const linkMutation = useMutation({
    mutationFn: async () => {
      const candidate = findPatrolScheduleCandidate(workspaceQuery.data?.scheduleCandidates ?? [], linkCandidate)
      if (!candidate) throw new Error('Choose an assigned published shift.')
      return linkPatrolRouteShift(linkRouteId, candidate.shiftId, candidate.employeeId)
    },
    onSuccess: async () => { setLinkCandidate(''); await queryClient.invalidateQueries({ queryKey: ['patrol-workspace'] }) },
  })
  const unlinkMutation = useMutation({
    mutationFn: async () => {
      if (!unlinkTarget || !canUnlinkFuturePatrol(unlinkTarget)) throw new Error('Choose an unused future patrol assignment to unlink.')
      return unlinkPatrolRouteShift(unlinkTarget.id, unlinkTarget.shiftId, unlinkReason)
    },
    onSuccess: async () => {
      setUnlinkTarget(null)
      setUnlinkReason('')
      setRouteNotice('The unused patrol route was unlinked. The published shift is unchanged.')
      await queryClient.invalidateQueries({ queryKey: ['patrol-workspace'] })
    },
  })
  const continuityMutation = useMutation({
    mutationFn: async () => {
      const current = workspaceQuery.data
      if (!current || !continuityTarget || continuityOwnerId !== current.actor.employeeId) throw new Error('Reopen this review from the current account.')
      const issue = current.continuityIssues?.find(row => row.id === continuityTarget.id)
      if (!issue || !connectionReview(current, issue).canReview) throw new Error('This connection has changed or is now protected. Refresh the review list.')
      return reconcilePatrolScheduleConnection(continuityTarget.id, continuityTarget.targetShiftId ? continuityEmployeeId : null, continuityReviewReason)
    },
    onSuccess: async (result) => {
      setContinuityTarget(null)
      setRouteNotice(result.status === 'closed' ? 'Unworked patrol closed. Its original assignment and audit history remain retained.' : 'Patrol reconnected to the reviewed current assignment. Original records remain retained.')
      await queryClient.invalidateQueries({ queryKey: ['patrol-workspace'] })
    },
  })
  const makeupMutation = useMutation({
    mutationFn: () => assignPatrolMakeup(makeupTarget ?? '', makeupAssignment, makeupReason),
    onSuccess: async () => { setMakeupTarget(null); await queryClient.invalidateQueries({ queryKey: ['patrol-workspace'] }) },
  })
  const evidenceMutation = useMutation({
    mutationFn: ({ action, id }: { action: 'preview' | 'download', id: string }) => openPatrolEvidence(id, action),
  })

  const workspace = workspaceQuery.data
  const makeupQueue = usePatrolMakeupQueue(workspace?.actor.canViewOperations ? workspace.makeupQueue : emptyPatrolMakeupQueue)
  const tab: PatrolTab = (requestedTab === 'operations' && !workspace?.actor.canViewOperations)
    || (requestedTab === 'recovery' && !workspace?.actor.canManageAssignments)
    || (requestedTab === 'routes' && !workspace?.actor.canManageRoutes)
    ? 'overview'
    : requestedTab
  const term = search.trim().toLowerCase()
  const [trainingSearch, setTrainingSearch] = useState(false)
  const searchReceipts = tab === 'operations' && workspace?.actor.canManageExceptions === true
    && session.data?.employeeId === workspace.actor.employeeId && !session.data?.trainingWindow
    && /^pat-\d{8}-\d+(-s\d+)?$/i.test(term)
  const submissions = useQuery({
    enabled: searchReceipts, gcTime: 0, retry: false,
    queryKey: ['patrol-submissions', workspace?.actor.employeeId, trainingSearch, searchReceipts ? term : null],
    queryFn: () => findPatrolSubmissions(term, trainingSearch),
  })
  const matches = searchReceipts && submissions.isSuccess && !submissions.isFetching ? submissions.data : undefined
  const operationNow = Date.now()
  const filteredAssignments = useMemo(() => (workspace?.assignments ?? []).filter((assignment) => {
    if (searchReceipts) return matches?.some(row => row.assignmentId === assignment.id)
    const operationState = getPatrolOperationState(assignment, operationNow)
    return !term || `${assignment.routeName} ${assignment.employeeName} ${assignment.serviceDate} ${patrolOperationLabels[operationState]}`.toLowerCase().includes(term)
  }), [operationNow, term, workspace?.assignments, searchReceipts, matches])
  // An Operations user may have recorded an observation on this assignment.
  // Only the assigned officer's work belongs in their own drafts, progress,
  // evidence library and signatures. Leave the Operations projection intact.
  const ownAssignments = filteredAssignments.filter(assignment => assignment.employeeId === workspace?.actor.employeeId)
    .map(assignment => ({ ...assignment, hits: assignment.hits.filter(hit => hit.officerFiled !== false) }))
  const operationsAssignments = operationTeams(tab === 'operations' ? workspace?.assignments ?? [] : [], operationNow)
    .filter(({ members, state }) => {
      if (operationStatus !== 'all' && state !== operationStatus) return false
      if (searchReceipts) return members.some(member => matches?.some(row => row.assignmentId === member.id))
      return !term || members.some(member => `${member.routeName} ${member.employeeName} ${member.serviceDate} ${patrolOperationLabels[state]}`.toLowerCase().includes(term))
    })
  const visibleOperations = operationsAssignments.slice((page - 1) * pageSize, page * pageSize)
  const filteredRoutes = (workspace?.routes ?? []).filter((route) => (route.status === 'archived') === showArchived && (!term || `${route.name} ${route.code} ${route.status} ${route.stops.map((stop) => stop.locationLabel).join(' ')}`.toLowerCase().includes(term)))
  const currentItems = tab === 'routes' ? filteredRoutes : ownAssignments
  const visibleItems = currentItems.slice((page - 1) * pageSize, page * pageSize)

  if (!isSupabaseConfigured) return <div className="page page--patrol"><DataStatePanel icon={DatabaseZap} title="Patrol needs the secure connection" tone="setup"><p>Patrol becomes available after the protected data connection is restored.</p></DataStatePanel></div>
  if (workspaceQuery.isPending) return <div className="page page--patrol"><DataStatePanel icon={MapPinned} title="Loading Patrol operations"><p>Checking route versions, assigned shifts, hit requirements, and protected evidence.</p></DataStatePanel></div>
  if (workspaceQuery.isError && !workspace) return <div className="page page--patrol"><DataStatePanel icon={ShieldAlert} title="Patrol unavailable" tone="error"><p>{workspaceQuery.error.message}</p></DataStatePanel></div>
  if (!workspace) return null

  const makeupSourceAssignment = workspace.assignments.find((assignment) => assignment.id === workspace.makeupQueue.find((item) => item.obligationId === makeupTarget)?.assignmentId)
  const makeupEligibleAssignments = workspace.assignments.filter((assignment) => assignment.status === 'active'
    && assignment.routeVersionId === makeupSourceAssignment?.routeVersionId
    && new Date(assignment.endsAt).getTime() >= Date.now())

  const showFilingProgress = tab === 'my-patrol' || !workspace.actor.canViewOperations
  const metrics = showFilingProgress ? ownAssignments : workspace.assignments
  const slots = new Map<string, PatrolObligation['status']>()
  for (const assignment of metrics) for (const stop of assignment.obligations) {
    const key = assignment.sharedPatrolId
      ? [assignment.sharedPatrolId, stop.stopId, stop.requirementId, stop.hitNumber].join(':') : stop.id
    if (slots.get(key) === 'completed') continue
    const recorded = showFilingProgress && (filed(assignment, stop) || sharedFiling(stop))
    slots.set(key, showFilingProgress ? (recorded ? 'completed' : stop.status) : operationCredit(stop))
  }
  const allObligations = Array.from(slots.values(), status => ({ status }))
  const required = allObligations.length
  const completed = allObligations.filter((item) => item.status === 'completed').length
  const missed = allObligations.filter((item) => item.status === 'missed').length
  const activeAssignments = new Set(metrics.filter(assignment => assignment.status === 'active')
    .map(assignment => assignment.sharedPatrolId ?? assignment.id)).size
  const selectedLinkCandidate = findPatrolScheduleCandidate(workspace.scheduleCandidates, linkCandidate)
  const selectedLinkRoute = workspace.routes.find((route) => route.id === linkRouteId && route.status === 'active')
  const existingCandidateAssignments = selectedLinkCandidate ? workspace.assignments.filter((assignment) => assignment.shiftId === selectedLinkCandidate.shiftId && assignment.employeeId === selectedLinkCandidate.employeeId) : []
  const needsRouteReconciliation = existingCandidateAssignments.some((assignment) => assignment.routeId === selectedLinkRoute?.id && assignment.routeVersionId !== selectedLinkRoute.versionId)

  const changeTab = (next: PatrolTab) => {
    setPage(1)
    setSearch('')
    setOperationStatus('all')
    navigate(next === 'overview' ? '/patrol' : `/patrol/${next}`, { replace: true })
  }
  return <div className="page page--patrol patrol-workspace">
    {routeNotice ? <div className="inline-alert" role="status">{routeNotice}</div> : null}
    {workspaceQuery.isError ? <div className="inline-alert" role="alert">The workspace could not refresh. Previously loaded information remains visible; a saved change is not confirmed until refresh succeeds.</div> : null}
    <section className="page-intro patrol-intro">
      <div><p className="eyebrow">Operations</p><h1>Patrol Command Center</h1><p className="page-summary">Run assigned patrols, document every hit, manage versioned routes, and report from one protected workspace.</p></div>
      <div className="access-note"><Shield aria-hidden="true" size={19} /><span>Protected Patrol workspace<br /><small>Schedule-linked · audited · private evidence</small></span></div>
    </section>

    <section className="patrol-metrics" aria-label="Patrol status">
      <article><RouteIcon aria-hidden="true" /><div><span>Active assignments</span><strong>{activeAssignments}</strong><small>Schedule-linked patrols</small></div></article>
      <article><ClipboardCheck aria-hidden="true" /><div><span>Required hits</span><strong>{required}</strong><small>In the current workspace window</small></div></article>
      <article className="patrol-metric--success"><CheckCircle2 aria-hidden="true" /><div><span>Completed</span><strong>{completed}</strong><small>{showFilingProgress ? 'Required visits filed' : 'Service credit recorded'}</small></div></article>
      <article className={missed ? 'patrol-metric--danger' : ''}><AlertTriangle aria-hidden="true" /><div><span>Missed</span><strong>{missed}</strong><small>Available for makeup review</small></div></article>
    </section>

    <nav className="patrol-tabs" aria-label="Patrol workspace">
      <button className={tab === 'overview' ? 'is-active' : ''} onClick={() => changeTab('overview')} type="button">Overview</button>
      <button className={tab === 'my-patrol' ? 'is-active' : ''} onClick={() => changeTab('my-patrol')} type="button">My Patrol</button>
      {workspace.actor.canViewOperations ? <button className={tab === 'operations' ? 'is-active' : ''} onClick={() => changeTab('operations')} type="button">Operations</button> : null}
      {workspace.actor.canManageAssignments ? <button className={tab === 'recovery' ? 'is-active' : ''} onClick={() => changeTab('recovery')} type="button">Vacancy Recovery</button> : null}
      {workspace.actor.canManageRoutes ? <button className={tab === 'routes' ? 'is-active' : ''} onClick={() => changeTab('routes')} type="button">Routes & Requirements</button> : null}
    </nav>

    {tab === 'overview' ? <>
      <section className="patrol-overview-grid">
        <article className="operations-panel patrol-priority-panel"><div className="patrol-section-heading"><div><p className="eyebrow">Assigned work</p><h2>My active patrols</h2></div><button className="secondary-button" onClick={() => changeTab('my-patrol')} type="button">Open My Patrol</button></div>
          {ownAssignments.length === 0 ? <p className="patrol-empty-inline">No patrol route is currently connected to one of your published shifts.</p> : ownAssignments.slice(0, 5).map((assignment) => <button className="patrol-overview-row" key={assignment.id} onClick={() => changeTab('my-patrol')} type="button"><span><strong>{assignment.routeName}</strong><small>{formatPatrolDateTime(assignment.startsAt, assignment.timeZone)}</small></span><span>{percentComplete(assignment)}% complete</span></button>)}
        </article>
        {workspace.actor.canViewOperations ? <article className="operations-panel patrol-priority-panel">
          <div className="patrol-section-heading"><div><p className="eyebrow">Attention</p><h2>Missed & makeup work</h2></div><button className="secondary-button" onClick={() => changeTab('operations')} type="button">Review queue</button></div>
          {makeupQueue.recent.length === 0 ? <p className="patrol-empty-inline">No recent missed patrol hits are waiting for management review.</p> : makeupQueue.recent.slice(0, 5).map((item) => <div className="patrol-overview-row" key={item.obligationId}><span><strong>{item.locationLabel}</strong><small>{item.routeName} · {item.employeeName}</small></span><span className="patrol-status patrol-status--missed">Missed</span></div>)}
          <p className="patrol-makeup-history__note">Older missed hits: {makeupQueue.older.length} unresolved</p>
        </article> : null}
      </section>
      {session.data?.employeeId === workspace.actor.employeeId && hasAnyEffectivePermission(session.data, patrolActivityReportPermissions) ? (
        <section className="operations-panel patrol-report-callout">
          <FileBarChart aria-hidden="true" size={26} />
          <div><p className="eyebrow">Reporting</p><h2>Patrol Activity report</h2><p>Filter required, completed, missed, extra, incident, location, and evidence records. Export uses a separately audited permission.</p></div>
          <Link className="primary-action" to="/reports/patrolActivity">Open report</Link>
        </section>
      ) : null}
    </> : null}

    {tab !== 'overview' && tab !== 'recovery' ? <section className="workforce-toolbar patrol-toolbar" aria-label="Patrol list controls">
      <label className="search-field search-field--wide"><Search aria-hidden="true" size={19} /><span className="visually-hidden">Search Patrol</span><input onChange={(event) => { setSearch(event.target.value); setPage(1) }} placeholder={tab === 'routes' ? 'Search route, stop, status, or code' : tab === 'operations' ? 'Search PAT number, route, guard, or service date' : 'Search route, guard, or service date'} type="search" value={search} /></label>
      {tab === 'operations' ? <label className="patrol-operation-filter"><span>Status</span><select onChange={(event) => { setOperationStatus(event.target.value as PatrolOperationFilter); setPage(1) }} value={operationStatus}><option value="all">All assignment statuses</option>{Object.entries(patrolOperationLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label> : null}
      <label className="patrol-row-count"><span>Rows</span><select onChange={(event) => { setPageSize(Number(event.target.value) as (typeof pageSizes)[number]); setPage(1) }} value={pageSize}>{pageSizes.map((size) => <option key={size} value={size}>{size}</option>)}</select></label>
      {tab === 'routes' ? <button className="primary-action" onClick={() => setRouteTarget(null)} type="button"><Plus aria-hidden="true" size={18} />Build route</button> : null}
    </section> : null}

    {tab === 'routes' && !showArchived && workspace.actor.canManageRoutes ? (visibleItems as PatrolRoute[]).map((route) => <RouteSetupNotice key={route.id} locations={workspace.locations} route={route} />) : null}

    {tab === 'my-patrol' && ownAssignments.some((assignment) => assignment.continuityStatus === 'review_required') ? <div className="inline-alert" role="status"><strong>Patrol schedule changes need review</strong><p>Existing work stays visible. Operations must confirm these changed connections. You can still record and sign visits:</p><ul>{ownAssignments.filter((assignment) => assignment.continuityStatus === 'review_required').map((assignment) => <li key={assignment.id}>{assignment.routeName} · {formatPatrolDateTime(assignment.startsAt, assignment.timeZone)}</li>)}</ul></div> : null}
    {tab === 'my-patrol' ? <section className="patrol-assignment-list">
      <button type="button" className="secondary-button" disabled={workspaceQuery.isFetching} onClick={() => void workspaceQuery.refetch()}>Refresh My Patrol</button>
      {visibleItems.length === 0 ? <DataStatePanel icon={MapPinned} title="No assigned patrols"><p>Published shifts become workable here after management connects the appropriate patrol route.</p></DataStatePanel> : (visibleItems as PatrolAssignment[]).map((assignment) => <article className="operations-panel patrol-assignment-card" key={assignment.id}>
        <header><div><p className="eyebrow">{assignment.requiresArmed ? 'Armed patrol' : 'Unarmed patrol'}</p><h2>{assignment.routeName}</h2><span>{formatPatrolDateTime(assignment.startsAt, assignment.timeZone)} – {formatPatrolDateTime(assignment.endsAt, assignment.timeZone)}</span></div><div className="patrol-progress"><strong>{percentComplete(assignment)}%</strong><span>complete</span></div></header>
        {assignment.status === 'completed' && <p>This patrol is closed. No new visits can be recorded.</p>}
        {!assignment.obligations.length && !assignment.makeupObligations.length && <p>No stops are available on this assigned revision. Ask Operations to review the route.</p>}
        <div className="patrol-obligation-list">{assignment.obligations.map((obligation) => <div className="patrol-obligation-row" key={obligation.id}>
          <div><strong>{obligation.locationLabel}</strong><span>{obligation.requirementLabel} · Hit {patrolHitNumber(assignment.obligations, obligation)}</span>
            <small>Site time ({assignment.timeZone}) · Opens {checkpointTime(obligation.dueStartAt, assignment.timeZone)} · Due {checkpointTime(obligation.dueEndAt, assignment.timeZone)}</small>
            <small>{obligation.status === 'completed' || filed(assignment, obligation) ? 'Completed and recorded'
              : obligation.status === 'waived' ? 'Waived · no visit performed or required'
              : obligation.status === 'missed' && !outstanding(obligation) ? 'Missed · ask Operations about a makeup visit' : null}</small>
            {outstanding(obligation) && !filed(assignment, obligation) && checkpointDraft(assignment, obligation) && <small>Saved draft · not submitted</small>}
            {obligation.sharedDisputed ? <small>Shared visit disputed. Record your own check if needed.</small>
              : sharedFiling(obligation) && <small>{obligation.sharedCredited ? 'Shared visit credited.' : 'Shared visit filed. Credit pending.'}
                {' '}You can still record your own check.</small>}
          </div>
          {obligation.status === 'completed' || filed(assignment, obligation)
            ? <CheckCircle2 aria-label="Completed" className="patrol-complete-icon" size={22} />
            : <>
              <span className={'patrol-status patrol-status--' + obligation.status}>{obligation.status === 'missed' && outstanding(obligation) ? 'Late' : statusLabel(obligation.status)}</span>
              {openPatrol(assignment) && outstanding(obligation) && <CheckpointActions assignment={assignment} obligation={obligation}
                serverTimestamp={workspace.serverTimestamp} open={repeat => setHitTarget({ assignment, obligation, repeat })} />}
            </>}
        </div>)}</div>
        {openPatrol(assignment) && assignment.hits.filter(hit => hit.status === 'draft' && hit.classification === 'extra' && !hit.obligationId
          && assignment.obligations.some(stop => stop.stopId === hit.stopId)).map(extraDraft => <div className="patrol-obligation-row" key={extraDraft.id}>
          <div><strong>{extraDraft.locationLabel}</strong><small>Extra visit · {extraDraft.extraReason}</small></div>
          <span>Saved draft · not submitted</span>
          <button className="primary-action primary-action--compact" type="button" onClick={() => setHitTarget({ assignment, obligation: null, extraDraft })}>Resume extra visit</button>
        </div>)}
        {assignment.makeupObligations.length ? <section className="patrol-makeup-work"><strong>Assigned makeup work</strong>{assignment.makeupObligations.map((obligation) => <div className="patrol-obligation-row" key={obligation.makeupAssignmentId}>
          <div><strong>{obligation.locationLabel}</strong><span>{obligation.requirementLabel} · Original hit {obligation.hitNumber}</span>
            <small>{obligation.reason} · Missed {obligation.originalServiceDate} by {obligation.originalEmployeeName}</small>
            {checkpointDraft(assignment, obligation) && <small>Saved draft · not submitted</small>}
            {filed(assignment, obligation) && <small>Completed and recorded</small>}
          </div>
          <span className="patrol-status patrol-status--late">Makeup</span>
          {filed(assignment, obligation) ? <CheckCircle2 aria-label="Completed" className="patrol-complete-icon" size={22} />
            : openPatrol(assignment) && obligation.assignmentId === assignment.id
            ? <button className="primary-action primary-action--compact" onClick={() => setHitTarget({ assignment, obligation })} type="button">Complete makeup</button>
            : <small>Makeup unavailable. Ask Operations to review this assignment.</small>}
        </div>)}</section> : null}
        {assignment.hits.map(hit => {
          const files = hit.evidence.filter(evidence => evidence.status === 'stored')
          if (!files.length) return null
          const stop = assignment.obligations.find(item => item.id === hit.obligationId)
          const visit = stop ? 'Hit ' + patrolHitNumber(assignment.obligations, stop) : statusLabel(hit.classification) + ' visit'
          return <section className="patrol-evidence-library" key={hit.id} aria-label={visit + ' evidence'}>
            <strong>{hit.locationLabel} · {visit} · {hit.submittedAt ? formatPatrolDateTime(hit.submittedAt, assignment.timeZone) : 'Draft'} · #{hit.id.slice(0, 8)}</strong>
            {files.map(evidence => <div key={evidence.id}>
              <span>{evidence.kind === 'video' ? <Video aria-hidden="true" size={16} /> : <Camera aria-hidden="true" size={16} />}<span>{evidence.filename}</span></span>
              <div><button className="text-button" disabled={evidenceMutation.isPending}
                onClick={() => evidenceMutation.mutate({ action: 'preview', id: evidence.id })} type="button">View</button>
                <button className="text-button" disabled={evidenceMutation.isPending}
                  onClick={() => evidenceMutation.mutate({ action: 'download', id: evidence.id })} type="button">
                  <Download aria-hidden="true" size={14} />Download</button></div>
            </div>)}
          </section>
        })}
        {evidenceMutation.isError ? <div className="inline-alert" role="alert">{evidenceMutation.error.message}</div> : null}
        <PatrolVisitSignPanel key={assignment.employeeId + assignment.id} assignment={assignment} />
        {openPatrol(assignment) && assignment.obligations.length > 0 && <footer><button className="secondary-button" onClick={() => setHitTarget({ assignment, obligation: null })} type="button"><Plus aria-hidden="true" size={17} />Record extra hit</button></footer>}
      </article>)}
      <Pagination page={page} pageSize={pageSize} setPage={setPage} total={ownAssignments.length} />
    </section> : null}

    {tab === 'operations' && workspace.actor.canViewOperations ? <>
      {searchReceipts && <section className="operations-panel" aria-label="PAT search">
        <h2>Patrol submissions</h2>
        <label><span>Search register</span><select value={trainingSearch ? 'training' : 'production'}
          onChange={event => { setTrainingSearch(event.target.value === 'training'); setPage(1) }}>
          <option value="production">Production</option><option value="training">Training only</option>
        </select></label>
        {submissions.isError ? <p role="alert">Check your patrol review access. <button className="secondary-button" type="button"
          onClick={() => void submissions.refetch()}>Retry search</button></p>
          : !matches ? <p role="status">Checking patrols…</p>
            : !matches.length ? <p>No matching submissions in this register.</p>
              : [...new Set(matches.map(row => row.sharedPatrolId ?? row.assignmentId))].map(key => {
                const team = matches.filter(row => (row.sharedPatrolId ?? row.assignmentId) === key)
                const first = team[0]
                return <article key={key}>
                  <h3>{first.routeName} · {formatMakeupServiceDate(first.serviceDate)}</h3>
                  <p>{first.sharedPatrolId ? 'Shared patrol · ' : ''}{first.sharedCompleted ?? first.completed}/{Math.max(...team.map(row => row.required))} required hits credited</p>
                  {team.map(row => <p key={row.assignmentId}>{row.employeeName} · {row.completed} credited
                    {row.reports.map(report => <span key={report.reportNumber}> · <strong>{report.reportNumber}</strong> · {report.visitCount} signed visits</span>)}
                  </p>)}
                </article>
              })}
      </section>}
      {workspace.actor.canManageExceptions && session.data?.employeeId === workspace.actor.employeeId &&
        !session.data.trainingWindow && <CheckpointReview key={workspace.actor.employeeId}
          viewer={workspace.actor.employeeId} assignments={visibleOperations.flatMap(team => team.members)} />}
      <ConnectionReviews workspace={workspace} key={'review:' + workspace.actor.employeeId} onReview={(issue, employee) => {
        setContinuityOwnerId(workspace.actor.employeeId)
        setContinuityTarget(issue)
        setContinuityEmployeeId(employee)
        setContinuityReviewReason('')
        continuityMutation.reset()
      }} />
      {workspace.actor.canManageAssignments ? <FloatingPatrolProperties key={workspace.actor.employeeId} workspace={workspace} /> : null}
      {workspace.actor.canManageAssignments ? <section className="operations-panel patrol-link-panel"><div className="patrol-section-heading"><div><p className="eyebrow">Scheduled route only</p><h2>Connect route to published shift</h2><p>Use this for a preplanned route with assigned stops. The employee and times come from the published schedule. Use Floating patrol properties above for locations Dispatch can change during a shift.</p></div></div>
        <form className="patrol-link-form" onSubmit={(event) => { event.preventDefault(); if (selectedLinkRoute && !needsRouteReconciliation) linkMutation.mutate() }}><label><span>Active route</span><select onChange={(event) => { setLinkRouteId(event.target.value); linkMutation.reset() }} required value={linkRouteId}><option value="">Choose route</option>{workspace.routes.filter((route) => route.status === 'active').map((route) => <option key={route.id} value={route.id}>{route.name}</option>)}</select></label><label><span>Published assigned shift</span><select onChange={(event) => { setLinkCandidate(event.target.value); linkMutation.reset() }} required value={linkCandidate}><option value="">Choose shift and employee</option>{workspace.scheduleCandidates.map((candidate) => { const value = patrolScheduleCandidateValue(candidate); return <option key={value} value={value}>{candidate.employeeName} · {candidate.siteName ?? candidate.postName ?? 'Scheduled shift'} · {formatPatrolDateTime(candidate.startsAt, candidate.timeZone)}</option> })}</select></label><button className="primary-action" disabled={linkMutation.isPending || !selectedLinkRoute || !linkCandidate || needsRouteReconciliation} type="submit">{linkMutation.isPending ? 'Connecting...' : 'Connect patrol'}</button></form>
        {selectedLinkRoute && workspace.actor.canManageRoutes ? <RouteSetupNotice locations={workspace.locations} route={selectedLinkRoute} /> : null}
        {selectedLinkCandidate && !existingCandidateAssignments.length ? <div className="inline-alert" role="status"><strong>No patrol route is connected to this employee and shift.</strong><p>{selectedLinkCandidate.employeeName} has a published schedule assignment, but that alone does not supply a patrol property list. Confirm the appropriate route, then connect it to this exact employee and shift. Unchanged schedule revisions retain verified connections; changed or unverified assignments need review. Do not grant broader site access to work around a missing route.</p></div> : null}
        {existingCandidateAssignments.length ? <div className="inline-alert" role="status"><p>Existing patrol links for this employee and shift:</p><ul>{existingCandidateAssignments.map((assignment) => <li key={assignment.id}>{assignment.routeName} · {statusLabel(assignment.status)} · Version reference: {assignment.routeVersionId}{canUnlinkFuturePatrol(assignment) ? <> · <button className="text-button" onClick={() => { setUnlinkTarget(assignment); setUnlinkReason(''); unlinkMutation.reset() }} type="button">Unlink route</button></> : null}</li>)}</ul><p>Saving a new route version does not replace these links or combine their properties. Unlink a route before End of Shift when this published shift should no longer require a patrol report.</p></div> : null}
        {needsRouteReconciliation ? <div className="inline-alert" role="alert">This shift retains an earlier version of the selected route. Operations must reconcile the existing assignment before connecting the newer version. Existing patrol history is preserved.</div> : null}
        {linkMutation.isError ? <div className="inline-alert" role="alert">{linkMutation.error.message}</div> : null}{linkMutation.isSuccess ? <div className="form-feedback form-feedback--success" role="status">Patrol requirements were generated from the active route version.</div> : null}
      </section> : null}
      <section className="operations-panel patrol-operations-panel">
        <div className="patrol-section-heading"><div><p className="eyebrow">Live operations</p><h2>Patrol assignments</h2><p>Statuses reflect the schedule window and required-hit completion—not simply the absence of a missed hit.</p></div></div>
        {!visibleOperations.length ? <p className="patrol-empty-inline">No patrol assignments match the current search and status filters.</p>
          : visibleOperations.map(({ key, members, state, credited, required }) => {
            const first = members[0]
            return <div className="patrol-operation-row" key={key}>
              <div>{first.sharedPatrolId ? <><strong>Shared patrol</strong>
                {members.map(member => {
                  const count = member.hits.filter(hit => hit.status === 'submitted' && hit.officerFiled !== false).length
                  return <span key={member.id}>{member.employeeName} · {count} {count === 1 ? 'visit' : 'visits'} filed</span>
                })}
              </> : <strong>{first.employeeName}</strong>}
              <span>{first.routeName} · {formatPatrolDateTime(first.startsAt, first.timeZone)}</span></div>
              <div><strong>{credited}/{required}</strong><span>required hits credited</span></div>
              <span className={`patrol-status patrol-status--${patrolOperationTones[state]}`}>{patrolOperationLabels[state]}</span>
              {workspace.actor.canManageAssignments && members.filter(canUnlinkFuturePatrol).map(member => <button key={member.id}
                className="secondary-button" onClick={() => { setUnlinkTarget(member); setUnlinkReason(''); unlinkMutation.reset() }}
                type="button">Unlink route{first.sharedPatrolId ? ` · ${member.employeeName}` : ''}</button>)}
            </div>
          })}
        <Pagination page={page} pageSize={pageSize} setPage={setPage} total={operationsAssignments.length} />
      </section>
      <PatrolMakeupPanel key={`makeup-${workspace.actor.employeeId}`} recent={makeupQueue.recent} older={makeupQueue.older} workspace={workspace} onAssign={(id) => { setMakeupTarget(id); setMakeupAssignment('') }} />
    </> : null}

    {tab === 'routes' && workspace.actor.canManageRoutes ? <>{readinessQuery.data ? <section className={`operations-panel patrol-readiness ${readinessQuery.data.readyForBroadRelease ? 'patrol-readiness--ready' : ''}`}><div className="patrol-section-heading"><div><p className="eyebrow">Field release</p><h2>{readinessQuery.data.readyForBroadRelease ? 'Patrol release checks are ready' : 'Complete these checks before broad release'}</h2><p>This live checklist is derived from canonical clients, sites, routes, assignments, and stored field evidence.</p></div><button className="secondary-button" disabled={readinessQuery.isFetching} onClick={() => void readinessQuery.refetch()} type="button">Refresh checks</button></div><div className="patrol-readiness__checks">{readinessQuery.data.checks.map((check) => <article className={`patrol-readiness__check patrol-readiness__check--${check.state}`} key={check.code}>{check.state === 'ready' ? <CheckCircle2 aria-hidden="true" size={20} /> : <AlertTriangle aria-hidden="true" size={20} />}<div><strong>{check.label}</strong><span>{check.detail}</span><small>{check.action}</small></div></article>)}</div></section> : readinessQuery.isError ? <div className="inline-alert" role="alert">{readinessQuery.error.message}</div> : <p role="status">Loading field-release checks…</p>}
      <section className="operations-panel patrol-route-library"><div className="patrol-section-heading"><div><p className="eyebrow">Versioned configuration</p><h2>{showArchived ? 'Archived routes' : 'Routes & requirements'}</h2><p>Only the current version is editable. Prior versions remain attached to historical assignments.</p></div>
          <button className="secondary-button" type="button" onClick={() => { setShowArchived(!showArchived); setSearch(''); setPage(1) }}>{showArchived ? 'Current routes' : 'Archived routes'}</button>
        </div>
        {(visibleItems as PatrolRoute[]).map((route) => <article className="patrol-route-row" key={route.id}>
          <div><strong>{route.name}</strong><span>{route.code} · Version {route.versionNumber} · {route.timeZone.replace('America/', '')}</span></div>
          <span className={`patrol-status patrol-status--${route.status}`}>{statusLabel(route.status)}</span>
          <div><strong>{route.stops.length}</strong><span>stops</span></div>
          <div><strong>{route.stops.reduce((total, stop) => total + stop.requirements.filter((item) => item.status === 'active').reduce((sum, item) => sum + item.requiredHits, 0), 0)}</strong><span>weekly configured hits</span></div>
          <div className="patrol-route-actions">
            <button className="secondary-button" onClick={() => setRouteTarget(route)} type="button">{showArchived ? 'Edit and restore' : 'Edit route'}</button>
            {!showArchived ? <button className="secondary-button danger-button" onClick={() => setRouteTarget(route, true)} type="button">Delete Route</button> : null}
          </div>
        </article>)}
        {visibleItems.length === 0 ? <p className="patrol-empty-inline">{term ? 'No routes match this search.' : showArchived ? 'No archived routes.' : 'No current routes.'}</p> : null}
        <Pagination page={page} pageSize={pageSize} setPage={setPage} total={filteredRoutes.length} />
      </section>
    </> : null}

    {tab === 'recovery' && workspace.actor.canManageAssignments ? <VacancyPatrolRecoveryWorkspace /> : null}

    {hitTarget && hitTarget.scopeKey === scopeKey && workspace.actor.employeeId === hitTarget.assignment.employeeId ? <HitDialog {...hitTarget} serverTimestamp={workspace.serverTimestamp} onClose={() => setHitTarget(null)} /> : null}
    {continuityTarget && continuityOwnerId === workspace.actor.employeeId && workspace.actor.canManageAssignments ? <ModalDialog busy={continuityMutation.isPending} busyLabel="Reconciling the patrol connection..." description="Only future, unused patrol work can be replaced or closed here. Existing reports, evidence, time records and completed work are protected." onClose={() => { if (!continuityMutation.isPending) setContinuityTarget(null) }} title="Review patrol schedule change">
      <form className="patrol-form" onSubmit={(event) => { event.preventDefault(); continuityMutation.mutate() }}>
        <p>{continuityTarget.routeName} · {continuityTarget.employeeName}</p><p>{continuityReason(continuityTarget.reason)}</p>
        {continuityTarget.targetShiftId ? <label><span>Scheduled employee</span><select required disabled={continuityMutation.isPending} value={continuityEmployeeId} onChange={(event) => setContinuityEmployeeId(event.target.value)}><option value="">Choose the scheduled employee</option>{workspace.scheduleCandidates.filter((candidate) => candidate.shiftId === continuityTarget.targetShiftId).map((candidate) => <option key={candidate.employeeId} value={candidate.employeeId}>{candidate.employeeName} · {formatPatrolDateTime(candidate.startsAt, candidate.timeZone)}</option>)}</select></label> : <p>No replacement shift will be created. Only the unused future patrol will be closed.</p>}
        <label className="patrol-form--wide"><span>Review reason</span><textarea required minLength={8} maxLength={1000} disabled={continuityMutation.isPending} value={continuityReviewReason} onChange={(event) => setContinuityReviewReason(event.target.value)} /></label>
        {continuityMutation.isError ? <div className="inline-alert" role="alert">{continuityMutation.error.message}</div> : null}
        <div className="modal-actions"><button className="primary-action" type="submit" disabled={continuityMutation.isPending || continuityReviewReason.trim().length < 8 || Boolean(continuityTarget.targetShiftId && !continuityEmployeeId)}>{continuityMutation.isPending ? 'Confirming...' : continuityTarget.targetShiftId ? 'Confirm patrol reconnection' : 'Close unworked patrol'}</button><button className="secondary-button" type="button" disabled={continuityMutation.isPending} onClick={() => setContinuityTarget(null)}>Cancel</button></div>
      </form>
    </ModalDialog> : null}
    {routeTarget !== undefined && routeOwnerId === workspace.actor.employeeId && workspace.actor.canManageRoutes ? <RouteEditor deleting={deletingRoute} workspace={workspace} onClose={() => setRouteTarget(undefined)} onSaved={(saved) => {
      if (saved.id === linkRouteId) { setLinkRouteId(''); linkMutation.reset() }
      if (deletingRoute || showArchived) { setPage(1); setSearch(''); setShowArchived(false) }
      setRouteNotice(saved.status === 'archived'
        ? 'Route archived and verified. Existing assignments and reports are unchanged. Select Archived routes to restore it.'
        : 'Route version saved and verified. Existing assignments and historical patrol records were not changed.')
      void queryClient.invalidateQueries({ queryKey: ['patrol-release-readiness'] })
    }} route={routeTarget} /> : null}
    {unlinkTarget && workspace.actor.canManageAssignments ? <ModalDialog busy={unlinkMutation.isPending} busyLabel="Unlinking the patrol route..." description="Only unused future patrols can be unlinked. The shift stays published and the reason is recorded." onClose={() => { if (!unlinkMutation.isPending) setUnlinkTarget(null) }} title="Unlink patrol route">
      <form className="patrol-form" onSubmit={(event) => { event.preventDefault(); unlinkMutation.mutate() }}>
        <p>{unlinkTarget.employeeName} · {unlinkTarget.routeName} · {formatPatrolDateTime(unlinkTarget.startsAt, unlinkTarget.timeZone)}</p>
        <label className="patrol-form--wide"><span>Unlink reason</span><textarea minLength={8} maxLength={1000} required disabled={unlinkMutation.isPending} value={unlinkReason} onChange={(event) => setUnlinkReason(event.target.value)} /></label>
        {unlinkMutation.isError ? <div className="inline-alert" role="alert">{unlinkMutation.error.message}</div> : null}
        <div className="modal-actions"><button className="primary-action" type="submit" disabled={unlinkMutation.isPending || unlinkReason.trim().length < 8}>{unlinkMutation.isPending ? 'Unlinking...' : 'Unlink route'}</button><button className="secondary-button" type="button" disabled={unlinkMutation.isPending} onClick={() => setUnlinkTarget(null)}>Cancel</button></div>
      </form>
    </ModalDialog> : null}
    {makeupTarget ? <ModalDialog busy={makeupMutation.isPending} description="Makeup work remains separate from the original missed requirement and does not rewrite compliance history." onClose={() => setMakeupTarget(null)} title="Assign makeup patrol hit"><form className="patrol-form" onSubmit={(event: FormEvent) => { event.preventDefault(); makeupMutation.mutate() }}><label className="patrol-form--wide"><span>Current or upcoming assignment on the same route</span><select onChange={(event) => setMakeupAssignment(event.target.value)} required value={makeupAssignment}><option value="">Choose assignment</option>{makeupEligibleAssignments.map((assignment) => <option key={assignment.id} value={assignment.id}>{assignment.employeeName} · {assignment.routeName} · {assignment.serviceDate}</option>)}</select><small>{makeupEligibleAssignments.length ? 'The guard will see a Complete Makeup action in My Patrol.' : 'Connect this route to a current or upcoming assigned shift before assigning makeup work.'}</small></label><label className="patrol-form--wide"><span>Reason</span><textarea minLength={5} onChange={(event) => setMakeupReason(event.target.value)} required rows={3} value={makeupReason} /></label>{makeupMutation.isError ? <div className="inline-alert patrol-form--wide" role="alert">{makeupMutation.error.message}</div> : null}<div className="modal-actions patrol-form--wide"><button className="primary-action" disabled={makeupMutation.isPending || makeupEligibleAssignments.length === 0} type="submit">Assign makeup</button><button className="secondary-button" onClick={() => setMakeupTarget(null)} type="button">Cancel</button></div></form></ModalDialog> : null}
  </div>
}
