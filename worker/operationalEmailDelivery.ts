import { z } from 'zod'

export type OperationalEmailLane = 'general' | 'timekeeping' | 'time_off' | 'support' | 'employee'

export interface OperationalEmailJobIdentity {
  id: string
  messageType?: string
  aggregateId?: string
}

export interface OperationalEmailDeliveryResult {
  status: 'delivered' | 'suppressed' | 'held'
  acceptedCount: number
  suppressedCount: number
  heldCount: number
}

interface DeliveryDependencies {
  rpc: (name: string, parameters: Record<string, unknown>) => Promise<unknown>
  send: (email: string, approvedWorkRecipient?: string, ticketContext?: TicketEmailContext, systemContext?: unknown) => Promise<void>
  blocked: (email: string, approvedWorkRecipient?: string) => boolean
}

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const maximumRecipients = 10_000

export function isCompanyWorkEmail(email: string): boolean {
  return /^[^\s@]+@guardianshipsecurity\.net$/i.test(email)
}

function permitsCompanyDelivery(lane: OperationalEmailLane, messageType: string, scope: unknown): boolean {
  // The employee queue also carries manual campaigns and protected HR
  // notices. Only the source classification on the exact claim is trusted.
  if (lane === 'employee') return scope === 'sygtasks' && messageType === 'direct_employee_notification'
  if (lane === 'support') {
    return scope === 'support' && Object.hasOwn(ticketEvents, messageType)
  }
  if (scope !== undefined && scope !== 'operational') return false
  return (lane === 'timekeeping' && messageType === 'automatic_clock_out_employee')
    || (lane === 'general' && ['announcement_published', 'schedule_published', 'call_off_supervisor_alert'].includes(messageType))
}

export function companyWorkNotice(messageType: string, defaultWorkspaceUrl: string): { subject: string; text: string } {
  const subject = ({
    announcement_published: 'New announcement in SygShift',
    schedule_published: 'New schedule available in SygShift',
    call_off_supervisor_alert: 'Coverage alert in SygShift',
    automatic_clock_out_employee: 'Time clock update in SygShift',
  } as Record<string, string>)[messageType] ?? 'New notification in SygShift'
  return { subject, text: `Open SygShift to read this notification securely.\n\n${defaultWorkspaceUrl}` }
}

const ticketEvents = {
  support_ticket_opened: 'New ticket',
  support_ticket_received: 'Ticket received',
  support_ticket_queue_alert: 'New ticket in your queue',
  support_ticket_assigned: 'Ticket assigned',
  support_ticket_message: 'New reply',
  support_ticket_status: 'Status updated',
} as const

const ticketDepartments = {
  technical: 'IT', schedule: 'Scheduling', timekeeping: 'Timekeeping', site_post: 'Operations', other: 'Administration',
} as const

const ticketMetadata = {
  jobId: z.uuid(), ticketId: z.uuid(), employeeId: z.uuid(), attemptId: z.uuid(),
  ticketNumber: z.string().regex(/^TKT-[0-9]{6}$/),
  messageType: z.enum(Object.keys(ticketEvents) as (keyof typeof ticketEvents)[]),
  priority: z.enum(['low', 'normal', 'high', 'urgent']),
  status: z.enum(['new', 'assigned', 'in_progress', 'waiting_on_employee', 'resolved', 'closed', 'reopened']),
}
const ticketContextSchema = z.discriminatedUnion('scope', [
  z.strictObject({ ...ticketMetadata, scope: z.literal('metadata') }),
  z.strictObject({
    ...ticketMetadata, scope: z.literal('routine'),
    category: z.enum(Object.keys(ticketDepartments) as (keyof typeof ticketDepartments)[]),
    requester: z.string().min(1).max(160), actor: z.string().min(1).max(160),
    subject: z.string().min(1).max(320), excerpt: z.string().min(1).max(440),
  }),
])
type TicketEmailContext = z.infer<typeof ticketContextSchema>

function verifiedTicketContext(claim: Record<string, unknown>): TicketEmailContext | undefined {
  const parsed = ticketContextSchema.safeParse(claim.ticketContext)
  if (!parsed.success) return undefined
  const context = parsed.data
  if (context.jobId !== claim.jobId || context.ticketId !== claim.aggregateId || context.attemptId !== claim.attemptId
    || context.employeeId !== claim.employeeId || context.messageType !== claim.messageType) return undefined
  return context
}

// Text nodes only. Discard formatting, line breaks, direction controls and
// other invisible markup. The only link comes from the verified ticket UUID.
function ticketText(value: string, limit: number): string {
  const plain = value.normalize('NFKC').replace(/<\/?(?:p|div|br|strong|b|i|em|ul|ol|li)\s*\/?>/giu, ' ')
    .replace(/[\p{Cc}\p{Cf}\s]+/gu, ' ').trim()
  // Short physical access credentials can appear in otherwise routine tickets.
  // Withhold the entire preview, including the subject, before formatting it.
  if (!plain || /[<>@]|https?:|www\.|&#|\d(?:[ ./()+-]*\d){3}/iu.test(plain)
    || /\b(?:(?:door|gate|entry|alarm|key|access|lock|garage|building|pass|verification|reset)[\s_-]*)?(?:codes?|pins?|keypads?|lockboxes|lockbox|combinations?|combos?)\b/iu.test(plain)
    || /\b(?:hr|payroll|paychecks?|salary|ssn|bank|medical|passwords?|mfa|otp|login|credentials?|secrets?|tokens?|confidential|account|security)\b/iu.test(plain)) return ''
  const chars = Array.from(plain)
  return chars.length > limit ? chars.slice(0, limit - 1).join('').trimEnd() + '…' : plain
}

