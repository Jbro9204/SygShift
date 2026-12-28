import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  handleSygilantSharedIdentityRequest,
  type SygilantSharedIdentityEnvironment,
} from '../worker/sygilantSharedIdentity'

const authUserId = 'cc65cc0f-1715-4c58-9a86-001731f67376'
const employeeId = 'a25a5f5f-45b6-4e43-87a6-79298ed9347f'
const apiRequestId = 'eacdc293-e7ff-4d14-8f8e-38340e26a2c5'
const authSessionId = '7c21701a-56ed-4c64-8c47-c9dc516e4398'
const activeEmergencySession = {
  accessGeneration: 1,
  active: true,
  authSessionActive: true,
  emergencyAccessEnforced: true,
  emergencyAccessState: 'active',
}
const environment: SygilantSharedIdentityEnvironment = {
  SUPABASE_PUBLISHABLE_KEY: 'publishable-key',
  SUPABASE_SERVICE_ROLE_KEY: 'service-role-key',
  SUPABASE_URL: 'https://project.supabase.co',
  SYGSHIFT_PUBLIC_APP_URL: 'https://app.sygilant.us',
  SYGILANT_SHARED_IDENTITY_APPLICATION_URL: 'https://sygilant.us',
  SYGILANT_SHARED_IDENTITY_AUDIENCE: 'https://sygilant.us',
  SYGILANT_SHARED_IDENTITY_CONSUMER_SECRET: 'consumer-secret-with-enough-entropy-0001',
  SYGILANT_SHARED_IDENTITY_ENABLED: 'true',
  SYGILANT_SHARED_IDENTITY_ISSUER: 'https://app.sygilant.us',
  SYGILANT_SHARED_IDENTITY_SIGNING_SECRET: 'signing-secret-with-enough-entropy-00001',
  SYGILANT_SHARED_IDENTITY_TOKEN_TTL_SECONDS: '60',
}

const approvedLaunchRoles = [
  { accessRole: 'system_guard', mfaRequired: false, roleId: 'guard' },
  { accessRole: 'system_dispatcher', mfaRequired: true, roleId: 'dispatcher' },
  { accessRole: 'system_scheduler', mfaRequired: true, roleId: 'scheduler' },
  { accessRole: 'system_recruiting_licensing', mfaRequired: true, roleId: 'recruiting_licensing' },
  { accessRole: 'system_supervisor', mfaRequired: true, roleId: 'supervisor' },
  { accessRole: 'system_admin', mfaRequired: true, roleId: 'admin' },
  { accessRole: 'custom_chief', mfaRequired: true, roleId: 'supervisor' },
  { accessRole: 'operations_manager', mfaRequired: true, roleId: 'supervisor' },
  { accessRole: 'human_resources', mfaRequired: true, roleId: 'recruiting_licensing' },
  { accessRole: 'human_resources_employee', mfaRequired: true, roleId: 'recruiting_licensing' },
] as const

afterEach(() => vi.unstubAllGlobals())

