import { z } from 'zod'
import { fetchWithIdentityVerification } from '../lib/identityVerificationCoordinator'
import { getSupabaseClient } from '../lib/supabase'
import { appendProtectedSessionHeaders } from '../lib/protectedSessionHeaders'
import { employeeLegalDisplayName } from '../lib/employeeName'
import type { SessionContext } from './auth'
import { securityKeySchema, type SecurityKeySummary } from './securityKeys'

const appRoleSchema = z.enum(['guard', 'dispatcher', 'scheduler', 'recruiting_licensing', 'supervisor', 'admin'])
const employmentTypeSchema = z.enum(['hourly', 'salary', 'flex'])
const employeeStatusSchema = z.enum(['onboarding', 'active', 'leave', 'inactive', 'separated'])
const accountStatusSchema = z.enum(['not_created', 'active', 'disabled'])
const employeeTimeZoneSchema = z.enum(['America/New_York', 'America/Chicago', 'America/Denver', 'America/Phoenix', 'America/Los_Angeles'])

const credentialSchema = z.object({
  id: z.string().uuid(),
  kind: z.enum(['guard_license', 'armed_guard', 'driver_license', 'first_aid_cpr', 'site_training', 'other']),
  status: z.enum(['pending', 'active', 'expired', 'suspended', 'revoked']),
  credentialNumber: z.string().nullable(),
  validFrom: z.string().nullable(),
  expiresOn: z.string().nullable(),
  notes: z.string().nullable(),
})

const accountSchema = z.object({
  authUserId: z.string().uuid(),
  invitedAt: z.string().nullable(),
  activatedAt: z.string().nullable(),
  disabledAt: z.string().nullable(),
  lastSignInAt: z.string().nullable(),
  mustChangePassword: z.boolean(),
  passwordChangedAt: z.string().nullable(),
  mfaEnrolledAt: z.string().nullable(),
  isBootstrapAdmin: z.boolean(),
  status: z.enum(['active', 'disabled']),
  trustedDeviceCount: z.number().int().nonnegative().optional(),
})

const adminUserSchema = z.object({
  id: z.string().uuid(),
  isTraining: z.boolean().optional(),
  employeeNumber: z.string().nullable(),
  jobTitle: z.string().nullable(),
  username: z.string(),
  firstName: z.string(),
  middleName: z.string().nullable(),
  lastName: z.string(),
  preferredName: z.string().nullable(),
  displayName: z.string(),
  role: appRoleSchema,
  employmentType: employmentTypeSchema,
  timeZone: employeeTimeZoneSchema,
  status: employeeStatusSchema,
  photoPath: z.string().nullable(),
  hiredOn: z.string().nullable(),
  separatedOn: z.string().nullable(),
  personalEmail: z.string().nullable(),
  companyEmail: z.string().nullable(),
  mobilePhone: z.string().nullable(),
  account: accountSchema.nullable(),
  accountStatus: accountStatusSchema,
  credentials: z.array(credentialSchema),
})

const adminUserDirectorySchema = z.object({
  serverTimestamp: z.string(),
  currentEmployeeId: z.string().uuid(),
  users: z.array(adminUserSchema),
})

const provisioningCredentialSchema = z.object({
  displayName: z.string(),
  username: z.string(),
  role: appRoleSchema,
  temporaryPassword: z.string(),
  action: z.string(),
})

const provisioningResponseSchema = z.object({
  requestId: z.string(),
  provisioned: z.array(provisioningCredentialSchema).optional(),
  failures: z.array(z.object({
    displayName: z.string(),
    username: z.string(),
    error: z.string(),
  })).optional(),
  displayName: z.string().optional(),
  username: z.string().optional(),
  role: appRoleSchema.optional(),
  temporaryPassword: z.string().optional(),
  action: z.string().optional(),
})

const loginEmailResponseSchema = z.object({
  requestId: z.string(),
  sent: z.array(z.object({
    displayName: z.string(),
    email: z.string().nullable(),
    username: z.string(),
  })).optional(),
  failures: z.array(z.object({
    displayName: z.string(),
    username: z.string(),
    error: z.string(),
  })).optional(),
  displayName: z.string().optional(),
  email: z.string().nullable().optional(),
  username: z.string().optional(),
  action: z.string().optional(),
})

