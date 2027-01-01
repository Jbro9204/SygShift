// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest'
import { signPatrolVisit, uploadPatrolEvidence } from './patrol'

const start = vi.hoisted(() => vi.fn())
const previous = vi.hoisted(() => vi.fn().mockResolvedValue([]))
const resume = vi.hoisted(() => vi.fn())
vi.mock('tus-js-client', () => ({
  Upload: class {
    file: File
    settings: { onSuccess: () => void; onProgress: (sent: number, total: number) => void }
    constructor(file: File, settings: { onSuccess: () => void; onProgress: (sent: number, total: number) => void }) {
      this.file = file
      this.settings = settings
    }
    findPreviousUploads() { return previous() }
    resumeFromPreviousUpload(item: unknown) { resume(item) }
    start() { start(this.settings); this.settings.onProgress(this.file.size, this.file.size); this.settings.onSuccess() }
  },
}))
const rpc = vi.hoisted(() => vi.fn())
vi.mock('../lib/supabase', () => ({ getSupabaseClient: () => ({
  rpc,
  auth: { getSession: async () => ({ data: { session: { access_token: 'fixture' } } }) },
}) }))
vi.mock('../lib/protectedSessionHeaders', () => ({ appendProtectedSessionHeaders: () => new Headers() }))
const hitId = '20000000-0000-4000-8000-000000000001'
const evidenceId = '30000000-0000-4000-8000-000000000001'
const photo = new File([new Uint8Array([255, 216, 255, 1])], '603.jpg', { type: 'image/jpeg' })
const progress = vi.fn()
const run = (file = photo) => uploadPatrolEvidence(hitId, file, progress)
const authorization = (replay: boolean) => Response.json({
  ok: true, evidenceId, bucket: 'patrol-evidence', objectKey: 'guard/hit/object.jpg',
  replay, resumableEndpoint: 'https://storage.invalid/upload', signedUploadToken: 'fixture',
})
const receipt = (id = evidenceId) => Response.json({ evidenceId: id, status: 'stored' })
const uploadKey = (request: RequestInit) => JSON.parse(String(request.body)).idempotencyKey
const videoFile = (lastByte = 19, lastModified = 111) =>
  new File([new Uint8Array(2 * 1024 * 1024), new Uint8Array([lastByte])], '603.mp4', { type: 'video/mp4', lastModified })
function videoMetadata(duration = 9.1) {
  vi.stubGlobal('document', {
    createElement: () => ({
      duration, onloadedmetadata: () => {},
      set src(_url: string) { this.onloadedmetadata() },
    }),
  })
}

