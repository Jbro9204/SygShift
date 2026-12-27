import { afterEach, describe, expect, it, vi } from 'vitest'
import { purgeExpiredSygSphereUploads } from '../worker/index'

// Production bindings have literal URL types; the fixture must never use those addresses.
const environment = {
  ASSETS: {} as Fetcher,
  SUPABASE_URL: 'https://storage.example.invalid',
  SUPABASE_PUBLISHABLE_KEY: 'test-only',
  SUPABASE_SERVICE_ROLE_KEY: 'test-only',
  SYGSHIFT_SYGSPHERE_RESUMABLE_UPLOADS_ENABLED: 'true',
} as unknown as Parameters<typeof purgeExpiredSygSphereUploads>[0]
const bucket = { id: 'sygsphere-files', name: 'sygsphere-files', public: false }
const conversation = '10000000-0000-4000-8000-000000000001'
const candidates = Array.from({ length: 25 }, (_, index) => {
  const uploadId = '20000000-0000-4000-8000-' + String(index).padStart(12, '0')
  return { uploadId, objectKey: conversation + '/' + uploadId }
})
const first = candidates[0]
const file = { id: '30000000-0000-4000-8000-000000000001', name: first.uploadId }
function fixture(items: unknown[] = [first], receipt = items.length) {
  const rpc = vi.fn().mockResolvedValueOnce(items).mockResolvedValueOnce(receipt)
  const storage = vi.fn()
  vi.stubGlobal('fetch', storage)
  return { storage, rpc }
}

afterEach(() => vi.unstubAllGlobals())

