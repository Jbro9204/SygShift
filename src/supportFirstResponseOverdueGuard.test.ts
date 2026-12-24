import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const migration = readFileSync(join(process.cwd(), 'supabase/migrations/20261223222000_support_first_response_overdue.sql'), 'utf8')
const worker = readFileSync(join(process.cwd(), 'worker/index.ts'), 'utf8')
const helper = readFileSync(join(process.cwd(), 'worker/supportFirstResponseOverdue.ts'), 'utf8')

describe('support first-response overdue migration', () => {
  it('excludes historical tickets and already delivered recipients before limiting work', () => {
    const selection = migration.split('for pending in')[1].split('limit 100')[0]
    expect(selection).toContain('ticket.created_at >= starts_at')
    expect(selection).toContain('receipt.ticket_id = ticket.id and receipt.recipient_employee_id = recipient.employee_id')
    expect(selection).toContain('private.support_employee_can_view(recipient.employee_id, ticket)')
    expect(migration).toContain('for no key update of ticket skip locked')
    expect(migration).toContain('on conflict (ticket_id, recipient_employee_id) do nothing')
    expect(migration).toContain("when (new.source_type not in ('support_ticket_assignee_reminder', 'support_ticket_first_response_overdue'))")
  })

  it('queues in-app notices only, keeps recipient membership, and stays idempotent', () => {
    expect(migration).toContain('first_response_at is null')
    expect(migration).toContain("when 'urgent' then interval '4 hours'")
    expect(migration).toContain("when 'high' then interval '24 hours'")
    expect(migration).toContain('private.support_notification_recipients(ticket.route_permission)')
    expect(migration).toContain('support-first-response-overdue:')
    expect(migration).toContain('grant execute on function public.service_queue_support_first_response_overdue() to service_role')
    expect(migration).not.toContain('support_ticket_notifications')
    expect(worker).toContain('queueSupportFirstResponseOverdue')
    expect(helper).toContain('service_queue_support_first_response_overdue')
  })
})