function ticketHtml(value: string): string {
  return value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;').replaceAll("'", '&#39;')
}

function title(value: string): string {
  return value[0].toUpperCase() + value.slice(1).replaceAll('_', ' ')
}

// Legacy batch data cannot provide a ticket preview or a branded action URL.
// Only a recipient-bound send claim can supply the optional context.
export const ticketAction = Symbol('ticketAction')

export function supportTicketNotice(id: string | undefined, number: unknown, context?: TicketEmailContext) {
  if (typeof id !== 'string' || !uuidPattern.test(id)) return invalidProof()
  const url = 'https://sygilant.us/support?ticket=' + id.toLowerCase()
  const prefix = typeof number === 'string' && /^TKT-[0-9]{6}$/.test(number) ? '[' + number + '] ' : ''
  const instruction = 'Sign in to Sygilant to review this ticket.'
  if (!context || context.ticketId !== id || context.ticketNumber !== number) {
    return {
      subject: prefix + 'Sygilant ticket update',
      text: instruction + '\n\n' + url,
      html: '<p>' + instruction + '</p>',
      [ticketAction]: url,
    }
  }

  const event = ticketEvents[context.messageType]
  const status = title(context.status)
  const priority = title(context.priority)
  const rows: [string, string][] = [
    ['Ticket', context.ticketNumber], ['Status', status], ['Priority', priority],
  ]
  let subject = prefix + event
  if (context.scope === 'routine') {
    const requester = ticketText(context.requester, 80)
    const actor = ticketText(context.actor, 80)
    const topic = ticketText(context.subject, 160)
    const excerpt = ticketText(context.excerpt, 220)
    if (topic && excerpt && requester && actor) {
      subject += ': ' + topic
      rows.push(['Department', ticketDepartments[context.category]], ['Requester', requester])
      if (context.messageType === 'support_ticket_message') rows.push(['Reply from', actor])
      if (context.messageType === 'support_ticket_status') rows.push(['Updated by', actor])
      if (context.messageType === 'support_ticket_assigned') rows.push(['Assigned by', actor])
      rows.push([context.messageType === 'support_ticket_message' ? 'Reply' : 'Request', excerpt])
    }
  }
  return {
    subject,
    text: [subject, '', ...rows.map(([label, value]) => label + ': ' + value),
      '', instruction, url].join('\n'),
    html: rows.map(([label, value]) => '<p><strong>' + label + ':</strong> ' + ticketHtml(value) + '</p>').join(''),
    [ticketAction]: url,
  }
}

function invalidProof(): never {
  throw new Error('The operational email delivery result could not be verified.')
}

function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return invalidProof()
  return value as Record<string, unknown>
}

function identity(value: unknown, job: OperationalEmailJobIdentity, lane: OperationalEmailLane) {
  const proof = object(value)
  if (proof.jobId !== job.id || proof.lane !== lane || proof.messageType !== job.messageType
    || proof.aggregateId !== (job.aggregateId ?? null)) return invalidProof()
  return proof
}