const mfaResetResponseSchema = z.object({
  displayName: z.string(),
  factorsRemoved: z.number().int().nonnegative(),
  requestId: z.string(),
  securityKeysRevoked: z.number().int().nonnegative(),
  securityKeySessionsRevoked: z.number().int().nonnegative(),
  trustedDevicesRevoked: z.number().int().nonnegative(),
  username: z.string(),
})

const adminSecurityKeysResponseSchema = z.object({
  displayName: z.string(),
  employeeId: z.string().uuid(),
  keys: z.array(securityKeySchema),
  requestId: z.string(),
})

const adminSecurityKeyRemovalResponseSchema = z.object({
  displayName: z.string(),
  employeeId: z.string().uuid(),
  removed: z.boolean(),
  requestId: z.string(),
  securityKeySessionsRevoked: z.number().int().nonnegative(),
})

const passwordResetResponseSchema = z.object({
  displayName: z.string(),
  email: z.string(),
  requestId: z.string(),
  username: z.string(),
})

const welcomeEmailResponseSchema = z.object({
  requestId: z.string(),
  displayName: z.string(),
  delivery: z.unknown().optional(),
  email: z.string().nullable(),
  username: z.string(),
})

const recentlyDeletedRecordSchema = z.object({
  id: z.string().uuid(),
  recordType: z.enum(['employee', 'site', 'post']),
  recordId: z.string().uuid(),
  displayName: z.string(),
  metadata: z.unknown(),
  deletedBy: z.string().uuid().nullable(),
  deletedAt: z.string(),
  expiresAt: z.string(),
  canRestoreRecord: z.boolean().optional(),
})

const restoreRemovedEmployeeInputSchema = z.object({
  deletedRecordId: z.string().uuid(),
  employeeId: z.string().uuid(),
  reason: z.string().trim().min(8).max(500),
})

const restoreRemovedEmployeeResultSchema = z.object({
  deletedId: z.string().uuid(),
  employeeId: z.string().uuid(),
  displayName: z.string().min(1),
  status: z.literal('separated'),
  accountAccess: z.literal('unchanged'),
  restorationMode: z.literal('record_only'),
  alreadyRestored: z.boolean(),
})

const deleteEmployeeResponseSchema = z.object({
  deletedId: z.string().uuid(),
  employeeId: z.string().uuid(),
  displayName: z.string(),
  expiresAt: z.string(),
  removalMode: z.literal('history_preserving'),
})

const employeeRemovalPreviewSchema = z.object({
  employeeId: z.string().uuid(),
  displayName: z.string(),
  username: z.string(),
  operationalHistory: z.object({
    shiftAssignments: z.number().int().nonnegative(),
    shiftRequests: z.number().int().nonnegative(),
    timeEvents: z.number().int().nonnegative(),
    timeOffRequests: z.number().int().nonnegative(),
    callOffReports: z.number().int().nonnegative(),
    credentials: z.number().int().nonnegative(),
  }),
})

export type AppRole = z.infer<typeof appRoleSchema>
export type CredentialKind = z.infer<typeof credentialSchema>['kind']
export type CredentialStatus = z.infer<typeof credentialSchema>['status']
export type EmploymentType = z.infer<typeof employmentTypeSchema>
export type EmployeeStatus = z.infer<typeof employeeStatusSchema>
export type AccountStatus = z.infer<typeof accountStatusSchema>
export type EmployeeTimeZone = z.infer<typeof employeeTimeZoneSchema>
export type AdminUser = z.infer<typeof adminUserSchema>
export type AdminUserDirectory = z.infer<typeof adminUserDirectorySchema>
export type ProvisioningCredential = z.infer<typeof provisioningCredentialSchema>
export type LoginEmailResult = z.infer<typeof loginEmailResponseSchema>
export type EmployeePasswordResetResult = z.infer<typeof passwordResetResponseSchema>
export type WelcomeEmailResult = z.infer<typeof welcomeEmailResponseSchema>

export function adminEmailRequestReference(value: unknown): string | null {
  return typeof value === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value) ? value : null
}

