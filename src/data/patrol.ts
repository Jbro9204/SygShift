import { sha256 } from '@noble/hashes/sha2.js'
import { Upload } from 'tus-js-client'
import { z } from 'zod'
import { appendProtectedSessionHeaders } from '../lib/protectedSessionHeaders'
import { getSupabaseClient } from '../lib/supabase'
import { checkpointVideoLength } from '../patrol/checkpointVideoLength'
import { captureMetadata } from '../patrol/evidenceCapture'
import { evidenceFileIssue } from '../patrol/checkpointPolicy'
import { patrolSelectionSummary } from '../reports/patrolReportSummary'

const requirementSchema = z.object({
  dayOfWeek: z.number().int().min(0).max(6), id: z.string().uuid(), label: z.string(),
  minimumSpacingMinutes: z.number().nullable(), requiredHits: z.number().int(), sequenceRequired: z.boolean(),
  status: z.enum(['active', 'paused']), windowEnd: z.string().nullable(), windowStart: z.string().nullable(),
})

const stopSchema = z.object({
  addressLine1: z.string().nullable(), allowPhotos: z.boolean(), allowVideos: z.boolean(), city: z.string().nullable(),
  evidenceInstructions: z.string().nullable(), geofenceRadiusMeters: z.number().nullable(), id: z.string().uuid(),
  incidentVideoLimitSeconds: z.number().int(), instructions: z.string().nullable(), latitude: z.number().nullable(),
  locationLabel: z.string(), longitude: z.number().nullable(), postalCode: z.string().nullable(),
  postId: z.string().uuid().nullable(), region: z.string().nullable(), requireEvidence: z.boolean(),
  requirements: z.array(requirementSchema), sequence: z.number().int(), siteId: z.string().uuid().nullable(),
  stableKey: z.string().uuid(), standardVideoLimitSeconds: z.number().int(),
})

const routeSchema = z.object({
  changeReason: z.string(), code: z.string(), effectiveFrom: z.string().nullable(), effectiveThrough: z.string().nullable(),
  id: z.string().uuid(), name: z.string(), requiresArmed: z.boolean(), status: z.enum(['draft', 'active', 'paused', 'archived']),
  stops: z.array(stopSchema), timeZone: z.string(), versionId: z.string().uuid(), versionNumber: z.number().int(),
})

const evidenceSchema = z.object({
  byteSize: z.number(), createdAt: z.string(), durationSeconds: z.number().nullable(), filename: z.string(),
  id: z.string().uuid(), kind: z.enum(['photo', 'video']), mimeType: z.string(),
  status: z.enum(['pending_upload', 'stored', 'failed']),
})

const hitSchema = z.object({
  officerFiled: z.boolean().optional(),
  classification: z.enum(['required', 'makeup', 'extra']), evidence: z.array(evidenceSchema),
  clientRecordedAt: z.string().nullish(),
  extraReason: z.string().nullable(), id: z.string().uuid(), locationLabel: z.string(),
  locationStatus: z.enum(['not_configured', 'verified', 'outside_geofence', 'unavailable', 'declined']),
  note: z.string().nullable(), obligationId: z.string().uuid().nullable(),
  outcome: z.enum(['secure', 'attention_needed', 'incident', 'unable_to_access', 'other']).nullable(),
  status: z.enum(['draft', 'submitted']), stopId: z.string().uuid(), submittedAt: z.string().nullable(),
})

const obligationSchema = z.object({
  sharedFiled: z.boolean().optional(), sharedCredited: z.boolean().optional(), sharedDisputed: z.boolean().optional(),
  lateFilingAllowed: z.boolean().optional(),
  allowPhotos: z.boolean(), allowVideos: z.boolean(), completedHitId: z.string().uuid().nullable(),
  dueEndAt: z.string(), dueStartAt: z.string(), evidenceInstructions: z.string().nullable(),
  hitNumber: z.number().int(), id: z.string().uuid(), locationConfigured: z.boolean(), locationLabel: z.string(),
  requireEvidence: z.boolean(), requirementId: z.string().uuid(), requirementLabel: z.string(),
  status: z.enum(['scheduled', 'due', 'late', 'completed', 'missed', 'waived']), stopId: z.string().uuid(),
})

const makeupObligationSchema = obligationSchema.extend({
  assignmentId: z.string().uuid(), makeupAssignmentId: z.string().uuid(), originalEmployeeName: z.string(),
  originalServiceDate: z.string(), reason: z.string(), status: z.literal('assigned'),
})

// get_patrol_makeup_work calls the original obligation "obligationId".
// Keep that separate from the new assignment and its makeup request ID.
const makeupWorkSchema = makeupObligationSchema.omit({ id: true })
  .extend({ obligationId: z.string().uuid(), completedHitId: z.null().default(null) })
  .transform(({ obligationId, ...work }) => ({ ...work, id: obligationId }))

