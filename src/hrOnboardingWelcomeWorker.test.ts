import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import worker from '../worker'

const actorId = '10000000-0000-4000-8000-000000000001'
const employeeId = '10000000-0000-4000-8000-000000000010'
const caseId = '30000000-0000-4000-8000-000000000010'
const sessionId = '10000000-0000-4000-8000-000000000003'
const reason = 'Send the synthetic welcome package.'

function welcomeTarget(overrides: Record<string, unknown> = {}) {
  return {
    caseId,
    employeeId,
    username: 'onboardhire',
    authEmail: 'onboardhire@accounts.sygshift.invalid',
    contactEmail: 'onboard.hire@example.net',
    displayName: 'Onboard Hire',
    requiresMfa: false,
    role: 'guard',
    employmentType: 'hourly',
    status: 'onboarding',
    existingAuthUserId: null,
    welcomeEmailStatus: 'not_sent',
    accountSetupStatus: 'not_sent',
    ...overrides,
  }
}

function authorizedRequest(body: Record<string, unknown> = { reason }, resend = false) {
  const nowSeconds = Math.floor(Date.now() / 1000)
  const claims = {
    aal: 'aal2',
    amr: [{ method: 'totp', timestamp: nowSeconds }],
    session_id: sessionId,
  }
  return new Request(`https://app.sygshift.example/api/v1/hr/onboarding/${resend ? 'activation-resend' : 'cases/' + caseId + '/welcome-package'}`, {
    body: JSON.stringify(body),
    headers: {
      authorization: `Bearer test.${btoa(JSON.stringify(claims))}.test`,
      'content-type': 'application/json',
    },
    method: 'POST',
  })
}

function harness(target: unknown, options: { issue?: unknown; lostReceipt?: boolean; permissions?: string[]; currentCase?: () => string | null } = {}) {
  const send = vi.fn().mockResolvedValue({ messageId: 'fixture-email' })
  const fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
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
        employee_id: actorId,
        username: 'fixture-hr-manager',
        display_name: 'Fixture HR Manager',
        role: 'admin',
        has_mfa: true,
        permissions: options.permissions ?? ['hr.onboarding.manage'],
      })
    }
    if (url.includes('/rpc/service_has_required_action_checkpoint')) return Response.json(false)
    if (url.includes('/rpc/service_verify_recent_hr_mfa')) {
      return Response.json({ method: 'authenticator', verifiedAt: new Date().toISOString() })
    }
    if (url.includes('/rpc/service_get_hr_onboarding_activation_case')) return Response.json(options.currentCase ? options.currentCase() : caseId)
    if (url.includes('/rpc/service_get_hr_onboarding_welcome_target')) return Response.json(target)
    if (url.includes('/rpc/service_issue_hr_onboarding_activation')) {
      return Response.json(options.issue ?? { employeeId, activationState: 'Invite sent', requiresMfa: false, expiresAt: new Date(Date.now() + 86_400_000).toISOString() })
    }
    if (url.includes('/rpc/service_log_email_delivery')) return Response.json({ ok: true })
    if (url.includes('/rpc/service_hr_onboarding_record_delivery')) {
      const body = JSON.parse(String(init?.body))
      if (options.lostReceipt) return Response.json({ error: 'lost' }, { status: 502 })
      Object.assign(target as object, { [body.target_kind === 'welcome' ? 'welcomeEmailStatus' : 'accountSetupStatus']: body.target_status })
      return Response.json({ caseId, kind: body.target_kind, status: body.target_status })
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
    SYGILANT_SHARED_IDENTITY_APPLICATION_URL: 'https://sygilant.us',
    SYGSHIFT_EMAIL_FROM: 'scheduling@sygilant.us',
    SYGSHIFT_HR_ONBOARDING_ENABLED: 'true',
    SYGSHIFT_SOURCE_COMMIT: 'a'.repeat(40),
  } as unknown as Parameters<typeof worker.fetch>[1]
  return {
    fetch,
    send,
    async run(body?: Record<string, unknown>, resend = false) {
      const response = await worker.fetch(authorizedRequest(body, resend), env)
      return { response, payload: await response.json() as Record<string, unknown> }
    },
  }
}