export class AdminEmailRequestError extends Error {
  readonly requestId: string | null
  readonly code: string | null
  readonly status: number

  constructor(message: string, status: number, code: string | null, requestId: string | null) {
    const reference = adminEmailRequestReference(requestId)
    super(`${message}${reference ? ` Request ${reference}.` : ''}`)
    this.name = 'AdminEmailRequestError'
    this.status = status
    this.code = code
    this.requestId = reference
  }
}

const accountEmailErrorMessages: Record<string, string> = {
  auth_required: 'Sign in again before sending employee email.',
  access_revoked: 'This signed-in session no longer has access.',
  admin_mfa_required: 'Verify MFA before sending employee email.',
  operations_mfa_required: 'Verify MFA before sending employee email.',
  new_user_invites_permission_required: 'New User Invites permission is required to send onboarding email.',
  admin_users_permission_required: 'User account management permission is required.',
  employee_not_found: 'The active employee record could not be found. Refresh User Accounts before retrying.',
  employee_personal_email_required: 'Add an approved personal email before sending employee email.',
  email_recipient_suppressed: 'The recipient is blocked by the current delivery safeguards. Review the approved personal email before retrying.',
  invalid_temporary_password: 'Temporary password must be text.',
  temporary_password_rejected: 'The temporary password does not meet the account security requirements.',
  temporary_password_disabled: 'Temporary passwords are no longer issued. Send the Sygilant activation link instead.',
  email_not_configured: 'Employee email is temporarily unavailable. Contact the administrator.',
  email_delivery_failed: 'Email delivery could not be confirmed. Review the refreshed account status before retrying.',
  admin_user_request_failed: 'The employee email request could not be completed. Review the refreshed account status before retrying.',
  login_instructions_target_lookup_failed: 'The employee account target could not be verified. Review the refreshed account status before retrying.',
  login_instructions_auth_lookup_failed: 'Account lookup could not be completed. Review the refreshed account status before retrying.',
  login_instructions_auth_create_failed: 'Account creation could not be confirmed. Review the refreshed account status before retrying.',
  login_instructions_auth_update_failed: 'Account preparation could not be confirmed. Review the refreshed account status before retrying.',
  login_instructions_account_link_failed: 'The employee account link could not be confirmed. Review the refreshed account status before retrying.',
  login_instructions_email_failed: 'Login-instructions delivery could not be confirmed. Review account status and delivery history before retrying.',
}

function accountEmailFailure(response: Response, payload: unknown): AdminEmailRequestError {
  const record = payload && typeof payload === 'object' ? payload as Record<string, unknown> : null
  const code = typeof record?.error === 'string' && Object.hasOwn(accountEmailErrorMessages, record.error) ? record.error : null
  const requestId = adminEmailRequestReference(record?.requestId) ?? adminEmailRequestReference(response.headers.get('x-request-id'))
  let message = code ? accountEmailErrorMessages[code] : 'The employee email request could not be completed. Review the refreshed account status before retrying.'
  if (code === 'temporary_password_rejected' && typeof record?.detail === 'string') {
    const allowed = new Set(['Use at least 12 characters.', 'Add a lowercase letter.', 'Add an uppercase letter.', 'Add a number.', 'Add a symbol.', 'Do not include the username.', 'Avoid common or company-related words.'])
    const parts = record.detail.split(/(?<=\.)\s+/)
    if (parts.length > 0 && parts.length <= allowed.size && parts.every((part) => allowed.has(part))) message = parts.join(' ')
  }
  return new AdminEmailRequestError(message, response.status, code, requestId)
}
export type RecentlyDeletedRecord = z.infer<typeof recentlyDeletedRecordSchema>
export type RestoreRemovedEmployeeResult = z.infer<typeof restoreRemovedEmployeeResultSchema>
export type DeleteEmployeeResult = z.infer<typeof deleteEmployeeResponseSchema>
export type EmployeeRemovalPreview = z.infer<typeof employeeRemovalPreviewSchema>
export interface EmployeeMutationInput {
  employeeId?: string
  employeeNumber?: string | null
  jobTitle?: string | null
  firstName: string
  middleName?: string | null
  lastName: string
  preferredName?: string | null
  role: AppRole
  employmentType: EmploymentType
  timeZone: EmployeeTimeZone
  status: EmployeeStatus
  personalEmail?: string | null
  companyEmail?: string | null
  mobilePhone?: string | null
  accessRoleIds?: string[]
}