const assignmentSchema = z.object({
  sharedPatrolId: z.string().uuid().nullish(),
  employeeId: z.string().uuid(), employeeName: z.string(), endsAt: z.string(), hits: z.array(hitSchema),
  id: z.string().uuid(), makeupObligations: z.array(makeupObligationSchema).default([]), obligations: z.array(obligationSchema), requiresArmed: z.boolean(),
  routeId: z.string().uuid(), routeName: z.string(), routeVersionId: z.string().uuid(), serviceDate: z.string(),
  shiftId: z.string().uuid(), startsAt: z.string(), status: z.enum(['active', 'completed']), timeZone: z.string(),
  continuityStatus: z.enum(['ready', 'review_required']).optional(),
})

const scheduleCandidateSchema = z.object({
  employeeId: z.string().uuid(), employeeName: z.string(), endsAt: z.string(), postName: z.string().nullable(),
  requiresArmed: z.boolean(), shiftId: z.string().uuid(), siteName: z.string().nullable(), startsAt: z.string(), timeZone: z.string(),
})

const makeupQueueSchema = z.object({
  assignmentId: z.string().uuid(), dueEndAt: z.string(), employeeId: z.string().uuid(), employeeName: z.string(),
  locationLabel: z.string(), obligationId: z.string().uuid(), routeName: z.string(), serviceDate: z.string(), status: z.literal('missed'),
})

const patrolLocationSchema = z.object({
  addressLine1: z.string().nullable(), city: z.string().nullable(), postId: z.string().uuid().nullable(), postName: z.string().nullable(),
  clientId: z.string().uuid().nullable().default(null), clientName: z.string().nullable().default(null),
  postalCode: z.string().nullable(), region: z.string().nullable(), requiresArmed: z.boolean(), siteCode: z.string().nullable(),
  siteId: z.string().uuid(), siteName: z.string(), timeZone: z.string(),
})

const workspaceSchema = z.object({
  serverTimestamp: z.string().optional(),
  actor: z.object({
    canExportReports: z.boolean(), canManageAssignments: z.boolean(), canManageExceptions: z.boolean(),
    canManageRoutes: z.boolean(), canViewEvidence: z.boolean(), canViewOperations: z.boolean(), employeeId: z.string().uuid(),
  }),
  assignments: z.array(assignmentSchema), locations: z.array(patrolLocationSchema), makeupQueue: z.array(makeupQueueSchema),
  // Scheduling anchors are not client locations. Older Workers may omit this catalog.
  operationalPosts: z.array(z.object({
    postId: z.string().uuid(), postName: z.string(), siteName: z.string(), siteCode: z.string().nullable(),
  })).optional(),
  routes: z.array(routeSchema), scheduleCandidates: z.array(scheduleCandidateSchema),
  continuityIssues: z.array(z.object({
    id: z.string().uuid(), assignmentId: z.string().uuid(), sourceShiftId: z.string().uuid(),
    targetShiftId: z.string().uuid().nullable(), scheduleId: z.string().uuid(), employeeId: z.string().uuid(),
    employeeName: z.string(), routeId: z.string().uuid(), routeName: z.string(),
    reason: z.enum(['unchanged', 'shift_changed', 'employee_changed', 'shift_removed', 'lineage_missing', 'prior_review', 'ambiguous_lineage']), createdAt: z.string(),
  })).optional(),
  continuityIssuesTruncated: z.boolean().optional(),
})

const reportRowSchema = z.object({
  reportNumber: z.string().regex(/^PAT-\d{8}-\d+(-S\d+)?$/).nullish(),
  photoIds: z.array(z.string().uuid()).optional(), timeZone: z.string().min(1).optional(),
  assignmentId: z.string().uuid().optional(), sharedPatrolId: z.string().uuid().nullish(),
  stopId: z.string().uuid().optional(), employeeId: z.string().uuid().optional(),
  armed: z.boolean(), completedAt: z.string().nullable(), dueEndAt: z.string(), dueStartAt: z.string(),
  employeeName: z.string(), employeeNumber: z.string().nullable(), evidenceCount: z.number(), hitNumber: z.number().nullable(),
  locationLabel: z.string(), locationStatus: z.string().nullable(), note: z.string().nullable(), obligationId: z.string().uuid().nullable(),
  outcome: z.string().nullable(), requirementLabel: z.string(), routeName: z.string(), serviceDate: z.string(), status: z.string(),
  classification: z.enum(['required', 'makeup', 'extra']), recordId: z.string().uuid(),
})

const patrolReportSchema = z.object({
  canExport: z.boolean(), generatedAt: z.string(), rows: z.array(reportRowSchema),
  summary: z.object({ completed: z.number(), evidence: z.number(), extra: z.number(), incidents: z.number(), makeupAssigned: z.number(), makeupCompleted: z.number(), missed: z.number(), required: z.number() }),
})

