import { beforeEach, describe, expect, it, vi } from 'vitest'
import { getSupportTicket, resolveSupportTicketId } from './support'

const rpc = vi.hoisted(() => vi.fn())
vi.mock('../lib/supabase', () => ({ getSupabaseClient: () => ({ rpc }) }))

const ticketId = '20000000-0000-4000-8000-000000000043'
const detail = {
  id: ticketId, ticketNumber: 'TKT-000043', subject: 'Schedule question', category: 'schedule',
  subcategory: 'Missing shift', status: 'new', priority: 'normal', confidential: false,
  submittedBy: { id: '10000000-0000-4000-8000-000000000001', name: 'Test requester' },
  assignedTo: null, createdAt: '2026-12-23T12:00:00Z', updatedAt: '2026-12-23T12:00:00Z',
  description: 'Need the published shift.', occurredOn: null, stillHappening: true,
  impact: {}, relatedContext: {}, sourcePath: null, routePermission: 'schedule.manage',
  canManage: false, messages: [], events: [],
}

describe('support ticket number lookup', () => {
  beforeEach(() => { rpc.mockReset() })

  it('resolves a ticket number through the authorized lookup before reading the ticket', async () => {
    rpc.mockImplementation(async (name: string) => {
      if (name === 'resolve_support_ticket_id') return { data: ticketId, error: null }
      if (name === 'read_support_ticket') return { data: detail, error: null }
      throw new Error(name)
    })
    await expect(resolveSupportTicketId('TKT-000043')).resolves.toBe(ticketId)
    await expect(getSupportTicket('TKT-000043')).resolves.toMatchObject({ id: ticketId, ticketNumber: 'TKT-000043' })
    expect(rpc).toHaveBeenCalledWith('resolve_support_ticket_id', { target_ticket_ref: 'TKT-000043' })
    expect(rpc).toHaveBeenCalledWith('read_support_ticket', { target_ticket_id: ticketId })
  })

  it('fails closed when the lookup rejects an unauthorized ticket number', async () => {
    rpc.mockResolvedValue({ data: null, error: { message: 'This support ticket is not available to your account.' } })
    await expect(getSupportTicket('TKT-000043')).rejects.toThrow('This support ticket is not available to your account.')
    expect(rpc).not.toHaveBeenCalledWith('read_support_ticket', expect.anything())
  })
})
