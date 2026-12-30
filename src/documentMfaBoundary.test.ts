import { afterEach, describe, expect, it, vi } from 'vitest'
import worker from '../worker'
import { responseRequiresIdentityVerification } from './lib/identityVerificationCoordinator'

const actorId = '10000000-0000-4000-8000-000000000001'
const sessionId = '10000000-0000-4000-8000-000000000002'
function environment(values: Record<string, unknown>) {
  return { ASSETS: { fetch: vi.fn() }, ...values }
}
const env = environment({
  SUPABASE_URL: 'https://example.supabase.co',
  SUPABASE_PUBLISHABLE_KEY: 'test-publishable',
  SUPABASE_SERVICE_ROLE_KEY: 'test-service',
  SYGSHIFT_DOCUMENT_PIPELINE_ENABLED: 'true' as const,
})
function request(endpoint: string, key: string | null = 'test-key', recentTotp = false) {
  const claims = { session_id: sessionId, aal: recentTotp ? 'aal2' : 'aal1',
    amr: recentTotp ? [{ method: 'totp', timestamp: Math.floor(Date.now() / 1000) }] : [] }
  const headers = new Headers({ authorization: `Bearer test.${btoa(JSON.stringify(claims))}.test` })
  if (key) headers.set('x-sygshift-security-key', key)
  return new Request(`https://app.sygshift.example/api/v1/hr/documents/${endpoint}`, { headers })
}
function installTransport(
  verification: () => Response,
  permitted = true,
  workspace: Record<string, unknown> = { summary: { documents: 537 } },
  availableWorkspaceVersion: 'v1' | 'v2' | 'v3' = 'v3',
) {
  const fetchMock = vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
    if (String(url).endsWith('/get_session_context_emergency')) return Response.json({
      accessGeneration: 1, active: true, authSessionActive: true, must_change_password: false,
      employee_id: actorId, emergencyAccessEnforced: true, emergencyAccessState: 'active', has_mfa: true, role: 'admin',
      permissions: permitted ? ['documents.workspace.view', 'hr.documents.view'] : [],
    })
    if (String(url).endsWith('/service_verify_security_key_document_mfa')) return verification()
    if (String(url).endsWith('/service_verify_recent_hr_mfa')) {
      const body = JSON.parse(String(init?.body ?? '{}')) as { target_method?: string, target_verified_at?: string }
      return body.target_method === 'authenticator' && body.target_verified_at
        ? Response.json({ method: 'authenticator', verifiedAt: body.target_verified_at })
        : verification()
    }
    if (String(url).endsWith('/service_get_document_studio_workspace')) return Response.json(workspace)
    if (String(url).endsWith('/service_get_signature_policy_options')) return Response.json([{ id: '10000000-0000-4000-8000-000000000099', active: true }])
    if (String(url).endsWith('/service_get_hr_document_workspace_v3')) return availableWorkspaceVersion === 'v3'
      ? Response.json({ documents: [], pagination: { totalCount: 537 } })
      : Response.json({ code: 'PGRST202', message: 'Function is not available.' }, { status: 404 })
    if (String(url).endsWith('/service_get_hr_document_workspace_v2')) return availableWorkspaceVersion === 'v2'
      ? Response.json({ documents: [], pagination: { totalCount: 537 } })
      : Response.json({ code: 'PGRST202', message: 'Function is not available.' }, { status: 404 })
    if (String(url).endsWith('/service_get_hr_document_workspace')) return Response.json({ documents: [], pagination: { totalCount: 537 } })
    throw new Error('Unexpected request')
  })
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}
afterEach(() => vi.unstubAllGlobals())