const patrolReadinessSchema = z.object({
  generatedAt: z.string(),
  readyForBroadRelease: z.boolean(),
  summary: z.object({
    activeSites: z.number().int().nonnegative(), sitesMissingClient: z.number().int().nonnegative(), sitesMissingAddress: z.number().int().nonnegative(),
    activeRoutes: z.number().int().nonnegative(), activeAssignments: z.number().int().nonnegative(), storedPhotos: z.number().int().nonnegative(),
    storedVideos: z.number().int().nonnegative(), longestVideoSeconds: z.number().int().nonnegative().nullable(),
  }),
  checks: z.array(z.object({ code: z.string(), label: z.string(), state: z.enum(['ready', 'blocked']), detail: z.string(), action: z.string() })),
  routes: z.array(z.object({ id: z.string().uuid(), code: z.string(), name: z.string(), status: z.string(), version: z.number().int().positive(), stops: z.number().int().nonnegative(), missingAddresses: z.number().int().nonnegative(), unlinkedSites: z.number().int().nonnegative() })),
})

export type PatrolWorkspace = z.infer<typeof workspaceSchema>
export type PatrolRoute = z.infer<typeof routeSchema>
export type PatrolStop = z.infer<typeof stopSchema>
export type PatrolRequirement = z.infer<typeof requirementSchema>
export type PatrolAssignment = z.infer<typeof assignmentSchema>
export type PatrolObligation = z.infer<typeof obligationSchema>
export type PatrolMakeupObligation = z.infer<typeof makeupObligationSchema>
export type PatrolHit = z.infer<typeof hitSchema>
export type PatrolEvidence = z.infer<typeof evidenceSchema>
export type PatrolReport = z.infer<typeof patrolReportSchema>
export type PatrolScheduleCandidate = z.infer<typeof scheduleCandidateSchema>
export type PatrolReleaseReadiness = z.infer<typeof patrolReadinessSchema>

const floatingPatrolTargetSchema = z.object({ shiftId: z.string().uuid(), employeeId: z.string().uuid() })
const floatingHitCountsSchema = z.record(z.string().uuid(), z.number().int().min(1).max(48))
const floatingChangeSchema = z.object({
  siteIds: z.array(z.string().uuid()).max(100), revision: z.number().int().positive().nullable(),
  reason: z.string().trim().min(8).max(500), hitCounts: floatingHitCountsSchema,
}).refine(({ hitCounts, siteIds }) => Object.keys(hitCounts).every((id) => siteIds.includes(id)),
  'Only selected properties can have report hit counts.')
export type FloatingChange = z.infer<typeof floatingChangeSchema>
const postRevisionSchema = z.number().int().positive().nullable()
const floatingPatrolScopeSchema = floatingPatrolTargetSchema.extend({
  active: z.boolean(), configured: z.boolean(), eligible: z.boolean(),
  status: z.enum(['not_configured', 'ready', 'blocked', 'review_required', 'native_route', 'ineligible', 'ended']),
  revision: z.number().int().positive().nullable(), siteIds: z.array(z.string().uuid()),
  approvedSiteIds: z.array(z.string().uuid()), hitCounts: floatingHitCountsSchema,
  siteDefaultHitCounts: floatingHitCountsSchema.optional(),
  managedSiteIds: z.array(z.string().uuid()), postRevision: postRevisionSchema,
})
export type FloatingPatrolTarget = z.infer<typeof floatingPatrolTargetSchema>
export type FloatingPatrolScope = z.infer<typeof floatingPatrolScopeSchema>
const floatingPatrolPostScopeSchema = z.object({
  postId: z.string().uuid(), active: z.boolean(), revision: z.number().int().positive().nullable(),
  siteIds: z.array(z.string().uuid()), approvedSiteIds: z.array(z.string().uuid()), hitCounts: floatingHitCountsSchema,
  siteDefaultHitCounts: floatingHitCountsSchema.optional(),
  managedSiteIds: z.array(z.string().uuid()),
})
export type FloatingPatrolPostScope = z.infer<typeof floatingPatrolPostScopeSchema>

function validateFloatingHits(scope: FloatingPatrolScope | FloatingPatrolPostScope) {
  const ids = 'shiftId' in scope && scope.revision === null ? scope.siteIds : scope.approvedSiteIds
  if (Object.keys(scope.hitCounts).some((id) => !ids.includes(id) || scope.managedSiteIds.includes(id))
    || Object.keys(scope.siteDefaultHitCounts ?? {}).some((id) => !scope.siteIds.includes(id) || scope.managedSiteIds.includes(id))) {
    throw new Error('Report hits could not be verified for the approved properties. Reload the list.')
  }
}

function parseFloatingPatrolScope(data: unknown, target: FloatingPatrolTarget) {
  const result = floatingPatrolScopeSchema.safeParse(data)
  if (!result.success) throw new Error('The shift’s properties and report hits could not be verified. Reload the list.')
  const scope = result.data
  if (scope.shiftId !== target.shiftId || scope.employeeId !== target.employeeId) {
    throw new Error('The saved property list does not match the selected employee and shift.')
  }
  validateFloatingHits(scope)
  return scope
}

export async function getFloatingPatrolScope(target: FloatingPatrolTarget) {
  const input = floatingPatrolTargetSchema.parse(target)
  const { data, error } = await getSupabaseClient().rpc('get_floating_patrol_scope_v2', {
    target_shift_id: input.shiftId, target_employee_id: input.employeeId,
  })
  if (error) throw messageFromError(error, 'The approved property list could not be loaded.')
  return parseFloatingPatrolScope(data, input)
}

