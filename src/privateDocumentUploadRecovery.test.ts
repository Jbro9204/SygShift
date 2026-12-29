/// <reference types="node" />

import { createHash } from 'node:crypto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import worker from '../worker'

const id = (n: number) => '10000000-0000-4000-8000-' + String(n).padStart(12, '0')
const bytes = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 0])
function environment(values: Record<string, unknown>) {
  return { ASSETS: { fetch: vi.fn() }, ...values }
}
const env = environment({
  SUPABASE_URL: 'https://fixture.invalid',
  SUPABASE_PUBLISHABLE_KEY: 'test-key',
  SUPABASE_SERVICE_ROLE_KEY: 'test-service',
})

// Node does not expose the Worker runtime's streaming digest API.
class FixtureDigest extends WritableStream<Uint8Array> {
  readonly digest: Promise<ArrayBuffer>
  bytesWritten = 0
  constructor() {
    const hash = createHash('sha256')
    let finish!: (value: ArrayBuffer) => void
    const digest = new Promise<ArrayBuffer>(resolve => { finish = resolve })
    super({
      write: chunk => { this.bytesWritten += chunk.byteLength; hash.update(chunk) },
      close: () => finish(new Uint8Array(hash.digest()).buffer),
    })
    this.digest = digest
  }
}
beforeEach(() => {
  Object.defineProperty(crypto, 'DigestStream', { configurable: true, value: FixtureDigest })
})
afterEach(() => {
  Reflect.deleteProperty(crypto, 'DigestStream')
  vi.unstubAllGlobals()
})