describe('employee signature receipts', () => {
  it.each([true, undefined])('refuses a restricted or incomplete emergency session before self documents (%s)', async mustChange => {
    const calls = vi.fn(async () => Response.json({
      accessGeneration: 1, active: true, authSessionActive: true, employee_id: actorId,
      emergencyAccessEnforced: true, emergencyAccessState: 'active', must_change_password: mustChange,
      permissions: ['actions.self.view', 'documents.signatures.sign_own'],
    }))
    vi.stubGlobal('fetch', calls)
    for (const route of ['mine','signatures/mine','signatures/count','access/' + 'a'.repeat(45)]) {
      const result = await worker.fetch(request(route, null, true), env)
      expect(result.status).toBe(403)
      expect(await result.json()).toMatchObject({ error: 'password_change_required' })
    }
    expect(calls).toHaveBeenCalledTimes(4)
  })

  const recipientId = '20000000-0000-4000-8000-000000000001'
  const envelopeId = '20000000-0000-4000-8000-000000000002'
  const eventId = '20000000-0000-4000-8000-000000000003'
  const receipt = { recipientId, envelopeId, eventId, status: 'waiting', finalizationRequired: false }
  const appearanceDataUrl = 'data:image/png;base64,' + btoa('\x89PNG' + 'a'.repeat(50))
  const post = (path: string, body: object) => worker.fetch(new Request(request('signatures/' + path, null, true), {
    method: 'POST', body: JSON.stringify(body),
  }), env)
  const sign = () => post(recipientId + '/actions', { action: 'sign', signatureMethod: 'typed', appearanceDataUrl })

  function transport(reply: () => Response, certificate?: Uint8Array<ArrayBuffer>, blocked = false) {
    const upstream = installTransport(() => Response.json(null), false)
    const calls = vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
      const path = String(url)
      if (path.endsWith('/service_has_required_action_checkpoint')) return Response.json(blocked)
      if (path.endsWith('/service_record_signature_action')) return reply()
      if (path.endsWith('/service_get_signature_audit_certificate_access')) return reply()
      if (path.includes('/storage/v1/object/')) return new Response(certificate ?? null)
      return upstream(url, init)
    })
    vi.stubGlobal('fetch', calls)
    return (method: string) => calls.mock.calls
      .filter(([url, init]) => String(url).includes('/storage/v1/object/') && init?.method === method)
      .map(([url]) => String(url))
  }

  it.each(['lost response', 'gateway error', 'invalid receipt', 'finalization failed'])('preserves the appearance after %s', async failure => {
    const uploads = transport(() => {
      if (failure === 'lost response') throw new TypeError('disconnected')
      if (failure === 'gateway error') return Response.json({}, { status: 503 })
      if (failure === 'invalid receipt') return Response.json({ ...receipt, recipientId: actorId })
      return Response.json({ ...receipt, status: 'finalizing', finalizationRequired: true })
    })
    expect((await sign()).ok).toBe(false)
    expect(uploads('POST')).toHaveLength(1)
    expect(uploads('DELETE')).toEqual([])
  })

  it('removes only the newly uploaded copies on concurrent already-recorded receipts', async () => {
    let first = true
    const uploads = transport(() => {
      if (!first) return Response.json({ recipientId, envelopeId, idempotent: true, status: 'waiting', finalizationRequired: false })
      first = false
      return Response.json(receipt)
    })
    const results = await Promise.all(Array.from({ length: 20 }, sign))
    expect(results.map(result => result.status)).toEqual(Array(20).fill(200))
    expect(uploads('POST')).toHaveLength(20)
    expect(new Set(uploads('DELETE')).size).toBe(19)
    expect(uploads('POST').filter(url => !uploads('DELETE').includes(url))).toHaveLength(1)
  })

  it('removes the unreferenced appearance after a definitive database refusal', async () => {
    const uploads = transport(() => Response.json({ code: '42501', message: 'Denied' }, { status: 403 }))
    expect((await sign()).ok).toBe(false)
    expect(uploads('DELETE')).toHaveLength(1)
    expect(uploads('DELETE')).toEqual(uploads('POST'))
  })

  it('keeps certificates gated until the mandatory checkpoint clears', async () => {
    const reply = vi.fn()
    transport(reply, undefined, true)
    const result = await post(envelopeId + '/certificate', { reason: 'Employee review' })
    expect(await result.json()).toMatchObject({ error: 'required_actions_checkpoint' })
    expect(reply).not.toHaveBeenCalled()
  })

  it.each([true, false])('returns only the authorized certificate with a matching digest (%s)', async valid => {
    const bytes = new TextEncoder().encode('%PDF-1.7 synthetic certificate')
    const digest = await crypto.subtle.digest('SHA-256', bytes)
    const checksum = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('')
    transport(() => Response.json({ bucket: 'test', objectKey: 'test', filename: 'test.pdf', checksum }), valid ? bytes : bytes.slice(1))
    const response = await post(envelopeId + '/certificate', { reason: 'Employee review' })
    expect(response.status).toBe(valid ? 200 : 502)
    if (valid) {
      expect(response.headers.get('cache-control')).toContain('no-store')
      expect(await response.text()).toBe('%PDF-1.7 synthetic certificate')
    } else expect(await response.text()).not.toContain('synthetic certificate')
  })
})