export async function saveFloatingPatrolScope(target: FloatingPatrolTarget, update: FloatingChange & { postRevision: number | null }) {
  const input = floatingPatrolTargetSchema.parse(target)
  const change = floatingChangeSchema.parse(update)
  const postRevision = postRevisionSchema.parse(update.postRevision)
  const { data, error } = await getSupabaseClient().rpc('save_floating_patrol_scope_v2', {
    target_shift_id: input.shiftId, target_employee_id: input.employeeId, target_site_ids: change.siteIds,
    target_expected_revision: change.revision, target_reason: change.reason, target_hit_counts: change.hitCounts,
    target_expected_post_revision: postRevision,
  })
  if (error) throw messageFromError(error, 'The approved property list could not be saved.')
  return parseFloatingPatrolScope(data, input)
}

function parseFloatingPatrolPostScope(data: unknown, postId: string) {
  const result = floatingPatrolPostScopeSchema.safeParse(data)
  if (!result.success) throw new Error('The post’s properties and report hits could not be verified. Reload the list.')
  const scope = result.data
  if (scope.postId !== postId) throw new Error('The saved property list does not match the selected scheduling post.')
  validateFloatingHits(scope)
  return scope
}

export async function getFloatingPatrolPostScope(postId: string) {
  const id = z.string().uuid().parse(postId)
  const { data, error } = await getSupabaseClient().rpc('get_floating_patrol_post_scope_v2', { target_post_id: id })
  if (error) throw messageFromError(error, 'The reusable property list could not be loaded.')
  return parseFloatingPatrolPostScope(data, id)
}

export async function saveFloatingPatrolPostScope(postId: string, update: FloatingChange) {
  const id = z.string().uuid().parse(postId)
  const change = floatingChangeSchema.parse(update)
  const { data, error } = await getSupabaseClient().rpc('save_floating_patrol_post_scope_v2', {
    target_post_id: id, target_site_ids: change.siteIds,
    target_expected_revision: change.revision, target_reason: change.reason, target_hit_counts: change.hitCounts,
  })
  if (error) throw messageFromError(error, 'The reusable property list could not be saved.')
  return parseFloatingPatrolPostScope(data, id)
}

export interface PatrolRouteInput {
  idempotencyKey: string; expectedVersionId: string | null
  changeReason: string; code: string; effectiveFrom: string | null; effectiveThrough: string | null; id: string | null
  name: string; requiresArmed: boolean; status: 'draft' | 'active' | 'paused' | 'archived'; timeZone: string
  stops: Array<{
    addressLine1: string | null; allowPhotos: boolean; allowVideos: boolean; city: string | null
    evidenceInstructions: string | null; geofenceRadiusMeters: number | null; incidentVideoLimitSeconds: number
    instructions: string | null; latitude: number | null; locationLabel: string; longitude: number | null
    postalCode: string | null; postId: string | null; region: string | null; requireEvidence: boolean
    siteId: string | null; stableKey: string; standardVideoLimitSeconds: number
    requirements: Array<{
      dayOfWeek: number; label: string; minimumSpacingMinutes: number | null; requiredHits: number
      sequenceRequired: boolean; status: 'active' | 'paused'; windowEnd: string | null; windowStart: string | null
    }>
  }>
}

export class PatrolRouteSaveError extends Error {
  readonly kind: 'conflict' | 'rejected' | 'uncertain'
  constructor(message: string, kind: 'conflict' | 'rejected' | 'uncertain') {
    super(message)
    this.name = 'PatrolRouteSaveError'
    this.kind = kind
  }
}

export class PatrolWindowError extends Error {}

export interface SavePatrolHitInput {
  finishedAt?: string
  continuous?: boolean
  accuracyMeters?: number | null; assignmentId: string; classification: 'required' | 'makeup' | 'extra'
  clientRecordedAt?: string | null; extraReason?: string | null; hitId?: string | null; idempotencyKey: string
  latitude?: number | null; locationStatus: 'not_configured' | 'verified' | 'outside_geofence' | 'unavailable' | 'declined'
  longitude?: number | null; makeupAssignmentId?: string | null; note: string; obligationId?: string | null
  outcome: 'secure' | 'attention_needed' | 'incident' | 'unable_to_access' | 'other'; stopId: string; submit: boolean
}

function messageFromError(error: { message?: string } | null, fallback: string): Error {
  return new Error(error?.message || fallback)
}

export async function getPatrolWorkspace(): Promise<PatrolWorkspace> {
  const client = getSupabaseClient()
  const [workspaceResult, makeupResult] = await Promise.all([
    client.rpc('get_patrol_workspace'), client.rpc('get_patrol_makeup_work'),
  ])
  if (workspaceResult.error) throw messageFromError(workspaceResult.error, 'Patrol could not be loaded.')
  if (makeupResult.error) throw messageFromError(makeupResult.error, 'Assigned makeup patrol work could not be loaded.')
  const workspace = workspaceSchema.parse(workspaceResult.data)
  const makeupWork = z.array(makeupWorkSchema).parse(makeupResult.data)
  return {
    ...workspace,
    assignments: workspace.assignments.map((assignment) => ({
      ...assignment,
      makeupObligations: makeupWork.filter((item) => item.assignmentId === assignment.id),
    })),
  }
}