export interface EmployeeCredentialMutationInput {
  employeeId: string
  kind: CredentialKind
  status: CredentialStatus
  credentialNumber?: string | null
  validFrom?: string | null
  expiresOn?: string | null
  notes?: string | null
}

function withLegalDisplayName(user: AdminUser): AdminUser {
  return {
    ...user,
    displayName: employeeLegalDisplayName(user),
  }
}

function cleanOptional(value: string | null | undefined): string | null {
  const clean = value?.trim()
  return clean ? clean : null
}

function employeeRpcPayload(input: EmployeeMutationInput) {
  return {
    target_company_email: cleanOptional(input.companyEmail),
    target_employee_number: cleanOptional(input.employeeNumber),
    target_employment_type: input.employmentType,
    target_first_name: input.firstName.trim(),
    target_job_title: cleanOptional(input.jobTitle),
    target_last_name: input.lastName.trim(),
    target_middle_name: cleanOptional(input.middleName),
    target_mobile_phone: cleanOptional(input.mobilePhone),
    target_personal_email: cleanOptional(input.personalEmail),
    target_preferred_name: cleanOptional(input.preferredName),
    target_role: input.role,
    target_status: input.status,
  }
}

async function authHeaders(): Promise<Headers> {
  const { data, error } = await getSupabaseClient().auth.getSession()
  if (error || !data.session?.access_token) throw new Error('Your secure session is not available.')
  return appendProtectedSessionHeaders({
    authorization: `Bearer ${data.session.access_token}`,
    'content-type': 'application/json',
  })
}

export interface TestAccountSetup {
  requestId: string
  firstName: string
  lastName: string
  username: string
  role: 'guard'
  accessRoleIds: []
  employmentType: EmploymentType
  timeZone: EmployeeTimeZone
  activationHours: number
}

export const testAccessHours = z.number().int().min(1).max(168)
const testAccessSnapshot = z.object({
  ok: z.literal(true),
  revision: z.number().int().nonnegative(),
  serverTime: z.iso.datetime({ offset: true }),
  accounts: z.array(z.object({
    employeeId: z.string().uuid(),
    guardEligible: z.boolean(),
    state: z.enum(['active', 'inactive', 'expired', 'blocked']),
    expiresAt: z.iso.datetime({ offset: true }).nullable(),
  })),
}).refine(({ accounts, serverTime }) =>
  new Set(accounts.map(account => account.employeeId)).size === accounts.length
  && accounts.every(account => {
    if (!account.guardEligible && account.state !== 'blocked') return false
    if (account.state === 'active') return account.expiresAt !== null && Date.parse(account.expiresAt) > Date.parse(serverTime)
    if (account.state === 'expired') return account.expiresAt !== null
    return account.expiresAt === null
  }))

export type TestAccessSnapshot = z.infer<typeof testAccessSnapshot>
export type TestAccessChange = {
  requestId: string
  revision: number
} & (
  | { action: 'activate' | 'extend'; employeeId: string; activationHours: number }
  | { action: 'deactivate'; employeeId: string; activationHours: null }
  | { action: 'deactivate_all'; employeeId: null; activationHours: null }
)