/** Operational queue mail only; account recovery and security notices do not use this path. */
export async function deliverOperationalEmailJob(
  job: OperationalEmailJobIdentity,
  lane: OperationalEmailLane,
  dependencies: DeliveryDependencies,
): Promise<OperationalEmailDeliveryResult> {
  if (typeof job.id !== 'string' || !uuidPattern.test(job.id)
    || typeof job.messageType !== 'string' || !job.messageType || job.messageType.length > 100
    || (job.aggregateId !== undefined && (typeof job.aggregateId !== 'string' || !uuidPattern.test(job.aggregateId)))) return invalidProof()
  const parameters = { target_job_id: job.id, target_lane: lane }
  const resolved = identity(await dependencies.rpc('service_resolve_operational_email_recipients', parameters), job, lane)
  if (!Array.isArray(resolved.recipientEmployeeIds) || resolved.recipientEmployeeIds.length > maximumRecipients
    || resolved.recipientEmployeeIds.some((id) => typeof id !== 'string' || !uuidPattern.test(id))
    || new Set(resolved.recipientEmployeeIds).size !== resolved.recipientEmployeeIds.length) return invalidProof()

  for (const employeeId of resolved.recipientEmployeeIds as string[]) {
    const recipientParameters = { ...parameters, target_employee_id: employeeId }
    const claimed = identity(await dependencies.rpc('service_claim_operational_email_recipient', recipientParameters), job, lane)
    if (claimed.employeeId !== employeeId) return invalidProof()
    if (claimed.state === 'accepted' || claimed.state === 'suppressed' || claimed.state === 'held') continue
    if (claimed.state !== 'send' || typeof claimed.attemptId !== 'string' || !uuidPattern.test(claimed.attemptId)
      || typeof claimed.email !== 'string' || claimed.email.length > 254
      || claimed.email !== claimed.email.trim().toLowerCase() || !emailPattern.test(claimed.email)) return invalidProof()

    const resultParameters = { ...recipientParameters, target_attempt_id: claimed.attemptId }
    // Only a service-role claim for this already-validated job, attempt, and
    // recipient may attest to the exact work address. Legacy claims fail closed.
    const approvedWorkRecipient = claimed.workEmailApproved === true
      && isCompanyWorkEmail(claimed.email) && permitsCompanyDelivery(lane, job.messageType, claimed.workEmailScope)
      ? claimed.email : undefined
    const blocked = approvedWorkRecipient
      ? dependencies.blocked(claimed.email, approvedWorkRecipient)
      : dependencies.blocked(claimed.email)
    let outcome: 'accepted' | 'unknown' | 'suppressed' = 'unknown'
    if (blocked) outcome = 'suppressed'
    else {
      try {
        if (approvedWorkRecipient && lane === 'support' && claimed.ticketContext !== undefined) {
          const context = verifiedTicketContext(claimed)
          await dependencies.send(claimed.email, approvedWorkRecipient, context)
        } else if (approvedWorkRecipient && lane !== 'support' && claimed.systemContext !== undefined) {
          await dependencies.send(claimed.email, approvedWorkRecipient, undefined, claimed.systemContext)
        } else if (approvedWorkRecipient) await dependencies.send(claimed.email, approvedWorkRecipient)
        else await dependencies.send(claimed.email)
        outcome = 'accepted'
      } catch {
        // A provider exception does not prove that handoff failed. Keep this
        // exact recipient on hold instead of blindly sending it a second time.
      }
    }
    try {
      const recorded = identity(await dependencies.rpc('service_record_operational_email_recipient_result', {
        ...resultParameters, target_outcome: outcome,
      }), job, lane)
      if (recorded.employeeId !== employeeId
        || !['accepted', 'suppressed', 'held'].includes(String(recorded.state))) return invalidProof()
      if (outcome === 'accepted' && recorded.state !== 'accepted') return invalidProof()
      if (outcome === 'suppressed' && recorded.state !== 'suppressed') return invalidProof()
      if (outcome === 'unknown' && !['accepted', 'held'].includes(String(recorded.state))) return invalidProof()
    } catch (error) {
      if (outcome !== 'accepted') throw error
      // If acceptance was committed but its reply was lost, the same immutable
      // attempt remains accepted. Otherwise this closes it as uncertain.
      const held = identity(await dependencies.rpc('service_record_operational_email_recipient_result', {
        ...resultParameters, target_outcome: 'unknown',
      }), job, lane)
      if (held.employeeId !== employeeId || !['accepted', 'held'].includes(String(held.state))) return invalidProof()
    }
  }

  let completion: unknown
  try {
    completion = await dependencies.rpc('service_finalize_operational_email_job', parameters)
  } catch {
    // This operation derives a terminal state solely from immutable recipient
    // evidence. Reconcile its exact lost response once; never repeat a send.
    completion = await dependencies.rpc('service_finalize_operational_email_job', parameters)
  }
  const finalized = identity(completion, job, lane)
  if (!['delivered', 'suppressed', 'held'].includes(String(finalized.status))) return invalidProof()
  for (const field of ['acceptedCount', 'suppressedCount', 'heldCount'] as const) {
    if (!Number.isSafeInteger(finalized[field]) || (finalized[field] as number) < 0
      || (finalized[field] as number) > maximumRecipients) return invalidProof()
  }
  const acceptedCount = finalized.acceptedCount as number
  const suppressedCount = finalized.suppressedCount as number
  const heldCount = finalized.heldCount as number
  if (acceptedCount + suppressedCount + heldCount !== resolved.recipientEmployeeIds.length
    || (finalized.status === 'held') !== (heldCount > 0)
    || (finalized.status === 'delivered' && acceptedCount === 0)
    || (finalized.status === 'suppressed' && (acceptedCount > 0 || heldCount > 0))) return invalidProof()
  return { status: finalized.status as OperationalEmailDeliveryResult['status'], acceptedCount, suppressedCount, heldCount }
}

export async function deferOperationalEmailJob(
  job: OperationalEmailJobIdentity,
  lane: OperationalEmailLane,
  rpc: DeliveryDependencies['rpc'],
): Promise<'delivered' | 'suppressed' | 'held' | 'deferred'> {
  const result = identity(await rpc('service_defer_operational_email_job', { target_job_id: job.id, target_lane: lane }), job, lane)
  if (!['delivered', 'suppressed', 'held', 'deferred'].includes(String(result.status))) return invalidProof()
  return result.status as 'delivered' | 'suppressed' | 'held' | 'deferred'
}