describe('Tamarac / ZW checkpoint evidence transport', () => {
  afterEach(() => { vi.unstubAllGlobals(); vi.clearAllMocks() })

  it('pins the exact sorted stored evidence set when signing a filed hit', async () => {
    const signedAt = '2027-01-01T04:00:00Z'
    rpc.mockResolvedValueOnce({ data: { hitId, signedAt } })
    const other = crypto.randomUUID()
    const file = { id: evidenceId, filename: '603.jpg', mimeType: 'image/jpeg', byteSize: 1, createdAt: signedAt,
      durationSeconds: null, status: 'stored', kind: 'photo' } as const
    const expected = { outcome: 'secure', note: 'Clear', extraReason: null } as const
    const request = crypto.randomUUID()
    await signPatrolVisit(hitId, 'Test Officer', request, {
      ...expected, evidence: [file, { ...file, id: other }, { ...file, id: crypto.randomUUID(), status: 'pending_upload' }],
    })
    expect(rpc).toHaveBeenCalledExactlyOnceWith('sign_patrol_visit_v2', {
      target_hit_id: hitId, target_request_id: request, target_signed_name: 'Test Officer',
      expected_observation: { ...expected, evidenceIds: [evidenceId, other].sort() },
    })
  })

  it('uses the same photo identity on both apps and reconciles a dropped receipt before retransmission', async () => {
    const fetcher = vi.fn().mockResolvedValueOnce(authorization(false)).mockRejectedValueOnce(new TypeError('network'))
      .mockResolvedValueOnce(authorization(true)).mockResolvedValueOnce(receipt())
    vi.stubGlobal('fetch', fetcher)
    await expect(run()).rejects.toThrow('network')
    expect(progress).not.toHaveBeenCalledWith(100)
    await run(new File([photo], '603.jpg', { type: 'image/jpeg', lastModified: 123 }))
    expect(progress).toHaveBeenLastCalledWith(100)
    expect(start).toHaveBeenCalledTimes(1)
    expect(uploadKey(fetcher.mock.calls[0][1])).toBe('d4c1f529-f0c5-81e4-8f4c-c88d8fca5a80')
    expect(uploadKey(fetcher.mock.calls[2][1])).toBe(uploadKey(fetcher.mock.calls[0][1]))
    for (const index of [0, 2]) {
      expect(JSON.parse(fetcher.mock.calls[index][1].body)).toMatchObject({ capturedAt: null, mediaSource: 'unknown' })
    }
  })

  it('resumes only after the server confirms pending bytes', async () => {
    const original = {
      size: photo.size, uploadUrl: 'https://storage.invalid/upload/original',
      metadata: { bucketName: 'patrol-evidence', objectName: 'guard/hit/object.jpg', contentType: photo.type, filename: photo.name },
    }
    previous.mockResolvedValueOnce([
      { ...original, uploadUrl: 'https://other.invalid/upload/wrong' },
      { ...original, metadata: { ...original.metadata, objectName: 'different' } },
      { ...original, uploadUrl: 'https://storage.invalid/unrelated' },
      original,
    ])
    const fetcher = vi.fn().mockResolvedValueOnce(authorization(true))
      .mockResolvedValueOnce(Response.json({ error: 'patrol_evidence_not_stored' }, { status: 409 }))
      .mockResolvedValueOnce(receipt())
    vi.stubGlobal('fetch', fetcher)
    await run()
    expect(start).toHaveBeenCalledTimes(1)
    expect(resume).toHaveBeenCalledExactlyOnceWith(original)
    const settings = start.mock.calls[0][0]
    expect(settings.headers).toEqual({ 'x-signature': 'fixture' })
    const head = (status: number) => settings.onAfterResponse({ getMethod: () => 'HEAD' }, { getStatus: () => status })
    expect(() => head(500)).toThrow(/could not be verified/)
    expect(() => head(403)).toThrow(/could not be verified/)
    expect(() => head(404)).not.toThrow()
    expect(() => head(200)).not.toThrow()
    expect(progress).toHaveBeenLastCalledWith(100)
  })

  it('matches the Sygilant hit and video checksum across reselection and checks a lost receipt before retransmitting', async () => {
    videoMetadata()
    const fetcher = vi.fn().mockResolvedValueOnce(authorization(false)).mockRejectedValueOnce(new TypeError('network'))
      .mockResolvedValueOnce(authorization(true)).mockResolvedValueOnce(receipt())
    vi.stubGlobal('fetch', fetcher)
    const original = videoFile()
    const readWhole = vi.spyOn(original, 'arrayBuffer')
    const parts = vi.spyOn(original, 'slice')
    await expect(run(original)).rejects.toThrow('network')
    expect(readWhole).not.toHaveBeenCalled()
    expect(parts.mock.results.map(part => part.value.size)).toEqual([1048576, 1048576, 1])
    expect(progress).not.toHaveBeenCalledWith(100)
    await run(videoFile(19, 222))
    expect(start).toHaveBeenCalledTimes(1)
    expect(progress).toHaveBeenLastCalledWith(100)
    expect(JSON.parse(fetcher.mock.calls[0][1].body)).toMatchObject({
      mediaKind: 'video', mimeType: 'video/mp4', durationSeconds: 10, byteSize: 2097153,
      idempotencyKey: 'af1e39b6-548a-8066-8209-221ef43312d5',
    })
    expect(uploadKey(fetcher.mock.calls[2][1])).toBe(uploadKey(fetcher.mock.calls[0][1]))
  })

  it('does not reuse a video receipt for another hit or a one-byte change in the last chunk', async () => {
    videoMetadata()
    const fetcher = vi.fn().mockImplementation(async () => receipt())
    vi.stubGlobal('fetch', fetcher)
    await run(videoFile())
    await run(videoFile(20))
    await uploadPatrolEvidence(crypto.randomUUID(), videoFile(), progress)
    expect(new Set(fetcher.mock.calls.map(([, request]) => uploadKey(request))).size).toBe(3)
    expect(start).not.toHaveBeenCalled()
  })

  it('stops before authorization if the file read is incomplete', async () => {
    videoMetadata()
    const file = videoFile()
    vi.spyOn(file, 'slice').mockReturnValueOnce(new Blob(['short']))
    vi.stubGlobal('fetch', vi.fn())
    await expect(run(file)).rejects.toThrow(/complete video/)
    expect(fetch).not.toHaveBeenCalled()
  })

  it.each([0, -1, NaN, 3600.1])('rejects unusable video duration %s before authorization', async duration => {
    videoMetadata(duration)
    vi.stubGlobal('fetch', vi.fn())
    await expect(run(videoFile())).rejects.toThrow(/between 1 second/)
    expect(fetch).not.toHaveBeenCalled()
  })

  it.each([0, 1])('recovers a finite duration from a v%s movie header when the browser cannot decode the file', async (version) => {
    videoMetadata(NaN)
    const header = new DataView(new ArrayBuffer(64))
    header.setUint32(0, 64)
    header.setUint32(4, 0x6d6f6f76)
    header.setUint32(8, 56)
    header.setUint32(12, 0x6d766864)
    header.setUint8(16, version)
    header.setUint32(version ? 36 : 28, 1000)
    header.setUint32(version ? 44 : 32, 9100)
    const fetcher = vi.fn().mockResolvedValueOnce(authorization(false)).mockResolvedValueOnce(receipt())
    vi.stubGlobal('fetch', fetcher)
    const ftyp = new Uint8Array([0,0,0,12,102,116,121,112,109,112,52,50])
    await run(new File([ftyp, header.buffer], 'test.mp4', { type: 'video/mp4' }))
    expect(JSON.parse(String(fetcher.mock.calls[0][1].body)).durationSeconds).toBe(10)
    header.setUint32(version ? 44 : 32, 3600001)
    await expect(run(new File([ftyp, header.buffer], 'long.mp4', { type: 'video/mp4' }))).rejects.toThrow(/60 minutes/)
    expect(fetcher).toHaveBeenCalledTimes(2)
  })

  it('rejects an unreadable recording or a renamed file before authorization', async () => {
    videoMetadata(NaN)
    vi.stubGlobal('fetch', vi.fn())
    await expect(run(new File(['invalid'], 'test.mp4', { type: 'video/mp4' }))).rejects.toThrow(/duration could not/)
    await expect(run(new File(['bad'], 'test.jpg', { type: 'text/html' }))).rejects.toThrow(/JPEG/)
    expect(fetch).not.toHaveBeenCalled()
  })

  it('preserves an unreadable-length phone recording as supplemental, including replay', async () => {
    videoMetadata(NaN)
    const file = new File([new Uint8Array([0,0,0,12,102,116,121,112,109,112,52,50])], 'mobile.mp4', { type: 'video/mp4' })
    const fetcher = vi.fn().mockResolvedValueOnce(authorization(false)).mockResolvedValueOnce(receipt()).mockResolvedValueOnce(receipt())
    vi.stubGlobal('fetch', fetcher)
    await expect(run(file)).resolves.toBe('supplemental')
    await expect(run(file)).resolves.toBe('supplemental')
    expect(JSON.parse(fetcher.mock.calls[0][1].body).durationSeconds).toBeNull()
    expect(uploadKey(fetcher.mock.calls[0][1])).toBe(uploadKey(fetcher.mock.calls[2][1]))
    expect(start).toHaveBeenCalledOnce()
  })

  it('reuses a stored receipt without uploading bytes again', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(Response.json({ ok: true, status: 'stored', evidenceId })))
    await run()
    expect(progress).toHaveBeenLastCalledWith(100)
    expect(start).not.toHaveBeenCalled()
  })

  it('never proceeds on a mismatched receipt or an unverifiable replay', async () => {
    const fetcher = vi.fn().mockResolvedValueOnce(authorization(true)).mockResolvedValueOnce(receipt(crypto.randomUUID()))
      .mockResolvedValueOnce(authorization(true)).mockResolvedValueOnce(Response.json({}, { status: 502 }))
    vi.stubGlobal('fetch', fetcher)
    await expect(run()).rejects.toThrow(/receipt did not match/)
    await expect(run()).rejects.toThrow()
    expect(start).not.toHaveBeenCalled()
    expect(progress).not.toHaveBeenCalledWith(100)
  })

  it('retains the declared duration on reconnect after a decoder becomes available', async () => {
    videoMetadata(NaN)
    const file = new File([new Uint8Array([0,0,0,12,102,116,121,112,109,112,52,50])], 'phone.mp4', { type: 'video/mp4' })
    const fetcher = vi.fn().mockRejectedValueOnce(new TypeError('network')).mockResolvedValueOnce(receipt())
    vi.stubGlobal('fetch', fetcher)
    await expect(run(file)).rejects.toThrow()
    videoMetadata(12)
    await expect(run(file)).resolves.toBe('supplemental')
    expect(fetcher.mock.calls[1][1].body).toBe(fetcher.mock.calls[0][1].body)
  })

  it('rejects empty, unsupported or oversize files before transfer', async () => {
    vi.stubGlobal('fetch', vi.fn())
    await expect(run(new File([], 'empty.jpg', { type: 'image/jpeg' }))).rejects.toThrow(/empty/)
    await expect(run(new File(['x'], 'wrong.gif', { type: 'image/gif' }))).rejects.toThrow(/JPEG/)
    await expect(run(new File([new Uint8Array(26214401)], 'large.jpg', { type: 'image/jpeg' }))).rejects.toThrow(/25 MiB/)
    expect(fetch).not.toHaveBeenCalled()
  })
})