describe.each(['submissions', 'credentials', 'clients', 'legacy clients'])('%s upload recovery', route => {
  const personal = route === 'submissions'
  const client = route.endsWith('clients')
  const v2 = route === 'clients'
  const bucket = client ? 'client-documents' : 'credential-documents'
  const prepare = client ? 'service_prepare_client_document_upload'
    : personal ? 'service_prepare_licensing_submission_document_upload' : 'service_prepare_licensing_document_upload'
  const complete = client ? 'service_complete_client_document_upload' : 'service_complete_licensing_document_upload'
  const timeField = client ? 'storedAt' : 'uploadedAt'
  const objectKey = (client ? '' : personal ? id(1) + '/submissions/' : id(5) + '/') + id(2) + '/' + id(4) + '.png'
  const v2Receipt = { documentId: id(4), state: 'stored', uploadRequestId: id(3), clientId: id(2) }
  function upload(extra: Record<string, unknown> = {}, body = bytes) {
    const claims = { session_id: id(7), aal: 'aal2', amr: [{ method: 'totp', timestamp: Math.floor(Date.now() / 1000) }] }
    const headers = new Headers({ authorization: 'Bearer test.' + btoa(JSON.stringify(claims)) + '.test', 'content-type': 'image/png' })
    headers.set(client ? 'x-sygshift-client-document-metadata'
      : personal ? 'x-sygshift-licensing-submission-document-metadata' : 'x-sygshift-licensing-document-metadata',
      Buffer.from(JSON.stringify({
        ...client ? {
          clientId: id(2), category: 'post_order', title: 'Gate', accessClassification: 'restricted',
          portalState: 'internal_only', receiptVersion: v2 ? 2 : undefined,
        } : { [personal ? 'submissionId' : 'credentialId']: id(2) },
        idempotencyKey: id(3), declaredMimeType: 'image/png', originalFilename: 'test.png',
        ...extra,
      })).toString('base64url'))
    const path = client ? 'clients' : 'licensing/' + route
    return worker.fetch(new Request('https://app.sygshift.example/api/v1/' + path + '/' + id(2) + '/documents',
      { method: 'PUT', headers, body }), env)
  }

  function fixture() {
    const f = {
      state: 'pending', data: null as Uint8Array<ArrayBuffer> | null, objectKey, actor: id(1), bucket,
      writes: 0, commits: 0, reads: 0, failure: '', prepares: [] as Record<string, unknown>[],
      unexpected: [] as string[], upserts: [] as (string | null)[],
    }
    vi.stubGlobal('fetch', async (url: RequestInfo | URL, init?: RequestInit) => {
      const name = String(url).split('/').at(-1)
      if (name === 'get_session_context_emergency') return Response.json({
        accessGeneration: 1, active: true, authSessionActive: true, employee_id: f.actor,
        emergencyAccessEnforced: true, emergencyAccessState: 'active', has_mfa: true, role: personal ? 'employee' : 'admin',
        permissions: personal ? [] : [client ? 'clients.documents.manage' : 'licensing.manage'],
      })
      if (name === 'service_has_required_action_checkpoint') return Response.json(false)
      if (name === 'get_maintenance_status') return Response.json({ active: [] })
      if (name === prepare) {
        f.prepares.push(JSON.parse(String(init?.body)))
        if (f.failure === 'conflict' || (f.failure === 'insert race' && f.prepares.length === 1)) {
          return Response.json({ code: '23505', message: 'Duplicate upload request.' }, { status: 409 })
        }
        return Response.json({ documentId: id(4), bucket: f.bucket, objectKey: f.objectKey, state: f.state })
      }
      if (name === complete) {
        if (f.failure === 'before commit') throw new TypeError('interrupted')
        if (f.failure === 'denied') return Response.json({ code: '42501' }, { status: 403 })
        if (client && (f.state === 'stored' || f.failure === 'concurrent commit')) {
          f.state = 'stored'
          return Response.json({ code: 'P0002', message: 'Pending client document was not found.' }, { status: 404 })
        }
        if (f.state !== 'stored') f.commits++
        f.state = 'stored'
        if (f.failure === 'after commit') throw new TypeError('lost reply')
        if (f.failure === 'different record') {
          f.objectKey = objectKey.replace(id(2), id(8))
          return Response.json({ documentId: id(8), state: 'stored', [timeField]: new Date().toISOString() })
        }
        return Response.json({ documentId: id(4), state: 'stored', [timeField]: new Date().toISOString() })
      }
      if (String(url).endsWith('/storage/v1/object/' + bucket + '/' + objectKey)) {
        if (init?.method === 'POST') {
          f.upserts.push(new Headers(init.headers).get('x-upsert'))
          if (f.data) return new Response(null, { status: 409 })
          if (f.failure === 'before write') throw new TypeError('interrupted')
          f.writes++
          f.data = new Uint8Array(init.body as ArrayBuffer)
          if (f.failure === 'after write') throw new TypeError('lost reply')
          return Response.json({})
        }
        if ((init?.method ?? 'GET') === 'GET') {
          f.reads++
          return f.data ? new Response(f.data, { headers: { 'content-length': String(f.data.byteLength) } })
            : new Response(null, { status: 404 })
        }
      }
      f.unexpected.push((init?.method ?? 'GET') + ' ' + String(url))
      throw new Error('Unexpected request')
    })
    return f
  }

  it('reconciles a lost storage reply only after reading the exact object', async () => {
    const f = fixture()
    f.failure = 'after write'
    const response = await upload()
    expect(response.status).toBe(201)
    expect(await response.json()).toEqual(v2 ? v2Receipt
      : { documentId: id(4), state: 'stored', requestId: expect.any(String), [timeField]: expect.any(String) })
    expect(f).toMatchObject({ reads: 1, writes: 1, commits: 1, data: bytes, unexpected: [], upserts: ['false'] })
  })

  it('rechecks a lost commit response with the original key, then verifies stored replays', async () => {
    const f = fixture()
    f.failure = 'after commit'
    const response = await upload()
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual(v2 ? v2Receipt : { documentId: id(4), state: 'stored', requestId: expect.any(String) })
    expect(f.prepares).toHaveLength(2)
    expect(f.prepares[0]).toMatchObject({
      target_upload_request_id: v2 ? expect.stringMatching(/^[a-f0-9]{8}-[a-f0-9]{4}-8[a-f0-9]{3}-8[a-f0-9]{3}-[a-f0-9]{12}$/) : id(3),
      target_actor_id: id(1),
    })
    expect(f.prepares[1]).toEqual(f.prepares[0])
    const replay = await upload()
    expect(replay.status).toBe(200)
    if (v2) expect(await replay.json()).toEqual(v2Receipt)
    expect(f.prepares[2].target_upload_request_id).toBe(f.prepares[0].target_upload_request_id)
    expect(f).toMatchObject({ reads: 3, writes: 1, commits: 1, data: bytes, unexpected: [], upserts: ['false'] })
  })

  it.each(['before write', 'before commit'])('keeps the key retryable following interruption %s', async failure => {
    const f = fixture()
    f.failure = failure
    expect((await upload()).status).toBe(502)
    expect(f).toMatchObject({ state: 'pending', commits: 0, unexpected: [] })
    f.failure = ''
    expect((await upload()).status).toBe(201)
    expect(f).toMatchObject({ writes: 1, commits: 1, data: bytes, unexpected: [], upserts: ['false', 'false'] })
  })

  it.each(['missing', 'short', 'wrong digest'])('rejects a stored replay with %s bytes', async problem => {
    const f = fixture()
    f.state = 'stored'
    f.data = problem === 'missing' ? null : problem === 'short' ? bytes.slice(1) : bytes.slice().reverse()
    expect((await upload()).status).toBe(502)
    expect(f).toMatchObject({ reads: 1, commits: 0, unexpected: [], upserts: [] })
  })

  it('rejects a conflicting pending upload without overwriting or completing it', async () => {
    const f = fixture()
    f.data = bytes.slice().reverse()
    expect((await upload()).status).toBe(502)
    expect(f).toMatchObject({ state: 'pending', reads: 1, writes: 0, commits: 0, unexpected: [], upserts: ['false'] })
  })

  it('rejects a mismatched completion receipt and changed reconciliation target', async () => {
    const f = fixture()
    f.failure = 'different record'
    expect((await upload()).status).toBe(502)
    expect(f.prepares).toHaveLength(2)
    expect(f).toMatchObject({ reads: 1, writes: 1, data: bytes, unexpected: [] })
  })

  it('does not touch storage when prepare returns a different target', async () => {
    const f = fixture()
    f.objectKey = objectKey.replace(id(2), id(8))
    expect((await upload()).status).toBe(502)
    expect(f).toMatchObject({ reads: 0, commits: 0, unexpected: [], upserts: [] })
  })

  it('rejects a different private bucket before storage access', async () => {
    const f = fixture()
    f.bucket = client ? 'credential-documents' : 'client-documents'
    expect((await upload()).status).toBe(502)
    expect(f).toMatchObject({ reads: 0, commits: 0, unexpected: [], upserts: [] })
  })

  it('leaves a terminal failure unchanged', async () => {
    const f = fixture()
    f.state = 'failed'
    const response = await upload()
    expect(response.status).toBe(409)
    expect(await response.json()).toMatchObject({ error: client ? 'client_document_upload_unavailable' : 'licensing_document_upload_unavailable' })
    expect(f).toMatchObject({ reads: 0, commits: 0, unexpected: [], upserts: [] })
  })

  it('rechecks a prepare insert race once with the exact same key and input', async () => {
    const f = fixture()
    f.failure = 'insert race'
    expect((await upload()).status).toBe(201)
    expect(f.prepares).toHaveLength(2)
    expect(f.prepares[1]).toEqual(f.prepares[0])
    expect(f).toMatchObject({ reads: 1, writes: 1, commits: 1, unexpected: [] })
  })

  it('never stores or loops on conflicting prepare metadata', async () => {
    const f = fixture()
    f.failure = 'conflict'
    expect((await upload()).ok).toBe(false)
    expect(f.prepares).toHaveLength(2)
    expect(f).toMatchObject({ reads: 0, writes: 0, commits: 0, unexpected: [] })
  })

  it('does not reconcile a refused completion into a success', async () => {
    const f = fixture()
    f.failure = 'denied'
    expect((await upload()).ok).toBe(false)
    expect(f.prepares).toHaveLength(1)
    expect(f).toMatchObject({ reads: 1, writes: 1, commits: 0, data: bytes, unexpected: [] })
  })

  if (client) {
    it('rechecks a missing pending row when another request won the client completion', async () => {
      const f = fixture()
      f.failure = 'concurrent commit'
      const response = await upload()
      expect(response.status).toBe(200)
      expect(await response.json()).toEqual(v2 ? v2Receipt : { documentId: id(4), state: 'stored', requestId: expect.any(String) })
      expect(f.prepares).toHaveLength(2)
      expect(f).toMatchObject({ reads: 2, writes: 1, commits: 0, unexpected: [], upserts: ['false'] })
    })
  }

  if (v2) {
    it('binds the prepare UUID to the actor, audience, normalized metadata and exact file', async () => {
      const f = fixture()
      f.state = 'failed' // Inspect only authorization + prepare; no storage, portal or publication calls.
      const key = async (extra: Record<string, unknown> = {}, data = bytes) => {
        expect((await upload(extra, data)).status).toBe(409)
        return f.prepares.at(-1)?.target_upload_request_id
      }
      const original = await key()
      expect(await key({ title: ' Gate ', description: '  ' })).toBe(original)
      const changed = bytes.slice()
      changed[changed.length - 1] = 1
      const keys = [
        original, await key({ portalState: 'eligible_to_share' }), await key({ accessClassification: 'highly_restricted' }),
        await key({ category: 'photo' }), await key({ title: 'Desk' }), await key({ originalFilename: 'test2.png' }),
        await key({ idempotencyKey: id(8) }), await key({}, changed),
      ]
      f.actor = id(9)
      keys.push(await key())
      expect(new Set(keys).size).toBe(keys.length)
      expect(f).toMatchObject({ reads: 0, commits: 0, unexpected: [], upserts: [] })
    })

    it.each([
      { receiptVersion: '2' }, { receiptVersion: 3 }, { clientId: id(9) },
      { portalState: 'unapproved' }, { accessClassification: 'public' },
      { receiptVersion: undefined, idempotencyKey: '10000000-0000-8000-8000-000000000001' },
    ])('rejects mismatched, unsupported or reserved metadata before preparing: %j', async extra => {
      const f = fixture()
      expect((await upload(extra)).status).toBe(422)
      expect(f).toMatchObject({ prepares: [], reads: 0, commits: 0, unexpected: [], upserts: [] })
    })
  }

  it('converges simultaneous retries on one stored document', async () => {
    const f = fixture()
    const results = await Promise.all(Array.from({ length: 16 }, () => upload()))
    expect(results.every(response => response.ok)).toBe(true)
    expect(f.reads).toBeGreaterThanOrEqual(16)
    expect(f).toMatchObject({ writes: 1, commits: 1, data: bytes, unexpected: [] })
    expect(new Set(f.prepares.map(call => call.target_upload_request_id)).size).toBe(1)
    expect(new Set(f.upserts)).toEqual(new Set(['false']))
  })
})