export async function reconcilePatrolScheduleConnection(continuityId: string, employeeId: string | null, reason: string) {
  const input = z.object({ continuityId: z.string().uuid(), employeeId: z.string().uuid().nullable(), reason: z.string().trim().min(8).max(1000) }).parse({ continuityId, employeeId, reason })
  const { data, error } = await getSupabaseClient().rpc('reconcile_patrol_schedule_connection_v1', {
    target_continuity_id: input.continuityId, target_employee_id: input.employeeId, target_reason: input.reason,
  })
  if (error) throw messageFromError(error, 'The patrol connection could not be reconciled. Keep this review open and retry the same action.')
  const result = z.object({ assignmentId: z.string().uuid().nullable(), status: z.enum(['reconnected', 'closed']) }).safeParse(data)
  if (!result.success) throw new Error('The patrol result could not be confirmed. Keep this review open and retry the same action; do not create another connection.')
  return result.data
}

export async function getPatrolReleaseReadiness(): Promise<PatrolReleaseReadiness> {
  const { data, error } = await getSupabaseClient().rpc('get_patrol_release_readiness')
  if (error) throw messageFromError(error, 'Patrol release readiness could not be loaded.')
  return patrolReadinessSchema.parse(data)
}

export async function savePatrolRoute(route: PatrolRouteInput): Promise<string> {
  if (!z.string().uuid().safeParse(route.idempotencyKey).success
    || (route.id !== null && !z.string().uuid().safeParse(route.expectedVersionId).success)
    || (route.id === null && route.expectedVersionId !== null)) {
    throw new PatrolRouteSaveError('Refresh the route editor before saving. A verified route version and save request are required.', 'rejected')
  }
  try {
    const { data, error } = await getSupabaseClient().rpc('save_patrol_route', { target_route: route.id === null ? { ...route, autoCode: true } : route })
    if (error) {
      if (error.code === 'PT409') throw new PatrolRouteSaveError('This route changed or this save request no longer matches. Load the latest route and review it before saving again.', 'conflict')
      if (['22023', '42501', '23505', '23514'].includes(error.code ?? '')) {
        throw new PatrolRouteSaveError(error.message || 'The patrol route could not be saved.', 'rejected')
      }
      throw new PatrolRouteSaveError('The save outcome could not be confirmed. Retry this same save request before making more changes.', 'uncertain')
    }
    const result = z.string().uuid().safeParse(data)
    if (!result.success) throw new PatrolRouteSaveError('The save response could not be verified. Retry this same save request before making more changes.', 'uncertain')
    return result.data
  } catch (error) {
    if (error instanceof PatrolRouteSaveError) throw error
    throw new PatrolRouteSaveError('The save outcome could not be confirmed. Retry this same save request before making more changes.', 'uncertain')
  }
}

export async function linkPatrolRouteShift(routeId: string, shiftId: string, employeeId: string): Promise<string> {
  const { data, error } = await getSupabaseClient().rpc('link_patrol_route_shift', {
    target_employee_id: employeeId, target_route_id: routeId, target_shift_id: shiftId,
  })
  if (error) throw messageFromError(error, 'The published shift could not be linked to the patrol route.')
  return z.string().uuid().parse(data)
}

export async function unlinkPatrolRouteShift(assignmentId: string, shiftId: string, reason: string): Promise<string> {
  const input = z.object({
    assignmentId: z.string().uuid(),
    shiftId: z.string().uuid(),
    reason: z.string().trim().min(8).max(1000),
  }).parse({ assignmentId, shiftId, reason })
  const { data, error } = await getSupabaseClient().rpc('unlink_patrol_route_shift', {
    target_assignment_id: input.assignmentId, target_shift_id: input.shiftId, target_reason: input.reason,
  })
  if (error) throw messageFromError(error, 'The patrol route could not be unlinked from this published shift.')
  if (data !== input.assignmentId) throw new Error('The unlink receipt did not match this assignment. Refresh patrol operations before retrying.')
  return data
}