// A lost response may represent a committed extension. Never retry it automatically.
export async function requestTestAccess(request: TestAccessChange | { action: 'list' }) {
  const unconfirmed = new Error(request.action === 'list'
    ? 'Test access could not be loaded. Refresh to check again.'
    : 'The change could not be confirmed. Check the refreshed access times before trying again.')
  const headers = await authHeaders().catch(() => { throw new Error('Sign in again to manage test access.') })
  const response = await fetch('/api/v1/admin/users/test-accounts/access', {
    method: 'POST', headers, body: JSON.stringify(request),
    cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(30_000),
  }).catch(() => { throw unconfirmed })
  if (response.status === 401 || response.status === 403) throw new Error('A verified System Admin is required to manage test access.')
  if (response.status === 409) throw new Error('Test access changed. Check the refreshed times before trying again.')
  if (response.status === 400) throw new Error('Check the account and hours. Test access cannot exceed 168 hours from now.')
  if (response.status !== 200) throw unconfirmed
  const result = testAccessSnapshot.safeParse(await response.json().catch(() => null))
  if (!result.success) throw unconfirmed
  const snapshot = result.data
  if (request.action !== 'list') {
    const target = snapshot.accounts.find(account => account.employeeId === request.employeeId)
    const confirmed = request.action === 'deactivate_all'
      ? !snapshot.accounts.some(account => account.state === 'active')
      : target?.state === (request.action === 'deactivate' ? 'inactive' : 'active')
    if (!confirmed || snapshot.revision <= request.revision) throw unconfirmed
  }
  return snapshot
}

const testAccountReceipt = z.object({
  ok: z.literal(true),
  account: z.object({
    ready: z.literal(true),
    employeeId: z.string().uuid(),
    employeeNumber: z.string().trim().min(1).max(40),
    username: z.string().min(1),
  }),
})

export class TestAccountSetupError extends Error {
  readonly resume: boolean

  constructor(message: string, resume = false) {
    super(message)
    this.resume = resume
  }
}

export async function createTestAccount(setup: TestAccountSetup, password: string) {
  const unconfirmed = new TestAccountSetupError('Setup could not be confirmed. Enter the same password again to resume this request.', true)
  const headers = await authHeaders().catch(() => { throw new TestAccountSetupError('Sign in again before continuing.') })
  // Unlike ordinary admin requests, password submissions must never be replayed automatically.
  const response = await fetch('/api/v1/admin/users/test-accounts', {
    method: 'POST', headers, body: JSON.stringify({ ...setup, password }),
    cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(60_000),
  }).catch(() => { throw unconfirmed })
  const body: unknown = await response.json().catch(() => null)
  if (response.status === 401 || response.status === 403) {
    throw new TestAccountSetupError('Check your System Admin access and MFA verification before continuing.')
  }
  if (!response.ok) {
    const code = z.object({ error: z.string() }).safeParse(body).data?.error
    if (code === 'training_account_conflict') throw new TestAccountSetupError('This username or setup is already in use. Check the directory before trying again.')
    if (code === 'invalid_training_account') throw new TestAccountSetupError('Review the name, username, time zone and access hours. Test accounts are Guard only.')
    if (code === 'invalid_training_password' || code === 'training_password_rejected') {
      throw new TestAccountSetupError('Choose a different password that meets the password requirements.', code === 'training_password_rejected')
    }
    throw unconfirmed
  }
  const result = testAccountReceipt.safeParse(body)
  if (response.status !== 200 || !result.success || result.data.account.username !== setup.username) throw unconfirmed
  return result.data.account
}

async function adminApiRequest(path: string, init: RequestInit = {}): Promise<Response> {
  const headers = await authHeaders()
  new Headers(init.headers).forEach((value, key) => headers.set(key, value))
  return fetchWithIdentityVerification(async () => fetch(path, {
    ...init,
    cache: 'no-store',
    headers,
  }))
}

async function parseApiResponse(response: Response): Promise<unknown> {
  const payload = await response.json().catch(() => null)
  if (!response.ok) {
    const message = typeof payload?.detail === 'string'
      ? payload.detail
      : typeof payload?.error === 'string'
        ? payload.error.replaceAll('_', ' ')
        : 'The account request failed.'
    throw new Error(message)
  }
  return payload
}

export function onboardingViewer(session?: Pick<SessionContext, 'employeeId' | 'hasMfa' | 'permissions'> | null) {
  return session?.hasMfa && session.permissions.some(permission =>
    ['admin.users.view', 'admin.users.basic', 'admin.users.manage'].includes(permission))
    ? session.employeeId : null
}