describe('Expired SygSphere uploads', () => {
  it('reconciles the six abandoned reservations repeatedly without a DELETE, and cleans up a late upload', async () => {
    const expired = candidates.slice(0, 6)
    for (let cycle = 0; cycle < 3; cycle++) {
      const { rpc, storage } = fixture(expired)
      storage.mockResolvedValueOnce(Response.json(bucket))
      for (const item of expired) {
        if (cycle === 2 && item === first) {
          storage.mockResolvedValueOnce(Response.json([file])).mockResolvedValueOnce(new Response(null, { status: 204 }))
        } else storage.mockResolvedValueOnce(Response.json([]))
      }
      const deleted = cycle === 2 ? 1 : 0
      expect(await purgeExpiredSygSphereUploads(environment, rpc)).toEqual({ deleted, absent: 6 - deleted, failed: 0 })
      for (const [, options] of storage.mock.calls) expect(options.redirect).toBe('manual')
      expect(storage.mock.calls[0][0]).toBe(environment.SUPABASE_URL + '/storage/v1/bucket/sygsphere-files')
      const listings = storage.mock.calls.filter(([, options]) => options.method === 'POST')
      expect(listings.map(([url, options]) => [url, JSON.parse(options.body)])).toEqual(expired.map(item => [
        environment.SUPABASE_URL + '/storage/v1/object/list/sygsphere-files',
        { prefix: conversation, search: item.uploadId, limit: 2, offset: 0 },
      ]))
      expect(storage.mock.calls.filter(([, options]) => options.method === 'DELETE').map(([url]) => url))
        .toEqual(deleted ? [environment.SUPABASE_URL + '/storage/v1/object/sygsphere-files/' + first.objectKey] : [])
      expect(rpc.mock.calls[1].slice(1, 3)).toEqual(['service_mark_sygsphere_resumable_purged', { target_upload_ids: expired.map(item => item.uploadId) }])
    }
  })

  it.each([301, 302, 303, 307, 308])('stops at HTTP %i on bucket lookup, listing or deletion without a receipt', async (status) => {
    for (const stage of ['bucket', 'list', 'delete']) {
      const { rpc, storage } = fixture()
      if (stage !== 'bucket') storage.mockResolvedValueOnce(Response.json(bucket))
      if (stage === 'delete') storage.mockResolvedValueOnce(Response.json([file]))
      // Even a plausible success body must not make a redirect trustworthy.
      storage.mockResolvedValueOnce(Response.json(stage === 'bucket' ? bucket : [], {
        status, headers: { Location: 'https://redirect.example.invalid/other' },
      }))
      expect(await purgeExpiredSygSphereUploads(environment, rpc)).toEqual({ deleted: 0, absent: 0, failed: 1 })
      expect(storage).toHaveBeenCalledTimes(stage === 'bucket' ? 1 : stage === 'list' ? 2 : 3)
      for (const [url, options] of storage.mock.calls) {
        expect(new URL(url).origin).toBe(environment.SUPABASE_URL)
        expect(options.redirect).toBe('manual')
      }
      expect(rpc).toHaveBeenCalledTimes(1)
    }
  })

  it.each([400, 401, 403, 404, 429, 500, 503])('does not turn HTTP %i into proof of absence', async (status) => {
    for (const stage of ['bucket', 'list', 'delete']) {
      const { rpc, storage } = fixture()
      if (stage !== 'bucket') storage.mockResolvedValueOnce(Response.json(bucket))
      if (stage === 'delete') storage.mockResolvedValueOnce(Response.json([file]))
      storage.mockResolvedValueOnce(Response.json({ error: 'not found' }, { status }))
      expect(await purgeExpiredSygSphereUploads(environment, rpc)).toEqual({ deleted: 0, absent: 0, failed: 1 })
      expect(rpc).toHaveBeenCalledTimes(1)
    }
  })

  it('rejects a wrong bucket, malformed listing, ambiguous response and non-file result without a deletion or receipt', async () => {
    for (const [metadata, listing] of [
      [{ ...bucket, id: 'wrong' }, []], [{ ...bucket, public: true }, []],
      [bucket, {}], [bucket, null], [bucket, [file, file]], [bucket, [{ ...file, name: 'other' }]],
      [bucket, [{ ...file, id: null }]],
    ]) {
      const { rpc, storage } = fixture()
      storage.mockResolvedValueOnce(Response.json(metadata)).mockResolvedValueOnce(Response.json(listing))
      expect((await purgeExpiredSygSphereUploads(environment, rpc)).failed).toBe(1)
      expect(storage.mock.calls.some(([, options]) => options.method === 'DELETE')).toBe(false)
      expect(rpc).toHaveBeenCalledTimes(1)
    }
  })

  it('marks only validated reservations in a mixed batch and checks the receipt count', async () => {
    const { rpc, storage } = fixture([
      { ...first, objectKey: '../outside' }, { ...first, objectKey: candidates[1].objectKey },
      first, first, candidates[2], candidates[3],
    ], 2)
    storage.mockResolvedValueOnce(Response.json(bucket)).mockResolvedValueOnce(Response.json([file]))
      .mockResolvedValueOnce(new Response(null, { status: 200 })).mockRejectedValueOnce(new Error('Offline'))
      .mockResolvedValueOnce(Response.json([]))
    expect(await purgeExpiredSygSphereUploads(environment, rpc)).toEqual({ deleted: 1, absent: 1, failed: 4 })
    expect(rpc.mock.calls[1][2].target_upload_ids).toEqual([first.uploadId, candidates[3].uploadId])
    const drift = fixture([first], 0)
    drift.storage.mockResolvedValueOnce(Response.json(bucket)).mockResolvedValueOnce(Response.json([]))
    await expect(purgeExpiredSygSphereUploads(environment, drift.rpc)).rejects.toThrow('receipt count')
  })

  it('bounds work and respects disabled, empty and timed-out runs', async () => {
    const { rpc, storage } = fixture([])
    await purgeExpiredSygSphereUploads({ ...environment, SYGSHIFT_SYGSPHERE_RESUMABLE_UPLOADS_ENABLED: undefined }, rpc)
    expect(rpc).not.toHaveBeenCalled()
    await purgeExpiredSygSphereUploads(environment, rpc, 1000)
    expect(rpc.mock.calls[0][2]).toEqual({ target_limit: 25 })
    expect(storage).not.toHaveBeenCalled()
    const batch = fixture(candidates)
    batch.storage.mockResolvedValueOnce(Response.json(bucket)).mockImplementation(() => Promise.resolve(Response.json([])))
    expect(await purgeExpiredSygSphereUploads(environment, batch.rpc)).toEqual({ deleted: 0, absent: 25, failed: 0 })
    expect(batch.storage).toHaveBeenCalledTimes(26)
    const timedOut = fixture()
    const controller = new AbortController()
    timedOut.storage.mockImplementation(() => { controller.abort(); throw new Error('Aborted') })
    await expect(purgeExpiredSygSphereUploads(environment, timedOut.rpc, 25, controller.signal)).rejects.toThrow('invocation budget')
    expect(timedOut.rpc).toHaveBeenCalledTimes(1)
  })
})