export async function savePatrolHit(input: SavePatrolHitInput): Promise<string> {
  if (input.submit && input.hitId && input.finishedAt) {
    const { data, error } = await getSupabaseClient().rpc('file_patrol_visit_v1', {
      target_assignment_id: input.assignmentId, target_hit_id: input.hitId, target_idempotency_key: input.idempotencyKey,
      target_outcome: input.outcome, target_note: input.note, target_extra_reason: input.extraReason ?? null,
      target_finished_at: input.finishedAt, target_continuous: input.continuous === true,
    })
    if (error) throw messageFromError(error, 'The patrol visit could not be filed.')
    return z.literal(input.hitId).parse(data)
  }
  const { data, error } = await getSupabaseClient().rpc('save_patrol_hit', {
    target_accuracy_meters: input.accuracyMeters ?? null, target_assignment_id: input.assignmentId,
    target_classification: input.classification, target_client_recorded_at: input.clientRecordedAt ?? null,
    target_extra_reason: input.extraReason ?? null, target_hit_id: input.hitId ?? null,
    target_idempotency_key: input.idempotencyKey, target_latitude: input.latitude ?? null,
    target_location_status: input.locationStatus, target_longitude: input.longitude ?? null,
    target_makeup_assignment_id: input.makeupAssignmentId ?? null, target_note: input.note,
    target_obligation_id: input.obligationId ?? null, target_outcome: input.outcome,
    target_stop_id: input.stopId, target_submit: input.submit,
  })
  if (error?.code === '22023' && input.submit && input.classification === 'required' &&
      /^(The required checkpoint is not open yet|This checkpoint needs an original observation at or after the window opens)\./.test(error.message)) {
    throw new PatrolWindowError(error.message)
  }
  if (error) throw messageFromError(error, 'The patrol hit could not be saved.')
  return z.string().uuid().parse(data)
}

const submittedReport = z.object({
  reportNumber: z.string().min(1), revision: z.number().int().positive(),
  status: z.enum(['in_review', 'returned', 'approved']), submittedAt: z.string().datetime({ offset: true }),
})

type Observation = Pick<PatrolHit, 'outcome' | 'note' | 'extraReason'>

function observation({ outcome, note, extraReason }: Observation): Observation {
  return { outcome, note, extraReason }
}

export async function revisePatrolVisit(hit: PatrolHit, changes: Observation, requestId: string) {
  const { data, error } = await getSupabaseClient().rpc('revise_patrol_visit_v1', {
    target_hit_id: hit.id, expected_observation: observation(hit), target_request_id: requestId,
    target_outcome: changes.outcome, target_note: changes.note, target_extra_reason: changes.extraReason,
  })
  if (error) throw messageFromError(error, 'The visit correction could not be saved.')
  return z.literal(hit.id).parse(data)
}

export async function signPatrolVisit(hitId: string, signedName: string, requestId: string,
  current: Observation & Partial<Pick<PatrolHit, 'evidence'>>) {
  const evidenceIds = current.evidence?.filter(file => file.status === 'stored').map(file => file.id).sort()
  const { data, error } = await getSupabaseClient().rpc('sign_patrol_visit_v2', {
    expected_observation: { ...observation(current), ...(evidenceIds?.length ? { evidenceIds } : {}) },
    target_hit_id: hitId, target_signed_name: signedName, target_request_id: requestId,
  })
  if (error) throw messageFromError(error, 'The visit signature could not be saved.')
  const receipt = z.object({ hitId: z.literal(hitId), signedAt: z.string().datetime({ offset: true }) }).safeParse(data)
  if (!receipt.success) throw new Error('The signature could not be confirmed. Refresh My Patrol.')
  return receipt.data
}

export async function submitPatrolAssignment(assignmentId: string, hitIds: string[], requestId: string) {
  const { data, error } = await getSupabaseClient().rpc('submit_patrol_assignment', {
    target_assignment_id: assignmentId, target_request_id: requestId, target_hit_ids: hitIds,
  })
  if (error) throw messageFromError(error, 'The patrol could not be submitted for review.')
  const result = submittedReport.extend({ assignmentId: z.literal(assignmentId) }).safeParse(data)
  if (!result.success) throw new Error('The report could not be confirmed. Refresh My Patrol.')
  return result.data
}

export async function getPatrolVisitReceipts(assignmentId: string) {
  const { data, error } = await getSupabaseClient().rpc('get_patrol_visit_receipts', { target_assignment_id: assignmentId })
  if (error) throw messageFromError(error, 'Visit signatures could not be loaded.')
  const result = z.object({
    assignmentId: z.literal(assignmentId), officerName: z.string().trim().min(1),
    reports: z.array(submittedReport.extend({ hitIds: z.array(z.string().uuid()).nonempty() })),
    visits: z.array(z.object({ hitId: z.string().uuid(), signedAt: z.string().datetime({ offset: true }).nullable() })),
  }).safeParse(data)
  if (!result.success) throw new Error('Visit receipts could not be verified. Refresh My Patrol.')
  return result.data
}

export async function assignPatrolMakeup(obligationId: string, assignmentId: string, reason: string): Promise<string> {
  const { data, error } = await getSupabaseClient().rpc('assign_patrol_makeup', {
    target_assignment_id: assignmentId, target_obligation_id: obligationId, target_reason: reason,
  })
  if (error) throw messageFromError(error, 'The makeup hit could not be assigned.')
  return z.string().uuid().parse(data)
}

export async function getPatrolReport(from: string, through: string, training = false): Promise<PatrolReport> {
  const { data, error } = await getSupabaseClient().rpc('patrol_activity_index_v1', {
    target_training: training, target_from: from, target_through: through,
  })
  if (error) throw messageFromError(error, 'The Patrol Activity report could not be loaded.')
  const report = patrolReportSchema.omit({ summary: true }).extend({
    training: z.literal(training),
    rows: z.array(reportRowSchema.required({ timeZone: true, photoIds: true, stopId: true, assignmentId: true, employeeId: true })),
  }).parse(data)
  return { ...report, summary: patrolSelectionSummary(report.rows) }
}

