import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import worker from '../worker'

const employeeId = '10000000-0000-4000-8000-000000000010'

function harness() {
  const send = vi.fn().mockResolvedValue({ messageId: 'fixture-email' })
  const fetch = vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input)
    if (url.includes('/rpc/get_maintenance_status')) {
      return Response.json({ active: [], recentlyCompleted: [], upcoming: [], serverTime: '2026-12-30T02:00:00.000Z' })
    }
    if (url.includes('/rpc/get_session_context_emergency')) {
      return Response.json({
        accessGeneration: 1,
        active: true,
        authSessionActive: true,
        emergencyAccessEnforced: true,
        emergencyAccessState: 'active',
        employee_id: '10000000-0000-4000-8000-000000000001',
        username: 'fixture-invitation-manager',
        display_name: 'Fixture Invitation Manager',
        role: 'admin',
        has_mfa: true,
        permissions: ['admin.users.invite', 'admin.users.manage'],
      })
    }
    throw new Error(`Unexpected synthetic provider request: ${url}`)
  })
  vi.stubGlobal('fetch', fetch)
  const env = {
    ASSETS: { fetch: vi.fn() },
    EMAIL: { send },
    SUPABASE_URL: 'https://example.supabase.co',
    SUPABASE_PUBLISHABLE_KEY: 'fixture-publishable',
    SUPABASE_SERVICE_ROLE_KEY: 'fixture-service-role',
    SYGSHIFT_EMAIL_FROM: 'scheduling@sygilant.us',
    SYGSHIFT_SOURCE_COMMIT: 'a'.repeat(40),
  } as unknown as Parameters<typeof worker.fetch>[1]
  return {
    fetch,
    send,
    async run(path: string, body: unknown = {}) {
      const response = await worker.fetch(new Request(`https://app.sygshift.example${path}`, {
        body: JSON.stringify(body),
        headers: { authorization: 'Bearer fixture-admin-token', 'content-type': 'application/json' },
        method: 'POST',
      }), env)
      return { response, payload: await response.json() as Record<string, unknown> }
    },
  }
}

beforeEach(() => {
  vi.spyOn(console, 'warn').mockImplementation(() => undefined)
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('temporary password issuance is closed', () => {
  it.each([
    [`/api/v1/admin/users/${employeeId}/login-email`, { temporaryPassword: 'A9!syntheticFixtureXq' }],
    ['/api/v1/admin/users/login-emails', {}],
    [`/api/v1/admin/users/${employeeId}/account`, { temporaryPassword: 'A9!syntheticFixtureXq' }],
    ['/api/v1/admin/users/provision-missing', {}],
  ] as const)('rejects %s without creating a password or sending mail', async (path, body) => {
    const local = harness()
    const { response, payload } = await local.run(path, body)

    expect(response.status).toBe(410)
    expect(payload).toMatchObject({ error: 'temporary_password_disabled' })
    expect(JSON.stringify(payload)).not.toMatch(/temporaryPassword|A9!syntheticFixtureXq/)
    expect(local.fetch.mock.calls.some(([input]) => String(input).includes('/auth/v1/'))).toBe(false)
    expect(local.send).not.toHaveBeenCalled()
  })
})