describe('SygShift to Sygilant protected platform launch', () => {
  it('fails closed when disabled and enforces the exact SygShift origin', async () => {
    const disabled = await handleSygilantSharedIdentityRequest(launchRequest(), {
      ...environment,
      SYGILANT_SHARED_IDENTITY_ENABLED: 'false',
    }, apiRequestId)
    expect(disabled?.status).toBe(503)
    await expect(disabled?.json()).resolves.toMatchObject({ error: 'sygilant_shared_identity_disabled' })

    const denied = await handleSygilantSharedIdentityRequest(launchRequest('https://attacker.example'), environment, apiRequestId)
    expect(denied?.status).toBe(403)
    await expect(denied?.json()).resolves.toMatchObject({ error: 'sygilant_launch_origin_denied' })
  })

  it('fails closed before any upstream request when the signing and consumer keys match', async () => {
    const upstream = vi.fn()
    vi.stubGlobal('fetch', upstream)
    const response = await handleSygilantSharedIdentityRequest(launchRequest(), {
      ...environment,
      SYGILANT_SHARED_IDENTITY_SIGNING_SECRET: environment.SYGILANT_SHARED_IDENTITY_CONSUMER_SECRET,
    }, apiRequestId)

    expect(response?.status).toBe(503)
    await expect(response?.json()).resolves.toMatchObject({ error: 'sygilant_shared_identity_not_configured' })
    expect(upstream).not.toHaveBeenCalled()
  })

  it('identifies an unavailable session-context stage without exposing upstream details', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('private upstream failure')))
    const errorLog = vi.spyOn(console, 'error').mockImplementation(() => undefined)

    try {
      const response = await handleSygilantSharedIdentityRequest(launchRequest(), environment, apiRequestId)

      expect(response?.status).toBe(503)
      await expect(response?.json()).resolves.toEqual({
        detail: 'The active SygShift security context could not be confirmed.',
        error: 'sygilant_launch_session_context_unavailable',
        requestId: apiRequestId,
      })
      expect(errorLog).toHaveBeenCalledWith(expect.stringContaining('sygilant_launch_session_context_unavailable'))
      expect(errorLog).toHaveBeenCalledWith(expect.stringContaining('"diagnostic":"type_error"'))
      expect(errorLog).not.toHaveBeenCalledWith(expect.stringContaining('private upstream failure'))
    } finally {
      errorLog.mockRestore()
    }
  })

  it('follows one same-origin upstream redirect without changing the protected request', async () => {
    const requests: Array<{ body: BodyInit | null | undefined, url: string }> = []
    vi.stubGlobal('fetch', vi.fn(async (input, init = {}) => {
      const url = String(input)
      requests.push({ body: init.body, url })
      const body = typeof init.body === 'string' ? JSON.parse(init.body) as Record<string, unknown> : {}
      if (url.endsWith('/rest/v1/rpc/get_session_context_emergency')) {
        return new Response(null, {
          headers: { location: '/rest/v1/rpc/get_session_context_emergency?canonical=true' },
          status: 307,
        })
      }
      if (url.includes('/rest/v1/rpc/get_session_context_emergency?canonical=true')) {
        return json({ employee_id: employeeId, has_mfa: true, permissions: ['apps.sygilant.access'], role: 'admin', username: 'jordan' })
      }
      if (url.includes('/auth/v1/user')) return json({ id: authUserId })
      if (url.includes('/rest/v1/rpc/service_issue_sygilant_shared_launch')) {
        return json({ requestId: (body.target_payload as Record<string, unknown>).requestId })
      }
      return json({ error: 'unhandled' }, 500)
    }))

    const response = await handleSygilantSharedIdentityRequest(launchRequest(), environment, apiRequestId)

    expect(response?.status).toBe(201)
    expect(requests.slice(0, 2)).toEqual([
      { body: '{}', url: 'https://project.supabase.co/rest/v1/rpc/get_session_context_emergency' },
      { body: '{}', url: 'https://project.supabase.co/rest/v1/rpc/get_session_context_emergency?canonical=true' },
    ])
  })

  it('rejects a cross-origin upstream redirect before forwarding protected headers', async () => {
    const upstream = vi.fn().mockResolvedValue(new Response(null, {
      headers: { location: 'https://attacker.example/collect' },
      status: 307,
    }))
    vi.stubGlobal('fetch', upstream)
    const errorLog = vi.spyOn(console, 'error').mockImplementation(() => undefined)

    try {
      const response = await handleSygilantSharedIdentityRequest(launchRequest(), environment, apiRequestId)

      expect(response?.status).toBe(502)
      await expect(response?.json()).resolves.toMatchObject({ error: 'shared_identity_upstream_redirect_rejected' })
      expect(upstream).toHaveBeenCalledTimes(1)
    } finally {
      errorLog.mockRestore()
    }
  })

  it('issues a short-lived signed assertion only for a permissioned MFA session', async () => {
    const rpcBodies: Record<string, unknown>[] = []
    vi.stubGlobal('fetch', vi.fn(async (input, init = {}) => {
      const url = String(input)
      const body = typeof init.body === 'string' ? JSON.parse(init.body) as Record<string, unknown> : {}
      if (url.includes('/rest/v1/rpc/get_session_context')) {
        return json({ employee_id: employeeId, has_mfa: true, permissions: ['apps.sygilant.access'], role: 'admin', username: 'jordan' })
      }
      if (url.includes('/auth/v1/user')) return json({ id: authUserId })
      if (url.includes('/rest/v1/rpc/service_issue_sygilant_shared_launch')) {
        rpcBodies.push(body)
        return json({ requestId: (body.target_payload as Record<string, unknown>).requestId })
      }
      return json({ error: 'unhandled' }, 500)
    }))

    const response = await handleSygilantSharedIdentityRequest(launchRequest(), environment, apiRequestId)
    expect(response?.status).toBe(201)
    const payload = await response?.json() as { launch: Record<string, string> }
    expect(payload.launch).toMatchObject({
      applicationId: 'sygilant',
      applicationUrl: 'https://sygilant.us',
      destination: '/dashboard',
    })
    expect(payload.launch.assertion).toMatch(/^ssli_v1\.[A-Za-z0-9_-]+\.[a-f0-9]{64}$/)
    expect(payload.launch.assertion).not.toContain(authUserId)
    expect(rpcBodies[0]?.target_payload).toMatchObject({
      applicationId: 'sygilant',
      audience: 'https://sygilant.us',
      externalEmployeeId: employeeId,
      externalSubjectId: authUserId,
      externalUsername: 'jordan',
      issuer: 'https://app.sygilant.us',
      sourceAuthSessionId: authSessionId,
    })
    const assertionPayload = decodeAssertion(payload.launch.assertion)
    expect(assertionPayload).not.toHaveProperty('sourceAuthSessionId')
  })

  it('rejects a centrally suspended or stale session before issuing a handoff', async () => {
    const upstream = vi.fn(async (input) => {
      const url = String(input)
      if (url.includes('/rest/v1/rpc/get_session_context_emergency')) {
        return json({
          accessGeneration: 9,
          active: false,
          authSessionActive: false,
          employee_id: employeeId,
          emergencyAccessEnforced: true,
          emergencyAccessState: 'suspended',
          has_mfa: true,
          permissions: ['apps.sygilant.access'],
          role: 'admin',
          username: 'jordan',
        })
      }
      return json({ error: 'unexpected' }, 500)
    })
    vi.stubGlobal('fetch', upstream)

    const response = await handleSygilantSharedIdentityRequest(launchRequest(), environment, apiRequestId)

    expect(response?.status).toBe(401)
    await expect(response?.json()).resolves.toMatchObject({ error: 'access_revoked' })
    expect(upstream).toHaveBeenCalledTimes(1)
  })

  it.each([
    '/security',
    '/security?employeeId=a25a5f5f-45b6-4e43-87a6-79298ed9347f',
    '/dispatch?call=4896f7c0-7143-48f9-9978-d1f6a342186f',
    '/daily-activity-reports?report=eacdc293-e7ff-4d14-8f8e-38340e26a2c5',
    '/incident-reports?report=eacdc293-e7ff-4d14-8f8e-38340e26a2c5',
    '/fire-watch',
    '/vehicle-inspections?report=eacdc293-e7ff-4d14-8f8e-38340e26a2c5',
  ] as const)('signs and records the exact allowlisted operational destination %s', async (destination) => {
    let issuedPayload: Record<string, unknown> | null = null
    vi.stubGlobal('fetch', vi.fn(async (input, init = {}) => {
      const url = String(input)
      const body = typeof init.body === 'string' ? JSON.parse(init.body) as Record<string, unknown> : {}
      if (url.includes('/rest/v1/rpc/get_session_context')) {
        return json({ employee_id: employeeId, has_mfa: true, permissions: ['apps.sygilant.access'], role: 'admin', username: 'jordan' })
      }
      if (url.includes('/auth/v1/user')) return json({ id: authUserId })
      if (url.includes('/rest/v1/rpc/service_issue_sygilant_shared_launch')) {
        issuedPayload = body.target_payload as Record<string, unknown>
        return json({ requestId: issuedPayload.requestId })
      }
      return json({ error: 'unhandled' }, 500)
    }))

    const response = await handleSygilantSharedIdentityRequest(
      launchRequest('https://app.sygilant.us', 'aal2', destination),
      environment,
      apiRequestId,
    )
    expect(response?.status).toBe(201)
    const payload = await response?.json() as { launch: { assertion: string, destination: string } }
    expect(payload.launch.destination).toBe(destination)
    expect(decodeAssertion(payload.launch.assertion)).toMatchObject({ destination })
    expect(issuedPayload).toMatchObject({ destination })
  })

  it.each([
    '/dispatch?call=not-a-uuid',
    '/dispatch?call=4896f7c0-7143-48f9-9978-d1f6a342186f&admin=true',
    '/incident-reports?report=eacdc293-e7ff-4d14-8f8e-38340e26a2c5&edit=true',
    '/fire-watch?next=/security',
    '/security?employeeId=not-a-uuid',
    '/security?employeeId=a25a5f5f-45b6-4e43-87a6-79298ed9347f&action=suspend',
    '/review-queues?report=eacdc293-e7ff-4d14-8f8e-38340e26a2c5',
  ])('rejects a non-allowlisted launch destination %s before an upstream call', async (destination) => {
    const upstream = vi.fn()
    vi.stubGlobal('fetch', upstream)
    const response = await handleSygilantSharedIdentityRequest(
      launchRequest('https://app.sygilant.us', 'aal2', destination),
      environment,
      apiRequestId,
    )
    expect(response?.status).toBe(400)
    await expect(response?.json()).resolves.toMatchObject({ error: 'invalid_sygilant_launch_request' })
    expect(upstream).not.toHaveBeenCalled()
  })

  it.each([
    { patch: {}, expected: 201 },
    { patch: { training_guard_eligible: false }, expected: 401 },
    { patch: { training_guard_eligible: undefined }, expected: 401 },
    { patch: { is_training: false }, expected: 401 },
    { patch: { is_training: undefined }, expected: 401 },
    { patch: { training_server_time: null }, expected: 401 },
    { patch: { role: 'supervisor', has_mfa: true }, expected: 401 },
    { patch: { mfa_required: true }, expected: 401 },
    { patch: { mfa_required: undefined }, expected: 401 },
  ])('launches only an eligible, active timed Guard without changing verification policy %#', async ({ patch, expected }) => {
    const issue = vi.fn()
    vi.stubGlobal('fetch', vi.fn(async (input, init = {}) => {
      const url = String(input)
      if (url.endsWith('/rest/v1/rpc/get_session_context_emergency')) return json({
        employee_id: employeeId, has_mfa: false, mfa_required: false, role: 'guard', username: 'testguard',
        permissions: ['apps.sygilant.access'], is_training: true, training_guard_eligible: true,
        training_server_time: new Date().toISOString(), training_access_until: new Date(Date.now() + 43_200_000).toISOString(), ...patch,
      })
      if (url.endsWith('/auth/v1/user')) return json({ id: authUserId })
      if (url.endsWith('/rest/v1/rpc/service_issue_sygilant_shared_launch')) {
        const payload = JSON.parse(String(init.body)).target_payload
        issue(payload)
        return json({ requestId: payload.requestId })
      }
      throw new Error('Unexpected request')
    }))
    const response = await handleSygilantSharedIdentityRequest(launchRequest('https://app.sygilant.us', 'aal1'), environment, apiRequestId)
    expect(response?.status).toBe(expected)
    if (expected === 201) expect(issue).toHaveBeenCalledWith(expect.objectContaining({ assuranceLevel: 'aal1', roleId: 'guard' }))
    else expect(issue).not.toHaveBeenCalled()
  })

  it.each(approvedLaunchRoles)(
    'issues an authorized assertion for $accessRole with the approved MFA policy',
    async ({ mfaRequired, roleId }) => {
      vi.stubGlobal('fetch', vi.fn(async (input, init = {}) => {
        const url = String(input)
        const body = typeof init.body === 'string' ? JSON.parse(init.body) as Record<string, unknown> : {}
        if (url.includes('/rest/v1/rpc/get_session_context')) {
          return json({
            employee_id: employeeId,
            has_mfa: mfaRequired,
            mfa_required: mfaRequired,
            permissions: ['apps.sygilant.access'],
            role: roleId,
            username: 'jordan',
          })
        }
        if (url.includes('/auth/v1/user')) return json({ id: authUserId })
        if (url.includes('/rest/v1/rpc/service_issue_sygilant_shared_launch')) {
          return json({ requestId: (body.target_payload as Record<string, unknown>).requestId })
        }
        return json({ error: 'unhandled' }, 500)
      }))

      const response = await handleSygilantSharedIdentityRequest(
        launchRequest('https://app.sygilant.us', mfaRequired ? 'aal2' : 'aal1'),
        environment,
        apiRequestId,
      )

      expect(response?.status).toBe(201)
      const responseBody = await response?.json() as { launch: { assertion: string } }
      expect(decodeAssertion(responseBody.launch.assertion)).toMatchObject({
        assuranceLevel: mfaRequired ? 'aal2' : 'aal1',
        roleId,
      })
    },
  )

  it.each(approvedLaunchRoles.filter(({ mfaRequired }) => mfaRequired))(
    'rejects $accessRole until its required MFA is verified',
    async ({ roleId }) => {
      const upstream = vi.fn(async (input) => {
        const url = String(input)
        if (url.includes('/rest/v1/rpc/get_session_context')) {
          return json({
            employee_id: employeeId,
            has_mfa: false,
            mfa_required: true,
            permissions: ['apps.sygilant.access'],
            role: roleId,
            username: 'jordan',
          })
        }
        if (url.includes('/auth/v1/user')) return json({ id: authUserId })
        return json({ error: 'unhandled' }, 500)
      })
      vi.stubGlobal('fetch', upstream)

      const response = await handleSygilantSharedIdentityRequest(
        launchRequest('https://app.sygilant.us', 'aal1'),
        environment,
        apiRequestId,
      )

      expect(response?.status).toBe(403)
      await expect(response?.json()).resolves.toMatchObject({ error: 'sygilant_launch_mfa_required' })
      expect(upstream).not.toHaveBeenCalledWith(
        expect.stringContaining('/rest/v1/rpc/service_issue_sygilant_shared_launch'),
        expect.anything(),
      )
    },
  )

  it('does not extend the Guard exception when an additive role makes MFA required', async () => {
    vi.stubGlobal('fetch', vi.fn(async (input) => {
      const url = String(input)
      if (url.includes('/rest/v1/rpc/get_session_context')) {
        return json({
          employee_id: employeeId,
          has_mfa: false,
          mfa_required: true,
          permissions: ['apps.sygilant.access'],
          role: 'guard',
          username: 'jordan',
        })
      }
      if (url.includes('/auth/v1/user')) return json({ id: authUserId })
      return json({ error: 'unhandled' }, 500)
    }))

    const response = await handleSygilantSharedIdentityRequest(
      launchRequest('https://app.sygilant.us', 'aal1'),
      environment,
      apiRequestId,
    )

    expect(response?.status).toBe(403)
    await expect(response?.json()).resolves.toMatchObject({ error: 'sygilant_launch_mfa_required' })
  })

  it.each([
    { assuranceLevel: 'security_key', header: 'x-sygshift-security-key' },
    { assuranceLevel: 'trusted_device', header: 'x-sygshift-trusted-device' },
    { assuranceLevel: 'external_mfa', header: null },
  ] as const)('preserves the verified $assuranceLevel assurance', async ({ assuranceLevel, header }) => {
    vi.stubGlobal('fetch', vi.fn(async (input, init = {}) => {
      const url = String(input)
      const body = typeof init.body === 'string' ? JSON.parse(init.body) as Record<string, unknown> : {}
      if (url.includes('/rest/v1/rpc/get_session_context')) {
        return json({ employee_id: employeeId, has_mfa: true, mfa_required: true, permissions: ['apps.sygilant.access'], role: 'admin', username: 'jordan' })
      }
      if (url.includes('/auth/v1/user')) return json({ id: authUserId })
      if (url.includes('/rest/v1/rpc/service_issue_sygilant_shared_launch')) {
        return json({ requestId: (body.target_payload as Record<string, unknown>).requestId })
      }
      return json({ error: 'unhandled' }, 500)
    }))
    const request = launchRequest('https://app.sygilant.us', 'aal1')
    if (header) request.headers.set(header, 'verified-session-token')

    const response = await handleSygilantSharedIdentityRequest(request, environment, apiRequestId)

    expect(response?.status).toBe(201)
    const responseBody = await response?.json() as { launch: { assertion: string } }
    expect(decodeAssertion(responseBody.launch.assertion)).toMatchObject({ assuranceLevel })
  })

  it('forwards a fallback trusted-device proof during Sygilant launch revalidation', async () => {
    vi.stubGlobal('fetch', vi.fn(async (input, init = {}) => {
      const url = String(input)
      const body = typeof init.body === 'string' ? JSON.parse(init.body) as Record<string, unknown> : {}
      if (url.includes('/rest/v1/rpc/get_session_context')) {
        const headers = new Headers(init.headers)
        expect(headers.get('x-sygshift-trusted-device')).toBe('stale-browser-proof')
        expect(headers.get('x-sygshift-trusted-device-fallback')).toBe('valid-cookie-proof')
        return json({ employee_id: employeeId, has_mfa: true, mfa_required: true, permissions: ['apps.sygilant.access'], role: 'admin', username: 'jordan' })
      }
      if (url.includes('/auth/v1/user')) return json({ id: authUserId })
      if (url.includes('/rest/v1/rpc/service_issue_sygilant_shared_launch')) {
        return json({ requestId: (body.target_payload as Record<string, unknown>).requestId })
      }
      return json({ error: 'unhandled' }, 500)
    }))
    const request = launchRequest('https://app.sygilant.us', 'aal1')
    request.headers.set('x-sygshift-trusted-device', 'stale-browser-proof')
    request.headers.set('x-sygshift-trusted-device-fallback', 'valid-cookie-proof')

    const response = await handleSygilantSharedIdentityRequest(request, environment, apiRequestId)

    expect(response?.status).toBe(201)
    const responseBody = await response?.json() as { launch: { assertion: string } }
    expect(decodeAssertion(responseBody.launch.assertion)).toMatchObject({ assuranceLevel: 'trusted_device' })
  })

  it('preserves platform-return MFA when revalidating the SygShift session', async () => {
    const sharedIdentityToken = 'platform-shared-identity-proof'
    vi.stubGlobal('fetch', vi.fn(async (input, init = {}) => {
      const url = String(input)
      const body = typeof init.body === 'string' ? JSON.parse(init.body) as Record<string, unknown> : {}
      if (url.includes('/rest/v1/rpc/get_session_context')) {
        const headers = new Headers(init.headers)
        expect(headers.get('x-sygshift-shared-identity')).toBe(sharedIdentityToken)
        return json({ employee_id: employeeId, has_mfa: true, mfa_required: true, permissions: ['apps.sygilant.access'], role: 'admin', username: 'jordan' })
      }
      if (url.includes('/auth/v1/user')) return json({ id: authUserId })
      if (url.includes('/rest/v1/rpc/service_issue_sygilant_shared_launch')) {
        return json({ requestId: (body.target_payload as Record<string, unknown>).requestId })
      }
      return json({ error: 'unhandled' }, 500)
    }))
    const request = launchRequest('https://app.sygilant.us', 'aal1')
    request.headers.set('x-sygshift-shared-identity', sharedIdentityToken)

    const response = await handleSygilantSharedIdentityRequest(request, environment, apiRequestId)

    expect(response?.status).toBe(201)
    const responseBody = await response?.json() as { launch: { assertion: string } }
    expect(decodeAssertion(responseBody.launch.assertion)).toMatchObject({ assuranceLevel: 'external_mfa' })
  })

  it.each(['revoked', 'expired', 'mismatched'])(
    'does not issue an assertion when the source auth session is %s',
    async (sourceSessionState) => {
      vi.stubGlobal('fetch', vi.fn(async (input) => {
        const url = String(input)
        if (url.includes('/rest/v1/rpc/get_session_context')) {
          return json({ employee_id: employeeId, has_mfa: true, permissions: ['apps.sygilant.access'], role: 'admin', username: 'jordan' })
        }
        if (url.includes('/auth/v1/user')) return json({ id: authUserId })
        if (url.includes('/rest/v1/rpc/service_issue_sygilant_shared_launch')) {
          return json({ message: `Source auth session is ${sourceSessionState}.` }, 403)
        }
        return json({ error: 'unhandled' }, 500)
      }))

      const response = await handleSygilantSharedIdentityRequest(launchRequest(), environment, apiRequestId)
      expect(response?.status).toBe(502)
      await expect(response?.json()).resolves.toMatchObject({ error: 'shared_identity_upstream_rejected' })
    },
  )

  it.each([
    '/dashboard',
    '/dispatch?call=4896f7c0-7143-48f9-9978-d1f6a342186f',
    '/daily-activity-reports?report=eacdc293-e7ff-4d14-8f8e-38340e26a2c5',
    '/incident-reports?report=eacdc293-e7ff-4d14-8f8e-38340e26a2c5',
    '/fire-watch',
    '/vehicle-inspections?report=eacdc293-e7ff-4d14-8f8e-38340e26a2c5',
  ] as const)('revalidates and atomically consumes an issued assertion for %s', async (destination) => {
    let issuedPayload: Record<string, unknown> | null = null
    vi.stubGlobal('fetch', vi.fn(async (input, init = {}) => {
      const url = String(input)
      const body = typeof init.body === 'string' ? JSON.parse(init.body) as Record<string, unknown> : {}
      if (url.includes('/rest/v1/rpc/get_session_context')) {
        return json({ employee_id: employeeId, has_mfa: true, permissions: ['apps.sygilant.access'], role: 'admin', username: 'jordan' })
      }
      if (url.includes('/auth/v1/user')) return json({ id: authUserId })
      if (url.includes('/rest/v1/rpc/service_issue_sygilant_shared_launch')) {
        issuedPayload = body.target_payload as Record<string, unknown>
        return json({ requestId: issuedPayload.requestId })
      }
      if (url.includes('/rest/v1/rpc/service_consume_sygilant_shared_launch')) {
        const consumed = body.target_payload as Record<string, unknown>
        return json({
          assuranceLevel: consumed.assuranceLevel,
          authUserId: consumed.externalSubjectId,
          destination: consumed.destination,
          employeeId: consumed.externalEmployeeId,
          expiresAt: consumed.expiresAt,
          requestId: consumed.requestId,
          roleId: consumed.roleId,
          username: consumed.externalUsername,
        })
      }
      return json({ error: 'unhandled' }, 500)
    }))

    const issued = await handleSygilantSharedIdentityRequest(
      launchRequest('https://app.sygilant.us', 'aal2', destination),
      environment,
      apiRequestId,
    )
    if (!issued) throw new Error('The Sygilant launch route was not handled.')
    const assertion = ((await issued.json()) as { launch: { assertion: string } }).launch.assertion
    expect(issuedPayload).not.toBeNull()

    const introspected = await handleSygilantSharedIdentityRequest(new Request(
      'https://app.sygilant.us/api/v1/apps/sygilant/introspect',
      {
        body: JSON.stringify({ assertion }),
        headers: {
          authorization: `Bearer ${environment.SYGILANT_SHARED_IDENTITY_CONSUMER_SECRET}`,
          'content-type': 'application/json',
        },
        method: 'POST',
      },
    ), environment, apiRequestId)
    expect(introspected?.status).toBe(200)
    await expect(introspected?.json()).resolves.toMatchObject({
      identity: {
        applicationId: 'sygilant',
        destination,
        externalEmployeeId: employeeId,
        externalSubjectId: authUserId,
        externalUsername: 'jordan',
      },
    })
  })

  it('accepts a fresh assertion once and rejects its replay without logging identity or assertion material', async () => {
    let consumeCount = 0
    const infoLog = vi.spyOn(console, 'info').mockImplementation(() => undefined)
    const warnLog = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    const errorLog = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    vi.stubGlobal('fetch', vi.fn(async (input, init = {}) => {
      const url = String(input)
      const body = typeof init.body === 'string' ? JSON.parse(init.body) as Record<string, unknown> : {}
      if (url.includes('/rest/v1/rpc/get_session_context')) {
        return json({ employee_id: employeeId, has_mfa: true, permissions: ['apps.sygilant.access'], role: 'admin', username: 'jordan' })
      }
      if (url.includes('/auth/v1/user')) return json({ id: authUserId })
      if (url.includes('/rest/v1/rpc/service_issue_sygilant_shared_launch')) {
        const issued = body.target_payload as Record<string, unknown>
        return json({ requestId: issued.requestId })
      }
      if (url.includes('/rest/v1/rpc/service_consume_sygilant_shared_launch')) {
        consumeCount += 1
        if (consumeCount > 1) {
          return json({ message: 'The Sygilant launch assertion is invalid, expired, or already used.' }, 403)
        }
        const consumed = body.target_payload as Record<string, unknown>
        return json({
          assuranceLevel: consumed.assuranceLevel,
          authUserId: consumed.externalSubjectId,
          destination: consumed.destination,
          employeeId: consumed.externalEmployeeId,
          expiresAt: consumed.expiresAt,
          requestId: consumed.requestId,
          roleId: consumed.roleId,
          username: consumed.externalUsername,
        })
      }
      return json({ error: 'unhandled' }, 500)
    }))

    try {
      const issued = await handleSygilantSharedIdentityRequest(launchRequest(), environment, apiRequestId)
      if (!issued) throw new Error('The Sygilant launch route was not handled.')
      const assertion = ((await issued.json()) as { launch: { assertion: string } }).launch.assertion
      const assertionRequestId = String(decodeAssertion(assertion).requestId)

      const fresh = await handleSygilantSharedIdentityRequest(introspectionRequest(assertion), environment, apiRequestId)
      const replay = await handleSygilantSharedIdentityRequest(introspectionRequest(assertion), environment, apiRequestId)

      expect(fresh?.status).toBe(200)
      expect(replay?.status).toBe(502)
      await expect(replay?.json()).resolves.toMatchObject({ error: 'shared_identity_upstream_rejected' })
      expect(consumeCount).toBe(2)

      const issueEntry = infoLog.mock.calls
        .map(([entry]) => JSON.parse(String(entry)) as Record<string, unknown>)
        .find((entry) => entry.event === 'sygilant_shared_identity_assertion_issued')
      const consumeEntry = infoLog.mock.calls
        .map(([entry]) => JSON.parse(String(entry)) as Record<string, unknown>)
        .find((entry) => entry.event === 'sygilant_shared_identity_assertion_consumed')
      const rejectionEntry = warnLog.mock.calls
        .map(([entry]) => JSON.parse(String(entry)) as Record<string, unknown>)
        .find((entry) => entry.event === 'sygilant_shared_identity_consume_rejected')

      expect(issueEntry).toMatchObject({ assertionRequestId, requestId: apiRequestId })
      expect(consumeEntry).toMatchObject({ assertionRequestId, requestId: apiRequestId })
      expect(rejectionEntry).toMatchObject({
        assertionRequestId,
        code: 'shared_identity_upstream_rejected',
        requestId: apiRequestId,
        status: 502,
      })

      for (const entry of [...infoLog.mock.calls, ...warnLog.mock.calls].map(([value]) => String(value))) {
        expect(entry).not.toContain(assertion)
        expect(entry).not.toContain(authUserId)
        expect(entry).not.toContain(employeeId)
        expect(entry).not.toContain('jordan')
      }
    } finally {
      infoLog.mockRestore()
      warnLog.mockRestore()
      errorLog.mockRestore()
    }
  })

  it.each(['revoked', 'expired', 'mismatched'])(
    'does not consume an assertion when its source auth session is %s',
    async (sourceSessionState) => {
      let issuedPayload: Record<string, unknown> | null = null
      vi.stubGlobal('fetch', vi.fn(async (input, init = {}) => {
        const url = String(input)
        const body = typeof init.body === 'string' ? JSON.parse(init.body) as Record<string, unknown> : {}
        if (url.includes('/rest/v1/rpc/get_session_context')) {
          return json({ employee_id: employeeId, has_mfa: true, permissions: ['apps.sygilant.access'], role: 'admin', username: 'jordan' })
        }
        if (url.includes('/auth/v1/user')) return json({ id: authUserId })
        if (url.includes('/rest/v1/rpc/service_issue_sygilant_shared_launch')) {
          issuedPayload = body.target_payload as Record<string, unknown>
          return json({ requestId: issuedPayload.requestId })
        }
        if (url.includes('/rest/v1/rpc/service_consume_sygilant_shared_launch')) {
          return json({ message: `Source auth session is ${sourceSessionState}.` }, 403)
        }
        return json({ error: 'unhandled' }, 500)
      }))

      const issued = await handleSygilantSharedIdentityRequest(launchRequest(), environment, apiRequestId)
      if (!issued) throw new Error('The Sygilant launch route was not handled.')
      const assertion = ((await issued.json()) as { launch: { assertion: string } }).launch.assertion
      const introspected = await handleSygilantSharedIdentityRequest(introspectionRequest(assertion), environment, apiRequestId)

      expect(introspected?.status).toBe(502)
      await expect(introspected?.json()).resolves.toMatchObject({ error: 'shared_identity_upstream_rejected' })
    },
  )
})