beforeEach(() => {
  vi.spyOn(console, 'warn').mockImplementation(() => undefined)
  vi.spyOn(console, 'info').mockImplementation(() => undefined)
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('HR onboarding welcome package', () => {
  it.each([null, actorId])('rejects a stale case even when setup was previously delivered (%s)', async current => {
    const local = harness(welcomeTarget({ accountSetupStatus: 'sent' }), { currentCase: () => current })
    expect((await local.run()).response.status).toBe(409)
    expect(local.send).not.toHaveBeenCalled()
    expect(JSON.stringify(local.fetch.mock.calls)).not.toContain('service_issue_hr_onboarding_activation')
  })

  it('rechecks the case before each message and never issues twice after replacement', async () => {
    let checks = 0
    const local = harness(welcomeTarget(), { currentCase: () => (++checks < 3 ? caseId : actorId) })
    expect((await local.run()).response.status).toBe(409)
    expect(local.send).toHaveBeenCalledTimes(1)
    expect(JSON.stringify(local.send.mock.calls)).not.toContain('activate#token=')
    expect(local.fetch.mock.calls.filter(([url]) => String(url).includes('service_issue_hr_onboarding_activation'))).toHaveLength(1)
  })

  it('emails the Sygilant activation link and never generates or emails a temporary password', async () => {
    const local = harness(welcomeTarget())
    const { response, payload } = await local.run()

    expect(response.status).toBe(200)
    expect(payload).toEqual({ requestId: expect.any(String), caseId, delivery: { welcome: 'sent', accountSetup: 'sent' } })
    expect(local.fetch.mock.calls.some(([input]) => /\/auth\/v1|service_link_employee_auth_account/.test(String(input)))).toBe(false)
    expect(local.send).toHaveBeenCalledTimes(2)
    const [welcome, setup] = local.send.mock.calls.map(([message]) => message)
    expect(welcome.to).toBe('onboard.hire@example.net')
    expect(JSON.stringify(welcome)).not.toContain('activate#token=')
    expect(setup.to).toBe('onboard.hire@example.net')
    const token = setup.text.match(/https:\/\/sygilant\.us\/activate#token=([0-9a-f]{64})\b/)?.[1]
    expect(token).toBeTruthy()
    expect(setup.html).toContain('https://sygilant.us/activate#token=' + token)
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token))
    const hash = [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('')
    const calls = local.fetch.mock.calls.filter(([url]) => String(url).endsWith('/rpc/service_issue_hr_onboarding_activation'))
    expect(calls).toHaveLength(1)
    expect(JSON.parse(String(calls[0][1]?.body))).toEqual({ target_actor_id: actorId, target_employee_id: employeeId, target_token_hash: hash, target_case_id: caseId, target_resend: false })
    expect(JSON.stringify([local.fetch.mock.calls, payload])).not.toContain(token)
    expect(JSON.stringify(local.send.mock.calls)).not.toMatch(/temporary password|temporaryPassword/i)
  })

  it('sends an explicit replacement only to the server-resolved onboarding hire', async () => {
    const local = harness(welcomeTarget({ accountSetupStatus: 'sent' }))
    const { response, payload } = await local.run({ reason, employeeId }, true)
    expect(response.status).toBe(200)
    expect(payload).toEqual({ ok: true, requestId: expect.any(String), caseId, delivery: { accountSetup: 'sent' } })
    const lookup = local.fetch.mock.calls.find(([url]) => String(url).includes('service_get_hr_onboarding_activation_case'))
    const issue = local.fetch.mock.calls.find(([url]) => String(url).includes('service_issue_hr_onboarding_activation'))
    expect(JSON.parse(String(issue?.[1]?.body))).toMatchObject({ target_resend: true, target_case_id: caseId })
    expect(JSON.parse(String(lookup?.[1]?.body))).toEqual({ target_employee_id: employeeId, target_actor_id: actorId })
    expect(local.send).toHaveBeenCalledTimes(1)
    expect(local.send.mock.calls[0][0]).toMatchObject({ subject: 'Activate your SygShift account', to: 'onboard.hire@example.net' })
  })

  it.each([{ employeeId: actorId }, { employeeId, email: 'elsewhere@example.net' }, { employeeId: 'invalid' }])('rejects a redirected resend %j', async (fields) => {
    const local = harness(welcomeTarget())
    expect((await local.run({ reason, ...fields }, true)).response.status).toBe(422)
    expect(local.send).not.toHaveBeenCalled()
    expect(JSON.stringify(local.fetch.mock.calls)).not.toContain('service_issue_hr_onboarding_activation')
  })

  it('declines an injected link, even on the intended host', async () => {
    const local = harness(welcomeTarget())
    const { response } = await local.run({ reason, activationUrl: 'https://sygilant.us/activate#token=' + 'f'.repeat(64) })
    expect(response.status).toBe(422)
    expect(local.send).not.toHaveBeenCalled()
  })

  it('resumes only a missing setup email and does not rotate a delivered link on replay', async () => {
    const target = welcomeTarget({ welcomeEmailStatus: 'sent', accountSetupStatus: 'failed' })
    const local = harness(target)
    expect((await local.run()).response.status).toBe(200)
    target.accountSetupStatus = 'sent'
    expect((await local.run()).response.status).toBe(200)
    expect(local.fetch.mock.calls.filter(([url]) => String(url).includes('issue_hr_onboarding_activation'))).toHaveLength(1)
    expect(local.send).toHaveBeenCalledTimes(1)
    expect(local.send.mock.calls[0][0].subject).toBe('Activate your SygShift account')
  })

  it('uses the effective access receipt for authenticator setup even when a base Guard role would not require it', async () => {
    const local = harness(welcomeTarget(), { issue: { employeeId, activationState: 'Invite sent', expiresAt: '2099-01-01', requiresMfa: true } })
    expect((await local.run()).response.status).toBe(200)
    expect(local.send.mock.calls[1][0].text).toContain('Authenticator')
  })

  it('refuses a mismatched, incomplete or expired activation receipt before delivering mail', async () => {
    for (const issue of [{}, { employeeId: actorId, activationState: 'Invite sent', expiresAt: '2099-01-01', requiresMfa: false },
      { employeeId, activationState: 'Invite sent', expiresAt: '2099-01-01' },
      { employeeId, activationState: 'Invite sent', expiresAt: '2020-01-01', requiresMfa: false }]) {
      const local = harness(welcomeTarget(), { issue })
      expect((await local.run()).response.status).toBe(502)
      expect(local.send).not.toHaveBeenCalled()
    }
  })

  it('does not overwrite a sent status after losing the delivery receipt', async () => {
    const local = harness(welcomeTarget(), { lostReceipt: true })
    const result = await local.run()
    expect(result.response.status).toBe(502)
    expect(result.payload.error).toBe('onboarding_delivery_unconfirmed')
    expect(local.send).toHaveBeenCalledTimes(1)
    expect(JSON.stringify(local.fetch.mock.calls)).not.toContain('failed')
  })

  it('withholds activation when the approved address changes during welcome delivery', async () => {
    const target = welcomeTarget()
    const local = harness(target)
    local.send.mockImplementationOnce(async () => {
      target.contactEmail = 'replacement@example.net'
      return { messageId: 'fixture-email' }
    })
    expect((await local.run()).response.status).toBe(409)
    expect(local.send).toHaveBeenCalledTimes(1)
    expect(JSON.stringify(local.send.mock.calls)).not.toContain('activate#token=')
  })

  it('scrubs provider errors from failure records, responses and logs', async () => {
    const local = harness(welcomeTarget({ welcomeEmailStatus: 'sent' }))
    local.send.mockRejectedValueOnce(new Error('synthetic-provider-detail'))
    const result = await local.run()
    expect(result.response.status).toBe(502)
    expect(JSON.stringify([local.fetch.mock.calls, result.payload, vi.mocked(console.warn).mock.calls])).not.toContain('synthetic-provider-detail')
    expect(JSON.stringify(local.fetch.mock.calls)).toContain('failed')
  })

  it('requires onboarding authority before resolving an employee', async () => {
    const local = harness(welcomeTarget(), { permissions: ['admin.users.invite'] })
    expect((await local.run()).response.status).toBe(403)
    expect(local.send).not.toHaveBeenCalled()
    expect(JSON.stringify(local.fetch.mock.calls)).not.toContain('service_get_hr_onboarding_welcome_target')
  })

  it.each([{ caseId: actorId }, { existingAuthUserId: actorId }, { authEmail: 'other@accounts.sygshift.invalid' },
    { welcomeEmailStatus: 'unknown' }])('rejects an inconsistent or established target %j', async (overrides) => {
    const local = harness(welcomeTarget(overrides))
    expect((await local.run()).response.status).toBe(422)
    expect(local.send).not.toHaveBeenCalled()
  })

  it.each(['active', 'leave', 'inactive', 'separated'] as const)('does not create a login or send mail when the welcome target is %s', async (status) => {
    const local = harness(welcomeTarget({ status }))
    const { response, payload } = await local.run()

    expect(response.status).toBe(422)
    expect(payload).toMatchObject({ error: 'onboarding_welcome_target_invalid' })
    expect(local.fetch.mock.calls.some(([input]) => String(input).includes('/auth/v1/'))).toBe(false)
    expect(local.send).not.toHaveBeenCalled()
  })
})