export async function getAdminUserDirectory(includeTrainingScope = false): Promise<AdminUserDirectory> {
  // The shared reader decorates the same authorized records with the protected registry flag.
  const { data, error } = await getSupabaseClient().rpc(includeTrainingScope ? 'sygilant_admin_user_directory' : 'get_admin_user_directory')
  if (error) throw new Error('Admin user directory could not be loaded. Admin MFA is required.')
  const directory = adminUserDirectorySchema.parse(data)
  return {
    ...directory,
    users: directory.users.map(withLegalDisplayName),
  }
}

export async function createEmployee(input: EmployeeMutationInput): Promise<AdminUser> {
  const payload = {
    ...employeeRpcPayload(input),
    target_time_zone: employeeTimeZoneSchema.parse(input.timeZone),
  }
  const { data, error } = input.accessRoleIds
    ? await getSupabaseClient().rpc('admin_create_employee_with_time_zone_and_access_roles', {
      ...payload,
      target_access_role_ids: input.accessRoleIds,
    })
    : await getSupabaseClient().rpc('admin_create_employee_with_time_zone', payload)
  if (error) throw new Error(error.message || 'Employee could not be created.')
  return withLegalDisplayName(adminUserSchema.parse(data))
}

export async function updateEmployee(input: EmployeeMutationInput & { employeeId: string }): Promise<AdminUser> {
  const payload = {
    target_employee_id: input.employeeId,
    target_time_zone: employeeTimeZoneSchema.parse(input.timeZone),
    ...employeeRpcPayload(input),
  }
  const { data, error } = input.accessRoleIds
    ? await getSupabaseClient().rpc('admin_update_employee_with_time_zone_and_access_roles', {
      ...payload,
      target_access_role_ids: input.accessRoleIds,
    })
    : await getSupabaseClient().rpc('admin_update_employee_with_time_zone', payload)
  if (error) throw new Error(error.message || 'Employee could not be updated.')
  return withLegalDisplayName(adminUserSchema.parse(data))
}

export async function upsertEmployeeCredential(input: EmployeeCredentialMutationInput): Promise<AdminUser> {
  const { data, error } = await getSupabaseClient().rpc('admin_upsert_employee_credential', {
    target_credential_number: cleanOptional(input.credentialNumber),
    target_employee_id: input.employeeId,
    target_expires_on: cleanOptional(input.expiresOn),
    target_kind: input.kind,
    target_notes: cleanOptional(input.notes),
    target_status: input.status,
    target_valid_from: cleanOptional(input.validFrom),
  })
  if (error) throw new Error(error.message || 'Credential could not be updated.')
  return withLegalDisplayName(adminUserSchema.parse(data))
}

export async function revokeEmployeeTrustedDevices(employeeId: string): Promise<number> {
  const { data, error } = await getSupabaseClient().rpc('admin_revoke_employee_trusted_devices', {
    target_employee_id: employeeId,
  })
  if (error) throw new Error(error.message || 'Remembered devices could not be revoked.')
  return z.number().int().nonnegative().parse(data)
}

export type EmployeeMfaResetResult = z.infer<typeof mfaResetResponseSchema>

export async function resetEmployeeMfa(employeeId: string): Promise<EmployeeMfaResetResult> {
  const response = await adminApiRequest(`/api/v1/admin/users/${employeeId}/mfa-reset`, {
    body: JSON.stringify({}),
    method: 'POST',
  })
  const payload = await parseApiResponse(response)
  return mfaResetResponseSchema.parse(payload)
}

export async function getEmployeeSecurityKeys(employeeId: string): Promise<SecurityKeySummary[]> {
  const response = await adminApiRequest(`/api/v1/admin/users/${employeeId}/security-keys`, {
    method: 'GET',
  })
  const parsed = adminSecurityKeysResponseSchema.safeParse(await parseApiResponse(response))
  if (!parsed.success) {
    throw new Error('Registered security keys could not be loaded. Refresh and try again.')
  }
  return parsed.data.keys
}

export async function revokeEmployeeSecurityKey(employeeId: string, keyId: string): Promise<{
  removed: boolean
  securityKeySessionsRevoked: number
}> {
  const response = await adminApiRequest(`/api/v1/admin/users/${employeeId}/security-keys/${encodeURIComponent(keyId)}`, {
    method: 'DELETE',
  })
  const result = adminSecurityKeyRemovalResponseSchema.parse(await parseApiResponse(response))
  return {
    removed: result.removed,
    securityKeySessionsRevoked: result.securityKeySessionsRevoked,
  }
}

