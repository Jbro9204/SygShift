/* oxlint-disable typescript/triple-slash-reference -- Wrangler emits global binding declarations. */
/// <reference path="./bindings.d.ts" />
/// <reference path="../worker-configuration.d.ts" />
/* oxlint-enable typescript/triple-slash-reference */

import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
} from '@simplewebauthn/server'
import { strFromU8, unzipSync } from 'fflate'
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib'
import { emailLogoId, inlineEmailLogo } from './emailLogo'
import { deliverPushBatch, validPushHook } from './webPush'
import { manageTrainingAccess, provisionTrainingAccount } from './trainingAccount'
import { validTrainingSession, type TrainingSessionFields } from './trainingSession'
import { handleSphereFiles } from './sygsphereFiles'
import { handleSharedIdentityRequest } from './sharedIdentity'
import { handleSygilantSharedIdentityRequest } from './sygilantSharedIdentity'
import type {
  AuthenticationResponseJSON,
  AuthenticatorTransportFuture,
  RegistrationResponseJSON,
  WebAuthnCredential,
} from '@simplewebauthn/server'
import { isSecurityKeyPilotEligible, securityKeyFeatureEnabled } from './securityKeyPilot'
import { TenantCommsDurableObject } from './comms/tenantCommsDurableObject'
import { ReportWorkloadCoordinator } from './reportWorkloadCoordinator'
import {
  ScheduledRuntimeCoordinator,
  scheduledRuntimeLeaseHeartbeatMs,
  type ScheduledRuntimeAcquireResult,
  type ScheduledRuntimeSnapshot,
} from './scheduledRuntimeCoordinator'
import {
  channelConversationCommandScopeSchema,
  communicationsCommandScopeSchema,
  coordinatorReleaseContextSchema,
  directConversationCommandScopeSchema,
  stagedCommsAuthorizationContextSchema,
  tenantCoordinatorObjectName,
} from './comms/tenantCoordinatorCore'
import { parseSygSphereCommsWebSocketRouteReference } from './comms/websocketTicket'
import { buildSygSphereCommsUsageResponse } from './comms/usageContract'
import { parseSygSphereCommsCommand } from '../shared/sygsphere-communications/v1/contract'
import { isHrDocumentSourceVersionTimestamp, normalizeHrDocumentLibraryTimestamps } from './hrDocumentLibraryPayload'
import { cancelEmployeePasswordSet, confirmEmployeePasswordSet, readEmployeePasswordSet, setEmployeePassword, type PasswordSetActor } from './adminPasswordSet'
import { denverTimestamp, operationalNotice, systemAction } from './systemNotice'
import { companyWorkNotice, deferOperationalEmailJob, deliverOperationalEmailJob, isCompanyWorkEmail, supportTicketNotice, ticketAction, type OperationalEmailLane } from './operationalEmailDelivery'
import { queueSupportFirstResponseOverdue } from './supportFirstResponseOverdue'

export { ReportWorkloadCoordinator, ScheduledRuntimeCoordinator, TenantCommsDurableObject }

interface WorkerScheduledController {
  cron: string
  scheduledTime: number
}

interface WorkerExecutionContext {
  waitUntil(promise: Promise<unknown>): void
}

type Environment = Partial<Env> & {
  SYGSHIFT_PUSH_PUBLIC_KEY?: string
  SYGSHIFT_PUSH_PRIVATE_KEY?: string
  SYGSHIFT_PUSH_HOOK_SECRET?: string
  ASSETS: Fetcher
  SUPABASE_SERVICE_ROLE_KEY?: string
  SYGSHIFT_SECURITY_KEYS_ENABLED?: string
  SYGSHIFT_SECURITY_KEY_PILOT_USERNAMES?: string
  SYGSHIFT_DOCUMENT_PIPELINE_ENABLED?: string
  SYGSHIFT_SYGSPHERE_RESUMABLE_UPLOADS_ENABLED?: string
  SYGSHIFT_HR_AUTOMATION_ENABLED?: string
  SYGSHIFT_HR_RECRUITING_ENABLED?: string
  SYGSHIFT_HR_ONBOARDING_ENABLED?: string
  SYGSHIFT_HR_LEAVE_ENABLED?: string
  SYGSHIFT_HR_BENEFITS_ENABLED?: string
  SYGSHIFT_HR_COMPENSATION_ENABLED?: string
  SYGSHIFT_HR_TALENT_ENABLED?: string
  SYGSHIFT_HR_LEARNING_ENABLED?: string
  SYGSHIFT_HR_CASES_ENABLED?: string
  SYGSHIFT_HR_SAFETY_ENABLED?: string
  SYGSHIFT_HR_ASSETS_ENABLED?: string
  SYGSHIFT_HR_OFFBOARDING_ENABLED?: string
  SYGSHIFT_HR_SELF_SERVICE_ENABLED?: string
  SYGSHIFT_HR_REPORTING_ENABLED?: string
  SYGSHIFT_HR_PAYROLL_INTEGRATION_ENABLED?: string
  SYGSHIFT_HR_PAYROLL_WEBHOOKS_ENABLED?: string
  SYGSHIFT_HR_ENTERPRISE_CUTOVER_ENABLED?: string
  SYGSHIFT_HR_ROLLOUT_ACTOR_ID?: string
  SYGSHIFT_HR_ROLLOUT_SECRET?: string
  SYGSHIFT_SHARED_IDENTITY_CONSUMER_SECRET?: string
  SYGSHIFT_SHARED_IDENTITY_ENABLED?: string
  SYGSHIFT_SHARED_IDENTITY_INTROSPECTION_URL?: string
  SYGSHIFT_SHARED_IDENTITY_ISSUER?: string
  SYGSHIFT_SHARED_IDENTITY_SESSION_SECRET?: string
  SYGILANT_SHARED_IDENTITY_APPLICATION_URL?: string
  SYGILANT_SHARED_IDENTITY_AUDIENCE?: string
  SYGILANT_SHARED_IDENTITY_CONSUMER_SECRET?: string
  SYGILANT_SHARED_IDENTITY_ENABLED?: string
  SYGILANT_SHARED_IDENTITY_ISSUER?: string
  SYGILANT_SHARED_IDENTITY_SIGNING_SECRET?: string
  SYGILANT_SHARED_IDENTITY_TOKEN_TTL_SECONDS?: string
  SYGSHIFT_PASSWORD_RECOVERY_BRIDGE_SECRET?: string
  SYGSHIFT_ADMIN_SET_PASSWORD_ENABLED?: string
  SYGSHIFT_ADMIN_SET_PASSWORD_CANARY_EMPLOYEE_ID?: string
  SYGSHIFT_SOURCE_COMMIT?: string
  SCHEDULE_COORDINATOR?: DurableObjectNamespace<ScheduledRuntimeCoordinator>
}

interface SygSphereResumableUploadOperation {
  authorId?: string
  bucket?: string
  conversationId?: string
  deferred?: boolean
  expiresAt?: string
  filename?: string
  lastError?: string | null
  failureStage?: 'file_validation' | 'storage' | 'expired' | null
  leaseId?: string
  manualRetryCount?: number
  messageId?: string | null
  mimeType?: string
  objectKey?: string
  parentId?: string | null
  sizeBytes?: number
  state?: 'prepared' | 'uploading' | 'uploaded' | 'scanning' | 'clean' | 'rejected' | 'error' | 'expired'
  requestReference?: string
  retryable?: boolean
  stale?: boolean
  terminal?: boolean
  uploadId?: string
}

interface SessionContext extends TrainingSessionFields {
  accessGeneration: number
  active: boolean
  authSessionActive: boolean
  employee_id: string
  emergencyAccessEnforced: boolean
  emergencyAccessState: string
  username: string
  display_name: string
  role: 'guard' | 'dispatcher' | 'scheduler' | 'recruiting_licensing' | 'supervisor' | 'admin'
  has_mfa: boolean
  permissions?: string[]
}

interface AuthTarget {
  employeeId: string
  employeeNumber?: string | null
  jobTitle?: string | null
  username: string
  authEmail: string
  displayName: string
  role: 'guard' | 'dispatcher' | 'scheduler' | 'recruiting_licensing' | 'supervisor' | 'admin'
  employmentType: 'hourly' | 'salary' | 'flex'
  status: 'active' | 'onboarding' | 'leave' | 'inactive' | 'separated'
  existingAuthUserId: string | null
}

interface LoginEmailTarget extends AuthTarget {
  contactEmail: string | null
  requiresMfa: boolean
  startDate?: string | null
  positionTitle?: string | null
  welcomeEmailStatus?: 'not_sent' | 'sent' | 'failed'
  accountSetupStatus?: 'not_sent' | 'sent' | 'failed'
}

interface SelfServicePasswordResetClaim extends Partial<LoginEmailTarget> {
  eligible: boolean
}

interface SelfServiceUsernameClaim {
  eligible: boolean
  employeeId?: string
  contactEmail?: string
  displayName?: string
  usernames?: string[]
}

interface AuthUser {
  id: string
  email?: string
}

interface AuthMfaFactor {
  id: string
  factor_type?: string
  status?: string
}

interface MfaRecoveryCodeRecord {
  hash: string
  hint: string
}

interface SecurityKeyCredentialRecord {
  id: string
  credentialId: string
  publicKey: string
  counter: number
  transports: AuthenticatorTransportFuture[]
  deviceType: string | null
  backedUp: boolean
  label: string
  createdAt: string
  lastUsedAt: string | null
}

interface SecurityKeyChallengeRecord {
  id: string
  challenge: string
  expiresAt: string
}

interface AccessTokenClaims {
  aal?: string
  amr?: Array<{ method?: string, timestamp?: number }>
  exp?: number
  session_id?: string
  sub?: string
}

interface EmergencyPlatformSessionRegistration {
  accessGeneration?: number
  application?: string
  expiresAt?: string
  id?: string
}

interface EmergencyPlatformSessionAcknowledgement {
  accessGeneration?: number
  acknowledged?: boolean
  acknowledgedAt?: string
  application?: string
  closed?: boolean
  operationId?: string
}

interface SygSphereCommunicationsAuthorizationDecision {
  authorized?: boolean
  context?: unknown
  release?: unknown
  scope?: unknown
  scopeMembershipVerified?: boolean
}

interface HrDocumentUploadMetadata {
  accessClassification: 'confidential' | 'restricted' | 'highly_restricted'
  category: string
  declaredMimeType: string
  description: string
  documentId: string | null
  employeeId: string | null
  idempotencyKey: string
  originalFilename: string
  replacementReason: string | null
  title: string
  vaultCode: string
}

interface HrDocumentUploadOperation {
  bucket: string
  documentId: string
  objectKey: string
  operationId: string
  state: string
  versionId: string
}

interface HrDocumentAccessGrant {
  expiresAt: string
  grantId: string
}

interface HrDocumentAccessObject {
  action: 'preview' | 'view' | 'download'
  bucket: string
  documentId: string
  filename: string
  mimeType: string
  objectKey: string
  versionId: string
}

interface HrDocumentWorkspacePayload {
  actor?: { canManageAny?: boolean }
  documents?: unknown[]
  employees?: unknown[]
  pagination?: Record<string, unknown>
  releaseState?: string
  vaults?: unknown[]
}

interface HrTemplateLibraryPayload {
  categories?: unknown[]
  items?: unknown[]
  libraryVersion?: string
  pagination?: Record<string, unknown>
  permissions?: Record<string, boolean>
  releaseState?: string
  summary?: Record<string, number>
}

interface LicensingDocumentUploadMetadata {
  credentialId: string
  declaredMimeType: string
  idempotencyKey: string
  originalFilename: string
}

interface LicensingSubmissionDocumentUploadMetadata {
  declaredMimeType: string
  idempotencyKey: string
  originalFilename: string
  submissionId: string
}

interface PrivateDocumentUploadOperation {
  bucket: string
  documentId: string
  objectKey: string
  state: 'pending' | 'stored' | 'failed'
}

interface LicensingDocumentAccessObject {
  action: 'preview' | 'download'
  bucket: string
  filename: string
  mimeType: string
  objectKey: string
}

interface ClientDocumentUploadMetadata {
  accessClassification: 'confidential' | 'restricted' | 'highly_restricted'
  category: 'proposal' | 'contract' | 'amendment' | 'pricing' | 'post_order' | 'insurance' | 'correspondence' | 'report' | 'photo' | 'video' | 'other'
  clientId: string
  declaredMimeType: string
  description: string
  effectiveOn: string | null
  expiresOn: string | null
  idempotencyKey: string
  originalFilename: string
  portalState: 'internal_only' | 'eligible_to_share' | 'awaiting_approval' | 'published_to_client' | 'withdrawn'
  receiptVersion?: 2
  title: string
}

interface ClientDocumentAccessObject {
  action: 'preview' | 'download'
  bucket: string
  filename: string
  mimeType: string
  objectKey: string
}

interface PatrolEvidenceUploadOperation {
  bucket: string
  evidenceId: string
  objectKey: string
  replay?: boolean
  status?: 'stored' | 'pending_upload'
}

interface PatrolEvidenceAccessObject {
  action: 'preview' | 'download'
  bucket: string
  filename: string
  mimeType: string
  objectKey: string
  ownerEmployeeId: string
}

interface HrDocumentWorkflowPayload {
  assignments?: unknown[]
  pagination?: Record<string, unknown>
  releaseState?: string
  requests?: unknown[]
}

interface DocumentStudioWorkspacePayload {
  releaseState?: Record<string, boolean>
  permissions?: Record<string, boolean>
  summary?: Record<string, number>
  templates?: unknown[]
  envelopes?: unknown[]
  policies?: unknown[]
  processing?: unknown[]
  pagination?: Record<string, unknown>
}

interface SignatureActionResult {
  envelopeId: string
  eventId?: string
  idempotent?: boolean
  finalizationRequired?: boolean
  recipientId: string
  status: string
}

interface SignatureFinalizationPayload {
  state: 'processing' | 'completed'
  jobId?: string
  envelopeId: string
  documentId?: string
  documentTitle?: string
  sourceVersionId?: string
  sourceVersionNumber?: number
  sourceBucket?: string
  sourceObjectKey?: string
  sourceFilename?: string
  sourceMimeType?: string
  sourceChecksum?: string
  nextVersionNumber?: number
  policy?: Record<string, unknown>
  recipients?: Array<Record<string, unknown>>
  events?: Array<Record<string, unknown>>
  finalVersionId?: string
}

interface SignatureCertificateAccess {
  bucket: string
  objectKey: string
  filename: string
  mimeType: string
  checksum: string
}

interface NotificationJob {
  id: string
  messageType?: string
  aggregateType?: string
  aggregateId?: string
  recipients: string[]
  message: {
    subject: string
    text: string
    html?: string
    supportTicket?: { ticketNumber?: unknown }
    [ticketAction]?: string
    [systemAction]?: { url: string; label: string }
  }
}

interface EmailAuditContext {
  notificationType: string
  relatedRecordType?: string | null
  relatedRecordId?: string | null
}

interface EmailDeliveryResult {
  sent: string[]
  suppressed: string[]
  failed: Array<{ recipient: string, error: string }>
}

type EmailAuditMode = 'deferred' | 'inline'

interface AttendanceReportPayload {
  id: string
  callOffId?: string | null
  employeeId: string
  employeeName: string
  username: string
  eventType: 'called_in_sick' | 'call_off'
  status: string
  operationalDate: string
  shiftId: string | null
  startsAt: string | null
  endsAt: string | null
  timeZone: string
  siteName: string | null
  siteCode: string | null
  postName: string | null
  eventName: string | null
  locationName: string
  note: string
  createdAt: string
  created?: boolean
  alreadyRecorded?: boolean
  dispatchAlreadyNotified?: boolean
  dispatchTo: string
}

interface MaintenanceStatusWindow {
  accessMode: 'notice' | 'read_only' | 'unavailable'
  endsAt: string
  featureCodes: string[]
  title: string
}

interface MaintenanceStatusPayload {
  active?: MaintenanceStatusWindow[]
}

const maxJsonBodyBytes = 4096
const maxCommsSessionDescriptionBytes = 70 * 1024
const maxWebAuthnBodyBytes = 64 * 1024
const maxHrDocumentBytes = 25 * 1024 * 1024
const maxHrDocumentMetadataBytes = 16 * 1024
const recentDocumentMfaSeconds = 15 * 60
const recentHrMfaSeconds = 30 * 60
const defaultAppUrl = 'https://app.sygilant.us'
const legacyProductionWorkerHostname = 'sygshift.sygilant.workers.dev'
const defaultSupportEmail = 'jbrown@guardianshipsecurity.net'
const dispatchAlertEmail = 'dispatch@guardianshipsecurity.net'
class ApiError extends Error {
  readonly code: string
  readonly status: number

  constructor(code: string, status: number, detail: string) {
    super(detail)
    this.code = code
    this.status = status
  }
}

class SupabaseRequestError extends Error {
  readonly status: number
  readonly code: string | null
  readonly operation: string

  constructor(message: string, status: number, code: string | null, operation: string) {
    super(message)
    this.name = 'SupabaseRequestError'
    this.status = status
    this.code = code
    this.operation = operation
  }
}

type LoginInstructionsStage = 'target_lookup' | 'auth_lookup' | 'auth_create' | 'auth_update' | 'account_link' | 'email'

const loginInstructionsStageDetails: Record<LoginInstructionsStage, string> = {
  target_lookup: 'The employee login details could not be verified. Refresh the account before trying again.',
  auth_lookup: 'The account service could not be checked. No login instructions were sent. Check account status before trying again.',
  auth_create: 'The account-creation step could not be confirmed. Check account status before trying again.',
  auth_update: 'The account-update step could not be confirmed. Check account status before trying again.',
  account_link: 'The login-account link could not be confirmed. Check account status before trying again.',
  email: 'The login-instructions email step could not be confirmed. Check account and delivery history before trying again.',
}

class LoginInstructionsError extends ApiError {
  readonly stage: LoginInstructionsStage

  constructor(stage: LoginInstructionsStage, status = 502) {
    super(`login_instructions_${stage}_failed`, status, loginInstructionsStageDetails[stage])
    this.stage = stage
  }
}

function safeProviderErrorCode(value: unknown): string | null {
  return typeof value === 'string' && /^[A-Za-z0-9_]{1,80}$/.test(value) ? value : null
}

function loginInstructionsFailure(stage: LoginInstructionsStage, requestId: string, error: unknown): LoginInstructionsError {
  if (error instanceof LoginInstructionsError) return error
  console.warn(JSON.stringify({
    event: 'login_instructions_failed',
    requestId,
    stage,
    upstreamCode: error instanceof SupabaseRequestError || error instanceof ApiError ? safeProviderErrorCode(error.code) : null,
    upstreamStatus: error instanceof SupabaseRequestError || error instanceof ApiError ? error.status : null,
  }))
  return new LoginInstructionsError(stage, error instanceof ApiError ? error.status : 502)
}

const contentSecurityPolicy = [
  "default-src 'self'",
  "base-uri 'self'",
  "connect-src 'self' https://*.supabase.co wss://*.supabase.co",
  "font-src 'self'",
  "form-action 'self' https://sygilant.us",
  "frame-ancestors 'self'",
  "img-src 'self' data: blob: https://*.supabase.co",
  "object-src 'none'",
  "script-src 'self'",
  "style-src 'self'",
  "style-src-attr 'unsafe-inline'",
  'upgrade-insecure-requests',
].join('; ')

const baseSecurityHeaders = {
  'cross-origin-opener-policy': 'same-origin',
  'cross-origin-resource-policy': 'same-origin',
  // Media permission remains user-initiated in the Communications surface.
  // This header merely allows that protected feature to request a device; it
  // does not grant camera or microphone access automatically.
  'permissions-policy': 'camera=(self), microphone=(self), geolocation=(self), payment=(), usb=()',
  'referrer-policy': 'no-referrer',
  'x-content-type-options': 'nosniff',
  'x-frame-options': 'SAMEORIGIN',
  'x-robots-tag': 'noindex, nofollow, noarchive',
} as const

function isLocalDevelopment(hostname: string): boolean {
  return hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '[::1]'
}

function canonicalPublicAppOrigin(environment: Environment): string | null {
  const configured = environment.SYGSHIFT_PUBLIC_APP_URL?.trim() || defaultAppUrl

  try {
    const candidate = new URL(configured)
    const expected = new URL(defaultAppUrl)
    if (
      candidate.protocol !== 'https:'
      || candidate.hostname !== expected.hostname
      || candidate.port
      || candidate.username
      || candidate.password
      || (candidate.pathname !== '/' && candidate.pathname !== '')
      || candidate.search
      || candidate.hash
    ) return null
    return candidate.origin
  } catch {
    return null
  }
}

function legacyProductionNavigationRedirect(
  request: Request,
  environment: Environment,
  requestUrl: URL,
): Response | null {
  if (requestUrl.hostname !== legacyProductionWorkerHostname) return null
  if (request.method !== 'GET' && request.method !== 'HEAD') return null
  if (requestUrl.pathname.startsWith('/api/')) return null

  const fetchMode = request.headers.get('sec-fetch-mode')?.toLowerCase()
  const fetchDestination = request.headers.get('sec-fetch-dest')?.toLowerCase()
  const acceptsHtml = request.headers.get('accept')
    ?.split(',')
    .some((value) => value.trim().split(';', 1)[0]?.toLowerCase() === 'text/html') ?? false
  if (fetchMode !== 'navigate' && fetchDestination !== 'document' && !acceptsHtml) return null

  const canonicalOrigin = canonicalPublicAppOrigin(environment)
  if (!canonicalOrigin) return null

  const destination = new URL(canonicalOrigin)
  destination.pathname = requestUrl.pathname
  destination.search = requestUrl.search
  return new Response(null, {
    headers: {
      'cache-control': 'no-store',
      location: destination.toString(),
      vary: 'Sec-Fetch-Dest, Sec-Fetch-Mode',
    },
    status: 308,
  })
}

function json(payload: unknown, status = 200, additionalHeaders?: HeadersInit): Response {
  const headers = new Headers(additionalHeaders)
  headers.set('cache-control', 'no-store')
  headers.set('content-type', 'application/json; charset=utf-8')
  return Response.json(payload, { status, headers })
}

function errorJson(error: string, requestId: string, status: number, detail?: string): Response {
  return json(detail ? { error, detail, requestId } : { error, requestId }, status)
}

function configuredSupabase(environment: Environment) {
  const url = environment.SUPABASE_URL?.trim() || environment.VITE_SUPABASE_URL?.trim()
  const publishableKey = environment.SUPABASE_PUBLISHABLE_KEY?.trim() || environment.VITE_SUPABASE_PUBLISHABLE_KEY?.trim()
  const serviceRoleKey = environment.SUPABASE_SERVICE_ROLE_KEY?.trim()

  if (!url || !publishableKey || !serviceRoleKey) return null
  return { publishableKey, serviceRoleKey, url: url.replace(/\/+$/, '') }
}

async function readJsonBody(request: Request): Promise<Record<string, unknown>> {
  return readJsonBodyWithin(request, maxJsonBodyBytes)
}

async function readJsonBodyWithin(request: Request, maximumBytes: number): Promise<Record<string, unknown>> {
  if (!request.body) return {}

  const contentLength = request.headers.get('content-length')
  if (contentLength && Number(contentLength) > maximumBytes) {
    throw new ApiError('request_body_too_large', 413, 'The request body is too large.')
  }

  const text = await request.text()
  if (new TextEncoder().encode(text).length > maximumBytes) {
    throw new ApiError('request_body_too_large', 413, 'The request body is too large.')
  }
  if (!text.trim()) return {}

  let payload: unknown
  try {
    payload = JSON.parse(text)
  } catch {
    throw new ApiError('invalid_json', 400, 'The request body must be valid JSON.')
  }

  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    throw new ApiError('invalid_json', 400, 'The request body must be a JSON object.')
  }
  return payload as Record<string, unknown>
}

async function readWebAuthnBody(request: Request): Promise<Record<string, unknown>> {
  if (!request.body) return {}
  const contentLength = request.headers.get('content-length')
  if (contentLength && Number(contentLength) > maxWebAuthnBodyBytes) {
    throw new ApiError('request_body_too_large', 413, 'The security-key response is too large.')
  }
  const text = await request.text()
  if (new TextEncoder().encode(text).length > maxWebAuthnBodyBytes) {
    throw new ApiError('request_body_too_large', 413, 'The security-key response is too large.')
  }
  if (!text.trim()) return {}
  try {
    const payload = JSON.parse(text) as unknown
    if (!payload || typeof payload !== 'object' || Array.isArray(payload)) throw new Error('invalid object')
    return payload as Record<string, unknown>
  } catch {
    throw new ApiError('invalid_json', 400, 'The request body must be a valid JSON object.')
  }
}

export function validateSuppliedTemporaryPassword(password: string, username: string): string[] {
  const failures: string[] = []
  const lowerPassword = password.toLowerCase()
  const normalizedUsername = username.trim().toLowerCase()

  if (password.length < 12) failures.push('Use at least 12 characters.')
  if (!/[a-z]/.test(password)) failures.push('Add a lowercase letter.')
  if (!/[A-Z]/.test(password)) failures.push('Add an uppercase letter.')
  if (!/[0-9]/.test(password)) failures.push('Add a number.')
  if (!/[^A-Za-z0-9]/.test(password)) failures.push('Add a symbol.')
  if (normalizedUsername && lowerPassword.includes(normalizedUsername)) failures.push('Do not include the username.')

  for (const blockedTerm of ['password', 'sygshift', 'sygilant', 'security', 'welcome', 'temporary']) {
    if (lowerPassword.includes(blockedTerm)) {
      failures.push('Avoid common or company-related words.')
      break
    }
  }

  return failures
}

async function supabaseJson<T>(url: string, init: RequestInit): Promise<T> {
  const response = await fetch(url, init)
  const text = await response.text()
  let payload: unknown = null

  if (text) {
    try {
      payload = JSON.parse(text)
    } catch {
      payload = { message: text }
    }
  }

  if (!response.ok) {
    const data = payload as { code?: unknown; error_code?: unknown; error?: string; error_description?: string; message?: string; msg?: string } | null
    const pathname = new URL(url).pathname
    const operation = pathname.startsWith('/rest/v1/rpc/') ? pathname.slice('/rest/v1/rpc/'.length) : 'supabase_request'
    throw new SupabaseRequestError(
      data?.message || data?.msg || data?.error_description || data?.error || `Supabase request failed with ${response.status}.`,
      response.status,
      safeProviderErrorCode(data?.error_code) ?? safeProviderErrorCode(data?.code),
      operation,
    )
  }

  return payload as T
}

type RpcConfig = { publishableKey?: string; serviceRoleKey?: string; url: string }

interface RpcInvoker {
  <T>(
    config: RpcConfig,
    name: string,
    body: Record<string, unknown>,
    token: string,
    additionalHeaders?: Record<string, string>,
  ): Promise<T>
}

async function callRpc<T>(
  config: RpcConfig,
  name: string,
  body: Record<string, unknown>,
  token: string,
  additionalHeaders?: Record<string, string>,
  signal?: AbortSignal,
): Promise<T> {
  return supabaseJson<T>(`${config.url}/rest/v1/rpc/${name}`, {
    body: JSON.stringify(body),
    headers: {
      ...additionalHeaders,
      apikey: config.publishableKey ?? token,
      authorization: `Bearer ${token}`,
      'content-type': 'application/json',
    },
    method: 'POST',
    signal,
  })
}

const scheduledSupabaseTimeoutMs = 8_000
const scheduledRunBudgetMs = 45_000
const scheduledReadinessFreshnessMs = 3 * 60_000
const scheduledCoordinatorReadTimeoutMs = 1_500
const scheduledCoordinatorOperationTimeoutMs = 3_000

type ConfiguredSourceCommit = {
  valid: true
  value: string
} | {
  valid: false
  value: null
}

function configuredSourceCommit(environment: Environment): ConfiguredSourceCommit {
  if (environment.SYGSHIFT_SOURCE_COMMIT === undefined) return { valid: false, value: null }
  const normalized = environment.SYGSHIFT_SOURCE_COMMIT.trim().toLowerCase()
  if (!/^[0-9a-f]{40}$/.test(normalized)) return { valid: false, value: null }
  return { valid: true, value: normalized }
}

type ScheduledRuntimeCoordinatorStub = Pick<
  ScheduledRuntimeCoordinator,
  | 'acquireCycle'
  | 'getSnapshot'
  | 'recordFailure'
  | 'recordFullSuccess'
  | 'recordRecoverySuccess'
  | 'releaseCycle'
  | 'renewCycle'
>

function scheduledRuntimeCoordinator(environment: Environment): ScheduledRuntimeCoordinatorStub | null {
  const namespace = environment.SCHEDULE_COORDINATOR
  if (!namespace) return null
  return namespace.getByName('production') as ScheduledRuntimeCoordinatorStub
}

async function scheduledRuntimeSnapshotWithTimeout(
  coordinator: ScheduledRuntimeCoordinatorStub,
): Promise<ScheduledRuntimeSnapshot> {
  let timeout: ReturnType<typeof setTimeout> | undefined
  try {
    return await Promise.race([
      coordinator.getSnapshot(),
      new Promise<never>((_resolve, reject) => {
        timeout = setTimeout(() => reject(new Error('Scheduled runtime coordinator readiness timed out.')), scheduledCoordinatorReadTimeoutMs)
      }),
    ])
  } finally {
    if (timeout) clearTimeout(timeout)
  }
}

class ScheduledRuntimeCoordinatorTimeoutError extends Error {
  readonly operation: string

  constructor(operation: string) {
    super(`Scheduled runtime coordinator operation ${operation} timed out.`)
    this.name = 'ScheduledRuntimeCoordinatorTimeoutError'
    this.operation = operation
  }
}

async function scheduledRuntimeCoordinatorCallWithTimeout<T>(
  operation: string,
  call: Promise<T>,
): Promise<T> {
  let timeout: ReturnType<typeof setTimeout> | undefined
  try {
    return await Promise.race([
      call,
      new Promise<never>((_resolve, reject) => {
        timeout = setTimeout(
          () => reject(new ScheduledRuntimeCoordinatorTimeoutError(operation)),
          scheduledCoordinatorOperationTimeoutMs,
        )
      }),
    ])
  } finally {
    if (timeout) clearTimeout(timeout)
  }
}

function startScheduledRuntimeLeaseHeartbeat(
  coordinator: ScheduledRuntimeCoordinatorStub,
  leaseId: string,
  onFailure: (error: Error) => void,
): { stop: () => Promise<Error | null> } {
  let failure: Error | null = null
  let inFlight: Promise<void> = Promise.resolve()
  let stopped = false
  let timer: ReturnType<typeof setTimeout> | undefined

  const schedule = () => {
    timer = setTimeout(() => {
      timer = undefined
      if (stopped) return
      inFlight = (async () => {
        try {
          const renewal = await scheduledRuntimeCoordinatorCallWithTimeout(
            'renew_cycle',
            coordinator.renewCycle({ leaseId }),
          )
          if (!renewal.applied) throw new Error('Scheduled runtime lease renewal was rejected.')
        } catch (error) {
          failure = error instanceof Error ? error : new Error('Scheduled runtime lease renewal failed.')
          stopped = true
          onFailure(failure)
        } finally {
          if (!stopped) schedule()
        }
      })()
    }, scheduledRuntimeLeaseHeartbeatMs)
  }

  schedule()
  return {
    stop: async () => {
      stopped = true
      if (timer) clearTimeout(timer)
      await inFlight
      return failure
    },
  }
}

export class ScheduledSupabaseUnavailableError extends Error {
  readonly operation: string
  readonly status: number | null

  constructor(operation: string, status: number | null, message: string) {
    super(message)
    this.name = 'ScheduledSupabaseUnavailableError'
    this.operation = operation
    this.status = status
  }
}

class ScheduledSupabaseCircuitOpenError extends Error {
  readonly operation: string

  constructor(operation: string) {
    super(`Scheduled database work was contained after ${operation} became unavailable.`)
    this.name = 'ScheduledSupabaseCircuitOpenError'
    this.operation = operation
  }
}

interface ScheduledSupabaseCircuit {
  failedOperation: string | null
  failedStatus: number | null
  open: boolean
  timedOut: boolean
}

function scheduledSupabaseFailureIsTransient(error: unknown, timedOut: boolean): boolean {
  if (timedOut) return true
  if (error instanceof TypeError) return true
  if (error instanceof SupabaseRequestError) {
    if ([408, 425, 429].includes(error.status) || (error.status >= 502 && error.status <= 599)) return true
    if (error.status !== 500) return false
  }
  const message = error instanceof Error ? error.message.toLowerCase() : String(error).toLowerCase()
  return message.includes('connection pool')
    || message.includes('acquiring connection')
    || message.includes('connection timeout')
    || message.includes('timed out')
    || message.includes('too many connections')
    || message.includes('connection reset')
    || message.includes('socket hang up')
    || message.includes('econnreset')
    || message.includes('econnrefused')
    || message.includes('fetch failed')
}

function isScheduledContainmentError(error: unknown): error is ScheduledSupabaseCircuitOpenError | ScheduledSupabaseUnavailableError {
  return error instanceof ScheduledSupabaseCircuitOpenError || error instanceof ScheduledSupabaseUnavailableError
}

function createScheduledRpcInvoker(
  circuit: ScheduledSupabaseCircuit,
  deadlineAt = Date.now() + scheduledRunBudgetMs,
): RpcInvoker {
  return async <T>(
    config: RpcConfig,
    name: string,
    body: Record<string, unknown>,
    token: string,
    additionalHeaders?: Record<string, string>,
  ): Promise<T> => {
    if (circuit.open) throw new ScheduledSupabaseCircuitOpenError(circuit.failedOperation ?? name)

    const remainingRunBudgetMs = deadlineAt - Date.now()
    if (remainingRunBudgetMs <= 0) {
      circuit.failedOperation = name
      circuit.failedStatus = 504
      circuit.open = true
      circuit.timedOut = true
      throw new ScheduledSupabaseUnavailableError(
        name,
        504,
        `Scheduled database work exceeded its ${scheduledRunBudgetMs} ms invocation budget.`,
      )
    }

    const controller = new AbortController()
    let timedOut = false
    const requestTimeoutMs = Math.min(scheduledSupabaseTimeoutMs, remainingRunBudgetMs)
    const timeout = setTimeout(() => {
      timedOut = true
      controller.abort()
    }, requestTimeoutMs)

    try {
      return await callRpc<T>(config, name, body, token, additionalHeaders, controller.signal)
    } catch (error) {
      if (!scheduledSupabaseFailureIsTransient(error, timedOut)) throw error
      const status = error instanceof SupabaseRequestError ? error.status : timedOut ? 504 : null
      circuit.failedOperation = name
      circuit.failedStatus = status
      circuit.open = true
      circuit.timedOut = timedOut
      throw new ScheduledSupabaseUnavailableError(
        name,
        status,
        timedOut
          ? `Scheduled database request ${name} exceeded ${requestTimeoutMs} ms.`
          : `Scheduled database request ${name} is temporarily unavailable.`,
      )
    } finally {
      clearTimeout(timeout)
    }
  }
}

export function protectedMaintenanceWindow(
  status: MaintenanceStatusPayload,
  featureCode: string,
): MaintenanceStatusWindow | null {
  return status.active?.find((window) => (
    window.featureCodes.includes(featureCode)
    && (window.accessMode === 'read_only' || window.accessMode === 'unavailable')
  )) ?? null
}

async function requireMaintenanceWriteAccess(
  config: { serviceRoleKey: string; url: string },
  featureCode: string,
): Promise<void> {
  const status = await callRpc<MaintenanceStatusPayload>(
    config,
    'get_maintenance_status',
    {},
    config.serviceRoleKey,
  )
  const activeWindow = protectedMaintenanceWindow(status, featureCode)
  if (!activeWindow) return

  throw new ApiError(
    'maintenance_write_protected',
    503,
    `${activeWindow.title} is in progress. This area is temporarily read-only and your change was not saved.`,
  )
}

function blockedEmailDomains(environment: Environment): Set<string> {
  return new Set(
    (environment.SYGSHIFT_BLOCKED_EMAIL_DOMAINS?.trim() || 'guardianshipsecurity.net')
      .split(',')
      .map((domain) => domain.trim().toLowerCase().replace(/^@/, ''))
      .filter(Boolean),
  )
}

function isBlockedEmailRecipient(environment: Environment, recipient: string, approvedWorkRecipient?: string): boolean {
  const normalized = recipient.trim().toLowerCase()
  if (isCompanyWorkEmail(normalized)) return normalized !== approvedWorkRecipient
  const domain = normalized.split('@').at(-1) ?? ''
  return blockedEmailDomains(environment).has(domain)
}

function requireApprovedEmployeeEmail(environment: Environment, target: LoginEmailTarget): string {
  const recipient = target.contactEmail?.trim().toLowerCase()
  if (!recipient) {
    throw new ApiError(
      'employee_personal_email_required',
      422,
      `${target.displayName} needs a personal email before SygShift email can be sent.`,
    )
  }
  if (isBlockedEmailRecipient(environment, recipient)) {
    throw new ApiError(
      'email_recipient_suppressed',
      409,
      'SygShift is not sending to @guardianshipsecurity.net while company delivery is blocked. Add a personal email and try again.',
    )
  }
  return recipient
}

function maskEmailAddress(email: string): string {
  const [localPart, domain] = email.split('@')
  if (!localPart || !domain) return 'the employee’s approved personal email'
  const visible = localPart.slice(0, Math.min(2, localPart.length))
  return `${visible}${'*'.repeat(Math.max(3, localPart.length - visible.length))}@${domain}`
}

async function logEmailDelivery(
  environment: Environment,
  recipient: string,
  status: 'sent' | 'failed' | 'suppressed_blocked_domain',
  context: EmailAuditContext,
  failureDetail?: string | null,
  rpc: RpcInvoker = callRpc,
): Promise<void> {
  const config = configuredSupabase(environment)
  if (!config) return
  await rpc(
    { serviceRoleKey: config.serviceRoleKey, url: config.url },
    'service_log_email_delivery',
    {
      target_delivery_status: status,
      target_failure_detail: failureDetail ?? null,
      target_intended_recipient: recipient,
      target_notification_type: context.notificationType,
      target_provider_reference: null,
      target_related_record_id: context.relatedRecordId ?? null,
      target_related_record_type: context.relatedRecordType ?? null,
    },
    config.serviceRoleKey,
  )
}

async function sendAuditedEmail(
  environment: Environment,
  recipients: string | string[],
  message: NotificationJob['message'],
  context: EmailAuditContext,
  replyTo?: string,
  rpc: RpcInvoker = callRpc,
  auditMode: EmailAuditMode = 'inline',
  approvedWorkRecipient?: string,
): Promise<EmailDeliveryResult> {
  if (!environment.EMAIL) throw new ApiError('email_not_configured', 503, 'Cloudflare Email Sending is not configured for this Worker.')
  const fromEmail = environment.SYGSHIFT_EMAIL_FROM?.trim()
  if (!fromEmail) throw new ApiError('email_sender_not_configured', 503, 'The email sender address is not configured.')

  const uniqueRecipients = [...new Set((Array.isArray(recipients) ? recipients : [recipients])
    .map((recipient) => recipient.trim().toLowerCase())
    .filter(Boolean))]
  const result: EmailDeliveryResult = { failed: [], sent: [], suppressed: [] }
  const sentAt = denverTimestamp(new Date())
  const delivered = message[ticketAction] || message[systemAction] ? message : {
    ...message,
    text: message.text + '\n\nSent: ' + sentAt,
    html: (message.html?.trim() || textToHtml(message.text)) + '<p>Sent: ' + escapeHtml(sentAt) + '</p>',
  }

  for (const recipient of uniqueRecipients) {
    if (isBlockedEmailRecipient(environment, recipient, approvedWorkRecipient)) {
      result.suppressed.push(recipient)
      if (auditMode === 'inline') {
        await logEmailDelivery(environment, recipient, 'suppressed_blocked_domain', context, 'Suppressed — Blocked Domain', rpc)
      }
      continue
    }
    try {
      await environment.EMAIL.send({
        attachments: [inlineEmailLogo()],
        from: { email: fromEmail, name: environment.SYGSHIFT_EMAIL_FROM_NAME?.trim() || 'SygShift' },
        html: brandedEmailHtml(delivered, environment.SYGSHIFT_PUBLIC_APP_URL),
        replyTo,
        subject: message.subject,
        text: delivered.text,
        to: recipient,
      })
      result.sent.push(recipient)
      if (auditMode === 'inline') await logEmailDelivery(environment, recipient, 'sent', context, null, rpc)
    } catch (error) {
      const detail = error instanceof Error ? error.message : 'Email delivery failed.'
      result.failed.push({ error: detail, recipient })
      if (auditMode === 'inline') await logEmailDelivery(environment, recipient, 'failed', context, detail, rpc)
    }
  }

  return result
}

async function logDeferredEmailDelivery(
  environment: Environment,
  result: EmailDeliveryResult,
  context: EmailAuditContext,
  rpc: RpcInvoker,
): Promise<void> {
  for (const recipient of result.sent) {
    await logEmailDelivery(environment, recipient, 'sent', context, null, rpc)
  }
  for (const recipient of result.suppressed) {
    await logEmailDelivery(environment, recipient, 'suppressed_blocked_domain', context, 'Suppressed — Blocked Domain', rpc)
  }
  for (const failure of result.failed) {
    await logEmailDelivery(environment, failure.recipient, 'failed', context, failure.error, rpc)
  }
}

function buildSecurityKeyChangeEmail(
  target: LoginEmailTarget,
  action: 'added' | 'removed',
  label: string,
  appUrl: string,
): NotificationJob['message'] {
  const verb = action === 'added' ? 'added to' : 'removed from'
  const subject = action === 'added' ? 'Security key added to your SygShift account' : 'Security key removed from your SygShift account'
  const safeLabel = label.trim() || 'Security key'
  return {
    subject,
    text: [
      `Hello ${target.displayName},`,
      '',
      `The security key “${safeLabel}” was ${verb} your SygShift account.`,
      '',
      'If you made this change, no action is needed.',
      'If you did not make this change, contact an administrator immediately and reset your password.',
      '',
      `When: ${denverTimestamp(new Date())}`,
      `Review your account security: ${appUrl}/account?tab=security`,
    ].join('\n'),
    [systemAction]: { url: appUrl + '/account?tab=security', label: 'Review account security' },
  }
}

async function sendSecurityKeyChangeNotice(
  environment: Environment,
  employeeId: string,
  action: 'added' | 'removed',
  label: string,
  keyId: string,
): Promise<void> {
  const config = configuredSupabase(environment)
  if (!config) return
  try {
    const target = await callRpc<LoginEmailTarget>(
      { serviceRoleKey: config.serviceRoleKey, url: config.url },
      'service_get_employee_login_email_target',
      { target_employee_id: employeeId },
      config.serviceRoleKey,
    )
    if (!target) return
    const recipient = requireApprovedEmployeeEmail(environment, target)
    const appUrl = (environment.SYGSHIFT_PUBLIC_APP_URL?.trim() || defaultAppUrl).replace(/\/+$/, '')
    const delivery = await sendAuditedEmail(
      environment,
      recipient,
      buildSecurityKeyChangeEmail(target, action, label, appUrl),
      {
        notificationType: action === 'added' ? 'security_key_added' : 'security_key_removed',
        relatedRecordId: keyId,
        relatedRecordType: 'security_key',
      },
      defaultSupportEmail,
    )
    if (delivery.failed.length > 0) {
      console.warn(JSON.stringify({ event: 'security_key_notice_failed', employeeId, keyId }))
    }
  } catch {
    // Account-security changes must not be rolled back because an optional notice could not be delivered.
    console.warn(JSON.stringify({ event: 'security_key_notice_unavailable', employeeId, keyId }))
  }
}

async function requireAdminMfa(
  request: Request,
  environment: Environment,
  requiredPermission: 'admin.users.manage' | 'admin.users.invite' | 'admin.users.password_reset' = 'admin.users.manage',
): Promise<{
  config: NonNullable<ReturnType<typeof configuredSupabase>>
  context: SessionContext
  token: string
}> {
  const result = await requireVerifiedOperationsSession(request, environment, 'admin_mfa_required')
  const hasRequiredPermission = result.context.permissions?.includes(requiredPermission) === true

  if (!hasRequiredPermission) {
    const error = requiredPermission === 'admin.users.invite'
      ? 'new_user_invites_permission_required'
      : requiredPermission === 'admin.users.password_reset'
        ? 'password_reset_permission_required'
        : 'admin_users_permission_required'
    throw new Response(JSON.stringify({ error }), {
      headers: { 'content-type': 'application/json; charset=utf-8' },
      status: 403,
    })
  }

  return result
}

function forwardedAssuranceHeaders(request: Request): Record<string, string> | undefined {
  const headers: Record<string, string> = {}
  const trustedDevice = request.headers.get('x-sygshift-trusted-device')
  const trustedDeviceFallback = request.headers.get('x-sygshift-trusted-device-fallback')
  const securityKey = request.headers.get('x-sygshift-security-key')
  const sharedIdentity = request.headers.get('x-sygshift-shared-identity')
  if (trustedDevice) headers['x-sygshift-trusted-device'] = trustedDevice
  if (trustedDeviceFallback) headers['x-sygshift-trusted-device-fallback'] = trustedDeviceFallback
  if (securityKey) headers['x-sygshift-security-key'] = securityKey
  if (sharedIdentity) headers['x-sygshift-shared-identity'] = sharedIdentity
  return Object.keys(headers).length > 0 ? headers : undefined
}

function requiredActionCheckpointAllowsMutation(pathname: string): boolean {
  return pathname.startsWith('/api/v1/account/')
    || pathname === emergencyPlatformSessionRegisterPath
    || pathname === '/api/v1/time/attendance/report'
    || /^\/api\/v1\/hr\/automation\/tasks\/[0-9a-f-]{36}\/(?:viewed|complete)$/i.test(pathname)
    || /^\/api\/v1\/hr\/documents\/assignments\/[0-9a-f-]{36}\/(?:access|complete)$/i.test(pathname)
    || /^\/api\/v1\/hr\/documents\/signatures\/[0-9a-f-]{36}\/(?:access|actions)$/i.test(pathname)
    || pathname === '/api/v1/hr/documents/signatures/adoption'
}

async function requireAuthenticatedSession(request: Request, environment: Environment): Promise<{
  config: NonNullable<ReturnType<typeof configuredSupabase>>
  context: SessionContext
  token: string
}> {
  const config = configuredSupabase(environment)
  if (!config) {
    throw new Response(JSON.stringify({ error: 'server_not_configured' }), {
      headers: { 'content-type': 'application/json; charset=utf-8' },
      status: 503,
    })
  }

  const authorization = request.headers.get('authorization')
  if (!authorization?.startsWith('Bearer ')) {
    throw new Response(JSON.stringify({ error: 'auth_required' }), {
      headers: { 'content-type': 'application/json; charset=utf-8' },
      status: 401,
    })
  }

  const token = authorization.slice('Bearer '.length)
  const payload = await callRpc<SessionContext[] | SessionContext>(
    { publishableKey: config.publishableKey, url: config.url },
    'get_session_context_emergency',
    {},
    token,
    forwardedAssuranceHeaders(request),
  )
  const context = Array.isArray(payload) ? payload[0] : payload

  if (!isActiveEmergencySessionContext(context)) {
    throw new Response(JSON.stringify({ error: 'access_revoked' }), {
      headers: { 'content-type': 'application/json; charset=utf-8' },
      status: 401,
    })
  }

  const pathname = new URL(request.url).pathname
  const mutation = !['GET', 'HEAD', 'OPTIONS'].includes(request.method.toUpperCase())
  if (mutation && !requiredActionCheckpointAllowsMutation(pathname)) {
    const checkpointActive = await callRpc<boolean>(
      { serviceRoleKey: config.serviceRoleKey, url: config.url },
      'service_has_required_action_checkpoint',
      { target_actor_id: context.employee_id },
      config.serviceRoleKey,
    )
    if (checkpointActive) {
      throw new Response(JSON.stringify({
        error: 'required_actions_checkpoint',
        message: 'Complete your Required Actions before making this change.',
      }), {
        headers: { 'content-type': 'application/json; charset=utf-8' },
        status: 423,
      })
    }
  }

  return { config, context, token }
}

const emergencyPlatformSessionRegisterPath = '/api/v1/security/emergency-session/register'
const emergencyPlatformSessionAcknowledgementPath = '/api/v1/security/emergency-session/revocation-acknowledgement'

function requiredBearerToken(request: Request): string {
  const authorization = request.headers.get('authorization')
  if (!authorization?.startsWith('Bearer ')) {
    throw new ApiError('auth_required', 401, 'A protected session is required.')
  }
  const token = authorization.slice('Bearer '.length).trim()
  if (!token) throw new ApiError('auth_required', 401, 'A protected session is required.')
  return token
}

function exactEmergencySessionClaims(token: string): Required<Pick<AccessTokenClaims, 'exp' | 'session_id' | 'sub'>> {
  const claims = accessTokenClaims(token)
  if (!claims
    || !validUuid(claims.session_id ?? '')
    || !validUuid(claims.sub ?? '')
    || !Number.isInteger(claims.exp)
    || (claims.exp ?? 0) * 1000 <= Date.now()) {
    throw new ApiError('auth_required', 401, 'The protected session token is invalid or expired.')
  }
  return {
    exp: claims.exp as number,
    session_id: claims.session_id as string,
    sub: claims.sub as string,
  }
}

async function handleEmergencyPlatformSessionApi(
  request: Request,
  environment: Environment,
  requestId: string,
): Promise<Response> {
  const url = new URL(request.url)
  if (request.method !== 'POST') return errorJson('method_not_allowed', requestId, 405)
  const body = await readJsonBody(request)

  if (url.pathname === emergencyPlatformSessionRegisterPath) {
    const expectedAccessGeneration = body.expectedAccessGeneration
    if (!Number.isInteger(expectedAccessGeneration) || Number(expectedAccessGeneration) <= 0) {
      throw new ApiError('invalid_access_generation', 422, 'The expected access generation is required.')
    }
    const session = await requireAuthenticatedSession(request, environment)
    if (session.context.accessGeneration !== expectedAccessGeneration) {
      throw new ApiError('access_generation_changed', 409, 'The centralized access generation changed during verification.')
    }
    const claims = exactEmergencySessionClaims(session.token)
    let registration: EmergencyPlatformSessionRegistration
    try {
      registration = await callRpc<EmergencyPlatformSessionRegistration>(
        { serviceRoleKey: session.config.serviceRoleKey, url: session.config.url },
        'sygilant_service_register_emergency_platform_session',
        {
          target_access_generation: session.context.accessGeneration,
          target_application: 'sygshift',
          target_auth_user_id: claims.sub,
          target_employee_id: session.context.employee_id,
          target_expires_at: new Date(claims.exp * 1000).toISOString(),
          target_provider_session_hash: await sha256Hex(claims.session_id),
        },
        session.config.serviceRoleKey,
      )
    } catch (error) {
      if (error instanceof SupabaseRequestError && error.status < 500) {
        throw new ApiError('access_revoked', 401, 'The centralized access session is no longer active.')
      }
      throw new ApiError('platform_session_registration_unavailable', 503, 'The centralized session registry is unavailable.')
    }
    if (!validUuid(registration.id ?? '')
      || registration.application !== 'sygshift'
      || registration.accessGeneration !== session.context.accessGeneration
      || typeof registration.expiresAt !== 'string') {
      throw new ApiError('invalid_platform_session_registration', 502, 'The centralized session registry returned an invalid response.')
    }
    return json({ ...registration, registered: true, requestId })
  }

  if (url.pathname === emergencyPlatformSessionAcknowledgementPath) {
    const operationId = typeof body.operationId === 'string' ? body.operationId : ''
    const accessGeneration = body.accessGeneration
    if (!validUuid(operationId)
      || !Number.isInteger(accessGeneration)
      || Number(accessGeneration) <= 0) {
      throw new ApiError('invalid_revocation_acknowledgement', 422, 'The exact revocation operation and access generation are required.')
    }
    const config = configuredSupabase(environment)
    if (!config) throw new ApiError('server_not_configured', 503, 'Centralized access services are not configured.')
    const token = requiredBearerToken(request)
    const claims = exactEmergencySessionClaims(token)
    let acknowledgement: EmergencyPlatformSessionAcknowledgement
    try {
      acknowledgement = await callRpc<EmergencyPlatformSessionAcknowledgement>(
        { publishableKey: config.publishableKey, url: config.url },
        'acknowledge_emergency_platform_session_revocation',
        {
          target_access_generation: accessGeneration,
          target_application: 'sygshift',
          target_operation_id: operationId,
          target_provider_session_hash: await sha256Hex(claims.session_id),
        },
        token,
      )
    } catch (error) {
      if (error instanceof SupabaseRequestError && [401, 403].includes(error.status)) {
        throw new ApiError('auth_required', 401, 'The revoked session token was not accepted for acknowledgement.')
      }
      if (error instanceof SupabaseRequestError && error.status < 500) {
        throw new ApiError('revocation_acknowledgement_rejected', 409, 'The exact revoked session was not eligible for acknowledgement.')
      }
      throw new ApiError('revocation_acknowledgement_unavailable', 503, 'The revocation acknowledgement service is unavailable.')
    }
    if (acknowledgement.acknowledged !== true
      || acknowledgement.closed !== true
      || acknowledgement.application !== 'sygshift'
      || acknowledgement.operationId !== operationId
      || acknowledgement.accessGeneration !== accessGeneration
      || typeof acknowledgement.acknowledgedAt !== 'string') {
      throw new ApiError('invalid_revocation_acknowledgement', 502, 'The revocation acknowledgement service returned an invalid response.')
    }
    return json({ ...acknowledgement, requestId })
  }

  return errorJson('not_found', requestId, 404)
}

const sygsphereCommunicationsRuntimeEnabled = (environment: Environment): boolean =>
  environment.SYGSHIFT_SYGSPHERE_COMMS_RUNTIME_ENABLED?.trim().toLowerCase() === 'true'

/* This diagnostic is deliberately separate from employee Communications
 * access. It is an administrative infrastructure check, so it requires both
 * a verified MFA session and the existing critical security permission. */
async function requireSygSphereProviderProbeAdmin(
  request: Request,
  environment: Environment,
): Promise<Awaited<ReturnType<typeof requireVerifiedOperationsSession>>> {
  const session = await requireVerifiedOperationsSession(
    request,
    environment,
    'communications_provider_probe_mfa_required',
  )
  requireSessionPermission(session.context, 'admin.security.manage')
  return session
}

/* Sygilant and SygShift are separate origins, but are the two approved
 * SygSphere applications.  Keep this exact allow-list local to the narrow
 * communications API instead of turning the Worker into a general CORS
 * relay.  Cookie-bearing requests must never use a wildcard origin. */
const trustedCommunicationsOrigins = new Set([
  'https://app.sygilant.us',
  'https://sygilant.us',
  // The Worker hostname is also a first-party SygShift launch surface. Keep
  // this exact value (rather than a workers.dev wildcard) so its WebSocket
  // origin can complete the same protected PTT handshake as the custom host.
  'https://sygshift.sygilant.workers.dev',
])

const trustedCommunicationsOrigin = (request: Request): string | null => {
  const origin = request.headers.get('origin')
  return origin && trustedCommunicationsOrigins.has(origin) ? origin : null
}

const communicationsCorsHeaders = (request: Request): HeadersInit => {
  const origin = trustedCommunicationsOrigin(request)
  return origin ? {
    'access-control-allow-credentials': 'true',
    'access-control-allow-headers': 'authorization, content-type, x-sygshift-shared-identity, x-sygshift-security-key, x-sygshift-trusted-device, x-sygshift-trusted-device-fallback, x-sygsphere-comms-route-reference',
    'access-control-allow-methods': 'GET, POST, OPTIONS',
    'access-control-allow-origin': origin,
    'access-control-max-age': '300',
    vary: 'Origin',
  } : {}
}

const communicationsRouteHeaderName = 'x-sygsphere-comms-route-reference'
const communicationsRouteWebSocketProtocolPrefix = 'sygsphere-comms-route.'

type CommunicationsRoute = Readonly<{ routeReference: string, tenantId: string }>

/**
 * A route handle contains only the server-generated tenant route and opaque
 * route reference. It is not a ticket, is held in the current browser tab's
 * memory, and is always checked again against the authenticated identity by
 * the tenant coordinator before it can perform an action.
 */
const communicationsRouteHandle = (tenantId: string, routeReference: string): string =>
  `${tenantId}.${routeReference}`

const parseCommunicationsRouteHandle = (raw: string | null): CommunicationsRoute | null => {
  if (!raw) return null
  const separator = raw.indexOf('.')
  if (separator < 1 || raw.indexOf('.', separator + 1) !== -1) return null
  const tenantId = raw.slice(0, separator)
  const routeReference = parseSygSphereCommsWebSocketRouteReference(raw.slice(separator + 1))
  if (!validUuid(tenantId) || !routeReference) return null
  return { routeReference, tenantId }
}

const parseCommunicationsRouteHeader = (request: Request): CommunicationsRoute | null =>
  parseCommunicationsRouteHandle(request.headers.get(communicationsRouteHeaderName))

/* Browsers do not permit an application to attach arbitrary WebSocket
 * headers. The standard subprotocol offer is the only non-URL, per-socket
 * carrier available at connection time. It contains the same opaque route
 * handle, never the one-use ticket or an identity proof. */
const parseCommunicationsRouteWebSocketProtocol = (request: Request): CommunicationsRoute | null => {
  const candidates = (request.headers.get('sec-websocket-protocol') ?? '')
    .split(',')
    .map((value) => value.trim())
    .filter((value) => value.startsWith(communicationsRouteWebSocketProtocolPrefix))
  if (candidates.length !== 1) return null
  return parseCommunicationsRouteHandle(candidates[0].slice(communicationsRouteWebSocketProtocolPrefix.length))
}

/* The browser requires the server to select an offered WebSocket subprotocol.
 * Rebuild it from the validated route instead of reflecting the request value,
 * so an additional untrusted protocol can never reach the coordinator or the
 * handshake response. */
const selectedCommunicationsRouteWebSocketProtocol = (route: CommunicationsRoute): string =>
  `${communicationsRouteWebSocketProtocolPrefix}${route.tenantId}.${route.routeReference}`

/**
 * The Communications endpoint remains absent from normal user workflows until
 * its server gate is enabled. When a future controlled pilot enables it, this
 * bootstrap mints a one-use, 30-second ticket only after authenticated
 * identity, service-only authorization, scope approval, compatibility, and
 * release evidence all agree. The ticket is returned to the authenticated
 * browser but never placed in a URL or cookie. A per-tab opaque route handle
 * selects the server-derived tenant coordinator; it is checked again against
 * the authenticated identity before it can affect any protected action.
 */
async function handleSygSphereCommunicationsApi(
  request: Request,
  environment: Environment,
  requestId: string,
): Promise<Response> {
  const url = new URL(request.url)

  if (request.method === 'OPTIONS') {
    const origin = trustedCommunicationsOrigin(request)
    if (!origin) return errorJson('method_not_allowed', requestId, 405)
    return new Response(null, { headers: communicationsCorsHeaders(request), status: 204 })
  }

  if (!sygsphereCommunicationsRuntimeEnabled(environment)) {
    return errorJson('communications_unavailable', requestId, 503, 'Communications are not available yet. Continue using SygSphere messages and Dispatch.')
  }

  /* Temporary, hidden-by-default production credential validation. It neither
   * accepts a request body nor uses browser-provided tenancy, provider, or
   * media data. The DO stores a single short audit record and cooldown. */
  if (url.pathname === '/api/comms/v1/internal/provider-smoke') {
    if (request.method !== 'POST') return errorJson('method_not_allowed', requestId, 405)
    const session = await requireSygSphereProviderProbeAdmin(request, environment)
    const authUserId = accessTokenClaims(session.token)?.sub
    if (!authUserId || !validUuid(authUserId) || !environment.TENANT_COMMS) {
      throw new ApiError('communications_provider_probe_unavailable', 503, 'The protected communications check is unavailable.')
    }
    const decision = await callRpc<SygSphereCommunicationsAuthorizationDecision>(
      { serviceRoleKey: session.config.serviceRoleKey, url: session.config.url },
      'service_resolve_sygsphere_communications_command_scope',
      {
        target_auth_user_id: authUserId,
        target_command_kind: 'auth',
        target_conversation_reference: null,
      },
      session.config.serviceRoleKey,
    )
    const authorization = stagedCommsAuthorizationContextSchema.safeParse(decision.context)
    const release = coordinatorReleaseContextSchema.safeParse(decision.release)
    if (
      !authorization.success
      || !release.success
      || authorization.data.authUserId !== authUserId
      || authorization.data.employeeId !== session.context.employee_id
    ) {
      throw new ApiError('communications_provider_probe_unavailable', 503, 'The protected communications check is unavailable.')
    }
    const coordinator = environment.TENANT_COMMS.getByName(tenantCoordinatorObjectName(authorization.data.tenantId))
    const result = await coordinator.runProviderSmokeProbe({
      authorization: authorization.data,
      release: release.data,
      requestId,
    })
    return json(
      { checks: result.checks, outcome: result.outcome },
      result.outcome === 'passed' ? 200 : result.outcome === 'rate_limited' ? 429 : 503,
    )
  }

  if (url.pathname === '/api/comms/v1/bootstrap') {
    if (request.method !== 'POST') return errorJson('method_not_allowed', requestId, 405)
    const session = await requireAuthenticatedSession(request, environment)
    const authUserId = accessTokenClaims(session.token)?.sub
    if (!authUserId || !validUuid(authUserId) || !environment.TENANT_COMMS) {
      throw new ApiError('communications_unavailable', 503, 'Communications are not available yet. Continue using SygSphere messages and Dispatch.')
    }

    const decision = await callRpc<SygSphereCommunicationsAuthorizationDecision>(
      { serviceRoleKey: session.config.serviceRoleKey, url: session.config.url },
      'service_authorize_sygsphere_communications_command',
      { target_auth_user_id: authUserId, target_command_kind: 'auth' },
      session.config.serviceRoleKey,
    )
    const authorization = stagedCommsAuthorizationContextSchema.safeParse(decision.context)
    const release = coordinatorReleaseContextSchema.safeParse(decision.release)
    if (
      decision.authorized !== true
      || decision.scopeMembershipVerified !== true
      || !authorization.success
      || !release.success
      || authorization.data.authUserId !== authUserId
      || authorization.data.employeeId !== session.context.employee_id
    ) {
      throw new ApiError('communications_unavailable', 403, 'Communications are not available for this account. Continue using SygSphere messages and Dispatch.')
    }

    const coordinator = environment.TENANT_COMMS.getByName(tenantCoordinatorObjectName(authorization.data.tenantId))
    const bootstrap = await coordinator.issueWebSocketTicket({
      authorization: authorization.data,
      release: release.data,
      requestId,
      scopeMembershipVerified: true,
    })
    return json({
      connection: {
        expiresAt: bootstrap.expiresAt,
        protocolVersion: 1,
        routeHandle: communicationsRouteHandle(authorization.data.tenantId, bootstrap.routeReference),
        socketPath: '/api/comms/v1/connect',
        ticket: bootstrap.ticket,
      },
      requestId,
    }, 201)
  }

  if (url.pathname === '/api/comms/v1/connect') {
    if (request.method !== 'GET' || request.headers.get('upgrade')?.toLowerCase() !== 'websocket') {
      return errorJson('method_not_allowed', requestId, 405)
    }
    const origin = request.headers.get('origin')
    if (origin && !trustedCommunicationsOrigins.has(origin)) {
      return errorJson('communications_unavailable', requestId, 403, 'Communications connection is unavailable. Reopen Communications and try again.')
    }
    const route = parseCommunicationsRouteWebSocketProtocol(request)
    if (!route || !environment.TENANT_COMMS) {
      return errorJson('communications_unavailable', requestId, 404, 'Communications connection is unavailable. Reopen Communications and try again.')
    }
    const headers = new Headers(request.headers)
    headers.delete('cookie')
    headers.set('x-sygsphere-comms-route-reference', route.routeReference)
    headers.set('sec-websocket-protocol', selectedCommunicationsRouteWebSocketProtocol(route))
    const coordinator = environment.TENANT_COMMS.getByName(tenantCoordinatorObjectName(route.tenantId))
    return coordinator.fetch(new Request(request, { headers }))
  }

  if (url.pathname === '/api/comms/v1/authorization/refresh') {
    if (request.method !== 'POST') return errorJson('method_not_allowed', requestId, 405)
    const session = await requireAuthenticatedSession(request, environment)
    const authUserId = accessTokenClaims(session.token)?.sub
    const route = parseCommunicationsRouteHeader(request)
    if (!authUserId || !validUuid(authUserId) || !route || !environment.TENANT_COMMS) {
      throw new ApiError('communications_unavailable', 403, 'Communications are not available for this account. Continue using SygSphere messages and Dispatch.')
    }
    const decision = await callRpc<SygSphereCommunicationsAuthorizationDecision>(
      { serviceRoleKey: session.config.serviceRoleKey, url: session.config.url },
      'service_authorize_sygsphere_communications_command',
      { target_auth_user_id: authUserId, target_command_kind: 'auth' },
      session.config.serviceRoleKey,
    )
    const authorization = stagedCommsAuthorizationContextSchema.safeParse(decision.context)
    const release = coordinatorReleaseContextSchema.safeParse(decision.release)
    if (
      decision.authorized !== true || decision.scopeMembershipVerified !== true
      || !authorization.success || !release.success
      || authorization.data.authUserId !== authUserId || authorization.data.employeeId !== session.context.employee_id
      || authorization.data.tenantId !== route.tenantId
    ) {
      throw new ApiError('communications_unavailable', 403, 'Communications are not available for this account. Continue using SygSphere messages and Dispatch.')
    }
    const coordinator = environment.TENANT_COMMS.getByName(tenantCoordinatorObjectName(route.tenantId))
    const refreshedConnections = await coordinator.refreshWebSocketAuthorization({
      authorization: authorization.data,
      release: release.data,
      routeReference: route.routeReference,
      scopeMembershipVerified: true,
    })
    return json({ refreshedConnections, requestId }, 200)
  }

  /**
   * Browser commands travel through this protected Worker boundary rather
   * than directly to the tenant DO. The Worker resolves active SygSphere
   * membership server-side and forwards only the resulting scope reference.
   * A socket is used for delivery, never as a browser authority channel.
   */
  if (url.pathname === '/api/comms/v1/commands') {
    if (request.method !== 'POST') return errorJson('method_not_allowed', requestId, 405)
    const session = await requireAuthenticatedSession(request, environment)
    const authUserId = accessTokenClaims(session.token)?.sub
    const route = parseCommunicationsRouteHeader(request)
    if (!authUserId || !validUuid(authUserId) || !route || !environment.TENANT_COMMS) {
      throw new ApiError('communications_unavailable', 403, 'Communications are not available for this account. Continue using SygSphere messages and Dispatch.')
    }

    let command: ReturnType<typeof parseSygSphereCommsCommand>
    try {
      command = parseSygSphereCommsCommand((await readJsonBodyWithin(request, maxJsonBodyBytes)).command)
    } catch {
      throw new ApiError('invalid_communications_command', 422, 'That communications action could not be understood. Reopen Communications and try again.')
    }

    const conversationReference = command.kind === 'floor.request'
      ? command.payload.channelReference
      : command.kind === 'call.request' || command.kind === 'meeting.create'
        ? command.payload.conversationReference
        : null
    const decision = await callRpc<SygSphereCommunicationsAuthorizationDecision>(
      { serviceRoleKey: session.config.serviceRoleKey, url: session.config.url },
      'service_resolve_sygsphere_communications_command_scope',
      {
        target_auth_user_id: authUserId,
        target_command_kind: command.kind,
        target_conversation_reference: conversationReference,
      },
      session.config.serviceRoleKey,
    )
    const authorization = stagedCommsAuthorizationContextSchema.safeParse(decision.context)
    const release = coordinatorReleaseContextSchema.safeParse(decision.release)
    const scope = decision.scope === null || decision.scope === undefined
      ? null
      : communicationsCommandScopeSchema.safeParse(decision.scope)
    if (
      decision.authorized !== true || decision.scopeMembershipVerified !== true
      || !authorization.success || !release.success
      || authorization.data.authUserId !== authUserId
      || authorization.data.employeeId !== session.context.employee_id
      || authorization.data.tenantId !== route.tenantId
      || (command.kind === 'call.request' && (!scope || !scope.success || scope.data.kind !== 'direct_conversation'))
      || (command.kind === 'floor.request' && (
        !scope || !scope.success || scope.data.kind !== 'channel_conversation'
        || scope.data.channelReference !== command.payload.channelReference
      ))
      || (command.kind === 'meeting.create' && (
        !scope || !scope.success || scope.data.kind !== 'channel_conversation'
        || scope.data.channelReference !== command.payload.conversationReference
      ))
      || (!['call.request', 'floor.request', 'meeting.create'].includes(command.kind) && scope !== null)
    ) {
      throw new ApiError('communications_unavailable', 403, 'Communications are not available for this action. Continue using SygSphere messages and Dispatch.')
    }

    const coordinator = environment.TENANT_COMMS.getByName(tenantCoordinatorObjectName(authorization.data.tenantId))
    const outcome = await coordinator.dispatch({
      authorization: authorization.data,
      command,
      connectionRouteReference: route.routeReference,
      release: release.data,
      requestId,
      scope: scope && scope.success ? scope.data : null,
    })
    return json({ outcome: outcome.outcome, requestId }, 202)
  }

  /** PTT media setup is a separate, protected offer path.  A caller can only
   * prepare its own reserved floor; a listener can only prepare an active
   * transmission whose server-stored channel membership includes them. */
  if (url.pathname === '/api/comms/v1/ptt/prepare') {
    if (request.method !== 'POST') return errorJson('method_not_allowed', requestId, 405)
    const session = await requireAuthenticatedSession(request, environment)
    const authUserId = accessTokenClaims(session.token)?.sub
    const route = parseCommunicationsRouteHeader(request)
    let body: Record<string, unknown>
    try { body = await readJsonBodyWithin(request, maxJsonBodyBytes) } catch (error) {
      if (error instanceof ApiError) throw error
      throw new ApiError('invalid_communications_media', 422, 'Push-to-talk setup could not be understood. Please try again.')
    }
    const transmissionRequestId = typeof body.transmissionRequestId === 'string' && validUuid(body.transmissionRequestId) ? body.transmissionRequestId : null
    const mode = body.mode === 'publisher' || body.mode === 'listener' ? body.mode : null
    const channelReference = typeof body.channelReference === 'string' && validUuid(body.channelReference) ? body.channelReference : null
    if (!authUserId || !validUuid(authUserId) || !route || !environment.TENANT_COMMS || !transmissionRequestId || !mode || (mode === 'publisher' && !channelReference)) {
      throw new ApiError('invalid_communications_media', 422, 'Push-to-talk setup could not be understood. Please try again.')
    }
    const decision = await callRpc<SygSphereCommunicationsAuthorizationDecision>(
      { serviceRoleKey: session.config.serviceRoleKey, url: session.config.url },
      'service_resolve_sygsphere_communications_command_scope',
      {
        target_auth_user_id: authUserId,
        target_command_kind: mode === 'publisher' ? 'floor.request' : 'ptt.listen',
        target_conversation_reference: mode === 'publisher' ? channelReference : null,
      },
      session.config.serviceRoleKey,
    )
    const authorization = stagedCommsAuthorizationContextSchema.safeParse(decision.context)
    const release = coordinatorReleaseContextSchema.safeParse(decision.release)
    const scope = decision.scope === null || decision.scope === undefined ? null : channelConversationCommandScopeSchema.safeParse(decision.scope)
    if (
      decision.authorized !== true || decision.scopeMembershipVerified !== true || !authorization.success || !release.success
      || authorization.data.authUserId !== authUserId || authorization.data.employeeId !== session.context.employee_id
      || authorization.data.tenantId !== route.tenantId
      || (mode === 'publisher' && (!scope?.success || scope.data.channelReference !== channelReference))
      || (mode === 'listener' && scope !== null)
    ) {
      throw new ApiError('communications_unavailable', 403, 'Push-to-talk is not available for this channel. Continue using SygSphere messages and Dispatch.')
    }
    const coordinator = environment.TENANT_COMMS.getByName(tenantCoordinatorObjectName(authorization.data.tenantId))
    const preparation = mode === 'publisher'
      ? await coordinator.preparePttAudio({
        authorization: authorization.data,
        channelReference,
        connectionRouteReference: route.routeReference,
        release: release.data,
        requestId,
        transmissionRequestId,
      })
      : await coordinator.preparePttListen({
        authorization: authorization.data,
        connectionRouteReference: route.routeReference,
        release: release.data,
        requestId,
        transmissionRequestId,
      })
    if (preparation.outcome !== 'accepted' || !preparation.iceServers) {
      throw new ApiError('communications_unavailable', 503, 'Push-to-talk is temporarily unavailable. Please release and hold again.')
    }
    return json({ iceServers: preparation.iceServers, requestId }, 200)
  }

  if (url.pathname === '/api/comms/v1/ptt/audio' || url.pathname === '/api/comms/v1/ptt/listen') {
    if (request.method !== 'POST') return errorJson('method_not_allowed', requestId, 405)
    const session = await requireAuthenticatedSession(request, environment)
    const authUserId = accessTokenClaims(session.token)?.sub
    const route = parseCommunicationsRouteHeader(request)
    let body: Record<string, unknown>
    try { body = await readJsonBodyWithin(request, maxCommsSessionDescriptionBytes) } catch (error) {
      if (error instanceof ApiError) throw error
      throw new ApiError('invalid_communications_media', 422, 'Push-to-talk audio could not be understood. Please release and hold again.')
    }
    const publisher = url.pathname === '/api/comms/v1/ptt/audio'
    const transmissionRequestId = typeof body.transmissionRequestId === 'string' && validUuid(body.transmissionRequestId) ? body.transmissionRequestId : null
    const channelReference = typeof body.channelReference === 'string' && validUuid(body.channelReference) ? body.channelReference : null
    const offer = typeof body.offer === 'string' && body.offer.length > 0 && body.offer.length <= 65_536 ? body.offer : null
    const transceiverMid = validSygSphereTransceiverMid(body.transceiverMid) ? body.transceiverMid : null
    if (!authUserId || !validUuid(authUserId) || !route || !environment.TENANT_COMMS || !transmissionRequestId
      || (publisher && (!offer || !channelReference || !transceiverMid))) {
      throw new ApiError('invalid_communications_media', 422, 'Push-to-talk audio could not be understood. Please release and hold again.')
    }
    const decision = await callRpc<SygSphereCommunicationsAuthorizationDecision>(
      { serviceRoleKey: session.config.serviceRoleKey, url: session.config.url },
      'service_resolve_sygsphere_communications_command_scope',
      {
        target_auth_user_id: authUserId,
        target_command_kind: publisher ? 'floor.request' : 'ptt.listen',
        target_conversation_reference: publisher ? channelReference : null,
      },
      session.config.serviceRoleKey,
    )
    const authorization = stagedCommsAuthorizationContextSchema.safeParse(decision.context)
    const release = coordinatorReleaseContextSchema.safeParse(decision.release)
    const scope = decision.scope === null || decision.scope === undefined ? null : channelConversationCommandScopeSchema.safeParse(decision.scope)
    if (
      decision.authorized !== true || decision.scopeMembershipVerified !== true || !authorization.success || !release.success
      || authorization.data.authUserId !== authUserId || authorization.data.employeeId !== session.context.employee_id
      || authorization.data.tenantId !== route.tenantId
      || (publisher && (!scope?.success || scope.data.channelReference !== channelReference))
      || (!publisher && scope !== null)
    ) {
      throw new ApiError('communications_unavailable', 403, 'Push-to-talk is not available for this channel. Continue using SygSphere messages and Dispatch.')
    }
    const coordinator = environment.TENANT_COMMS.getByName(tenantCoordinatorObjectName(authorization.data.tenantId))
    const started = publisher
      ? await coordinator.startPttAudio({
        authorization: authorization.data,
        channelReference,
        connectionRouteReference: route.routeReference,
        offer,
        release: release.data,
        requestId,
        transceiverMid,
        transmissionRequestId,
      })
      : await coordinator.startPttListen({
        authorization: authorization.data,
        connectionRouteReference: route.routeReference,
        release: release.data,
        requestId,
        transmissionRequestId,
      })
    return json({ outcome: started.outcome, requestId }, 202)
  }

  /** A subscriber acknowledges only after it has applied the provider's
   * SDP offer and returned its answer. This protected path is intentionally separate from the
   * delivery WebSocket so a browser cannot forge floor readiness. */
  if (url.pathname === '/api/comms/v1/ptt/listener-ready') {
    if (request.method !== 'POST') return errorJson('method_not_allowed', requestId, 405)
    const session = await requireAuthenticatedSession(request, environment)
    const authUserId = accessTokenClaims(session.token)?.sub
    const route = parseCommunicationsRouteHeader(request)
    let body: Record<string, unknown>
    try { body = await readJsonBodyWithin(request, maxJsonBodyBytes) } catch (error) {
      if (error instanceof ApiError) throw error
      throw new ApiError('invalid_communications_media', 422, 'Push-to-talk readiness could not be understood. Please try again.')
    }
    const transmissionRequestId = typeof body.transmissionRequestId === 'string' && validUuid(body.transmissionRequestId) ? body.transmissionRequestId : null
    if (!authUserId || !validUuid(authUserId) || !route || !environment.TENANT_COMMS || !transmissionRequestId) {
      throw new ApiError('invalid_communications_media', 422, 'Push-to-talk readiness could not be understood. Please try again.')
    }
    const decision = await callRpc<SygSphereCommunicationsAuthorizationDecision>(
      { serviceRoleKey: session.config.serviceRoleKey, url: session.config.url },
      'service_resolve_sygsphere_communications_command_scope',
      { target_auth_user_id: authUserId, target_command_kind: 'ptt.listen', target_conversation_reference: null },
      session.config.serviceRoleKey,
    )
    const authorization = stagedCommsAuthorizationContextSchema.safeParse(decision.context)
    const release = coordinatorReleaseContextSchema.safeParse(decision.release)
    if (
      decision.authorized !== true || decision.scopeMembershipVerified !== true || !authorization.success || !release.success
      || authorization.data.authUserId !== authUserId || authorization.data.employeeId !== session.context.employee_id
      || authorization.data.tenantId !== route.tenantId || (decision.scope !== null && decision.scope !== undefined)
    ) {
      throw new ApiError('communications_unavailable', 403, 'Push-to-talk is not available for this channel. Continue using SygSphere messages and Dispatch.')
    }
    const coordinator = environment.TENANT_COMMS.getByName(tenantCoordinatorObjectName(authorization.data.tenantId))
    const acknowledged = await coordinator.acknowledgePttListenerReady({
      authorization: authorization.data,
      connectionRouteReference: route.routeReference,
      release: release.data,
      requestId,
      transmissionRequestId,
    })
    return json({ outcome: acknowledged.outcome, requestId }, 202)
  }

  /** A selected listener can report an unrecoverable local setup failure only
   * while its server-owned floor is still preparing. This removes that exact
   * listener requirement; it never accepts a browser-provided reason, channel
   * membership, or authority to terminate another participant's media. */
  if (url.pathname === '/api/comms/v1/ptt/listener-failed') {
    if (request.method !== 'POST') return errorJson('method_not_allowed', requestId, 405)
    const session = await requireAuthenticatedSession(request, environment)
    const authUserId = accessTokenClaims(session.token)?.sub
    const route = parseCommunicationsRouteHeader(request)
    let body: Record<string, unknown>
    try { body = await readJsonBodyWithin(request, maxJsonBodyBytes) } catch (error) {
      if (error instanceof ApiError) throw error
      throw new ApiError('invalid_communications_media', 422, 'Push-to-talk setup could not be understood. Please try again.')
    }
    const transmissionRequestId = typeof body.transmissionRequestId === 'string' && validUuid(body.transmissionRequestId) ? body.transmissionRequestId : null
    if (!authUserId || !validUuid(authUserId) || !route || !environment.TENANT_COMMS || !transmissionRequestId) {
      throw new ApiError('invalid_communications_media', 422, 'Push-to-talk setup could not be understood. Please try again.')
    }
    const decision = await callRpc<SygSphereCommunicationsAuthorizationDecision>(
      { serviceRoleKey: session.config.serviceRoleKey, url: session.config.url },
      'service_resolve_sygsphere_communications_command_scope',
      { target_auth_user_id: authUserId, target_command_kind: 'ptt.listen', target_conversation_reference: null },
      session.config.serviceRoleKey,
    )
    const authorization = stagedCommsAuthorizationContextSchema.safeParse(decision.context)
    const release = coordinatorReleaseContextSchema.safeParse(decision.release)
    if (
      decision.authorized !== true || decision.scopeMembershipVerified !== true || !authorization.success || !release.success
      || authorization.data.authUserId !== authUserId || authorization.data.employeeId !== session.context.employee_id
      || authorization.data.tenantId !== route.tenantId || (decision.scope !== null && decision.scope !== undefined)
    ) {
      throw new ApiError('communications_unavailable', 403, 'Push-to-talk is not available for this channel. Continue using SygSphere messages and Dispatch.')
    }
    const coordinator = environment.TENANT_COMMS.getByName(tenantCoordinatorObjectName(authorization.data.tenantId))
    const reported = await coordinator.reportPttListenerFailure({
      authorization: authorization.data,
      connectionRouteReference: route.routeReference,
      release: release.data,
      requestId,
      transmissionRequestId,
    })
    return json({ outcome: reported.outcome, requestId }, 202)
  }

  /** Meeting media uses the same protected, server-owned session boundary as
   * PTT. A browser supplies only its SDP offer and bounded local-transceiver
   * MID, never a recipient list, provider handle, or authority to publish
   * camera/screen. */
  const meetingMediaMatch = /^\/api\/comms\/v1\/meetings\/([0-9a-f-]{36})\/media\/(prepare|publish|subscribe|stop)$/i.exec(url.pathname)
  if (meetingMediaMatch) {
    if (request.method !== 'POST') return errorJson('method_not_allowed', requestId, 405)
    const meetingId = meetingMediaMatch[1]
    const operation = meetingMediaMatch[2]
    if (!meetingId || !validUuid(meetingId) || !operation) return errorJson('not_found', requestId, 404)
    const session = await requireAuthenticatedSession(request, environment)
    const authUserId = accessTokenClaims(session.token)?.sub
    const route = parseCommunicationsRouteHeader(request)
    let body: Record<string, unknown>
    try { body = await readJsonBodyWithin(request, operation === 'prepare' || operation === 'stop' ? maxJsonBodyBytes : maxCommsSessionDescriptionBytes) } catch (error) {
      if (error instanceof ApiError) throw error
      throw new ApiError('invalid_communications_media', 422, 'Meeting media could not be understood. Please try again.')
    }
    const mediaKind = body.mediaKind === 'audio' || body.mediaKind === 'video' || body.mediaKind === 'screen' ? body.mediaKind : null
    const sourceConnectionId = typeof body.sourceConnectionId === 'string' && validUuid(body.sourceConnectionId) ? body.sourceConnectionId : null
    const offer = typeof body.offer === 'string' && body.offer.length > 0 && body.offer.length <= 65_536 ? body.offer : null
    const transceiverMid = validSygSphereTransceiverMid(body.transceiverMid) ? body.transceiverMid : null
    if (!authUserId || !validUuid(authUserId) || !route || !environment.TENANT_COMMS || !mediaKind
      || ((operation === 'publish' || operation === 'subscribe') && !offer)
      || (operation === 'publish' && !transceiverMid)
      || (operation === 'subscribe' && !sourceConnectionId)) {
      throw new ApiError('invalid_communications_media', 422, 'Meeting media could not be understood. Please try again.')
    }
    const decision = await callRpc<SygSphereCommunicationsAuthorizationDecision>(
      { serviceRoleKey: session.config.serviceRoleKey, url: session.config.url },
      'service_resolve_sygsphere_communications_command_scope',
      { target_auth_user_id: authUserId, target_command_kind: 'meeting.join', target_conversation_reference: null },
      session.config.serviceRoleKey,
    )
    const authorization = stagedCommsAuthorizationContextSchema.safeParse(decision.context)
    const release = coordinatorReleaseContextSchema.safeParse(decision.release)
    if (
      decision.authorized !== true || decision.scopeMembershipVerified !== true || !authorization.success || !release.success
      || authorization.data.authUserId !== authUserId || authorization.data.employeeId !== session.context.employee_id
      || authorization.data.tenantId !== route.tenantId || (decision.scope !== null && decision.scope !== undefined)
    ) {
      throw new ApiError('communications_unavailable', 403, 'Meeting media is not available for this session. Continue using SygSphere messages and Dispatch.')
    }
    const coordinator = environment.TENANT_COMMS.getByName(tenantCoordinatorObjectName(authorization.data.tenantId))
    const base = {
      authorization: authorization.data,
      connectionRouteReference: route.routeReference,
      mediaKind,
      meetingId,
      release: release.data,
      requestId,
    }
    if (operation === 'prepare') {
      const prepared = await coordinator.prepareMeetingMedia({ ...base, ...(sourceConnectionId ? { sourceConnectionId } : {}) })
      if (prepared.outcome !== 'accepted' || !prepared.iceServers) {
        throw new ApiError('communications_unavailable', 503, 'Meeting media is temporarily unavailable. Continue with messages or Dispatch and try again.')
      }
      return json({ iceServers: prepared.iceServers, requestId }, 200)
    }
    if (operation === 'stop') {
      const stopped = await coordinator.stopMeetingMedia(base)
      return json({ outcome: stopped.outcome, requestId }, 202)
    }
    const started = await coordinator.startMeetingMedia({
      ...base,
      offer: offer!,
      ...(operation === 'subscribe' && sourceConnectionId ? { sourceConnectionId } : {}),
      ...(operation === 'publish' && transceiverMid ? { transceiverMid } : {}),
    })
    return json({ outcome: started.outcome, requestId }, 202)
  }

  const directCallMatch = /^\/api\/comms\/v1\/calls\/([0-9a-f-]{36})$/i.exec(url.pathname)
  if (directCallMatch) {
    if (request.method !== 'GET') return errorJson('method_not_allowed', requestId, 405)
    const callId = directCallMatch[1]
    if (!callId || !validUuid(callId)) return errorJson('not_found', requestId, 404)
    const session = await requireAuthenticatedSession(request, environment)
    const authUserId = accessTokenClaims(session.token)?.sub
    const route = parseCommunicationsRouteHeader(request)
    if (!authUserId || !validUuid(authUserId) || !route || !environment.TENANT_COMMS) {
      throw new ApiError('communications_unavailable', 403, 'Communications are not available for this call. Please reopen SygSphere and try again.')
    }
    const decision = await callRpc<SygSphereCommunicationsAuthorizationDecision>(
      { serviceRoleKey: session.config.serviceRoleKey, url: session.config.url },
      'service_resolve_sygsphere_communications_command_scope',
      { target_auth_user_id: authUserId, target_command_kind: 'media.answer', target_conversation_reference: null },
      session.config.serviceRoleKey,
    )
    const authorization = stagedCommsAuthorizationContextSchema.safeParse(decision.context)
    const release = coordinatorReleaseContextSchema.safeParse(decision.release)
    if (
      decision.authorized !== true || decision.scopeMembershipVerified !== true
      || !authorization.success || !release.success
      || authorization.data.authUserId !== authUserId || authorization.data.employeeId !== session.context.employee_id
      || authorization.data.tenantId !== route.tenantId
    ) {
      throw new ApiError('communications_unavailable', 403, 'Communications are not available for this call. Please reopen SygSphere and try again.')
    }
    const coordinator = environment.TENANT_COMMS.getByName(tenantCoordinatorObjectName(authorization.data.tenantId))
    const call = await coordinator.getDirectCallContext({
      authorization: authorization.data,
      callId,
      connectionRouteReference: route.routeReference,
      requestId,
    })
    if (call.outcome !== 'accepted' || !call.conversationReference) {
      throw new ApiError('communications_unavailable', 403, 'This call is no longer available. Please reopen SygSphere and try again.')
    }
    return json({ conversationReference: call.conversationReference, requestId }, 200)
  }

  if (url.pathname === '/api/comms/v1/media/prepare') {
    if (request.method !== 'POST') return errorJson('method_not_allowed', requestId, 405)
    const session = await requireAuthenticatedSession(request, environment)
    const authUserId = accessTokenClaims(session.token)?.sub
    const route = parseCommunicationsRouteHeader(request)
    let body: Record<string, unknown>
    try { body = await readJsonBodyWithin(request, maxJsonBodyBytes) } catch (error) {
      if (error instanceof ApiError) throw error
      throw new ApiError('invalid_communications_media', 422, 'Audio setup could not be understood. Please try the call again.')
    }
    const callId = typeof body.callId === 'string' && validUuid(body.callId) ? body.callId : null
    const conversationReference = typeof body.conversationReference === 'string' && validUuid(body.conversationReference)
      ? body.conversationReference
      : null
    if (!authUserId || !validUuid(authUserId) || !route || !environment.TENANT_COMMS || !callId || !conversationReference) {
      throw new ApiError('invalid_communications_media', 422, 'Audio setup could not be understood. Please try the call again.')
    }
    const decision = await callRpc<SygSphereCommunicationsAuthorizationDecision>(
      { serviceRoleKey: session.config.serviceRoleKey, url: session.config.url },
      'service_resolve_sygsphere_communications_command_scope',
      { target_auth_user_id: authUserId, target_command_kind: 'media.ready', target_conversation_reference: conversationReference },
      session.config.serviceRoleKey,
    )
    const authorization = stagedCommsAuthorizationContextSchema.safeParse(decision.context)
    const release = coordinatorReleaseContextSchema.safeParse(decision.release)
    const scope = decision.scope === null || decision.scope === undefined ? null : directConversationCommandScopeSchema.safeParse(decision.scope)
    if (
      decision.authorized !== true || decision.scopeMembershipVerified !== true || !authorization.success || !release.success || !scope?.success
      || authorization.data.authUserId !== authUserId || authorization.data.employeeId !== session.context.employee_id
      || authorization.data.tenantId !== route.tenantId || scope.data.conversationReference !== conversationReference
    ) {
      throw new ApiError('communications_unavailable', 403, 'Audio is not available for this call. Please reopen SygSphere and try again.')
    }
    const coordinator = environment.TENANT_COMMS.getByName(tenantCoordinatorObjectName(authorization.data.tenantId))
    const preparation = await coordinator.prepareDirectAudio({
      authorization: authorization.data,
      callId,
      connectionRouteReference: route.routeReference,
      conversationReference,
      release: release.data,
      requestId,
    })
    if (preparation.outcome !== 'accepted' || !preparation.iceServers) {
      throw new ApiError('communications_unavailable', 503, 'Audio is temporarily unavailable. Please try the call again.')
    }
    return json({ iceServers: preparation.iceServers, requestId }, 200)
  }

  /**
   * A browser may offer only its own microphone SDP and bounded local-
   * transceiver MID. The Worker re-checks the current employee, active direct-
   * conversation membership, per-tab route handle,
   * release state, and tenant before the coordinator receives it. Provider
   * credentials and Cloudflare session identifiers never cross this boundary.
   */
  if (url.pathname === '/api/comms/v1/media/direct-audio') {
    if (request.method !== 'POST') return errorJson('method_not_allowed', requestId, 405)
    const session = await requireAuthenticatedSession(request, environment)
    const authUserId = accessTokenClaims(session.token)?.sub
    const route = parseCommunicationsRouteHeader(request)
    let body: Record<string, unknown>
    try {
      body = await readJsonBodyWithin(request, maxCommsSessionDescriptionBytes)
    } catch (error) {
      if (error instanceof ApiError) throw error
      throw new ApiError('invalid_communications_media', 422, 'Audio setup could not be understood. Please try the call again.')
    }
    const callId = typeof body.callId === 'string' && validUuid(body.callId) ? body.callId : null
    const conversationReference = typeof body.conversationReference === 'string' && validUuid(body.conversationReference)
      ? body.conversationReference
      : null
    const offer = typeof body.offer === 'string' && body.offer.length > 0 && body.offer.length <= 65_536
      ? body.offer
      : null
    const transceiverMid = validSygSphereTransceiverMid(body.transceiverMid) ? body.transceiverMid : null
    if (!authUserId || !validUuid(authUserId) || !route || !environment.TENANT_COMMS || !callId || !conversationReference || !offer || !transceiverMid) {
      throw new ApiError('invalid_communications_media', 422, 'Audio setup could not be understood. Please try the call again.')
    }
    const decision = await callRpc<SygSphereCommunicationsAuthorizationDecision>(
      { serviceRoleKey: session.config.serviceRoleKey, url: session.config.url },
      'service_resolve_sygsphere_communications_command_scope',
      {
        target_auth_user_id: authUserId,
        target_command_kind: 'media.ready',
        target_conversation_reference: conversationReference,
      },
      session.config.serviceRoleKey,
    )
    const authorization = stagedCommsAuthorizationContextSchema.safeParse(decision.context)
    const release = coordinatorReleaseContextSchema.safeParse(decision.release)
    const scope = decision.scope === null || decision.scope === undefined
      ? null
      : directConversationCommandScopeSchema.safeParse(decision.scope)
    if (
      decision.authorized !== true || decision.scopeMembershipVerified !== true
      || !authorization.success || !release.success || !scope?.success
      || authorization.data.authUserId !== authUserId
      || authorization.data.employeeId !== session.context.employee_id
      || authorization.data.tenantId !== route.tenantId
      || scope.data.conversationReference !== conversationReference
    ) {
      throw new ApiError('communications_unavailable', 403, 'Audio is not available for this call. Please reopen SygSphere and try again.')
    }
    const coordinator = environment.TENANT_COMMS.getByName(tenantCoordinatorObjectName(authorization.data.tenantId))
    const outcome = await coordinator.startDirectAudio({
      authorization: authorization.data,
      callId,
      connectionRouteReference: route.routeReference,
      conversationReference,
      offer,
      release: release.data,
      requestId,
      transceiverMid,
    })
    return json({ outcome: outcome.outcome, requestId }, 202)
  }

  if (url.pathname === '/api/comms/v1/usage') {
    if (request.method !== 'GET') return errorJson('method_not_allowed', requestId, 405)
    const session = await requireAuthenticatedSession(request, environment)
    requireSessionPermission(session.context, 'sygsphere.comms.usage.read')
    const now = new Date()
    const periodStartsAt = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)).toISOString()
    const periodEndsAt = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1)).toISOString()
    return json({
      ...buildSygSphereCommsUsageResponse({
        periodEndsAt,
        periodStartsAt,
        receivedBytes: null,
        reconciliationAsOf: null,
        telemetryStatus: 'unavailable',
      }),
      requestId,
    })
  }

  return errorJson('not_found', requestId, 404)
}

async function requireVerifiedOperationsSession(
  request: Request,
  environment: Environment,
  mfaError = 'operations_mfa_required',
): Promise<{
  config: NonNullable<ReturnType<typeof configuredSupabase>>
  context: SessionContext
  token: string
}> {
  const config = configuredSupabase(environment)
  if (!config) {
    throw new Response(JSON.stringify({ error: 'server_not_configured' }), {
      headers: { 'content-type': 'application/json; charset=utf-8' },
      status: 503,
    })
  }

  const authorization = request.headers.get('authorization')
  if (!authorization?.startsWith('Bearer ')) {
    throw new Response(JSON.stringify({ error: 'auth_required' }), {
      headers: { 'content-type': 'application/json; charset=utf-8' },
      status: 401,
    })
  }

  const token = authorization.slice('Bearer '.length)
  const payload = await callRpc<SessionContext[] | SessionContext>(
    { publishableKey: config.publishableKey, url: config.url },
    'get_session_context_emergency',
    {},
    token,
    forwardedAssuranceHeaders(request),
  )
  const context = Array.isArray(payload) ? payload[0] : payload

  if (!isActiveEmergencySessionContext(context)) {
    throw new Response(JSON.stringify({ error: 'access_revoked' }), {
      headers: { 'content-type': 'application/json; charset=utf-8' },
      status: 401,
    })
  }

  if (!context.has_mfa) {
    throw new Response(JSON.stringify({ error: mfaError }), {
      headers: { 'content-type': 'application/json; charset=utf-8' },
      status: 403,
    })
  }

  return { config, context, token }
}

function isActiveEmergencySessionContext(context: SessionContext | undefined): context is SessionContext {
  return Boolean(
    context?.employee_id
    && validTrainingSession(context)
    && context.emergencyAccessEnforced === true
    && context.emergencyAccessState === 'active'
    && context.authSessionActive === true
    && context.active === true
    && Number.isInteger(context.accessGeneration)
    && context.accessGeneration > 0,
  )
}

function randomFrom(values: string): string {
  const bytes = new Uint32Array(1)
  crypto.getRandomValues(bytes)
  return values[bytes[0] % values.length]
}

function generateTemporaryPassword(): string {
  const lower = 'abcdefghijkmnopqrstuvwxyz'
  const upper = 'ABCDEFGHJKLMNPQRSTUVWXYZ'
  const digits = '23456789'
  const symbols = '!@#$%*-_+='
  const all = `${lower}${upper}${digits}${symbols}`
  const characters = [
    randomFrom(lower),
    randomFrom(upper),
    randomFrom(digits),
    randomFrom(symbols),
  ]

  while (characters.length < 18) characters.push(randomFrom(all))

  for (let index = characters.length - 1; index > 0; index -= 1) {
    const bytes = new Uint32Array(1)
    crypto.getRandomValues(bytes)
    const swapIndex = bytes[0] % (index + 1)
    const current = characters[index]
    characters[index] = characters[swapIndex]
    characters[swapIndex] = current
  }

  return characters.join('')
}

function accessTokenClaims(token: string): AccessTokenClaims | null {
  try {
    const payload = token.split('.')[1]
    if (!payload) return null
    const normalized = payload.replaceAll('-', '+').replaceAll('_', '/').padEnd(Math.ceil(payload.length / 4) * 4, '=')
    const decoded = JSON.parse(atob(normalized)) as AccessTokenClaims
    return decoded && typeof decoded === 'object' ? decoded : null
  } catch {
    return null
  }
}

function accessTokenAssuranceLevel(token: string): string | null {
  const aal = accessTokenClaims(token)?.aal
  return typeof aal === 'string' ? aal : null
}

function requireRawAal2(token: string): AccessTokenClaims {
  const claims = accessTokenClaims(token)
  if (!claims || claims.aal !== 'aal2') {
    throw new ApiError('aal2_required', 403, 'Verify your authenticator code before managing security keys.')
  }
  return claims
}

function encodeBase64Url(bytes: Uint8Array): string {
  let binary = ''
  for (const byte of bytes) binary += String.fromCharCode(byte)
  return btoa(binary).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/g, '')
}

function decodeBase64Url(value: string): Uint8Array<ArrayBuffer> {
  const normalized = value.replaceAll('-', '+').replaceAll('_', '/').padEnd(Math.ceil(value.length / 4) * 4, '=')
  const binary = atob(normalized)
  const bytes = new Uint8Array(binary.length)
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index)
  return bytes
}

function generateOpaqueToken(size = 48): string {
  const bytes = new Uint8Array(size)
  crypto.getRandomValues(bytes)
  return encodeBase64Url(bytes)
}

function expectedWebAuthnOrigins(request: Request): string[] {
  const current = new URL(request.url)
  if (isLocalDevelopment(current.hostname)) return [current.origin]
  if (current.hostname === 'app.sygilant.us') return ['https://app.sygilant.us']
  throw new ApiError('security_key_origin_not_allowed', 403, 'Security keys are available only at the official SygShift address.')
}

function webAuthnRpId(request: Request): string {
  const hostname = new URL(request.url).hostname
  if (hostname === 'app.sygilant.us') return 'sygilant.us'
  if (isLocalDevelopment(hostname)) return hostname
  throw new ApiError('security_key_origin_not_allowed', 403, 'Security keys are not available from this site address.')
}

function generateRecoveryCode(): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
  let value = ''
  for (let index = 0; index < 8; index += 1) value += randomFrom(alphabet)
  return `SYG-${value.slice(0, 4)}-${value.slice(4)}`
}

function normalizeRecoveryCode(value: string): string {
  const normalized = value.trim().toUpperCase().replace(/[^A-Z0-9]/g, '')
  if (!/^SYG[A-Z0-9]{8}$/.test(normalized)) return ''
  return `SYG-${normalized.slice(3, 7)}-${normalized.slice(7)}`
}

async function sha256Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value))
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('')
}

async function hmacSha256Hex(secret: string, value: string): Promise<string> {
  const encoder = new TextEncoder()
  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(secret),
    { hash: 'SHA-256', name: 'HMAC' },
    false,
    ['sign'],
  )
  const signature = await crypto.subtle.sign('HMAC', key, encoder.encode(value))
  return [...new Uint8Array(signature)].map((byte) => byte.toString(16).padStart(2, '0')).join('')
}

async function sha256BytesHex(value: Uint8Array): Promise<string> {
  const copy = new Uint8Array(value)
  const digest = await crypto.subtle.digest('SHA-256', copy.buffer)
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('')
}

function hrDocumentPipelineEnabled(environment: Environment): boolean {
  return environment.SYGSHIFT_DOCUMENT_PIPELINE_ENABLED?.trim().toLowerCase() === 'true'
}

function requireHrDocumentPipeline(environment: Environment): void {
  if (!hrDocumentPipelineEnabled(environment)) {
    throw new ApiError('hr_document_pipeline_unavailable', 503, 'The secure HR document workspace has not been released.')
  }
}

function hrAutomationEnabled(environment: Environment): boolean {
  return environment.SYGSHIFT_HR_AUTOMATION_ENABLED?.trim().toLowerCase() === 'true'
}

function requireHrAutomationRelease(environment: Environment): void {
  if (!hrAutomationEnabled(environment)) {
    throw new ApiError('hr_automation_unavailable', 503, 'The HR automation workspace has not been released.')
  }
}

function hrRecruitingEnabled(environment: Environment): boolean {
  return environment.SYGSHIFT_HR_RECRUITING_ENABLED?.trim().toLowerCase() === 'true'
}

function requireHrRecruitingRelease(environment: Environment): void {
  if (!hrRecruitingEnabled(environment)) {
    throw new ApiError('hr_recruiting_unavailable', 503, 'The Recruiting workspace has not been released.')
  }
}

function hrOnboardingEnabled(environment: Environment): boolean {
  return environment.SYGSHIFT_HR_ONBOARDING_ENABLED?.trim().toLowerCase() === 'true'
}

function requireHrOnboardingRelease(environment: Environment): void {
  if (!hrOnboardingEnabled(environment)) {
    throw new ApiError('hr_onboarding_unavailable', 503, 'The Onboarding workspace has not been released.')
  }
}

function hrLeaveEnabled(environment: Environment): boolean {
  return environment.SYGSHIFT_HR_LEAVE_ENABLED?.trim().toLowerCase() === 'true'
}

function hrBenefitsEnabled(environment: Environment): boolean {
  return environment.SYGSHIFT_HR_BENEFITS_ENABLED?.trim().toLowerCase() === 'true'
}

function hrCompensationEnabled(environment: Environment): boolean {
  return environment.SYGSHIFT_HR_COMPENSATION_ENABLED?.trim().toLowerCase() === 'true'
}

type HrStage8Module = 'talent' | 'learning' | 'cases' | 'safety' | 'assets'

const hrStage8Permissions: Record<HrStage8Module, string> = {
  talent: 'hr.talent.view',
  learning: 'hr.learning.view',
  cases: 'hr.cases.view',
  safety: 'hr.safety.view',
  assets: 'hr.assets.view',
}

function hrStage8Enabled(environment: Environment, module: HrStage8Module): boolean {
  const value = {
    talent: environment.SYGSHIFT_HR_TALENT_ENABLED,
    learning: environment.SYGSHIFT_HR_LEARNING_ENABLED,
    cases: environment.SYGSHIFT_HR_CASES_ENABLED,
    safety: environment.SYGSHIFT_HR_SAFETY_ENABLED,
    assets: environment.SYGSHIFT_HR_ASSETS_ENABLED,
  }[module]
  return value?.trim().toLowerCase() === 'true'
}

type HrStage9Module = 'offboarding' | 'self_service' | 'reporting'

const hrStage9Permissions: Record<HrStage9Module, string> = {
  offboarding: 'hr.offboarding.view',
  self_service: 'hr.self_service.view',
  reporting: 'hr.reporting.view',
}

function hrStage9Enabled(environment: Environment, module: HrStage9Module): boolean {
  const value = {
    offboarding: environment.SYGSHIFT_HR_OFFBOARDING_ENABLED,
    self_service: environment.SYGSHIFT_HR_SELF_SERVICE_ENABLED,
    reporting: environment.SYGSHIFT_HR_REPORTING_ENABLED,
  }[module]
  return value?.trim().toLowerCase() === 'true'
}

function hrStage10IntegrationEnabled(environment: Environment): boolean {
  return environment.SYGSHIFT_HR_PAYROLL_INTEGRATION_ENABLED?.trim().toLowerCase() === 'true'
}

function requireSessionPermission(context: SessionContext, permission: string): void {
  if (context.permissions?.includes(permission) !== true) {
    throw new ApiError('permission_required', 403, 'The required permission is missing.')
  }
}

const workforceRoles = new Set<SessionContext['role']>([
  'guard',
  'dispatcher',
  'scheduler',
  'recruiting_licensing',
  'supervisor',
  'admin',
])

function requiredWorkforceRole(value: unknown): SessionContext['role'] {
  const role = requiredText(value, 'Role', 40)
  if (!workforceRoles.has(role as SessionContext['role'])) {
    throw new ApiError('invalid_employee_role', 422, 'Choose a supported employee role.')
  }
  return role as SessionContext['role']
}

function requireWorkforceRoleAssignment(context: SessionContext, targetRole: SessionContext['role']): void {
  if (targetRole === 'guard') return
  requireSessionPermission(context, 'admin.roles.manage')
  if (targetRole === 'admin' && context.role !== 'admin') {
    throw new ApiError(
      'primary_admin_required',
      403,
      'Only an employee whose primary workforce role is Admin can assign the Admin role.',
    )
  }
}

const DOCUMENT_STUDIO_ACCESS_PERMISSION = 'documents.workspace.view'

function requireDocumentStudioAccess(context: SessionContext): void {
  requireSessionPermission(context, DOCUMENT_STUDIO_ACCESS_PERMISSION)
}

function normalizedMimeType(value: string): string {
  return value.split(';', 1)[0]?.trim().toLowerCase() ?? ''
}

function fileExtension(filename: string): string {
  const lastSegment = filename.trim().split(/[\\/]/).at(-1) ?? ''
  const separator = lastSegment.lastIndexOf('.')
  return separator > 0 ? lastSegment.slice(separator + 1).toLowerCase() : ''
}

export function sanitizeHrDocumentFilename(filename: string): string {
  const lastSegment = filename.normalize('NFKC').trim().split(/[\\/]/).at(-1) ?? ''
  const cleaned = [...lastSegment]
    .filter((character) => character.charCodeAt(0) >= 32 && character.charCodeAt(0) !== 127)
    .join('')
    .replace(/[^A-Za-z0-9._ -]/g, '_')
    .replace(/\s+/g, ' ')
    .replace(/\.{2,}/g, '.')
    .replace(/^\.+|\.+$/g, '')
    .trim()
  if (!cleaned || cleaned.length > 180) {
    throw new ApiError('invalid_document_filename', 400, 'Use a valid file name no longer than 180 characters.')
  }
  return cleaned
}

function u16(bytes: Uint8Array, offset: number): number {
  return bytes[offset] | (bytes[offset + 1] << 8)
}

function u32(bytes: Uint8Array, offset: number): number {
  return (bytes[offset] | (bytes[offset + 1] << 8) | (bytes[offset + 2] << 16) | (bytes[offset + 3] << 24)) >>> 0
}

function hasSignature(bytes: Uint8Array, signature: number[], offset = 0): boolean {
  return signature.every((value, index) => bytes[offset + index] === value)
}

function inspectOfficeZip(bytes: Uint8Array): { entryNames: string[], detectedMimeType: string } {
  let eocd = -1
  const minimum = Math.max(0, bytes.length - 65_557)
  for (let index = bytes.length - 22; index >= minimum; index -= 1) {
    if (u32(bytes, index) === 0x06054b50) {
      eocd = index
      break
    }
  }
  if (eocd < 0) throw new ApiError('invalid_office_document', 400, 'The Office file is malformed or encrypted.')

  const entryCount = u16(bytes, eocd + 10)
  const centralDirectoryOffset = u32(bytes, eocd + 16)
  if (entryCount < 1 || entryCount > 500 || centralDirectoryOffset >= bytes.length) {
    throw new ApiError('unsafe_office_document', 400, 'The Office file contains an unsafe archive structure.')
  }

  const names: string[] = []
  let totalUncompressed = 0
  let offset = centralDirectoryOffset
  for (let entry = 0; entry < entryCount; entry += 1) {
    if (offset + 46 > bytes.length || u32(bytes, offset) !== 0x02014b50) {
      throw new ApiError('invalid_office_document', 400, 'The Office file directory is malformed.')
    }
    const flags = u16(bytes, offset + 8)
    const uncompressedSize = u32(bytes, offset + 24)
    const filenameLength = u16(bytes, offset + 28)
    const extraLength = u16(bytes, offset + 30)
    const commentLength = u16(bytes, offset + 32)
    if ((flags & 0x0001) !== 0 || uncompressedSize > 50 * 1024 * 1024) {
      throw new ApiError('unsafe_office_document', 400, 'Encrypted or oversized Office content is not allowed.')
    }
    totalUncompressed += uncompressedSize
    if (totalUncompressed > 100 * 1024 * 1024) {
      throw new ApiError('unsafe_office_document', 400, 'The Office file expands beyond the safe processing limit.')
    }
    const nameStart = offset + 46
    const nameEnd = nameStart + filenameLength
    if (nameEnd > bytes.length) throw new ApiError('invalid_office_document', 400, 'The Office file directory is malformed.')
    names.push(strFromU8(bytes.subarray(nameStart, nameEnd)).replaceAll('\\', '/').toLowerCase())
    offset = nameEnd + extraLength + commentLength
  }

  const disallowedPath = names.find((name) => (
    name.endsWith('/vbaproject.bin')
    || name.includes('/activex/')
    || name.includes('/embeddings/')
    || name.includes('/oleobject')
    || name.includes('/externallinks/')
    || name.includes('/customui/')
  ))
  if (disallowedPath) throw new ApiError('active_content_not_allowed', 400, 'Macro, embedded, or external Office content is not allowed.')

  let archive: Record<string, Uint8Array>
  try {
    archive = unzipSync(bytes)
  } catch {
    throw new ApiError('invalid_office_document', 400, 'The Office file could not be safely opened.')
  }
  for (const [name, contents] of Object.entries(archive)) {
    if (!name.toLowerCase().endsWith('.rels')) continue
    const relationshipXml = strFromU8(contents)
    for (const relationship of relationshipXml.matchAll(/<Relationship\b[^>]*>/gi)) {
      const tag = relationship[0]
      const attribute = (key: string) => tag.match(new RegExp(`\\b${key}\\s*=\\s*["']([^"']*)["']`, 'i'))?.[1]?.trim() ?? ''
      if (attribute('TargetMode').toLowerCase() !== 'external') continue
      const type = attribute('Type').toLowerCase()
      const target = attribute('Target')
      const safeHyperlink = type.endsWith('/hyperlink') && /^(https?:\/\/|mailto:|tel:)/i.test(target)
      if (!safeHyperlink) {
        throw new ApiError('external_content_not_allowed', 400, 'Office documents cannot contain linked files, remote templates, or external data sources.')
      }
    }
  }

  const isDocx = names.includes('word/document.xml')
  const isXlsx = names.includes('xl/workbook.xml')
  if (isDocx === isXlsx) throw new ApiError('invalid_office_document', 400, 'The Office file type could not be verified.')
  return {
    detectedMimeType: isDocx
      ? 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
      : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    entryNames: names,
  }
}

export function validateHrDocumentFile(
  bytes: Uint8Array,
  originalFilename: string,
  declaredMimeType: string,
): { detectedMimeType: string, extension: string, sanitizedFilename: string } {
  if (bytes.byteLength < 1 || bytes.byteLength > maxHrDocumentBytes) {
    throw new ApiError('invalid_document_size', 413, 'Documents must be between 1 byte and 25 MB.')
  }
  const sanitizedFilename = sanitizeHrDocumentFilename(originalFilename)
  const extension = fileExtension(sanitizedFilename)
  const declared = normalizedMimeType(declaredMimeType)
  const allowedByExtension: Record<string, string> = {
    docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    jpeg: 'image/jpeg',
    jpg: 'image/jpeg',
    pdf: 'application/pdf',
    png: 'image/png',
    txt: 'text/plain',
    webp: 'image/webp',
    xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  }
  const expected = allowedByExtension[extension]
  if (!expected) throw new ApiError('document_type_not_allowed', 400, 'This document type is not allowed.')

  let detectedMimeType = ''
  if (hasSignature(bytes, [0x25, 0x50, 0x44, 0x46, 0x2d])) {
    detectedMimeType = 'application/pdf'
    const pdfText = strFromU8(bytes.subarray(0, Math.min(bytes.length, 5 * 1024 * 1024)), true)
    // Compressed image/font streams are arbitrary binary and may coincidentally
    // contain strings such as "/JS". Only inspect the PDF object structure;
    // The complete, unmodified binary is retained for the final protected-storage checksum check.
    const pdfStructure = pdfText.replace(/stream\r?\n[\s\S]*?endstream/gi, 'stream\nendstream')
    if (/\/(javascript|js|launch|embeddedfile|aa|richmedia)\b/i.test(pdfStructure)) {
      throw new ApiError('active_content_not_allowed', 400, 'PDF files with scripts, launch actions, or embedded content are not allowed.')
    }
  } else if (hasSignature(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) {
    detectedMimeType = 'image/png'
  } else if (hasSignature(bytes, [0xff, 0xd8, 0xff])) {
    detectedMimeType = 'image/jpeg'
  } else if (
    hasSignature(bytes, [0x52, 0x49, 0x46, 0x46])
    && hasSignature(bytes, [0x57, 0x45, 0x42, 0x50], 8)
  ) {
    detectedMimeType = 'image/webp'
  } else if (hasSignature(bytes, [0x50, 0x4b, 0x03, 0x04])) {
    detectedMimeType = inspectOfficeZip(bytes).detectedMimeType
  } else if (extension === 'txt') {
    let text: string
    try {
      text = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
    } catch {
      throw new ApiError('invalid_text_document', 400, 'Text documents must use UTF-8 encoding.')
    }
    const hasBinaryControlData = [...text].some((character) => {
      const code = character.charCodeAt(0)
      return code === 0 || (code < 32 && code !== 9 && code !== 10 && code !== 13)
    })
    if (hasBinaryControlData) {
      throw new ApiError('invalid_text_document', 400, 'Text documents cannot contain binary control data.')
    }
    detectedMimeType = 'text/plain'
  }

  if (!detectedMimeType || detectedMimeType !== expected || declared !== expected) {
    throw new ApiError('document_type_mismatch', 400, 'The file name, declared type, and verified content do not match.')
  }
  return { detectedMimeType, extension, sanitizedFilename }
}

export function recentAuthenticatorMfa(
  claims: AccessTokenClaims | null,
  nowSeconds = Math.floor(Date.now() / 1000),
  maximumAgeSeconds = recentDocumentMfaSeconds,
): string | null {
  if (claims?.aal !== 'aal2' || !Array.isArray(claims.amr)) return null
  const verified = claims.amr
    .filter((entry) => ['totp', 'authenticator'].includes(entry.method?.toLowerCase() ?? ''))
    .map((entry) => entry.timestamp)
    .filter((timestamp): timestamp is number => Number.isFinite(timestamp))
    .sort((left, right) => right - left)[0]
  if (!verified || verified < nowSeconds - maximumAgeSeconds || verified > nowSeconds + 60) return null
  return new Date(verified * 1000).toISOString()
}

function validUuid(value: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value)
}

/** Browser-provided only to bind its new local SDP transceiver. */
function validSygSphereTransceiverMid(value: unknown): value is string {
  return typeof value === 'string'
    && value.length > 0
    && value.length <= 64
    && /^[A-Za-z0-9._:-]+$/.test(value)
}

function requiredText(value: unknown, field: string, maximumLength: number): string {
  if (typeof value !== 'string' || !value.trim() || value.trim().length > maximumLength) {
    throw new ApiError('invalid_document_metadata', 422, `${field} is required and must be no longer than ${maximumLength} characters.`)
  }
  return value.trim()
}

function optionalText(value: unknown, field: string, maximumLength: number): string | null {
  if (value === null || value === undefined || value === '') return null
  if (typeof value !== 'string' || value.trim().length > maximumLength) {
    throw new ApiError('invalid_document_metadata', 422, `${field} must be no longer than ${maximumLength} characters.`)
  }
  return value.trim() || null
}

export function parseHrDocumentMetadata(request: Request): HrDocumentUploadMetadata {
  const encoded = request.headers.get('x-sygshift-document-metadata')?.trim() ?? ''
  if (!encoded || encoded.length > Math.ceil(maxHrDocumentMetadataBytes * 4 / 3) + 16) {
    throw new ApiError('invalid_document_metadata', 422, 'Secure document metadata is required.')
  }

  let raw: Uint8Array
  let payload: unknown
  try {
    raw = decodeBase64Url(encoded)
    if (raw.byteLength > maxHrDocumentMetadataBytes) throw new Error('metadata too large')
    payload = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(raw))
  } catch {
    throw new ApiError('invalid_document_metadata', 422, 'Secure document metadata is invalid.')
  }
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    throw new ApiError('invalid_document_metadata', 422, 'Secure document metadata must be a JSON object.')
  }
  const data = payload as Record<string, unknown>
  const employeeId = optionalText(data.employeeId, 'Employee', 36)
  const idempotencyKey = requiredText(data.idempotencyKey, 'Upload request ID', 36)
  const documentId = optionalText(data.documentId, 'Document ID', 36)
  if ((employeeId !== null && !validUuid(employeeId)) || !validUuid(idempotencyKey) || (documentId !== null && !validUuid(documentId))) {
    throw new ApiError('invalid_document_metadata', 422, 'Employee, document, or upload request identifiers are invalid.')
  }
  const vaultCode = requiredText(data.vaultCode, 'Document vault', 40)
  if (!['hr-general', 'hr-financial', 'hr-identity', 'hr-medical', 'hr-disciplinary', 'hr-legal-safety', 'hr-separation'].includes(vaultCode)) {
    throw new ApiError('invalid_document_metadata', 422, 'Choose a valid protected document vault.')
  }
  const accessClassification = requiredText(data.accessClassification, 'Access classification', 30)
  if (!['confidential', 'restricted', 'highly_restricted'].includes(accessClassification)) {
    throw new ApiError('invalid_document_metadata', 422, 'Choose a valid access classification.')
  }
  const category = requiredText(data.category, 'Category', 100)
  const declaredMimeType = normalizedMimeType(requiredText(data.declaredMimeType, 'File type', 160))
  if (vaultCode === 'hr-separation') {
    if (category !== 'separation' || !employeeId || accessClassification !== 'highly_restricted' || declaredMimeType !== 'application/pdf') {
      throw new ApiError('invalid_document_metadata', 422, 'File a Separation PDF in the restricted section of one employee’s file.')
    }
  } else if (category.toLowerCase() === 'separation') {
    throw new ApiError('invalid_document_metadata', 422, 'Separation PDFs must use the restricted Separation section.')
  }

  return {
    accessClassification: accessClassification as HrDocumentUploadMetadata['accessClassification'],
    category,
    declaredMimeType,
    description: optionalText(data.description, 'Description', 2000) ?? '',
    documentId,
    employeeId,
    idempotencyKey,
    originalFilename: requiredText(data.originalFilename, 'File name', 255),
    replacementReason: optionalText(data.replacementReason, 'Replacement reason', 1000),
    title: requiredText(data.title, 'Title', 200),
    vaultCode,
  }
}

async function readHrDocumentBody(request: Request): Promise<Uint8Array> {
  if (!request.body) throw new ApiError('document_file_required', 422, 'Choose a document to upload.')
  const length = request.headers.get('content-length')
  if (length && (!Number.isFinite(Number(length)) || Number(length) < 1 || Number(length) > maxHrDocumentBytes)) {
    throw new ApiError('invalid_document_size', 413, 'Documents must be between 1 byte and 25 MB.')
  }
  const buffer = await request.arrayBuffer()
  if (buffer.byteLength < 1 || buffer.byteLength > maxHrDocumentBytes) {
    throw new ApiError('invalid_document_size', 413, 'Documents must be between 1 byte and 25 MB.')
  }
  return new Uint8Array(buffer)
}

function privateStorageObjectUrl(config: { url: string }, bucket: string, path: string): string {
  const safeBucket = encodeURIComponent(bucket)
  const safePath = path.split('/').map(encodeURIComponent).join('/')
  return `${config.url}/storage/v1/object/${safeBucket}/${safePath}`
}

async function fetchPrivateStorageObject(
  config: { serviceRoleKey: string, url: string },
  bucket: string,
  objectKey: string,
  signal?: AbortSignal,
): Promise<Response> {
  return fetch(privateStorageObjectUrl(config, bucket, objectKey), {
    headers: {
      apikey: config.serviceRoleKey,
      authorization: `Bearer ${config.serviceRoleKey}`,
    },
    signal,
  })
}

export async function waitForPrivateStorageObjectHead(
  config: { serviceRoleKey: string, url: string },
  bucket: string,
  objectKey: string,
  retryDelaysMs = [0, 100, 300],
): Promise<Response> {
  let response: Response | null = null
  for (const delayMs of retryDelaysMs) {
    if (delayMs > 0) await new Promise<void>((resolve) => setTimeout(resolve, delayMs))
    response = await fetch(privateStorageObjectUrl(config, bucket, objectKey), {
      headers: {
        apikey: config.serviceRoleKey,
        authorization: `Bearer ${config.serviceRoleKey}`,
      },
      method: 'HEAD',
    })
    if (response.ok || response.status !== 404) return response
  }
  return response ?? new Response(null, { status: 404 })
}

async function deletePrivateStorageObject(
  config: { serviceRoleKey: string, url: string },
  bucket: string,
  objectKey: string,
  signal?: AbortSignal,
): Promise<void> {
  const response = await fetch(privateStorageObjectUrl(config, bucket, objectKey), {
    headers: {
      apikey: config.serviceRoleKey,
      authorization: `Bearer ${config.serviceRoleKey}`,
    },
    method: 'DELETE',
    signal,
  })
  if (!response.ok && response.status !== 404) throw new Error('Private storage cleanup failed.')
}

async function storePrivateStorageObject(
  config: { serviceRoleKey: string, url: string },
  bucket: string,
  objectKey: string,
  bytes: Uint8Array,
  mimeType: string,
  signal?: AbortSignal,
): Promise<void> {
  const body = bytes.buffer instanceof ArrayBuffer
    ? bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength)
    : new Uint8Array(bytes).buffer
  const response = await fetch(privateStorageObjectUrl(config, bucket, objectKey), {
    body,
    headers: {
      apikey: config.serviceRoleKey,
      authorization: `Bearer ${config.serviceRoleKey}`,
      'content-type': mimeType,
      'x-upsert': 'false',
    },
    method: 'POST',
    signal,
  })
  if (!response.ok) throw new Error(`Protected storage rejected the generated file (${response.status}).`)
}

async function storePrivateDocument(
  config: { serviceRoleKey: string, url: string },
  operation: HrDocumentUploadOperation,
  bytes: Uint8Array,
  mimeType: string,
  checksum: string,
): Promise<void> {
  const objectUrl = privateStorageObjectUrl(config, operation.bucket, operation.objectKey)
  const uploadBody = bytes.buffer instanceof ArrayBuffer
    ? bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength)
    : new Uint8Array(bytes).buffer
  const uploaded = await fetch(objectUrl, {
    body: uploadBody,
    headers: {
      apikey: config.serviceRoleKey,
      authorization: `Bearer ${config.serviceRoleKey}`,
      'content-type': mimeType,
      'x-upsert': 'false',
    },
    method: 'POST',
  })
  if (!uploaded.ok) {
    // An idempotent retry may arrive after the object was stored but before its state advanced.
    const existing = await fetchPrivateStorageObject(config, operation.bucket, operation.objectKey)
    if (!existing.ok) throw new Error(`Protected storage rejected the upload (${uploaded.status}).`)
    const existingChecksum = await privateStorageChecksum(existing, bytes.byteLength)
    if (existingChecksum !== checksum) {
      throw new Error('The idempotent upload key is already associated with different content.')
    }
    return
  }

  await verifyPrivateStorageObjectChecksum(
    config,
    operation.bucket,
    operation.objectKey,
    bytes.byteLength,
    checksum,
  )
}

async function constantTimeSecretMatches(provided: string, expected: string): Promise<boolean> {
  if (!provided || !expected) return false
  const [providedHash, expectedHash] = await Promise.all([sha256Hex(provided), sha256Hex(expected)])
  let difference = 0
  for (let index = 0; index < expectedHash.length; index += 1) {
    difference |= expectedHash.charCodeAt(index) ^ providedHash.charCodeAt(index)
  }
  return difference === 0
}

async function requireHrSystemRollout(request: Request, environment: Environment): Promise<string> {
  const expected = environment.SYGSHIFT_HR_ROLLOUT_SECRET?.trim() ?? ''
  const provided = request.headers.get('x-sygshift-hr-rollout-secret')?.trim() ?? ''
  const actorId = environment.SYGSHIFT_HR_ROLLOUT_ACTOR_ID?.trim() ?? ''
  if (expected.length < 32 || !validUuid(actorId)) {
    throw new ApiError('hr_system_rollout_not_configured', 503, 'The controlled HR rollout channel is not configured.')
  }
  if (!await constantTimeSecretMatches(provided, expected)) {
    throw new ApiError('hr_system_rollout_authentication_failed', 401, 'The controlled HR rollout could not be authenticated.')
  }
  if (request.headers.get('x-sygshift-hr-rollout-version')?.trim() !== '2.1') {
    throw new ApiError('hr_system_rollout_version_invalid', 422, 'The controlled HR rollout version is invalid.')
  }
  return actorId
}

type WorkerDigestStream = WritableStream<Uint8Array> & {
  readonly bytesWritten: number | bigint
  readonly digest: Promise<ArrayBuffer>
}

async function privateStorageChecksum(
  stored: Response,
  expectedSizeBytes: number,
  signal?: AbortSignal,
): Promise<string> {
  if (!stored.ok || !stored.body) {
    throw new Error(`Protected storage object could not be read (${stored.status}).`)
  }
  const contentLength = Number(stored.headers.get('content-length'))
  type DigestStreamCrypto = Crypto & { DigestStream?: new (algorithm: string) => WorkerDigestStream }
  const DigestStream = (crypto as DigestStreamCrypto).DigestStream
  if (!DigestStream) throw new Error('The streaming integrity service is unavailable.')
  const digestStream = new DigestStream('SHA-256')
  await stored.body.pipeTo(digestStream, signal ? { signal } : undefined)
  const observedBytes = Number(digestStream.bytesWritten)
  if (contentLength !== expectedSizeBytes || observedBytes !== expectedSizeBytes) {
    throw new Error('The stored file size does not match the authorized upload.')
  }
  return [...new Uint8Array(await digestStream.digest)]
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join('')
}

async function verifyPrivateStorageObjectChecksum(
  config: { serviceRoleKey: string, url: string },
  bucket: string,
  objectKey: string,
  expectedSizeBytes: number,
  expectedChecksum: string,
  signal?: AbortSignal,
): Promise<void> {
  const storedChecksum = await privateStorageChecksum(
    await fetchPrivateStorageObject(config, bucket, objectKey, signal),
    expectedSizeBytes,
    signal,
  )
  if (storedChecksum !== expectedChecksum) {
    throw new Error('The stored private object does not match its approved SHA-256 checksum.')
  }
}

async function handleDocumentPipelineCanary(
  request: Request,
  environment: Environment,
  requestId: string,
): Promise<Response> {
  if (request.method !== 'POST') return errorJson('method_not_allowed', requestId, 405)
  const config = configuredSupabase(environment)
  if (!config) throw new ApiError('server_not_configured', 503, 'The secure data connection is unavailable.')

  const canaryRunId = crypto.randomUUID()
  const recoveryBytes = new TextEncoder().encode(`SygShift private storage recovery canary ${canaryRunId}`)
  const recoveryChecksum = await sha256BytesHex(recoveryBytes)
  const primaryKey = `_release-canary/${canaryRunId}/primary.txt`
  const restoredKey = `_release-canary/${canaryRunId}/restored.txt`
  let recoveryPassed = false
  try {
    await storePrivateStorageObject(config, 'hr-general', primaryKey, recoveryBytes, 'text/plain')
    const primary = await fetchPrivateStorageObject(config, 'hr-general', primaryKey)
    if (!primary.ok || await sha256BytesHex(new Uint8Array(await primary.arrayBuffer())) !== recoveryChecksum) {
      throw new Error('The primary canary object could not be verified.')
    }
    await deletePrivateStorageObject(config, 'hr-general', primaryKey)
    await storePrivateStorageObject(config, 'hr-general', restoredKey, recoveryBytes, 'text/plain')
    const restored = await fetchPrivateStorageObject(config, 'hr-general', restoredKey)
    if (!restored.ok || await sha256BytesHex(new Uint8Array(await restored.arrayBuffer())) !== recoveryChecksum) {
      throw new Error('The restored canary object could not be verified.')
    }
    recoveryPassed = true
  } finally {
    await Promise.all([
      deletePrivateStorageObject(config, 'hr-general', primaryKey).catch(() => undefined),
      deletePrivateStorageObject(config, 'hr-general', restoredKey).catch(() => undefined),
    ])
  }
  if (!recoveryPassed) throw new ApiError('document_recovery_canary_failed', 503, 'The private storage recovery drill failed.')

  const evidence = [
    {
      details: { bucket: 'hr-general', restored: true },
      evidenceSha256: recoveryChecksum,
      evidenceType: 'storage_recovery',
    },
  ]
  for (const item of evidence) {
    await callRpc(
      config,
      'service_record_document_pipeline_availability_evidence',
      {
        target_canary_run_id: canaryRunId,
        target_details: item.details,
        target_evidence_sha256: item.evidenceSha256,
        target_evidence_type: item.evidenceType,
      },
      config.serviceRoleKey,
    )
  }

  return json({
    canaryRunId,
    checks: {
      privateStorageRecovery: 'passed',
    },
    requestId,
    status: 'passed',
  })
}

async function requireRecentDocumentMfa(
  request: Request,
  session: Awaited<ReturnType<typeof requireAuthenticatedSession>>,
): Promise<{ method: 'authenticator' | 'security_key', verifiedAt: string }> {
  const claims = accessTokenClaims(session.token)
  const authenticatorVerifiedAt = recentAuthenticatorMfa(claims)
  if (authenticatorVerifiedAt) return { method: 'authenticator', verifiedAt: authenticatorVerifiedAt }

  const securityKeyToken = request.headers.get('x-sygshift-security-key')?.trim() ?? ''
  const authSessionId = claims?.session_id
  if (!securityKeyToken || !authSessionId || !validUuid(authSessionId)) {
    throw new ApiError('recent_document_mfa_required', 403, 'Verify with your authenticator or security key before accessing protected HR information.')
  }
  const verification = await callRpc<{ method?: string, verifiedAt?: string }>(
    { serviceRoleKey: session.config.serviceRoleKey, url: session.config.url },
    'service_verify_security_key_document_mfa',
    {
      target_actor_id: session.context.employee_id,
      target_auth_session_id: authSessionId,
      target_token_hash: await sha256Hex(securityKeyToken),
    },
    session.config.serviceRoleKey,
  ).catch((error: unknown) => {
    // An application FIDO session lasts longer than its protected-document
    // freshness window. Only this explicit factor denial requires a new check;
    // configuration and database failures must not become repeated MFA prompts.
    if (error instanceof SupabaseRequestError && error.status === 403 && error.code === '42501'
      && ['A recent security-key verification is required.', 'Security-key verification failed.'].includes(error.message)) {
      throw new ApiError('recent_document_mfa_required', 403, 'Verify with your authenticator or security key before accessing protected HR information.')
    }
    throw error
  })
  if (verification.method !== 'security_key' || !verification.verifiedAt) {
    throw new ApiError('recent_document_mfa_required', 403, 'Verify with your security key before accessing protected HR information.')
  }
  return { method: 'security_key', verifiedAt: verification.verifiedAt }
}

async function requireRecentHrMfa(
  _request: Request,
  session: Awaited<ReturnType<typeof requireAuthenticatedSession>>,
): Promise<{ method: 'authenticator' | 'security_key', verifiedAt: string }> {
  const claims = accessTokenClaims(session.token)
  const authenticatorVerifiedAt = recentAuthenticatorMfa(
    claims,
    Math.floor(Date.now() / 1000),
    recentHrMfaSeconds,
  )
  const authSessionId = claims?.session_id
  if (!authSessionId || !validUuid(authSessionId)) {
    console.info(JSON.stringify({
      employeeId: session.context.employee_id,
      event: 'hr_mfa_window_rejected',
      reason: 'missing_auth_session',
    }))
    throw new ApiError('recent_hr_mfa_required', 403, 'Verify with your authenticator or security key to start a 30-minute HR session.')
  }

  const verification = await callRpc<{ method?: string, verifiedAt?: string } | null>(
    { serviceRoleKey: session.config.serviceRoleKey, url: session.config.url },
    'service_verify_recent_hr_mfa',
    {
      target_actor_id: session.context.employee_id,
      target_auth_session_id: authSessionId,
      target_method: authenticatorVerifiedAt ? 'authenticator' : 'security_key',
      target_verified_at: authenticatorVerifiedAt,
    },
    session.config.serviceRoleKey,
  )
  if (!['authenticator', 'security_key'].includes(verification?.method ?? '') || !verification?.verifiedAt) {
    console.info(JSON.stringify({
      employeeId: session.context.employee_id,
      event: 'hr_mfa_window_rejected',
      reason: 'expired_or_missing',
    }))
    throw new ApiError('recent_hr_mfa_required', 403, 'Verify with your authenticator or security key to start a 30-minute HR session.')
  }
  return { method: verification.method as 'authenticator' | 'security_key', verifiedAt: verification.verifiedAt }
}

async function requireRecentHrSession(request: Request, environment: Environment) {
  const session = await requireAuthenticatedSession(request, environment)
  const mfa = await requireRecentHrMfa(request, session)
  return { ...session, mfa }
}

function parseLicensingDocumentMetadata(request: Request): LicensingDocumentUploadMetadata {
  const encoded = request.headers.get('x-sygshift-licensing-document-metadata')?.trim() ?? ''
  if (!encoded || encoded.length > Math.ceil(maxHrDocumentMetadataBytes * 4 / 3) + 16) {
    throw new ApiError('invalid_licensing_document_metadata', 422, 'Licensing document metadata is required.')
  }

  let payload: unknown
  try {
    const raw = decodeBase64Url(encoded)
    if (raw.byteLength > maxHrDocumentMetadataBytes) throw new Error('metadata too large')
    payload = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(raw))
  } catch {
    throw new ApiError('invalid_licensing_document_metadata', 422, 'Licensing document metadata is invalid.')
  }
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    throw new ApiError('invalid_licensing_document_metadata', 422, 'Licensing document metadata must be a JSON object.')
  }
  const data = payload as Record<string, unknown>
  const credentialId = requiredText(data.credentialId, 'Credential', 36)
  const idempotencyKey = requiredText(data.idempotencyKey, 'Upload request ID', 36)
  if (!validUuid(credentialId) || !validUuid(idempotencyKey)) {
    throw new ApiError('invalid_licensing_document_metadata', 422, 'Credential or upload request identifiers are invalid.')
  }
  const declaredMimeType = normalizedMimeType(requiredText(data.declaredMimeType, 'File type', 160))
  if (!['application/pdf', 'image/png', 'image/jpeg', 'image/webp'].includes(declaredMimeType)) {
    throw new ApiError('licensing_document_type_not_allowed', 400, 'Upload a PDF, PNG, JPEG, or WebP licensing document.')
  }
  return {
    credentialId,
    declaredMimeType,
    idempotencyKey,
    originalFilename: requiredText(data.originalFilename, 'File name', 255),
  }
}

function parseLicensingSubmissionDocumentMetadata(request: Request): LicensingSubmissionDocumentUploadMetadata {
  const encoded = request.headers.get('x-sygshift-licensing-submission-document-metadata')?.trim() ?? ''
  if (!encoded || encoded.length > Math.ceil(maxHrDocumentMetadataBytes * 4 / 3) + 16) {
    throw new ApiError('invalid_licensing_document_metadata', 422, 'Licensing submission document metadata is required.')
  }

  let payload: unknown
  try {
    const raw = decodeBase64Url(encoded)
    if (raw.byteLength > maxHrDocumentMetadataBytes) throw new Error('metadata too large')
    payload = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(raw))
  } catch {
    throw new ApiError('invalid_licensing_document_metadata', 422, 'Licensing submission document metadata is invalid.')
  }
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    throw new ApiError('invalid_licensing_document_metadata', 422, 'Licensing submission document metadata must be a JSON object.')
  }
  const data = payload as Record<string, unknown>
  const submissionId = requiredText(data.submissionId, 'Submission', 36)
  const idempotencyKey = requiredText(data.idempotencyKey, 'Upload request ID', 36)
  if (!validUuid(submissionId) || !validUuid(idempotencyKey)) {
    throw new ApiError('invalid_licensing_document_metadata', 422, 'Submission or upload request identifiers are invalid.')
  }
  const declaredMimeType = normalizedMimeType(requiredText(data.declaredMimeType, 'File type', 160))
  if (!['application/pdf', 'image/png', 'image/jpeg', 'image/webp'].includes(declaredMimeType)) {
    throw new ApiError('licensing_document_type_not_allowed', 400, 'Upload a PDF, PNG, JPEG, or WebP licensing document.')
  }
  return {
    declaredMimeType,
    idempotencyKey,
    originalFilename: requiredText(data.originalFilename, 'File name', 255),
    submissionId,
  }
}

async function finishPrivateDocumentUpload(
  config: { serviceRoleKey: string; url: string },
  requestId: string,
  actorId: string,
  target: { submissionId: string } | { credentialId: string } | ClientDocumentUploadMetadata,
  prepare: () => Promise<PrivateDocumentUploadOperation>,
  bytes: Uint8Array,
  file: ReturnType<typeof validateHrDocumentFile>,
  checksum: string,
): Promise<Response> {
  const client = 'clientId' in target
  const unconfirmed = () => new ApiError(client ? 'client_document_storage_failed' : 'licensing_document_upload_unconfirmed', 502,
    'The upload could not be confirmed. Check the document list before retrying the same file.')
  // Client and credential prepare select before inserting the unique request
  // ID. A concurrent insert can win that race. Recheck once with identical
  // inputs; a persistent conflict (different licensing metadata) stays closed.
  const operation = await prepare().catch((error: unknown) => {
    if (error instanceof SupabaseRequestError && error.code === '23505') return prepare()
    throw error
  })
  if (operation?.state === 'failed') {
    if (client) throw new ApiError('client_document_upload_unavailable', 409, 'This upload request cannot be retried.')
    throw new ApiError('licensing_document_upload_unavailable', 409, 'This licensing document upload cannot be retried.')
  }
  const bucket = client ? 'client-documents' : 'credential-documents'
  if (!operation || !validUuid(operation.documentId) || operation.bucket !== bucket
    || typeof operation.objectKey !== 'string' || !['pending', 'stored'].includes(operation.state)) throw unconfirmed()

  // Validate the exact path layout issued by each prepare RPC before any
  // storage request, including a replay of an already stored document.
  const owner = operation.objectKey.split('/')[0]
  const folder = client ? target.clientId.toLowerCase() : 'submissionId' in target
    ? actorId + '/submissions/' + target.submissionId.toLowerCase()
    : owner + '/' + target.credentialId.toLowerCase()
  if (!validUuid(owner) || operation.objectKey !== folder + '/' + operation.documentId + '.' + file.extension) throw unconfirmed()

  const verify = () => verifyPrivateStorageObjectChecksum(
    config, operation.bucket, operation.objectKey, bytes.byteLength, checksum,
  ).catch(() => { throw unconfirmed() })
  const timeField = client ? 'storedAt' : 'uploadedAt'
  const stored = (timestamp?: string) => {
    const result = { documentId: operation.documentId, state: 'stored' }
    return json(client && target.receiptVersion === 2
      ? { ...result, uploadRequestId: target.idempotencyKey, clientId: target.clientId }
      : { ...result, requestId, [timeField]: timestamp }, timestamp ? 201 : 200)
  }
  if (operation.state === 'stored') {
    await verify()
    return stored()
  }

  // A non-overwriting POST may have succeeded before the reply was lost, or
  // another request with the same key may already own this exact object.
  await storePrivateStorageObject(config, operation.bucket, operation.objectKey, bytes, file.detectedMimeType)
    .catch(() => undefined)
  await verify()

  // Never delete or fail the shared object on a timeout: another request
  // may have committed it. A client duplicate can also get "pending document
  // not found" after the winner commits. Recheck access and the same key.
  const receipt = await callRpc<Record<string, unknown>>(
    config, client ? 'service_complete_client_document_upload' : 'service_complete_licensing_document_upload',
    { target_actor_id: actorId, target_document_id: operation.documentId, target_request_id: requestId },
    config.serviceRoleKey,
  ).catch((error: unknown) => {
    if (error instanceof SupabaseRequestError && [401, 403].includes(error.status)) throw unconfirmed()
    return null
  })
  const timestamp = receipt?.[timeField]
  if (receipt?.documentId === operation.documentId && receipt.state === 'stored'
    && typeof timestamp === 'string' && Number.isFinite(Date.parse(timestamp))) {
    return stored(timestamp)
  }
  const current = await prepare().catch(() => { throw unconfirmed() })
  if (current?.state !== 'stored' || current.documentId !== operation.documentId
    || current.objectKey !== operation.objectKey || current.bucket !== operation.bucket) throw unconfirmed()
  await verify()
  return stored()
}

async function handleLicensingDocumentUpload(
  request: Request,
  environment: Environment,
  requestId: string,
  credentialId: string,
): Promise<Response> {
  if (request.method !== 'PUT') return errorJson('method_not_allowed', requestId, 405)
  if (!validUuid(credentialId)) throw new ApiError('invalid_credential_id', 422, 'The credential identifier is invalid.')
  const session = await requireAuthenticatedSession(request, environment)
  const mfa = await requireRecentDocumentMfa(request, session)
  requireAnySessionPermission(session.context, ['licensing.manage', 'directory.edit_credentials'])
  await requireMaintenanceWriteAccess(
    { serviceRoleKey: session.config.serviceRoleKey, url: session.config.url },
    'licensing',
  )
  const metadata = parseLicensingDocumentMetadata(request)
  if (metadata.credentialId !== credentialId) {
    throw new ApiError('credential_document_mismatch', 422, 'The credential upload target does not match the document metadata.')
  }
  const bodyMimeType = normalizedMimeType(request.headers.get('content-type') ?? '')
  if (bodyMimeType !== metadata.declaredMimeType) {
    throw new ApiError('document_type_mismatch', 400, 'The upload content type does not match the document metadata.')
  }
  const bytes = await readHrDocumentBody(request)
  const validated = validateHrDocumentFile(bytes, metadata.originalFilename, metadata.declaredMimeType)
  if (!['application/pdf', 'image/png', 'image/jpeg', 'image/webp'].includes(validated.detectedMimeType)) {
    throw new ApiError('licensing_document_type_not_allowed', 400, 'Upload a PDF, PNG, JPEG, or WebP licensing document.')
  }
  const checksum = await sha256BytesHex(bytes)
  const serviceConfig = { serviceRoleKey: session.config.serviceRoleKey, url: session.config.url }
  const prepare = () => callRpc<PrivateDocumentUploadOperation>(
    serviceConfig,
    'service_prepare_licensing_document_upload',
    {
      target_actor_id: session.context.employee_id,
      target_byte_size: bytes.byteLength,
      target_content_type: validated.detectedMimeType,
      target_credential_id: credentialId,
      target_extension: validated.extension,
      target_mfa_method: mfa.method,
      target_mfa_verified_at: mfa.verifiedAt,
      target_original_filename: validated.sanitizedFilename,
      target_sha256_checksum: checksum,
      target_upload_request_id: metadata.idempotencyKey,
    },
    session.config.serviceRoleKey,
  )
  return finishPrivateDocumentUpload(serviceConfig, requestId, session.context.employee_id, { credentialId }, prepare, bytes, validated, checksum)
}

async function handleLicensingSubmissionDocumentUpload(
  request: Request,
  environment: Environment,
  requestId: string,
  submissionId: string,
): Promise<Response> {
  if (request.method !== 'PUT') return errorJson('method_not_allowed', requestId, 405)
  if (!validUuid(submissionId)) throw new ApiError('invalid_submission_id', 422, 'The submission identifier is invalid.')
  const session = await requireAuthenticatedSession(request, environment)
  await requireMaintenanceWriteAccess(
    { serviceRoleKey: session.config.serviceRoleKey, url: session.config.url },
    'licensing',
  )
  const metadata = parseLicensingSubmissionDocumentMetadata(request)
  if (metadata.submissionId !== submissionId) {
    throw new ApiError('submission_document_mismatch', 422, 'The submission upload target does not match the document metadata.')
  }
  const bodyMimeType = normalizedMimeType(request.headers.get('content-type') ?? '')
  if (bodyMimeType !== metadata.declaredMimeType) {
    throw new ApiError('document_type_mismatch', 400, 'The upload content type does not match the document metadata.')
  }
  const bytes = await readHrDocumentBody(request)
  const validated = validateHrDocumentFile(bytes, metadata.originalFilename, metadata.declaredMimeType)
  if (!['application/pdf', 'image/png', 'image/jpeg', 'image/webp'].includes(validated.detectedMimeType)) {
    throw new ApiError('licensing_document_type_not_allowed', 400, 'Upload a PDF, PNG, JPEG, or WebP licensing document.')
  }
  const checksum = await sha256BytesHex(bytes)
  const serviceConfig = { serviceRoleKey: session.config.serviceRoleKey, url: session.config.url }
  const prepare = () => callRpc<PrivateDocumentUploadOperation>(
    serviceConfig,
    'service_prepare_licensing_submission_document_upload',
    {
      target_actor_id: session.context.employee_id,
      target_byte_size: bytes.byteLength,
      target_content_type: validated.detectedMimeType,
      target_extension: validated.extension,
      target_original_filename: validated.sanitizedFilename,
      target_sha256_checksum: checksum,
      target_submission_id: submissionId,
      target_upload_request_id: metadata.idempotencyKey,
    },
    session.config.serviceRoleKey,
  )
  return finishPrivateDocumentUpload(serviceConfig, requestId, session.context.employee_id, { submissionId }, prepare, bytes, validated, checksum)
}

async function handleLicensingSubmissionDocumentRemoval(
  request: Request,
  environment: Environment,
  requestId: string,
  submissionId: string,
  documentId: string,
): Promise<Response> {
  if (request.method !== 'DELETE') return errorJson('method_not_allowed', requestId, 405)
  if (!validUuid(submissionId) || !validUuid(documentId)) {
    throw new ApiError('invalid_licensing_document_id', 422, 'The submission or document identifier is invalid.')
  }
  const session = await requireAuthenticatedSession(request, environment)
  await requireMaintenanceWriteAccess(
    { serviceRoleKey: session.config.serviceRoleKey, url: session.config.url },
    'licensing',
  )
  const serviceConfig = { serviceRoleKey: session.config.serviceRoleKey, url: session.config.url }
  const target = await callRpc<{ bucket: string; documentId: string; objectKey: string; state: string }>(
    serviceConfig,
    'service_remove_licensing_submission_document',
    {
      target_actor_id: session.context.employee_id,
      target_document_id: documentId,
      target_request_id: requestId,
      target_submission_id: submissionId,
    },
    session.config.serviceRoleKey,
  )
  await deletePrivateStorageObject(serviceConfig, target.bucket, target.objectKey).catch((error) => {
    console.warn(JSON.stringify({
      documentId,
      event: 'licensing_submission_document_cleanup_deferred',
      reason: error instanceof Error ? error.message : 'unknown_error',
      requestId,
      submissionId,
    }))
  })
  return json({ documentId: target.documentId, requestId, state: target.state })
}

async function handleLicensingCredentialDocuments(
  request: Request,
  environment: Environment,
  requestId: string,
  credentialId: string,
): Promise<Response> {
  if (request.method !== 'GET') return errorJson('method_not_allowed', requestId, 405)
  if (!validUuid(credentialId)) throw new ApiError('invalid_credential_id', 422, 'The credential identifier is invalid.')
  const session = await requireAuthenticatedSession(request, environment)
  const elevatedAccess = ['licensing.view', 'licensing.manage', 'directory.edit_credentials']
    .some((permission) => (session.context.permissions ?? []).includes(permission))
  const mfa = elevatedAccess ? await requireRecentDocumentMfa(request, session) : null
  const url = new URL(request.url)
  const requestedPage = Number.parseInt(url.searchParams.get('page') ?? '1', 10)
  const requestedPageSize = Number.parseInt(url.searchParams.get('pageSize') ?? '5', 10)
  const page = Number.isFinite(requestedPage) ? Math.max(1, Math.min(requestedPage, 10_000)) : 1
  const pageSize = [5, 10, 20].includes(requestedPageSize) ? requestedPageSize : 5
  const payload = await callRpc<Record<string, unknown>>(
    { serviceRoleKey: session.config.serviceRoleKey, url: session.config.url },
    'service_get_licensing_credential_documents',
    {
      target_actor_id: session.context.employee_id,
      target_credential_id: credentialId,
      target_mfa_method: mfa?.method ?? null,
      target_mfa_verified_at: mfa?.verifiedAt ?? null,
      target_page: page,
      target_page_size: pageSize,
    },
    session.config.serviceRoleKey,
  )
  return json({ ...payload, requestId })
}

async function handleLicensingDocumentAccess(
  request: Request,
  environment: Environment,
  requestId: string,
  documentId: string,
): Promise<Response> {
  if (request.method !== 'POST') return errorJson('method_not_allowed', requestId, 405)
  if (!validUuid(documentId)) throw new ApiError('invalid_document_id', 422, 'The licensing document identifier is invalid.')
  const session = await requireAuthenticatedSession(request, environment)
  const elevatedAccess = ['licensing.view', 'licensing.manage', 'directory.edit_credentials']
    .some((permission) => (session.context.permissions ?? []).includes(permission))
  const mfa = elevatedAccess ? await requireRecentDocumentMfa(request, session) : null
  const body = await readJsonBody(request)
  const action = requiredText(body.action, 'Document action', 20)
  if (!['preview', 'download'].includes(action)) {
    throw new ApiError('invalid_document_action', 422, 'Choose Preview or Download.')
  }
  const reason = optionalText(body.reason, 'Access reason', 500)
    ?? `Authorized ${action} from the Licensing Center.`

  const serviceConfig = { serviceRoleKey: session.config.serviceRoleKey, url: session.config.url }
  const target = await callRpc<LicensingDocumentAccessObject>(
    serviceConfig,
    'service_authorize_licensing_document_access',
    {
      target_action: action,
      target_actor_id: session.context.employee_id,
      target_document_id: documentId,
      target_mfa_method: mfa?.method ?? null,
      target_mfa_verified_at: mfa?.verifiedAt ?? null,
      target_reason: reason,
      target_request_id: requestId,
    },
    session.config.serviceRoleKey,
  )
  const stored = await fetchPrivateStorageObject(serviceConfig, target.bucket, target.objectKey)
  if (!stored.ok || !stored.body) {
    throw new ApiError('licensing_document_storage_unavailable', 502, 'The protected licensing document could not be loaded.')
  }
  const filename = sanitizeHrDocumentFilename(target.filename).replaceAll('"', '_')
  const disposition = target.action === 'download' ? 'attachment' : 'inline'
  const headers = new Headers()
  headers.set('cache-control', 'private, no-store, max-age=0')
  headers.set('content-disposition', `${disposition}; filename="${filename}"; filename*=UTF-8''${encodeURIComponent(filename)}`)
  headers.set('content-security-policy', "sandbox; default-src 'none'; style-src 'unsafe-inline'; img-src data: blob:")
  headers.set('content-type', target.mimeType)
  headers.set('pragma', 'no-cache')
  return new Response(stored.body, { headers, status: 200 })
}

async function handleLicensingDocumentsApi(
  request: Request,
  environment: Environment,
  requestId: string,
): Promise<Response> {
  const url = new URL(request.url)
  const uploadCredentialId = url.pathname.match(/^\/api\/v1\/licensing\/credentials\/([0-9a-f-]{36})\/documents$/i)?.[1]
  if (uploadCredentialId) {
    return request.method === 'GET'
      ? handleLicensingCredentialDocuments(request, environment, requestId, uploadCredentialId)
      : handleLicensingDocumentUpload(request, environment, requestId, uploadCredentialId)
  }
  const uploadSubmissionId = url.pathname.match(/^\/api\/v1\/licensing\/submissions\/([0-9a-f-]{36})\/documents$/i)?.[1]
  if (uploadSubmissionId) {
    return handleLicensingSubmissionDocumentUpload(request, environment, requestId, uploadSubmissionId)
  }
  const removeSubmissionDocument = url.pathname.match(/^\/api\/v1\/licensing\/submissions\/([0-9a-f-]{36})\/documents\/([0-9a-f-]{36})$/i)
  if (removeSubmissionDocument) {
    return handleLicensingSubmissionDocumentRemoval(request, environment, requestId, removeSubmissionDocument[1], removeSubmissionDocument[2])
  }
  const accessDocumentId = url.pathname.match(/^\/api\/v1\/licensing\/documents\/([0-9a-f-]{36})\/content$/i)?.[1]
  if (accessDocumentId) return handleLicensingDocumentAccess(request, environment, requestId, accessDocumentId)
  return errorJson('not_found', requestId, 404)
}

function parseClientDocumentMetadata(request: Request): ClientDocumentUploadMetadata {
  const encoded = request.headers.get('x-sygshift-client-document-metadata')?.trim() ?? ''
  if (!encoded || encoded.length > Math.ceil(maxHrDocumentMetadataBytes * 4 / 3) + 16) {
    throw new ApiError('invalid_client_document_metadata', 422, 'Client document metadata is required.')
  }
  let payload: unknown
  try {
    const raw = decodeBase64Url(encoded)
    if (raw.byteLength > maxHrDocumentMetadataBytes) throw new Error('metadata too large')
    payload = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(raw))
  } catch {
    throw new ApiError('invalid_client_document_metadata', 422, 'Client document metadata is invalid.')
  }
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    throw new ApiError('invalid_client_document_metadata', 422, 'Client document metadata must be an object.')
  }
  const data = payload as Record<string, unknown>
  const clientId = requiredText(data.clientId, 'Client', 36)
  const idempotencyKey = requiredText(data.idempotencyKey, 'Upload request ID', 36)
  if (!validUuid(clientId) || !validUuid(idempotencyKey)) throw new ApiError('invalid_client_document_metadata', 422, 'Client or upload request identifiers are invalid.')
  if (data.receiptVersion !== undefined && data.receiptVersion !== 2) {
    throw new ApiError('invalid_client_document_metadata', 422, 'The upload receipt version is not supported.')
  }
  const category = requiredText(data.category, 'Category', 40)
  if (!['proposal', 'contract', 'amendment', 'pricing', 'post_order', 'insurance', 'correspondence', 'report', 'photo', 'video', 'other'].includes(category)) throw new ApiError('invalid_client_document_metadata', 422, 'Choose a valid client document category.')
  const accessClassification = requiredText(data.accessClassification, 'Access classification', 30)
  if (!['confidential', 'restricted', 'highly_restricted'].includes(accessClassification)) throw new ApiError('invalid_client_document_metadata', 422, 'Choose a valid client document access classification.')
  const portalState = requiredText(data.portalState, 'Portal state', 30)
  if (!['internal_only', 'eligible_to_share', 'awaiting_approval', 'published_to_client', 'withdrawn'].includes(portalState)) throw new ApiError('invalid_client_document_metadata', 422, 'Choose a valid client document portal state.')
  const dateValue = (value: unknown, field: string): string | null => {
    const clean = optionalText(value, field, 10)
    if (clean && !/^\d{4}-\d{2}-\d{2}$/.test(clean)) throw new ApiError('invalid_client_document_metadata', 422, `${field} must be a valid date.`)
    return clean
  }
  return {
    accessClassification: accessClassification as ClientDocumentUploadMetadata['accessClassification'],
    category: category as ClientDocumentUploadMetadata['category'],
    clientId,
    declaredMimeType: normalizedMimeType(requiredText(data.declaredMimeType, 'File type', 160)),
    description: optionalText(data.description, 'Description', 2000) ?? '',
    effectiveOn: dateValue(data.effectiveOn, 'Effective date'),
    expiresOn: dateValue(data.expiresOn, 'Expiration date'),
    idempotencyKey,
    originalFilename: requiredText(data.originalFilename, 'File name', 255),
    portalState: portalState as ClientDocumentUploadMetadata['portalState'],
    receiptVersion: data.receiptVersion,
    title: requiredText(data.title, 'Title', 200),
  }
}

async function clientDocumentUploadKey(
  metadata: ClientDocumentUploadMetadata,
  actorId: string,
  file: ReturnType<typeof validateHrDocumentFile>,
  size: number,
  checksum: string,
): Promise<string> {
  // The client prepare RPC looks up retries by UUID alone. Keep in-flight
  // legacy keys, but bind v2 to the normalized SQL inputs, excluding the
  // refreshable MFA proof. Browser keys cannot use the UUIDv8 namespace.
  if (metadata.receiptVersion !== 2) return metadata.idempotencyKey
  const hex = await sha256Hex(JSON.stringify([
    'client-document-v2', metadata.idempotencyKey.toLowerCase(), actorId.toLowerCase(), metadata.clientId.toLowerCase(),
    metadata.category, metadata.title, metadata.description || null, metadata.accessClassification, metadata.portalState,
    metadata.effectiveOn, metadata.expiresOn, file.sanitizedFilename, file.detectedMimeType, file.extension, size, checksum,
  ]))
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-8${hex.slice(13, 16)}-8${hex.slice(17, 20)}-${hex.slice(20, 32)}`
}

async function handleClientDocumentUpload(request: Request, environment: Environment, requestId: string, clientId: string): Promise<Response> {
  if (request.method !== 'PUT') return errorJson('method_not_allowed', requestId, 405)
  if (!validUuid(clientId)) throw new ApiError('invalid_client_id', 422, 'The client identifier is invalid.')
  const session = await requireAuthenticatedSession(request, environment)
  const mfa = await requireRecentDocumentMfa(request, session)
  requireAnySessionPermission(session.context, ['clients.documents.manage'])
  await requireMaintenanceWriteAccess({ serviceRoleKey: session.config.serviceRoleKey, url: session.config.url }, 'clients')
  const metadata = parseClientDocumentMetadata(request)
  if (metadata.clientId !== clientId) throw new ApiError('client_document_mismatch', 422, 'The client upload target does not match the document metadata.')
  const bodyMimeType = normalizedMimeType(request.headers.get('content-type') ?? '')
  if (bodyMimeType !== metadata.declaredMimeType) throw new ApiError('document_type_mismatch', 400, 'The upload content type does not match the document metadata.')
  const bytes = await readHrDocumentBody(request)
  const validated = validateHrDocumentFile(bytes, metadata.originalFilename, metadata.declaredMimeType)
  const allowed = ['application/pdf', 'image/png', 'image/jpeg', 'image/webp', 'text/plain', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet']
  if (!allowed.includes(validated.detectedMimeType)) throw new ApiError('client_document_type_not_allowed', 400, 'Upload a PDF, PNG, JPEG, WebP, text, Word, or Excel document.')
  const checksum = await sha256BytesHex(bytes)
  const serviceConfig = { serviceRoleKey: session.config.serviceRoleKey, url: session.config.url }
  const uploadKey = await clientDocumentUploadKey(metadata, session.context.employee_id, validated, bytes.byteLength, checksum)
  const prepare = () => callRpc<PrivateDocumentUploadOperation>(serviceConfig, 'service_prepare_client_document_upload', {
    target_access_classification: metadata.accessClassification,
    target_actor_id: session.context.employee_id,
    target_byte_size: bytes.byteLength,
    target_category: metadata.category,
    target_client_id: clientId,
    target_content_type: validated.detectedMimeType,
    target_description: metadata.description,
    target_effective_on: metadata.effectiveOn,
    target_expires_on: metadata.expiresOn,
    target_extension: validated.extension,
    target_mfa_method: mfa.method,
    target_mfa_verified_at: mfa.verifiedAt,
    target_original_filename: validated.sanitizedFilename,
    target_portal_state: metadata.portalState,
    target_sha256_checksum: checksum,
    target_title: metadata.title,
    target_upload_request_id: uploadKey,
  }, session.config.serviceRoleKey)
  return finishPrivateDocumentUpload(serviceConfig, requestId, session.context.employee_id, metadata, prepare, bytes, validated, checksum)
}

async function handleClientDocumentAccess(request: Request, environment: Environment, requestId: string, documentId: string): Promise<Response> {
  if (request.method !== 'POST') return errorJson('method_not_allowed', requestId, 405)
  if (!validUuid(documentId)) throw new ApiError('invalid_document_id', 422, 'The client document identifier is invalid.')
  const session = await requireAuthenticatedSession(request, environment)
  const mfa = await requireRecentDocumentMfa(request, session)
  requireAnySessionPermission(session.context, ['clients.documents.view'])
  const body = await readJsonBody(request)
  const action = requiredText(body.action, 'Document action', 20)
  if (!['preview', 'download'].includes(action)) throw new ApiError('invalid_document_action', 422, 'Choose Preview or Download.')
  const reason = optionalText(body.reason, 'Access reason', 500)
    ?? `Authorized ${action} from Client Files.`
  const serviceConfig = { serviceRoleKey: session.config.serviceRoleKey, url: session.config.url }
  const target = await callRpc<ClientDocumentAccessObject>(serviceConfig, 'service_authorize_client_document_access', { target_action: action, target_actor_id: session.context.employee_id, target_document_id: documentId, target_mfa_method: mfa.method, target_mfa_verified_at: mfa.verifiedAt, target_reason: reason, target_request_id: requestId }, session.config.serviceRoleKey)
  const stored = await fetchPrivateStorageObject(serviceConfig, target.bucket, target.objectKey)
  if (!stored.ok || !stored.body) throw new ApiError('client_document_storage_unavailable', 502, 'The protected client document could not be loaded.')
  const filename = sanitizeHrDocumentFilename(target.filename).replaceAll('"', '_')
  const headers = new Headers({
    'cache-control': 'private, no-store, max-age=0',
    'content-disposition': `${target.action === 'download' ? 'attachment' : 'inline'}; filename="${filename}"; filename*=UTF-8''${encodeURIComponent(filename)}`,
    'content-security-policy': "sandbox; default-src 'none'; style-src 'unsafe-inline'; img-src data: blob:",
    'content-type': target.mimeType,
    pragma: 'no-cache',
  })
  return new Response(stored.body, { headers, status: 200 })
}

async function handleClientDocumentsApi(request: Request, environment: Environment, requestId: string): Promise<Response> {
  const pathname = new URL(request.url).pathname
  const uploadClientId = pathname.match(/^\/api\/v1\/clients\/([0-9a-f-]{36})\/documents$/i)?.[1]
  if (uploadClientId) return handleClientDocumentUpload(request, environment, requestId, uploadClientId)
  const accessDocumentId = pathname.match(/^\/api\/v1\/clients\/documents\/([0-9a-f-]{36})\/content$/i)?.[1]
  if (accessDocumentId) return handleClientDocumentAccess(request, environment, requestId, accessDocumentId)
  return errorJson('not_found', requestId, 404)
}

export function storageResumableEndpoint(supabaseUrl: string): string {
  const url = new URL(supabaseUrl)
  const projectReference = url.hostname.endsWith('.supabase.co')
    ? url.hostname.slice(0, -'.supabase.co'.length)
    : ''
  const origin = projectReference
    ? `https://${projectReference}.storage.supabase.co`
    : url.origin
  return `${origin}/storage/v1/upload/resumable`
}

export function signedStorageResumableEndpoint(supabaseUrl: string): string {
  return `${storageResumableEndpoint(supabaseUrl)}/sign`
}

async function createPrivateSignedUpload(
  config: { serviceRoleKey: string, url: string },
  bucket: string,
  objectKey: string,
): Promise<{ token: string }> {
  const path = objectKey.split('/').map(encodeURIComponent).join('/')
  const response = await supabaseJson<{ token?: string, url?: string }>(
    `${config.url}/storage/v1/object/upload/sign/${encodeURIComponent(bucket)}/${path}`,
    {
      body: JSON.stringify({ upsert: false }),
      headers: {
        apikey: config.serviceRoleKey,
        authorization: `Bearer ${config.serviceRoleKey}`,
        'content-type': 'application/json',
      },
      method: 'POST',
    },
  )
  const token = response.token ?? (response.url ? new URL(response.url, config.url).searchParams.get('token') ?? '' : '')
  if (!token) throw new Error('Storage did not issue a signed upload token.')
  return { token }
}

const maxSygSphereInlineBytes = 25 * 1024 * 1024
const maxSygSphereResumableBytes = 100 * 1024 * 1024
const sygsphereResumableBucket = 'sygsphere-files'

function sygsphereResumableUploadsEnabled(environment: Environment): boolean {
  return environment.SYGSHIFT_SYGSPHERE_RESUMABLE_UPLOADS_ENABLED?.trim().toLowerCase() === 'true'
}

export function validateSygSphereResumableFile(
  prefix: Uint8Array,
  originalFilename: string,
  declaredMimeType: string,
  sizeBytes: number,
): { detectedMimeType: string, sanitizedFilename: string } {
  if (!Number.isSafeInteger(sizeBytes) || sizeBytes <= maxSygSphereInlineBytes || sizeBytes > maxSygSphereResumableBytes) {
    throw new ApiError('invalid_sygsphere_file_size', 413, 'Larger SygSphere files must be over 25 MB and no larger than 100 MB.')
  }
  const sanitizedFilename = sanitizeHrDocumentFilename(originalFilename)
  const extension = fileExtension(sanitizedFilename)
  const declared = normalizedMimeType(declaredMimeType)
  const expectedByExtension: Record<string, string> = {
    jpeg: 'image/jpeg',
    jpg: 'image/jpeg',
    png: 'image/png',
    webp: 'image/webp',
  }
  const expected = expectedByExtension[extension]
  if (!expected || declared !== expected) {
    throw new ApiError('sygsphere_file_type_mismatch', 400, 'Larger uploads support matching JPEG, PNG, and WebP image files.')
  }

  let detectedMimeType = ''
  if (hasSignature(prefix, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) {
    detectedMimeType = 'image/png'
  } else if (hasSignature(prefix, [0xff, 0xd8, 0xff])) {
    detectedMimeType = 'image/jpeg'
  } else if (hasSignature(prefix, [0x52, 0x49, 0x46, 0x46]) && hasSignature(prefix, [0x57, 0x45, 0x42, 0x50], 8)) {
    detectedMimeType = 'image/webp'
  }
  if (!detectedMimeType || detectedMimeType !== expected) {
    throw new ApiError('sygsphere_file_type_mismatch', 400, 'The file name, declared type, and verified content do not match.')
  }
  return { detectedMimeType, sanitizedFilename }
}

export function validateSygSphereUploadIntent(
  originalFilename: string,
  declaredMimeType: string,
  sizeBytes: number,
): { mimeType: string, sanitizedFilename: string } {
  if (!Number.isSafeInteger(sizeBytes) || sizeBytes < 1 || sizeBytes > maxSygSphereResumableBytes) {
    throw new ApiError('invalid_sygsphere_file_size', 413, 'Choose a file between 1 byte and 100 MB.')
  }
  const sanitizedFilename = sanitizeHrDocumentFilename(originalFilename)
  const mimeType = normalizedMimeType(declaredMimeType)
  const expectedByExtension: Record<string, string> = {
    docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    jpeg: 'image/jpeg',
    jpg: 'image/jpeg',
    pdf: 'application/pdf',
    png: 'image/png',
    txt: 'text/plain',
    webp: 'image/webp',
    xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  }
  if (expectedByExtension[fileExtension(sanitizedFilename)] !== mimeType) {
    throw new ApiError('sygsphere_file_type_mismatch', 400, 'The file name and selected file type do not match a supported SygSphere format.')
  }
  if (sizeBytes > maxSygSphereInlineBytes && !['image/jpeg', 'image/png', 'image/webp'].includes(mimeType)) {
    throw new ApiError('invalid_sygsphere_large_file_type', 413, 'Files over 25 MB must be matching JPEG, PNG, or WebP images.')
  }
  return { mimeType, sanitizedFilename }
}

async function readPrivateStoragePrefixWithin(
  config: { serviceRoleKey: string, url: string },
  bucket: string,
  objectKey: string,
  maximumBytes = 5 * 1024 * 1024,
): Promise<Uint8Array> {
  const response = await fetch(privateStorageObjectUrl(config, bucket, objectKey), {
    headers: {
      apikey: config.serviceRoleKey,
      authorization: `Bearer ${config.serviceRoleKey}`,
      range: `bytes=0-${maximumBytes - 1}`,
    },
  })
  if (!response.ok || !response.body) throw new Error('The stored SygSphere file prefix could not be read.')
  const reader = response.body.getReader()
  const chunks: Uint8Array[] = []
  let length = 0
  try {
    while (length < maximumBytes) {
      const part = await reader.read()
      if (part.done) break
      const remaining = maximumBytes - length
      const chunk = part.value.byteLength > remaining ? part.value.slice(0, remaining) : part.value
      chunks.push(chunk)
      length += chunk.byteLength
      if (part.value.byteLength > remaining) break
    }
  } finally {
    await reader.cancel().catch(() => undefined)
    reader.releaseLock()
  }
  const prefix = new Uint8Array(length)
  let offset = 0
  for (const chunk of chunks) { prefix.set(chunk, offset); offset += chunk.byteLength }
  return prefix
}

async function rejectSygSphereResumableUpload(
  config: { serviceRoleKey: string, url: string },
  actorId: string,
  uploadId: string,
  detail: string,
): Promise<void> {
  const rejected = await callRpc<SygSphereResumableUploadOperation>(
    config,
    'service_reject_sygsphere_resumable_upload',
    { target_actor_id: actorId, target_error: detail, target_upload_id: uploadId },
    config.serviceRoleKey,
  )
  if (rejected.objectKey && ['rejected', 'expired'].includes(rejected.state ?? '')) {
    await deletePrivateStorageObject(config, sygsphereResumableBucket, rejected.objectKey).catch(() => undefined)
  }
}

async function handleSygSphereResumableUpload(
  request: Request,
  environment: Environment,
  requestId: string,
): Promise<Response> {
  if (!sygsphereResumableUploadsEnabled(environment)) {
    throw new ApiError('sygsphere_protected_uploads_disabled', 503, 'Protected SygSphere uploads are temporarily unavailable. Your message draft is unaffected.')
  }
  const url = new URL(request.url)
  const completionMatch = url.pathname.match(/^\/api\/v1\/sygsphere\/uploads\/([0-9a-f-]{36})\/complete$/i)
  const session = await requireAuthenticatedSession(request, environment)
  const serviceConfig = { serviceRoleKey: session.config.serviceRoleKey, url: session.config.url }

  if (url.pathname === '/api/v1/sygsphere/uploads') {
    if (request.method !== 'POST') return errorJson('method_not_allowed', requestId, 405)
    const body = await readJsonBodyWithin(request, 16 * 1024)
    const conversationId = requiredText(body.conversationId, 'Conversation', 36).toLowerCase()
    const fileId = requiredText(body.fileId, 'File', 36).toLowerCase()
    const clientId = requiredText(body.clientId, 'Upload request', 36).toLowerCase()
    const parentId = optionalText(body.parentId, 'Thread', 36)?.toLowerCase() ?? null
    if (![conversationId, fileId, clientId, ...(parentId ? [parentId] : [])].every(validUuid)) {
      throw new ApiError('invalid_sygsphere_upload', 422, 'The conversation, file, thread, or upload request identifier is invalid.')
    }
    const sizeBytes = Number(body.sizeBytes)
    const validatedIntent = validateSygSphereUploadIntent(requiredText(body.filename, 'File name', 255), requiredText(body.mimeType, 'File type', 160), sizeBytes)
    const filename = validatedIntent.sanitizedFilename
    const mimeType = validatedIntent.mimeType
    const operation = await callRpc<SygSphereResumableUploadOperation>(
      serviceConfig,
      'service_begin_sygsphere_resumable_upload',
      { input: { clientId, conversationId, fileId, filename, mimeType, parentId, requestId, sizeBytes }, target_actor_id: session.context.employee_id },
      session.config.serviceRoleKey,
    )
    if (!operation.uploadId || !operation.objectKey || operation.objectKey !== `${conversationId}/${fileId}`) {
      throw new Error('The protected upload target is invalid.')
    }
    if (operation.state !== 'prepared') {
      return json({ messageId: operation.messageId ?? null, requestId, requestReference: operation.requestReference ?? requestId, retryable: operation.retryable === true, state: operation.state, uploadId: operation.uploadId })
    }
    const signed = await createPrivateSignedUpload(serviceConfig, sygsphereResumableBucket, operation.objectKey)
    return json({
      bucket: sygsphereResumableBucket,
      expiresAt: operation.expiresAt,
      objectKey: operation.objectKey,
      requestId,
      requestReference: operation.requestReference ?? requestId,
      resumableEndpoint: signedStorageResumableEndpoint(session.config.url),
      signedUploadToken: signed.token,
      state: 'prepared',
      uploadId: operation.uploadId,
    }, 201)
  }

  if (!completionMatch || !validUuid(completionMatch[1] ?? '')) return errorJson('not_found', requestId, 404)
  const uploadId = completionMatch[1]!
  if (request.method !== 'POST') return errorJson('method_not_allowed', requestId, 405)
  const operation = await callRpc<SygSphereResumableUploadOperation>(
    serviceConfig,
    'service_get_sygsphere_resumable_upload',
    { target_actor_id: session.context.employee_id, target_upload_id: uploadId },
    session.config.serviceRoleKey,
  )
  if (!operation.objectKey || operation.bucket !== sygsphereResumableBucket || operation.objectKey.includes('..')) {
    throw new ApiError('invalid_sygsphere_storage_target', 422, 'The protected file storage target is invalid.')
  }
  if (operation.state === 'clean') return json({ ...operation, requestId })
  if (['rejected', 'expired'].includes(operation.state ?? '')) {
    return json({ detail: 'This protected upload is not available. Choose the file again.', error: 'sygsphere_file_unavailable', requestId, requestReference: operation.requestReference ?? requestId, retryable: false, state: operation.state, uploadId }, 409)
  }
  if (operation.state === 'prepared') {
    const stored = await waitForPrivateStorageObjectHead(serviceConfig, sygsphereResumableBucket, operation.objectKey)
    if (!stored.ok) throw new ApiError('sygsphere_file_not_stored', 409, 'The upload has not finished. Wait for it to complete and try again.')
    const sizeBytes = Number(stored.headers.get('content-length'))
    const mimeType = normalizedMimeType(stored.headers.get('content-type') ?? '')
    try {
      if (sizeBytes !== operation.sizeBytes || mimeType !== operation.mimeType || !operation.filename) {
        throw new ApiError('sygsphere_file_integrity_failed', 422, 'The stored file does not match the authorized upload.')
      }
      if (sizeBytes > maxSygSphereInlineBytes) {
        const prefix = await readPrivateStoragePrefixWithin(serviceConfig, sygsphereResumableBucket, operation.objectKey)
        validateSygSphereResumableFile(prefix, operation.filename, mimeType, sizeBytes)
      } else {
        const storedFile = await fetchPrivateStorageObject(serviceConfig, sygsphereResumableBucket, operation.objectKey)
        if (!storedFile.ok) throw new ApiError('sygsphere_file_not_stored', 409, 'The protected upload could not be read. Try the upload again.')
        validateHrDocumentFile(new Uint8Array(await storedFile.arrayBuffer()), operation.filename, mimeType)
      }
    } catch (error) {
      if (!(error instanceof ApiError)) throw error
      const detail = error.message
      await rejectSygSphereResumableUpload(serviceConfig, session.context.employee_id, uploadId, detail)
      throw error
    }
    await callRpc(
      serviceConfig,
      'service_mark_sygsphere_resumable_uploaded',
      { target_actor_id: session.context.employee_id, target_mime_type: mimeType, target_size_bytes: sizeBytes, target_upload_id: uploadId },
      serviceConfig.serviceRoleKey,
    )
  }
  const approvedSizeBytes = operation.sizeBytes
  if (typeof approvedSizeBytes !== 'number' || !Number.isSafeInteger(approvedSizeBytes) || approvedSizeBytes < 1) {
    throw new ApiError('sygsphere_file_integrity_failed', 422, 'The protected upload is missing its approved file size.')
  }
  const storedFile = await fetchPrivateStorageObject(serviceConfig, sygsphereResumableBucket, operation.objectKey)
  const checksum = await privateStorageChecksum(storedFile, approvedSizeBytes)
  const completed = await callRpc<SygSphereResumableUploadOperation>(
    serviceConfig,
    'service_complete_sygsphere_resumable_upload_available',
    {
      target_actor_id: session.context.employee_id,
      target_checksum: checksum,
      target_request_id: requestId,
      target_upload_id: uploadId,
    },
    serviceConfig.serviceRoleKey,
  )
  return json({
    messageId: completed.messageId ?? null,
    requestId,
    requestReference: operation.requestReference ?? requestId,
    state: completed.state,
    uploadId,
  })
}

export function patrolEvidenceSignatureMatches(bytes: Uint8Array, mimeType: string): boolean {
  if (mimeType === 'image/jpeg') return hasSignature(bytes, [0xff, 0xd8, 0xff])
  if (mimeType === 'image/png') return hasSignature(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
  if (mimeType === 'image/webp') {
    return new TextDecoder().decode(bytes.slice(0, 4)) === 'RIFF'
      && new TextDecoder().decode(bytes.slice(8, 12)) === 'WEBP'
  }
  if (mimeType === 'video/webm') return hasSignature(bytes, [0x1a, 0x45, 0xdf, 0xa3])
  if (mimeType === 'video/mp4' || mimeType === 'video/quicktime') {
    return new TextDecoder().decode(bytes.slice(4, 8)) === 'ftyp'
  }
  return false
}

async function readPrivateStoragePrefix(
  config: { serviceRoleKey: string, url: string },
  bucket: string,
  objectKey: string,
  byteSize: number,
): Promise<Uint8Array> {
  const response = await fetch(privateStorageObjectUrl(config, bucket, objectKey), {
    headers: {
      apikey: config.serviceRoleKey,
      authorization: `Bearer ${config.serviceRoleKey}`,
      range: 'bytes=0-63',
    },
  })
  if (!response.ok || !response.body) throw new Error('The stored evidence prefix could not be read.')
  const reader = response.body.getReader()
  const prefix = new Uint8Array(Math.min(64, byteSize))
  try {
    let offset = 0
    while (offset < prefix.length) {
      const chunk = await reader.read()
      if (chunk.done) throw new ApiError('patrol_evidence_unverifiable', 502, 'Evidence verification was interrupted. Retry verification.')
      prefix.set(chunk.value.subarray(0, prefix.length - offset), offset)
      offset += chunk.value.length
    }
    return prefix
  } finally {
    await reader.cancel().catch(() => undefined)
  }
}

async function handlePatrolEvidenceUploadAuthorization(
  request: Request,
  environment: Environment,
  requestId: string,
  hitId: string,
): Promise<Response> {
  if (request.method !== 'POST') return errorJson('method_not_allowed', requestId, 405)
  if (!validUuid(hitId)) throw new ApiError('invalid_patrol_hit', 422, 'The patrol hit identifier is invalid.')
  const session = await requireAuthenticatedSession(request, environment)
  await requireMaintenanceWriteAccess({ serviceRoleKey: session.config.serviceRoleKey, url: session.config.url }, 'patrol')
  const body = await readJsonBody(request)
  const idempotencyKey = requiredText(body.idempotencyKey, 'Upload request ID', 36)
  if (!validUuid(idempotencyKey) && !/^[0-9a-f]{8}-[0-9a-f]{4}-8[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(idempotencyKey)) {
    throw new ApiError('invalid_patrol_upload', 422, 'The upload request identifier is invalid.')
  }
  const mediaKind = requiredText(body.mediaKind, 'Media kind', 10)
  if (mediaKind !== 'photo' && mediaKind !== 'video') throw new ApiError('invalid_patrol_media', 422, 'Choose a photo or video.')
  const filename = sanitizeHrDocumentFilename(requiredText(body.filename, 'File name', 255))
  const mimeType = normalizedMimeType(requiredText(body.mimeType, 'File type', 160))
  const extension = fileExtension(filename)
  const allowedExtensions: Record<string, string[]> = {
    'image/jpeg': ['jpg', 'jpeg'], 'image/png': ['png'], 'image/webp': ['webp'],
    'video/mp4': ['mp4', 'm4v'], 'video/quicktime': ['mov'], 'video/webm': ['webm'],
  }
  if (!allowedExtensions[mimeType]?.includes(extension) || (mediaKind === 'photo') !== mimeType.startsWith('image/')) {
    throw new ApiError('patrol_media_type_mismatch', 400, 'The patrol evidence file name and content type do not match.')
  }
  const byteSize = Number(body.byteSize)
  const durationSeconds = body.durationSeconds === null || body.durationSeconds === undefined
    ? null
    : Math.ceil(Number(body.durationSeconds))
  if (!Number.isSafeInteger(byteSize) || byteSize < 1 || byteSize > 524_288_000) {
    throw new ApiError('invalid_patrol_media_size', 413, 'Patrol evidence must be 500 MB or smaller.')
  }
  if (mediaKind === 'photo' && byteSize > 26_214_400) {
    throw new ApiError('invalid_patrol_media_size', 413, 'Checkpoint photos must be 25 MiB or smaller.')
  }
  if (durationSeconds !== null && (!Number.isInteger(durationSeconds) || durationSeconds < 1 || durationSeconds > 3600)) {
    throw new ApiError('invalid_patrol_video_duration', 422, 'Patrol video length could not be accepted.')
  }
  const operation = await callRpc<PatrolEvidenceUploadOperation>(
    { serviceRoleKey: session.config.serviceRoleKey, url: session.config.url },
    'service_begin_patrol_evidence_upload',
    {
      target_actor_id: session.context.employee_id,
      target_byte_size: byteSize,
      target_duration_seconds: durationSeconds,
      target_hit_id: hitId,
      target_idempotency_key: idempotencyKey,
      target_media_kind: mediaKind,
      target_mime_type: mimeType,
      target_original_filename: filename,
      target_request_id: requestId,
    },
    session.config.serviceRoleKey,
  )
  if (operation.status === 'stored') {
    return json({ evidenceId: operation.evidenceId, status: 'stored', requestId }, 200)
  }
  const signed = await createPrivateSignedUpload(
    { serviceRoleKey: session.config.serviceRoleKey, url: session.config.url },
    operation.bucket,
    operation.objectKey,
  )
  return json({
    bucket: operation.bucket,
    evidenceId: operation.evidenceId,
    expiresInSeconds: 7200,
    objectKey: operation.objectKey,
    replay: operation.replay === true,
    requestId,
    resumableEndpoint: signedStorageResumableEndpoint(session.config.url),
    signedUploadToken: signed.token,
  }, 201)
}

async function handlePatrolEvidenceUploadCompletion(
  request: Request,
  environment: Environment,
  requestId: string,
  evidenceId: string,
): Promise<Response> {
  if (request.method !== 'POST') return errorJson('method_not_allowed', requestId, 405)
  if (!validUuid(evidenceId)) throw new ApiError('invalid_patrol_evidence', 422, 'The evidence identifier is invalid.')
  const session = await requireAuthenticatedSession(request, environment)
  const body = await readJsonBody(request)
  const bucket = requiredText(body.bucket, 'Storage bucket', 100)
  const objectKey = requiredText(body.objectKey, 'Storage object', 700)
  const serviceConfig = { serviceRoleKey: session.config.serviceRoleKey, url: session.config.url }
  const authorizedTarget = await callRpc<PatrolEvidenceUploadOperation>(
    serviceConfig,
    'service_get_patrol_evidence_upload_target',
    { target_actor_id: session.context.employee_id, target_evidence_id: evidenceId },
    session.config.serviceRoleKey,
  )
  if (bucket !== authorizedTarget.bucket || objectKey !== authorizedTarget.objectKey || bucket !== 'patrol-evidence' || objectKey.includes('..')) {
    throw new ApiError('invalid_patrol_storage_target', 422, 'The evidence storage target does not match this protected upload.')
  }
  const stored = await fetch(privateStorageObjectUrl(session.config, bucket, objectKey), {
    headers: {
      apikey: session.config.serviceRoleKey,
      authorization: `Bearer ${session.config.serviceRoleKey}`,
    },
    method: 'HEAD',
  })
  if (stored.status === 404) throw new ApiError('patrol_evidence_not_stored', 409, 'The upload has not finished. Wait for it to complete and try again.')
  if (!stored.ok) throw new ApiError('patrol_evidence_unverifiable', 502, 'Storage is unavailable. Retry verification.')
  const byteSize = Number(stored.headers.get('content-length'))
  const mimeType = normalizedMimeType(stored.headers.get('content-type') ?? '')
  if (!Number.isSafeInteger(byteSize) || byteSize < 1 || !mimeType) throw new ApiError('patrol_evidence_unverifiable', 502, 'The stored evidence could not be verified.')
  const prefix = await readPrivateStoragePrefix(serviceConfig, bucket, objectKey, byteSize)
  if (!patrolEvidenceSignatureMatches(prefix, mimeType)) {
    await deletePrivateStorageObject(serviceConfig, bucket, objectKey).catch(() => undefined)
    await callRpc(
      serviceConfig,
      'service_fail_patrol_evidence_upload',
      {
        target_actor_id: session.context.employee_id,
        target_evidence_id: evidenceId,
        target_failure_code: 'invalid_media_signature',
        target_request_id: requestId,
      },
      session.config.serviceRoleKey,
    ).catch(() => undefined)
    throw new ApiError('invalid_patrol_media_signature', 400, 'The uploaded file content does not match its approved photo or video type.')
  }
  const result = await callRpc<Record<string, unknown>>(
    serviceConfig,
    'service_complete_patrol_evidence_upload',
    {
      target_actor_id: session.context.employee_id,
      target_evidence_id: evidenceId,
      target_observed_byte_size: byteSize,
      target_observed_mime_type: mimeType,
      target_request_id: requestId,
    },
    session.config.serviceRoleKey,
  )
  return json({ ...result, requestId })
}

async function handlePatrolEvidenceAccess(
  request: Request,
  environment: Environment,
  requestId: string,
  evidenceId: string,
): Promise<Response> {
  if (request.method !== 'GET') return errorJson('method_not_allowed', requestId, 405)
  if (!validUuid(evidenceId)) throw new ApiError('invalid_patrol_evidence', 422, 'The evidence identifier is invalid.')
  const session = await requireAuthenticatedSession(request, environment)
  const action = new URL(request.url).searchParams.get('action') === 'download' ? 'download' : 'preview'
  const target = await callRpc<PatrolEvidenceAccessObject>(
    { serviceRoleKey: session.config.serviceRoleKey, url: session.config.url },
    'service_get_patrol_evidence_access',
    {
      target_action: action,
      target_actor_id: session.context.employee_id,
      target_evidence_id: evidenceId,
      target_request_id: requestId,
    },
    session.config.serviceRoleKey,
  )
  if (target.ownerEmployeeId !== session.context.employee_id) {
    await requireRecentDocumentMfa(request, session)
  }
  const stored = await fetchPrivateStorageObject(
    { serviceRoleKey: session.config.serviceRoleKey, url: session.config.url },
    target.bucket,
    target.objectKey,
  )
  if (!stored.ok || !stored.body) throw new ApiError('patrol_evidence_unavailable', 502, 'The protected patrol evidence could not be loaded.')
  const filename = sanitizeHrDocumentFilename(target.filename).replaceAll('"', '_')
  const headers = new Headers()
  headers.set('cache-control', 'private, no-store, max-age=0')
  headers.set('content-disposition', `${target.action === 'download' ? 'attachment' : 'inline'}; filename="${filename}"; filename*=UTF-8''${encodeURIComponent(filename)}`)
  headers.set('content-security-policy', "sandbox; default-src 'none'; media-src 'self' blob:; img-src 'self' data: blob:")
  headers.set('content-type', target.mimeType)
  headers.set('pragma', 'no-cache')
  return new Response(stored.body, { headers, status: 200 })
}

async function handlePatrolApi(request: Request, environment: Environment, requestId: string): Promise<Response> {
  const pathname = new URL(request.url).pathname
  const uploadHitId = pathname.match(/^\/api\/v1\/patrol\/hits\/([0-9a-f-]{36})\/evidence\/upload-url$/i)?.[1]
  if (uploadHitId) return handlePatrolEvidenceUploadAuthorization(request, environment, requestId, uploadHitId)
  const completeEvidenceId = pathname.match(/^\/api\/v1\/patrol\/evidence\/([0-9a-f-]{36})\/complete$/i)?.[1]
  if (completeEvidenceId) return handlePatrolEvidenceUploadCompletion(request, environment, requestId, completeEvidenceId)
  const accessEvidenceId = pathname.match(/^\/api\/v1\/patrol\/evidence\/([0-9a-f-]{36})\/content$/i)?.[1]
  if (accessEvidenceId) return handlePatrolEvidenceAccess(request, environment, requestId, accessEvidenceId)
  return errorJson('not_found', requestId, 404)
}

async function handleHrDocumentUpload(
  request: Request,
  environment: Environment,
  requestId: string,
  rolloutActorId?: string,
): Promise<Response> {
  if (request.method !== 'PUT') return errorJson('method_not_allowed', requestId, 405)
  requireHrDocumentPipeline(environment)
  const session = rolloutActorId ? null : await requireAuthenticatedSession(request, environment)
  if (session) {
    requireDocumentStudioAccess(session.context)
    await requireRecentHrMfa(request, session)
  }
  const config = configuredSupabase(environment)
  if (!config) throw new ApiError('server_not_configured', 503, 'The protected document service is unavailable.')
  const actorId = rolloutActorId ?? session?.context.employee_id
  if (!actorId || !validUuid(actorId)) throw new ApiError('invalid_rollout_actor', 503, 'The protected document actor is unavailable.')
  const metadata = parseHrDocumentMetadata(request)
  const bodyMimeType = normalizedMimeType(request.headers.get('content-type') ?? '')
  if (bodyMimeType !== metadata.declaredMimeType) {
    throw new ApiError('document_type_mismatch', 400, 'The upload content type does not match the document metadata.')
  }
  const bytes = await readHrDocumentBody(request)
  const validated = validateHrDocumentFile(bytes, metadata.originalFilename, metadata.declaredMimeType)
  const checksum = await sha256BytesHex(bytes)
  const serviceConfig = { serviceRoleKey: config.serviceRoleKey, url: config.url }
  const operation = await callRpc<HrDocumentUploadOperation>(
    serviceConfig,
    'service_begin_hr_document_upload',
    {
      target_access_classification: metadata.accessClassification,
      target_actor_id: actorId,
      target_category: metadata.category,
      target_declared_mime_type: metadata.declaredMimeType,
      target_description: metadata.description,
      target_detected_mime_type: validated.detectedMimeType,
      target_document_id: metadata.documentId,
      target_employee_id: metadata.employeeId,
      target_extension: validated.extension,
      target_idempotency_key: metadata.idempotencyKey,
      target_original_filename: metadata.originalFilename,
      target_replacement_reason: metadata.replacementReason,
      target_request_id: requestId,
      target_sanitized_filename: validated.sanitizedFilename,
      target_sha256_checksum: checksum,
      target_size_bytes: bytes.byteLength,
      target_title: metadata.title,
      target_vault_code: metadata.vaultCode,
    },
    config.serviceRoleKey,
  )

  if ((metadata.vaultCode === 'hr-separation') !== (operation.bucket === 'hr-separation')) {
    throw new ApiError('document_storage_unavailable', 503, 'Restricted Separation storage is unavailable. No file contents were stored.')
  }
  if (operation.state === 'clean') {
    return json({
      documentId: operation.documentId,
      operationId: operation.operationId,
      requestId,
      scanState: 'clean',
      versionId: operation.versionId,
    })
  }

  try {
    await storePrivateDocument(serviceConfig, operation, bytes, validated.detectedMimeType, checksum)
    const completed = await callRpc<HrDocumentUploadOperation>(
      serviceConfig,
      'service_mark_hr_document_upload_stored',
      { target_operation_id: operation.operationId, target_request_id: requestId },
      config.serviceRoleKey,
    )
    return json({
      documentId: operation.documentId,
      operationId: operation.operationId,
      requestId,
      scanState: completed.state,
      versionId: operation.versionId,
    })
  } catch (error) {
    await deletePrivateStorageObject(serviceConfig, operation.bucket, operation.objectKey).catch(() => undefined)
    await callRpc(
      serviceConfig,
      'service_fail_hr_document_upload',
      {
        target_failure_code: 'protected_storage_failed',
        target_failure_detail: error instanceof Error ? error.message.slice(0, 1000) : 'Protected storage failed.',
        target_operation_id: operation.operationId,
        target_state: 'storage_error',
      },
      config.serviceRoleKey,
    ).catch(() => undefined)
    throw new ApiError('document_storage_failed', 502, 'The document could not be stored safely. Try the upload again.')
  }
}

async function handleHrDocumentWorkspace(
  request: Request,
  environment: Environment,
  requestId: string,
): Promise<Response> {
  if (request.method !== 'GET') return errorJson('method_not_allowed', requestId, 405)
  requireHrDocumentPipeline(environment)
  const session = await requireAuthenticatedSession(request, environment)
  requireDocumentStudioAccess(session.context)
  await requireRecentHrMfa(request, session)
  const url = new URL(request.url)
  const search = url.searchParams.get('search')?.trim() ?? ''
  if (search.length > 120) throw new ApiError('invalid_document_search', 422, 'Document search is limited to 120 characters.')
  const employeeId = url.searchParams.get('employeeId')?.trim() ?? ''
  if (employeeId && !validUuid(employeeId)) throw new ApiError('invalid_employee_id', 422, 'The employee filter is invalid.')
  const vaultCode = url.searchParams.get('vaultCode')?.trim() ?? ''
  if (vaultCode && !/^hr-[a-z-]{2,80}$/.test(vaultCode)) throw new ApiError('invalid_document_vault', 422, 'The document vault filter is invalid.')
  const pageValue = Number.parseInt(url.searchParams.get('page') ?? '1', 10)
  const page = Number.isInteger(pageValue) && pageValue > 0 ? pageValue : 1
  const pageSizeValue = Number.parseInt(url.searchParams.get('pageSize') ?? '10', 10)
  const pageSize = [5, 10, 20].includes(pageSizeValue) ? pageSizeValue : 10
  const includeArchived = url.searchParams.get('includeArchived') === 'true'
  const workspaceArguments = {
    target_actor_id: session.context.employee_id,
    target_employee_id: employeeId || null,
    target_include_archived: includeArchived,
    target_page: page,
    target_page_size: pageSize,
    target_search: search || null,
    target_vault_code: vaultCode || null,
  }
  const workspaceConfig = { serviceRoleKey: session.config.serviceRoleKey, url: session.config.url }
  let payload: HrDocumentWorkspacePayload
  try {
    payload = await callRpc<HrDocumentWorkspacePayload>(workspaceConfig, 'service_get_hr_document_workspace_v3', workspaceArguments, session.config.serviceRoleKey)
  } catch (error) {
    const v3Unavailable = error instanceof SupabaseRequestError && (error.status === 404 || error.code === 'PGRST202' || error.code === '42883')
    if (!v3Unavailable) throw error
    try {
      payload = await callRpc<HrDocumentWorkspacePayload>(workspaceConfig, 'service_get_hr_document_workspace_v2', workspaceArguments, session.config.serviceRoleKey)
    } catch (fallbackError) {
      const v2Unavailable = fallbackError instanceof SupabaseRequestError && (fallbackError.status === 404 || fallbackError.code === 'PGRST202' || fallbackError.code === '42883')
      if (!v2Unavailable) throw fallbackError
      payload = await callRpc<HrDocumentWorkspacePayload>(workspaceConfig, 'service_get_hr_document_workspace', workspaceArguments, session.config.serviceRoleKey)
    }
  }
  payload.documents = Array.isArray(payload.documents)
    ? payload.documents.map((item) => {
        if (!item || typeof item !== 'object' || Array.isArray(item)) return item
        const document = item as Record<string, unknown>
        const version = document.version && typeof document.version === 'object' && !Array.isArray(document.version)
          ? document.version as Record<string, unknown>
          : null
        const browserReadable = version?.scanState === 'clean' && [
          'application/pdf',
          'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
          'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
          'image/jpeg',
          'image/png',
          'image/webp',
          'text/plain',
        ].includes(typeof version.mimeType === 'string' ? version.mimeType : '')
        return {
          ...document,
          canPreview: Boolean(document.canDownload) && browserReadable,
        }
      })
    : payload.documents
  return json({ ...payload, requestId })
}

async function handleHrDocumentArchive(
  request: Request,
  environment: Environment,
  requestId: string,
  documentId: string,
): Promise<Response> {
  if (request.method !== 'POST') return errorJson('method_not_allowed', requestId, 405)
  requireHrDocumentPipeline(environment)
  if (!validUuid(documentId)) throw new ApiError('invalid_document_id', 422, 'The document identifier is invalid.')
  const session = await requireAuthenticatedSession(request, environment)
  requireDocumentStudioAccess(session.context)
  await requireRecentHrMfa(request, session)
  const body = await readJsonBody(request)
  if (typeof body.archived !== 'boolean') throw new ApiError('invalid_document_lifecycle', 422, 'Choose whether the document should be removed or restored.')
  try {
    const result = await callRpc<Record<string, unknown>>(
      { serviceRoleKey: session.config.serviceRoleKey, url: session.config.url },
      'service_set_hr_document_archived',
      {
        target_actor_id: session.context.employee_id,
        target_archived: body.archived,
        target_document_id: documentId,
        target_request_id: requestId,
      },
      session.config.serviceRoleKey,
    )
    return json({ ...result, requestId })
  } catch (error) {
    if (error instanceof SupabaseRequestError && error.operation === 'service_set_hr_document_archived') {
      const status = error.code === '42501' ? 403 : error.code === 'P0002' ? 404 : 409
      throw new ApiError(status === 403 ? 'document_management_forbidden' : status === 404 ? 'document_not_found' : 'document_lifecycle_blocked', status, error.message)
    }
    throw error
  }
}

async function handleHrTemplateLibrary(
  request: Request,
  environment: Environment,
  requestId: string,
): Promise<Response> {
  if (request.method !== 'GET') return errorJson('method_not_allowed', requestId, 405)
  const session = await requireAuthenticatedSession(request, environment)
  requireDocumentStudioAccess(session.context)
  await requireRecentHrMfa(request, session)
  const url = new URL(request.url)
  const search = url.searchParams.get('search')?.trim() ?? ''
  if (search.length > 120) throw new ApiError('invalid_template_search', 422, 'Document-library search is limited to 120 characters.')
  const category = url.searchParams.get('category')?.trim() ?? ''
  if (category.length > 120) throw new ApiError('invalid_template_category', 422, 'The document-library category is invalid.')
  const audience = url.searchParams.get('audience')?.trim() ?? ''
  if (audience && !['all_employees', 'supervisors_and_hr', 'hr_only'].includes(audience)) {
    throw new ApiError('invalid_template_audience', 422, 'The document-library audience is invalid.')
  }
  const pageValue = Number.parseInt(url.searchParams.get('page') ?? '1', 10)
  const page = Number.isInteger(pageValue) && pageValue > 0 ? pageValue : 1
  const pageSizeValue = Number.parseInt(url.searchParams.get('pageSize') ?? '10', 10)
  const pageSize = [5, 10, 20].includes(pageSizeValue) ? pageSizeValue : 10
  const kind = url.searchParams.get('kind')?.trim() ?? ''
  if (kind && !['hr_source', 'training_admin', 'training_module', 'document_guide', 'training_form'].includes(kind)) {
    throw new ApiError('invalid_template_kind', 422, 'The document-library type is invalid.')
  }
  const libraryArguments = {
    target_actor_id: session.context.employee_id,
    target_category: category || null,
    target_kind: kind || null,
    target_page: page,
    target_page_size: pageSize,
    target_search: search || null,
  }
  const libraryConfig = { serviceRoleKey: session.config.serviceRoleKey, url: session.config.url }
  let payload: HrTemplateLibraryPayload
  try {
    payload = await callRpc<HrTemplateLibraryPayload>(libraryConfig, 'service_get_hr_system_library_v2', libraryArguments, session.config.serviceRoleKey)
  } catch (error) {
    const v2Unavailable = error instanceof SupabaseRequestError && (error.status === 404 || error.code === 'PGRST202' || error.code === '42883')
    if (!v2Unavailable) throw error
    payload = await callRpc<HrTemplateLibraryPayload>(libraryConfig, 'service_get_hr_system_library', libraryArguments, session.config.serviceRoleKey)
  }
  return json({ ...normalizeHrDocumentLibraryTimestamps(payload), requestId })
}

async function handleHrSystemRegistration(
  request: Request,
  environment: Environment,
  requestId: string,
  rolloutActorId?: string,
): Promise<Response> {
  if (request.method !== 'POST') return errorJson('method_not_allowed', requestId, 405)
  requireHrDocumentPipeline(environment)
  const session = rolloutActorId ? null : await requireAuthenticatedSession(request, environment)
  if (session) {
    requireDocumentStudioAccess(session.context)
    await requireRecentHrMfa(request, session)
  }
  const config = configuredSupabase(environment)
  if (!config) throw new ApiError('server_not_configured', 503, 'The protected document service is unavailable.')
  const actorId = rolloutActorId ?? session?.context.employee_id
  if (!actorId || !validUuid(actorId)) throw new ApiError('invalid_rollout_actor', 503, 'The protected document actor is unavailable.')
  const body = await readJsonBodyWithin(request, 768 * 1024)
  const documentId = requiredText(body.documentId, 'Document ID', 36)
  if (!validUuid(documentId)) throw new ApiError('invalid_document_id', 422, 'The protected document identifier is invalid.')
  const relatedModules = Array.isArray(body.relatedModules)
    ? body.relatedModules.map((item) => requiredText(item, 'Related training module', 80)).slice(0, 80)
    : []
  const metadata = body.packageMetadata && typeof body.packageMetadata === 'object' && !Array.isArray(body.packageMetadata)
    ? body.packageMetadata as Record<string, unknown>
    : {}
  const sourceType = optionalText(body.sourceType, 'Reviewed source type', 40)
  if (sourceType && !['controlled_form', 'reference_material', 'training_form', 'training_reference', 'unclassified'].includes(sourceType)) {
    throw new ApiError('invalid_source_type', 422, 'Choose a valid reviewed source type.')
  }
  const lifecycleStatus = requiredText(body.lifecycleStatus, 'Lifecycle status', 40)
  if (lifecycleStatus !== 'draft_for_adoption') {
    throw new ApiError('invalid_source_lifecycle', 422, 'Registration can only create a draft source. Use the reviewed adoption workflow to approve it for use.')
  }
  const registrationArguments = {
    target_actor_id: actorId,
    target_audience: 'hr_only',
    target_category: requiredText(body.category, 'Category', 160),
    target_code: requiredText(body.code, 'Controlled item code', 80),
    target_document_id: documentId,
    target_document_kind: requiredText(body.documentKind, 'Document kind', 40),
    target_full_text: optionalText(body.fullText, 'Searchable document text', 700_000) ?? '',
    target_guide_code: optionalText(body.guideCode, 'Guide code', 80),
    target_lifecycle_status: lifecycleStatus,
    target_package_metadata: metadata,
    target_page_count: Number(body.pageCount),
    target_purpose: requiredText(body.purpose, 'Purpose', 4000),
    target_record_class: requiredText(body.recordClass, 'Record class', 300),
    target_related_modules: relatedModules,
    target_request_id: requestId,
    target_section: requiredText(body.section, 'Section', 240),
    target_sensitivity: requiredText(body.sensitivity, 'Sensitivity', 30),
    target_source_filename: requiredText(body.sourceFilename, 'Source filename', 255),
    target_source_sha256: requiredText(body.sourceSha256, 'Source checksum', 64),
    target_title: requiredText(body.title, 'Title', 200),
  }
  const registrationConfig = { serviceRoleKey: config.serviceRoleKey, url: config.url }
  let payload: Record<string, unknown>
  try {
    payload = await callRpc<Record<string, unknown>>(
      registrationConfig,
      'service_register_hr_system_item_v2',
      { ...registrationArguments, target_source_type: sourceType ?? null },
      config.serviceRoleKey,
    )
  } catch (error) {
    const v2Unavailable = error instanceof SupabaseRequestError && (error.status === 404 || error.code === 'PGRST202' || error.code === '42883')
    if (!v2Unavailable) throw error
    if (registrationArguments.target_document_kind === 'training_module') {
      throw new ApiError('training_registration_upgrade_required', 503, 'Training imports are paused briefly while the lifecycle-safe registration update finishes.')
    }
    payload = await callRpc<Record<string, unknown>>(
      registrationConfig,
      'service_register_hr_system_item',
      registrationArguments,
      config.serviceRoleKey,
    )
  }
  return json({ ...payload, requestId })
}

async function handleHrLibraryAdoption(
  request: Request,
  environment: Environment,
  requestId: string,
  libraryItemId: string,
): Promise<Response> {
  if (request.method !== 'POST') return errorJson('method_not_allowed', requestId, 405)
  requireHrDocumentPipeline(environment)
  const session = await requireAuthenticatedSession(request, environment)
  requireDocumentStudioAccess(session.context)
  await requireRecentHrMfa(request, session)
  const body = await readJsonBodyWithin(request, 8 * 1024)
  const reason = requiredText(body.reason, 'Adoption reason', 1000)
  const expectedUpdatedAt = optionalExactIsoTimestamp(body.updatedAt, 'Reviewed source timestamp')
  const expectedSha256 = requiredText(body.sourceSha256, 'Reviewed source checksum', 64)
  if (!expectedUpdatedAt || !/^[a-f0-9]{64}$/.test(expectedSha256)) {
    throw new ApiError('invalid_source_version', 422, 'Refresh and review the current source before adopting it.')
  }
  const payload = await callRpc<Record<string, unknown>>(
    { serviceRoleKey: session.config.serviceRoleKey, url: session.config.url },
    'service_adopt_hr_library_source',
    {
      target_actor_id: session.context.employee_id,
      target_expected_sha256: expectedSha256,
      target_expected_updated_at: expectedUpdatedAt,
      target_library_item_id: libraryItemId,
      target_reason: reason,
      target_request_id: requestId,
    },
    session.config.serviceRoleKey,
  )
  return json({ ...payload, requestId })
}

async function handleHrLibraryRetirement(
  request: Request,
  environment: Environment,
  requestId: string,
  libraryItemId: string,
): Promise<Response> {
  if (request.method !== 'POST') return errorJson('method_not_allowed', requestId, 405)
  requireHrDocumentPipeline(environment)
  const session = await requireAuthenticatedSession(request, environment)
  requireDocumentStudioAccess(session.context)
  await requireRecentHrMfa(request, session)
  const body = await readJsonBodyWithin(request, 8 * 1024)
  const reason = requiredText(body.reason, 'Retirement reason', 1000)
  const expectedUpdatedAt = optionalExactIsoTimestamp(body.updatedAt, 'Reviewed source timestamp')
  const expectedSha256 = requiredText(body.sourceSha256, 'Reviewed source checksum', 64)
  if (!expectedUpdatedAt || !/^[a-f0-9]{64}$/.test(expectedSha256)) {
    throw new ApiError('invalid_source_version', 422, 'Refresh and review the current source before retiring it.')
  }
  const payload = await callRpc<Record<string, unknown>>(
    { serviceRoleKey: session.config.serviceRoleKey, url: session.config.url },
    'service_retire_hr_library_source',
    {
      target_actor_id: session.context.employee_id,
      target_expected_sha256: expectedSha256,
      target_expected_updated_at: expectedUpdatedAt,
      target_library_item_id: libraryItemId,
      target_reason: reason,
      target_request_id: requestId,
    },
    session.config.serviceRoleKey,
  )
  return json({ ...payload, requestId })
}

async function handleAssignedTrainingDocument(
  request: Request,
  environment: Environment,
  requestId: string,
  documentId: string,
): Promise<Response> {
  if (request.method !== 'GET') return errorJson('method_not_allowed', requestId, 405)
  if (!validUuid(documentId)) throw new ApiError('invalid_document_id', 422, 'The training document identifier is invalid.')
  const session = await requireAuthenticatedSession(request, environment)
  const action = new URL(request.url).searchParams.get('action') === 'download' ? 'download' : 'preview'
  const serviceConfig = { serviceRoleKey: session.config.serviceRoleKey, url: session.config.url }
  const target = await callRpc<HrDocumentAccessObject>(serviceConfig, 'service_authorize_assigned_training_document', {
    target_action: action,
    target_actor_id: session.context.employee_id,
    target_document_id: documentId,
    target_request_id: requestId,
  }, session.config.serviceRoleKey)
  const stored = await fetchPrivateStorageObject(serviceConfig, target.bucket, target.objectKey)
  if (!stored.ok || !stored.body) throw new ApiError('training_document_unavailable', 502, 'The assigned training document could not be loaded.')
  const filename = sanitizeHrDocumentFilename(target.filename).replaceAll('"', '_')
  const headers = new Headers()
  headers.set('cache-control', 'private, no-store, max-age=0')
  headers.set('content-disposition', `${action === 'download' ? 'attachment' : 'inline'}; filename="${filename}"; filename*=UTF-8''${encodeURIComponent(filename)}`)
  headers.set('content-security-policy', "sandbox; default-src 'none'; style-src 'unsafe-inline'; img-src data: blob:")
  headers.set('content-type', target.mimeType)
  headers.set('pragma', 'no-cache')
  return new Response(stored.body, { headers, status: 200 })
}

async function handleHrDocumentAccessGrant(
  request: Request,
  environment: Environment,
  requestId: string,
  documentId: string,
): Promise<Response> {
  if (request.method !== 'POST') return errorJson('method_not_allowed', requestId, 405)
  requireHrDocumentPipeline(environment)
  if (!validUuid(documentId)) throw new ApiError('invalid_document_id', 422, 'The document identifier is invalid.')
  const session = await requireAuthenticatedSession(request, environment)
  requireDocumentStudioAccess(session.context)
  const mfa = await requireRecentHrMfa(request, session)
  const body = await readJsonBody(request)
  const action = requiredText(body.action, 'Document action', 20)
  if (!['preview', 'view', 'download'].includes(action)) {
    throw new ApiError('invalid_document_action', 422, 'Choose preview, view, or download.')
  }
  const reason = optionalText(body.reason, 'Access reason', 1000)
    ?? `Authorized ${action} from Document Studio.`
  const rawToken = generateOpaqueToken()
  const grant = await callRpc<HrDocumentAccessGrant>(
    { serviceRoleKey: session.config.serviceRoleKey, url: session.config.url },
    'service_issue_hr_document_access_grant',
    {
      target_action: action,
      target_actor_id: session.context.employee_id,
      target_document_id: documentId,
      target_mfa_method: mfa.method,
      target_mfa_verified_at: mfa.verifiedAt,
      target_reason: reason,
      target_request_id: requestId,
      target_token_hash: await sha256Hex(rawToken),
    },
    session.config.serviceRoleKey,
  )
  return json({
    accessPath: `/api/v1/hr/documents/access/${rawToken}`,
    expiresAt: grant.expiresAt,
    requestId,
  }, 201)
}

async function handleHrDocumentAccess(
  request: Request,
  environment: Environment,
  requestId: string,
  rawToken: string,
): Promise<Response> {
  if (request.method !== 'GET') return errorJson('method_not_allowed', requestId, 405)
  requireHrDocumentPipeline(environment)
  if (!/^[A-Za-z0-9_-]{40,100}$/.test(rawToken)) {
    throw new ApiError('invalid_document_access_token', 401, 'The document access link is invalid or expired.')
  }
  const session = await requireAuthenticatedSession(request, environment)
  const serviceConfig = { serviceRoleKey: session.config.serviceRoleKey, url: session.config.url }
  const target = await callRpc<HrDocumentAccessObject>(
    serviceConfig,
    'service_consume_hr_document_access_grant',
    {
      target_actor_id: session.context.employee_id,
      target_request_id: requestId,
      target_token_hash: await sha256Hex(rawToken),
    },
    session.config.serviceRoleKey,
  )
  const stored = await fetchPrivateStorageObject(serviceConfig, target.bucket, target.objectKey)
  if (!stored.ok || !stored.body) {
    throw new ApiError('document_storage_unavailable', 502, 'The protected document could not be loaded.')
  }
  const filename = sanitizeHrDocumentFilename(target.filename).replaceAll('"', '_')
  const disposition = target.action === 'download' ? 'attachment' : 'inline'
  const headers = new Headers()
  headers.set('cache-control', 'private, no-store, max-age=0')
  headers.set('content-disposition', `${disposition}; filename="${filename}"; filename*=UTF-8''${encodeURIComponent(filename)}`)
  headers.set('content-security-policy', "sandbox; default-src 'none'; style-src 'unsafe-inline'; img-src data: blob:")
  if (target.action === 'preview' && [
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  ].includes(target.mimeType)) {
    const bytes = new Uint8Array(await stored.arrayBuffer())
    const html = renderOfficeDocumentPreview(bytes, target.mimeType, filename)
    headers.set('content-type', 'text/html; charset=utf-8')
    return new Response(html, { headers, status: 200 })
  }
  headers.set('content-type', target.mimeType)
  headers.set('pragma', 'no-cache')
  return new Response(stored.body, { headers, status: 200 })
}

function decodeOfficeXmlText(value: string): string {
  return value
    .replace(/&#x([0-9a-f]+);/gi, (_, code: string) => String.fromCodePoint(Number.parseInt(code, 16)))
    .replace(/&#([0-9]+);/g, (_, code: string) => String.fromCodePoint(Number.parseInt(code, 10)))
    .replaceAll('&lt;', '<')
    .replaceAll('&gt;', '>')
    .replaceAll('&quot;', '"')
    .replaceAll('&apos;', "'")
    .replaceAll('&amp;', '&')
}

function escapePreviewHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;')
}

function renderOfficeDocumentPreview(bytes: Uint8Array, mimeType: string, filename: string): string {
  const isWord = mimeType === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
  let archive: Record<string, Uint8Array>
  try {
    archive = unzipSync(bytes, {
      filter: (entry) => isWord
        ? entry.name.toLowerCase() === 'word/document.xml'
        : entry.name.toLowerCase() === 'xl/sharedstrings.xml' || /^xl\/worksheets\/sheet\d+\.xml$/i.test(entry.name),
    })
  } catch {
    throw new ApiError('document_preview_unavailable', 422, 'This Office document could not be prepared for a safe browser preview. Download the original file instead.')
  }

  const textParts: string[] = []
  for (const [name, content] of Object.entries(archive).sort(([left], [right]) => left.localeCompare(right))) {
    const xml = strFromU8(content)
    if (!isWord && /\/worksheets\//i.test(name)) textParts.push(`\n${name.split('/').at(-1)?.replace('.xml', '') ?? 'Worksheet'}\n`)
    for (const match of xml.matchAll(/<(?:w:t|t)(?:\s[^>]*)?>([\s\S]*?)<\/(?:w:t|t)>/gi)) {
      textParts.push(decodeOfficeXmlText(match[1] ?? ''))
      if (isWord) textParts.push(' ')
    }
    if (isWord) {
      const paragraphCount = (xml.match(/<\/w:p>/gi) ?? []).length
      if (paragraphCount > 0) textParts.push('\n')
    }
  }
  const readable = textParts.join('').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim()
  const safeFilename = escapePreviewHtml(filename)
  const safeText = escapePreviewHtml(readable || 'This document does not contain browser-readable text. Download the original file to view it in its native application.')
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${safeFilename}</title><style>body{margin:0;background:#f7f3eb;color:#171a1d;font:16px/1.55 ui-sans-serif,system-ui,sans-serif}main{max-width:900px;margin:32px auto;padding:32px;background:#fff;border:1px solid #d8cfbf;border-radius:14px;box-shadow:0 12px 32px #00000014}h1{margin:0 0 20px;font-size:22px}pre{margin:0;white-space:pre-wrap;overflow-wrap:anywhere;font:15px/1.6 ui-sans-serif,system-ui,sans-serif}</style></head><body><main><h1>${safeFilename}</h1><pre>${safeText}</pre></main></body></html>`
}

function optionalIsoDate(value: unknown, field: string): string | null {
  if (value === null || value === undefined || value === '') return null
  const text = requiredText(value, field, 10)
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) throw new ApiError('invalid_document_date', 422, `${field} must be a valid date.`)
  return text
}

async function handleHrDocumentWorkflowWorkspace(
  request: Request,
  environment: Environment,
  requestId: string,
): Promise<Response> {
  if (request.method !== 'GET') return errorJson('method_not_allowed', requestId, 405)
  requireHrDocumentPipeline(environment)
  const session = await requireAuthenticatedSession(request, environment)
  requireDocumentStudioAccess(session.context)
  await requireRecentHrMfa(request, session)
  const url = new URL(request.url)
  const status = url.searchParams.get('status')?.trim() || null
  const allowedStatuses = ['requested', 'submitted', 'accepted', 'rejected', 'cancelled', 'pending', 'completed', 'declined']
  if (status && !allowedStatuses.includes(status)) throw new ApiError('invalid_document_workflow_status', 422, 'The workflow status filter is invalid.')
  const pageValue = Number.parseInt(url.searchParams.get('page') ?? '1', 10)
  const page = Number.isInteger(pageValue) && pageValue > 0 ? pageValue : 1
  const pageSizeValue = Number.parseInt(url.searchParams.get('pageSize') ?? '10', 10)
  const pageSize = [5, 10, 20].includes(pageSizeValue) ? pageSizeValue : 10
  const payload = await callRpc<HrDocumentWorkflowPayload>(
    { serviceRoleKey: session.config.serviceRoleKey, url: session.config.url },
    'service_get_hr_document_workflow_workspace',
    { target_actor_id: session.context.employee_id, target_page: page, target_page_size: pageSize, target_status: status },
    session.config.serviceRoleKey,
  )
  return json({ ...payload, requestId })
}

async function handleMyHrDocumentWorkspace(
  request: Request,
  environment: Environment,
  requestId: string,
): Promise<Response> {
  if (request.method !== 'GET') return errorJson('method_not_allowed', requestId, 405)
  requireHrDocumentPipeline(environment)
  const session = await requireAuthenticatedSession(request, environment)
  await requireRecentHrMfa(request, session)
  const payload = await callRpc<HrDocumentWorkflowPayload>(
    { serviceRoleKey: session.config.serviceRoleKey, url: session.config.url },
    'service_get_my_hr_document_workspace',
    { target_actor_id: session.context.employee_id },
    session.config.serviceRoleKey,
  )
  return json({ ...payload, requestId })
}

async function handleCreateHrDocumentRequest(request: Request, environment: Environment, requestId: string): Promise<Response> {
  if (request.method !== 'POST') return errorJson('method_not_allowed', requestId, 405)
  requireHrDocumentPipeline(environment)
  const session = await requireAuthenticatedSession(request, environment)
  requireDocumentStudioAccess(session.context)
  await requireRecentHrMfa(request, session)
  const body = await readJsonBody(request)
  const employeeId = requiredText(body.employeeId, 'Employee', 36)
  if (!validUuid(employeeId)) throw new ApiError('invalid_employee_id', 422, 'The employee is invalid.')
  const payload = await callRpc<Record<string, unknown>>(
    { serviceRoleKey: session.config.serviceRoleKey, url: session.config.url },
    'service_create_hr_document_request',
    {
      target_actor_id: session.context.employee_id,
      target_category: requiredText(body.category, 'Category', 100),
      target_due_date: optionalIsoDate(body.dueDate, 'Due date'),
      target_employee_id: employeeId,
      target_instructions: requiredText(body.instructions, 'Employee instructions', 2000),
      target_request_id: requestId,
      target_title: requiredText(body.title, 'Request title', 160),
      target_vault_code: requiredText(body.vaultCode, 'Document vault', 100),
    },
    session.config.serviceRoleKey,
  )
  return json({ ...payload, requestId }, 201)
}

async function handleReviewHrDocumentRequest(request: Request, environment: Environment, requestId: string, workflowId: string): Promise<Response> {
  if (request.method !== 'POST') return errorJson('method_not_allowed', requestId, 405)
  requireHrDocumentPipeline(environment)
  if (!validUuid(workflowId)) throw new ApiError('invalid_document_request', 422, 'The document request is invalid.')
  const session = await requireAuthenticatedSession(request, environment)
  requireDocumentStudioAccess(session.context)
  await requireRecentHrMfa(request, session)
  const body = await readJsonBody(request)
  const action = requiredText(body.action, 'Review action', 20)
  if (!['accepted', 'rejected', 'cancelled'].includes(action)) throw new ApiError('invalid_document_request_action', 422, 'Choose accept, reject, or cancel.')
  const payload = await callRpc<Record<string, unknown>>(
    { serviceRoleKey: session.config.serviceRoleKey, url: session.config.url },
    'service_review_hr_document_request',
    { target_action: action, target_actor_id: session.context.employee_id, target_correlation_id: requestId, target_note: requiredText(body.note, 'Audit note', 2000), target_request_id: workflowId },
    session.config.serviceRoleKey,
  )
  return json({ ...payload, requestId })
}

async function handleCreateHrDocumentAssignment(request: Request, environment: Environment, requestId: string): Promise<Response> {
  if (request.method !== 'POST') return errorJson('method_not_allowed', requestId, 405)
  requireHrDocumentPipeline(environment)
  const session = await requireAuthenticatedSession(request, environment)
  requireDocumentStudioAccess(session.context)
  await requireRecentHrMfa(request, session)
  const body = await readJsonBody(request)
  const employeeId = requiredText(body.employeeId, 'Employee', 36)
  const documentId = requiredText(body.documentId, 'Document', 36)
  if (!validUuid(employeeId) || !validUuid(documentId)) throw new ApiError('invalid_document_assignment', 422, 'Choose a valid employee and document.')
  const requirementType = requiredText(body.requirementType, 'Required action', 40)
  if (!['acknowledgment', 'electronic_signature'].includes(requirementType)) throw new ApiError('invalid_document_requirement', 422, 'Choose acknowledgment or electronic signature.')
  const payload = await callRpc<Record<string, unknown>>(
    { serviceRoleKey: session.config.serviceRoleKey, url: session.config.url },
    'service_create_hr_document_assignment',
    {
      target_actor_id: session.context.employee_id,
      target_document_id: documentId,
      target_due_date: optionalIsoDate(body.dueDate, 'Due date'),
      target_employee_id: employeeId,
      target_request_id: requestId,
      target_requirement_type: requirementType,
      target_statement: requiredText(body.statement, 'Completion statement', 2000),
    },
    session.config.serviceRoleKey,
  )
  return json({ ...payload, requestId }, 201)
}

async function handleCancelHrDocumentAssignment(request: Request, environment: Environment, requestId: string, assignmentId: string): Promise<Response> {
  if (request.method !== 'POST') return errorJson('method_not_allowed', requestId, 405)
  requireHrDocumentPipeline(environment)
  if (!validUuid(assignmentId)) throw new ApiError('invalid_document_assignment', 422, 'The document assignment is invalid.')
  const session = await requireAuthenticatedSession(request, environment)
  requireDocumentStudioAccess(session.context)
  await requireRecentHrMfa(request, session)
  const body = await readJsonBody(request)
  const payload = await callRpc<Record<string, unknown>>(
    { serviceRoleKey: session.config.serviceRoleKey, url: session.config.url },
    'service_cancel_hr_document_assignment',
    { target_actor_id: session.context.employee_id, target_assignment_id: assignmentId, target_reason: requiredText(body.reason, 'Cancellation reason', 2000), target_request_id: requestId },
    session.config.serviceRoleKey,
  )
  return json({ ...payload, requestId })
}

async function handleMyHrDocumentAccessGrant(request: Request, environment: Environment, requestId: string, assignmentId: string): Promise<Response> {
  if (request.method !== 'POST') return errorJson('method_not_allowed', requestId, 405)
  requireHrDocumentPipeline(environment)
  if (!validUuid(assignmentId)) throw new ApiError('invalid_document_assignment', 422, 'The document assignment is invalid.')
  const session = await requireAuthenticatedSession(request, environment)
  const mfa = await requireRecentHrMfa(request, session)
  const body = await readJsonBody(request)
  const action = requiredText(body.action, 'Document action', 20)
  if (!['preview', 'view', 'download'].includes(action)) throw new ApiError('invalid_document_action', 422, 'Choose preview, view, or download.')
  const rawToken = generateOpaqueToken()
  const grant = await callRpc<HrDocumentAccessGrant>(
    { serviceRoleKey: session.config.serviceRoleKey, url: session.config.url },
    'service_issue_my_hr_document_access_grant',
    {
      target_action: action,
      target_actor_id: session.context.employee_id,
      target_assignment_id: assignmentId,
      target_mfa_method: mfa.method,
      target_mfa_verified_at: mfa.verifiedAt,
      target_reason: requiredText(body.reason, 'Access reason', 1000),
      target_request_id: requestId,
      target_token_hash: await sha256Hex(rawToken),
    },
    session.config.serviceRoleKey,
  )
  return json({ accessPath: `/api/v1/hr/documents/access/${rawToken}`, expiresAt: grant.expiresAt, requestId }, 201)
}

async function handleCompleteHrDocumentAssignment(request: Request, environment: Environment, requestId: string, assignmentId: string): Promise<Response> {
  if (request.method !== 'POST') return errorJson('method_not_allowed', requestId, 405)
  requireHrDocumentPipeline(environment)
  if (!validUuid(assignmentId)) throw new ApiError('invalid_document_assignment', 422, 'The document assignment is invalid.')
  const session = await requireAuthenticatedSession(request, environment)
  const mfa = await requireRecentHrMfa(request, session)
  const body = await readJsonBody(request)
  const action = requiredText(body.action, 'Completion action', 20)
  if (!['acknowledge', 'sign'].includes(action)) throw new ApiError('invalid_document_completion', 422, 'Choose acknowledge or sign.')
  const payload = await callRpc<Record<string, unknown>>(
    { serviceRoleKey: session.config.serviceRoleKey, url: session.config.url },
    'service_complete_hr_document_assignment',
    {
      target_action: action,
      target_actor_id: session.context.employee_id,
      target_assignment_id: assignmentId,
      target_confirmed: body.confirmed === true,
      target_legal_name: requiredText(body.legalName, 'Legal name', 200),
      target_mfa_method: mfa.method,
      target_mfa_verified_at: mfa.verifiedAt,
      target_request_id: requestId,
    },
    session.config.serviceRoleKey,
  )
  return json({ ...payload, requestId })
}

function boundedStudioPageSize(value: string | null): 5 | 10 | 20 {
  const parsed = Number.parseInt(value ?? '10', 10)
  return parsed === 5 || parsed === 20 ? parsed : 10
}

function optionalIsoTimestamp(value: unknown, field: string): string | null {
  if (value === null || value === undefined || value === '') return null
  const text = requiredText(value, field, 40)
  const date = new Date(text)
  if (Number.isNaN(date.getTime())) throw new ApiError('invalid_document_timestamp', 422, `${field} must be a valid date and time.`)
  return date.toISOString()
}

function optionalExactIsoTimestamp(value: unknown, field: string): string | null {
  if (value === null || value === undefined || value === '') return null
  const text = requiredText(value, field, 50)
  if (!isHrDocumentSourceVersionTimestamp(text)) {
    throw new ApiError('invalid_document_timestamp', 422, `${field} must be a valid date and time.`)
  }
  return text
}

function signatureAppearanceBytes(value: unknown): { bytes: Uint8Array, mimeType: 'image/png' | 'image/jpeg' } {
  if (typeof value !== 'string') throw new ApiError('signature_appearance_required', 422, 'Choose or create a signature appearance.')
  const match = value.match(/^data:(image\/(?:png|jpeg));base64,([A-Za-z0-9+/=]+)$/)
  if (!match) throw new ApiError('invalid_signature_appearance', 422, 'The signature appearance must be a PNG or JPEG image.')
  let bytes: Uint8Array
  try {
    const decoded = atob(match[2])
    bytes = Uint8Array.from(decoded, (character) => character.charCodeAt(0))
  } catch {
    throw new ApiError('invalid_signature_appearance', 422, 'The signature appearance could not be read.')
  }
  if (bytes.byteLength < 50 || bytes.byteLength > 1024 * 1024) {
    throw new ApiError('invalid_signature_appearance_size', 413, 'Signature appearances must be no larger than 1 MB.')
  }
  const isPng = bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47
  const isJpeg = bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[bytes.length - 2] === 0xff && bytes[bytes.length - 1] === 0xd9
  if ((!isPng && match[1] === 'image/png') || (!isJpeg && match[1] === 'image/jpeg')) {
    throw new ApiError('invalid_signature_appearance', 422, 'The signature appearance file signature is invalid.')
  }
  return { bytes, mimeType: match[1] as 'image/png' | 'image/jpeg' }
}

function safePdfText(value: unknown, maximum = 500): string {
  if (typeof value === 'string') return [...value].filter((character) => {
    const code = character.charCodeAt(0)
    return code === 9 || code === 10 || code === 13 || code >= 32
  }).join('').slice(0, maximum)
  if (value === null || value === undefined) return ''
  return JSON.stringify(value).slice(0, maximum)
}

function signatureTimestamp(value: unknown): string {
  if (typeof value !== 'string') return ''
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? '' : date.toISOString()
}

function drawWrappedAuditText(
  page: ReturnType<PDFDocument['addPage']>,
  font: Awaited<ReturnType<PDFDocument['embedFont']>>,
  text: string,
  x: number,
  y: number,
  maximumWidth: number,
  size = 9,
): number {
  const words = text.split(/\s+/).filter(Boolean)
  let line = ''
  let cursorY = y
  for (const word of words) {
    const candidate = line ? `${line} ${word}` : word
    if (font.widthOfTextAtSize(candidate, size) <= maximumWidth) {
      line = candidate
      continue
    }
    if (line) page.drawText(line, { color: rgb(0.16, 0.17, 0.18), font, size, x, y: cursorY })
    cursorY -= size + 4
    line = word
  }
  if (line) page.drawText(line, { color: rgb(0.16, 0.17, 0.18), font, size, x, y: cursorY })
  return cursorY - size - 4
}

export async function buildSignedPdf(
  config: { serviceRoleKey: string, url: string },
  payload: SignatureFinalizationPayload,
  sourceBytes: Uint8Array,
): Promise<Uint8Array> {
  if (payload.sourceMimeType !== 'application/pdf') throw new Error('Signature finalization requires a PDF source document.')
  const pdf = await PDFDocument.load(sourceBytes, { ignoreEncryption: false, updateMetadata: false })
  const font = await pdf.embedFont(StandardFonts.Helvetica)
  const boldFont = await pdf.embedFont(StandardFonts.HelveticaBold)
  const recipients = Array.isArray(payload.recipients) ? payload.recipients : []
  for (const recipient of recipients) {
    const fields = Array.isArray(recipient.fields) ? recipient.fields as Array<Record<string, unknown>> : []
    const signature = recipient.signature && typeof recipient.signature === 'object' ? recipient.signature as Record<string, unknown> : null
    let signatureImage: Awaited<ReturnType<PDFDocument['embedPng']>> | Awaited<ReturnType<PDFDocument['embedJpg']>> | null = null
    if (signature?.bucket && signature?.objectKey && signature?.checksum) {
      const stored = await fetchPrivateStorageObject(config, String(signature.bucket), String(signature.objectKey))
      if (!stored.ok) throw new Error('A recorded signature appearance is unavailable.')
      const bytes = new Uint8Array(await stored.arrayBuffer())
      if (await sha256BytesHex(bytes) !== signature.checksum) throw new Error('A recorded signature appearance failed its integrity check.')
      const isPng = bytes[0] === 0x89 && bytes[1] === 0x50
      signatureImage = isPng ? await pdf.embedPng(bytes) : await pdf.embedJpg(bytes)
    }
    let signaturePlaced = false
    for (const field of fields) {
      const pageNumber = Number(field.pageNumber)
      if (!Number.isInteger(pageNumber) || pageNumber < 1 || pageNumber > pdf.getPageCount()) throw new Error('A template field references an invalid PDF page.')
      const page = pdf.getPage(pageNumber - 1)
      const { width: pageWidth, height: pageHeight } = page.getSize()
      const x = Number(field.xRatio) * pageWidth
      const width = Number(field.widthRatio) * pageWidth
      const height = Number(field.heightRatio) * pageHeight
      const y = pageHeight - (Number(field.yRatio) * pageHeight) - height
      const fieldType = String(field.fieldType ?? '')
      if (fieldType === 'signature' || fieldType === 'initials') {
        if (signatureImage) {
          const scale = Math.min(width / signatureImage.width, height / signatureImage.height)
          page.drawImage(signatureImage, {
            height: signatureImage.height * scale,
            width: signatureImage.width * scale,
            x: x + Math.max(0, (width - signatureImage.width * scale) / 2),
            y: y + Math.max(0, (height - signatureImage.height * scale) / 2),
          })
          signaturePlaced = true
        }
        continue
      }
      const value = fieldType === 'signer_date'
        ? signatureTimestamp(recipient.actedAt).slice(0, 10)
        : safePdfText(field.valueText ?? field.valueJson)
      if (!value) continue
      const fontSize = Math.max(6, Math.min(11, height * 0.58))
      page.drawText(value, { color: rgb(0.08, 0.09, 0.1), font, maxWidth: Math.max(1, width), size: fontSize, x: x + 2, y: y + Math.max(1, (height - fontSize) / 2) })
    }
    // A template is intentionally optional. If the sender did not place a
    // signature field, retain the immutable source pages and append a visible
    // signature page instead of producing a final PDF with no visible mark.
    if (signatureImage && !signaturePlaced) {
      const page = pdf.addPage([612, 792])
      const gold = rgb(0.78, 0.54, 0.18)
      page.drawRectangle({ color: rgb(0.06, 0.07, 0.08), height: 92, width: 612, x: 0, y: 700 })
      page.drawText('SygShift Electronic Signature', { color: gold, font: boldFont, size: 20, x: 48, y: 742 })
      page.drawText('Signature completion page', { color: rgb(0.88, 0.88, 0.86), font, size: 10, x: 48, y: 720 })
      page.drawText(safePdfText(payload.documentTitle ?? 'Document', 120), { color: rgb(0.08, 0.09, 0.1), font: boldFont, maxWidth: 516, size: 15, x: 48, y: 652 })
      page.drawText('Electronic signature', { color: gold, font: boldFont, size: 10, x: 48, y: 604 })
      const signatureScale = Math.min(420 / signatureImage.width, 110 / signatureImage.height)
      page.drawImage(signatureImage, { height: signatureImage.height * signatureScale, width: signatureImage.width * signatureScale, x: 48, y: 472 })
      page.drawLine({ color: rgb(0.45, 0.45, 0.43), end: { x: 500, y: 466 }, start: { x: 48, y: 466 }, thickness: 0.8 })
      page.drawText(safePdfText(signature?.displayName ?? recipient.legalName ?? 'Signer', 120), { color: rgb(0.08, 0.09, 0.1), font: boldFont, size: 12, x: 48, y: 444 })
      page.drawText(`Action: ${safePdfText(recipient.requiredAction ?? 'signed', 40)}`, { color: rgb(0.25, 0.26, 0.27), font, size: 10, x: 48, y: 420 })
      page.drawText(`Completed: ${signatureTimestamp(recipient.actedAt)}`, { color: rgb(0.25, 0.26, 0.27), font, size: 10, x: 48, y: 402 })
      page.drawText(`Envelope: ${safePdfText(payload.envelopeId, 80)}`, { color: rgb(0.25, 0.26, 0.27), font, size: 9, x: 48, y: 370 })
      page.drawText(`Source checksum: ${safePdfText(payload.sourceChecksum ?? '', 80)}`, { color: rgb(0.25, 0.26, 0.27), font, size: 8, x: 48, y: 352 })
      drawWrappedAuditText(page, font, 'This page records the electronic signature applied through SygShift. The separate audit certificate contains the complete consent, authentication, integrity, and event evidence.', 48, 306, 516, 9)
    }
  }
  pdf.setProducer('SygShift Document Studio')
  pdf.setModificationDate(new Date())
  return pdf.save({ addDefaultPage: false, useObjectStreams: false })
}

async function buildSignatureAuditCertificate(
  payload: SignatureFinalizationPayload,
  finalChecksum: string,
  packageChecksum: string,
): Promise<Uint8Array> {
  const pdf = await PDFDocument.create()
  const regular = await pdf.embedFont(StandardFonts.Helvetica)
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold)
  const gold = rgb(0.78, 0.54, 0.18)
  const recipients = Array.isArray(payload.recipients) ? payload.recipients : []
  const events = Array.isArray(payload.events) ? payload.events : []
  let page = pdf.addPage([612, 792])
  let y = 744
  const nextPage = () => { page = pdf.addPage([612, 792]); y = 744 }
  const ensureSpace = (needed: number) => { if (y < 54 + needed) nextPage() }
  page.drawText('SygShift Signature Audit Certificate', { color: gold, font: bold, size: 18, x: 48, y })
  y -= 30
  page.drawText(safePdfText(payload.documentTitle, 180), { color: rgb(0.08, 0.09, 0.1), font: bold, size: 13, x: 48, y })
  y -= 24
  y = drawWrappedAuditText(page, regular, `Envelope: ${payload.envelopeId}`, 48, y, 516)
  y = drawWrappedAuditText(page, regular, `Source checksum: ${payload.sourceChecksum ?? ''}`, 48, y, 516)
  y = drawWrappedAuditText(page, regular, `Final PDF checksum: ${finalChecksum}`, 48, y, 516)
  y = drawWrappedAuditText(page, regular, `Evidence package checksum: ${packageChecksum}`, 48, y, 516)
  y -= 10
  page.drawText('Recipients and execution evidence', { color: gold, font: bold, size: 12, x: 48, y })
  y -= 22
  for (const recipient of recipients) {
    ensureSpace(110)
    page.drawText(safePdfText(recipient.legalName || recipient.role || 'Recipient', 180), { color: rgb(0.08, 0.09, 0.1), font: bold, size: 10, x: 48, y })
    y -= 15
    y = drawWrappedAuditText(page, regular, `Role: ${safePdfText(recipient.role)} · Action: ${safePdfText(recipient.requiredAction)} · Completed: ${signatureTimestamp(recipient.actedAt)}`, 60, y, 504)
    const authentication = recipient.authentication && typeof recipient.authentication === 'object' ? recipient.authentication as Record<string, unknown> : null
    if (authentication) y = drawWrappedAuditText(page, regular, `Authentication: ${safePdfText(authentication.method)} (${safePdfText(authentication.tier)}) · Verified: ${signatureTimestamp(authentication.verifiedAt)} · Request: ${safePdfText(authentication.requestId)}`, 60, y, 504)
    const consent = recipient.consent && typeof recipient.consent === 'object' ? recipient.consent as Record<string, unknown> : null
    if (consent) y = drawWrappedAuditText(page, regular, `Consent ${safePdfText(consent.version)} accepted ${signatureTimestamp(consent.acceptedAt)}: ${safePdfText(consent.text, 700)}`, 60, y, 504)
    y -= 8
  }
  ensureSpace(80)
  page.drawText('Event history', { color: gold, font: bold, size: 12, x: 48, y })
  y -= 22
  for (const event of events) {
    ensureSpace(36)
    y = drawWrappedAuditText(page, regular, `${signatureTimestamp(event.occurredAt)} · ${safePdfText(event.eventType)} · ${safePdfText(event.reason, 300)} · Request ${safePdfText(event.requestId)}`, 48, y, 516, 8)
  }
  pdf.setTitle(`Signature audit certificate - ${safePdfText(payload.documentTitle, 160)}`)
  pdf.setAuthor('SygShift Document Studio')
  pdf.setProducer('SygShift Document Studio')
  pdf.setCreationDate(new Date())
  return pdf.save({ addDefaultPage: false, useObjectStreams: false })
}

export async function finalizeSignatureEnvelope(
  config: { serviceRoleKey: string, url: string },
  envelopeId: string,
  requestId: string,
  rpc: RpcInvoker = callRpc,
  scheduledSignal?: AbortSignal,
): Promise<Record<string, unknown>> {
  const payload = await rpc<SignatureFinalizationPayload>(config, 'service_get_signature_finalization_payload', { target_envelope_id: envelopeId }, config.serviceRoleKey)
  if (payload.state === 'completed') return { envelopeId, finalVersionId: payload.finalVersionId, status: 'completed' }
  if (!payload.jobId || !payload.documentId || !payload.sourceBucket || !payload.sourceObjectKey || !payload.sourceChecksum) throw new Error('Signature finalization payload is incomplete.')
  let sourceBytes: Uint8Array
  try {
    const source = await fetchPrivateStorageObject(config, payload.sourceBucket, payload.sourceObjectKey, scheduledSignal)
    if (!source.ok) throw new Error('The immutable source document could not be loaded.')
    sourceBytes = new Uint8Array(await source.arrayBuffer())
    if (await sha256BytesHex(sourceBytes) !== payload.sourceChecksum) throw new Error('The immutable source document failed its integrity check.')
  } catch (error) {
    if (scheduledSignal?.aborted) {
      throw new ScheduledSupabaseUnavailableError(
        'signature_finalization_storage',
        504,
        'Scheduled signature storage work exceeded the invocation budget.',
      )
    }
    throw error
  }
  const finalBytes = await buildSignedPdf(config, payload, sourceBytes)
  const finalChecksum = await sha256BytesHex(finalBytes)
  const packageChecksum = await sha256Hex(`${payload.sourceChecksum}:${finalChecksum}:${payload.envelopeId}`)
  const auditBytes = await buildSignatureAuditCertificate(payload, finalChecksum, packageChecksum)
  const auditChecksum = await sha256BytesHex(auditBytes)
  const finalObjectKey = `${crypto.randomUUID()}/${crypto.randomUUID()}`
  const auditObjectKey = `${crypto.randomUUID()}/${crypto.randomUUID()}`
  const finalFilename = sanitizeHrDocumentFilename(`${payload.documentTitle ?? 'document'}-signed.pdf`)
  const auditFilename = sanitizeHrDocumentFilename(`${payload.documentTitle ?? 'document'}-audit-certificate.pdf`)
  let finalStored = false
  let auditStored = false
  let commitStarted = false
  try {
    await storePrivateStorageObject(config, payload.sourceBucket, finalObjectKey, finalBytes, 'application/pdf', scheduledSignal)
    finalStored = true
    await verifyPrivateStorageObjectChecksum(
      config,
      payload.sourceBucket,
      finalObjectKey,
      finalBytes.byteLength,
      finalChecksum,
      scheduledSignal,
    )
    await storePrivateStorageObject(config, payload.sourceBucket, auditObjectKey, auditBytes, 'application/pdf', scheduledSignal)
    auditStored = true
    await verifyPrivateStorageObjectChecksum(
      config,
      payload.sourceBucket,
      auditObjectKey,
      auditBytes.byteLength,
      auditChecksum,
      scheduledSignal,
    )
    commitStarted = true
    return await rpc<Record<string, unknown>>(config, 'service_commit_signature_finalization', {
      target_audit_bucket: payload.sourceBucket,
      target_audit_checksum: auditChecksum,
      target_audit_filename: auditFilename,
      target_audit_object_key: auditObjectKey,
      target_audit_size_bytes: auditBytes.byteLength,
      target_envelope_id: payload.envelopeId,
      target_final_bucket: payload.sourceBucket,
      target_final_checksum: finalChecksum,
      target_final_filename: finalFilename,
      target_final_object_key: finalObjectKey,
      target_final_size_bytes: finalBytes.byteLength,
      target_generated_by_service: 'sygshift-worker/pdf-lib',
      target_job_id: payload.jobId,
      target_package_checksum: packageChecksum,
      target_request_id: requestId,
    }, config.serviceRoleKey)
  } catch (error) {
    // A scheduled timeout or circuit failure during the commit RPC has an
    // ambiguous outcome: Postgres may have committed before the response was
    // lost. Never delete the immutable objects in that state. The next run
    // first re-reads the envelope and either observes completion or safely
    // retries reconciliation with the preserved evidence.
    if (commitStarted && isScheduledContainmentError(error)) throw error
    if (scheduledSignal?.aborted) {
      throw new ScheduledSupabaseUnavailableError(
        'signature_finalization_storage',
        504,
        'Scheduled signature storage work exceeded the invocation budget.',
      )
    }
    if (finalStored) await deletePrivateStorageObject(config, payload.sourceBucket, finalObjectKey).catch(() => undefined)
    if (auditStored) await deletePrivateStorageObject(config, payload.sourceBucket, auditObjectKey).catch(() => undefined)
    await rpc(config, 'service_fail_signature_finalization', {
      target_envelope_id: payload.envelopeId,
      target_error_code: error instanceof Error ? error.message.slice(0, 120) : 'finalization_failed',
      target_job_id: payload.jobId,
    }, config.serviceRoleKey).catch(() => undefined)
    throw error
  }
}

async function processSignatureFinalizationJobs(
  environment: Environment,
  limit = 2,
  rpc: RpcInvoker = callRpc,
  scheduledSignal?: AbortSignal,
): Promise<{
  completed: string[]
  enabled: boolean
  failed: Array<{ envelopeId: string, error: string }>
  processed: number
}> {
  if (!hrDocumentPipelineEnabled(environment)) return { completed: [], enabled: false, failed: [], processed: 0 }
  const config = configuredSupabase(environment)
  if (!config) throw new ApiError('server_not_configured', 503, 'The protected data service is not configured.')
  const jobs = await rpc<Array<{ envelopeId: string }>>(
    { serviceRoleKey: config.serviceRoleKey, url: config.url },
    'service_list_signature_finalization_jobs',
    { target_limit: Math.max(1, Math.min(limit, 5)) },
    config.serviceRoleKey,
  )
  if (!Array.isArray(jobs)) throw new Error('The signature finalization queue returned an invalid batch.')
  const completed: string[] = []
  const failed: Array<{ envelopeId: string, error: string }> = []
  for (const job of jobs) {
    if (!job || typeof job.envelopeId !== 'string' || !validUuid(job.envelopeId)) {
      failed.push({ envelopeId: '', error: 'The signature finalization queue returned an invalid job.' })
      continue
    }
    try {
      await finalizeSignatureEnvelope(
        config,
        job.envelopeId,
        `scheduled-signature-finalization:${crypto.randomUUID()}`,
        rpc,
        scheduledSignal,
      )
      completed.push(job.envelopeId)
    } catch (error) {
      if (isScheduledContainmentError(error)) throw error
      failed.push({ envelopeId: job.envelopeId, error: error instanceof Error ? error.message.slice(0, 240) : 'Signature finalization failed.' })
    }
  }
  return { completed, enabled: true, failed, processed: jobs.length }
}

async function handleDocumentStudioWorkspace(request: Request, environment: Environment, requestId: string): Promise<Response> {
  if (request.method !== 'GET') return errorJson('method_not_allowed', requestId, 405)
  const session = await requireAuthenticatedSession(request, environment)
  requireDocumentStudioAccess(session.context)
  await requireRecentHrMfa(request, session)
  const url = new URL(request.url)
  const search = url.searchParams.get('search')?.trim() ?? ''
  if (search.length > 120) throw new ApiError('invalid_document_search', 422, 'Document search is limited to 120 characters.')
  const status = url.searchParams.get('status')?.trim() ?? ''
  if (status.length > 40) throw new ApiError('invalid_document_status', 422, 'The document status filter is invalid.')
  const offset = Math.max(0, Number.parseInt(url.searchParams.get('offset') ?? '0', 10) || 0)
  const payload = await callRpc<DocumentStudioWorkspacePayload>(
    { serviceRoleKey: session.config.serviceRoleKey, url: session.config.url },
    'service_get_document_studio_workspace',
    { target_actor_id: session.context.employee_id, target_offset: offset, target_page_size: boundedStudioPageSize(url.searchParams.get('pageSize')), target_search: search || null, target_status: status || null },
    session.config.serviceRoleKey,
  )
  const policies = payload.permissions?.canRequestSignatures === true
    ? await callRpc<unknown[]>(
      { serviceRoleKey: session.config.serviceRoleKey, url: session.config.url },
      'service_get_signature_policy_options',
      { target_actor_id: session.context.employee_id },
      session.config.serviceRoleKey,
    )
    : payload.policies
  return json({ ...payload, policies, requestId })
}

async function handleMySignatureWorkspace(request: Request, environment: Environment, requestId: string): Promise<Response> {
  if (request.method !== 'GET') return errorJson('method_not_allowed', requestId, 405)
  const session = await requireAuthenticatedSession(request, environment)
  await requireRecentHrMfa(request, session)
  const payload = await callRpc<Record<string, unknown>>(
    { serviceRoleKey: session.config.serviceRoleKey, url: session.config.url },
    'service_get_my_signature_workspace',
    { target_actor_id: session.context.employee_id },
    session.config.serviceRoleKey,
  )
  return json({ ...payload, requestId })
}

async function handleMyDocumentActionCount(request: Request, environment: Environment, requestId: string): Promise<Response> {
  if (request.method !== 'GET') return errorJson('method_not_allowed', requestId, 405)
  const session = await requireAuthenticatedSession(request, environment)
  const payload = await callRpc<Record<string, unknown>>(
    { serviceRoleKey: session.config.serviceRoleKey, url: session.config.url },
    'service_get_my_document_action_count',
    { target_actor_id: session.context.employee_id },
    session.config.serviceRoleKey,
  )
  return json({ ...payload, requestId })
}

async function handleMySignatureAdoption(request: Request, environment: Environment, requestId: string): Promise<Response> {
  if (request.method !== 'POST') return errorJson('method_not_allowed', requestId, 405)
  requireHrDocumentPipeline(environment)
  const session = await requireAuthenticatedSession(request, environment)
  const mfa = await requireRecentHrMfa(request, session)
  const config = { serviceRoleKey: session.config.serviceRoleKey, url: session.config.url }
  const target = await callRpc<{ bucket: string, objectKey: string, checksum: string, method: string, displayName: string }>(config, 'service_get_my_signature_adoption_access', {
    target_actor_id: session.context.employee_id,
    target_mfa_method: mfa.method,
    target_mfa_verified_at: mfa.verifiedAt,
    target_request_id: requestId,
  }, config.serviceRoleKey)
  const stored = await fetchPrivateStorageObject(config, target.bucket, target.objectKey)
  if (!stored.ok) throw new ApiError('saved_signature_unavailable', 502, 'The saved signature appearance could not be loaded.')
  const bytes = new Uint8Array(await stored.arrayBuffer())
  if (bytes.byteLength === 0 || bytes.byteLength > 1024 * 1024 || await sha256BytesHex(bytes) !== target.checksum) {
    throw new ApiError('saved_signature_integrity_failed', 409, 'The saved signature appearance failed its integrity check.')
  }
  const contentType = stored.headers.get('content-type')?.split(';')[0]?.trim().toLowerCase()
  if (contentType !== 'image/png' && contentType !== 'image/jpeg') throw new ApiError('saved_signature_type_invalid', 409, 'The saved signature appearance has an invalid file type.')
  return new Response(bytes, { headers: { 'cache-control':'private, no-store, max-age=0', 'content-type':contentType, pragma:'no-cache' }, status:200 })
}

async function handleMySignatureAccess(request: Request, environment: Environment, requestId: string, recipientId: string): Promise<Response> {
  if (request.method !== 'POST') return errorJson('method_not_allowed', requestId, 405)
  requireHrDocumentPipeline(environment)
  if (!validUuid(recipientId)) throw new ApiError('invalid_signature_recipient', 422, 'The assigned document action is invalid.')
  const session = await requireAuthenticatedSession(request, environment)
  const mfa = await requireRecentHrMfa(request, session)
  const body = await readJsonBody(request)
  const action = requiredText(body.action, 'Document action', 20)
  if (!['preview','view','download'].includes(action)) throw new ApiError('invalid_document_action', 422, 'Choose preview, view, or download.')
  const rawToken = generateOpaqueToken()
  const grant = await callRpc<HrDocumentAccessGrant>(
    { serviceRoleKey: session.config.serviceRoleKey, url: session.config.url },
    'service_issue_my_signature_document_access_grant',
    { target_action: action, target_actor_id: session.context.employee_id, target_mfa_method: mfa.method, target_mfa_verified_at: mfa.verifiedAt, target_reason: requiredText(body.reason,'Access reason',1000), target_recipient_id: recipientId, target_request_id: requestId, target_token_hash: await sha256Hex(rawToken) },
    session.config.serviceRoleKey,
  )
  return json({ accessPath: `/api/v1/hr/documents/access/${rawToken}`, expiresAt: grant.expiresAt, requestId }, 201)
}

async function handleMySignatureAction(request: Request, environment: Environment, requestId: string, recipientId: string): Promise<Response> {
  if (request.method !== 'POST') return errorJson('method_not_allowed', requestId, 405)
  requireHrDocumentPipeline(environment)
  if (!validUuid(recipientId)) throw new ApiError('invalid_signature_recipient', 422, 'The assigned document action is invalid.')
  const session = await requireAuthenticatedSession(request, environment)
  const mfa = await requireRecentHrMfa(request, session)
  const body = await readJsonBody(request)
  const action = requiredText(body.action, 'Document action', 30)
  if (!['fill','review','acknowledge','approve','certify','initial','sign','countersign','witness','decline','request_correction'].includes(action)) throw new ApiError('invalid_signature_action', 422, 'Choose an available document action.')
  const needsAppearance = ['initial','sign','countersign','witness'].includes(action)
  const config = { serviceRoleKey: session.config.serviceRoleKey, url: session.config.url }
  let appearance: { bucket: string, objectKey: string, checksum: string } | null = null
  let appearanceMayBeReferenced = false
  if (needsAppearance) {
    const parsed = signatureAppearanceBytes(body.appearanceDataUrl)
    const objectKey = `${session.context.employee_id}/${crypto.randomUUID()}`
    await storePrivateStorageObject(config, 'signature-appearances', objectKey, parsed.bytes, parsed.mimeType)
    appearance = { bucket: 'signature-appearances', objectKey, checksum: await sha256BytesHex(parsed.bytes) }
  }
  try {
    const claims = accessTokenClaims(session.token)
    const args = {
      target_action: action,
      target_actor_id: session.context.employee_id,
      target_appearance_bucket: appearance?.bucket ?? null,
      target_appearance_checksum: appearance?.checksum ?? null,
      target_appearance_object_key: appearance?.objectKey ?? null,
      target_consent_shown_at: optionalIsoTimestamp(body.consentShownAt, 'Consent review time'),
      target_consent_version: optionalText(body.consentVersion, 'Consent version', 80),
      target_display_name: optionalText(body.displayName, 'Signature name', 200),
      target_field_values: body.fieldValues && typeof body.fieldValues === 'object' && !Array.isArray(body.fieldValues) ? body.fieldValues : {},
      target_mfa_method: mfa.method,
      target_mfa_verified_at: mfa.verifiedAt,
      target_reason: optionalText(body.reason, 'Reason', 2000),
      target_recipient_id: recipientId,
      target_request_id: requestId,
      target_save_adoption: body.saveAdoption === true,
      target_session_reference_hash: claims?.session_id ? await sha256Hex(claims.session_id) : null,
      target_signature_method: needsAppearance ? requiredText(body.signatureMethod, 'Signature method', 20) : null,
      target_signature_style: needsAppearance ? optionalText(body.signatureStyle, 'Signature style', 40) : null,
    }
    // A lost RPC response can follow a successful commit. Only a definite
    // rejection or a matching already-completed receipt proves this upload unused.
    appearanceMayBeReferenced = true
    const result = await callRpc<SignatureActionResult>(config, 'service_record_signature_action', args, session.config.serviceRoleKey)
      .catch((error: unknown) => {
        if (error instanceof SupabaseRequestError && error.status < 500 &&
          ['23514', '42501', 'P0002', '22023'].includes(error.code ?? '')) appearanceMayBeReferenced = false
        throw error
      })
    if (result?.recipientId !== recipientId || !validUuid(result.envelopeId)
      || typeof result.finalizationRequired !== 'boolean'
      || (result.idempotent === true ? result.eventId !== undefined : !validUuid(result.eventId ?? ''))
      || result.finalizationRequired !== (result.status === 'finalizing')) {
      throw new ApiError('signature_receipt_unconfirmed', 502, 'Check your assigned documents before trying again.')
    }
    if (result.idempotent === true) appearanceMayBeReferenced = false
    const finalization = result.finalizationRequired ? await finalizeSignatureEnvelope(config, result.envelopeId, requestId) : null
    return json({ ...result, finalization, requestId })
  } finally {
    if (appearance && !appearanceMayBeReferenced) await deletePrivateStorageObject(config, appearance.bucket, appearance.objectKey).catch(() => undefined)
  }
}

async function handleSignatureAuditCertificate(request: Request, environment: Environment, requestId: string, envelopeId: string): Promise<Response> {
  if (request.method !== 'POST') return errorJson('method_not_allowed', requestId, 405)
  requireHrDocumentPipeline(environment)
  if (!validUuid(envelopeId)) throw new ApiError('invalid_signature_envelope', 422, 'The signature envelope is invalid.')
  const session = await requireAuthenticatedSession(request, environment)
  const mfa = await requireRecentHrMfa(request, session)
  const body = await readJsonBody(request)
  const config = { serviceRoleKey: session.config.serviceRoleKey, url: session.config.url }
  const target = await callRpc<SignatureCertificateAccess>(config, 'service_get_signature_audit_certificate_access', {
    target_actor_id: session.context.employee_id,
    target_envelope_id: envelopeId,
    target_mfa_method: mfa.method,
    target_mfa_verified_at: mfa.verifiedAt,
    target_reason: requiredText(body.reason, 'Access reason', 1000),
    target_request_id: requestId,
  }, session.config.serviceRoleKey)
  const stored = await fetchPrivateStorageObject(config, target.bucket, target.objectKey)
  if (!stored.ok || !stored.body) throw new ApiError('signature_certificate_unavailable', 502, 'The signature audit certificate could not be loaded.')
  const bytes = new Uint8Array(await stored.arrayBuffer())
  if (!bytes.byteLength || await sha256BytesHex(bytes) !== target.checksum) {
    throw new ApiError('signature_certificate_integrity_failed', 502, 'The signature audit certificate could not be verified.')
  }
  const headers = new Headers({ 'cache-control':'private, no-store, max-age=0', 'content-disposition':`attachment; filename="${sanitizeHrDocumentFilename(target.filename).replaceAll('"','_')}"`, 'content-type':'application/pdf', pragma:'no-cache' })
  return new Response(bytes,{ headers,status:200 })
}

async function handleDocumentStudioMutation(request: Request, environment: Environment, requestId: string, operation: string, resourceId?: string): Promise<Response> {
  if (request.method !== 'POST') return errorJson('method_not_allowed', requestId, 405)
  const session = await requireAuthenticatedSession(request, environment)
  requireDocumentStudioAccess(session.context)
  const mfa = await requireRecentHrMfa(request, session)
  const body = await readJsonBody(request)
  const config = { serviceRoleKey: session.config.serviceRoleKey, url: session.config.url }
  let rpc = ''
  let args: Record<string, unknown> = { target_actor_id: session.context.employee_id, target_mfa_method: mfa.method, target_mfa_verified_at: mfa.verifiedAt, target_request_id: requestId }
  if (operation === 'policy') {
    rpc='service_create_document_policy'; args={ ...args,target_configuration:body }
  } else if (operation === 'template') {
    rpc='service_create_document_template'; args={ ...args,target_category:requiredText(body.category,'Category',100),target_change_reason:requiredText(body.changeReason,'Change reason',1000),target_description:optionalText(body.description,'Description',2000),target_document_id:requiredText(body.documentId,'Source document',36),target_name:requiredText(body.name,'Template name',180),target_policy_id:requiredText(body.policyId,'Document policy',36),target_template_code:requiredText(body.templateCode,'Template code',80) }
  } else if (operation === 'template_field' && resourceId) {
    rpc='service_add_document_template_field'; args={ target_actor_id:session.context.employee_id,target_field:body,target_mfa_method:mfa.method,target_mfa_verified_at:mfa.verifiedAt,target_template_version_id:resourceId }
  } else if (operation === 'template_publish' && resourceId) {
    rpc='service_publish_document_template'; args={ target_actor_id:session.context.employee_id,target_mfa_method:mfa.method,target_mfa_verified_at:mfa.verifiedAt,target_template_id:resourceId }
  } else if (operation === 'envelope') {
    const documentId=requiredText(body.documentId,'Document',36); const policyId=requiredText(body.policyId,'Policy',36); const idempotency=requiredText(body.idempotencyKey,'Request ID',36)
    if(!validUuid(documentId)||!validUuid(policyId)||!validUuid(idempotency)) throw new ApiError('invalid_signature_envelope',422,'Choose a valid document, policy, and request ID.')
    rpc='service_create_signature_envelope'; args={ ...args,target_document_id:documentId,target_expires_at:optionalIsoTimestamp(body.expiresAt,'Expiration'),target_idempotency_key:idempotency,target_message:optionalText(body.message,'Message',2000),target_policy_id:policyId,target_recipients:Array.isArray(body.recipients)?body.recipients:[],target_template_version_id:typeof body.templateVersionId==='string'&&validUuid(body.templateVersionId)?body.templateVersionId:null,target_title:requiredText(body.title,'Envelope title',180) }
  } else if (operation === 'envelope_send' && resourceId) {
    rpc='service_send_signature_envelope'; args={ ...args,target_envelope_id:resourceId }
  } else if (operation === 'envelope_void' && resourceId) {
    rpc='service_void_signature_envelope'; args={ ...args,target_envelope_id:resourceId,target_reason:requiredText(body.reason,'Void reason',2000) }
  } else if (operation === 'link' && resourceId) {
    const entityId=requiredText(body.entityId,'Record',36); if(!validUuid(entityId)) throw new ApiError('invalid_document_link',422,'Choose a valid record.')
    rpc='service_link_document_record'; args={ ...args,target_document_id:resourceId,target_entity_id:entityId,target_entity_type:requiredText(body.entityType,'Record type',40),target_primary:body.primary===true,target_relationship_type:requiredText(body.relationshipType,'Relationship',40) }
  } else throw new ApiError('document_operation_not_found',404,'The Document Studio operation was not found.')
  const result=await callRpc<Record<string,unknown>>(config,rpc,args,session.config.serviceRoleKey)
  return json({ ...result,requestId },201)
}

function disabledHrAutomationWorkspace(requestId: string): Record<string, unknown> {
  return {
    enabled: false,
    pageSize: 10,
    offset: 0,
    definitions: [],
    instances: [],
    tasks: [],
    deadLetters: [],
    counts: { definitions: 0, activeInstances: 0, openTasks: 0, deadLetters: 0 },
    requestId,
  }
}

function boundedWorkspacePage(url: URL): { offset: number; pageSize: 5 | 10 | 20 } {
  const requestedPageSize = Number.parseInt(url.searchParams.get('pageSize') ?? '10', 10)
  const requestedOffset = Number.parseInt(url.searchParams.get('offset') ?? '0', 10)
  return {
    pageSize: ([5, 10, 20].includes(requestedPageSize) ? requestedPageSize : 10) as 5 | 10 | 20,
    offset: Number.isFinite(requestedOffset) ? Math.max(0, Math.min(requestedOffset, 10_000)) : 0,
  }
}

function requireAnySessionPermission(context: SessionContext, permissions: readonly string[]): void {
  if (!permissions.some((permission) => context.permissions?.includes(permission) === true)) {
    throw new ApiError('permission_required', 403, 'The required permission is missing.')
  }
}

function disabledRecruitingWorkspace(requestId: string): Record<string, unknown> {
  return {
    enabled: false,
    pageSize: 10,
    offset: 0,
    requisitions: [],
    applications: [],
    counts: { openRequisitions: 0, activeCandidates: 0, pendingInterviews: 0, pendingOffers: 0 },
    requestId,
  }
}

async function handleHrMfaWindowApi(
  request: Request,
  environment: Environment,
  requestId: string,
): Promise<Response> {
  if (request.method !== 'GET') return errorJson('method_not_allowed', requestId, 405)
  const session = await requireRecentHrSession(request, environment)
  return json({
    expiresAt: new Date(Date.parse(session.mfa.verifiedAt) + recentHrMfaSeconds * 1000).toISOString(),
    method: session.mfa.method,
    requestId,
    verifiedAt: session.mfa.verifiedAt,
  })
}

async function handleHrRecruitingApi(
  request: Request,
  environment: Environment,
  requestId: string,
): Promise<Response> {
  const url = new URL(request.url)
  const session = await requireRecentHrSession(request, environment)

  if (url.pathname === '/api/v1/hr/recruiting/workspace') {
    if (request.method !== 'GET') return errorJson('method_not_allowed', requestId, 405)
    requireSessionPermission(session.context, 'hr.recruiting.view')
    if (!hrRecruitingEnabled(environment)) return json(disabledRecruitingWorkspace(requestId))
    const { offset, pageSize } = boundedWorkspacePage(url)
    const payload = await callRpc<Record<string, unknown>>(
      { serviceRoleKey: session.config.serviceRoleKey, url: session.config.url },
      'service_get_hr_recruiting_workspace',
      { target_actor_id: session.context.employee_id, target_offset: offset, target_page_size: pageSize },
      session.config.serviceRoleKey,
    )
    return json({ ...payload, requestId })
  }

  if (url.pathname === '/api/v1/hr/recruiting/actions') {
    if (request.method !== 'POST') return errorJson('method_not_allowed', requestId, 405)
    requireHrRecruitingRelease(environment)
    requireAnySessionPermission(session.context, ['hr.recruiting.manage', 'hr.recruiting.approve'])
    const body = await readJsonBody(request)
    const action = requiredText(body.action, 'Recruiting action', 80)
    const allowedActions = new Set([
      'create_requisition', 'submit_requisition', 'approve_requisition', 'create_application',
      'move_application', 'schedule_interview', 'assign_interview_panelist', 'submit_scorecard',
      'prepare_offer', 'submit_offer', 'approve_offer', 'mark_offer_sent', 'record_offer_decision',
      'dispose_application',
    ])
    if (!allowedActions.has(action)) throw new ApiError('invalid_recruiting_action', 422, 'Choose a supported recruiting action.')
    const payload = body.payload && typeof body.payload === 'object' && !Array.isArray(body.payload)
      ? body.payload as Record<string, unknown>
      : {}
    const result = await callRpc<Record<string, unknown>>(
      { serviceRoleKey: session.config.serviceRoleKey, url: session.config.url },
      'service_hr_recruiting_action',
      {
        target_action: action,
        target_actor_id: session.context.employee_id,
        target_payload: payload,
        target_reason: requiredText(body.reason, 'Audit reason', 1000),
      },
      session.config.serviceRoleKey,
    )
    return json({ ...result, requestId })
  }

  if (url.pathname === '/api/v1/hr/recruiting/conversions') {
    if (request.method !== 'POST') return errorJson('method_not_allowed', requestId, 405)
    requireHrRecruitingRelease(environment)
    requireSessionPermission(session.context, 'hr.recruiting.manage')
    const body = await readJsonBody(request)
    const applicationId = requiredText(body.applicationId, 'Application', 36)
    if (!validUuid(applicationId)) throw new ApiError('invalid_application', 422, 'The application is invalid.')
    const role = requiredWorkforceRole(body.role)
    const employmentType = requiredText(body.employmentType, 'Employment type', 20)
    requireWorkforceRoleAssignment(session.context, role)
    if (!['hourly', 'salary', 'flex'].includes(employmentType)) {
      throw new ApiError('invalid_employment_type', 422, 'Choose hourly, salary, or flex employment.')
    }
    const employeeTimeZone = requiredText(body.timeZone, 'Employee time zone', 64)
    if (!['America/New_York', 'America/Chicago', 'America/Denver', 'America/Phoenix', 'America/Los_Angeles'].includes(employeeTimeZone)) {
      throw new ApiError('invalid_employee_time_zone', 422, 'Choose Eastern, Central, Mountain, Arizona, or Pacific Time.')
    }
    const result = await callRpc<Record<string, unknown>>(
      { serviceRoleKey: session.config.serviceRoleKey, url: session.config.url },
      'service_request_candidate_conversion',
      {
        target_actor_id: session.context.employee_id,
        target_application_id: applicationId,
        target_employment_type: employmentType,
        target_job_title: requiredText(body.jobTitle, 'Job title', 160),
        target_reason: requiredText(body.reason, 'Audit reason', 1000),
        target_role: role,
        target_start_date: requiredText(body.startDate, 'Start date', 10),
        target_time_zone: employeeTimeZone,
      },
      session.config.serviceRoleKey,
    )
    return json({ ...result, requestId })
  }

  const conversionRequestId = url.pathname.match(/^\/api\/v1\/hr\/recruiting\/conversions\/([0-9a-f-]{36})\/review$/i)?.[1]
  if (conversionRequestId) {
    if (request.method !== 'POST') return errorJson('method_not_allowed', requestId, 405)
    requireHrRecruitingRelease(environment)
    requireSessionPermission(session.context, 'hr.recruiting.approve')
    if (!validUuid(conversionRequestId)) throw new ApiError('invalid_conversion_request', 422, 'The conversion request is invalid.')
    const body = await readJsonBody(request)
    const decision = requiredText(body.decision, 'Decision', 20)
    if (!['approve', 'reject', 'cancel'].includes(decision)) throw new ApiError('invalid_conversion_decision', 422, 'Choose approve, reject, or cancel.')
    const result = await callRpc<Record<string, unknown>>(
      { serviceRoleKey: session.config.serviceRoleKey, url: session.config.url },
      'service_review_candidate_conversion',
      {
        target_actor_id: session.context.employee_id,
        target_decision: decision,
        target_reason: requiredText(body.reason, 'Audit reason', 1000),
        target_request_id: conversionRequestId,
      },
      session.config.serviceRoleKey,
    )
    return json({ ...result, requestId })
  }

  return errorJson('not_found', requestId, 404)
}

function disabledOnboardingWorkspace(requestId: string): Record<string, unknown> {
  return {
    enabled: false,
    pageSize: 10,
    offset: 0,
    cases: [],
    templates: [],
    counts: { activeCases: 0, readyCases: 0, overdueTasks: 0 },
    requestId,
  }
}

async function handleHrOnboardingApi(
  request: Request,
  environment: Environment,
  requestId: string,
): Promise<Response> {
  const url = new URL(request.url)
  const session = await requireRecentHrSession(request, environment)

  if (url.pathname === '/api/v1/hr/onboarding/prehires') {
    if (request.method !== 'POST') return errorJson('method_not_allowed', requestId, 405)
    requireHrOnboardingRelease(environment)
    requireSessionPermission(session.context, 'hr.onboarding.manage')
    const body = await readJsonBody(request)
    const payload = body.payload && typeof body.payload === 'object' && !Array.isArray(body.payload)
      ? body.payload as Record<string, unknown>
      : {}
    const role = requiredWorkforceRole(payload.role ?? 'guard')
    requireWorkforceRoleAssignment(session.context, role)
    payload.role = role
    const employeeTimeZone = requiredText(payload.timeZone, 'Employee time zone', 64)
    if (!['America/New_York', 'America/Chicago', 'America/Denver', 'America/Phoenix', 'America/Los_Angeles'].includes(employeeTimeZone)) {
      throw new ApiError('invalid_employee_time_zone', 422, 'Choose Eastern, Central, Mountain, Arizona, or Pacific Time.')
    }
    payload.timeZone = employeeTimeZone
    const result = await callRpc<Record<string, unknown>>(
      { serviceRoleKey: session.config.serviceRoleKey, url: session.config.url },
      'service_hr_onboarding_create_prehire',
      {
        target_actor_id: session.context.employee_id,
        target_payload: payload,
        target_reason: requiredText(body.reason, 'Audit reason', 1000),
      },
      session.config.serviceRoleKey,
    )
    return json({ ...result, requestId }, 201)
  }

  if (url.pathname === '/api/v1/hr/onboarding/options') {
    if (request.method !== 'GET') return errorJson('method_not_allowed', requestId, 405)
    requireHrOnboardingRelease(environment)
    requireSessionPermission(session.context, 'hr.onboarding.manage')
    const search = (url.searchParams.get('search') ?? '').trim()
    if (search.length > 120) throw new ApiError('invalid_onboarding_search', 422, 'Search must be 120 characters or fewer.')
    const rawLimit = Number(url.searchParams.get('limit') ?? 25)
    const limit = Number.isInteger(rawLimit) ? Math.min(Math.max(rawLimit, 1), 50) : 25
    const result = await callRpc<Record<string, unknown>>(
      { serviceRoleKey: session.config.serviceRoleKey, url: session.config.url },
      'service_get_hr_onboarding_options',
      { target_actor_id: session.context.employee_id, target_search: search, target_limit: limit },
      session.config.serviceRoleKey,
    )
    return json({ ...result, requestId })
  }

  if (url.pathname === '/api/v1/hr/onboarding/existing') {
    if (request.method !== 'POST') return errorJson('method_not_allowed', requestId, 405)
    requireHrOnboardingRelease(environment)
    requireSessionPermission(session.context, 'hr.onboarding.manage')
    const body = await readJsonBody(request)
    const employeeId = requiredText(body.employeeId, 'Employee', 36)
    if (!validUuid(employeeId)) throw new ApiError('invalid_onboarding_employee', 422, 'Choose a valid employee.')
    const payload = body.payload && typeof body.payload === 'object' && !Array.isArray(body.payload)
      ? body.payload as Record<string, unknown>
      : {}
    const result = await callRpc<Record<string, unknown>>(
      { serviceRoleKey: session.config.serviceRoleKey, url: session.config.url },
      'service_hr_onboarding_launch_existing',
      {
        target_actor_id: session.context.employee_id,
        target_employee_id: employeeId,
        target_payload: payload,
        target_reason: requiredText(body.reason, 'Audit reason', 1000),
      },
      session.config.serviceRoleKey,
    )
    return json({ ...result, requestId }, 201)
  }

  if (url.pathname === '/api/v1/hr/onboarding/workspace') {
    if (request.method !== 'GET') return errorJson('method_not_allowed', requestId, 405)
    requireSessionPermission(session.context, 'hr.onboarding.view')
    if (!hrOnboardingEnabled(environment)) return json(disabledOnboardingWorkspace(requestId))
    const { offset, pageSize } = boundedWorkspacePage(url)
    const payload = await callRpc<Record<string, unknown>>(
      { serviceRoleKey: session.config.serviceRoleKey, url: session.config.url },
      'service_get_hr_onboarding_workspace',
      { target_actor_id: session.context.employee_id, target_offset: offset, target_page_size: pageSize },
      session.config.serviceRoleKey,
    )
    return json({ ...payload, requestId })
  }

  const caseId = url.pathname.match(/^\/api\/v1\/hr\/onboarding\/cases\/([0-9a-f-]{36})$/i)?.[1]
  if (caseId) {
    if (request.method !== 'GET') return errorJson('method_not_allowed', requestId, 405)
    requireSessionPermission(session.context, 'hr.onboarding.view')
    requireHrOnboardingRelease(environment)
    if (!validUuid(caseId)) throw new ApiError('invalid_onboarding_case', 422, 'The onboarding case is invalid.')
    const payload = await callRpc<Record<string, unknown>>(
      { serviceRoleKey: session.config.serviceRoleKey, url: session.config.url },
      'service_get_hr_onboarding_case',
      { target_actor_id: session.context.employee_id, target_case_id: caseId },
      session.config.serviceRoleKey,
    )
    return json({ ...payload, requestId })
  }

  const welcomeCaseId = url.pathname.match(/^\/api\/v1\/hr\/onboarding\/cases\/([0-9a-f-]{36})\/welcome-package$/i)?.[1]
  if (welcomeCaseId) {
    if (request.method !== 'POST') return errorJson('method_not_allowed', requestId, 405)
    requireHrOnboardingRelease(environment)
    requireSessionPermission(session.context, 'hr.onboarding.manage')
    const body = await readJsonBody(request)
    const reason = requiredText(body.reason, 'Audit reason', 1000)
    const target = await callRpc<LoginEmailTarget>(
      { serviceRoleKey: session.config.serviceRoleKey, url: session.config.url },
      'service_get_hr_onboarding_welcome_target',
      { target_actor_id: session.context.employee_id, target_case_id: welcomeCaseId },
      session.config.serviceRoleKey,
    )
    requireApprovedEmployeeEmail(environment, target)

    const delivery = { welcome: target.welcomeEmailStatus ?? 'not_sent', accountSetup: target.accountSetupStatus ?? 'not_sent' }
    if (delivery.welcome !== 'sent') {
      try {
        await sendWelcomeEmail(environment, target)
        await recordOnboardingDelivery(session.config, session.context.employee_id, welcomeCaseId, 'welcome', 'sent', null, reason)
        delivery.welcome = 'sent'
      } catch (error) {
        await recordOnboardingDelivery(session.config, session.context.employee_id, welcomeCaseId, 'welcome', 'failed', error instanceof Error ? error.message : 'Email delivery failed.', reason)
        throw error
      }
    }

    if (delivery.accountSetup !== 'sent') {
      try {
        const usersByEmail = new Map<string, AuthUser>()
        for (const user of await listAuthUsers(session.config)) {
          if (user.email) usersByEmail.set(user.email.toLowerCase(), user)
        }
        const result = await provisionOne(session.config, target, generateTemporaryPassword(), usersByEmail)
        await sendLoginInstructions(environment, target, result.password)
        await recordOnboardingDelivery(session.config, session.context.employee_id, welcomeCaseId, 'account_setup', 'sent', null, reason)
        delivery.accountSetup = 'sent'
      } catch (error) {
        await recordOnboardingDelivery(session.config, session.context.employee_id, welcomeCaseId, 'account_setup', 'failed', error instanceof Error ? error.message : 'Account setup failed.', reason)
        throw error
      }
    }
    return json({ caseId: welcomeCaseId, delivery, requestId })
  }

  if (url.pathname === '/api/v1/hr/onboarding/actions') {
    if (request.method !== 'POST') return errorJson('method_not_allowed', requestId, 405)
    requireHrOnboardingRelease(environment)
    requireAnySessionPermission(session.context, ['hr.onboarding.manage', 'hr.onboarding.approve'])
    const body = await readJsonBody(request)
    const action = requiredText(body.action, 'Onboarding action', 80)
    const allowedActions = new Set([
      'create_template', 'add_template_step', 'add_step_dependency', 'activate_template',
      'launch_case', 'start_task', 'complete_task', 'waive_task', 'finalize_case', 'cancel_case',
    ])
    if (!allowedActions.has(action)) throw new ApiError('invalid_onboarding_action', 422, 'Choose a supported onboarding action.')
    const payload = body.payload && typeof body.payload === 'object' && !Array.isArray(body.payload)
      ? body.payload as Record<string, unknown>
      : {}
    const result = await callRpc<Record<string, unknown>>(
      { serviceRoleKey: session.config.serviceRoleKey, url: session.config.url },
      'service_hr_onboarding_action',
      {
        target_action: action,
        target_actor_id: session.context.employee_id,
        target_payload: payload,
        target_reason: requiredText(body.reason, 'Audit reason', 1000),
      },
      session.config.serviceRoleKey,
    )
    return json({ ...result, requestId })
  }

  return errorJson('not_found', requestId, 404)
}

async function handleUserAccountActivityReportApi(
  request: Request,
  environment: Environment,
  requestId: string,
): Promise<Response> {
  if (request.method !== 'GET') return errorJson('method_not_allowed', requestId, 405)
  const url = new URL(request.url)
  if (url.pathname !== '/api/v1/reports/user-account-activity') return errorJson('not_found', requestId, 404)
  const session = await requireRecentHrSession(request, environment)
  requireSessionPermission(session.context, 'reports.account_activity.view')

  const search = (url.searchParams.get('search') ?? '').trim()
  if (search.length > 120) throw new ApiError('invalid_account_activity_search', 422, 'Search must be 120 characters or fewer.')
  const employmentStatus = url.searchParams.get('employmentStatus') ?? ''
  const accountStatus = url.searchParams.get('accountStatus') ?? ''
  const loginStatus = url.searchParams.get('loginStatus') ?? ''
  const mfaStatus = url.searchParams.get('mfaStatus') ?? ''
  const role = (url.searchParams.get('role') ?? '').trim()
  const source = url.searchParams.get('source') ?? ''
  const allowedEmploymentStatuses = new Set(['', 'onboarding', 'active', 'leave', 'inactive', 'separated'])
  const allowedAccountStatuses = new Set(['', 'not_created', 'active', 'disabled', 'setup_incomplete'])
  const allowedLoginStatuses = new Set(['', 'never_signed_in', 'recent', 'stale'])
  const allowedMfaStatuses = new Set(['', 'required_missing', 'enrolled', 'not_required'])
  const allowedSources = new Set(['', 'native', 'platform', 'sygsphere'])
  if (!allowedEmploymentStatuses.has(employmentStatus) || !allowedAccountStatuses.has(accountStatus)
    || !allowedLoginStatuses.has(loginStatus) || !allowedMfaStatuses.has(mfaStatus)
    || !allowedSources.has(source) || role.length > 80) {
    throw new ApiError('invalid_account_activity_filters', 422, 'Choose supported account activity filters.')
  }
  const staleDaysValue = Number(url.searchParams.get('staleDays') ?? 30)
  const staleDays = [7, 30, 60, 90].includes(staleDaysValue) ? staleDaysValue : 30
  const pageSizeValue = Number(url.searchParams.get('pageSize') ?? 25)
  const pageSize = [10, 25, 50].includes(pageSizeValue) ? pageSizeValue : 25
  const offsetValue = Number(url.searchParams.get('offset') ?? 0)
  const offset = Number.isInteger(offsetValue) ? Math.max(offsetValue, 0) : 0
  const exportRequested = url.searchParams.get('export') === 'true'
  if (exportRequested) requireSessionPermission(session.context, 'reports.account_activity.export')

  const payload = await callRpc<Record<string, unknown>>(
    { serviceRoleKey: session.config.serviceRoleKey, url: session.config.url },
    'service_get_user_account_activity_report',
    {
      target_actor_id: session.context.employee_id,
      target_search: search,
      target_employment_status: employmentStatus,
      target_account_status: accountStatus,
      target_login_status: loginStatus,
      target_mfa_status: mfaStatus,
      target_role: role,
      target_source: source,
      target_stale_days: staleDays,
      target_page_size: pageSize,
      target_offset: offset,
      target_export: exportRequested,
      target_mfa_method: session.mfa.method,
      target_mfa_verified_at: session.mfa.verifiedAt,
      target_request_id: requestId,
    },
    session.config.serviceRoleKey,
  )
  if (exportRequested) return json({ ...payload, requestId })

  // Read only filter metadata after the report's Worker and database authorization
  // checks. The access-control center requires unrelated role-admin permissions.
  const roleOptions: Array<{ value: string; label: string; baseRole: string | null }> = []
  const seenRoleValues = new Set<string>()
  const rolePageSize = 100
  for (let roleOffset = 0; ; roleOffset += rolePageSize) {
    const parameters = new URLSearchParams({
      select: 'name,base_app_role,system_role',
      active: 'eq.true',
      order: 'system_role.desc,name.asc,id.asc',
      limit: String(rolePageSize),
      offset: String(roleOffset),
    })
    const roles = await supabaseJson<Array<{ name: string; base_app_role: string | null; system_role: boolean }>>(
      `${session.config.url}/rest/v1/access_roles?${parameters}`,
      { headers: { apikey: session.config.serviceRoleKey, authorization: `Bearer ${session.config.serviceRoleKey}` } },
    )
    for (const accessRole of roles) {
      // The report RPC projects both primary and additional memberships as exact
      // access-role names. Filtering by that name therefore includes both paths.
      const value = accessRole.name.trim()
      const dedupeKey = value.toLowerCase()
      if (seenRoleValues.has(dedupeKey)) continue
      seenRoleValues.add(dedupeKey)
      roleOptions.push({
        value,
        label: value,
        baseRole: accessRole.system_role ? accessRole.base_app_role : null,
      })
    }
    if (roles.length < rolePageSize) break
  }
  return json({ ...payload, roleOptions, requestId })
}

function disabledHrLeaveWorkspace(requestId: string): Record<string, unknown> {
  return {
    enabled: false,
    pageSize: 10,
    offset: 0,
    counts: { openCases: 0, approvedCases: 0, activePolicies: 0 },
    items: [],
    policies: [],
    requestId,
  }
}

function disabledHrBenefitsWorkspace(requestId: string): Record<string, unknown> {
  return {
    enabled: false,
    pageSize: 10,
    offset: 0,
    counts: { activePlans: 0, openWindows: 0, pendingEnrollments: 0 },
    items: [],
    windows: [],
    requestId,
  }
}

function disabledHrCompensationWorkspace(requestId: string): Record<string, unknown> {
  return {
    enabled: false,
    pageSize: 10,
    offset: 0,
    counts: { activeComponents: 0, pendingProposals: 0, activeRecords: 0 },
    items: [],
    components: [],
    requestId,
  }
}

async function handleHrLeaveApi(
  request: Request,
  environment: Environment,
  requestId: string,
): Promise<Response> {
  const url = new URL(request.url)
  const session = await requireRecentHrSession(request, environment)
  if (url.pathname !== '/api/v1/hr/leave/workspace') return errorJson('not_found', requestId, 404)
  if (request.method !== 'GET') return errorJson('method_not_allowed', requestId, 405)
  requireSessionPermission(session.context, 'hr.leave.view')
  if (!hrLeaveEnabled(environment)) return json(disabledHrLeaveWorkspace(requestId))
  const { offset, pageSize } = boundedWorkspacePage(url)
  const payload = await callRpc<Record<string, unknown>>(
    { serviceRoleKey: session.config.serviceRoleKey, url: session.config.url },
    'service_get_hr_leave_workspace',
    { target_actor_id: session.context.employee_id, target_offset: offset, target_page_size: pageSize },
    session.config.serviceRoleKey,
  )
  return json({ ...payload, requestId })
}

async function handleHrBenefitsApi(
  request: Request,
  environment: Environment,
  requestId: string,
): Promise<Response> {
  const url = new URL(request.url)
  const session = await requireRecentHrSession(request, environment)
  if (url.pathname !== '/api/v1/hr/benefits/workspace') return errorJson('not_found', requestId, 404)
  if (request.method !== 'GET') return errorJson('method_not_allowed', requestId, 405)
  requireSessionPermission(session.context, 'hr.benefits.view')
  if (!hrBenefitsEnabled(environment)) return json(disabledHrBenefitsWorkspace(requestId))
  const { offset, pageSize } = boundedWorkspacePage(url)
  const payload = await callRpc<Record<string, unknown>>(
    { serviceRoleKey: session.config.serviceRoleKey, url: session.config.url },
    'service_get_hr_benefits_workspace',
    { target_actor_id: session.context.employee_id, target_offset: offset, target_page_size: pageSize },
    session.config.serviceRoleKey,
  )
  return json({ ...payload, requestId })
}

async function handleHrCompensationApi(
  request: Request,
  environment: Environment,
  requestId: string,
): Promise<Response> {
  const url = new URL(request.url)
  const session = await requireRecentHrSession(request, environment)
  const employeeMatch = /^\/api\/v1\/hr\/compensation\/employees\/([0-9a-f-]{36})$/i.exec(url.pathname)
  const proposalMatch = /^\/api\/v1\/hr\/compensation\/employees\/([0-9a-f-]{36})\/pay-rate-proposals$/i.exec(url.pathname)
  const decisionMatch = /^\/api\/v1\/hr\/compensation\/pay-rate-proposals\/([0-9a-f-]{36})\/decision$/i.exec(url.pathname)

  if (url.pathname === '/api/v1/hr/compensation/workspace') {
    if (request.method !== 'GET') return errorJson('method_not_allowed', requestId, 405)
    requireSessionPermission(session.context, 'hr.compensation.view')
    if (!hrCompensationEnabled(environment)) return json(disabledHrCompensationWorkspace(requestId))
    const mfa = session.mfa
    const { offset, pageSize } = boundedWorkspacePage(url)
    const payload = await callRpc<Record<string, unknown>>(
      { serviceRoleKey: session.config.serviceRoleKey, url: session.config.url },
      'service_get_hr_compensation_workspace',
      {
        target_actor_id: session.context.employee_id,
        target_mfa_method: mfa.method,
        target_mfa_verified_at: mfa.verifiedAt,
        target_offset: offset,
        target_page_size: pageSize,
      },
      session.config.serviceRoleKey,
    )
    return json({ ...payload, requestId })
  }

  if (!hrCompensationEnabled(environment)) {
    throw new ApiError('hr_compensation_unavailable', 503, 'Protected compensation has not been released.')
  }
  const mfa = session.mfa
  const serviceConfig = { serviceRoleKey: session.config.serviceRoleKey, url: session.config.url }

  if (employeeMatch) {
    if (request.method !== 'GET') return errorJson('method_not_allowed', requestId, 405)
    const employeeId = employeeMatch[1]
    if (!validUuid(employeeId)) throw new ApiError('invalid_employee_id', 422, 'The employee is invalid.')
    requireSessionPermission(session.context, 'hr.compensation.view')
    const payload = await callRpc<Record<string, unknown>>(
      serviceConfig,
      'service_get_hr_employee_compensation',
      {
        target_actor_id: session.context.employee_id,
        target_employee_id: employeeId,
        target_limit: 10,
        target_mfa_method: mfa.method,
        target_mfa_verified_at: mfa.verifiedAt,
      },
      session.config.serviceRoleKey,
    )
    return json({ ...payload, requestId })
  }

  if (proposalMatch) {
    if (request.method !== 'POST') return errorJson('method_not_allowed', requestId, 405)
    const employeeId = proposalMatch[1]
    if (!validUuid(employeeId)) throw new ApiError('invalid_employee_id', 422, 'The employee is invalid.')
    requireSessionPermission(session.context, 'hr.compensation.manage')
    const body = await readJsonBody(request)
    const amountCents = typeof body.amountCents === 'number' ? body.amountCents : Number.NaN
    if (!Number.isSafeInteger(amountCents) || amountCents < 0 || amountCents > 100_000_000_000) {
      throw new ApiError('invalid_pay_rate', 422, 'Enter a valid pay rate.')
    }
    const payFrequency = requiredText(body.payFrequency, 'Pay frequency', 20).toLowerCase()
    if (!['hourly', 'weekly', 'biweekly', 'semimonthly', 'monthly', 'annual'].includes(payFrequency)) {
      throw new ApiError('invalid_pay_frequency', 422, 'Choose a supported pay frequency.')
    }
    const effectiveFrom = optionalIsoDate(body.effectiveFrom, 'Effective date')
    if (!effectiveFrom) throw new ApiError('invalid_effective_date', 422, 'An effective date is required.')
    const reason = requiredText(body.reason, 'Reason', 1000)
    const payload = await callRpc<Record<string, unknown>>(
      serviceConfig,
      'service_propose_hr_employee_pay_rate',
      {
        target_actor_id: session.context.employee_id,
        target_amount_cents: amountCents,
        target_effective_from: effectiveFrom,
        target_employee_id: employeeId,
        target_mfa_method: mfa.method,
        target_mfa_verified_at: mfa.verifiedAt,
        target_pay_frequency: payFrequency,
        target_reason: reason,
      },
      session.config.serviceRoleKey,
    )
    return json({ ...payload, requestId }, 201)
  }

  if (decisionMatch) {
    if (request.method !== 'POST') return errorJson('method_not_allowed', requestId, 405)
    const proposalId = decisionMatch[1]
    if (!validUuid(proposalId)) throw new ApiError('invalid_pay_rate_proposal', 422, 'The pay-rate proposal is invalid.')
    requireSessionPermission(session.context, 'hr.compensation.approve')
    const body = await readJsonBody(request)
    const decision = requiredText(body.decision, 'Decision', 20).toLowerCase()
    if (!['approved', 'rejected'].includes(decision)) {
      throw new ApiError('invalid_pay_rate_decision', 422, 'Choose Approve or Reject.')
    }
    const reason = requiredText(body.reason, 'Review reason', 1000)
    const payload = await callRpc<Record<string, unknown>>(
      serviceConfig,
      'service_review_hr_employee_pay_rate',
      {
        target_actor_id: session.context.employee_id,
        target_decision: decision,
        target_mfa_method: mfa.method,
        target_mfa_verified_at: mfa.verifiedAt,
        target_proposal_id: proposalId,
        target_reason: reason,
      },
      session.config.serviceRoleKey,
    )
    return json({ ...payload, requestId })
  }

  return errorJson('not_found', requestId, 404)
}

function disabledHrStage8Workspace(module: HrStage8Module, requestId: string): Record<string, unknown> {
  return {
    enabled: false,
    module,
    pageSize: 10,
    offset: 0,
    counts: { primary: 0, secondary: 0, tertiary: 0 },
    items: [],
    requestId,
  }
}

const hrOperationalActionPermissions: Record<string, string> = {
  'leave.create_case': 'hr.leave.manage',
  'leave.decide_case': 'hr.leave.approve',
  'benefits.create_plan': 'hr.benefits.manage',
  'benefits.activate_plan': 'hr.benefits.approve',
  'talent.create_goal': 'hr.talent.manage',
  'talent.update_goal': 'hr.talent.manage',
  'learning.create_item': 'hr.learning.manage',
  'learning.assign_item': 'hr.learning.manage',
  'cases.create_case': 'hr.cases.manage',
  'cases.add_note': 'hr.cases.manage',
  'cases.close_case': 'hr.cases.manage',
  'safety.create_case': 'hr.safety.manage',
  'assets.create_asset': 'hr.assets.manage',
  'assets.assign_asset': 'hr.assets.manage',
  'offboarding.create_case': 'hr.offboarding.manage',
  'offboarding.review_case': 'hr.offboarding.approve',
  'self_service.submit_request': 'hr.self_service.view',
  'self_service.review_request': 'hr.self_service.manage',
  'reporting.create_definition': 'hr.reporting.manage',
}

async function handleHrOperationalAction(request: Request, environment: Environment, requestId: string): Promise<Response> {
  const session = await requireRecentHrSession(request, environment)
  if (request.method === 'GET') {
    const module = requiredText(new URL(request.url).searchParams.get('module'), 'HR module', 40).toLowerCase()
    requireSessionPermission(session.context, 'hr.people.view')
    const result = await callRpc<Record<string, unknown>>(
      { serviceRoleKey: session.config.serviceRoleKey, url: session.config.url },
      'service_get_hr_operational_options',
      { target_actor_id: session.context.employee_id, target_module: module },
      session.config.serviceRoleKey,
    )
    return json({ ...result, requestId })
  }
  if (request.method !== 'POST') return errorJson('method_not_allowed', requestId, 405)
  const body = await readJsonBody(request)
  const module = requiredText(body.module, 'HR module', 40).toLowerCase()
  const action = requiredText(body.action, 'HR action', 80).toLowerCase()
  const permission = hrOperationalActionPermissions[`${module}.${action}`]
  if (!permission) throw new ApiError('unsupported_hr_action', 422, 'That HR action is not supported.')
  requireSessionPermission(session.context, permission)

  const enabled = module === 'leave' ? hrLeaveEnabled(environment)
    : module === 'benefits' ? hrBenefitsEnabled(environment)
      : module === 'talent' || module === 'learning' || module === 'cases' || module === 'safety' || module === 'assets'
        ? hrStage8Enabled(environment, module as HrStage8Module)
        : module === 'offboarding' || module === 'self_service' || module === 'reporting'
          ? hrStage9Enabled(environment, module as HrStage9Module)
          : false
  if (!enabled) throw new ApiError('hr_module_unavailable', 503, 'This HR workspace has not been released.')

  const mfa = session.mfa
  const payload = body.payload && typeof body.payload === 'object' && !Array.isArray(body.payload) ? body.payload : {}
  const reason = requiredText(body.reason, 'Business reason', 4000)
  const result = await callRpc<Record<string, unknown>>(
    { serviceRoleKey: session.config.serviceRoleKey, url: session.config.url },
    'service_hr_operational_action',
    {
      target_action: action,
      target_actor_id: session.context.employee_id,
      target_mfa_method: mfa.method,
      target_mfa_verified_at: mfa.verifiedAt,
      target_module: module,
      target_payload: payload,
      target_reason: reason,
    },
    session.config.serviceRoleKey,
  )
  return json({ ...result, requestId }, 201)
}

async function handleHrStage8Api(
  request: Request,
  environment: Environment,
  requestId: string,
): Promise<Response> {
  const url = new URL(request.url)
  const correctiveActionMatch = url.pathname.match(/^\/api\/v1\/hr\/cases\/corrective-actions\/([0-9a-f-]{36})\/(review|deliver|close)$/i)

  if (url.pathname === '/api/v1/hr/cases/corrective-actions' || correctiveActionMatch) {
    const session = await requireRecentHrSession(request, environment)
    const serviceConfig = { serviceRoleKey: session.config.serviceRoleKey, url: session.config.url }

    if (url.pathname === '/api/v1/hr/cases/corrective-actions' && request.method === 'GET') {
      requireSessionPermission(session.context, 'hr.cases.view')
      if (!hrStage8Enabled(environment, 'cases')) throw new ApiError('hr_cases_unavailable', 503, 'Employee Cases has not been released.')
      const { offset, pageSize } = boundedWorkspacePage(url)
      const payload = await callRpc<Record<string, unknown>>(
        serviceConfig,
        'service_get_guided_corrective_actions',
        {
          target_actor_id: session.context.employee_id,
          target_mfa_method: session.mfa.method,
          target_mfa_verified_at: session.mfa.verifiedAt,
          target_offset: offset,
          target_page_size: pageSize,
        },
        session.config.serviceRoleKey,
      )
      return json({ ...payload, requestId })
    }

    requireSessionPermission(session.context, 'hr.cases.manage')
    if (!hrStage8Enabled(environment, 'cases')) throw new ApiError('hr_cases_unavailable', 503, 'Employee Cases has not been released.')

    if (url.pathname === '/api/v1/hr/cases/corrective-actions' && request.method === 'POST') {
      const body = await readJsonBody(request)
      const payload = await callRpc<Record<string, unknown>>(
        serviceConfig,
        'service_create_guided_corrective_action',
        {
          target_actor_id: session.context.employee_id,
          target_mfa_method: session.mfa.method,
          target_mfa_verified_at: session.mfa.verifiedAt,
          target_payload: body,
        },
        session.config.serviceRoleKey,
      )
      return json({ ...payload, requestId }, 201)
    }

    if (correctiveActionMatch && request.method === 'POST') {
      const body = await readJsonBody(request)
      const actionId = correctiveActionMatch[1]
      const action = correctiveActionMatch[2]
      const reason = requiredText(body.reason, action === 'review' ? 'Review reason' : action === 'deliver' ? 'Delivery note' : 'Closure reason', 4000)
      const rpcName = action === 'review'
        ? 'service_review_guided_corrective_action'
        : action === 'deliver'
          ? 'service_deliver_guided_corrective_action'
          : 'service_close_guided_corrective_action'
      const rpcPayload: Record<string, unknown> = {
        target_actor_id: session.context.employee_id,
        target_corrective_action_id: actionId,
        target_mfa_method: session.mfa.method,
        target_mfa_verified_at: session.mfa.verifiedAt,
        target_reason: reason,
      }
      if (action === 'review') {
        const decision = requiredText(body.decision, 'Decision', 20).toLowerCase()
        if (!['approved', 'canceled'].includes(decision)) throw new ApiError('invalid_corrective_action_decision', 422, 'Choose Approve or Return / cancel.')
        rpcPayload.target_decision = decision
      }
      const payload = await callRpc<Record<string, unknown>>(serviceConfig, rpcName, rpcPayload, session.config.serviceRoleKey)
      return json({ ...payload, requestId })
    }

    return errorJson('method_not_allowed', requestId, 405)
  }

  const match = url.pathname.match(/^\/api\/v1\/hr\/(talent|learning|cases|safety|assets)\/workspace$/)
  if (!match) return errorJson('not_found', requestId, 404)
  if (request.method !== 'GET') return errorJson('method_not_allowed', requestId, 405)
  const module = match[1] as HrStage8Module
  const session = await requireRecentHrSession(request, environment)
  requireSessionPermission(session.context, hrStage8Permissions[module])
  if (!hrStage8Enabled(environment, module)) return json(disabledHrStage8Workspace(module, requestId))
  const mfa = session.mfa
  const { offset, pageSize } = boundedWorkspacePage(url)
  const payload = await callRpc<Record<string, unknown>>(
    { serviceRoleKey: session.config.serviceRoleKey, url: session.config.url },
    'service_get_hr_stage8_workspace',
    {
      target_actor_id: session.context.employee_id,
      target_mfa_method: mfa.method,
      target_mfa_verified_at: mfa.verifiedAt,
      target_module: module,
      target_offset: offset,
      target_page_size: pageSize,
    },
    session.config.serviceRoleKey,
  )
  return json({ ...payload, requestId })
}

function disabledHrStage9Workspace(module: HrStage9Module, requestId: string): Record<string, unknown> {
  return {
    enabled: false,
    module,
    pageSize: 10,
    offset: 0,
    counts: { primary: 0, secondary: 0, tertiary: 0 },
    items: [],
    requestId,
  }
}

async function handleHrStage9Api(
  request: Request,
  environment: Environment,
  requestId: string,
): Promise<Response> {
  const url = new URL(request.url)
  const session = await requireRecentHrSession(request, environment)
  const serviceConfig = { serviceRoleKey: session.config.serviceRoleKey, url: session.config.url }
  const caseMatch = url.pathname.match(/^\/api\/v1\/hr\/offboarding\/cases\/([0-9a-f-]{36})$/i)
  const reviewMatch = url.pathname.match(/^\/api\/v1\/hr\/offboarding\/cases\/([0-9a-f-]{36})\/review$/i)
  const cancelMatch = url.pathname.match(/^\/api\/v1\/hr\/offboarding\/cases\/([0-9a-f-]{36})\/cancel$/i)
  const executeMatch = url.pathname.match(/^\/api\/v1\/hr\/offboarding\/cases\/([0-9a-f-]{36})\/execute$/i)
  const taskMatch = url.pathname.match(/^\/api\/v1\/hr\/offboarding\/tasks\/([0-9a-f-]{36})$/i)

  if (url.pathname === '/api/v1/hr/offboarding/options') {
    if (request.method !== 'GET') return errorJson('method_not_allowed', requestId, 405)
    requireSessionPermission(session.context, 'hr.offboarding.view')
    if (!hrStage9Enabled(environment, 'offboarding')) return json({ enabled: false, employees: [], owners: [], requestId })
    const result = await callRpc<Record<string, unknown>>(
      serviceConfig,
      'service_get_hr_offboarding_options',
      { target_actor_id: session.context.employee_id },
      session.config.serviceRoleKey,
    )
    return json({ enabled: true, ...result, requestId })
  }

  if (url.pathname === '/api/v1/hr/offboarding/cases') {
    if (request.method !== 'POST') return errorJson('method_not_allowed', requestId, 405)
    requireSessionPermission(session.context, 'hr.offboarding.manage')
    if (!hrStage9Enabled(environment, 'offboarding')) throw new ApiError('hr_offboarding_unavailable', 503, 'Employee Lifecycle has not been released.')
    const body = await readJsonBody(request)
    const employeeId = requiredText(body.employeeId, 'Employee', 36)
    if (!validUuid(employeeId)) throw new ApiError('invalid_employee_id', 422, 'Choose a valid employee.')
    const lifecycleType = requiredText(body.lifecycleType, 'Lifecycle type', 40).toLowerCase()
    if (!['voluntary_resignation', 'involuntary_termination', 'job_abandonment', 'end_of_assignment', 'rehire'].includes(lifecycleType)) {
      throw new ApiError('invalid_lifecycle_type', 422, 'Choose a supported employee lifecycle type.')
    }
    const effectiveOn = optionalIsoDate(body.effectiveOn, 'Effective date')
    if (!effectiveOn) throw new ApiError('invalid_effective_date', 422, 'Choose the effective date.')
    const reason = requiredText(body.reason, 'Business reason', 4000)
    const result = await callRpc<Record<string, unknown>>(
      serviceConfig,
      'service_create_hr_lifecycle_case',
      {
        target_actor_id: session.context.employee_id,
        target_effective_on: effectiveOn,
        target_employee_id: employeeId,
        target_lifecycle_type: lifecycleType,
        target_mfa_method: session.mfa.method,
        target_mfa_verified_at: session.mfa.verifiedAt,
        target_reason: reason,
      },
      session.config.serviceRoleKey,
    )
    return json({ ...result, requestId }, 201)
  }

  if (caseMatch) {
    if (request.method !== 'GET') return errorJson('method_not_allowed', requestId, 405)
    requireSessionPermission(session.context, 'hr.offboarding.view')
    if (!hrStage9Enabled(environment, 'offboarding')) throw new ApiError('hr_offboarding_unavailable', 503, 'Employee Lifecycle has not been released.')
    const result = await callRpc<Record<string, unknown>>(
      serviceConfig,
      'service_get_hr_lifecycle_case',
      {
        target_actor_id: session.context.employee_id,
        target_case_id: caseMatch[1],
        target_mfa_method: session.mfa.method,
        target_mfa_verified_at: session.mfa.verifiedAt,
      },
      session.config.serviceRoleKey,
    )
    return json({ ...result, requestId })
  }

  if (reviewMatch) {
    if (request.method !== 'POST') return errorJson('method_not_allowed', requestId, 405)
    requireSessionPermission(session.context, 'hr.offboarding.approve')
    const body = await readJsonBody(request)
    const decision = requiredText(body.decision, 'Decision', 20).toLowerCase()
    if (!['approved', 'denied'].includes(decision)) throw new ApiError('invalid_lifecycle_decision', 422, 'Choose Approve or Deny.')
    const result = await callRpc<Record<string, unknown>>(
      serviceConfig,
      'service_review_hr_lifecycle_case',
      {
        target_actor_id: session.context.employee_id,
        target_case_id: reviewMatch[1],
        target_decision: decision,
        target_mfa_method: session.mfa.method,
        target_mfa_verified_at: session.mfa.verifiedAt,
        target_reason: requiredText(body.reason, 'Decision reason', 4000),
      },
      session.config.serviceRoleKey,
    )
    return json({ ...result, requestId })
  }

  if (taskMatch) {
    if (request.method !== 'POST') return errorJson('method_not_allowed', requestId, 405)
    requireSessionPermission(session.context, 'hr.offboarding.manage')
    const body = await readJsonBody(request)
    const status = requiredText(body.status, 'Checklist status', 20).toLowerCase()
    if (!['ready', 'in_progress', 'blocked', 'completed', 'waived'].includes(status)) throw new ApiError('invalid_checklist_status', 422, 'Choose a supported checklist status.')
    const assignedTo = optionalText(body.assignedTo, 'Checklist owner', 36)
    if (assignedTo && !validUuid(assignedTo)) throw new ApiError('invalid_checklist_owner', 422, 'Choose a valid checklist owner.')
    const result = await callRpc<Record<string, unknown>>(
      serviceConfig,
      'service_update_hr_lifecycle_task',
      {
        target_actor_id: session.context.employee_id,
        target_assigned_to: assignedTo,
        target_due_on: optionalIsoDate(body.dueOn, 'Due date'),
        target_mfa_method: session.mfa.method,
        target_mfa_verified_at: session.mfa.verifiedAt,
        target_note: optionalText(body.note, 'Evidence or waiver reason', 4000),
        target_status: status,
        target_task_id: taskMatch[1],
      },
      session.config.serviceRoleKey,
    )
    return json({ ...result, requestId })
  }

  if (cancelMatch) {
    if (request.method !== 'POST') return errorJson('method_not_allowed', requestId, 405)
    requireSessionPermission(session.context, 'hr.offboarding.manage')
    const body = await readJsonBody(request)
    const result = await callRpc<Record<string, unknown>>(
      serviceConfig,
      'service_cancel_hr_lifecycle_case',
      {
        target_actor_id: session.context.employee_id,
        target_case_id: cancelMatch[1],
        target_mfa_method: session.mfa.method,
        target_mfa_verified_at: session.mfa.verifiedAt,
        target_reason: requiredText(body.reason, 'Cancellation reason', 4000),
      },
      session.config.serviceRoleKey,
    )
    return json({ ...result, requestId })
  }

  if (executeMatch) {
    if (request.method !== 'POST') return errorJson('method_not_allowed', requestId, 405)
    requireSessionPermission(session.context, 'hr.offboarding.approve')
    requireSessionPermission(session.context, 'hr.people.manage')
    const body = await readJsonBody(request)
    const result = await callRpc<Record<string, unknown>>(
      serviceConfig,
      'service_execute_hr_lifecycle_case',
      {
        target_actor_id: session.context.employee_id,
        target_case_id: executeMatch[1],
        target_confirmation_username: requiredText(body.confirmationUsername, 'Employee username', 80),
        target_mfa_method: session.mfa.method,
        target_mfa_verified_at: session.mfa.verifiedAt,
        target_reason: requiredText(body.reason, 'Final execution reason', 1000),
      },
      session.config.serviceRoleKey,
    )
    return json({ ...result, requestId })
  }

  const match = url.pathname.match(/^\/api\/v1\/hr\/(offboarding|self-service|reporting)\/workspace$/)
  if (!match) return errorJson('not_found', requestId, 404)
  if (request.method !== 'GET') return errorJson('method_not_allowed', requestId, 405)
  const module = match[1] === 'self-service' ? 'self_service' : match[1] as HrStage9Module
  requireSessionPermission(session.context, hrStage9Permissions[module])
  if (!hrStage9Enabled(environment, module)) return json(disabledHrStage9Workspace(module, requestId))
  const mfa = session.mfa
  const { offset, pageSize } = boundedWorkspacePage(url)
  const payload = await callRpc<Record<string, unknown>>(
    { serviceRoleKey: session.config.serviceRoleKey, url: session.config.url },
    module === 'offboarding' ? 'service_get_hr_offboarding_workspace' : 'service_get_hr_stage9_workspace',
    module === 'offboarding' ? {
      target_actor_id: session.context.employee_id,
      target_mfa_method: mfa.method,
      target_mfa_verified_at: mfa.verifiedAt,
      target_offset: offset,
      target_page_size: pageSize,
    } : {
      target_actor_id: session.context.employee_id,
      target_mfa_method: mfa.method,
      target_mfa_verified_at: mfa.verifiedAt,
      target_module: module,
      target_offset: offset,
      target_page_size: pageSize,
    },
    session.config.serviceRoleKey,
  )
  return json({ ...payload, requestId })
}

function disabledHrStage10Workspace(requestId: string): Record<string, unknown> {
  return {
    enabled: false,
    authority: 'SygShift Payroll remains authoritative.',
    contract: null,
    gates: {
      integration: { enabled: false, updatedAt: null },
      webhooks: { enabled: false, updatedAt: null },
      cutover: { enabled: false, updatedAt: null },
    },
    counts: {
      pendingProposals: 0,
      pendingApprovals: 0,
      reconciliationRuns: 0,
      differences: 0,
    },
    items: [],
    pageSize: 10,
    offset: 0,
    requestId,
  }
}

async function handleHrStage10Api(
  request: Request,
  environment: Environment,
  requestId: string,
): Promise<Response> {
  const url = new URL(request.url)
  if (url.pathname !== '/api/v1/hr/payroll-integration/workspace') return errorJson('not_found', requestId, 404)
  if (request.method !== 'GET') return errorJson('method_not_allowed', requestId, 405)

  const session = await requireRecentHrSession(request, environment)
  requireSessionPermission(session.context, 'hr.payroll_integration.view')
  if (!hrStage10IntegrationEnabled(environment)) return json(disabledHrStage10Workspace(requestId))

  const mfa = session.mfa
  const { offset, pageSize } = boundedWorkspacePage(url)
  const payload = await callRpc<Record<string, unknown>>(
    { serviceRoleKey: session.config.serviceRoleKey, url: session.config.url },
    'service_get_hr_stage10_workspace',
    {
      target_actor_id: session.context.employee_id,
      target_mfa_method: mfa.method,
      target_mfa_verified_at: mfa.verifiedAt,
      target_offset: offset,
      target_page_size: pageSize,
    },
    session.config.serviceRoleKey,
  )
  return json({ ...payload, requestId })
}

async function handleHrAutomationApi(
  request: Request,
  environment: Environment,
  requestId: string,
): Promise<Response> {
  const url = new URL(request.url)

  if (url.pathname === '/api/v1/hr/automation/mine') {
    if (request.method !== 'GET') return errorJson('method_not_allowed', requestId, 405)
    const session = await requireAuthenticatedSession(request, environment)
    requireSessionPermission(session.context, 'actions.self.view')
    if (!hrAutomationEnabled(environment)) return json({ enabled: false, total: 0, tasks: [], requestId })
    await requireRecentHrMfa(request, session)
    const payload = await callRpc<Record<string, unknown>>(
      { serviceRoleKey: session.config.serviceRoleKey, url: session.config.url },
      'service_get_my_hr_automation_tasks',
      { target_actor_id: session.context.employee_id },
      session.config.serviceRoleKey,
    )
    return json({ ...payload, requestId })
  }

  if (url.pathname === '/api/v1/hr/automation/workspace') {
    if (request.method !== 'GET') return errorJson('method_not_allowed', requestId, 405)
    const session = await requireRecentHrSession(request, environment)
    requireSessionPermission(session.context, 'hr.automation.view')
    if (!hrAutomationEnabled(environment)) return json(disabledHrAutomationWorkspace(requestId))
    const requestedPageSize = Number.parseInt(url.searchParams.get('pageSize') ?? '10', 10)
    const requestedOffset = Number.parseInt(url.searchParams.get('offset') ?? '0', 10)
    const pageSize = [5, 10, 20].includes(requestedPageSize) ? requestedPageSize : 10
    const offset = Number.isFinite(requestedOffset) ? Math.max(0, Math.min(requestedOffset, 10_000)) : 0
    const payload = await callRpc<Record<string, unknown>>(
      { serviceRoleKey: session.config.serviceRoleKey, url: session.config.url },
      'service_get_hr_automation_workspace',
      { target_actor_id: session.context.employee_id, target_offset: offset, target_page_size: pageSize },
      session.config.serviceRoleKey,
    )
    return json({ ...payload, requestId })
  }

  const viewedTaskId = url.pathname.match(/^\/api\/v1\/hr\/automation\/tasks\/([0-9a-f-]{36})\/viewed$/i)?.[1]
  if (viewedTaskId) {
    if (request.method !== 'POST') return errorJson('method_not_allowed', requestId, 405)
    requireHrAutomationRelease(environment)
    if (!validUuid(viewedTaskId)) throw new ApiError('invalid_automation_task', 422, 'The automation task is invalid.')
    const session = await requireRecentHrSession(request, environment)
    requireSessionPermission(session.context, 'actions.self.view')
    const payload = await callRpc<Record<string, unknown>>(
      { serviceRoleKey: session.config.serviceRoleKey, url: session.config.url },
      'service_mark_hr_workflow_task_viewed',
      { target_actor_id: session.context.employee_id, target_task_id: viewedTaskId },
      session.config.serviceRoleKey,
    )
    return json({ ...payload, requestId })
  }

  const completeTaskId = url.pathname.match(/^\/api\/v1\/hr\/automation\/tasks\/([0-9a-f-]{36})\/complete$/i)?.[1]
  if (completeTaskId) {
    if (request.method !== 'POST') return errorJson('method_not_allowed', requestId, 405)
    requireHrAutomationRelease(environment)
    if (!validUuid(completeTaskId)) throw new ApiError('invalid_automation_task', 422, 'The automation task is invalid.')
    const session = await requireRecentHrSession(request, environment)
    requireSessionPermission(session.context, 'actions.self.view')
    const body = await readJsonBody(request)
    const payload = await callRpc<Record<string, unknown>>(
      { serviceRoleKey: session.config.serviceRoleKey, url: session.config.url },
      'service_complete_hr_workflow_task',
      {
        target_actor_id: session.context.employee_id,
        target_note: requiredText(body.note, 'Completion note', 2000),
        target_task_id: completeTaskId,
      },
      session.config.serviceRoleKey,
    )
    return json({ ...payload, requestId })
  }

  return errorJson('not_found', requestId, 404)
}

async function handleHrDocumentsApi(
  request: Request,
  environment: Environment,
  requestId: string,
): Promise<Response> {
  const url = new URL(request.url)
  if (url.pathname === '/api/v1/hr/documents/library') {
    return handleHrTemplateLibrary(request, environment, requestId)
  }
  if (url.pathname === '/api/v1/hr/documents/library/registration') {
    return handleHrSystemRegistration(request, environment, requestId)
  }
  const adoptLibraryItemId = url.pathname.match(/^\/api\/v1\/hr\/documents\/library\/([0-9a-f-]{36})\/adopt$/i)?.[1]
  if (adoptLibraryItemId) return handleHrLibraryAdoption(request, environment, requestId, adoptLibraryItemId)
  const retireLibraryItemId = url.pathname.match(/^\/api\/v1\/hr\/documents\/library\/([0-9a-f-]{36})\/retire$/i)?.[1]
  if (retireLibraryItemId) return handleHrLibraryRetirement(request, environment, requestId, retireLibraryItemId)
  if (url.pathname === '/api/v1/hr/documents/studio') {
    return handleDocumentStudioWorkspace(request, environment, requestId)
  }
  if (url.pathname === '/api/v1/hr/documents/studio/policies') {
    return handleDocumentStudioMutation(request, environment, requestId, 'policy')
  }
  if (url.pathname === '/api/v1/hr/documents/studio/templates') {
    return handleDocumentStudioMutation(request, environment, requestId, 'template')
  }
  if (url.pathname === '/api/v1/hr/documents/studio/envelopes') {
    return handleDocumentStudioMutation(request, environment, requestId, 'envelope')
  }
  if (url.pathname === '/api/v1/hr/documents/signatures/mine') {
    return handleMySignatureWorkspace(request, environment, requestId)
  }
  if (url.pathname === '/api/v1/hr/documents/signatures/count') {
    return handleMyDocumentActionCount(request, environment, requestId)
  }
  if (url.pathname === '/api/v1/hr/documents/signatures/adoption') {
    return handleMySignatureAdoption(request, environment, requestId)
  }
  const templateFieldId = url.pathname.match(/^\/api\/v1\/hr\/documents\/studio\/templates\/([0-9a-f-]{36})\/fields$/i)?.[1]
  if (templateFieldId) return handleDocumentStudioMutation(request, environment, requestId, 'template_field', templateFieldId)
  const publishTemplateId = url.pathname.match(/^\/api\/v1\/hr\/documents\/studio\/templates\/([0-9a-f-]{36})\/publish$/i)?.[1]
  if (publishTemplateId) return handleDocumentStudioMutation(request, environment, requestId, 'template_publish', publishTemplateId)
  const sendEnvelopeId = url.pathname.match(/^\/api\/v1\/hr\/documents\/studio\/envelopes\/([0-9a-f-]{36})\/send$/i)?.[1]
  if (sendEnvelopeId) return handleDocumentStudioMutation(request, environment, requestId, 'envelope_send', sendEnvelopeId)
  const voidEnvelopeId = url.pathname.match(/^\/api\/v1\/hr\/documents\/studio\/envelopes\/([0-9a-f-]{36})\/void$/i)?.[1]
  if (voidEnvelopeId) return handleDocumentStudioMutation(request, environment, requestId, 'envelope_void', voidEnvelopeId)
  const documentLinkId = url.pathname.match(/^\/api\/v1\/hr\/documents\/studio\/documents\/([0-9a-f-]{36})\/links$/i)?.[1]
  if (documentLinkId) return handleDocumentStudioMutation(request, environment, requestId, 'link', documentLinkId)
  const signatureAccessId = url.pathname.match(/^\/api\/v1\/hr\/documents\/signatures\/([0-9a-f-]{36})\/access$/i)?.[1]
  if (signatureAccessId) return handleMySignatureAccess(request, environment, requestId, signatureAccessId)
  const signatureActionId = url.pathname.match(/^\/api\/v1\/hr\/documents\/signatures\/([0-9a-f-]{36})\/actions$/i)?.[1]
  if (signatureActionId) return handleMySignatureAction(request, environment, requestId, signatureActionId)
  const certificateEnvelopeId = url.pathname.match(/^\/api\/v1\/hr\/documents\/signatures\/([0-9a-f-]{36})\/certificate$/i)?.[1]
  if (certificateEnvelopeId) return handleSignatureAuditCertificate(request, environment, requestId, certificateEnvelopeId)
  if (url.pathname === '/api/v1/hr/documents/workspace') {
    return handleHrDocumentWorkspace(request, environment, requestId)
  }
  if (url.pathname === '/api/v1/hr/documents/workflows') {
    return handleHrDocumentWorkflowWorkspace(request, environment, requestId)
  }
  if (url.pathname === '/api/v1/hr/documents/mine') {
    return handleMyHrDocumentWorkspace(request, environment, requestId)
  }
  if (url.pathname === '/api/v1/hr/documents/requests') {
    return handleCreateHrDocumentRequest(request, environment, requestId)
  }
  if (url.pathname === '/api/v1/hr/documents/assignments') {
    return handleCreateHrDocumentAssignment(request, environment, requestId)
  }
  if (url.pathname === '/api/v1/hr/documents/uploads') {
    return handleHrDocumentUpload(request, environment, requestId)
  }
  const archiveDocumentId = url.pathname.match(/^\/api\/v1\/hr\/documents\/([0-9a-f-]{36})\/archive$/i)?.[1]
  if (archiveDocumentId) return handleHrDocumentArchive(request, environment, requestId, archiveDocumentId)
  const accessToken = url.pathname.match(/^\/api\/v1\/hr\/documents\/access\/([A-Za-z0-9_-]{40,100})$/)?.[1]
  if (accessToken) return handleHrDocumentAccess(request, environment, requestId, accessToken)
  const accessDocumentId = url.pathname.match(/^\/api\/v1\/hr\/documents\/([0-9a-f-]{36})\/access$/i)?.[1]
  if (accessDocumentId) return handleHrDocumentAccessGrant(request, environment, requestId, accessDocumentId)
  const requestWorkflowId = url.pathname.match(/^\/api\/v1\/hr\/documents\/requests\/([0-9a-f-]{36})\/review$/i)?.[1]
  if (requestWorkflowId) return handleReviewHrDocumentRequest(request, environment, requestId, requestWorkflowId)
  const cancelAssignmentId = url.pathname.match(/^\/api\/v1\/hr\/documents\/assignments\/([0-9a-f-]{36})\/cancel$/i)?.[1]
  if (cancelAssignmentId) return handleCancelHrDocumentAssignment(request, environment, requestId, cancelAssignmentId)
  const assignmentAccessId = url.pathname.match(/^\/api\/v1\/hr\/documents\/assignments\/([0-9a-f-]{36})\/access$/i)?.[1]
  if (assignmentAccessId) return handleMyHrDocumentAccessGrant(request, environment, requestId, assignmentAccessId)
  const completeAssignmentId = url.pathname.match(/^\/api\/v1\/hr\/documents\/assignments\/([0-9a-f-]{36})\/complete$/i)?.[1]
  if (completeAssignmentId) return handleCompleteHrDocumentAssignment(request, environment, requestId, completeAssignmentId)
  return errorJson('not_found', requestId, 404)
}

async function listAuthUsers(config: NonNullable<ReturnType<typeof configuredSupabase>>, validateResponse = false): Promise<AuthUser[]> {
  const users: AuthUser[] = []
  for (let page = 1; page <= 20; page += 1) {
    const payload = await supabaseJson<{ users?: AuthUser[] }>(`${config.url}/auth/v1/admin/users?page=${page}&per_page=1000`, {
      headers: {
        apikey: config.serviceRoleKey,
        authorization: `Bearer ${config.serviceRoleKey}`,
      },
      method: 'GET',
    })
    if (validateResponse && (!payload || !Array.isArray(payload.users) || payload.users.some((user) => (
      !user || typeof user.id !== 'string' || !validUuid(user.id)
      || (user.email !== undefined && user.email !== null && typeof user.email !== 'string')
    )))) throw new Error('The account directory returned an invalid response.')
    const pageUsers = Array.isArray(payload.users) ? payload.users : []
    users.push(...pageUsers)
    if (pageUsers.length < 1000) break
    if (validateResponse && page === 20) throw new Error('The account directory exceeded its verified lookup bound.')
  }
  return users
}

async function listAuthUserMfaFactors(
  config: NonNullable<ReturnType<typeof configuredSupabase>>,
  userId: string,
): Promise<AuthMfaFactor[]> {
  return supabaseJson<AuthMfaFactor[]>(`${config.url}/auth/v1/admin/users/${userId}/factors`, {
    headers: {
      apikey: config.serviceRoleKey,
      authorization: `Bearer ${config.serviceRoleKey}`,
    },
    method: 'GET',
  })
}

async function deleteAuthUserMfaFactor(
  config: NonNullable<ReturnType<typeof configuredSupabase>>,
  userId: string,
  factorId: string,
): Promise<void> {
  await supabaseJson(`${config.url}/auth/v1/admin/users/${userId}/factors/${factorId}`, {
    headers: {
      apikey: config.serviceRoleKey,
      authorization: `Bearer ${config.serviceRoleKey}`,
    },
    method: 'DELETE',
  })
}

async function createAuthUser(
  config: NonNullable<ReturnType<typeof configuredSupabase>>,
  target: AuthTarget,
  password: string,
): Promise<AuthUser> {
  return supabaseJson<AuthUser>(`${config.url}/auth/v1/admin/users`, {
    body: JSON.stringify({
      app_metadata: {
        employeeId: target.employeeId,
        role: target.role,
        source: 'sygshift-admin',
        username: target.username,
      },
      email: target.authEmail,
      email_confirm: true,
      password,
      user_metadata: {
        displayName: target.displayName,
        employeeId: target.employeeId,
        employeeNumber: target.employeeNumber ?? null,
        jobTitle: target.jobTitle ?? null,
        username: target.username,
      },
    }),
    headers: {
      apikey: config.serviceRoleKey,
      authorization: `Bearer ${config.serviceRoleKey}`,
      'content-type': 'application/json',
    },
    method: 'POST',
  })
}

async function updateAuthUser(
  config: NonNullable<ReturnType<typeof configuredSupabase>>,
  target: AuthTarget,
  userId: string,
  password: string,
): Promise<AuthUser> {
  return supabaseJson<AuthUser>(`${config.url}/auth/v1/admin/users/${userId}`, {
    body: JSON.stringify({
      app_metadata: {
        employeeId: target.employeeId,
        role: target.role,
        source: 'sygshift-admin',
        username: target.username,
      },
      email_confirm: true,
      password,
      user_metadata: {
        displayName: target.displayName,
        employeeId: target.employeeId,
        employeeNumber: target.employeeNumber ?? null,
        jobTitle: target.jobTitle ?? null,
        username: target.username,
      },
    }),
    headers: {
      apikey: config.serviceRoleKey,
      authorization: `Bearer ${config.serviceRoleKey}`,
      'content-type': 'application/json',
    },
    method: 'PUT',
  })
}

async function provisionOne(
  config: NonNullable<ReturnType<typeof configuredSupabase>>,
  target: AuthTarget,
  password: string,
  usersByEmail: Map<string, AuthUser>,
  options: {
    onStage?: (stage: 'auth_create' | 'auth_update' | 'account_link') => void
    validateAuthResponse?: boolean
  } = {},
) {
  const existing = target.existingAuthUserId
    ? { id: target.existingAuthUserId }
    : usersByEmail.get(target.authEmail.toLowerCase())
  options.onStage?.(existing ? 'auth_update' : 'auth_create')
  const user = existing
    ? await updateAuthUser(config, target, existing.id, password)
    : await createAuthUser(config, target, password)

  if (options.validateAuthResponse && (
    !user || typeof user.id !== 'string' || !validUuid(user.id)
    || (existing ? user.id !== existing.id : typeof user.email !== 'string' || user.email.toLowerCase() !== target.authEmail.toLowerCase())
  )) throw new Error('The account service returned an invalid identity confirmation.')

  usersByEmail.set(target.authEmail.toLowerCase(), user)
  options.onStage?.('account_link')
  const linked = await callRpc<unknown>(
    { serviceRoleKey: config.serviceRoleKey, url: config.url },
    'service_link_employee_auth_account',
    {
      target_auth_user_id: user.id,
      target_employee_id: target.employeeId,
      target_must_change_password: true,
    },
    config.serviceRoleKey,
  )

  return {
    action: existing ? 'updated_existing_auth_user' : 'created_auth_user',
    linked,
    password,
    target,
  }
}

function isLoginInstructionsTarget(value: unknown): value is LoginEmailTarget {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false
  const target = value as Partial<LoginEmailTarget>
  return typeof target.employeeId === 'string' && validUuid(target.employeeId)
    && typeof target.username === 'string' && target.username.trim().length > 0 && target.username.length <= 64
    && typeof target.authEmail === 'string' && target.authEmail.length <= 255
    && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(target.authEmail)
    && typeof target.displayName === 'string' && target.displayName.trim().length > 0
    && typeof target.requiresMfa === 'boolean'
    && ['guard', 'dispatcher', 'scheduler', 'recruiting_licensing', 'supervisor', 'admin'].includes(target.role ?? '')
    && target.status === 'active'
    && (target.existingAuthUserId === null || typeof target.existingAuthUserId === 'string' && validUuid(target.existingAuthUserId))
}

async function prepareAndSendLoginInstructions(
  environment: Environment,
  config: NonNullable<ReturnType<typeof configuredSupabase>>,
  target: LoginEmailTarget,
  password: string,
  getUsersByEmail: (validateResponse?: boolean) => Promise<Map<string, AuthUser>>,
  requestId: string,
) {
  let stage: LoginInstructionsStage = 'target_lookup'
  try {
    if (!isLoginInstructionsTarget(target)) throw new Error('The employee login target is invalid.')
    stage = 'auth_lookup'
    const usersByEmail = await getUsersByEmail(true)
    const result = await provisionOne(config, target, password, usersByEmail, {
      onStage: (next) => { stage = next },
      validateAuthResponse: true,
    })
    stage = 'email'
    await sendLoginInstructions(environment, target, result.password)
    return result
  } catch (error) {
    throw loginInstructionsFailure(stage, requestId, error)
  }
}

export function buildLoginInstructionsEmail(
  target: LoginEmailTarget,
  temporaryPassword: string,
  appUrl: string,
  supportEmail = defaultSupportEmail,
): NotificationJob['message'] {
  const normalizedAppUrl = appUrl.replace(/\/+$/, '')
  const firstName = greetingName(target.displayName)
  const safeFirstName = escapeHtml(firstName)
  const safeUsername = escapeHtml(target.username)
  const safePassword = escapeHtml(temporaryPassword)
  const safeUrl = escapeHtml(normalizedAppUrl)
  const safeSupportEmail = escapeHtml(supportEmail)

  if (target.requiresMfa) {
    return {
      subject: 'Your SygShift Login Is Ready — Authenticator Setup Required',
      text: [
        `Hello ${firstName},`,
        'Your SygShift account is ready. Because your access includes protected company information or operational tools, you must secure the account with multi-factor authentication (MFA).',
        'Before you begin:',
        'Install Microsoft Authenticator or Google Authenticator on your phone. The six-digit verification code is generated inside the authenticator app. It is not sent by email or text message.',
        `SygShift: ${normalizedAppUrl}`,
        `Username: ${target.username}`,
        `Temporary password: ${temporaryPassword}`,
        'Getting started:',
        '1. Install Microsoft Authenticator or Google Authenticator.',
        '2. Open SygShift and sign in with your username and temporary password.',
        '3. Select Start Authenticator Setup.',
        '4. In the authenticator app, add a new account and scan the QR code shown by SygShift. Do not scan it with your regular phone camera.',
        '5. Enter the six-digit code shown in the authenticator app.',
        '6. Create your permanent password when prompted.',
        'Authenticator codes change about every 30 seconds. Keep the SygShift entry in your authenticator app for future sign-ins.',
        'If you are completing setup on the same phone, keep the SygShift page open and use your phone’s app switcher to move between SygShift and the authenticator app.',
        `If setup does not work, contact Jordan Brown at ${supportEmail}.`,
        'SygShift',
        'Guardianship Security',
      ].join('\n\n'),
      html: `
        <p>Hello ${safeFirstName},</p>
        <p>Your SygShift account is ready. Because your access includes protected company information or operational tools, you must secure the account with <strong>multi-factor authentication (MFA)</strong>.</p>
        <div style="margin:18px 0; padding:16px 18px; border:1px solid #d9b15f; border-radius:12px; background:#fff8e8;">
          <p style="margin:0 0 8px; font-size:17px; font-weight:800;">Before you begin</p>
          <p style="margin:0;">Install <strong>Microsoft Authenticator</strong> or <strong>Google Authenticator</strong> on your phone. The six-digit verification code is generated inside the authenticator app. It is <strong>not</strong> sent by email or text message.</p>
        </div>
        <table role="presentation" class="login-details" cellspacing="0" cellpadding="0" style="border-collapse:collapse; margin:18px 0; width:100%; max-width:520px; table-layout:fixed;">
          <tr><td style="padding:10px 12px; border:1px solid #e4ddcf; background:#f8f3e9; font-weight:700;">SygShift</td><td style="padding:10px 12px; border:1px solid #e4ddcf;"><a href="${safeUrl}">${safeUrl}</a></td></tr>
          <tr><td style="padding:10px 12px; border:1px solid #e4ddcf; background:#f8f3e9; font-weight:700;">Username</td><td style="padding:10px 12px; border:1px solid #e4ddcf;">${safeUsername}</td></tr>
          <tr><td style="padding:10px 12px; border:1px solid #e4ddcf; background:#f8f3e9; font-weight:700;">Temporary password</td><td style="padding:10px 12px; border:1px solid #e4ddcf; font-family:Consolas, Menlo, monospace;">${safePassword}</td></tr>
        </table>
        <p><strong>Getting started:</strong></p>
        <ol>
          <li>Install Microsoft Authenticator or Google Authenticator.</li>
          <li>Open SygShift and sign in with your username and temporary password.</li>
          <li>Select <strong>Start Authenticator Setup</strong>.</li>
          <li>In the authenticator app, add a new account and scan the QR code shown by SygShift. <strong>Do not scan it with your regular phone camera.</strong></li>
          <li>Enter the six-digit code shown in the authenticator app.</li>
          <li>Create your permanent password when prompted.</li>
        </ol>
        <p>Authenticator codes change about every 30 seconds. Keep the SygShift entry in your authenticator app for future sign-ins.</p>
        <p>If you are completing setup on the same phone, keep the SygShift page open and use your phone’s app switcher to move between SygShift and the authenticator app.</p>
        <p>If setup does not work, contact Jordan Brown at <a href="mailto:${safeSupportEmail}">${safeSupportEmail}</a>.</p>
        <p><strong>SygShift</strong><br>Guardianship Security</p>
      `,
    }
  }

  return {
    subject: 'Your SygShift Login Is Ready',
    text: [
      `Hello ${firstName},`,
      'Your SygShift account is ready.',
      `SygShift: ${normalizedAppUrl}`,
      `Username: ${target.username}`,
      `Temporary password: ${temporaryPassword}`,
      'Getting started:',
      '1. Open the SygShift link above.',
      '2. Sign in with your username and temporary password.',
      '3. Create your permanent password when prompted.',
      '4. Confirm that the SygShift Home page opens.',
      'For security, do not share your temporary password.',
      `If sign-in does not work, contact Jordan Brown at ${supportEmail}.`,
      'SygShift',
      'Guardianship Security',
    ].join('\n\n'),
    html: `
      <p>Hello ${safeFirstName},</p>
      <p>Your SygShift account is ready.</p>
      <table role="presentation" class="login-details" cellspacing="0" cellpadding="0" style="border-collapse:collapse; margin:18px 0; width:100%; max-width:520px; table-layout:fixed;">
        <tr><td style="padding:10px 12px; border:1px solid #e4ddcf; background:#f8f3e9; font-weight:700;">SygShift</td><td style="padding:10px 12px; border:1px solid #e4ddcf;"><a href="${safeUrl}">${safeUrl}</a></td></tr>
        <tr><td style="padding:10px 12px; border:1px solid #e4ddcf; background:#f8f3e9; font-weight:700;">Username</td><td style="padding:10px 12px; border:1px solid #e4ddcf;">${safeUsername}</td></tr>
        <tr><td style="padding:10px 12px; border:1px solid #e4ddcf; background:#f8f3e9; font-weight:700;">Temporary password</td><td style="padding:10px 12px; border:1px solid #e4ddcf; font-family:Consolas, Menlo, monospace;">${safePassword}</td></tr>
      </table>
      <p><strong>Getting started:</strong></p>
      <ol>
        <li>Open the SygShift link above.</li>
        <li>Sign in with your username and temporary password.</li>
        <li>Create your permanent password when prompted.</li>
        <li>Confirm that the SygShift Home page opens.</li>
      </ol>
      <p>For security, do not share your temporary password.</p>
      <p>If sign-in does not work, contact Jordan Brown at <a href="mailto:${safeSupportEmail}">${safeSupportEmail}</a>.</p>
      <p><strong>SygShift</strong><br>Guardianship Security</p>
    `,
  }
}

function greetingName(displayName: string): string {
  const firstToken = displayName.trim().split(/\s+/)[0]
  return firstToken || 'there'
}

export function buildWelcomeEmail(target: LoginEmailTarget, appUrl: string, supportEmail = defaultSupportEmail): NotificationJob['message'] {
  const normalizedAppUrl = appUrl.replace(/\/+$/, '')
  const firstName = greetingName(target.displayName)
  const safeFirstName = escapeHtml(firstName)
  const safeUrl = escapeHtml(normalizedAppUrl)
  const safeSupportEmail = escapeHtml(supportEmail)
  const position = target.positionTitle?.trim() || target.jobTitle?.trim() || 'your new position'
  const startDate = target.startDate
    ? new Intl.DateTimeFormat('en-US', { month: '2-digit', day: '2-digit', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${target.startDate}T12:00:00Z`))
    : null
  const safePosition = escapeHtml(position)
  const safeStartDate = startDate ? escapeHtml(startDate) : null

  return {
    subject: 'Welcome to SygShift',
    text: [
      `Hello ${firstName},`,
      `Welcome to Guardianship Security. We are pleased to welcome you as ${position}${startDate ? `, starting ${startDate}` : ''}.`,
      'SygShift is Guardianship Security’s scheduling and timekeeping system.',
      'SygShift gives you one secure place for:',
      '- Viewing your work schedule.',
      '- Clocking in, clocking out, and recording unpaid breaks.',
      '- Reviewing your time card.',
      '- Requesting time off.',
      '- Viewing open shifts and coverage opportunities.',
      '- Receiving company announcements and schedule updates.',
      'Your access is based on your job responsibilities, so you may not see every tool available in SygShift.',
      'You will receive a separate Login Instructions email with your username, temporary password, and the steps required to finish setting up your account.',
      `Open SygShift: ${normalizedAppUrl}`,
      `If you have questions, contact Jordan Brown at ${supportEmail}.`,
      'Jordan Brown',
      'IT and Business Development Engineer',
      'Guardianship Security',
    ].join('\n\n'),
    html: `
      <p>Hello ${safeFirstName},</p>
      <p>Welcome to <strong>Guardianship Security</strong>. We are pleased to welcome you as <strong>${safePosition}</strong>${safeStartDate ? `, starting <strong>${safeStartDate}</strong>` : ''}.</p>
      <p><strong>SygShift</strong> is our secure scheduling and timekeeping system.</p>
      <p>SygShift gives you one secure place for:</p>
      <ul>
        <li>Viewing your work schedule.</li>
        <li>Clocking in, clocking out, and recording unpaid breaks.</li>
        <li>Reviewing your time card.</li>
        <li>Requesting time off.</li>
        <li>Viewing open shifts and coverage opportunities.</li>
        <li>Receiving company announcements and schedule updates.</li>
      </ul>
      <p>Your access is based on your job responsibilities, so you may not see every tool available in SygShift.</p>
      <p>You will receive a separate <strong>Login Instructions</strong> email with your username, temporary password, and the steps required to finish setting up your account.</p>
      <p><a href="${safeUrl}">Open SygShift</a></p>
      <p>If you have questions, contact Jordan Brown at <a href="mailto:${safeSupportEmail}">${safeSupportEmail}</a>.</p>
      <p><strong>Jordan Brown</strong><br>IT and Business Development Engineer<br>Guardianship Security</p>
    `,
  }
}

function buildPasswordResetEmail(
  target: LoginEmailTarget,
  actionLink: string,
  requestedByEmployee = false,
): NotificationJob['message'] {
  const firstName = greetingName(target.displayName)
  const safeFirstName = escapeHtml(firstName)
  const safeActionLink = escapeHtml(actionLink)
  return {
    subject: 'Reset your SygShift password',
    text: [
      `Hello ${firstName},`,
      requestedByEmployee
        ? 'We received a request to reset the password for your SygShift account.'
        : 'A SygShift administrator requested a secure password reset for your account.',
      `Reset your password: ${actionLink}`,
      'This single-use link expires after a short time. If you did not expect this message, contact Jordan Brown before taking action.',
      'SygShift',
      'Guardianship Security',
    ].join('\n\n'),
    html: `
      <p>Hello ${safeFirstName},</p>
      <p>${requestedByEmployee
        ? 'We received a request to reset the password for your SygShift account.'
        : 'A SygShift administrator requested a secure password reset for your account.'}</p>
      <p><a href="${safeActionLink}">Reset your SygShift password</a></p>
      <p>This single-use link expires after a short time. If you did not expect this message, contact Jordan Brown before taking action.</p>
      <p><strong>SygShift</strong><br>Guardianship Security</p>
    `,
  }
}

function buildUsernameReminderEmail(
  displayName: string,
  usernames: string[],
  appUrl: string,
): NotificationJob['message'] {
  const firstName = greetingName(displayName)
  const normalizedAppUrl = appUrl.replace(/\/+$/, '')
  const usernameLines = usernames.map((username) => `- ${username}`)
  const usernameItems = usernames.map((username) => `<li><strong>${escapeHtml(username)}</strong></li>`).join('')
  return {
    subject: 'Your SygShift username',
    text: [
      `Hello ${firstName},`,
      usernames.length === 1
        ? 'The username for your active SygShift account is:'
        : 'The usernames for the active SygShift accounts using this email are:',
      usernameLines.join('\n'),
      `Sign in to SygShift: ${normalizedAppUrl}`,
      'If you did not request this reminder, no action is required. Your password and security settings were not changed.',
      'SygShift',
      'Guardianship Security',
    ].join('\n\n'),
    html: `
      <p>Hello ${escapeHtml(firstName)},</p>
      <p>${usernames.length === 1
        ? 'The username for your active SygShift account is:'
        : 'The usernames for the active SygShift accounts using this email are:'}</p>
      <ul>${usernameItems}</ul>
      <p><a href="${escapeHtml(normalizedAppUrl)}">Sign in to SygShift</a></p>
      <p>If you did not request this reminder, no action is required. Your password and security settings were not changed.</p>
      <p><strong>SygShift</strong><br>Guardianship Security</p>
    `,
  }
}

type GeneratedPasswordRecoveryLink = {
  action_link?: string
  hashed_token?: string
}

function buildApplicationPasswordRecoveryLink(
  generated: GeneratedPasswordRecoveryLink,
  appUrl: string,
): string {
  const tokenHash = generated.hashed_token?.trim() ?? ''
  if (tokenHash.length < 32 || tokenHash.length > 512 || !/^[A-Za-z0-9._~-]+$/.test(tokenHash)) {
    throw new Error('A secure password-reset link could not be generated.')
  }

  const recoveryUrl = new URL('/password-recovery', appUrl)
  recoveryUrl.hash = new URLSearchParams({ token_hash: tokenHash }).toString()
  return recoveryUrl.toString()
}

const passwordResetAcceptedMessage = 'If an active SygShift account and approved personal email match that username, a password-reset link will arrive shortly.'
const usernameRecoveryAcceptedMessage = 'If an active SygShift account uses that approved email, a username reminder will arrive shortly.'

async function passwordResetRequestFingerprint(
  request: Request,
  environment: Environment,
  username: string,
): Promise<string> {
  const expectedSecret = environment.SYGSHIFT_PASSWORD_RECOVERY_BRIDGE_SECRET?.trim() ?? ''
  const fingerprint = request.headers.get('x-sygilant-password-recovery-fingerprint')?.trim().toLowerCase() ?? ''
  const nonce = request.headers.get('x-sygilant-password-recovery-nonce')?.trim().toLowerCase() ?? ''
  const providedSignature = request.headers.get('x-sygilant-password-recovery-signature')?.trim().toLowerCase() ?? ''
  const timestampValue = request.headers.get('x-sygilant-password-recovery-timestamp')?.trim() ?? ''
  const bridgeAttempt = Boolean(fingerprint || nonce || providedSignature || timestampValue)

  if (!bridgeAttempt) {
    return request.headers.get('cf-connecting-ip')?.trim() || 'unavailable'
  }
  if (expectedSecret.length < 32) {
    throw new ApiError('password_recovery_bridge_not_configured', 503, 'Password recovery is temporarily unavailable.')
  }

  const timestamp = Number(timestampValue)
  const currentSeconds = Math.floor(Date.now() / 1000)
  if (
    !/^[0-9a-f]{64}$/.test(fingerprint)
    || !validUuid(nonce)
    || !/^[0-9a-f]{64}$/.test(providedSignature)
    || !/^\d{10}$/.test(timestampValue)
    || !Number.isSafeInteger(timestamp)
    || Math.abs(currentSeconds - timestamp) > 90
  ) {
    throw new ApiError('password_recovery_bridge_authentication_failed', 401, 'Password recovery could not be authenticated.')
  }

  const expectedSignature = await hmacSha256Hex(
    expectedSecret,
    `v1\n${timestampValue}\n${nonce}\n${fingerprint}\n${username}`,
  )
  if (!await constantTimeSecretMatches(providedSignature, expectedSignature)) {
    throw new ApiError('password_recovery_bridge_authentication_failed', 401, 'Password recovery could not be authenticated.')
  }

  return `sygilant:${fingerprint}`
}

async function handleSelfServicePasswordResetApi(
  request: Request,
  environment: Environment,
  requestId: string,
): Promise<Response> {
  if (request.method !== 'POST') {
    return errorJson('method_not_allowed', requestId, 405)
  }

  const config = configuredSupabase(environment)
  if (!config) {
    throw new ApiError('password_reset_unavailable', 503, 'Password recovery is temporarily unavailable.')
  }

  const body = await readJsonBody(request)
  const username = typeof body.username === 'string' ? body.username.trim().toLowerCase() : ''
  const fingerprint = await passwordResetRequestFingerprint(request, environment, username)
  const [usernameHash, fingerprintHash] = await Promise.all([
    sha256Hex(`password-reset-username:${username}`),
    sha256Hex(`password-reset-request:${fingerprint}`),
  ])

  try {
    const claim = await callRpc<SelfServicePasswordResetClaim>(
      { serviceRoleKey: config.serviceRoleKey, url: config.url },
      'service_claim_self_service_password_reset',
      {
        target_request_fingerprint_hash: fingerprintHash,
        target_request_id: requestId,
        target_username: username,
        target_username_hash: usernameHash,
      },
      config.serviceRoleKey,
    )

    if (claim.eligible) {
      if (
        typeof claim.employeeId !== 'string'
        || typeof claim.existingAuthUserId !== 'string'
        || typeof claim.authEmail !== 'string'
        || typeof claim.contactEmail !== 'string'
        || typeof claim.displayName !== 'string'
        || typeof claim.username !== 'string'
      ) {
        throw new Error('The password-reset target was incomplete.')
      }

      const target = claim as LoginEmailTarget
      const recipient = requireApprovedEmployeeEmail(environment, target)
      const appUrl = (environment.SYGSHIFT_PUBLIC_APP_URL?.trim() || defaultAppUrl).replace(/\/+$/, '')
      const generated = await supabaseJson<GeneratedPasswordRecoveryLink>(`${config.url}/auth/v1/admin/generate_link`, {
        body: JSON.stringify({
          email: target.authEmail,
          redirect_to: `${appUrl}/password-recovery`,
          type: 'recovery',
        }),
        headers: {
          apikey: config.serviceRoleKey,
          authorization: `Bearer ${config.serviceRoleKey}`,
          'content-type': 'application/json',
        },
        method: 'POST',
      })
      const recoveryLink = buildApplicationPasswordRecoveryLink(generated, appUrl)

      const delivery = await sendAuditedEmail(
        environment,
        recipient,
        buildPasswordResetEmail(target, recoveryLink, true),
        {
          notificationType: 'password_reset_self_service',
          relatedRecordId: target.employeeId,
          relatedRecordType: 'employee',
        },
        defaultSupportEmail,
      )
      if (delivery.failed.length > 0 || delivery.suppressed.length > 0 || delivery.sent.length === 0) {
        throw new Error('The password-reset email could not be delivered.')
      }
    }
  } catch (error) {
    // The browser receives the same response for every account state. Operational
    // errors remain visible in Worker logs without exposing a username or email.
    console.error(JSON.stringify({
      event: 'self_service_password_reset_failed',
      failureType: error instanceof ApiError ? error.code : 'password_reset_delivery_failed',
      requestId,
    }))
  }

  return json({ accepted: true, message: passwordResetAcceptedMessage, requestId }, 202)
}

async function handleSelfServiceUsernameRecoveryApi(
  request: Request,
  environment: Environment,
  requestId: string,
): Promise<Response> {
  if (request.method !== 'POST') {
    return errorJson('method_not_allowed', requestId, 405)
  }

  const config = configuredSupabase(environment)
  if (!config) {
    throw new ApiError('username_recovery_unavailable', 503, 'Username recovery is temporarily unavailable.')
  }

  const body = await readJsonBody(request)
  const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : ''
  const fingerprint = request.headers.get('cf-connecting-ip')?.trim() || 'unavailable'
  const [emailHash, fingerprintHash] = await Promise.all([
    sha256Hex(`username-recovery-email:${email}`),
    sha256Hex(`username-recovery-request:${fingerprint}`),
  ])

  try {
    const claim = await callRpc<SelfServiceUsernameClaim>(
      { serviceRoleKey: config.serviceRoleKey, url: config.url },
      'service_claim_self_service_username',
      {
        target_email: email,
        target_email_hash: emailHash,
        target_request_fingerprint_hash: fingerprintHash,
        target_request_id: requestId,
      },
      config.serviceRoleKey,
    )

    if (claim.eligible) {
      if (
        typeof claim.employeeId !== 'string'
        || typeof claim.contactEmail !== 'string'
        || typeof claim.displayName !== 'string'
        || !Array.isArray(claim.usernames)
        || claim.usernames.length < 1
        || claim.usernames.some((username) => typeof username !== 'string' || !/^[a-z][a-z0-9]{1,62}$/.test(username))
      ) {
        throw new Error('The username-recovery target was incomplete.')
      }
      if (isBlockedEmailRecipient(environment, claim.contactEmail)) {
        throw new Error('The username-recovery recipient is not approved for delivery.')
      }

      const appUrl = environment.SYGSHIFT_PUBLIC_APP_URL?.trim() || defaultAppUrl
      const delivery = await sendAuditedEmail(
        environment,
        claim.contactEmail,
        buildUsernameReminderEmail(claim.displayName, claim.usernames, appUrl),
        {
          notificationType: 'username_recovery_self_service',
          relatedRecordId: claim.employeeId,
          relatedRecordType: 'employee',
        },
        defaultSupportEmail,
      )
      if (delivery.failed.length > 0 || delivery.suppressed.length > 0 || delivery.sent.length === 0) {
        throw new Error('The username-reminder email could not be delivered.')
      }
    }
  } catch (error) {
    // Account existence, matching usernames, delivery addresses, and rate-limit
    // outcomes are intentionally never returned to the signed-out browser.
    console.error(JSON.stringify({
      event: 'self_service_username_recovery_failed',
      failureType: error instanceof ApiError ? error.code : 'username_recovery_delivery_failed',
      requestId,
    }))
  }

  return json({ accepted: true, message: usernameRecoveryAcceptedMessage, requestId }, 202)
}

async function sendLoginInstructions(
  environment: Environment,
  target: LoginEmailTarget,
  temporaryPassword: string,
) {
  const to = requireApprovedEmployeeEmail(environment, target)

  const appUrl = environment.SYGSHIFT_PUBLIC_APP_URL?.trim() || defaultAppUrl
  const message = buildLoginInstructionsEmail(target, temporaryPassword, appUrl)
  const result = await sendAuditedEmail(environment, to, message, {
    notificationType: 'login_instructions',
    relatedRecordId: target.employeeId,
    relatedRecordType: 'employee',
  })
  if (result.suppressed.length > 0) {
    throw new ApiError('email_recipient_suppressed', 409, 'Email was suppressed because the recipient domain is temporarily blocked.')
  }
  if (result.failed.length > 0) throw new ApiError('email_delivery_failed', 502, result.failed[0].error)
}

async function sendWelcomeEmail(
  environment: Environment,
  target: LoginEmailTarget,
): Promise<unknown> {
  const to = requireApprovedEmployeeEmail(environment, target)

  const appUrl = environment.SYGSHIFT_PUBLIC_APP_URL?.trim() || defaultAppUrl
  const message = buildWelcomeEmail(target, appUrl)
  const result = await sendAuditedEmail(environment, to, message, {
    notificationType: 'welcome_email',
    relatedRecordId: target.employeeId,
    relatedRecordType: 'employee',
  }, defaultSupportEmail)
  if (result.suppressed.length > 0) {
    throw new ApiError('email_recipient_suppressed', 409, 'Email was suppressed because the recipient domain is temporarily blocked.')
  }
  if (result.failed.length > 0) throw new ApiError('email_delivery_failed', 502, result.failed[0].error)
  return result
}

async function recordOnboardingDelivery(
  config: NonNullable<ReturnType<typeof configuredSupabase>>,
  actorId: string,
  caseId: string,
  deliveryKind: 'welcome' | 'account_setup',
  status: 'sent' | 'failed',
  error: string | null,
  reason: string,
) {
  return callRpc(
    { serviceRoleKey: config.serviceRoleKey, url: config.url },
    'service_hr_onboarding_record_delivery',
    {
      target_actor_id: actorId,
      target_case_id: caseId,
      target_kind: deliveryKind,
      target_error: error,
      target_reason: reason,
      target_status: status,
    },
    config.serviceRoleKey,
  )
}

async function handleAccountMfaRecoveryApi(request: Request, environment: Environment, requestId: string): Promise<Response> {
  if (request.method !== 'POST') return errorJson('method_not_allowed', requestId, 405)
  const session = await requireAuthenticatedSession(request, environment)
  const body = await readJsonBody(request)
  const target = await callRpc<AuthTarget>(
    { serviceRoleKey: session.config.serviceRoleKey, url: session.config.url },
    'service_get_employee_auth_target',
    { target_employee_id: session.context.employee_id },
    session.config.serviceRoleKey,
  )
  if (!target?.existingAuthUserId) throw new ApiError('employee_login_missing', 422, 'This employee does not have a login account.')

  const url = new URL(request.url)
  if (url.pathname === '/api/v1/account/mfa-recovery-codes') {
    if (!session.context.has_mfa || accessTokenAssuranceLevel(session.token) !== 'aal2') {
      throw new ApiError('aal2_required', 403, 'Verify your authenticator code before generating recovery codes.')
    }

    const rawCodes = Array.from({ length: 10 }, () => generateRecoveryCode())
    const records: MfaRecoveryCodeRecord[] = await Promise.all(rawCodes.map(async (code) => ({
      hash: await sha256Hex(code),
      hint: `****${code.slice(-4)}`,
    })))
    const batchId = crypto.randomUUID()
    const expiresAt = new Date(Date.now() + 365 * 24 * 60 * 60 * 1000).toISOString()
    await callRpc(
      { serviceRoleKey: session.config.serviceRoleKey, url: session.config.url },
      'service_replace_mfa_recovery_codes',
      {
        target_batch_id: batchId,
        target_codes: records,
        target_employee_id: session.context.employee_id,
        target_expires_at: expiresAt,
        target_request_id: requestId,
      },
      session.config.serviceRoleKey,
    )
    return json({ batchId, codes: rawCodes, expiresAt, requestId })
  }

  if (url.pathname === '/api/v1/account/mfa-recovery') {
    const suppliedCode = typeof body.code === 'string' ? normalizeRecoveryCode(body.code) : ''
    if (!suppliedCode) throw new ApiError('invalid_recovery_code', 422, 'Enter a valid SygShift recovery code.')
    const consumed = await callRpc<{ consumed?: boolean }>(
      { serviceRoleKey: session.config.serviceRoleKey, url: session.config.url },
      'service_consume_mfa_recovery_code',
      {
        target_code_hash: await sha256Hex(suppliedCode),
        target_employee_id: session.context.employee_id,
        target_request_id: requestId,
      },
      session.config.serviceRoleKey,
    )
    if (!consumed.consumed) throw new ApiError('invalid_recovery_code', 422, 'The recovery code is invalid, expired, or already used.')

    const factors = await listAuthUserMfaFactors(session.config, target.existingAuthUserId)
    for (const factor of factors) await deleteAuthUserMfaFactor(session.config, target.existingAuthUserId, factor.id)
    const resetRecord = await callRpc<{ trustedDevicesRevoked?: number }>(
      { serviceRoleKey: session.config.serviceRoleKey, url: session.config.url },
      'service_record_employee_mfa_reset',
      {
        target_actor_employee_id: session.context.employee_id,
        target_auth_user_id: target.existingAuthUserId,
        target_employee_id: session.context.employee_id,
        target_factor_count: factors.length,
        target_request_id: requestId,
      },
      session.config.serviceRoleKey,
    )
    return json({ factorsRemoved: factors.length, requestId, trustedDevicesRevoked: resetRecord.trustedDevicesRevoked ?? 0 })
  }

  return errorJson('not_found', requestId, 404)
}

function securityKeySummary(record: SecurityKeyCredentialRecord): Record<string, unknown> {
  return {
    backedUp: record.backedUp,
    createdAt: record.createdAt,
    credentialId: record.credentialId,
    deviceType: record.deviceType,
    id: record.id,
    label: record.label,
    lastUsedAt: record.lastUsedAt,
    transports: record.transports,
  }
}

function securityKeyPilotEligible(environment: Environment, username: string): boolean {
  return isSecurityKeyPilotEligible(
    environment.SYGSHIFT_SECURITY_KEYS_ENABLED,
    environment.SYGSHIFT_SECURITY_KEY_PILOT_USERNAMES,
    username,
  )
}

function requireSecurityKeyPilot(environment: Environment, username: string): void {
  if (!securityKeyPilotEligible(environment, username)) {
    throw new ApiError('security_key_pilot_unavailable', 403, 'Security-key access is not enabled for this account.')
  }
}

function asSecurityKeyResponse(value: unknown, field: string): RegistrationResponseJSON | AuthenticationResponseJSON {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new ApiError('invalid_security_key_response', 422, `The ${field} security-key response was invalid.`)
  }
  const candidate = value as { id?: unknown; response?: unknown; type?: unknown }
  if (typeof candidate.id !== 'string' || candidate.type !== 'public-key' || !candidate.response || typeof candidate.response !== 'object') {
    throw new ApiError('invalid_security_key_response', 422, `The ${field} security-key response was invalid.`)
  }
  return value as RegistrationResponseJSON | AuthenticationResponseJSON
}

async function listSecurityKeyCredentials(
  config: { serviceRoleKey: string; url: string },
  employeeId: string,
): Promise<SecurityKeyCredentialRecord[]> {
  const records = await callRpc<SecurityKeyCredentialRecord[] | null>(
    config,
    'service_list_webauthn_credentials',
    { target_employee_id: employeeId },
    config.serviceRoleKey,
  )
  return Array.isArray(records) ? records : []
}

async function handleAccountSecurityKeysApi(
  request: Request,
  environment: Environment,
  requestId: string,
): Promise<Response> {
  const session = await requireAuthenticatedSession(request, environment)
  const url = new URL(request.url)
  const serviceConfig = { serviceRoleKey: session.config.serviceRoleKey, url: session.config.url }
  const featureEnabled = securityKeyFeatureEnabled(environment.SYGSHIFT_SECURITY_KEYS_ENABLED)
  const pilotEligible = securityKeyPilotEligible(environment, session.context.username)
  const credentials = pilotEligible
    ? await listSecurityKeyCredentials(serviceConfig, session.context.employee_id)
    : []
  const registrationOptionsPath = '/api/v1/account/security-keys/registration/options'
  const registrationVerifyPath = '/api/v1/account/security-keys/registration/verify'
  const authenticationOptionsPath = '/api/v1/account/security-keys/authentication/options'
  const authenticationVerifyPath = '/api/v1/account/security-keys/authentication/verify'

  if (url.pathname === '/api/v1/account/security-keys') {
    if (request.method !== 'GET') return errorJson('method_not_allowed', requestId, 405)
    return json({ featureEnabled, keys: credentials.map(securityKeySummary), pilotEligible, requestId })
  }

  if (url.pathname === registrationOptionsPath) {
    if (request.method !== 'POST') return errorJson('method_not_allowed', requestId, 405)
    requireSecurityKeyPilot(environment, session.context.username)
    requireRawAal2(session.token)
    await requireMaintenanceWriteAccess(serviceConfig, 'user_accounts')
    if (credentials.length >= 5) throw new ApiError('security_key_limit_reached', 409, 'A maximum of five active security keys is allowed.')
    const body = await readJsonBody(request)
    const label = typeof body.label === 'string' ? body.label.trim() : ''
    if (!label || label.length > 60) throw new ApiError('security_key_label_required', 422, 'Enter a key name no longer than 60 characters.')
    const rpID = webAuthnRpId(request)
    const userID = new TextEncoder().encode(session.context.employee_id)
    const options = await generateRegistrationOptions({
      attestationType: 'none',
      authenticatorSelection: {
        authenticatorAttachment: 'cross-platform',
        residentKey: 'discouraged',
        userVerification: 'required',
      },
      excludeCredentials: credentials.map((credential) => ({
        id: credential.credentialId,
        transports: credential.transports,
      })),
      preferredAuthenticatorType: 'securityKey',
      rpID,
      rpName: 'SygShift',
      supportedAlgorithmIDs: [-7, -257],
      timeout: 90_000,
      userDisplayName: session.context.display_name,
      userID,
      userName: session.context.username,
    })
    const challengeRecord = await callRpc<{ id: string; expiresAt: string }>(
      serviceConfig,
      'service_store_webauthn_challenge',
      {
        target_challenge: options.challenge,
        target_employee_id: session.context.employee_id,
        target_purpose: 'registration',
      },
      session.config.serviceRoleKey,
    )
    return json({ challengeId: challengeRecord.id, expiresAt: challengeRecord.expiresAt, label, options, requestId })
  }

  if (url.pathname === registrationVerifyPath) {
    if (request.method !== 'POST') return errorJson('method_not_allowed', requestId, 405)
    requireSecurityKeyPilot(environment, session.context.username)
    requireRawAal2(session.token)
    await requireMaintenanceWriteAccess(serviceConfig, 'user_accounts')
    const body = await readWebAuthnBody(request)
    const challengeId = typeof body.challengeId === 'string' ? body.challengeId : ''
    const label = typeof body.label === 'string' ? body.label.trim() : ''
    if (!/^[0-9a-f-]{36}$/i.test(challengeId) || !label || label.length > 60) {
      throw new ApiError('invalid_security_key_request', 422, 'The security-key registration request was invalid.')
    }
    const response = asSecurityKeyResponse(body.response, 'registration') as RegistrationResponseJSON
    const challenge = await callRpc<SecurityKeyChallengeRecord>(
      serviceConfig,
      'service_consume_webauthn_challenge',
      {
        target_challenge_id: challengeId,
        target_employee_id: session.context.employee_id,
        target_purpose: 'registration',
      },
      session.config.serviceRoleKey,
    )
    let verification
    try {
      verification = await verifyRegistrationResponse({
        expectedChallenge: challenge.challenge,
        expectedOrigin: expectedWebAuthnOrigins(request),
        expectedRPID: webAuthnRpId(request),
        requireUserPresence: true,
        requireUserVerification: true,
        response,
        supportedAlgorithmIDs: [-7, -257],
      })
    } catch {
      throw new ApiError('security_key_verification_failed', 422, 'The security key could not be verified. Start again and touch the key when prompted.')
    }
    if (!verification.verified || !verification.registrationInfo) {
      throw new ApiError('security_key_verification_failed', 422, 'The security key could not be verified.')
    }
    const info = verification.registrationInfo
    await callRpc<Record<string, unknown>>(
      serviceConfig,
      'service_store_webauthn_credential',
      {
        target_backed_up: info.credentialBackedUp,
        target_counter: info.credential.counter,
        target_credential_id: info.credential.id,
        target_device_type: info.credentialDeviceType,
        target_employee_id: session.context.employee_id,
        target_label: label,
        target_public_key: encodeBase64Url(info.credential.publicKey),
        target_request_id: requestId,
        target_transports: response.response.transports ?? info.credential.transports ?? [],
        target_webauthn_user_id: encodeBase64Url(new TextEncoder().encode(session.context.employee_id)),
      },
      session.config.serviceRoleKey,
    )
    const storedCredentials = await listSecurityKeyCredentials(serviceConfig, session.context.employee_id)
    const stored = storedCredentials.find((credential) => credential.credentialId === info.credential.id)
    if (!stored) throw new ApiError('security_key_store_failed', 500, 'The security key was verified but could not be loaded. Try again.')
    await sendSecurityKeyChangeNotice(environment, session.context.employee_id, 'added', stored.label, stored.id)
    return json({ key: securityKeySummary(stored), requestId, verified: true })
  }

  if (url.pathname === authenticationOptionsPath) {
    if (request.method !== 'POST') return errorJson('method_not_allowed', requestId, 405)
    requireSecurityKeyPilot(environment, session.context.username)
    if (credentials.length === 0) throw new ApiError('security_key_not_registered', 404, 'No security key is registered for this account.')
    const options = await generateAuthenticationOptions({
      allowCredentials: credentials.map((credential) => ({
        id: credential.credentialId,
        transports: credential.transports,
      })),
      rpID: webAuthnRpId(request),
      timeout: 90_000,
      userVerification: 'required',
    })
    const challengeRecord = await callRpc<{ id: string; expiresAt: string }>(
      serviceConfig,
      'service_store_webauthn_challenge',
      {
        target_challenge: options.challenge,
        target_employee_id: session.context.employee_id,
        target_purpose: 'authentication',
      },
      session.config.serviceRoleKey,
    )
    return json({ challengeId: challengeRecord.id, expiresAt: challengeRecord.expiresAt, options, requestId })
  }

  if (url.pathname === authenticationVerifyPath) {
    if (request.method !== 'POST') return errorJson('method_not_allowed', requestId, 405)
    requireSecurityKeyPilot(environment, session.context.username)
    const body = await readWebAuthnBody(request)
    const challengeId = typeof body.challengeId === 'string' ? body.challengeId : ''
    if (!/^[0-9a-f-]{36}$/i.test(challengeId)) throw new ApiError('invalid_security_key_request', 422, 'The security-key request was invalid.')
    const response = asSecurityKeyResponse(body.response, 'authentication') as AuthenticationResponseJSON
    const credentialRecord = credentials.find((credential) => credential.credentialId === response.id)
    if (!credentialRecord) throw new ApiError('security_key_not_registered', 404, 'That security key is not registered for this account.')
    const challenge = await callRpc<SecurityKeyChallengeRecord>(
      serviceConfig,
      'service_consume_webauthn_challenge',
      {
        target_challenge_id: challengeId,
        target_employee_id: session.context.employee_id,
        target_purpose: 'authentication',
      },
      session.config.serviceRoleKey,
    )
    const storedCredential: WebAuthnCredential = {
      counter: Number(credentialRecord.counter),
      id: credentialRecord.credentialId,
      publicKey: decodeBase64Url(credentialRecord.publicKey),
      transports: credentialRecord.transports,
    }
    let verification
    try {
      verification = await verifyAuthenticationResponse({
        credential: storedCredential,
        expectedChallenge: challenge.challenge,
        expectedOrigin: expectedWebAuthnOrigins(request),
        expectedRPID: webAuthnRpId(request),
        requireUserVerification: true,
        response,
      })
    } catch {
      throw new ApiError('security_key_verification_failed', 422, 'The security key could not be verified. Start again and touch the key when prompted.')
    }
    if (!verification.verified || !verification.authenticationInfo.userVerified) {
      throw new ApiError('security_key_verification_failed', 422, 'The security key could not be verified.')
    }
    await callRpc(
      serviceConfig,
      'service_update_webauthn_counter',
      {
        target_counter: verification.authenticationInfo.newCounter,
        target_credential_id: credentialRecord.credentialId,
        target_employee_id: session.context.employee_id,
      },
      session.config.serviceRoleKey,
    )
    const claims = accessTokenClaims(session.token)
    const authSessionId = claims?.session_id
    const jwtExpiresAt = typeof claims?.exp === 'number' ? claims.exp * 1000 : 0
    if (!authSessionId || !/^[0-9a-f-]{36}$/i.test(authSessionId) || jwtExpiresAt <= Date.now()) {
      throw new ApiError('security_key_session_unavailable', 401, 'Sign in again before using the security key.')
    }
    const rawToken = generateOpaqueToken()
    const expiresAt = new Date(Date.now() + 12 * 60 * 60 * 1000).toISOString()
    await callRpc(
      serviceConfig,
      'service_issue_security_key_session',
      {
        target_auth_session_id: authSessionId,
        target_employee_id: session.context.employee_id,
        target_expires_at: expiresAt,
        target_request_id: requestId,
        target_token_hash: await sha256Hex(rawToken),
      },
      session.config.serviceRoleKey,
    )
    return json({ expiresAt, key: securityKeySummary(credentialRecord), requestId, securityKeyToken: rawToken, verified: true })
  }

  const keyId = url.pathname.match(/^\/api\/v1\/account\/security-keys\/([0-9a-f-]{36})$/i)?.[1]
  if (keyId) {
    requireSecurityKeyPilot(environment, session.context.username)
    requireRawAal2(session.token)
    await requireMaintenanceWriteAccess(serviceConfig, 'user_accounts')
    if (request.method === 'PATCH') {
      const body = await readJsonBody(request)
      const label = typeof body.label === 'string' ? body.label.trim() : ''
      if (!label || label.length > 60) throw new ApiError('security_key_label_required', 422, 'Enter a key name no longer than 60 characters.')
      await callRpc(
        serviceConfig,
        'service_rename_webauthn_credential',
        {
          target_credential_record_id: keyId,
          target_employee_id: session.context.employee_id,
          target_label: label,
          target_request_id: requestId,
        },
        session.config.serviceRoleKey,
      )
      const renamed = (await listSecurityKeyCredentials(serviceConfig, session.context.employee_id))
        .find((credential) => credential.id === keyId)
      if (!renamed) throw new ApiError('security_key_not_found', 404, 'The security key was not found.')
      return json({ key: securityKeySummary(renamed), requestId })
    }
    if (request.method !== 'DELETE') return errorJson('method_not_allowed', requestId, 405)
    const key = credentials.find((credential) => credential.id === keyId)
    if (!key) throw new ApiError('security_key_not_found', 404, 'The security key was not found.')
    const result = await callRpc<Record<string, unknown>>(
      serviceConfig,
      'service_revoke_webauthn_credential',
      {
        target_credential_record_id: keyId,
        target_employee_id: session.context.employee_id,
        target_request_id: requestId,
      },
      session.config.serviceRoleKey,
    )
    await sendSecurityKeyChangeNotice(environment, session.context.employee_id, 'removed', key.label, key.id)
    return json({ ...result, requestId })
  }

  return errorJson('not_found', requestId, 404)
}

function verifiedImageType(bytes: Uint8Array, contentType: string): 'image/jpeg' | 'image/png' | null {
  if (
    contentType === 'image/png'
    && bytes.length >= 8
    && bytes[0] === 0x89
    && bytes[1] === 0x50
    && bytes[2] === 0x4e
    && bytes[3] === 0x47
    && bytes[4] === 0x0d
    && bytes[5] === 0x0a
    && bytes[6] === 0x1a
    && bytes[7] === 0x0a
  ) return 'image/png'
  if (contentType === 'image/jpeg' && bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return 'image/jpeg'
  }
  return null
}

function storageObjectUrl(config: { url: string }, path: string): string {
  return `${config.url}/storage/v1/object/employee-photos/${path.split('/').map(encodeURIComponent).join('/')}`
}

async function deleteStoredPhoto(
  config: { serviceRoleKey: string; url: string },
  path: string | null | undefined,
): Promise<void> {
  if (!path) return
  const response = await fetch(storageObjectUrl(config, path), {
    headers: {
      apikey: config.serviceRoleKey,
      authorization: `Bearer ${config.serviceRoleKey}`,
    },
    method: 'DELETE',
  })
  if (!response.ok && response.status !== 404) throw new Error('The previous profile photo could not be removed.')
}

async function handleMyAccountApi(request: Request, environment: Environment, requestId: string): Promise<Response> {
  const session = await requireAuthenticatedSession(request, environment)
  const url = new URL(request.url)
  const serviceConfig = { serviceRoleKey: session.config.serviceRoleKey, url: session.config.url }

  if (url.pathname === '/api/v1/account/photo') {
    const currentPath = await callRpc<string | null>(
      serviceConfig,
      'service_get_employee_photo_path',
      { target_employee_id: session.context.employee_id },
      session.config.serviceRoleKey,
    )

    if (request.method === 'GET') {
      if (!currentPath) return errorJson('profile_photo_not_found', requestId, 404, 'No profile photo is on file.')
      const stored = await fetch(storageObjectUrl(session.config, currentPath), {
        headers: {
          apikey: session.config.serviceRoleKey,
          authorization: `Bearer ${session.config.serviceRoleKey}`,
        },
      })
      if (!stored.ok) return errorJson('profile_photo_not_found', requestId, 404, 'The profile photo could not be loaded.')
      const headers = new Headers()
      headers.set('cache-control', 'private, no-store')
      headers.set('content-type', stored.headers.get('content-type') || 'application/octet-stream')
      return new Response(stored.body, { headers })
    }

    if (request.method === 'DELETE') {
      await requireMaintenanceWriteAccess(serviceConfig, 'user_accounts')
      await callRpc(
        serviceConfig,
        'service_update_employee_photo',
        { target_employee_id: session.context.employee_id, target_photo_path: null },
        session.config.serviceRoleKey,
      )
      await deleteStoredPhoto(session.config, currentPath).catch(() => undefined)
      return json({ removed: true, requestId })
    }

    if (request.method !== 'PUT') return errorJson('method_not_allowed', requestId, 405)
    await requireMaintenanceWriteAccess(serviceConfig, 'user_accounts')
    const contentLength = Number(request.headers.get('content-length') || 0)
    if (contentLength > 5 * 1024 * 1024) throw new ApiError('profile_photo_too_large', 413, 'Choose a JPG or PNG photo no larger than 5 MB.')
    const suppliedType = request.headers.get('content-type')?.split(';')[0].trim().toLowerCase() || ''
    const buffer = await request.arrayBuffer()
    if (buffer.byteLength === 0 || buffer.byteLength > 5 * 1024 * 1024) {
      throw new ApiError('profile_photo_too_large', 413, 'Choose a JPG or PNG photo no larger than 5 MB.')
    }
    const imageType = verifiedImageType(new Uint8Array(buffer), suppliedType)
    if (!imageType) throw new ApiError('profile_photo_invalid', 422, 'The selected file must be a valid JPG or PNG image.')

    const extension = imageType === 'image/png' ? 'png' : 'jpg'
    const newPath = `${session.context.employee_id}/${crypto.randomUUID()}.${extension}`
    const uploaded = await fetch(storageObjectUrl(session.config, newPath), {
      body: buffer,
      headers: {
        apikey: session.config.serviceRoleKey,
        authorization: `Bearer ${session.config.serviceRoleKey}`,
        'content-type': imageType,
        'x-upsert': 'false',
      },
      method: 'POST',
    })
    if (!uploaded.ok) throw new ApiError('profile_photo_upload_failed', 502, 'The profile photo could not be saved.')

    try {
      await callRpc(
        serviceConfig,
        'service_update_employee_photo',
        { target_employee_id: session.context.employee_id, target_photo_path: newPath },
        session.config.serviceRoleKey,
      )
    } catch (error) {
      await deleteStoredPhoto(session.config, newPath).catch(() => undefined)
      throw error
    }
    await deleteStoredPhoto(session.config, currentPath).catch(() => undefined)
    return json({ saved: true, requestId })
  }

  if (url.pathname === '/api/v1/account/email-verification/request') {
    if (request.method !== 'POST') return errorJson('method_not_allowed', requestId, 405)
    await requireMaintenanceWriteAccess(serviceConfig, 'user_accounts')
    const body = await readJsonBody(request)
    const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : ''
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) {
      throw new ApiError('invalid_personal_email', 422, 'Enter a valid personal email address.')
    }
    if (isBlockedEmailRecipient(environment, email)) {
      throw new ApiError('company_email_not_allowed', 422, 'Use a personal email address. Company-domain delivery is currently disabled.')
    }
    const rawToken = `${crypto.randomUUID()}${crypto.randomUUID().replaceAll('-', '')}`
    const tokenHash = await sha256Hex(rawToken)
    const expiresAt = new Date(Date.now() + 60 * 60 * 1000).toISOString()
    await callRpc(
      serviceConfig,
      'service_create_email_verification',
      {
        target_email: email,
        target_employee_id: session.context.employee_id,
        target_expires_at: expiresAt,
        target_token_hash: tokenHash,
      },
      session.config.serviceRoleKey,
    )
    const appUrl = environment.SYGSHIFT_PUBLIC_APP_URL?.trim() || defaultAppUrl
    const verificationUrl = `${appUrl}/account?verify=${encodeURIComponent(rawToken)}`
    const delivery = await sendAuditedEmail(environment, email, {
      subject: 'Verify your SygShift personal email',
      text: `Confirm this personal email for your SygShift account: ${verificationUrl}\n\nThis link expires in one hour. If you did not request this change, no action is required.`,
    }, {
      notificationType: 'personal_email_verification',
      relatedRecordId: session.context.employee_id,
      relatedRecordType: 'employee',
    }, defaultSupportEmail)
    if (delivery.failed.length) throw new ApiError('email_delivery_failed', 502, delivery.failed[0].error)
    if (delivery.suppressed.length) throw new ApiError('email_recipient_suppressed', 409, 'That email address cannot receive SygShift messages right now.')
    return json({ expiresAt, requestId, sent: true })
  }

  if (url.pathname === '/api/v1/account/email-verification/confirm') {
    if (request.method !== 'POST') return errorJson('method_not_allowed', requestId, 405)
    const body = await readJsonBody(request)
    const token = typeof body.token === 'string' ? body.token.trim() : ''
    if (token.length < 40) throw new ApiError('invalid_verification_token', 422, 'This verification link is invalid or has expired.')
    const verified = await callRpc<{ employeeId?: string }>(
      serviceConfig,
      'service_confirm_email_verification',
      {
        target_employee_id: session.context.employee_id,
        target_token_hash: await sha256Hex(token),
      },
      session.config.serviceRoleKey,
    )
    if (verified.employeeId !== session.context.employee_id) {
      throw new ApiError('verification_account_mismatch', 403, 'Sign in to the account that requested this email change.')
    }
    return json({ requestId, verified: true })
  }

  return errorJson('not_found', requestId, 404)
}

async function handleAdminUsersApi(request: Request, environment: Environment, requestId: string): Promise<Response> {
  const url = new URL(request.url)
  const chosenPasswordMatch = /^\/api\/v1\/admin\/users\/([0-9a-f-]{36})\/password$/i.exec(url.pathname)
  const isNewUserInviteRequest = url.pathname === '/api/v1/admin/users/login-emails'
    || /^\/api\/v1\/admin\/users\/[0-9a-f-]{36}\/(?:login-email|welcome-email)$/i.test(url.pathname)
  const isPasswordResetRequest = /^\/api\/v1\/admin\/users\/[0-9a-f-]{36}\/password-reset$/i.test(url.pathname)
  let admin: Awaited<ReturnType<typeof requireAdminMfa>>
  try {
    admin = await requireAdminMfa(
      request,
      environment,
      isNewUserInviteRequest
        ? 'admin.users.invite'
        : isPasswordResetRequest || chosenPasswordMatch
          ? 'admin.users.password_reset'
          : 'admin.users.manage',
    )
  } catch (error) {
    if (error instanceof Response) {
      const payload = await error.json().catch(() => ({ error: 'auth_failed' })) as { error?: string }
      return errorJson(payload.error ?? 'auth_failed', requestId, error.status)
    }
    throw error
  }

  if (request.method !== 'GET') {
    await requireMaintenanceWriteAccess(
      { serviceRoleKey: admin.config.serviceRoleKey, url: admin.config.url },
      'user_accounts',
    )
  }

  const body = request.method === 'GET' ? {} : await readJsonBody(request)

  if (url.pathname === '/api/v1/admin/users/test-accounts/access') {
    if (request.method !== 'POST') return errorJson('method_not_allowed', requestId, 405)
    if (admin.context.role !== 'admin' || !admin.context.active) return errorJson('training_admin_required', requestId, 403)
    const result = await manageTrainingAccess(body, fields => callRpc(admin.config, 'admin_training_access', fields,
      admin.token, forwardedAssuranceHeaders(request), AbortSignal.timeout(8_000)))
    return json(result.body, result.status)
  }

  if (url.pathname === '/api/v1/admin/users/test-accounts') {
    if (request.method !== 'POST') return errorJson('method_not_allowed', requestId, 405)
    if (admin.context.role !== 'admin' || !admin.context.active) return errorJson('training_admin_required', requestId, 403)
    const { serviceRoleKey, url: endpoint } = admin.config
    const result = await provisionTrainingAccount(body, {
      actorId: admin.context.employee_id,
      validPassword: (password, username) => !validateSuppliedTemporaryPassword(password, username).length,
      prepare: fields => callRpc(admin.config, 'admin_prepare_timed_training_account', fields, admin.token,
        forwardedAssuranceHeaders(request), AbortSignal.timeout(8_000)),
      finish: fields => callRpc({ url: endpoint, serviceRoleKey }, 'service_finish_training_account',
        fields, serviceRoleKey, undefined, AbortSignal.timeout(6_000)),
      create: fields => supabaseJson(endpoint + '/auth/v1/admin/users', {
        method: 'POST', redirect: 'manual', signal: AbortSignal.timeout(8_000),
        headers: { apikey: serviceRoleKey, authorization: 'Bearer ' + serviceRoleKey, 'content-type': 'application/json' },
        body: JSON.stringify(fields),
      }),
    })
    return json(result.body, result.status)
  }

  if (chosenPasswordMatch) {
    if (!['GET', 'POST'].includes(request.method)) return errorJson('method_not_allowed', requestId, 405)
    const employeeId = chosenPasswordMatch[1]
    const passwordCanaryId = environment.SYGSHIFT_ADMIN_SET_PASSWORD_CANARY_EMPLOYEE_ID?.trim()
    const passwordSetEnabled = environment.SYGSHIFT_ADMIN_SET_PASSWORD_ENABLED === 'true'
      && (!passwordCanaryId || (validUuid(passwordCanaryId) && passwordCanaryId.toLowerCase() === employeeId.toLowerCase()))
    // Rollback disables new credentials, not truthful status or protected
    // resolution of an operation whose provider request already started.
    if (!passwordSetEnabled && request.method === 'POST' && body.action !== 'confirm' && body.action !== 'cancel') {
      return errorJson('admin_set_password_disabled', requestId, 503, 'New Admin-set passwords are awaiting approved activation.')
    }
    const claims = accessTokenClaims(admin.token)
    if (!claims?.session_id || !validUuid(claims.session_id)) throw new ApiError('auth_required', 401, 'An active Admin session is required.')
    const actor: PasswordSetActor = { actorEmployeeId: admin.context.employee_id, actorAuthSessionId: claims.session_id }
    const serviceConfig = { serviceRoleKey: admin.config.serviceRoleKey, url: admin.config.url }
    const dependencies = {
      rpc: (name: string, payload: Record<string, unknown>) => callRpc<unknown>(serviceConfig, name, { target_payload: payload }, serviceConfig.serviceRoleKey),
      digest: sha256Hex,
      replacePassword: async (authUserId: string, password: string, operationId: string): Promise<{ outcome: 'confirmed' | 'known_failed' | 'unknown', authUserId?: string }> => {
        const authHeaders = { apikey: serviceConfig.serviceRoleKey, authorization: `Bearer ${serviceConfig.serviceRoleKey}`, 'content-type': 'application/json' }
        const verifiedReceipt = (payload: unknown): boolean => {
          const response = payload as { id?: unknown, app_metadata?: Record<string, unknown>, user?: { id?: unknown, app_metadata?: Record<string, unknown> } } | null
          const user = response?.user ?? response
          return user?.id === authUserId && user.app_metadata?.sygshift_password_set_operation_id === operationId
        }
        try {
          // Auth atomically writes this protected nonsecret receipt marker with
          // the password. Its metadata merge preserves other keys. Never unban,
          // change roles/factors, confirm email or send a recovery link.
          const response = await fetch(`${serviceConfig.url}/auth/v1/admin/users/${encodeURIComponent(authUserId)}`, {
            method: 'PUT', redirect: 'manual', signal: AbortSignal.timeout(10_000),
            headers: authHeaders,
            body: JSON.stringify({ password, app_metadata: { sygshift_password_set_operation_id: operationId } }),
          })
          if (!response.ok && [400, 401, 403, 404, 422].includes(response.status)) return { outcome: 'known_failed' }
          if (response.ok && verifiedReceipt(await response.json().catch(() => null))) return { outcome: 'confirmed', authUserId }
        } catch { /* Inspect the exact nonsecret marker once; never repeat PUT. */ }
        try {
          const readback = await fetch(`${serviceConfig.url}/auth/v1/admin/users/${encodeURIComponent(authUserId)}`, { headers: authHeaders, redirect: 'manual', signal: AbortSignal.timeout(10_000) })
          if (readback.ok && verifiedReceipt(await readback.json().catch(() => null))) return { outcome: 'confirmed', authUserId }
        } catch { /* Unknown remains unknown; no credential write is retried. */ }
        return { outcome: 'unknown' }
      },
    }
    if (request.method === 'GET') {
      const operationId = url.searchParams.get('operationId') ?? undefined
      if (operationId && !validUuid(operationId)) throw new ApiError('invalid_password_request', 422, 'The password request reference is invalid.')
      let latestOperation
      try {
        latestOperation = await readEmployeePasswordSet(dependencies, actor, employeeId, operationId)
      } catch (error) {
        // Before this staged migration is installed, an off feature may have no
        // status reader yet. Do not hide real authorization, timeout, or data errors.
        if (passwordSetEnabled || !(error instanceof SupabaseRequestError)
          || error.operation !== 'service_get_employee_password_set' || !['PGRST202', '42883'].includes(error.code ?? '')) throw error
        latestOperation = null
      }
      return json({ ok: true, enabled: passwordSetEnabled, latestOperation })
    }
    const idempotencyKey = request.headers.get('idempotency-key')?.trim().toLowerCase() ?? ''
    const username = typeof body.confirmationUsername === 'string' ? body.confirmationUsername.trim().toLowerCase().replace(/^@/, '') : ''
    const reason = typeof body.reason === 'string' ? body.reason.trim() : ''
    const confirming = body.action === 'confirm'
    const canceling = body.action === 'cancel'
    if (!validUuid(idempotencyKey) || !/^[a-z0-9._-]{2,80}$/.test(username)
      || (confirming || canceling ? typeof body.operationId !== 'string' || !validUuid(body.operationId)
        : (body.action !== undefined && body.action !== 'set') || typeof body.password !== 'string'
          || new TextEncoder().encode(body.password).length > 72 || validateSuppliedTemporaryPassword(body.password, username).length > 0
          || typeof body.requireChangeAtNextLogin !== 'boolean')
      || reason.length < 12 || reason.length > 1000) {
      throw new ApiError('invalid_password_request', 422, 'Review the username, reason, password policy and next-login choice.')
    }
    const proof = await requireRecentDocumentMfa(request, admin)
    const verifiedAt = Date.parse(proof.verifiedAt)
    if (!Number.isFinite(verifiedAt) || verifiedAt < Date.now() - 5 * 60_000 || verifiedAt > Date.now() + 30_000) {
      throw new ApiError('recent_password_mfa_required', 403, 'Verify your authenticator or security key again before setting this password.')
    }
    actor.recentMfaAt = proof.verifiedAt
    actor.mfaMethod = proof.method
    actor.securityKeyTokenHash = proof.method === 'security_key' ? await sha256Hex(request.headers.get('x-sygshift-security-key')?.trim() ?? '') : null
    const operation = canceling
      ? await cancelEmployeePasswordSet(dependencies, actor, employeeId, body.operationId as string, username, reason)
      : confirming ? await confirmEmployeePasswordSet(dependencies, actor, employeeId, body.operationId as string, username)
      : await setEmployeePassword(dependencies, actor, { employeeId, confirmationUsername: username,
        password: body.password as string, requireChangeAtNextLogin: body.requireChangeAtNextLogin as boolean, reason, idempotencyKey })
    const completed = operation.status === 'confirmed' || (canceling && operation.status === 'canceled')
    return json({ ok: completed, enabled: passwordSetEnabled, operation, noEmailSent: true,
      passwordChanged: operation.status === 'confirmed', ...(operation.status === 'confirmed' ? {} : {
        ...(completed ? {} : { error: 'password_set_unconfirmed', detail: 'The password change is not confirmed. Check this request before starting another action.' }),
      }) }, completed ? 200 : 409)
  }
  let usersByEmail: Promise<Map<string, AuthUser>> | null = null
  const getUsersByEmail = (validateResponse = false) => {
    if (!usersByEmail) {
      usersByEmail = listAuthUsers(admin.config, validateResponse).then((users) => new Map(
        users.map((user) => [String(user.email).toLowerCase(), user]),
      ))
    }
    return usersByEmail
  }

  const adminSecurityKeysMatch = /^\/api\/v1\/admin\/users\/([0-9a-f-]{36})\/security-keys(?:\/([0-9a-f-]{36}))?$/i.exec(url.pathname)
  if (adminSecurityKeysMatch) {
    const employeeId = adminSecurityKeysMatch[1]
    const keyId = adminSecurityKeysMatch[2]
    const serviceConfig = { serviceRoleKey: admin.config.serviceRoleKey, url: admin.config.url }
    if (!keyId) {
      if (request.method !== 'GET') return errorJson('method_not_allowed', requestId, 405)
      const target = await callRpc<AuthTarget>(
        serviceConfig,
        'service_get_employee_auth_target',
        { target_employee_id: employeeId },
        serviceConfig.serviceRoleKey,
      )
      const keys = await listSecurityKeyCredentials(serviceConfig, employeeId)
      return json({
        displayName: target.displayName,
        employeeId: target.employeeId,
        keys: keys.map(securityKeySummary),
        requestId,
      })
    }
    if (request.method !== 'DELETE') return errorJson('method_not_allowed', requestId, 405)
    const key = (await listSecurityKeyCredentials(serviceConfig, employeeId))
      .find((credential) => credential.id === keyId)
    if (!key) throw new ApiError('security_key_not_found', 404, 'The security key was not found.')
    const result = await callRpc<Record<string, unknown>>(
      serviceConfig,
      'service_admin_revoke_webauthn_credential',
      {
        target_actor_employee_id: admin.context.employee_id,
        target_credential_record_id: keyId,
        target_employee_id: employeeId,
        target_request_id: requestId,
      },
      admin.config.serviceRoleKey,
    )
    await sendSecurityKeyChangeNotice(environment, employeeId, 'removed', key.label, key.id)
    return json({ ...result, requestId })
  }

  if (url.pathname === '/api/v1/admin/users/provision-missing') {
    if (request.method !== 'POST') return errorJson('method_not_allowed', requestId, 405)

    const targets = await callRpc<AuthTarget[]>(
      { serviceRoleKey: admin.config.serviceRoleKey, url: admin.config.url },
      'service_get_employee_auth_targets',
      { target_include_existing: false },
      admin.config.serviceRoleKey,
    )
    const results = []
    const failures = []

    for (const target of targets) {
      try {
        const result = await provisionOne(admin.config, target, generateTemporaryPassword(), await getUsersByEmail())
        results.push({
          action: result.action,
          displayName: target.displayName,
          role: target.role,
          temporaryPassword: result.password,
          username: target.username,
        })
      } catch (error) {
        failures.push({
          displayName: target.displayName,
          error: error instanceof Error ? error.message : 'Provisioning failed.',
          username: target.username,
        })
      }
    }

    return json({
      failures,
      provisioned: results,
      requestId,
      requestedBy: admin.context.username,
    })
  }

  if (url.pathname === '/api/v1/admin/users/login-emails') {
    if (request.method !== 'POST') return errorJson('method_not_allowed', requestId, 405)

    let targets: LoginEmailTarget[]
    try {
      targets = await callRpc<LoginEmailTarget[]>(
        { serviceRoleKey: admin.config.serviceRoleKey, url: admin.config.url },
        'service_get_employee_login_email_targets',
        { target_include_existing: false },
        admin.config.serviceRoleKey,
      )
      if (!Array.isArray(targets) || !targets.every(isLoginInstructionsTarget)) throw new Error('The employee login targets are invalid.')
    } catch (error) {
      throw loginInstructionsFailure('target_lookup', requestId, error)
    }
    const sent = []
    const failures = []

    for (const target of targets) {
      try {
        requireApprovedEmployeeEmail(environment, target)
        await prepareAndSendLoginInstructions(environment, admin.config, target, generateTemporaryPassword(), getUsersByEmail, requestId)
        sent.push({
          displayName: target.displayName,
          email: target.contactEmail,
          username: target.username,
        })
      } catch (error) {
        failures.push({
          displayName: target?.displayName,
          error: error instanceof Error ? error.message : 'Login email failed.',
          username: target?.username,
          ...(error instanceof LoginInstructionsError ? { code: error.code, requestId, stage: error.stage } : {}),
        })
      }
    }

    return json({
      failures,
      requestId,
      requestedBy: admin.context.username,
      sent,
    })
  }

  const emailMatch = /^\/api\/v1\/admin\/users\/([0-9a-f-]{36})\/login-email$/i.exec(url.pathname)
  if (emailMatch) {
    if (request.method !== 'POST') return errorJson('method_not_allowed', requestId, 405)

    let target: LoginEmailTarget
    try {
      target = await callRpc<LoginEmailTarget>(
        { serviceRoleKey: admin.config.serviceRoleKey, url: admin.config.url },
        'service_get_employee_login_email_target',
        { target_employee_id: emailMatch[1] },
        admin.config.serviceRoleKey,
      )
      if (target && (!isLoginInstructionsTarget(target) || target.employeeId !== emailMatch[1])) throw new Error('The employee login target is invalid.')
    } catch (error) {
      throw loginInstructionsFailure('target_lookup', requestId, error)
    }
    if (!target) throw new ApiError('employee_not_found', 404, 'The employee record was not found.')
    requireApprovedEmployeeEmail(environment, target)

    if ('temporaryPassword' in body && body.temporaryPassword !== null && typeof body.temporaryPassword !== 'string') {
      throw new ApiError('invalid_temporary_password', 400, 'Temporary password must be text.')
    }

    const suppliedPassword = typeof body.temporaryPassword === 'string' ? body.temporaryPassword.trim() : ''
    if (suppliedPassword) {
      const passwordFailures = validateSuppliedTemporaryPassword(suppliedPassword, target.username)
      if (passwordFailures.length > 0) {
        throw new ApiError('temporary_password_rejected', 422, passwordFailures.join(' '))
      }
    }

    const result = await prepareAndSendLoginInstructions(environment, admin.config, target, suppliedPassword || generateTemporaryPassword(), getUsersByEmail, requestId)

    return json({
      action: result.action,
      displayName: target.displayName,
      email: target.contactEmail,
      requestId,
      role: target.role,
      username: target.username,
    })
  }

  const welcomeEmailMatch = /^\/api\/v1\/admin\/users\/([0-9a-f-]{36})\/welcome-email$/i.exec(url.pathname)
  if (welcomeEmailMatch) {
    if (request.method !== 'POST') return errorJson('method_not_allowed', requestId, 405)

    const target = await callRpc<LoginEmailTarget>(
      { serviceRoleKey: admin.config.serviceRoleKey, url: admin.config.url },
      'service_get_employee_login_email_target',
      { target_employee_id: welcomeEmailMatch[1] },
      admin.config.serviceRoleKey,
    )
    if (!target) throw new ApiError('employee_not_found', 404, 'The active employee record was not found.')

    const delivery = await sendWelcomeEmail(environment, target)

    return json({
      delivery,
      displayName: target.displayName,
      email: target.contactEmail,
      requestId,
      username: target.username,
    })
  }

  const passwordResetMatch = /^\/api\/v1\/admin\/users\/([0-9a-f-]{36})\/password-reset$/i.exec(url.pathname)
  if (passwordResetMatch) {
    if (request.method !== 'POST') return errorJson('method_not_allowed', requestId, 405)

    const target = await callRpc<LoginEmailTarget>(
      { serviceRoleKey: admin.config.serviceRoleKey, url: admin.config.url },
      'service_get_employee_login_email_target',
      { target_employee_id: passwordResetMatch[1] },
      admin.config.serviceRoleKey,
    )
    if (!target?.existingAuthUserId) {
      throw new ApiError('employee_login_missing', 422, 'This employee does not have an active login account to reset.')
    }
    const recipient = requireApprovedEmployeeEmail(environment, target)
    const appUrl = (environment.SYGSHIFT_PUBLIC_APP_URL?.trim() || defaultAppUrl).replace(/\/+$/, '')
    const generated = await supabaseJson<GeneratedPasswordRecoveryLink>(`${admin.config.url}/auth/v1/admin/generate_link`, {
      body: JSON.stringify({
        email: target.authEmail,
        redirect_to: `${appUrl}/password-recovery`,
        type: 'recovery',
      }),
      headers: {
        apikey: admin.config.serviceRoleKey,
        authorization: `Bearer ${admin.config.serviceRoleKey}`,
        'content-type': 'application/json',
      },
      method: 'POST',
    })
    let recoveryLink: string
    try {
      recoveryLink = buildApplicationPasswordRecoveryLink(generated, appUrl)
    } catch {
      throw new ApiError('password_reset_link_failed', 502, 'A secure password-reset link could not be generated.')
    }

    const delivery = await sendAuditedEmail(environment, recipient, buildPasswordResetEmail(target, recoveryLink), {
      notificationType: 'password_reset',
      relatedRecordId: target.employeeId,
      relatedRecordType: 'employee',
    }, defaultSupportEmail)
    if (delivery.suppressed.length > 0) throw new ApiError('email_recipient_suppressed', 409, 'The reset email was suppressed by the active recipient safeguards.')
    if (delivery.failed.length > 0) throw new ApiError('email_delivery_failed', 502, delivery.failed[0].error)

    const maskedEmail = maskEmailAddress(recipient)
    await callRpc(
      { serviceRoleKey: admin.config.serviceRoleKey, url: admin.config.url },
      'service_record_employee_password_reset',
      {
        target_actor_employee_id: admin.context.employee_id,
        target_auth_user_id: target.existingAuthUserId,
        target_delivery_email_masked: maskedEmail,
        target_employee_id: target.employeeId,
        target_request_id: requestId,
      },
      admin.config.serviceRoleKey,
    )

    return json({
      displayName: target.displayName,
      email: maskedEmail,
      requestId,
      username: target.username,
    })
  }

  const mfaResetMatch = /^\/api\/v1\/admin\/users\/([0-9a-f-]{36})\/mfa-reset$/i.exec(url.pathname)
  if (mfaResetMatch) {
    if (request.method !== 'POST') return errorJson('method_not_allowed', requestId, 405)

    const target = await callRpc<AuthTarget>(
      { serviceRoleKey: admin.config.serviceRoleKey, url: admin.config.url },
      'service_get_employee_auth_target',
      { target_employee_id: mfaResetMatch[1] },
      admin.config.serviceRoleKey,
    )
    if (!target?.existingAuthUserId) {
      throw new ApiError('employee_login_missing', 422, 'This employee does not have a login account to reset.')
    }

    const factors = await listAuthUserMfaFactors(admin.config, target.existingAuthUserId)
    for (const factor of factors) {
      await deleteAuthUserMfaFactor(admin.config, target.existingAuthUserId, factor.id)
    }

    const recoveryCodesRevoked = await callRpc<number>(
      { serviceRoleKey: admin.config.serviceRoleKey, url: admin.config.url },
      'service_revoke_mfa_recovery_codes',
      {
        target_actor_employee_id: admin.context.employee_id,
        target_employee_id: target.employeeId,
        target_request_id: requestId,
      },
      admin.config.serviceRoleKey,
    )

    const resetRecord = await callRpc<{
      securityKeysRevoked?: number
      securityKeySessionsRevoked?: number
      trustedDevicesRevoked?: number
    }>(
      { serviceRoleKey: admin.config.serviceRoleKey, url: admin.config.url },
      'service_record_employee_mfa_reset',
      {
        target_actor_employee_id: admin.context.employee_id,
        target_auth_user_id: target.existingAuthUserId,
        target_employee_id: target.employeeId,
        target_factor_count: factors.length,
        target_request_id: requestId,
      },
      admin.config.serviceRoleKey,
    )
    if ((resetRecord.securityKeysRevoked ?? 0) > 0) {
      await sendSecurityKeyChangeNotice(
        environment,
        target.employeeId,
        'removed',
        `${resetRecord.securityKeysRevoked} security key${resetRecord.securityKeysRevoked === 1 ? '' : 's'} during an MFA reset`,
        target.employeeId,
      )
    }

    return json({
      displayName: target.displayName,
      factorsRemoved: factors.length,
      recoveryCodesRevoked,
      requestId,
      securityKeysRevoked: resetRecord.securityKeysRevoked ?? 0,
      securityKeySessionsRevoked: resetRecord.securityKeySessionsRevoked ?? 0,
      trustedDevicesRevoked: resetRecord.trustedDevicesRevoked ?? 0,
      username: target.username,
    })
  }

  const match = /^\/api\/v1\/admin\/users\/([0-9a-f-]{36})\/account$/i.exec(url.pathname)
  if (!match) return errorJson('not_found', requestId, 404)

  if (request.method !== 'POST') return errorJson('method_not_allowed', requestId, 405)

  const target = await callRpc<AuthTarget>(
    { serviceRoleKey: admin.config.serviceRoleKey, url: admin.config.url },
    'service_get_employee_auth_target',
    { target_employee_id: match[1] },
    admin.config.serviceRoleKey,
  )

  if ('temporaryPassword' in body && body.temporaryPassword !== null && typeof body.temporaryPassword !== 'string') {
    throw new ApiError('invalid_temporary_password', 400, 'Temporary password must be text.')
  }

  const suppliedPassword = typeof body.temporaryPassword === 'string' ? body.temporaryPassword.trim() : ''
  if (suppliedPassword) {
    const passwordFailures = validateSuppliedTemporaryPassword(suppliedPassword, target.username)
    if (passwordFailures.length > 0) {
      throw new ApiError('temporary_password_rejected', 422, passwordFailures.join(' '))
    }
  }

  const password = suppliedPassword || generateTemporaryPassword()
  const result = await provisionOne(admin.config, target, password, await getUsersByEmail())

  return json({
    action: result.action,
    displayName: target.displayName,
    requestId,
    role: target.role,
    temporaryPassword: result.password,
    username: target.username,
  })
}

function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;')
}

function textToHtml(value: string): string {
  return value
    .split(/\n{2,}/)
    .map((paragraph) => `<p>${escapeHtml(paragraph).replaceAll('\n', '<br>')}</p>`)
    .join('')
}

function formatDate(value: string): string {
  const date = new Date(`${value}T12:00:00`)
  if (Number.isNaN(date.getTime())) return value
  return new Intl.DateTimeFormat('en-US', {
    day: '2-digit',
    month: '2-digit',
    timeZone: 'America/Denver',
    year: 'numeric',
  }).format(date)
}

function formatReportDateTime(value: string | null, timeZone: string): string {
  if (!value) return 'Not tied to a scheduled shift'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return value
  const civilian = new Intl.DateTimeFormat('en-US', {
    day: '2-digit',
    hour: 'numeric',
    minute: '2-digit',
    month: '2-digit',
    timeZone,
    year: 'numeric',
  }).format(date)
  const military = new Intl.DateTimeFormat('en-GB', {
    hour: '2-digit',
    hourCycle: 'h23',
    minute: '2-digit',
    timeZone,
  }).format(date)
  return `${civilian} (${military})`
}

function attendanceEventLabel(eventType: AttendanceReportPayload['eventType']): string {
  return eventType === 'called_in_sick' ? 'called in sick' : 'reported a call-off'
}

export function brandedEmailHtml(message: NotificationJob['message'], appUrl = defaultAppUrl): string {
  const ticketUrl = message[ticketAction]
  const action = message[systemAction]
  const normalizedAppUrl = ticketUrl ?? action?.url ?? appUrl.replace(/\/+$/, '')
  const body = message.html?.trim() || textToHtml(message.text)
  const title = escapeHtml(message.subject)

  return `<!doctype html>
<html lang="en" xmlns:o="urn:schemas-microsoft-com:office:office">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <meta name="x-apple-disable-message-reformatting">
    <meta name="color-scheme" content="light only">
    <meta name="supported-color-schemes" content="light only">
    <title>${title}</title>
    <!--[if mso]><noscript><xml><o:OfficeDocumentSettings><o:PixelsPerInch>96</o:PixelsPerInch></o:OfficeDocumentSettings></xml></noscript><![endif]-->
    <style>
      @media only screen and (max-width:480px) {
        .login-details td { display:block!important; box-sizing:border-box!important; width:100%!important; }
        .email-action { width:100%!important; }
      }
    </style>
  </head>
  <body style="margin:0; padding:0; background:#f3f0ea; color:#1b1814; font-family:Arial, Helvetica, sans-serif; -webkit-text-size-adjust:100%;">
    <div style="display:none; max-height:0; overflow:hidden; opacity:0; color:transparent; mso-hide:all;">
      ${escapeHtml(ticketUrl ? 'Sign in to Sygilant to review this ticket.' : action ? action.label : 'Review this notification in your secure workspace.')}
    </div>
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="border-collapse:collapse; background:#f3f0ea;">
      <tr>
        <td align="center" style="padding:22px 12px 64px;">
          <!--[if mso]><table role="presentation" width="640" cellspacing="0" cellpadding="0" border="0"><tr><td><![endif]-->
          <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="width:100%; max-width:640px; border-collapse:collapse; table-layout:fixed;">
            <tr>
              <td align="center" bgcolor="#101113" style="padding:16px 18px; background-color:#101113; border-radius:16px 16px 0 0; border-bottom:3px solid #d6b15f;">
                <img src="cid:${emailLogoId}" width="280" height="222" alt="SygShift" style="display:block; width:280px; max-width:100%; height:auto; margin:0 auto; border:0; color:#e3c870; font-size:24px; font-weight:bold;">
              </td>
            </tr>
            <tr>
              <td style="padding:26px 22px 10px; background:#fffdf8; border-left:1px solid #e4ddcf; border-right:1px solid #e4ddcf; word-break:break-word; overflow-wrap:anywhere;">
                <div style="color:#7b5a1e; font-size:12px; line-height:1.4; letter-spacing:1.5px; text-transform:uppercase; font-weight:800;">
                  ${ticketUrl ? 'Sygilant Requests Center' : 'SygShift notification'}
                </div>
                <h1 style="margin:8px 0 18px; color:#181511; font-size:26px; line-height:1.18; font-weight:800; letter-spacing:-0.02em;">
                  ${title}
                </h1>
                <div style="color:#29241d; font-size:16px; line-height:1.6;">
                  ${body}
                </div>
              </td>
            </tr>
            <tr>
              <td style="padding:18px 22px 52px; background:#fffdf8; border-left:1px solid #e4ddcf; border-right:1px solid #e4ddcf; border-bottom:1px solid #e4ddcf; border-radius:0 0 16px 16px;">
                <table role="presentation" class="email-action" cellspacing="0" cellpadding="0" border="0">
                  <tr><td align="center" bgcolor="#0b1a1d" style="background-color:#0b1a1d; border-radius:6px; mso-padding-alt:15px 20px;">
                    <a href="${escapeHtml(normalizedAppUrl)}" style="display:block; padding:15px 20px; color:#ffffff; font-size:15px; line-height:18px; font-weight:700; text-decoration:none;">
                      ${ticketUrl ? 'Open ticket in Sygilant' : escapeHtml(action?.label ?? 'Open SygShift')}
                    </a>
                  </td></tr>
                </table>
                <p style="margin:18px 0 0; color:#6d665c; font-size:13px; line-height:1.5;">
                  ${ticketUrl ? 'Open Sygilant for the full ticket and reply there.' : 'This operational message was sent by SygShift for Sygilant scheduling and workforce coordination.'}
                </p>
                <div style="height:24px; line-height:24px; font-size:24px;">&nbsp;</div>
              </td>
            </tr>
          </table>
          <!--[if mso]></td></tr></table><![endif]-->
        </td>
      </tr>
    </table>
  </body>
</html>`
}

async function handleAttendanceReportApi(request: Request, environment: Environment, requestId: string): Promise<Response> {
  if (request.method !== 'POST') return errorJson('method_not_allowed', requestId, 405)

  let session: Awaited<ReturnType<typeof requireAuthenticatedSession>>
  try {
    session = await requireAuthenticatedSession(request, environment)
  } catch (error) {
    if (error instanceof Response) {
      const payload = await error.json().catch(() => ({ error: 'auth_failed' })) as { error?: string }
      return errorJson(payload.error ?? 'auth_failed', requestId, error.status)
    }
    throw error
  }

  const body = await readJsonBody(request)
  const eventType = typeof body.eventType === 'string' ? body.eventType.trim() : ''
  const note = typeof body.note === 'string' ? body.note.trim() : ''
  const shiftId = typeof body.shiftId === 'string' && body.shiftId.trim() ? body.shiftId.trim() : null
  const operationalDate = typeof body.operationalDate === 'string' && body.operationalDate.trim()
    ? body.operationalDate.trim()
    : null

  if (eventType !== 'called_in_sick' && eventType !== 'call_off') {
    return errorJson('invalid_attendance_event_type', requestId, 400, 'Choose Sick or Call-off.')
  }
  if (!note) return errorJson('attendance_note_required', requestId, 400, 'A short note is required.')
  if (note.length > 2000) return errorJson('attendance_note_too_long', requestId, 400, 'The note is too long.')

  const additionalHeaders = forwardedAssuranceHeaders(request)

  const report = await callRpc<AttendanceReportPayload>(
    { publishableKey: session.config.publishableKey, url: session.config.url },
    'report_attendance_accountability_event',
    {
      target_event_type: eventType,
      target_note: note,
      target_operational_date: operationalDate,
      target_shift_id: shiftId,
    },
    session.token,
    additionalHeaders,
  )

  // An employee or manager can safely retry an existing logical absence. The
  // database returns the original event/call-off so coverage can continue.
  // Stop only when Dispatch was already notified; an earlier failed delivery
  // remains recoverable through the normal audited email path below.
  if (report.created === false && report.dispatchAlreadyNotified === true) {
    return json({
      ...report,
      alreadyRecorded: true,
      dispatchError: null,
      dispatchNotified: report.dispatchAlreadyNotified ?? false,
      requestId,
    }, 200)
  }

  let dispatchNotified = false
  let dispatchError: string | null = null

  try {
    const location = [report.siteCode, report.siteName, report.postName ?? report.eventName]
      .filter(Boolean)
      .join(' / ') || report.locationName
    const subject = `SygShift attendance alert: ${report.employeeName}`
    const text = [
      `${report.employeeName} ${attendanceEventLabel(report.eventType)} in SygShift.`,
      '',
      `Employee: ${report.employeeName} (@${report.username})`,
      `Date: ${formatDate(report.operationalDate)}`,
      `Location: ${location}`,
      `Shift: ${formatReportDateTime(report.startsAt, report.timeZone)} - ${formatReportDateTime(report.endsAt, report.timeZone)}`,
      `Note: ${report.note}`,
      '',
      'This alert was sent automatically so Dispatch can review coverage immediately.',
    ].join('\n')
    const html = [
      `<p><strong>${escapeHtml(report.employeeName)}</strong> ${escapeHtml(attendanceEventLabel(report.eventType))} in SygShift.</p>`,
      '<table role="presentation" cellspacing="0" cellpadding="0" style="width:100%; border-collapse:collapse; margin:16px 0;">',
      `<tr><td style="padding:8px 0; color:#6d665c;">Employee</td><td style="padding:8px 0; font-weight:700;">${escapeHtml(report.employeeName)} (@${escapeHtml(report.username)})</td></tr>`,
      `<tr><td style="padding:8px 0; color:#6d665c;">Date</td><td style="padding:8px 0; font-weight:700;">${escapeHtml(formatDate(report.operationalDate))}</td></tr>`,
      `<tr><td style="padding:8px 0; color:#6d665c;">Location</td><td style="padding:8px 0; font-weight:700;">${escapeHtml(location)}</td></tr>`,
      `<tr><td style="padding:8px 0; color:#6d665c;">Shift</td><td style="padding:8px 0; font-weight:700;">${escapeHtml(formatReportDateTime(report.startsAt, report.timeZone))} - ${escapeHtml(formatReportDateTime(report.endsAt, report.timeZone))}</td></tr>`,
      `<tr><td style="padding:8px 0; color:#6d665c;">Note</td><td style="padding:8px 0; font-weight:700;">${escapeHtml(report.note)}</td></tr>`,
      '</table>',
      '<p>This alert was sent automatically so Dispatch can review coverage immediately.</p>',
    ].join('')

    // The work-mail exception is limited to a new event returned by the
    // authenticated attendance RPC, not a retry of an old call-off.
    const workDispatchApproved = report.created === true
      && await callRpc<boolean>(
        { serviceRoleKey: session.config.serviceRoleKey, url: session.config.url },
        'service_can_send_work_dispatch_alert',
        { target_event_id: report.id },
        session.config.serviceRoleKey,
        undefined,
        AbortSignal.timeout(scheduledSupabaseTimeoutMs),
      ).catch(() => false) === true
    const dispatchMessage = workDispatchApproved
      ? {
        subject: 'SygShift coverage alert',
        text: [
          `${report.employeeName} reported an absence in SygShift.`,
          `Date: ${formatDate(report.operationalDate)}`,
          `Location: ${location}`,
          `Shift: ${formatReportDateTime(report.startsAt, report.timeZone)} - ${formatReportDateTime(report.endsAt, report.timeZone)}`,
          '',
          `Notice created: ${denverTimestamp(new Date())}`,
          'Review the coverage request in Sygilant: https://sygilant.us/my-actions',
        ].join('\n'),
        [systemAction]: { url: 'https://sygilant.us/my-actions', label: 'Review coverage' },
      }
      : { html, subject, text }
    const delivery = await sendAuditedEmail(
      environment,
      dispatchAlertEmail,
      dispatchMessage,
      { notificationType: 'attendance_call_off', relatedRecordId: report.id, relatedRecordType: 'attendance_accountability_event' },
      defaultSupportEmail,
      callRpc,
      'inline',
      workDispatchApproved ? dispatchAlertEmail : undefined,
    )
    dispatchNotified = delivery.sent.length > 0
    dispatchError = delivery.suppressed.length > 0
      ? 'Suppressed — Blocked Domain'
      : delivery.failed[0]?.error ?? null
  } catch (error) {
    dispatchError = error instanceof Error ? error.message : 'Dispatch email delivery failed.'
  }

  await callRpc<unknown>(
    { serviceRoleKey: session.config.serviceRoleKey, url: session.config.url },
    'service_mark_attendance_accountability_dispatch_result',
    {
      delivered: dispatchNotified,
      delivery_error: dispatchError,
      target_event_id: report.id,
    },
    session.config.serviceRoleKey,
  )

  return json({
    ...report,
    dispatchError,
    dispatchNotified,
    requestId,
  }, dispatchNotified ? 200 : 202)
}

async function handleNotificationProcessApi(request: Request, environment: Environment, requestId: string): Promise<Response> {
  if (request.method !== 'POST') return errorJson('method_not_allowed', requestId, 405)

  let operator: Awaited<ReturnType<typeof requireVerifiedOperationsSession>>
  try {
    operator = await requireVerifiedOperationsSession(request, environment)
  } catch (error) {
    if (error instanceof Response) {
      const payload = await error.json().catch(() => ({ error: 'auth_failed' })) as { error?: string }
      return errorJson(payload.error ?? 'auth_failed', requestId, error.status)
    }
    throw error
  }

  if (!operator.context.permissions?.some((permission) => permission === 'notifications.manage' || permission === 'announcements.send')) {
    return errorJson('notifications_permission_required', requestId, 403)
  }

  await requireMaintenanceWriteAccess(
    { serviceRoleKey: operator.config.serviceRoleKey, url: operator.config.url },
    'communications',
  )

  const processing = await processNotificationJobs(environment, 10)

  return json({
    ...processing,
    requestId,
    requestedBy: operator.context.username,
  })
}

interface HrAutomationJob {
  id: string
  instanceId: string
  stepKey: string
  jobType: 'human_task' | 'notification' | 'delay' | 'condition' | 'complete'
  payload: Record<string, unknown>
  attemptCount: number
  maxAttempts: number
  leasedUntil: string
}

function asHrAutomationJobs(value: unknown): HrAutomationJob[] {
  if (!Array.isArray(value)) throw new Error('The automation queue returned an invalid batch.')
  return value.map((item) => {
    if (!item || typeof item !== 'object') throw new Error('The automation queue returned an invalid job.')
    const job = item as Record<string, unknown>
    const jobType = job.jobType
    if (
      typeof job.id !== 'string'
      || typeof job.instanceId !== 'string'
      || typeof job.stepKey !== 'string'
      || !['human_task', 'notification', 'delay', 'condition', 'complete'].includes(String(jobType))
      || !job.payload
      || typeof job.payload !== 'object'
      || Array.isArray(job.payload)
      || typeof job.attemptCount !== 'number'
      || typeof job.maxAttempts !== 'number'
      || typeof job.leasedUntil !== 'string'
    ) throw new Error('The automation queue returned an invalid job.')
    return job as unknown as HrAutomationJob
  })
}

function hrAutomationCompletionResult(job: HrAutomationJob): Record<string, unknown> {
  if (job.jobType !== 'condition') return {}
  if (typeof job.payload.conditionMatched !== 'boolean') {
    throw new Error('A condition step requires an explicit conditionMatched boolean.')
  }
  return { conditionMatched: job.payload.conditionMatched }
}

async function processHrAutomationJobs(environment: Environment, limit = 10, rpc: RpcInvoker = callRpc): Promise<{
  claimed: number
  completed: string[]
  enabled: boolean
  failed: Array<{ id: string, error: string }>
  scheduled: number
  escalated: number
}> {
  if (!hrAutomationEnabled(environment)) {
    return { claimed: 0, completed: [], enabled: false, failed: [], scheduled: 0, escalated: 0 }
  }
  const config = configuredSupabase(environment)
  if (!config) throw new ApiError('server_not_configured', 503, 'The protected data service is not configured.')
  const batchLimit = Math.max(1, Math.min(limit, 10))
  const targetNow = new Date().toISOString()
  const scheduled = await rpc<number>(
    { serviceRoleKey: config.serviceRoleKey, url: config.url },
    'service_enqueue_due_hr_automation',
    { target_now: targetNow },
    config.serviceRoleKey,
  )
  const escalated = await rpc<number>(
    { serviceRoleKey: config.serviceRoleKey, url: config.url },
    'service_enqueue_hr_task_escalations',
    { target_now: targetNow },
    config.serviceRoleKey,
  )
  const jobs = asHrAutomationJobs(await rpc<unknown>(
    { serviceRoleKey: config.serviceRoleKey, url: config.url },
    'service_claim_hr_automation_jobs',
    { target_lease_seconds: 120, target_limit: batchLimit, target_worker_id: crypto.randomUUID() },
    config.serviceRoleKey,
  ))
  const completed: string[] = []
  const failed: Array<{ id: string, error: string }> = []
  for (const job of jobs) {
    try {
      await rpc<unknown>(
        { serviceRoleKey: config.serviceRoleKey, url: config.url },
        'service_complete_hr_automation_job',
        { target_job_id: job.id, target_result: hrAutomationCompletionResult(job) },
        config.serviceRoleKey,
      )
      completed.push(job.id)
    } catch (error) {
      if (isScheduledContainmentError(error)) throw error
      const message = (error instanceof Error ? error.message : 'The automation job failed.').slice(0, 500)
      failed.push({ id: job.id, error: message })
      try {
        await rpc<unknown>(
          { serviceRoleKey: config.serviceRoleKey, url: config.url },
          'service_fail_hr_automation_job',
          { target_error_code: 'worker_execution_failed', target_error_message: message, target_job_id: job.id },
          config.serviceRoleKey,
        )
      } catch (failureRecordingError) {
        console.error(JSON.stringify({
          error: failureRecordingError instanceof Error ? failureRecordingError.message : 'Failure recording failed.',
          event: 'hr_automation_failure_recording_failed',
          jobId: job.id,
        }))
      }
    }
  }
  return {
    claimed: jobs.length,
    completed,
    enabled: true,
    failed,
    scheduled: Number.isFinite(scheduled) ? scheduled : 0,
    escalated: Number.isFinite(escalated) ? escalated : 0,
  }
}

async function processPushJobs(
  environment: Environment,
  rpc: RpcInvoker = callRpc,
): Promise<{ status: 'completed' | 'deferred' | 'disabled' }> {
  const config = configuredSupabase(environment)
  const publicKey = environment.SYGSHIFT_PUSH_PUBLIC_KEY
  const privateKey = environment.SYGSHIFT_PUSH_PRIVATE_KEY
  const hookSecret = environment.SYGSHIFT_PUSH_HOOK_SECRET
  if (!config || !publicKey || !privateKey || !hookSecret) return { status: 'disabled' }
  try {
    const processed = await deliverPushBatch({ publicKey, privateKey, hookSecret }, (name, input) =>
      rpc({ serviceRoleKey: config.serviceRoleKey, url: config.url }, name, input, config.serviceRoleKey))
    if (processed) console.info(JSON.stringify({ event: 'push_batch_processed', processed }))
    return { status: 'completed' }
  } catch (error) {
    if (isScheduledContainmentError(error)) throw error
    console.error(JSON.stringify({ event: 'push_batch_deferred' }))
    return { status: 'deferred' }
  }
}

async function processSygTasksReminderJobs(environment: Environment, rpc: RpcInvoker = callRpc): Promise<Record<string, unknown>> {
  const config = configuredSupabase(environment)
  if (!config) throw new ApiError('server_not_configured', 503, 'The protected data service is not configured.')
  // Generate recurrence occurrences first so a reminder due for a newly-created
  // task can be processed in the same scheduled run. Both RPCs are independently
  // idempotent and bounded.
  const recurringSeries = await rpc<Record<string, unknown>>(
    { serviceRoleKey: config.serviceRoleKey, url: config.url },
    'service_process_due_sygtasks_recurring_series',
    { target_horizon_days: 7, target_limit: 50 },
    config.serviceRoleKey,
  )
  const reminders = await rpc<Record<string, unknown>>(
    { serviceRoleKey: config.serviceRoleKey, url: config.url },
    'service_process_due_sygtasks_reminders',
    { target_limit: 100 },
    config.serviceRoleKey,
  )
  return { recurringSeries, reminders }
}

type NotificationProcessingLane = 'all' | 'noncritical' | 'timekeeping'

async function processNotificationJobs(
  environment: Environment,
  limit = 10,
  rpc: RpcInvoker = callRpc,
  lane: NotificationProcessingLane = 'all',
): Promise<{
  delivered: string[]
  failed: Array<{ id: string, error: string }>
  held: string[]
  processed: number
  suppressed: string[]
}> {
  const config = configuredSupabase(environment)
  if (!config) throw new ApiError('server_not_configured', 503, 'The protected data service is not configured.')
  if (!environment.EMAIL) throw new ApiError('email_not_configured', 503, 'Cloudflare Email Sending is not configured for this Worker.')

  const claimJobs = (targetLane: OperationalEmailLane) => rpc<NotificationJob[]>(
    { serviceRoleKey: config.serviceRoleKey, url: config.url },
    'service_claim_guarded_operational_email_batch',
    { target_lane: targetLane, target_limit: limit },
    config.serviceRoleKey,
  )
  const timekeepingJobs = lane === 'noncritical'
    ? []
    : await claimJobs('timekeeping')
  const delivered: string[] = []
  const failed: Array<{ id: string, error: string }> = []
  const held: string[] = []
  const suppressed: string[] = []
  const recordDeferredAudit = async (
    job: NotificationJob,
    result: EmailDeliveryResult,
    context: EmailAuditContext,
  ) => {
    try {
      await logDeferredEmailDelivery(environment, result, context, rpc)
    } catch (error) {
      if (isScheduledContainmentError(error)) throw error
      console.error(JSON.stringify({ event: 'email_delivery_audit_deferred', notificationId: job.id }))
    }
  }

  const deliverJob = async (job: NotificationJob, lane: OperationalEmailLane, context: EmailAuditContext) => {
    if (!environment.SYGSHIFT_EMAIL_FROM?.trim()) throw new ApiError('email_sender_not_configured', 503, 'The email sender address is not configured.')
    if (!job.message || typeof job.message.subject !== 'string' || typeof job.message.text !== 'string') {
      throw new Error('The operational email content could not be verified.')
    }
    const genericTicket = lane === 'support' ? supportTicketNotice(job.aggregateId, job.message.supportTicket?.ticketNumber) : null
    const audit: EmailDeliveryResult = { failed: [], sent: [], suppressed: [] }
    try {
      return await deliverOperationalEmailJob(job, lane, {
        rpc: (name, parameters) => rpc<unknown>(
          { serviceRoleKey: config.serviceRoleKey, url: config.url }, name, parameters, config.serviceRoleKey,
        ),
        blocked: (email, approvedWorkRecipient) => isBlockedEmailRecipient(environment, email, approvedWorkRecipient),
        send: async (email, approvedWorkRecipient, ticketContext, systemContext) => {
          const ticketNotice = genericTicket && approvedWorkRecipient && ticketContext
            ? supportTicketNotice(job.aggregateId, job.message.supportTicket?.ticketNumber, ticketContext)
            : genericTicket
          const message = ticketNotice ?? (approvedWorkRecipient && job.messageType
            ? operationalNotice(job.messageType, systemContext) ?? companyWorkNotice(job.messageType, defaultAppUrl)
            : job.message)
          const result = await sendAuditedEmail(environment, email, message, context, undefined, rpc, 'deferred', approvedWorkRecipient)
          audit.sent.push(...result.sent)
          audit.suppressed.push(...result.suppressed)
          audit.failed.push(...result.failed.map((failure) => ({ ...failure, error: 'The operational email provider outcome is unknown.' })))
          if (result.sent.length !== 1 || result.failed.length > 0 || result.suppressed.length > 0) {
            throw new Error('The operational email provider outcome is unknown.')
          }
        },
      })
    } finally {
      if (audit.sent.length + audit.suppressed.length + audit.failed.length > 0) {
        await recordDeferredAudit(job, audit, context)
      }
    }
  }
  const recordOutcome = (job: NotificationJob, outcome: Awaited<ReturnType<typeof deliverJob>>) => {
    if (outcome.status === 'delivered') delivered.push(job.id)
    else if (outcome.status === 'suppressed') suppressed.push(job.id)
    else held.push(job.id)
  }
  const deferDeliveryFailure = async (job: NotificationJob, lane: OperationalEmailLane, error: unknown) => {
    if (isScheduledContainmentError(error)) throw error
    let status: Awaited<ReturnType<typeof deferOperationalEmailJob>> | null = null
    try {
      status = await deferOperationalEmailJob(job, lane, (name, parameters) => rpc<unknown>(
        { serviceRoleKey: config.serviceRoleKey, url: config.url }, name, parameters, config.serviceRoleKey,
      ))
    } catch (deferError) {
      if (isScheduledContainmentError(deferError)) throw deferError
      // Never use a legacy negative marker here: it could reopen a terminal
      // accepted or held outcome after the finalization response was lost.
    }
    if (status === 'delivered') delivered.push(job.id)
    else if (status === 'suppressed') suppressed.push(job.id)
    else if (status === 'held') held.push(job.id)
    else failed.push({ id: job.id, error: 'Operational email eligibility or delivery could not be verified.' })
  }
  const deliverJobs = async (jobs: NotificationJob[], lane: OperationalEmailLane) => {
    for (const job of jobs) {
      const auditContext: EmailAuditContext = {
        notificationType: job.messageType ?? 'outbox_notification',
        relatedRecordId: job.aggregateId ?? null,
        relatedRecordType: job.aggregateType ?? null,
      }
      try {
        recordOutcome(job, await deliverJob(job, lane, auditContext))
      } catch (error) {
        await deferDeliveryFailure(job, lane, error)
      }
    }
  }

  await deliverJobs(timekeepingJobs, 'timekeeping')

  if (lane === 'timekeeping') {
    return {
      delivered,
      failed,
      held,
      processed: delivered.length + failed.length + held.length + suppressed.length,
      suppressed,
    }
  }

  const timeOffJobs = await claimJobs('time_off')
  await deliverJobs(timeOffJobs, 'time_off')

  const generalJobs = await claimJobs('general')
  await deliverJobs(generalJobs, 'general')

  const supportJobs = await claimJobs('support')
  for (const job of supportJobs) {
    const auditContext: EmailAuditContext = {
      notificationType: job.messageType ?? 'support_ticket_update',
      relatedRecordId: job.aggregateId ?? null,
      relatedRecordType: 'support_ticket',
    }
    try {
      recordOutcome(job, await deliverJob(job, 'support', auditContext))
    } catch (error) {
      await deferDeliveryFailure(job, 'support', error)
    }
  }

  const employeeNotificationJobs = await claimJobs('employee')
  for (const job of employeeNotificationJobs) {
    const auditContext: EmailAuditContext = {
      notificationType: job.messageType ?? 'direct_employee_notification',
      relatedRecordId: job.aggregateId ?? null,
      relatedRecordType: 'employee_notification',
    }
    try {
      recordOutcome(job, await deliverJob(job, 'employee', auditContext))
    } catch (error) {
      await deferDeliveryFailure(job, 'employee', error)
    }
  }

  return {
    delivered,
    failed,
    held,
    processed: delivered.length + failed.length + held.length + suppressed.length,
    suppressed,
  }
}

async function readiness(environment: Environment, requestId: string): Promise<Response> {
  const config = configuredSupabase(environment)
  const sharedIdentityEnabled = environment.SYGSHIFT_SHARED_IDENTITY_ENABLED?.trim().toLowerCase() === 'true'
  const sygilantSharedIdentityEnabled = environment.SYGILANT_SHARED_IDENTITY_ENABLED?.trim().toLowerCase() === 'true'
  const sygilantSigningSecret = environment.SYGILANT_SHARED_IDENTITY_SIGNING_SECRET?.trim() ?? ''
  const sygilantConsumerSecret = environment.SYGILANT_SHARED_IDENTITY_CONSUMER_SECRET?.trim() ?? ''
  const sourceCommit = configuredSourceCommit(environment)
  const coordinator = scheduledRuntimeCoordinator(environment)
  let scheduledRuntime: ScheduledRuntimeSnapshot | null = null
  if (coordinator) {
    try {
      scheduledRuntime = await scheduledRuntimeSnapshotWithTimeout(coordinator)
    } catch (error) {
      console.error(JSON.stringify({
        event: 'scheduled_runtime_readiness_failed',
        message: error instanceof Error ? error.message : 'Scheduled runtime coordinator is unavailable.',
        requestId,
      }))
    }
  }
  const readinessCheckedAtMs = Date.now()
  const scheduledRuntimeFresh = Boolean(
    sourceCommit.valid
    && scheduledRuntime?.mode === 'closed'
    && scheduledRuntime.lastFullSuccessAtMs !== null
    && readinessCheckedAtMs >= scheduledRuntime.lastFullSuccessAtMs
    && readinessCheckedAtMs - scheduledRuntime.lastFullSuccessAtMs <= scheduledReadinessFreshnessMs
    && scheduledRuntime.lastFullSuccessSourceCommit === sourceCommit.value,
  )
  const checks = {
    assetsBinding: Boolean(environment.ASSETS),
    scheduledRuntimeCoordinator: Boolean(coordinator && scheduledRuntime),
    scheduledRuntimeFresh,
    scheduledRuntimeSourceCommit: sourceCommit.valid,
    supabasePublishableKey: Boolean(
      environment.SUPABASE_PUBLISHABLE_KEY?.trim() || environment.VITE_SUPABASE_PUBLISHABLE_KEY?.trim(),
    ),
    supabaseServiceRoleKey: Boolean(environment.SUPABASE_SERVICE_ROLE_KEY?.trim()),
    supabaseUrl: Boolean(environment.SUPABASE_URL?.trim() || environment.VITE_SUPABASE_URL?.trim()),
    sharedIdentityConsumerSecret: !sharedIdentityEnabled || Boolean(environment.SYGSHIFT_SHARED_IDENTITY_CONSUMER_SECRET?.trim()),
    sharedIdentitySessionSecret: !sharedIdentityEnabled || Boolean(environment.SYGSHIFT_SHARED_IDENTITY_SESSION_SECRET?.trim()),
    sygilantSharedIdentityConsumerSecret: !sygilantSharedIdentityEnabled || sygilantConsumerSecret.length >= 32,
    sygilantSharedIdentityKeySeparation: !sygilantSharedIdentityEnabled || sygilantSigningSecret !== sygilantConsumerSecret,
    sygilantSharedIdentitySigningSecret: !sygilantSharedIdentityEnabled || sygilantSigningSecret.length >= 32,
  }
  const configured = Boolean(config && Object.entries(checks)
    .filter(([name]) => name !== 'scheduledRuntimeFresh')
    .every(([, value]) => value))
  const ready = configured && scheduledRuntimeFresh
  const status = !configured ? 'misconfigured' : ready ? 'ready' : 'degraded'
  // Only a clean, recent cycle from another revision qualifies. Never advertise
  // readiness or reuse the preceding revision's proof to pass promotion.
  const awaitingFirstCycle = Boolean(
    configured && !ready && scheduledRuntime?.mode === 'closed'
    && scheduledRuntime.consecutiveFailures === 0
    && scheduledRuntime.nextProbeAtMs === null
    && scheduledRuntime.lastFullSuccessAtMs !== null
    && scheduledRuntime.lastFullSuccessAtMs <= readinessCheckedAtMs
    && readinessCheckedAtMs - scheduledRuntime.lastFullSuccessAtMs < 120_000
    && /^[0-9a-f]{40}$/.test(scheduledRuntime.lastFullSuccessSourceCommit ?? '')
    && scheduledRuntime.lastFullSuccessSourceCommit !== sourceCommit.value,
  )

  return json({
    awaitingFirstCycle,
    checks,
    ready,
    requestId,
    scheduledRuntime: scheduledRuntime ? {
      consecutiveFailures: scheduledRuntime.consecutiveFailures,
      lastFullSuccessAt: scheduledRuntime.lastFullSuccessAtMs === null
        ? null
        : new Date(scheduledRuntime.lastFullSuccessAtMs).toISOString(),
      lastFullSuccessSourceCommit: scheduledRuntime.lastFullSuccessSourceCommit,
      lastSuccessAt: scheduledRuntime.lastSuccessAtMs === null
        ? null
        : new Date(scheduledRuntime.lastSuccessAtMs).toISOString(),
      mode: scheduledRuntime.mode,
      nextProbeAt: scheduledRuntime.nextProbeAtMs === null
        ? null
        : new Date(scheduledRuntime.nextProbeAtMs).toISOString(),
    } : null,
    status,
  }, ready ? 200 : 503)
}

async function recoverLegacyHrDocumentAvailability(
  environment: Environment,
  rpc: RpcInvoker = callRpc,
  limit = 25,
  scheduledSignal?: AbortSignal,
): Promise<{ recovered: number, failed: number }> {
  const config = configuredSupabase(environment)
  if (!config) return { recovered: 0, failed: 0 }
  const candidates = await rpc<unknown>(
    config,
    'service_list_hr_document_availability_recovery',
    { target_limit: Math.max(1, Math.min(limit, 25)) },
    config.serviceRoleKey,
  )
  if (!Array.isArray(candidates)) throw new Error('The HR document availability recovery response is invalid.')
  let recovered = 0
  let failed = 0
  for (const candidate of candidates) {
    if (!candidate || typeof candidate !== 'object') { failed += 1; continue }
    const item = candidate as Record<string, unknown>
    const operationId = String(item.operationId ?? '')
    const bucket = String(item.bucket ?? '')
    const objectKey = String(item.objectKey ?? '')
    const expectedChecksum = String(item.checksum ?? '')
    const sizeBytes = Number(item.sizeBytes)
    if (!validUuid(operationId) || !bucket || bucket.includes('..') || !objectKey || objectKey.includes('..')
      || !/^[a-f0-9]{64}$/.test(expectedChecksum) || !Number.isSafeInteger(sizeBytes)
      || sizeBytes < 1 || sizeBytes > maxHrDocumentBytes) {
      failed += 1
      continue
    }
    try {
      await verifyPrivateStorageObjectChecksum(config, bucket, objectKey, sizeBytes, expectedChecksum, scheduledSignal)
      await rpc(
        config,
        'service_mark_hr_document_upload_stored',
        { target_operation_id: operationId, target_request_id: null },
        config.serviceRoleKey,
      )
      recovered += 1
    } catch (error) {
      if (scheduledSignal?.aborted) {
        throw new ScheduledSupabaseUnavailableError('hr_document_availability_storage', 504, 'Scheduled storage recovery exceeded the invocation budget.')
      }
      if (isScheduledContainmentError(error)) throw error
      failed += 1
    }
  }
  return { recovered, failed }
}

async function recoverStoredSygSphereFiles(
  environment: Environment,
  rpc: RpcInvoker = callRpc,
  limit = 25,
  scheduledSignal?: AbortSignal,
): Promise<{ recovered: number, failed: number }> {
  const config = configuredSupabase(environment)
  if (!config) return { recovered: 0, failed: 0 }
  const candidates = await rpc<unknown>(
    config,
    'service_list_sygsphere_file_availability_recovery',
    { target_limit: Math.max(1, Math.min(limit, 25)) },
    config.serviceRoleKey,
  )
  if (!Array.isArray(candidates)) throw new Error('The SygSphere availability recovery response is invalid.')
  let recovered = 0
  let failed = 0
  for (const candidate of candidates) {
    if (!candidate || typeof candidate !== 'object') { failed += 1; continue }
    const item = candidate as Record<string, unknown>
    const authorId = String(item.authorId ?? '')
    const fileId = String(item.fileId ?? '')
    const objectKey = String(item.objectKey ?? '')
    const expectedChecksum = String(item.checksum ?? '')
    const sizeBytes = Number(item.sizeBytes)
    if (!validUuid(authorId) || !validUuid(fileId) || !objectKey || objectKey.includes('..')
      || !/^[a-f0-9]{64}$/.test(expectedChecksum) || !Number.isSafeInteger(sizeBytes) || sizeBytes < 1) {
      failed += 1
      continue
    }
    try {
      const checksum = await privateStorageChecksum(
        await fetchPrivateStorageObject(config, sygsphereResumableBucket, objectKey, scheduledSignal),
        sizeBytes,
        scheduledSignal,
      )
      if (checksum !== expectedChecksum) throw new Error('The stored file checksum does not match its upload record.')
      await rpc(
        config,
        'service_sygsphere_file',
        { action: 'complete', target_actor_id: authorId, input: { checksum, fileId, state: 'clean' } },
        config.serviceRoleKey,
      )
      recovered += 1
    } catch (error) {
      if (scheduledSignal?.aborted) {
        throw new ScheduledSupabaseUnavailableError('sygsphere_file_availability_storage', 504, 'Scheduled storage recovery exceeded the invocation budget.')
      }
      if (isScheduledContainmentError(error)) throw error
      failed += 1
    }
  }
  return { recovered, failed }
}

async function recoverStoredSygSphereResumableUploads(
  environment: Environment,
  rpc: RpcInvoker = callRpc,
  limit = 25,
  scheduledSignal?: AbortSignal,
): Promise<{ recovered: number, failed: number }> {
  if (!sygsphereResumableUploadsEnabled(environment)) return { recovered: 0, failed: 0 }
  const config = configuredSupabase(environment)
  if (!config) return { recovered: 0, failed: 0 }
  const candidates = await rpc<unknown>(
    config,
    'service_list_sygsphere_resumable_availability_recovery',
    { target_limit: Math.max(1, Math.min(limit, 25)) },
    config.serviceRoleKey,
  )
  if (!Array.isArray(candidates)) throw new Error('The resumable availability recovery response is invalid.')
  let recovered = 0
  let failed = 0
  for (const candidate of candidates) {
    if (!candidate || typeof candidate !== 'object') { failed += 1; continue }
    const item = candidate as Record<string, unknown>
    const authorId = String(item.authorId ?? '')
    const objectKey = String(item.objectKey ?? '')
    const sizeBytes = Number(item.sizeBytes)
    const uploadId = String(item.uploadId ?? '')
    if (!validUuid(authorId) || !validUuid(uploadId) || !objectKey || objectKey.includes('..')
      || !Number.isSafeInteger(sizeBytes) || sizeBytes < 1) {
      failed += 1
      continue
    }
    try {
      const checksum = await privateStorageChecksum(
        await fetchPrivateStorageObject(config, sygsphereResumableBucket, objectKey, scheduledSignal),
        sizeBytes,
        scheduledSignal,
      )
      await rpc(
        config,
        'service_complete_sygsphere_resumable_upload_available',
        { target_actor_id: authorId, target_checksum: checksum, target_request_id: null, target_upload_id: uploadId },
        config.serviceRoleKey,
      )
      recovered += 1
    } catch (error) {
      if (scheduledSignal?.aborted) {
        throw new ScheduledSupabaseUnavailableError('sygsphere_resumable_availability_storage', 504, 'Scheduled storage recovery exceeded the invocation budget.')
      }
      if (isScheduledContainmentError(error)) throw error
      failed += 1
    }
  }
  return { recovered, failed }
}

// The purge RPC deliberately rechecks expired reservations for late uploads.
// A reservation need not ever have contained bytes. Check the private bucket
// and the exact reservation before deleting; a failed DELETE is not proof of
// absence (in particular, neither HTTP 400 nor a missing bucket qualifies).
// Workers require manual redirect handling. Accept only the explicit success
// statuses below, never forwarding storage credentials to a redirect target.
async function checkPurgeBucket(config: { url: string, serviceRoleKey: string }, signal?: AbortSignal) {
  const response = await fetch(`${config.url}/storage/v1/bucket/${sygsphereResumableBucket}`, {
    headers: { apikey: config.serviceRoleKey, authorization: `Bearer ${config.serviceRoleKey}` },
    redirect: 'manual',
    signal,
  })
  if (response.status !== 200) return false
  const bucket = await response.json() as { id?: unknown, name?: unknown, public?: unknown } | null
  return bucket?.id === sygsphereResumableBucket && bucket.name === sygsphereResumableBucket && bucket.public === false
}

async function removeExpiredUpload(
  config: { url: string, serviceRoleKey: string },
  conversationId: string,
  uploadId: string,
  signal?: AbortSignal,
) {
  const headers = { apikey: config.serviceRoleKey, authorization: `Bearer ${config.serviceRoleKey}` }
  const listing = await fetch(`${config.url}/storage/v1/object/list/${sygsphereResumableBucket}`, {
    method: 'POST',
    headers: { ...headers, 'content-type': 'application/json' },
    body: JSON.stringify({ prefix: conversationId, search: uploadId, limit: 2, offset: 0 }),
    redirect: 'manual',
    signal,
  })
  if (listing.status !== 200) throw new Error('Upload presence check failed.')
  const files: unknown = await listing.json()
  if (!Array.isArray(files)) throw new Error('Invalid upload presence response.')
  if (files.length === 0) return 'absent'
  if (files.length !== 1 || files[0]?.name !== uploadId || typeof files[0].id !== 'string' || !validUuid(files[0].id)) {
    throw new Error('Upload presence could not be confirmed.')
  }
  const removal = await fetch(privateStorageObjectUrl(config, sygsphereResumableBucket, `${conversationId}/${uploadId}`), {
    method: 'DELETE',
    headers,
    redirect: 'manual',
    signal,
  })
  if (removal.status !== 200 && removal.status !== 204) throw new Error('Upload cleanup failed.')
  return 'deleted'
}

export async function purgeExpiredSygSphereUploads(
  environment: Environment,
  rpc: RpcInvoker = callRpc,
  limit = 25,
  scheduledSignal?: AbortSignal,
): Promise<{ deleted: number, absent: number, failed: number }> {
  const empty = { deleted: 0, absent: 0, failed: 0 }
  if (!sygsphereResumableUploadsEnabled(environment)) return empty
  const config = configuredSupabase(environment)
  if (!config) return empty
  const targetLimit = Math.max(1, Math.min(limit, 25))
  const candidates = await rpc<unknown>(
    config,
    'service_list_sygsphere_resumable_purge',
    { target_limit: targetLimit },
    config.serviceRoleKey,
  )
  if (!Array.isArray(candidates) || candidates.length > targetLimit) throw new Error('The SygSphere upload cleanup response is invalid.')
  if (!candidates.length) return empty
  const confirmed: string[] = []
  const seen = new Set<string>()
  let deleted = 0
  let failed = 0
  let bucketVerified = false
  for (const candidate of candidates) {
    if (!candidate || typeof candidate !== 'object') { failed += 1; continue }
    const { uploadId, objectKey } = candidate as Record<string, unknown>
    const conversationId = typeof objectKey === 'string' ? objectKey.split('/')[0] : ''
    if (typeof uploadId !== 'string' || !validUuid(uploadId) || !validUuid(conversationId)
      || objectKey !== `${conversationId}/${uploadId}` || seen.has(uploadId)) { failed += 1; continue }
    seen.add(uploadId)
    try {
      if (!bucketVerified) {
        bucketVerified = await checkPurgeBucket(config, scheduledSignal)
        if (!bucketVerified) return { ...empty, failed: candidates.length }
      }
      const result = await removeExpiredUpload(config, conversationId, uploadId, scheduledSignal)
      if (result === 'deleted') deleted += 1
      confirmed.push(uploadId)
    } catch {
      if (scheduledSignal?.aborted) {
        throw new ScheduledSupabaseUnavailableError('sygsphere_resumable_purge_storage', 504, 'Scheduled storage cleanup exceeded the invocation budget.')
      }
      if (!bucketVerified) return { ...empty, failed: candidates.length }
      failed += 1
    }
  }
  if (confirmed.length > 0) {
    const marked = await rpc<unknown>(
      config,
      'service_mark_sygsphere_resumable_purged',
      { target_upload_ids: confirmed },
      config.serviceRoleKey,
    )
    if (marked !== confirmed.length) throw new Error('Upload cleanup receipt count did not match.')
  }
  return { deleted, absent: confirmed.length - deleted, failed }
}

export function secureResponse(request: Request, response: Response, requestId: string): Response {
  // A WebSocket upgrade is a protocol response (101), not an ordinary Fetch
  // Response. Cloudflare permits returning the coordinator's upgrade response
  // directly, but the standard Response constructor rejects status 101. Do
  // not clone or decorate it; origin validation already occurred before the
  // handoff and the coordinator owns the completed upgrade.
  if (response.status === 101) return response

  const headers = new Headers(response.headers)
  const url = new URL(request.url)

  for (const [name, value] of Object.entries(baseSecurityHeaders)) headers.set(name, value)
  headers.set('x-request-id', requestId)

  if (url.pathname.startsWith('/api/comms/v1/')) {
    for (const [name, value] of Object.entries(communicationsCorsHeaders(request))) headers.set(name, value)
    /* This API is intentionally consumable by the other first-party app,
     * while files, HR records, and every other Worker resource remain
     * same-origin only. */
    headers.set('cross-origin-resource-policy', 'same-site')
  }

  if (!isLocalDevelopment(url.hostname)) {
    headers.set('content-security-policy', contentSecurityPolicy)
    if (url.protocol === 'https:') {
      headers.set('strict-transport-security', 'max-age=63072000; includeSubDomains; preload')
    }
  }

  if (headers.get('content-type')?.includes('text/html')) {
    // Keep the shell uncacheable and prevent proxy-injected analytics from conflicting with script-src 'self'.
    headers.set('cache-control', 'no-store, no-transform')
  }

  return new Response(response.body, {
    headers,
    status: response.status,
    statusText: response.statusText,
  })
}

function scheduledDenverClock(scheduledTime: number): {
  attendanceFullReconciliation: boolean
  minute: number
  operationalAlertFullReconciliation: boolean
} {
  const formatter = new Intl.DateTimeFormat('en-US', {
    hour: '2-digit',
    hourCycle: 'h23',
    minute: '2-digit',
    timeZone: 'America/Denver',
  })
  const parts = formatter.formatToParts(new Date(scheduledTime))
  const hour = parts.find((part) => part.type === 'hour')?.value
  const minute = Number(parts.find((part) => part.type === 'minute')?.value)
  const previousHour = formatter
    .formatToParts(new Date(scheduledTime - 60 * 60 * 1000))
    .find((part) => part.type === 'hour')?.value
  // America/Denver advances directly from 01:xx to 03:xx in spring. Run the
  // missing 02:xx full lanes at the matching 03:xx minute only on that day.
  // On the fall transition, the repeated local hour is 01, so 02:xx still
  // exists once and this fallback remains false.
  const springForwardFallback = hour === '03' && previousHour === '01'
  return {
    attendanceFullReconciliation: (hour === '02' || springForwardFallback) && minute === 0,
    minute: Number.isFinite(minute) ? minute : 0,
    // Do not place both database-wide reconciliation lanes on the same tick.
    // The lifecycle pass remains complete once daily, ten minutes after the
    // attendance pass, while its ordinary per-minute calls remain incremental.
    operationalAlertFullReconciliation: (hour === '02' || springForwardFallback) && minute === 10,
  }
}

function scheduledFailure(message: string): Record<string, unknown> {
  return { message, status: 'failed' }
}

type ScheduledRequiredLane =
  | 'attendance_alert_schedule_refresh'
  | 'hr_offboarding_due_cases'
  | 'operational_alert_lifecycle'
  | 'push_delivery'
  | 'shift_coverage_notifications'
  | 'sygtasks_scheduled_work'
  | 'timekeeping_automation'
  | 'timekeeping_notification_delivery'

type ScheduledRequiredLaneFailure = {
  lane: ScheduledRequiredLane
  message: string
}

function scheduledRequiredLaneFailure(
  failures: ScheduledRequiredLaneFailure[],
  lane: ScheduledRequiredLane,
  error: unknown,
  fallback: string,
): Record<string, unknown> {
  const message = error instanceof Error ? error.message : fallback
  failures.push({ lane, message })
  return scheduledFailure(message)
}

async function runScheduledWorkerCycle(
  controller: WorkerScheduledController,
  environment: Environment,
): Promise<void> {
  const sourceCommit = configuredSourceCommit(environment)
  if (!sourceCommit.valid) {
    console.error(JSON.stringify({
      event: 'scheduled_work_misconfigured',
      reason: 'source_commit_missing_or_invalid',
      scheduledTime: controller.scheduledTime,
    }))
    return
  }

  const config = configuredSupabase(environment)
  if (!config) {
    console.error(JSON.stringify({
      event: 'scheduled_work_failed',
      message: 'Scheduled work is missing its protected data configuration.',
    }))
    return
  }

  const coordinator = scheduledRuntimeCoordinator(environment)
  if (!coordinator) {
    console.error(JSON.stringify({
      event: 'scheduled_work_contained',
      reason: 'coordinator_binding_unavailable',
      scheduledTime: controller.scheduledTime,
    }))
    return
  }

  let acquisition: ScheduledRuntimeAcquireResult
  try {
    acquisition = await scheduledRuntimeCoordinatorCallWithTimeout(
      'acquire_cycle',
      coordinator.acquireCycle({ scheduledTimeMs: controller.scheduledTime }),
    )
  } catch (error) {
    console.error(JSON.stringify({
      event: 'scheduled_work_contained',
      message: error instanceof Error ? error.message : 'Scheduled runtime coordinator is unavailable.',
      reason: 'coordinator_acquire_failed',
      scheduledTime: controller.scheduledTime,
    }))
    return
  }

  if (acquisition.decision === 'skip') {
    console.info(JSON.stringify({
      event: 'scheduled_work_skipped',
      mode: acquisition.state.mode,
      reason: acquisition.reason,
      retryAt: new Date(acquisition.retryAtMs).toISOString(),
      scheduledTime: controller.scheduledTime,
    }))
    return
  }

  const circuit: ScheduledSupabaseCircuit = {
    failedOperation: null,
    failedStatus: null,
    open: false,
    timedOut: false,
  }
  const deadlineAt = Date.now() + scheduledRunBudgetMs
  const scheduledAbortController = new AbortController()
  const scheduledBudgetTimeout = setTimeout(() => scheduledAbortController.abort(), scheduledRunBudgetMs)
  const rpc = createScheduledRpcInvoker(circuit, deadlineAt)
  const jobRunId = crypto.randomUUID()
  const leaseId = acquisition.leaseId
  const recoveryProbe = acquisition.decision === 'run_recovery_probe'
  let leaseFinalized = false
  const leaseHeartbeat = startScheduledRuntimeLeaseHeartbeat(coordinator, leaseId, () => {
    circuit.failedOperation = 'scheduled_runtime_lease_renewal'
    circuit.failedStatus = null
    circuit.open = true
    scheduledAbortController.abort()
  })
  const {
    attendanceFullReconciliation,
    minute,
    operationalAlertFullReconciliation,
  } = scheduledDenverClock(controller.scheduledTime)
  const attendanceSafetyRefreshDue = attendanceFullReconciliation || minute % 5 === 0
  // The :00 cleanup/recovery lane normally runs every fifteen minutes. Skip
  // only the daily 02:00 attendance-full tick; 02:15 remains the next normal
  // complete recovery pass, so no work class is removed or made best-effort.
  const availabilityRecoveryDue = !attendanceFullReconciliation && minute % 15 === 0
  const requiredLaneFailures: ScheduledRequiredLaneFailure[] = []

  let automation: Record<string, unknown>
  let attendanceScheduleRefresh: Record<string, unknown>
  let alertLifecycle: Record<string, unknown>
  let offboardingDue: Record<string, unknown>
  let coverageNotifications: Record<string, unknown>

  try {
    if (recoveryProbe) {
      // This read-only database call is the single half-open probe. No other
      // scheduled work starts until two separate trigger cycles verify the
      // provider and close the breaker.
      await rpc<MaintenanceStatusPayload>(
        config,
        'get_maintenance_status',
        {},
        config.serviceRoleKey,
      )
      const heartbeatFailure = await leaseHeartbeat.stop()
      if (heartbeatFailure) {
        throw new ScheduledSupabaseCircuitOpenError('scheduled_runtime_lease_renewal')
      }
      const recovery = await scheduledRuntimeCoordinatorCallWithTimeout(
        'record_recovery_success',
        coordinator.recordRecoverySuccess({ leaseId }),
      )
      leaseFinalized = recovery.applied
      if (!recovery.applied) {
        throw new ScheduledSupabaseCircuitOpenError('scheduled_runtime_recovery_completion')
      }
      console.info(JSON.stringify({
        event: 'scheduled_runtime_recovery_probe_succeeded',
        mode: recovery.state.mode,
        recoverySuccesses: recovery.state.recoverySuccesses,
        scheduledTime: controller.scheduledTime,
      }))
      return
    }

    // This remains the first database action in every normal minute cycle. The
    // RPC is idempotent by jobRunId, and its hard deadline prevents a stalled
    // pool from keeping overlapping Worker invocations alive for several minutes.
    try {
      automation = await rpc<Record<string, unknown>>(
        config,
        'service_run_timekeeping_automation',
        { target_job_run_id: jobRunId },
        config.serviceRoleKey,
      )
    } catch (error) {
      if (isScheduledContainmentError(error)) throw error
      automation = scheduledRequiredLaneFailure(
        requiredLaneFailures,
        'timekeeping_automation',
        error,
        'Unknown timekeeping automation failure',
      )
      console.error(JSON.stringify({ event: 'timekeeping_automation_failed', ...automation }))
    }

    // Automatic clock-out and other timekeeping notices are part of the minute
    // lane. Claim and finish them before patrol, document, HR, or general-email
    // work so a noncritical failure cannot strand a critical timekeeping notice.
    const timekeepingNotifications = await processNotificationJobs(environment, 25, rpc, 'timekeeping')
    if (timekeepingNotifications.failed.length > 0) {
      requiredLaneFailures.push({
        lane: 'timekeeping_notification_delivery',
        message: `${timekeepingNotifications.failed.length} critical timekeeping notification delivery attempt(s) failed.`,
      })
      console.error(JSON.stringify({
        event: 'timekeeping_notification_delivery_failed',
        failureCount: timekeepingNotifications.failed.length,
      }))
    }

    if (attendanceSafetyRefreshDue) {
      try {
        attendanceScheduleRefresh = await rpc<Record<string, unknown>>(
          config,
          'service_refresh_attendance_alert_schedule_state',
          { target_full_reconciliation: attendanceFullReconciliation },
          config.serviceRoleKey,
        )
      } catch (error) {
        if (isScheduledContainmentError(error)) throw error
        attendanceScheduleRefresh = scheduledRequiredLaneFailure(
          requiredLaneFailures,
          'attendance_alert_schedule_refresh',
          error,
          'Unknown attendance schedule refresh failure',
        )
        console.error(JSON.stringify({ event: 'attendance_alert_schedule_refresh_failed', ...attendanceScheduleRefresh }))
      }
    } else {
      attendanceScheduleRefresh = { reason: 'five_minute_safety_interval', status: 'skipped' }
    }

    try {
      alertLifecycle = await rpc<Record<string, unknown>>(
        config,
        'service_reconcile_operational_alert_lifecycle',
        { target_full_reconciliation: operationalAlertFullReconciliation },
        config.serviceRoleKey,
      )
    } catch (error) {
      if (isScheduledContainmentError(error)) throw error
      alertLifecycle = scheduledRequiredLaneFailure(
        requiredLaneFailures,
        'operational_alert_lifecycle',
        error,
        'Unknown operational-alert lifecycle failure',
      )
      console.error(JSON.stringify({ event: 'operational_alert_lifecycle_reconciliation_failed', ...alertLifecycle }))
    }

    try {
      await queueSupportFirstResponseOverdue((name, parameters) => rpc(config, name, parameters, config.serviceRoleKey))
    } catch (error) {
      if (isScheduledContainmentError(error)) throw error
      console.error(JSON.stringify({
        event: 'support_first_response_overdue_failed',
        message: error instanceof Error ? error.message : 'Unknown overdue first-response failure',
      }))
    }

    // Everything below is deliberately serial. Once any RPC reports transient
    // pool pressure, the per-invocation circuit opens and no new noncritical
    // Supabase work is started during this trigger.
    const patrol = await rpc<Record<string, unknown>>(
      config,
      'service_reconcile_patrol_obligations',
      {},
      config.serviceRoleKey,
    )
    const scheduledAnnouncements = await rpc<Record<string, unknown>>(
      config,
      'service_publish_due_announcement_work_items',
      { target_limit: 25 },
      config.serviceRoleKey,
    )

    try {
      offboardingDue = await rpc<Record<string, unknown>>(
        config,
        'service_refresh_hr_offboarding_due_cases',
        {},
        config.serviceRoleKey,
      )
    } catch (error) {
      if (isScheduledContainmentError(error)) throw error
      offboardingDue = scheduledRequiredLaneFailure(
        requiredLaneFailures,
        'hr_offboarding_due_cases',
        error,
        'Unknown offboarding queue refresh failure',
      )
      console.error(JSON.stringify({ event: 'offboarding_due_refresh_failed', ...offboardingDue }))
    }

    const hrAutomation = await processHrAutomationJobs(environment, 10, rpc)
    const signatureFinalization = await processSignatureFinalizationJobs(
      environment,
      2,
      rpc,
      scheduledAbortController.signal,
    )

    try {
      coverageNotifications = await rpc<Record<string, unknown>>(
        config,
        'service_process_shift_coverage_notification_waves',
        { target_limit: 25 },
        config.serviceRoleKey,
      )
    } catch (error) {
      if (isScheduledContainmentError(error)) throw error
      coverageNotifications = scheduledRequiredLaneFailure(
        requiredLaneFailures,
        'shift_coverage_notifications',
        error,
        'Unknown coverage notification failure',
      )
      console.error(JSON.stringify({ event: 'shift_coverage_notifications_failed', ...coverageNotifications }))
    }

    const notifications = await processNotificationJobs(environment, 25, rpc, 'noncritical')
    const pushJobs = await processPushJobs(environment, rpc)
    if (pushJobs.status === 'deferred') {
      requiredLaneFailures.push({
        lane: 'push_delivery',
        message: 'Push delivery was deferred after an application failure.',
      })
    }

    let sygtasksScheduledWork: Record<string, unknown>
    try {
      sygtasksScheduledWork = await processSygTasksReminderJobs(environment, rpc)
      console.info(JSON.stringify({ event: 'sygtasks_scheduled_work_processed', sygtasksScheduledWork }))
    } catch (error) {
      if (isScheduledContainmentError(error)) throw error
      sygtasksScheduledWork = scheduledRequiredLaneFailure(
        requiredLaneFailures,
        'sygtasks_scheduled_work',
        error,
        'Unknown scheduled task processing failure',
      )
      console.error(JSON.stringify({
        event: 'sygtasks_scheduled_work_failed',
        ...sygtasksScheduledWork,
      }))
    }

    if (availabilityRecoveryDue) {
      const cleanup = await purgeExpiredSygSphereUploads(environment, rpc, 25, scheduledAbortController.signal)
      if (cleanup.deleted > 0 || cleanup.absent > 0 || cleanup.failed > 0) {
        console.info(JSON.stringify({ event: 'sygsphere_upload_cleanup', ...cleanup }))
      }

      const hrRecovery = await recoverLegacyHrDocumentAvailability(environment, rpc, 25, scheduledAbortController.signal)
      if (hrRecovery.recovered > 0 || hrRecovery.failed > 0) {
        console.info(JSON.stringify({ event: 'hr_document_availability_recovery', ...hrRecovery }))
      }

      const fileRecovery = await recoverStoredSygSphereFiles(environment, rpc, 25, scheduledAbortController.signal)
      if (fileRecovery.recovered > 0 || fileRecovery.failed > 0) {
        console.info(JSON.stringify({ event: 'sygsphere_file_availability_recovery', ...fileRecovery }))
      }

      const resumableRecovery = await recoverStoredSygSphereResumableUploads(environment, rpc, 25, scheduledAbortController.signal)
      if (resumableRecovery.recovered > 0 || resumableRecovery.failed > 0) {
        console.info(JSON.stringify({ event: 'sygsphere_resumable_availability_recovery', ...resumableRecovery }))
      }
    }

    console.info(JSON.stringify({
      alertLifecycle,
      attendanceSafetyRefreshDue,
      attendanceScheduleRefresh,
      automation,
      availabilityRecoveryDue,
      coverageNotifications,
      cron: controller.cron,
      attendanceFullReconciliation,
      // Preserve the original observability contract for dashboards and
      // consumers that still treat the attendance pass as the daily marker.
      fullReconciliation: attendanceFullReconciliation,
      hrAutomation,
      jobRunId,
      notifications,
      offboardingDue,
      operationalAlertFullReconciliation,
      patrol,
      pushJobs,
      requiredLaneFailures,
      scheduledAnnouncements,
      scheduledTime: controller.scheduledTime,
      signatureFinalization,
      sygtasksScheduledWork,
      timekeepingNotifications,
    }))
    const heartbeatFailure = await leaseHeartbeat.stop()
    if (heartbeatFailure) {
      throw new ScheduledSupabaseCircuitOpenError('scheduled_runtime_lease_renewal')
    }
    if (requiredLaneFailures.length > 0) {
      console.error(JSON.stringify({
        event: 'scheduled_runtime_full_success_withheld',
        failedLanes: requiredLaneFailures.map(({ lane }) => lane),
        scheduledTime: controller.scheduledTime,
      }))
      return
    }
    const completion = await scheduledRuntimeCoordinatorCallWithTimeout(
      'record_full_success',
      coordinator.recordFullSuccess({
        leaseId,
        sourceCommit: sourceCommit.value,
      }),
    )
    leaseFinalized = completion.applied
    if (!completion.applied) {
      console.error(JSON.stringify({
        event: 'scheduled_runtime_completion_ignored',
        reason: 'stale_or_expired_lease',
        scheduledTime: controller.scheduledTime,
      }))
    }
  } catch (error) {
    const heartbeatFailure = await leaseHeartbeat.stop()
    if (error instanceof ScheduledRuntimeCoordinatorTimeoutError) {
      // A timed-out mutation has an ambiguous outcome. Keep the renewable lease
      // fenced until its bounded expiry instead of racing it with a release.
      leaseFinalized = true
    }
    const effectiveError = heartbeatFailure && !isScheduledContainmentError(error)
      ? new ScheduledSupabaseCircuitOpenError('scheduled_runtime_lease_renewal')
      : error
    if (isScheduledContainmentError(effectiveError)) {
      const containmentStatus = effectiveError instanceof ScheduledSupabaseUnavailableError ? effectiveError.status : null
      try {
        const failure = await scheduledRuntimeCoordinatorCallWithTimeout(
          'record_failure',
          coordinator.recordFailure({
            leaseId,
            operation: circuit.failedOperation ?? effectiveError.operation,
            status: circuit.failedStatus ?? containmentStatus,
            timedOut: circuit.timedOut || containmentStatus === 504,
          }),
        )
        leaseFinalized = failure.applied
      } catch (coordinatorError) {
        if (coordinatorError instanceof ScheduledRuntimeCoordinatorTimeoutError) {
          // Preserve the lease fence while the failure mutation outcome is
          // ambiguous. A later cycle can safely continue after lease expiry.
          leaseFinalized = true
        }
        console.error(JSON.stringify({
          event: 'scheduled_runtime_failure_record_failed',
          message: coordinatorError instanceof Error ? coordinatorError.message : 'Scheduled runtime failure could not be persisted.',
          scheduledTime: controller.scheduledTime,
        }))
      }
      console.error(JSON.stringify({
        event: 'scheduled_work_contained',
        failedOperation: circuit.failedOperation ?? effectiveError.operation,
        scheduledTime: controller.scheduledTime,
        status: circuit.failedStatus ?? containmentStatus,
        timedOut: circuit.timedOut || containmentStatus === 504,
      }))
      return
    }
    console.error(JSON.stringify({
      event: 'scheduled_work_failed',
      message: effectiveError instanceof Error ? effectiveError.message : 'Unknown scheduled work failure',
      scheduledTime: controller.scheduledTime,
    }))
  } finally {
    await leaseHeartbeat.stop()
    if (!leaseFinalized) {
      try {
        await scheduledRuntimeCoordinatorCallWithTimeout(
          'release_cycle',
          coordinator.releaseCycle({ leaseId }),
        )
      } catch (error) {
        console.error(JSON.stringify({
          event: 'scheduled_runtime_lease_release_failed',
          message: error instanceof Error ? error.message : 'Scheduled runtime lease release failed.',
          scheduledTime: controller.scheduledTime,
        }))
      }
    }
    clearTimeout(scheduledBudgetTimeout)
  }
}

export default {
  async fetch(request: Request, environment: Environment, context?: WorkerExecutionContext): Promise<Response> {
    const url = new URL(request.url)
    const requestId = crypto.randomUUID()
    let response: Response

    const canonicalNavigationRedirect = legacyProductionNavigationRedirect(request, environment, url)

    if (canonicalNavigationRedirect) {
      response = canonicalNavigationRedirect
    } else if ((url.pathname === '/fire-watch' || url.pathname === '/fire-watch/')
      && (request.method === 'GET' || request.method === 'HEAD')
      && url.origin === 'https://app.sygilant.us') {
      // Hand off to the protected register without forwarding user-supplied parameters.
      response = new Response(null, { status: 302, headers: {
        location: 'https://app.sygilant.us/open/fire-watch', 'cache-control': 'no-store', 'referrer-policy': 'no-referrer',
      } })
    } else if (url.pathname === '/api/v1/health') {
      if (request.method !== 'GET' && request.method !== 'HEAD') {
        response = json(
          { error: 'method_not_allowed', requestId },
          405,
          { allow: 'GET, HEAD' },
        )
      } else {
        response = json({ status: 'ok', service: 'sygshift', version: 'v1' })
        if (request.method === 'HEAD') {
          response = new Response(null, { headers: response.headers, status: response.status })
        }
      }
    } else if (url.pathname === '/api/v1/ready') {
      if (request.method !== 'GET' && request.method !== 'HEAD') {
        response = json(
          { error: 'method_not_allowed', requestId },
          405,
          { allow: 'GET, HEAD' },
        )
      } else {
        response = await readiness(environment, requestId)
        if (request.method === 'HEAD') {
          response = new Response(null, { headers: response.headers, status: response.status })
        }
      }
    } else if (url.pathname === '/api/v1/notifications/push/config') {
      response = request.method === 'GET'
        ? json({ publicKey: environment.SYGSHIFT_PUSH_PUBLIC_KEY || null, configured: Boolean(environment.SYGSHIFT_PUSH_PUBLIC_KEY && environment.SYGSHIFT_PUSH_PRIVATE_KEY && environment.SYGSHIFT_PUSH_HOOK_SECRET) })
        : json({ error: 'method_not_allowed' }, 405)
    } else if (url.pathname === '/api/v1/notifications/push/dispatch') {
      if (request.method !== 'POST') response = json({ error: 'method_not_allowed' }, 405)
      else if (!await validPushHook(request.headers.get('authorization'), environment.SYGSHIFT_PUSH_HOOK_SECRET || '')) response = json({ error: 'unauthorized' }, 401)
      else if (!context) response = json({ error: 'dispatch_unavailable' }, 503)
      else {
        context.waitUntil(processPushJobs(environment))
        response = json({ accepted: true }, 202)
      }
    } else if (url.pathname.startsWith('/api/v1/auth/shared-identity/')) {
      response = await handleSharedIdentityRequest(request, environment, requestId)
        ?? errorJson('not_found', requestId, 404)
    } else if (url.pathname === '/api/v1/apps/sygilant/launch' || url.pathname === '/api/v1/apps/sygilant/introspect') {
      response = await handleSygilantSharedIdentityRequest(request, environment, requestId)
        ?? errorJson('not_found', requestId, 404)
    } else if (
      url.pathname === emergencyPlatformSessionRegisterPath
      || url.pathname === emergencyPlatformSessionAcknowledgementPath
    ) {
      try {
        response = await handleEmergencyPlatformSessionApi(request, environment, requestId)
      } catch (error) {
        if (error instanceof Response) {
          const payload = await error.json().catch(() => ({ error: 'auth_required' })) as { error?: string }
          response = errorJson(payload.error ?? 'auth_required', requestId, error.status)
        } else {
          response = error instanceof ApiError
            ? errorJson(error.code, requestId, error.status, error.message)
            : errorJson('emergency_platform_session_failed', requestId, 503, 'The centralized access session request failed.')
        }
      }
    } else if (url.pathname === '/api/v1/auth/password-reset/request') {
      try {
        response = await handleSelfServicePasswordResetApi(request, environment, requestId)
      } catch (error) {
        console.error(JSON.stringify({
          event: 'hr_system_rollout_failed',
          message: error instanceof Error ? error.message : 'Unknown rollout failure',
          requestId,
        }))
        response = error instanceof ApiError
          ? errorJson(error.code, requestId, error.status, error.message)
          : errorJson('password_reset_unavailable', requestId, 503, 'Password recovery is temporarily unavailable.')
      }
    } else if (url.pathname === '/api/v1/auth/username-recovery/request') {
      try {
        response = await handleSelfServiceUsernameRecoveryApi(request, environment, requestId)
      } catch (error) {
        console.error(JSON.stringify({
          event: 'username_recovery_request_failed',
          failureType: error instanceof ApiError ? error.code : 'username_recovery_unavailable',
          requestId,
        }))
        response = error instanceof ApiError
          ? errorJson(error.code, requestId, error.status, error.message)
          : errorJson('username_recovery_unavailable', requestId, 503, 'Username recovery is temporarily unavailable.')
      }
    } else if (url.pathname === '/api/v1/internal/document-pipeline/canary') {
      try {
        response = await handleDocumentPipelineCanary(request, environment, requestId)
      } catch (error) {
        console.error(JSON.stringify({
          event: 'document_pipeline_canary_failed',
          message: error instanceof Error ? error.message : 'Unknown canary failure',
          requestId,
        }))
        response = error instanceof ApiError
          ? errorJson(error.code, requestId, error.status, error.message)
          : errorJson('document_pipeline_canary_failed', requestId, 503, 'The protected document release canary failed.')
      }
    } else if (url.pathname === '/api/v1/internal/hr-system-rollout/upload' || url.pathname === '/api/v1/internal/hr-system-rollout/register') {
      try {
        const actorId = await requireHrSystemRollout(request, environment)
        response = url.pathname.endsWith('/upload')
          ? await handleHrDocumentUpload(request, environment, requestId, actorId)
          : await handleHrSystemRegistration(request, environment, requestId, actorId)
      } catch (error) {
        response = error instanceof ApiError
          ? errorJson(error.code, requestId, error.status, error.message)
          : errorJson('hr_system_rollout_failed', requestId, 503, 'The controlled HR rollout request failed.')
      }
    } else if (url.pathname.startsWith('/api/comms/v1/')) {
      try {
        response = await handleSygSphereCommunicationsApi(request, environment, requestId)
      } catch (error) {
        if (error instanceof Response) {
          const payload = await error.json().catch(() => ({ error: 'auth_required' })) as { error?: string }
          response = errorJson(payload.error ?? 'auth_required', requestId, error.status)
        } else {
          response = error instanceof ApiError
            ? errorJson(error.code, requestId, error.status, error.message)
            : errorJson('communications_unavailable', requestId, 503, 'Communications are not available yet. Continue using SygSphere messages and Dispatch.')
        }
      }
    } else if (
      url.pathname === '/api/v1/account/photo'
      || url.pathname.startsWith('/api/v1/account/email-verification/')
    ) {
      try {
        response = await handleMyAccountApi(request, environment, requestId)
      } catch (error) {
        if (error instanceof Response) {
          const payload = await error.json().catch(() => ({ error: 'auth_required' })) as { error?: string }
          response = errorJson(payload.error ?? 'auth_required', requestId, error.status)
        } else {
          response = error instanceof ApiError
            ? errorJson(error.code, requestId, error.status, error.message)
            : errorJson('account_request_failed', requestId, 500, 'Your account request could not be completed.')
        }
      }
    } else if (url.pathname.startsWith('/api/v1/account/security-keys')) {
      try {
        response = await handleAccountSecurityKeysApi(request, environment, requestId)
      } catch (error) {
        if (error instanceof Response) {
          const payload = await error.json().catch(() => ({ error: 'auth_required' })) as { error?: string }
          response = errorJson(payload.error ?? 'auth_required', requestId, error.status)
        } else {
          response = error instanceof ApiError
            ? errorJson(error.code, requestId, error.status, error.message)
            : errorJson('security_key_request_failed', requestId, 500, 'The security-key request could not be completed.')
        }
      }
    } else if (url.pathname.startsWith('/api/v1/account/mfa-recovery')) {
      try {
        response = await handleAccountMfaRecoveryApi(request, environment, requestId)
      } catch (error) {
        response = error instanceof ApiError
          ? errorJson(error.code, requestId, error.status, error.message)
          : errorJson('mfa_recovery_request_failed', requestId, 500, 'The MFA recovery request failed.')
      }
    } else if (url.pathname.startsWith('/api/v1/admin/users')) {
      try {
        response = await handleAdminUsersApi(request, environment, requestId)
      } catch (error) {
        response = error instanceof LoginInstructionsError
          ? json({ error: error.code, detail: error.message, requestId, stage: error.stage }, error.status)
          : error instanceof ApiError
          ? errorJson(error.code, requestId, error.status, error.message)
          : errorJson('admin_user_request_failed', requestId, 500, 'The admin user request failed.')
      }
    } else if (url.pathname === '/api/v1/admin/notifications/process') {
      try {
        response = await handleNotificationProcessApi(request, environment, requestId)
      } catch (error) {
        response = error instanceof ApiError
          ? errorJson(error.code, requestId, error.status, error.message)
          : errorJson('notification_process_failed', requestId, 500, 'The notification delivery request failed.')
      }
    } else if (url.pathname === '/api/v1/time/attendance/report') {
      try {
        response = await handleAttendanceReportApi(request, environment, requestId)
      } catch (error) {
        response = error instanceof ApiError
          ? errorJson(error.code, requestId, error.status, error.message)
          : errorJson('attendance_report_failed', requestId, 500, 'The attendance report request failed.')
      }
    } else if (url.pathname.startsWith('/api/v1/licensing/')) {
      try {
        response = await handleLicensingDocumentsApi(request, environment, requestId)
      } catch (error) {
        if (error instanceof Response) {
          const payload = await error.json().catch(() => ({ error: 'auth_required' })) as { error?: string }
          response = errorJson(payload.error ?? 'auth_required', requestId, error.status)
        } else {
          response = error instanceof ApiError
            ? errorJson(error.code, requestId, error.status, error.message)
            : errorJson('licensing_document_request_failed', requestId, 500, 'The protected licensing document request could not be completed.')
        }
      }
    } else if (url.pathname.startsWith('/api/v1/clients/')) {
      try {
        response = await handleClientDocumentsApi(request, environment, requestId)
      } catch (error) {
        if (error instanceof Response) {
          const payload = await error.json().catch(() => ({ error: 'auth_required' })) as { error?: string }
          response = errorJson(payload.error ?? 'auth_required', requestId, error.status)
        } else {
          response = error instanceof ApiError
            ? errorJson(error.code, requestId, error.status, error.message)
            : errorJson('client_document_request_failed', requestId, 500, 'The protected client document request could not be completed.')
        }
      }
    } else if (url.pathname.startsWith('/api/v1/patrol/')) {
      try {
        response = await handlePatrolApi(request, environment, requestId)
      } catch (error) {
        if (error instanceof Response) {
          const payload = await error.json().catch(() => ({ error: 'auth_required' })) as { error?: string }
          response = errorJson(payload.error ?? 'auth_required', requestId, error.status)
        } else {
          response = error instanceof ApiError
            ? errorJson(error.code, requestId, error.status, error.message)
            : errorJson('patrol_request_failed', requestId, 500, 'The protected Patrol request could not be completed.')
        }
      }
    } else if (url.pathname === '/api/v1/hr/mfa/window') {
      try {
        response = await handleHrMfaWindowApi(request, environment, requestId)
      } catch (error) {
        if (error instanceof Response) {
          const payload = await error.json().catch(() => ({ error: 'auth_required' })) as { error?: string }
          response = errorJson(payload.error ?? 'auth_required', requestId, error.status)
        } else {
          response = error instanceof ApiError
            ? errorJson(error.code, requestId, error.status, error.message)
            : errorJson('hr_mfa_window_failed', requestId, 500, 'The HR verification window could not be checked.')
        }
      }
    } else if (url.pathname === '/api/v1/hr/operations/actions' || url.pathname === '/api/v1/hr/operations/options') {
      try {
        response = await handleHrOperationalAction(request, environment, requestId)
      } catch (error) {
        if (error instanceof Response) {
          const payload = await error.json().catch(() => ({ error: 'auth_required' })) as { error?: string }
          response = errorJson(payload.error ?? 'auth_required', requestId, error.status)
        } else {
          response = error instanceof ApiError
            ? errorJson(error.code, requestId, error.status, error.message)
            : errorJson('hr_operational_action_failed', requestId, 500, 'The HR action could not be completed.')
        }
      }
    } else if (url.pathname.startsWith('/api/v1/hr/recruiting')) {
      try {
        response = await handleHrRecruitingApi(request, environment, requestId)
      } catch (error) {
        if (error instanceof Response) {
          const payload = await error.json().catch(() => ({ error: 'auth_required' })) as { error?: string }
          response = errorJson(payload.error ?? 'auth_required', requestId, error.status)
        } else {
          response = error instanceof ApiError
            ? errorJson(error.code, requestId, error.status, error.message)
            : errorJson('hr_recruiting_request_failed', requestId, 500, 'The Recruiting request could not be completed.')
        }
      }
    } else if (url.pathname.startsWith('/api/v1/hr/leave')) {
      try {
        response = await handleHrLeaveApi(request, environment, requestId)
      } catch (error) {
        if (error instanceof Response) {
          const payload = await error.json().catch(() => ({ error: 'auth_required' })) as { error?: string }
          response = errorJson(payload.error ?? 'auth_required', requestId, error.status)
        } else {
          response = error instanceof ApiError
            ? errorJson(error.code, requestId, error.status, error.message)
            : errorJson('hr_leave_request_failed', requestId, 500, 'The Leave Administration request could not be completed.')
        }
      }
    } else if (url.pathname.startsWith('/api/v1/hr/benefits')) {
      try {
        response = await handleHrBenefitsApi(request, environment, requestId)
      } catch (error) {
        if (error instanceof Response) {
          const payload = await error.json().catch(() => ({ error: 'auth_required' })) as { error?: string }
          response = errorJson(payload.error ?? 'auth_required', requestId, error.status)
        } else {
          response = error instanceof ApiError
            ? errorJson(error.code, requestId, error.status, error.message)
            : errorJson('hr_benefits_request_failed', requestId, 500, 'The Benefits request could not be completed.')
        }
      }
    } else if (url.pathname.startsWith('/api/v1/hr/compensation')) {
      try {
        response = await handleHrCompensationApi(request, environment, requestId)
      } catch (error) {
        if (error instanceof Response) {
          const payload = await error.json().catch(() => ({ error: 'auth_required' })) as { error?: string }
          response = errorJson(payload.error ?? 'auth_required', requestId, error.status)
        } else {
          response = error instanceof ApiError
            ? errorJson(error.code, requestId, error.status, error.message)
            : errorJson('hr_compensation_request_failed', requestId, 500, 'The Compensation request could not be completed.')
        }
      }
    } else if (/^\/api\/v1\/hr\/(talent|learning|cases|safety|assets)(?:\/|$)/.test(url.pathname)) {
      try {
        response = await handleHrStage8Api(request, environment, requestId)
      } catch (error) {
        if (error instanceof Response) {
          const payload = await error.json().catch(() => ({ error: 'auth_required' })) as { error?: string }
          response = errorJson(payload.error ?? 'auth_required', requestId, error.status)
        } else {
          response = error instanceof ApiError
            ? errorJson(error.code, requestId, error.status, error.message)
            : errorJson('hr_stage8_request_failed', requestId, 500, 'The HR workspace request could not be completed.')
        }
      }
    } else if (url.pathname.startsWith('/api/v1/hr/payroll-integration')) {
      try {
        response = await handleHrStage10Api(request, environment, requestId)
      } catch (error) {
        if (error instanceof Response) {
          const payload = await error.json().catch(() => ({ error: 'auth_required' })) as { error?: string }
          response = errorJson(payload.error ?? 'auth_required', requestId, error.status)
        } else {
          response = error instanceof ApiError
            ? errorJson(error.code, requestId, error.status, error.message)
            : errorJson('hr_stage10_request_failed', requestId, 500, 'The payroll integration workspace could not be loaded.')
        }
      }
    } else if (/^\/api\/v1\/hr\/(offboarding|self-service|reporting)(?:\/|$)/.test(url.pathname)) {
      try {
        response = await handleHrStage9Api(request, environment, requestId)
      } catch (error) {
        if (error instanceof Response) {
          const payload = await error.json().catch(() => ({ error: 'auth_required' })) as { error?: string }
          response = errorJson(payload.error ?? 'auth_required', requestId, error.status)
        } else {
          response = error instanceof ApiError
            ? errorJson(error.code, requestId, error.status, error.message)
            : errorJson('hr_stage9_request_failed', requestId, 500, 'The HR workspace request could not be completed.')
        }
      }
    } else if (url.pathname === '/api/v1/reports/user-account-activity') {
      try {
        response = await handleUserAccountActivityReportApi(request, environment, requestId)
      } catch (error) {
        if (error instanceof Response) {
          const payload = await error.json().catch(() => ({ error: 'auth_required' })) as { error?: string }
          response = errorJson(payload.error ?? 'auth_required', requestId, error.status)
        } else {
          response = error instanceof ApiError
            ? errorJson(error.code, requestId, error.status, error.message)
            : error instanceof SupabaseRequestError && error.status < 500
              ? errorJson('account_activity_report_rejected', requestId, error.status === 404 ? 404 : 422, error.message)
              : errorJson('account_activity_report_failed', requestId, 500, 'The user account activity report could not be loaded.')
        }
      }
    } else if (url.pathname.startsWith('/api/v1/hr/onboarding')) {
      try {
        response = await handleHrOnboardingApi(request, environment, requestId)
      } catch (error) {
        if (error instanceof Response) {
          const payload = await error.json().catch(() => ({ error: 'auth_required' })) as { error?: string }
          response = errorJson(payload.error ?? 'auth_required', requestId, error.status)
        } else {
          response = error instanceof ApiError
            ? errorJson(error.code, requestId, error.status, error.message)
            : error instanceof SupabaseRequestError && error.status < 500
              ? errorJson('hr_onboarding_rejected', requestId, error.status === 404 ? 404 : 422, error.message)
              : errorJson('hr_onboarding_request_failed', requestId, 500, 'The Onboarding request could not be completed.')
        }
      }
    } else if (url.pathname.startsWith('/api/v1/hr/automation')) {
      try {
        response = await handleHrAutomationApi(request, environment, requestId)
      } catch (error) {
        if (error instanceof Response) {
          const payload = await error.json().catch(() => ({ error: 'auth_required' })) as { error?: string }
          response = errorJson(payload.error ?? 'auth_required', requestId, error.status)
        } else {
          response = error instanceof ApiError
            ? errorJson(error.code, requestId, error.status, error.message)
            : errorJson('hr_automation_request_failed', requestId, 500, 'The HR automation request could not be completed.')
        }
      }
    } else if (url.pathname.startsWith('/api/v1/training/documents/')) {
      try {
        const documentId = url.pathname.match(/^\/api\/v1\/training\/documents\/([0-9a-f-]{36})$/i)?.[1]
        response = documentId
          ? await handleAssignedTrainingDocument(request, environment, requestId, documentId)
          : errorJson('not_found', requestId, 404)
      } catch (error) {
        if (error instanceof Response) {
          const payload = await error.json().catch(() => ({ error: 'auth_required' })) as { error?: string }
          response = errorJson(payload.error ?? 'auth_required', requestId, error.status)
        } else {
          response = error instanceof ApiError
            ? errorJson(error.code, requestId, error.status, error.message)
            : errorJson('training_document_request_failed', requestId, 500, 'The assigned training material could not be opened.')
        }
      }
    } else if (url.pathname === '/api/v1/sygsphere/uploads' || /^\/api\/v1\/sygsphere\/uploads\/[0-9a-f-]{36}\/complete$/i.test(url.pathname)) {
      try {
        response = await handleSygSphereResumableUpload(request, environment, requestId)
      } catch (error) {
        if (error instanceof Response) {
          const payload = await error.json().catch(() => ({ error: 'auth_required' })) as { error?: string }
          response = errorJson(payload.error ?? 'auth_required', requestId, error.status)
        } else {
          response = error instanceof ApiError
            ? errorJson(error.code, requestId, error.status, error.message)
            : errorJson('sygsphere_upload_unavailable', requestId, 503, 'The protected file upload could not be completed safely. Your draft remains available; retry without leaving SygShift.')
        }
      }
    } else if (url.pathname.startsWith('/api/v1/sygsphere/files/')) {
      try {
        const session = await requireAuthenticatedSession(request, environment)
        const config = session.config
        response = await handleSphereFiles(request, {
          actorId: session.context.employee_id,
          authorize: (action, input) => callRpc({ publishableKey: config.publishableKey, url: config.url }, 'sygsphere_files', { action, input }, session.token, forwardedAssuranceHeaders(request)),
          operation: (action, input) => callRpc({ serviceRoleKey: config.serviceRoleKey, url: config.url }, 'service_sygsphere_file', { action, target_actor_id: session.context.employee_id, input }, config.serviceRoleKey),
          validate: validateHrDocumentFile,
          store: (path, bytes, mime) => storePrivateStorageObject(config, 'sygsphere-files', path, bytes, mime),
          fetch: (path) => fetchPrivateStorageObject(config, 'sygsphere-files', path),
        })
      } catch (error) {
        response = error instanceof Response ? error : error instanceof ApiError
          ? errorJson(error.code, requestId, error.status, error.message)
          : errorJson('sygsphere_file_unavailable', requestId, 403, 'This file request could not be completed. Check your conversation access and try again.')
      }
    } else if (url.pathname.startsWith('/api/v1/hr/documents')) {
      try {
        response = await handleHrDocumentsApi(request, environment, requestId)
      } catch (error) {
        if (error instanceof Response) {
          const payload = await error.json().catch(() => ({ error: 'auth_required' })) as { error?: string }
          response = errorJson(payload.error ?? 'auth_required', requestId, error.status)
        } else {
          if (!(error instanceof ApiError)) {
            console.error({
              event: 'hr_document_request_failed',
              requestId,
              operation: error instanceof SupabaseRequestError ? error.operation : 'document_request',
              upstreamStatus: error instanceof SupabaseRequestError ? error.status : null,
              upstreamCode: error instanceof SupabaseRequestError ? error.code : null,
            })
          }
          response = error instanceof ApiError
            ? errorJson(error.code, requestId, error.status, error.message)
            : errorJson('hr_document_request_failed', requestId, 500, 'The protected document request could not be completed.')
        }
      }
    } else if (url.pathname.startsWith('/api/')) {
      response = json({ error: 'not_found', requestId }, 404)
    } else {
      response = await environment.ASSETS.fetch(request)
    }

    return secureResponse(request, response, requestId)
  },
  async scheduled(
    controller: WorkerScheduledController,
    environment: Environment,
    context: WorkerExecutionContext,
  ): Promise<void> {
    context.waitUntil(runScheduledWorkerCycle(controller, environment))
  },
}
