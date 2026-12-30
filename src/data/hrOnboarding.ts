import { z } from 'zod'
import { documentApiRequest, parseApiError } from './hrDocuments'
import type { ContinentalUsTimeZone } from '../lib/usTimeZones'

const nullableText = z.string().nullable()
const employeeTimeZoneSchema = z.enum(['America/New_York', 'America/Chicago', 'America/Denver', 'America/Phoenix', 'America/Los_Angeles'])

const onboardingWorkspaceSchema = z.object({
  enabled: z.boolean(),
  pageSize: z.union([z.literal(5), z.literal(10), z.literal(20)]),
  offset: z.number().int().nonnegative(),
  counts: z.object({
    activeCases: z.number().int().nonnegative(),
    readyCases: z.number().int().nonnegative(),
    overdueTasks: z.number().int().nonnegative(),
  }),
  cases: z.array(z.object({
    id: z.string().uuid(),
    employeeId: z.string().uuid(),
    employeeNumber: z.string(),
    employeeName: z.string(),
    status: z.string(),
    targetStartDate: z.string(),
    templateName: z.string(),
    taskCounts: z.object({
      total: z.number().int().nonnegative(),
      complete: z.number().int().nonnegative(),
      overdue: z.number().int().nonnegative(),
    }),
  })).max(20),
  templates: z.array(z.object({
    id: z.string().uuid(),
    name: z.string(),
    status: z.string(),
    version: z.number().int().positive(),
  })),
  requestId: z.string().optional(),
})

const onboardingCaseSchema = z.object({
  case: z.object({
    id: z.string().uuid(), employeeId: z.string().uuid(), employeeNumber: z.string(), employeeName: z.string(),
    status: z.string(), targetStartDate: z.string(), templateId: z.string().uuid(), templateVersion: z.number().int().positive(),
    workState: z.enum(['CO', 'CA', 'AZ', 'NC']), employmentType: z.enum(['hourly', 'salary', 'flex']),
    jobFamily: z.enum(['guard', 'administration', 'operations', 'other']), positionTitle: z.string(),
    requiresGuardLicense: z.boolean(), requiresArmedCredentials: z.boolean(),
    welcomeEmailStatus: z.enum(['not_sent', 'sent', 'failed']), accountSetupStatus: z.enum(['not_sent', 'sent', 'failed']),
  }),
  accountReadiness: z.object({
    accountState: z.enum(['not_created', 'disabled', 'setup_incomplete', 'mfa_required', 'first_login_pending', 'ready']),
    invitedAt: nullableText,
    activatedAt: nullableText,
    passwordChangedAt: nullableText,
    firstCompletedSignInAt: nullableText,
    lastCompletedSignInAt: nullableText,
    completedSignInCount: z.number().int().nonnegative(),
    completedSources: z.array(z.string()),
    requiresMfa: z.boolean(),
    mfaEnrolledAt: nullableText,
    activeSessionCount: z.number().int().nonnegative(),
  }),
  tasks: z.array(z.object({
    id: z.string().uuid(), stepCode: z.string(), title: z.string(), taskType: z.string(), responsibleGroup: z.string(),
    required: z.boolean(), dueAt: nullableText, status: z.string(), sourceStatus: z.record(z.string(), z.unknown()),
    evidence: z.record(z.string(), z.unknown()), sourceRequirement: z.record(z.string(), z.unknown()), resolutionReason: nullableText,
  })),
  events: z.array(z.object({ action: z.string(), actorId: z.string().uuid(), reason: z.string(), occurredAt: z.string(), details: z.record(z.string(), z.unknown()) })),
  requestId: z.string().optional(),
})

const onboardingActionResultSchema = z.object({
  id: z.string().uuid().nullable().optional(),
  caseId: z.string().uuid().nullable().optional(),
  action: z.string(),
  caseStatus: z.string().nullable().optional(),
  requestId: z.string().optional(),
}).passthrough()

const onboardingWelcomeResultSchema = z.object({
  caseId: z.string().uuid(),
  delivery: z.object({ welcome: z.literal('sent'), accountSetup: z.literal('sent') }),
  requestId: z.string().optional(),
})

const onboardingOptionSchema = z.object({
  id: z.string().uuid(),
  employeeNumber: z.string().nullable(),
  employeeName: z.string(),
  status: z.enum(['onboarding', 'active']),
  positionTitle: z.string().nullable(),
  role: z.enum(['guard', 'supervisor', 'admin', 'dispatcher', 'scheduler', 'recruiting_licensing']),
  employmentType: z.enum(['hourly', 'salary', 'flex']),
  hiredOn: nullableText,
})

const onboardingOptionsSchema = z.object({
  employees: z.array(onboardingOptionSchema).max(50),
  requestId: z.string().optional(),
})

export interface HrOnboardingPrehireInput {
  firstName: string
  middleName?: string
  lastName: string
  personalEmail: string
  mobilePhone?: string
  positionTitle: string
  workState: 'CO' | 'CA' | 'AZ' | 'NC'
  timeZone: ContinentalUsTimeZone
  role: 'guard' | 'supervisor' | 'admin' | 'dispatcher' | 'scheduler' | 'recruiting_licensing'
  employmentType: 'hourly' | 'salary' | 'flex'
  jobFamily: 'guard' | 'administration' | 'operations' | 'other'
  startDate: string
  requiresGuardLicense: boolean
  requiresArmedCredentials: boolean
}