export async function sendEmployeePasswordReset(employeeId: string): Promise<EmployeePasswordResetResult> {
  const response = await adminApiRequest(`/api/v1/admin/users/${employeeId}/password-reset`, {
    body: JSON.stringify({}),
    method: 'POST',
  })
  return passwordResetResponseSchema.parse(await parseApiResponse(response))
}

export async function getEmployeeRemovalPreview(employeeId: string): Promise<EmployeeRemovalPreview> {
  const { data, error } = await getSupabaseClient().rpc('get_employee_removal_preview', {
    target_employee_id: employeeId,
  })
  if (error) throw new Error(error.message || 'Employee removal details could not be loaded.')
  return employeeRemovalPreviewSchema.parse(data)
}

export async function removeSeparatedEmployee(
  employeeId: string,
  confirmationUsername: string,
  reason: string,
): Promise<DeleteEmployeeResult> {
  const { data, error } = await getSupabaseClient().rpc('admin_remove_separated_employee', {
    confirmation_username: confirmationUsername.trim(),
    removal_reason: reason.trim(),
    target_employee_id: employeeId,
  })
  if (error) throw new Error(error.message || 'Separated employee could not be removed.')
  return deleteEmployeeResponseSchema.parse(data)
}

export async function getRecentlyDeletedEmployees(): Promise<RecentlyDeletedRecord[]> {
  const { data, error } = await getSupabaseClient().rpc('get_recently_deleted_records', {
    target_record_type: 'employee',
  })
  if (error) throw new Error(error.message || 'Recently deleted employees could not be loaded.')
  return z.array(recentlyDeletedRecordSchema).parse(data)
}

export class EmployeeRecordRestoreError extends Error {
  readonly outcome: 'unchanged' | 'unconfirmed'

  constructor(message: string, outcome: 'unchanged' | 'unconfirmed') {
    super(message)
    this.name = 'EmployeeRecordRestoreError'
    this.outcome = outcome
  }
}

export async function restoreRemovedEmployee(
  deletedRecordId: string,
  employeeId: string,
  reason: string,
): Promise<RestoreRemovedEmployeeResult> {
  const input = restoreRemovedEmployeeInputSchema.safeParse({ deletedRecordId, employeeId, reason })
  if (!input.success) {
    throw new EmployeeRecordRestoreError('Choose a removed employee and enter a reason of 8 to 500 characters.', 'unchanged')
  }

  const unconfirmed = () => new EmployeeRecordRestoreError('Restore could not be confirmed. Refresh the directory and Recently Deleted before trying again.', 'unconfirmed')
  let response: Awaited<ReturnType<ReturnType<typeof getSupabaseClient>['rpc']>>
  try {
    response = await getSupabaseClient().rpc('admin_restore_removed_employee', {
      target_deleted_record_id: input.data.deletedRecordId,
      target_employee_id: input.data.employeeId,
      restore_reason: input.data.reason,
    })
  } catch {
    throw unconfirmed()
  }

  if (response.error) {
    if (response.error.code === '42501') {
      const requiresVerification = response.error.message === 'Admin verification is required to restore an employee record.'
      throw new EmployeeRecordRestoreError(requiresVerification
        ? 'Admin verification is required. Verify in Account Security, then return and confirm the restore again. No change was made.'
        : 'You do not have verified permission to restore this employee record. No change was made.', 'unchanged')
    }
    if (['P0002', '23514', '55000', '22023'].includes(response.error.code)) {
      throw new EmployeeRecordRestoreError('This removal is not eligible to restore. No change was made. Refresh Recently Deleted to check the latest status.', 'unchanged')
    }
    throw unconfirmed()
  }

  const result = restoreRemovedEmployeeResultSchema.safeParse(response.data)
  if (!result.success
    || result.data.deletedId.toLowerCase() !== input.data.deletedRecordId.toLowerCase()
    || result.data.employeeId.toLowerCase() !== input.data.employeeId.toLowerCase()) {
    throw unconfirmed()
  }
  return result.data
}

