import { z } from 'zod'
import { fetchWithIdentityVerification } from '../lib/identityVerificationCoordinator'
import { appendProtectedSessionHeaders } from '../lib/protectedSessionHeaders'
import { getSupabaseClient } from '../lib/supabase'

const dispositionFields = {
  held: z.number().int().nonnegative().optional(),
  suppressed: z.number().int().nonnegative().optional(),
  noRecipients: z.number().int().nonnegative().optional(),
}
const deliveryOutcome = z.enum(['queued','delivered','failed','held','suppressed','no_recipients'])

const notificationCenterSchema = z.object({
  permissions: z.object({
    canManage: z.boolean(),
  }).optional().default({ canManage: false }),
  summary: z.object({
    ...dispositionFields,
    pending: z.number().int().nonnegative(),
    delivered: z.number().int().nonnegative(),
    failed: z.number().int().nonnegative(),
  }),
  page: z.object({
    number: z.number().int().positive(),
    size: z.number().int().min(5).max(20),
    total: z.number().int().nonnegative(),
    totalPages: z.number().int().positive(),
  }),
  batches: z.array(z.object({
    id: z.string().uuid(),
    messageType: z.string(),
    aggregateType: z.string(),
    aggregateId: z.string().uuid().nullable(),
    subject: z.string(),
    status: deliveryOutcome,
    outcome: deliveryOutcome.optional(),
    guidance: z.string().nullable().optional(),
    recipientCount: z.number().int().nonnegative(),
    attemptCount: z.number().int().nonnegative(),
    availableAt: z.string(),
    createdAt: z.string(),
    deliveredAt: z.string().nullable(),
    failedAt: z.string().nullable(),
    lastError: z.string().nullable(),
    channels: z.array(z.string()),
  }).transform(batch => ({ ...batch, status: batch.outcome ?? batch.status }))),
})

const operationsReportSchema = z.object({
  generatedAt: z.string(),
  people: z.object({
    total: z.number().int().nonnegative(),
    active: z.number().int().nonnegative(),
    guards: z.number().int().nonnegative(),
    supervisors: z.number().int().nonnegative(),
    admins: z.number().int().nonnegative(),
    salary: z.number().int().nonnegative(),
    hourly: z.number().int().nonnegative(),
    flex: z.number().int().nonnegative().default(0),
    activeBreakdown: z.boolean().default(false),
  }),
  schedule: z.object({
    weeks: z.number().int().nonnegative(),
    shifts: z.number().int().nonnegative(),
    assignedSlots: z.number().int().nonnegative(),
    openShifts: z.number().int().nonnegative(),
    reviewNeeded: z.number().int().nonnegative(),
    armedOpenShifts: z.number().int().nonnegative(),
  }),
  sites: z.object({
    activeSites: z.number().int().nonnegative(),
    totalSites: z.number().int().nonnegative(),
  }),
  posts: z.object({
    activePosts: z.number().int().nonnegative(),
    totalPosts: z.number().int().nonnegative(),
  }),
  requests: z.object({
    timeOffPending: z.number().int().nonnegative(),
    shiftPending: z.number().int().nonnegative(),
    callOffsOpen: z.number().int().nonnegative(),
  }),
  timekeeping: z.object({
    timeEvents: z.number().int().nonnegative(),
    pendingCorrections: z.number().int().nonnegative(),
    lockedPayrollBatches: z.number().int().nonnegative(),
  }),
  notifications: z.object({
    ...dispositionFields,
    pending: z.number().int().nonnegative(),
    delivered: z.number().int().nonnegative(),
    failed: z.number().int().nonnegative(),
  }),
  publishedWeeks: z.array(z.object({
    weekStartsOn: z.string(),
    revision: z.number().int().positive(),
    shifts: z.number().int().nonnegative(),
    openShifts: z.number().int().nonnegative(),
    assignedSlots: z.number().int().nonnegative(),
  })),
})