export async function findPatrolSubmissions(search: string, training: boolean) {
  const { data, error } = await getSupabaseClient().rpc('patrol_activity_index_v1', {
    target_training: training, target_search: search,
  })
  if (error) throw messageFromError(error, 'Patrol submissions could not be verified.')
  return z.object({ training: z.literal(training), connections: z.array(z.object({
    assignmentId: z.string().uuid(), serviceDate: z.iso.date(), routeName: z.string(), employeeName: z.string(),
    sharedPatrolId: z.string().uuid().nullable(), sharedCompleted: z.number().nonnegative().nullable(),
    required: z.number().nonnegative(), completed: z.number().nonnegative(),
    reports: z.array(submittedReport.extend({ visitCount: z.number().int().positive() })),
  })).max(201) }).parse(data).connections
}

export async function authorizePatrolReportExport(from: string, through: string, profile: 'internal' | 'client', format: 'xlsx' | 'csv' | 'pdf'): Promise<string> {
  const { data, error } = await getSupabaseClient().rpc('authorize_patrol_report_export', {
    target_format: format, target_from: from, target_profile: profile, target_through: through,
  })
  if (error) throw messageFromError(error, 'The Patrol report export could not be authorized.')
  return z.object({ authorizedAt: z.string() }).parse(data).authorizedAt
}

async function apiHeaders(): Promise<Headers> {
  const { data, error } = await getSupabaseClient().auth.getSession()
  if (error || !data.session?.access_token) throw new Error('Your secure session is not available. Sign in again and retry.')
  return appendProtectedSessionHeaders({ authorization: `Bearer ${data.session.access_token}` })
}

async function readApiError(response: Response, fallback: string): Promise<Error> {
  const payload = await response.json().catch(() => null) as { detail?: string, error?: string } | null
  return Object.assign(new Error(payload?.detail || payload?.error?.replaceAll('_', ' ') || fallback), { status: response.status })
}

// A reselected video has a new File identity. Read every byte like Sygilant,
// without buffering a 500 MiB file or retaining a device-local identifier.
async function checkpointVideoChecksum(file: File, onProgress: (percentage: number) => void) {
  const hash = sha256.create()
  const chunk = 1024 * 1024
  for (let start = 0; start < file.size; start += chunk) {
    const end = Math.min(start + chunk, file.size)
    const bytes = await file.slice(start, end).arrayBuffer()
    if (bytes.byteLength !== end - start) throw new Error('The complete video could not be read. Reselect the original file.')
    hash.update(new Uint8Array(bytes))
    onProgress(Math.round(end / file.size * 15))
  }
  return Array.from(hash.digest(), (byte) => byte.toString(16).padStart(2, '0')).join('')
}

