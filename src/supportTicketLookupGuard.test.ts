import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const migration = readFileSync(join(process.cwd(), 'supabase/migrations/20261223220000_support_ticket_number_lookup.sql'), 'utf8')

describe('support ticket number lookup migration', () => {
  it('resolves ticket numbers with the same view checks as ticket reads and leaves recipient membership unchanged', () => {
    expect(migration).toContain('create function public.resolve_support_ticket_id(target_ticket_ref text)')
    expect(migration).toContain('private.support_can_view(ticket)')
    expect(migration).toContain('private.support_employee_can_view(actor_id, ticket)')
    expect(migration).toContain('This support ticket is not available to your account.')
    expect(migration).toContain('grant execute on function public.resolve_support_ticket_id(text) to authenticated')
    expect(migration).toContain('length(excerpt) > 160')
    expect(migration).not.toContain('support_notification_recipients')
  })
})
