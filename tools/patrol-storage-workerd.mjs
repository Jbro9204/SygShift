// Exercise the actual Worker fetch handler, not the host Node fetch implementation.
// All outgoing traffic is intercepted here; no storage, database or notification secrets.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const paths = [require.resolve('wrangler')]
const { build } = require(require.resolve('esbuild', { paths }))
const { Miniflare, convertV4MiniflareOptions } = require(require.resolve('miniflare', { paths }))
const date = readFileSync('wrangler.jsonc', 'utf8').match(/"compatibility_date"\s*:\s*"(\d{4}-\d\d-\d\d)"/)?.[1]
assert.ok(date)
const bundle = await build({
  entryPoints: ['worker/index.ts'], write: false, bundle: true, format: 'esm',
  loader: { '.png': 'dataurl' },
  platform: 'browser', conditions: ['workerd', 'worker', 'browser'], external: ['cloudflare:*'],
})
const host = 'https://storage-test.invalid'
const evidenceId = crypto.randomUUID()
const target = { bucket: 'patrol-evidence', objectKey: 'test/visit/original', evidenceId }
const guard = {
  active: true, accessGeneration: 1, authSessionActive: true, emergencyAccessEnforced: true, emergencyAccessState: 'active',
  employee_id: crypto.randomUUID(), username: 'fixture', display_name: 'Test Guard', role: 'guard',
  has_mfa: false, permissions: ['patrol.evidence.upload'],
}
let fixture
let reads
let completions
let unexpected

function refuse(reason) {
  unexpected.push(reason)
  return new Response(null, { status: 403 })
}
async function outbound(request) {
  const url = new URL(request.url)
  if (url.origin !== host) return refuse('redirect or unexpected host')
  const path = url.pathname
  if (path.startsWith('/rest/v1/rpc/')) {
    switch (path.split('/').pop()) {
      case 'get_maintenance_status':
        return Response.json({ active: [], recentlyCompleted: [], upcoming: [], serverTime: new Date().toISOString() })
      case 'get_session_context_emergency': return Response.json(guard)
      case 'service_has_required_action_checkpoint': return Response.json(false)
      case 'service_get_patrol_evidence_upload_target': return Response.json(target)
      case 'service_complete_patrol_evidence_upload': {
        const body = await request.json()
        completions.push([body.target_evidence_id, body.target_observed_byte_size, body.target_observed_mime_type])
        return Response.json({ evidenceId, status: 'stored' })
      }
      default: return refuse(path)
    }
  }
  const object = target.bucket + '/' + target.objectKey
  const info = path === '/storage/v1/object/info/' + object
  if (!info && path !== '/storage/v1/object/' + object) return refuse(path)
  const range = request.headers.get('range')
  const stage = info ? 'info' : request.method === 'HEAD' ? 'head' : range === 'bytes=0-0' ? 'range' : 'prefix'
  reads.push(stage)
  const { bytes, type, via, block, status } = fixture
  if (block === stage) return new Response(null, { status, headers: { location: 'https://other.invalid/destination' } })
  if (info) return via === 'info' ? Response.json({ size: bytes.length, contentType: type }) : new Response(null, { status: 503 })
  if (stage === 'head') return new Response(null, {
    headers: via === 'head' ? { 'content-length': String(bytes.length), 'content-type': type } : {},
  })
  const end = stage === 'range' ? 0 : bytes.length - 1
  if (range !== (stage === 'range' ? 'bytes=0-0' : 'bytes=0-63')) return refuse('unbounded object read')
  return new Response(bytes.slice(0, end + 1), {
    status: 206, headers: { 'content-type': type, 'content-range': 'bytes 0-' + end + '/' + bytes.length },
  })
}

const worker = new Miniflare(convertV4MiniflareOptions({
  modules: true, script: bundle.outputFiles[0].text, compatibilityDate: date,
  outboundService: outbound,
  bindings: {
    SUPABASE_URL: host, SUPABASE_PUBLISHABLE_KEY: 'test-only', SUPABASE_SERVICE_ROLE_KEY: 'test-only-service',
    SYGSHIFT_SOURCE_COMMIT: 'a'.repeat(40),
  },
}))
const stages = ['info', 'head', 'range', 'prefix']
const media = [
  { type: 'image/jpeg', bytes: Uint8Array.of(255, 216, 255, 1) },
  { type: 'video/mp4', bytes: Uint8Array.of(0, 0, 0, 20, 102, 116, 121, 112) },
]
let checked = 0
async function check(row) {
  fixture = row
  reads = []
  completions = []
  unexpected = []
  const response = await worker.dispatchFetch('https://worker.invalid/api/v1/patrol/evidence/' + evidenceId + '/complete', {
    method: 'POST', headers: { authorization: 'Bearer fixture', 'content-type': 'application/json' },
    body: JSON.stringify(target),
  })
  const body = await response.json()
  assert.deepEqual(unexpected, [])
  const required = stages.slice(0, stages.indexOf(row.via) + 1).concat('prefix')
  if (row.block) {
    assert.deepEqual(reads, required.slice(0, required.indexOf(row.block) + 1))
    assert.equal(response.status, 502)
    assert.equal(body.error, 'patrol_evidence_unverifiable')
    assert.deepEqual(completions, [])
  } else {
    assert.equal(response.status, 200, body.error)
    assert.deepEqual(reads, required)
    assert.equal(body.status, 'stored')
    assert.equal(body.evidenceId, evidenceId)
    assert.deepEqual(completions, [[evidenceId, row.bytes.length, row.type]])
  }
  checked++
}
try {
  for (const item of media) {
    for (const via of ['info', 'head', 'range']) await check({ ...item, via })
    for (const block of stages) {
      for (const status of [301, 302, 303, 307, 308]) await check({ ...item, via: 'range', block, status })
    }
  }
  console.log(checked + ' isolated workerd patrol photo/video and redirect checks passed.')
} finally {
  await worker.dispose()
}
