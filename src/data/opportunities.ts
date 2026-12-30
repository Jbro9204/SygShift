import { z } from 'zod'
import { eventDateDisplayText } from '../lib/announcementDisplay'
import { shiftDisplayTitle } from '../lib/shiftDisplay'
import { getSupabaseClient } from '../lib/supabase'
import { parseImportedScheduleNote, visibleShiftNotes } from './sourceNotes'

const requestSchema = z.object({
  id: z.string().uuid(),
  employee_id: z.string().uuid(),
  status: z.enum(['pending', 'approved', 'declined', 'withdrawn', 'canceled']),
})

const opportunitySchema = z.object({
  id: z.string().uuid(),
  starts_at: z.string(),
  ends_at: z.string(),
  time_zone: z.string(),
  headcount_required: z.number().int().positive(),
  requires_armed: z.boolean(),
  is_overtime: z.boolean(),
  notes: z.string().nullable(),
  post: z.object({
    id: z.string().uuid(),
    name: z.string(),
    site: z.object({ id: z.string().uuid(), name: z.string(), code: z.string().nullable() }),
  }).nullable(),
  event: z.object({
    id: z.string().uuid(),
    name: z.string(),
    location_name: z.string().nullable(),
    site: z.object({ id: z.string().uuid(), name: z.string(), code: z.string().nullable() }).nullable(),
  }).nullable(),
  schedules: z.object({ status: z.literal('published') }),
  assignments: z.array(z.object({
    id: z.string().uuid(),
    status: z.enum(['assigned', 'confirmed', 'canceled', 'completed']),
  })),
  requests: z.array(requestSchema),
})

export type Opportunity = z.infer<typeof opportunitySchema>
export type OpportunityRequest = z.infer<typeof requestSchema>

export interface OpportunityContext {
  employeeId: string
  role: 'guard' | 'dispatcher' | 'scheduler' | 'recruiting_licensing' | 'supervisor' | 'admin'
  opportunities: Opportunity[]
}

// Keep older payloads out of the personal query cache during a rolling release.
// The API is authoritative. Never display a partial supervisor note or try to
// infer a public job description from the remainder of a multiline audit log.
function personalOpeningSummary(notes: string | null): string | null {
  if (!notes) return null
  const pay = notes.split(/[\r\n]+/).map((line) => line.trim())
    .find((line) => /^(pay|rate)\s*[:=-]\s*\$?[0-9]{1,4}(?:\.[0-9]{1,2})?(?:\s*(?:per\s+|\/)?(?:hourly|hour|hr))?$/i.test(line))
  const review = parseImportedScheduleNote(notes).reviewNeeded ? 'Assignment status: needs supervisor review' : null
  return [review, pay].filter(Boolean).join('\n') || null
}

export async function getOpenOpportunities(): Promise<OpportunityContext> {
  const client = getSupabaseClient()
  const { data, error } = await client.rpc('get_open_opportunities_payload')

  if (error) {
    throw new Error(error.message || 'Open shifts and events could not be loaded for this account.')
  }

  const payload = z.object({
    employeeId: z.string().uuid(),
    role: z.enum(['guard', 'dispatcher', 'scheduler', 'recruiting_licensing', 'supervisor', 'admin']),
    opportunities: z.array(opportunitySchema),
  }).parse(data)
  const opportunities = payload.opportunities
    .map((item) => ({
      ...item,
      notes: payload.role === 'guard' ? personalOpeningSummary(item.notes) : item.notes,
      assignments: item.assignments.filter((assignment) => assignment.status !== 'canceled'),
      requests: item.requests.filter((request) => request.employee_id === payload.employeeId),
    }))
    .filter((item) => payload.role !== 'guard' || Boolean(opportunityRequest(item)) || opportunityAvailability(item) === 'open')

  return { employeeId: payload.employeeId, role: payload.role, opportunities }
}