export async function provisionEmployeeAccount(employeeId: string, temporaryPassword?: string): Promise<ProvisioningCredential> {
  const response = await adminApiRequest(`/api/v1/admin/users/${employeeId}/account`, {
    body: JSON.stringify({ temporaryPassword: cleanOptional(temporaryPassword) }),
    method: 'POST',
  })
  const payload = await parseApiResponse(response)
  const parsed = provisioningResponseSchema.parse(payload)
  if (!parsed.username || !parsed.role || !parsed.temporaryPassword || !parsed.action) {
    throw new Error('Provisioning response was incomplete.')
  }
  return {
    action: parsed.action,
    displayName: parsed.displayName ?? parsed.username,
    role: parsed.role,
    temporaryPassword: parsed.temporaryPassword,
    username: parsed.username,
  }
}

export async function provisionMissingAccounts(): Promise<{
  provisioned: ProvisioningCredential[]
  failures: Array<{ displayName: string; username: string; error: string }>
}> {
  const response = await adminApiRequest('/api/v1/admin/users/provision-missing', {
    body: JSON.stringify({}),
    method: 'POST',
  })
  const payload = provisioningResponseSchema.parse(await parseApiResponse(response))
  return {
    failures: payload.failures ?? [],
    provisioned: payload.provisioned ?? [],
  }
}

export async function sendEmployeeLoginEmail(employeeId: string, temporaryPassword?: string): Promise<LoginEmailResult> {
  const response = await adminApiRequest(`/api/v1/admin/users/${employeeId}/login-email`, {
    body: JSON.stringify({ temporaryPassword: cleanOptional(temporaryPassword) }),
    method: 'POST',
  })
  const payload = await response.json().catch(() => null)
  if (!response.ok) throw accountEmailFailure(response, payload)
  const result = loginEmailResponseSchema.required({ displayName: true, email: true, username: true, action: true }).safeParse(payload)
  if (!result.success) throw new AdminEmailRequestError('Email acceptance could not be verified. Review the refreshed account status before retrying.', response.status, null,
    adminEmailRequestReference(payload?.requestId) ?? adminEmailRequestReference(response.headers.get('x-request-id')))
  return result.data
}

export async function sendEmployeeWelcomeEmail(employeeId: string): Promise<WelcomeEmailResult> {
  const response = await adminApiRequest(`/api/v1/admin/users/${employeeId}/welcome-email`, {
    body: JSON.stringify({}),
    method: 'POST',
  })
  const payload = await response.json().catch(() => null)
  if (!response.ok) throw accountEmailFailure(response, payload)
  const result = welcomeEmailResponseSchema.safeParse(payload)
  if (!result.success) throw new AdminEmailRequestError('Email acceptance could not be verified. Review the refreshed account status before retrying.', response.status, null,
    adminEmailRequestReference(payload?.requestId) ?? adminEmailRequestReference(response.headers.get('x-request-id')))
  return result.data
}

export async function sendAllEmployeeLoginEmails(): Promise<LoginEmailResult> {
  const response = await adminApiRequest('/api/v1/admin/users/login-emails', {
    body: JSON.stringify({}),
    method: 'POST',
  })
  const payload = await response.json().catch(() => null)
  if (!response.ok) {
    const message = typeof payload?.detail === 'string'
      ? payload.detail
      : typeof payload?.error === 'string'
        ? payload.error.replaceAll('_', ' ')
        : 'The login email batch could not be sent.'
    throw new Error(message)
  }
  return loginEmailResponseSchema.parse(payload)
}

export function credentialsToCsv(credentials: ProvisioningCredential[]): string {
  const headers = ['Display Name', 'Username', 'Role', 'Temporary Password', 'Action']
  const escape = (value: unknown) => {
    const text = value === null || value === undefined ? '' : String(value)
    return /[",\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text
  }
  return [
    headers.map(escape).join(','),
    ...credentials.map((credential) => [
      credential.displayName,
      credential.username,
      credential.role,
      credential.temporaryPassword,
      credential.action,
    ].map(escape).join(',')),
  ].join('\n')
}
