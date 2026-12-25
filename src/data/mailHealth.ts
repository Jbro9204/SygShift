import { z } from 'zod'
import { getSupabaseClient } from '../lib/supabase'
import type { SessionContext } from './auth'
import type { SystemServiceIssue } from './systemStatus'

const connectedCount = z.number().int().nonnegative()
const summary = z.strictObject({
  active: connectedCount,
  actionRequired: connectedCount,
  reauthorizationRequired: connectedCount,
  other: connectedCount,
}).refine(value => value.reauthorizationRequired <= value.actionRequired)
type MailHealth = z.infer<typeof summary>

export function canCheckMailHealth(session?: SessionContext | null) {
  return session?.role === 'admin' && session.hasMfa && session.permissions.includes('admin.maintenance.manage')
}

export async function getMicrosoftMailHealth(): Promise<MailHealth> {
  const { data, error } = await getSupabaseClient().rpc('get_microsoft_mail_health')
  const parsed = summary.safeParse(data)
  if (error || !parsed.success) throw new Error('The Microsoft 365 connection check could not be verified.')
  return parsed.data
}

export function microsoftMailIssue(data?: MailHealth): SystemServiceIssue | undefined {
  if (data && data.active > 0 && !data.actionRequired && !data.other) return
  return {
    severity: 'attention',
    service: 'Microsoft 365 mail',
    summary: !data ? 'Mailbox connection status could not be verified.'
      : data.reauthorizationRequired ? 'Microsoft sign-in needs to be renewed.'
      : data.actionRequired || data.other ? 'One or more mailbox connections need attention.'
      : 'No active Microsoft mailbox is connected.',
    impact: 'Affected mailboxes may not load in Sygilant Communications.',
    action: !data ? 'Refresh the checks. If this continues, check the connection in Sygilant Communications.'
      : 'Open Communications, select the affected mailbox, reconnect with Microsoft and complete any requested administrator approval. Refresh the checks here.',
  }
}
