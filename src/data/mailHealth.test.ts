import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { SessionContext } from './auth'
import { canCheckMailHealth, getMicrosoftMailHealth, microsoftMailIssue } from './mailHealth'
import { deriveSystemServiceStatus } from './systemStatus'

const rpc = vi.hoisted(() => vi.fn())
vi.mock('../lib/supabase', () => ({ getSupabaseClient: () => ({ rpc }) }))

const admin = { role: 'admin', permissions: ['admin.maintenance.manage'], hasMfa: true } as SessionContext
const healthy = { active: 1, actionRequired: 0, reauthorizationRequired: 0, other: 0 }

describe('Microsoft 365 administration', () => {
  beforeEach(() => { rpc.mockReset() })
  it('restricts the check to verified maintenance administrators', () => {
    expect(canCheckMailHealth(admin)).toBe(true)
    expect(canCheckMailHealth({ ...admin, hasMfa: false })).toBe(false)
    expect(canCheckMailHealth({ ...admin, role: 'guard' })).toBe(false)
    expect(canCheckMailHealth({ ...admin, permissions: [] })).toBe(false)
    expect(canCheckMailHealth()).toBe(false)
  })
  it('uses only the protected counts and reports mixed states as needing attention', async () => {
    rpc.mockResolvedValue({ data: { ...healthy, actionRequired: 3, reauthorizationRequired: 2 } })
    const issue = microsoftMailIssue(await getMicrosoftMailHealth())
    expect(rpc).toHaveBeenCalledWith('get_microsoft_mail_health')
    expect(issue?.summary).toContain('renewed')
    expect(issue?.action).toContain('reconnect')
    const status = deriveSystemServiceStatus({ configured: true, readinessPending: false, readinessError: false,
      maintenancePending: false, maintenanceError: false, maintenanceAccessModes: [], mailIssue: issue })
    expect(status.state).toBe('attention')
    expect(status.issues).toContain(issue)
    expect(microsoftMailIssue(healthy)).toBeUndefined()
    expect(microsoftMailIssue({ ...healthy, active: 0 })?.summary).toContain('No active')
    expect(microsoftMailIssue()?.summary).toContain('could not be verified')
  })
  it.each([
    { data: { ...healthy, unwanted: 'private' } },
    { data: { ...healthy, active: -1 } },
    { data: { ...healthy, reauthorizationRequired: 1 } },
    { error: { message: 'private' }, data: healthy },
  ])('refuses a failed or invalid response without exposing provider details', async response => {
    rpc.mockResolvedValue(response)
    await expect(getMicrosoftMailHealth()).rejects.toThrow('The Microsoft 365 connection check could not be verified.')
  })
})