export function suggestedEmployeeTimeZone(
  workState: HrOnboardingPrehireInput['workState'],
): ContinentalUsTimeZone {
  const suggestions: Record<HrOnboardingPrehireInput['workState'], ContinentalUsTimeZone> = {
    AZ: 'America/Phoenix',
    CA: 'America/Los_Angeles',
    CO: 'America/Denver',
    NC: 'America/New_York',
  }
  return suggestions[workState]
}

export function onboardingEmploymentStepReady(input: {
  positionTitle: string
  startDate: string
  timeZone: string
}, requiresTimeZoneConfirmation: boolean): boolean {
  return Boolean(
    input.positionTitle.trim()
    && input.startDate
    && (!requiresTimeZoneConfirmation || employeeTimeZoneSchema.safeParse(input.timeZone).success),
  )
}

export type HrOnboardingWorkspace = z.infer<typeof onboardingWorkspaceSchema>
export type HrOnboardingCase = z.infer<typeof onboardingCaseSchema>
export type HrOnboardingOption = z.infer<typeof onboardingOptionSchema>
export type HrOnboardingAction =
  | 'create_template' | 'add_template_step' | 'add_step_dependency' | 'activate_template'
  | 'launch_case' | 'start_task' | 'complete_task' | 'waive_task' | 'finalize_case' | 'cancel_case'

async function onboardingApi(path: string, init?: RequestInit): Promise<Response> {
  return documentApiRequest(path, init)
}

export async function getHrOnboardingWorkspace(pageSize: 5 | 10 | 20 = 10, offset = 0) {
  const parameters = new URLSearchParams({ pageSize: String(pageSize), offset: String(Math.max(0, offset)) })
  const response = await onboardingApi(`/api/v1/hr/onboarding/workspace?${parameters}`)
  if (!response.ok) throw await parseApiError(response, 'Onboarding could not be loaded.')
  return onboardingWorkspaceSchema.parse(await response.json())
}

export async function getHrOnboardingCase(caseId: string) {
  const response = await onboardingApi(`/api/v1/hr/onboarding/cases/${caseId}`)
  if (!response.ok) throw await parseApiError(response, 'The onboarding case could not be loaded.')
  return onboardingCaseSchema.parse(await response.json())
}

export async function runHrOnboardingAction(action: HrOnboardingAction, payload: Record<string, unknown>, reason: string) {
  const response = await onboardingApi('/api/v1/hr/onboarding/actions', {
    method: 'POST',
    body: JSON.stringify({ action, payload, reason }),
  })
  if (!response.ok) throw await parseApiError(response, 'The onboarding action could not be completed.')
  return onboardingActionResultSchema.parse(await response.json())
}

export async function createHrOnboardingPrehire(payload: HrOnboardingPrehireInput, reason: string) {
  if (payload.firstName.trim().toLowerCase() === payload.lastName.trim().toLowerCase()) {
    throw new Error('Legal first name and legal last name must be different.')
  }
  const validatedPayload = {
    ...payload,
    timeZone: employeeTimeZoneSchema.parse(payload.timeZone),
  }
  const response = await onboardingApi('/api/v1/hr/onboarding/prehires', {
    method: 'POST',
    body: JSON.stringify({ payload: validatedPayload, reason }),
  })
  if (!response.ok) throw await parseApiError(response, 'The pre-hire record could not be created.')
  return onboardingActionResultSchema.parse(await response.json())
}

export async function getHrOnboardingOptions(search = '') {
  const parameters = new URLSearchParams({ search: search.trim(), limit: '25' })
  const response = await onboardingApi(`/api/v1/hr/onboarding/options?${parameters}`)
  if (!response.ok) throw await parseApiError(response, 'Employees available for onboarding could not be loaded.')
  return onboardingOptionsSchema.parse(await response.json())
}

export async function launchExistingHrOnboarding(employeeId: string, payload: Omit<HrOnboardingPrehireInput, 'firstName' | 'middleName' | 'lastName' | 'personalEmail' | 'mobilePhone' | 'role' | 'timeZone'>, reason: string) {
  const response = await onboardingApi('/api/v1/hr/onboarding/existing', {
    method: 'POST',
    body: JSON.stringify({ employeeId, payload, reason }),
  })
  if (!response.ok) throw await parseApiError(response, 'The existing employee could not be added to onboarding.')
  return onboardingActionResultSchema.parse(await response.json())
}

export async function sendHrOnboardingWelcomePackage(caseId: string, reason: string) {
  const response = await onboardingApi(`/api/v1/hr/onboarding/cases/${caseId}/welcome-package`, {
    method: 'POST',
    body: JSON.stringify({ reason }),
  })
  if (!response.ok) throw await parseApiError(response, 'The welcome package could not be sent.')
  const receipt = onboardingWelcomeResultSchema.safeParse(await response.json().catch(() => null))
  if (!receipt.success || receipt.data.caseId !== caseId) {
    throw new Error('Delivery was not confirmed for this case. Refresh onboarding and verify both messages before retrying.')
  }
  return receipt.data
}
