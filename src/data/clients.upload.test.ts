import { afterEach, describe, expect, it, vi } from 'vitest'
import { isClientIdentityVerificationRequired, uploadClientDocument } from './clients'

vi.mock('../lib/supabase', () => ({
  getSupabaseClient: () => ({
    auth: { getSession: async () => ({ data: { session: { access_token: 'fixture-only' } }, error: null }) },
  }),
}))
vi.mock('../lib/protectedSessionHeaders', () => ({
  appendProtectedSessionHeaders: (headers: Headers) => new Headers(headers),
}))

const input: Parameters<typeof uploadClientDocument>[0] = {
  clientId: '10000000-0000-4000-8000-000000000001',
  idempotencyKey: '10000000-0000-4000-8000-000000000002',
  file: new File(['Synthetic test file'], 'sample.txt', { type: 'text/plain' }),
  category: 'other', title: 'Upload test', description: '', accessClassification: 'confidential',
  portalState: 'internal_only', effectiveOn: null, expiresOn: null,
}
const receipt = {
  state: 'stored', clientId: input.clientId, uploadRequestId: input.idempotencyKey,
  documentId: '10000000-0000-4000-8000-000000000003',
}

function upload(status: number, responseText: string, event = 'load') {
  const headers = new Headers()
  const progress: number[] = []
  const open = vi.fn()
  const sent = vi.fn()
  let beforeReceipt: number[] = []
  vi.stubGlobal('XMLHttpRequest', class extends EventTarget {
    open = open
    upload = new EventTarget()
    status = status
    responseText = responseText
    setRequestHeader(key: string, value: string) { headers.set(key, value) }
    send(body: File) {
      sent(body)
      for (const loaded of [50, 100]) {
        this.upload.dispatchEvent(new ProgressEvent('progress', { lengthComputable: true, loaded, total: 100 }))
      }
      beforeReceipt = [...progress]
      this.dispatchEvent(new Event(event))
    }
  })
  const result = uploadClientDocument(input, percent => progress.push(percent))
  return { result, headers, progress, open, sent, beforeReceipt: () => beforeReceipt }
}

afterEach(() => { vi.unstubAllGlobals() })

describe('client document upload receipts', () => {
  it.each([200, 201])('requests v2 and only finishes on a matching stored receipt (%i)', async status => {
    const request = upload(status, JSON.stringify(receipt))
    await expect(request.result).resolves.toBeUndefined()
    expect(request.open).toHaveBeenCalledWith('PUT', `/api/v1/clients/${input.clientId}/documents`)
    expect(request.sent).toHaveBeenCalledExactlyOnceWith(input.file)
    const header = request.headers.get('x-sygshift-client-document-metadata')!
    const metadata = JSON.parse(atob(header.replaceAll('-', '+').replaceAll('_', '/')))
    expect(metadata).toMatchObject({
      receiptVersion: 2, clientId: input.clientId, idempotencyKey: input.idempotencyKey,
      originalFilename: input.file.name, declaredMimeType: input.file.type,
    })
    expect(metadata).not.toHaveProperty('file')
    expect(request.beforeReceipt()).toEqual([50, 99])
    expect(request.progress).toEqual([50, 99, 100])
  })

  it.each([
    ['invalid JSON', '{'],
    ['empty reply', ''],
    ['bare success', '{"ok":true}'],
    ['legacy receipt', JSON.stringify({ state: 'stored', documentId: receipt.documentId })],
    ['unfinished storage', JSON.stringify({ ...receipt, state: 'pending' })],
    ['different client', JSON.stringify({ ...receipt, clientId: receipt.documentId })],
    ['different upload', JSON.stringify({ ...receipt, uploadRequestId: receipt.documentId })],
    ['invalid document', JSON.stringify({ ...receipt, documentId: 'not-a-uuid' })],
    ['missing document', JSON.stringify({ ...receipt, documentId: undefined })],
  ])('treats a 2xx with %s as unconfirmed', async (_reason, body) => {
    const request = upload(201, body)
    await expect(request.result).rejects.toMatchObject({ code: 'client_document_unconfirmed' })
    expect(request.progress).not.toContain(100)
    expect(request.sent).toHaveBeenCalledOnce()
  })

  it.each([0, 500, 502, 503, 504, 599])('rejects a stored-looking body on HTTP status %i', async status => {
    const request = upload(status, JSON.stringify(receipt))
    await expect(request.result).rejects.toMatchObject({ code: 'client_document_unconfirmed' })
    expect(request.progress).not.toContain(100)
    expect(request.sent).toHaveBeenCalledOnce()
  })

  it.each(['error', 'abort', 'timeout'])('does not confirm or replay after an upload %s', async event => {
    const request = upload(0, '', event)
    await expect(request.result).rejects.toMatchObject({ code: 'client_document_unconfirmed' })
    expect(request.progress).not.toContain(100)
    expect(request.sent).toHaveBeenCalledOnce()
  })

  it('preserves the explicit 403 identity verification challenge', async () => {
    const request = upload(403, JSON.stringify({ error: 'recent_document_mfa_required', detail: 'Verify again.' }))
    const failure = await request.result.catch((error: unknown) => error)
    expect(isClientIdentityVerificationRequired(failure)).toBe(true)
    expect(failure).toMatchObject({ message: 'Verify again.' })
    expect(request.progress).not.toContain(100)
  })
})