describe.each(['studio', 'workspace'])('Document %s verification boundary', (endpoint) => {
  it('turns a stale FIDO denial into the existing verification popup trigger, without reading documents', async () => {
    const fetchMock = installTransport(() => Response.json(null))
    const response = await worker.fetch(request(endpoint), env)
    expect(response.status).toBe(403)
    expect(await responseRequiresIdentityVerification(response)).toBe(true)
    expect(await response.json()).toMatchObject({ error: 'recent_hr_mfa_required' })
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })
  it('accepts fresh FIDO evidence and resumes the authorized read', async () => {
    installTransport(() => Response.json({ method: 'security_key', verifiedAt: new Date().toISOString() }))
    const response = await worker.fetch(request(endpoint), env)
    expect(response.status).toBe(200)
    expect(JSON.stringify(await response.json())).toContain('537')
  })
  if (endpoint === 'studio') it('loads active signing-policy choices for an authorized requester', async () => {
    const fetchMock = installTransport(
      () => Response.json({ method: 'security_key', verifiedAt: new Date().toISOString() }),
      true,
      { permissions: { canRequestSignatures: true }, policies: [] },
    )
    const response = await worker.fetch(request(endpoint), env)
    expect(response.status).toBe(200)
    expect(await response.json()).toMatchObject({ policies: [{ active: true }] })
    expect(fetchMock).toHaveBeenCalledTimes(4)
  })
  it('accepts recent authenticator evidence without requiring FIDO', async () => {
    const fetchMock = installTransport(() => { throw new Error('FIDO should not be called') })
    expect((await worker.fetch(request(endpoint, null, true), env)).status).toBe(200)
    expect(fetchMock).toHaveBeenCalledTimes(3)
  })
  if (endpoint === 'workspace') it.each(['v2', 'v1'] as const)('keeps the document workspace available during a safe v3 database rollout through %s', async (availableVersion) => {
    const fetchMock = installTransport(
      () => Response.json({ method: 'security_key', verifiedAt: new Date().toISOString() }),
      true,
      undefined,
      availableVersion,
    )
    const response = await worker.fetch(request(endpoint), env)
    expect(response.status).toBe(200)
    expect(fetchMock.mock.calls.some(([url]) => String(url).endsWith(`/service_get_hr_document_workspace${availableVersion === 'v2' ? '_v2' : ''}`))).toBe(true)
  })
  it('requests verification when no recent factor is supplied', async () => {
    const fetchMock = installTransport(() => Response.json(null))
    const response = await worker.fetch(request(endpoint, null), env)
    expect(await responseRequiresIdentityVerification(response)).toBe(true)
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })
  it.each([
    [503, 'unavailable', 'Database unavailable'],
    [403, '42501', 'Service role required.'],
  ])('does not disguise infrastructure/configuration failures as MFA (%s)', async (status, code, message) => {
    installTransport(() => Response.json({ code, message }, { status }))
    const response = await worker.fetch(request(endpoint), env)
    expect(response.status).toBe(500)
    expect(await responseRequiresIdentityVerification(response)).toBe(false)
    expect(await response.text()).not.toContain(message)
  })
  it('does not turn missing permissions into a verification opportunity', async () => {
    const fetchMock = installTransport(() => { throw new Error('Not authorized') }, false)
    const response = await worker.fetch(request(endpoint), env)
    expect(response.status).toBe(403)
    expect(await responseRequiresIdentityVerification(response)).toBe(false)
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })
  it('denies unauthenticated requests', async () => {
    expect((await worker.fetch(new Request(`https://app.sygshift.example/api/v1/hr/documents/${endpoint}`), env)).status).toBe(401)
  })
})