// Both checkpoint apps use a UUIDv8 scoped to the hit and the exact file bytes.
// The server separately verifies the actor, assigned stop and immutable metadata.
async function checkpointUploadKey(hitId: string, checksum: string): Promise<string> {
  const bytes = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`patrol:${hitId}:${checksum}`)))
  const hex = Array.from(bytes.slice(0, 16), (byte) => byte.toString(16).padStart(2, '0')).join('')
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-8${hex.slice(13, 16)}-8${hex.slice(17, 20)}-${hex.slice(20)}`
}

const storedEvidence = z.object({ evidenceId: z.string().uuid(), status: z.literal('stored') })

export async function uploadPatrolEvidence(hitId: string, file: File, onProgress: (percentage: number) => void): Promise<void | 'supplemental'> {
  const issue = evidenceFileIssue(file)
  if (issue) throw new Error(issue)
  const durationSeconds = await checkpointVideoLength(file)
  const stored = () => {
    onProgress(100)
    if (file.type.startsWith('video/') && durationSeconds === null) return 'supplemental' as const
  }
  const mediaKind = file.type.startsWith('video/') ? 'video' : 'photo'
  const idempotencyKey = mediaKind === 'photo'
    ? await checkpointUploadKey(hitId, Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', await file.arrayBuffer())), (byte) => byte.toString(16).padStart(2, '0')).join(''))
    : await checkpointUploadKey(hitId, await checkpointVideoChecksum(file, onProgress))
  const headers = await apiHeaders()
  headers.set('content-type', 'application/json')
  const { capturedAt, mediaSource } = await captureMetadata(file)
  const authorization = await fetch(`/api/v1/patrol/hits/${hitId}/evidence/upload-url`, {
    body: JSON.stringify({
      byteSize: file.size, capturedAt, durationSeconds, filename: file.name, idempotencyKey, mediaKind,
      mediaSource, mimeType: file.type,
    }),
    headers, method: 'POST',
  })
  if (!authorization.ok) throw await readApiError(authorization, 'The evidence upload could not be authorized.')
  const authorized = await authorization.json()
  if (storedEvidence.safeParse(authorized).success) return stored()
  const target = z.object({
    replay: z.boolean().default(false),
    bucket: z.string(), evidenceId: z.string().uuid(), objectKey: z.string(), resumableEndpoint: z.string().url(), signedUploadToken: z.string().min(1),
  }).parse(authorized)

  async function verify(reconciling: boolean) {
    const completeHeaders = await apiHeaders()
    completeHeaders.set('content-type', 'application/json')
    const completed = await fetch(`/api/v1/patrol/evidence/${target.evidenceId}/complete`, {
      body: JSON.stringify({ bucket: target.bucket, objectKey: target.objectKey }), headers: completeHeaders, method: 'POST',
    })
    if (reconciling && completed.status === 409 && (await completed.clone().json()).error === 'patrol_evidence_not_stored') return false
    if (!completed.ok) throw await readApiError(completed, 'The uploaded evidence could not be finalized.')
    const receipt = storedEvidence.safeParse(await completed.json())
    if (!receipt.success || receipt.data.evidenceId !== target.evidenceId) throw new Error('The evidence receipt did not match. Contact Dispatch.')
    return true
  }
  if (target.replay && await verify(true)) return stored()

  await new Promise<void>((resolve, reject) => {
    const upload = new Upload(file, {
      chunkSize: 6 * 1024 * 1024, endpoint: target.resumableEndpoint, headers: { 'x-signature': target.signedUploadToken },
      metadata: { bucketName: target.bucket, cacheControl: '3600', contentType: file.type, filename: file.name, objectName: target.objectKey },
      fingerprint: async () => `patrol:${hitId}:${target.evidenceId}:${idempotencyKey}`,
      // tus normally starts another upload after a failed offset check.
      // Don't replace a resumable transfer on an ambiguous or denied HEAD.
      onAfterResponse: (request, response) => {
        if (request.getMethod() !== 'HEAD') return
        const status = response.getStatus()
        if (status !== 404 && status !== 410 && (status < 200 || status >= 300)) {
          throw new Error('The existing transfer could not be verified.')
        }
      },
      onError: error => {
        const status = 'originalResponse' in error ? error.originalResponse?.getStatus() : undefined
        reject(Object.assign(new Error(status === 401 || status === 403
          ? 'Evidence access could not be confirmed. Sign in again or contact Dispatch.'
          : 'Evidence transfer was interrupted. Retry to check the existing upload.'), { status }))
      },
      onProgress: (uploaded, total) => {
        const prepared = mediaKind === 'video' ? 15 : 0
        onProgress(prepared + (total > 0 ? Math.round((uploaded / total) * (95 - prepared)) : 0))
      },
      onSuccess: () => resolve(), removeFingerprintOnSuccess: true, retryDelays: [0, 3000, 5000, 10000, 20000], uploadDataDuringCreation: true,
    })
    void upload.findPreviousUploads().then((previous) => {
      // A browser resume record isn't authority to send a signature or bytes
      // to another destination. Only reuse this operation's own transfer.
      const endpoint = new URL(target.resumableEndpoint)
      const prior = target.replay && previous.find(item => {
        if (item.size !== file.size || !item.uploadUrl || item.parallelUploadUrls?.length
          || item.metadata?.bucketName !== target.bucket || item.metadata.objectName !== target.objectKey
          || item.metadata.contentType !== file.type || item.metadata.filename !== file.name) return false
        try {
          const url = new URL(item.uploadUrl)
          return url.origin === endpoint.origin && !url.username && !url.password
            && url.pathname.startsWith(endpoint.pathname.replace(/\/sign$/, '') + '/')
        } catch { return false }
      })
      if (prior) upload.resumeFromPreviousUpload(prior)
      upload.start()
    }).catch(reject)
  })

  await verify(false)
  return stored()
}

export async function openPatrolEvidence(evidenceId: string, action: 'preview' | 'download'): Promise<void> {
  const response = await fetch(`/api/v1/patrol/evidence/${evidenceId}/content?action=${action}`, { headers: await apiHeaders() })
  if (!response.ok) throw await readApiError(response, 'The protected evidence could not be opened.')
  const blob = await response.blob()
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  if (action === 'download') anchor.download = 'patrol-evidence'
  else anchor.target = '_blank'
  anchor.rel = 'noopener'
  anchor.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000)
}

export async function fetchPatrolPhoto(evidenceId: string): Promise<Blob> {
  const id = z.string().uuid().parse(evidenceId)
  const response = await fetch(`/api/v1/patrol/evidence/${id}/content?action=preview`, {
    headers: await apiHeaders(), cache: 'no-store', signal: AbortSignal.timeout(20_000),
  })
  if (!response.ok) throw await readApiError(response, 'The protected photo could not be opened.')
  const photo = await response.blob()
  if (!/^image\/(jpeg|png|webp)$/i.test(photo.type)) throw new Error('Unexpected evidence type.')
  return photo
}

export function formatPatrolDateTime(value: string, timeZone: string): string {
  return new Intl.DateTimeFormat('en-US', {
    day: '2-digit', hour: 'numeric', minute: '2-digit', month: '2-digit',
    timeZone, timeZoneName: 'short', year: 'numeric',
  }).format(new Date(value))
}