export async function submitOpportunityRequest(shiftId: string): Promise<string> {
  const { data, error } = await getSupabaseClient().rpc('submit_shift_request', {
    target_shift_id: shiftId,
    request_note: null,
  })
  if (error) throw new Error(opportunityRequestError(error.message))
  return z.string().uuid().parse(data)
}

export function trainingOpportunityVisible(opportunity: Opportunity, training: boolean): boolean {
  if (!training) return true
  if (opportunity.post && opportunity.event) return false
  const code = opportunity.post?.site.code ?? opportunity.event?.site?.code ?? ''
  return code === 'STET' || code === 'TQTP2'
}

export function opportunityAvailability(opportunity: Opportunity, now = Date.now()): 'open' | 'full' | 'started' {
  if (Date.parse(opportunity.starts_at) <= now) return 'started'
  if (opportunity.assignments.length >= opportunity.headcount_required) return 'full'
  return 'open'
}

export function opportunityRequestError(message: string): string {
  if (/already.*request|shift_requests_unique|duplicate key/i.test(message)) return 'You already requested this shift. The list is refreshing.'
  if (/openings.*filled/i.test(message)) return 'This shift has filled. The list is refreshing.'
  if (/already started/i.test(message)) return 'This shift has already started. The list is refreshing.'
  if (/no longer open|not available to request/i.test(message)) return 'This shift is no longer open. The list is refreshing.'
  if (/armed qualification|credential/i.test(message)) return 'Your armed qualification could not be verified for this shift. Contact Scheduling.'
  if (/active employee|permission denied|row.level security/i.test(message)) return 'Your account could not submit the request. Contact Scheduling for help.'
  return 'The request could not be sent. Contact Scheduling if this continues.'
}

export async function withdrawOpportunityRequest(requestId: string): Promise<void> {
  const { error } = await getSupabaseClient().rpc('withdraw_shift_request', {
    target_request_id: requestId,
  })
  if (error) throw new Error('This request could not be withdrawn. Refresh and check its current status.')
}

export function opportunityRequest(opportunity: Opportunity): OpportunityRequest | undefined {
  return opportunity.requests[0]
}

export function opportunityLocation(opportunity: Opportunity): string {
  return opportunity.post?.site.name
    ?? opportunity.event?.site?.name
    ?? opportunity.event?.location_name
    ?? 'Location pending'
}

function opportunityLabel(opportunity: Opportunity, fallback: string): string {
  return shiftDisplayTitle({
    eventName: opportunity.event ? eventDateDisplayText(opportunity.event.name) : null,
    postName: opportunity.post?.name,
    requiresArmed: opportunity.requires_armed,
  }, fallback)
}

export function opportunityTitle(opportunity: Opportunity): string {
  return opportunityLabel(opportunity, 'Open shift')
}

export function opportunityCoverageLabel(opportunity: Opportunity): string {
  return opportunityLabel(opportunity, 'Open coverage')
}

export function opportunityDescription(opportunity: Opportunity): string | null {
  const text = visibleShiftNotes(opportunity.notes).split(/^\s*supervisor\s+(?:reviewed|resolution|notes?)\b/im, 1)[0].trim()
  if (!text) return null

  const cleanLines = text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .filter((line) => !/^(Imported schedule|Bible source|Source sheet|Source time cell|Qualification source|Assignment status|Assignment import skipped)/i.test(line))
    .filter((line) => !/needs supervisor review|source row|source schedule/i.test(line))
    .filter((line) => !/^(pay|rate)\s*[:=-]/i.test(line))

  const cleaned = cleanLines.join(' ').trim()
  return cleaned || null
}

export function opportunityPayLabel(opportunity: Opportunity): string {
  const payLine = opportunity.notes
    ?.split(/\r?\n/)
    .map((line) => line.trim())
    .find((line) => /^(pay|rate)\s*[:=-]/i.test(line))
  const pay = payLine?.replace(/^(pay|rate)\s*[:=-]\s*/i, '').trim()
  return pay || 'Not entered yet'
}