const notificationProcessSchema = z.object({
  delivered: z.array(z.string().uuid()),
  failed: z.array(z.object({ id: z.string().uuid(), error: z.string() })),
  held: z.array(z.string().uuid()).optional().default([]),
  suppressed: z.array(z.string().uuid()).optional().default([]),
  processed: z.number().int().nonnegative(),
  requestId: z.string(),
  requestedBy: z.string(),
})

const retryNotificationSchema = z.object({
  retried: z.number().int().nonnegative(),
})

export type NotificationCenter = z.infer<typeof notificationCenterSchema>
export type OperationsReport = z.infer<typeof operationsReportSchema>
export type NotificationProcessResult = z.infer<typeof notificationProcessSchema>

export function notificationProcessSummary(result: NotificationProcessResult): string {
  if (result.processed === 0) return 'No queued email jobs were waiting to process.'
  const counts = [
    `${result.delivered.length} delivered`,
    `${result.suppressed.length} suppressed (not sent)`,
    `${result.held.length} held for review (not automatically resent)`,
    `${result.failed.length} failed`,
  ]
  const unclassified = result.processed - result.delivered.length - result.suppressed.length - result.held.length - result.failed.length
  if (unclassified > 0) counts.push(`${unclassified} additional outcomes; review delivery history`)
  return `${result.processed} email job${result.processed === 1 ? '' : 's'} processed: ${counts.join(', ')}.`
}

export async function getNotificationCenter(input: {
  status?: 'all' | z.infer<typeof deliveryOutcome>
  search?: string
  dateFrom?: string | null
  dateThrough?: string | null
  page?: number
  pageSize?: 5 | 10 | 20
} = {}): Promise<NotificationCenter> {
  const { data, error } = await getSupabaseClient().rpc('get_notification_center', {
    target_date_from: input.dateFrom || null,
    target_date_through: input.dateThrough || null,
    target_page: input.page ?? 1,
    target_page_size: input.pageSize ?? 10,
    target_search: input.search?.trim() || null,
    target_status: input.status ?? 'all',
  })
  if (error) throw new Error(error.message || 'Notification center could not be loaded.')
  return notificationCenterSchema.parse(data)
}

export async function retryNotificationJob(outboxId: string): Promise<{ retried: number }> {
  const { data, error } = await getSupabaseClient().rpc('retry_notification_job', {
    target_outbox_id: outboxId,
  })
  if (error) throw new Error(error.message || 'The notification job could not be retried.')
  return retryNotificationSchema.parse(data)
}

export async function retryAllFailedNotifications(): Promise<{ retried: number }> {
  const { data, error } = await getSupabaseClient().rpc('retry_all_failed_notifications')
  if (error) throw new Error(error.message || 'Failed notification jobs could not be retried.')
  return retryNotificationSchema.parse(data)
}

export async function getOperationsReport(): Promise<OperationsReport> {
  const { data, error } = await getSupabaseClient().rpc('get_operations_report')
  if (error) throw new Error(error.message || 'Operations report could not be loaded.')
  return operationsReportSchema.parse(data)
}

export async function processNotificationBatch(): Promise<NotificationProcessResult> {
  const response = await fetchWithIdentityVerification(async () => {
    const { data: sessionData, error: sessionError } = await getSupabaseClient().auth.getSession()
    const token = sessionData.session?.access_token
    if (sessionError || !token) {
      throw new Error('Sign in with an MFA-verified operations account before sending queued emails.')
    }
    return fetch('/api/v1/admin/notifications/process', {
      headers: appendProtectedSessionHeaders({ authorization: `Bearer ${token}` }),
      method: 'POST',
    })
  })
  const payload = await response.json().catch(() => null) as unknown
  if (!response.ok) {
    const detail = payload && typeof payload === 'object' && 'detail' in payload ? String(payload.detail) : null
    throw new Error(detail || 'Queued notifications could not be processed.')
  }
  return notificationProcessSchema.parse(payload)
}