function launchRequest(
  origin = 'https://app.sygilant.us',
  aal: 'aal1' | 'aal2' = 'aal2',
  destination?: string,
) {
  return new Request('https://app.sygilant.us/api/v1/apps/sygilant/launch', {
    ...(destination ? { body: JSON.stringify({ destination }) } : {}),
    headers: {
      authorization: `Bearer ${accessToken(aal)}`,
      ...(destination ? { 'content-type': 'application/json' } : {}),
      origin,
    },
    method: 'POST',
  })
}

function accessToken(aal: 'aal1' | 'aal2' = 'aal2') {
  const claims = btoa(JSON.stringify({
    aal,
    exp: Math.floor(Date.now() / 1000) + 3600,
    session_id: authSessionId,
    sub: authUserId,
  })).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '')
  return `header.${claims}.signature`
}

function introspectionRequest(assertion: string) {
  return new Request('https://app.sygilant.us/api/v1/apps/sygilant/introspect', {
    body: JSON.stringify({ assertion }),
    headers: {
      authorization: `Bearer ${environment.SYGILANT_SHARED_IDENTITY_CONSUMER_SECRET}`,
      'content-type': 'application/json',
    },
    method: 'POST',
  })
}

function decodeAssertion(assertion: string) {
  const encoded = assertion.split('.')[1] ?? ''
  const normalized = encoded.replaceAll('-', '+').replaceAll('_', '/').padEnd(Math.ceil(encoded.length / 4) * 4, '=')
  return JSON.parse(atob(normalized)) as Record<string, unknown>
}

function json(payload: unknown, status = 200) {
  const body = payload && typeof payload === 'object' && !Array.isArray(payload) && 'employee_id' in payload
    ? { ...activeEmergencySession, ...payload }
    : payload
  return Response.json(body, { status })
}
