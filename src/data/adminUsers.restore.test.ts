import { beforeEach, describe, expect, it, vi } from 'vitest'
import { getRecentlyDeletedEmployees, restoreRemovedEmployee } from './adminUsers'

const rpc = vi.hoisted(() => vi.fn())
vi.mock('../lib/supabase', () => ({ getSupabaseClient: () => ({ rpc }) }))

const deletedId = '20000000-0000-4000-8000-000000000010'
const employeeId = '20000000-0000-4000-8000-000000000011'
const legacy = {
  id: deletedId, recordId: employeeId, recordType: 'employee', displayName: 'Terry Example',
  metadata: {}, deletedBy: null, deletedAt: '2026-12-01T18:00:00Z', expiresAt: '2026-12-15T18:00:00Z',
}
const receipt = {
  deletedId, employeeId, displayName: legacy.displayName, status: 'separated',
  accountAccess: 'unchanged', restorationMode: 'record_only', alreadyRestored: false,
}

beforeEach(() => rpc.mockReset())

describe('removed employee record access', () => {
  it('uses the server eligibility flag without manufacturing a flag on legacy list rows', async () => {
    rpc.mockResolvedValue({ data: [legacy, { ...legacy, canRestoreRecord: true }], error: null })
    const rows = await getRecentlyDeletedEmployees()
    expect(rpc).toHaveBeenCalledWith('get_recently_deleted_records', { target_record_type: 'employee' })
    expect(rows[0].canRestoreRecord).toBeUndefined()
    expect(rows[1].canRestoreRecord).toBe(true)
  })

  it('uses the signed-in RPC and requires matching exact event and employee receipts', async () => {
    rpc.mockResolvedValue({ data: receipt, error: null })
    await expect(restoreRemovedEmployee(deletedId, employeeId, '  Accidental removal.  ')).resolves.toEqual(receipt)
    expect(rpc).toHaveBeenCalledExactlyOnceWith('admin_restore_removed_employee', {
      target_deleted_record_id: deletedId, target_employee_id: employeeId, restore_reason: 'Accidental removal.',
    })
    for (const wrong of [{ employeeId: deletedId }, { deletedId: employeeId }, { status: 'active' }, { accountAccess: 'enabled' }]) {
      rpc.mockResolvedValueOnce({ data: { ...receipt, ...wrong }, error: null })
      await expect(restoreRemovedEmployee(deletedId, employeeId, 'Accidental removal.'))
        .rejects.toMatchObject({ outcome: 'unconfirmed' })
    }
  })

  it('rejects invalid confirmation data before any RPC', async () => {
    await expect(restoreRemovedEmployee('inexact', employeeId, 'Accidental removal.')).rejects.toMatchObject({ outcome: 'unchanged' })
    await expect(restoreRemovedEmployee(deletedId, employeeId, ' short   ')).rejects.toMatchObject({ outcome: 'unchanged' })
    await expect(restoreRemovedEmployee(deletedId, employeeId, 'x'.repeat(501))).rejects.toMatchObject({ outcome: 'unchanged' })
    expect(rpc).not.toHaveBeenCalled()
  })

  it('reports verification refusal as unchanged and transport failure as unconfirmed', async () => {
    rpc.mockResolvedValueOnce({ data: null, error: { code: '42501', message: 'Admin verification is required to restore an employee record.' } })
    await expect(restoreRemovedEmployee(deletedId, employeeId, 'Accidental removal.'))
      .rejects.toMatchObject({ message: expect.stringMatching(/Verify in Account Security.+No change was made/), outcome: 'unchanged' })
    rpc.mockRejectedValueOnce(new Error('response disconnected'))
    await expect(restoreRemovedEmployee(deletedId, employeeId, 'Accidental removal.'))
      .rejects.toMatchObject({ message: expect.stringContaining('could not be confirmed'), outcome: 'unconfirmed' })
    expect(rpc).toHaveBeenCalledTimes(2)
  })
})
