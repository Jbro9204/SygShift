import { describe, expect, it, vi } from 'vitest'
import { queueSupportFirstResponseOverdue, readSupportFirstResponseOverdueResult } from '../worker/supportFirstResponseOverdue'

describe('support first-response overdue reader', () => {
  it('accepts a bounded queue result and rejects an unverified payload', async () => {
    expect(readSupportFirstResponseOverdueResult({ queuedCount: 2, skippedCount: 1 })).toEqual({ queuedCount: 2, skippedCount: 1 })
    expect(() => readSupportFirstResponseOverdueResult({ queuedCount: -1, skippedCount: 0 })).toThrow('could not be verified')
    const rpc = vi.fn().mockResolvedValue({ queuedCount: 0, skippedCount: 3 })
    await expect(queueSupportFirstResponseOverdue(rpc)).resolves.toEqual({ queuedCount: 0, skippedCount: 3 })
    expect(rpc).toHaveBeenCalledWith('service_queue_support_first_response_overdue', {})
  })
})
