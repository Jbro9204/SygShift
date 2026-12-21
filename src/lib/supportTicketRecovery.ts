import { z } from 'zod'
import type { SupportCategory, SupportTicketDetail } from '../data/support'

// Opt in ordinary issues only. A new queue is private until explicitly reviewed.
const recoverableTopics: ReadonlySet<SupportCategory> = new Set([
  'schedule', 'timekeeping', 'training_compliance', 'equipment', 'technical', 'other',
])

export function canRecoverSupportText({ category, confidential }: { category: SupportCategory | null; confidential: boolean }) {
  return !confidential && category !== null && recoverableTopics.has(category)
}

export const ticketDraftKey = 'support-ticket'
export type TicketEntry = 'sidebar' | 'workspace'

export const categories: Array<{ code: SupportCategory; label: string; description: string; subcategories: string[] }> = [
  { code: 'schedule', label: 'Schedule or assigned shift', description: 'Missing, incorrect, conflicting, or unavailable shift information.', subcategories: ['Incorrect assignment', 'Missing shift', 'Availability conflict', 'Call-off or coverage help', 'Shift trade help', 'Other schedule issue'] },
  { code: 'timekeeping', label: 'Clock-in, clock-out, or timecard', description: 'Missing or incorrect punches, breaks, or time records.', subcategories: ['Missing clock-in', 'Missing clock-out', 'Incorrect time', 'Unable to clock in or out', 'Break-time problem', 'Overtime question', 'Other timekeeping issue'] },
  { code: 'payroll', label: 'Paycheck, overtime, or payroll', description: 'Pay-period, rate, overtime, deduction, or payment questions.', subcategories: ['Missing pay', 'Incorrect hours', 'Overtime question', 'Pay-rate question', 'Deduction question', 'Direct-deposit question', 'Other payroll issue'] },
  { code: 'human_resources', label: 'HR or employment question', description: 'Employment records, workplace concerns, or confidential HR help.', subcategories: ['Employment record', 'Workplace concern', 'Policy question', 'Accommodation question', 'Confidential HR matter', 'Other HR issue'] },
  { code: 'benefits_leave', label: 'Benefits or leave', description: 'Benefits, eligibility, enrollment, or leave administration.', subcategories: ['Benefits question', 'Enrollment issue', 'Leave request help', 'Leave status', 'Other benefits or leave issue'] },
  { code: 'training_compliance', label: 'Training, license, or compliance', description: 'Training assignments, licenses, certifications, or compliance records.', subcategories: ['Training assignment', 'Training completion', 'License or certification', 'Compliance record', 'Other training issue'] },
  { code: 'site_post', label: 'Site, post, or instructions', description: 'Site details, post orders, access, or operational instructions.', subcategories: ['Post instructions', 'Site access', 'Incorrect site information', 'Operational concern', 'Other site or post issue'] },
  { code: 'equipment', label: 'Equipment, uniform, or property', description: 'Issued equipment, uniforms, damage, replacement, or return.', subcategories: ['Equipment request', 'Damaged equipment', 'Uniform issue', 'Return or receipt', 'Other property issue'] },
  { code: 'safety', label: 'Safety or workplace concern', description: 'Non-emergency safety, hazard, incident follow-up, or workplace concern.', subcategories: ['Safety hazard', 'Incident follow-up', 'Workplace concern', 'Other safety issue'] },
  { code: 'account_access', label: 'Account, password, or MFA', description: 'Sign-in, password, permissions, MFA, or account problems.', subcategories: ['Cannot sign in', 'Password problem', 'MFA problem', 'Incorrect access', 'Account locked', 'Other account issue'] },
  { code: 'technical', label: 'SygShift technical problem', description: 'Page errors, missing data, display problems, or unexpected behavior.', subcategories: ['Page error', 'Feature not working', 'Information missing', 'Display or layout issue', 'Slow or unavailable page', 'Other technical issue'] },
  { code: 'client_request', label: 'Client request', description: 'Help connected to a client, client site, or service request.', subcategories: ['Client information', 'Site service request', 'Document or report', 'Client access', 'Other client request'] },
  { code: 'other', label: 'Something else', description: 'A request that does not fit the categories above.', subcategories: ['General help'] },
]

export const referenceTypes = ['Shift or schedule', 'Timecard or punch', 'Pay period or paycheck', 'Site or post', 'Employee record', 'Document', 'Training or license', 'Client'] as const
const optionalDate = z.union([z.literal(''), z.iso.date()])
export const ticketDraftSchema = z.strictObject({
  requestId: z.uuidv4(),
  step: z.number().int().min(1).max(4),
  category: z.enum(categories.map((item) => item.code)).nullable(),
  subcategory: z.string().max(80),
  subject: z.string().max(160),
  description: z.string().max(5000),
  occurredOn: optionalDate,
  stillHappening: z.boolean(),
  unableToWork: z.boolean(),
  upcomingShiftAffected: z.boolean(),
  payAffected: z.boolean(),
  immediateSafety: z.boolean(),
  deadline: optionalDate,
  affectedPeople: z.string().regex(/^\d{0,3}$/),
  referenceType: z.enum(['', ...referenceTypes]),
  reference: z.string().max(250),
  confidential: z.boolean(),
}).refine((draft) => {
  const category = categories.find((item) => item.code === draft.category)
  if (draft.step > 1 && !category) return false
  if (draft.subcategory && !category?.subcategories.includes(draft.subcategory)) return false
  return draft.step <= 2 || Boolean(draft.subcategory && draft.subject.trim().length >= 5 && draft.description.trim().length >= 20)
})
export type TicketDraft = z.infer<typeof ticketDraftSchema>

export function recoverTicketDraft(value: unknown, entry: TicketEntry) {
  const result = z.strictObject({ entry: z.literal(entry), draft: ticketDraftSchema }).safeParse(value)
  return result.success && canRecoverSupportText(result.data.draft) ? result.data.draft : null
}

export function newTicketDraft(): TicketDraft {
  return {
    requestId: crypto.randomUUID(), step: 1, category: null, subcategory: '', subject: '', description: '',
    occurredOn: '', stillHappening: true, unableToWork: false, upcomingShiftAffected: false, payAffected: false,
    immediateSafety: false, deadline: '', affectedPeople: '1', referenceType: '', reference: '', confidential: false,
  }
}

const replySchema = z.strictObject({
  ticketId: z.uuid(),
  category: z.string(),
  canManage: z.boolean(),
  internal: z.literal(false),
  body: z.string().max(5000),
})

export function recoverReply(value: unknown, ticket: SupportTicketDetail) {
  if (!canRecoverSupportText(ticket)) return ''
  const parsed = replySchema.safeParse(value)
  if (!parsed.success) return ''
  const draft = parsed.data
  return draft.ticketId === ticket.id && draft.category === ticket.category && draft.canManage === ticket.canManage
    ? draft.body : ''
}
