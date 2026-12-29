// Offline evidence review only. Never generates a baseline, changes a ledger or permits a release.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { verifyOwnershipBaseline } from './database-migration-ownership.mjs'

const predecessor = readFileSync(new URL('../docs/reliability/migration-ownership-2026-12-28-training-windows.json', import.meta.url), 'utf8').replaceAll('\r\n', '\n')
assert.equal(createHash('sha256').update(predecessor).digest('hex'), '449671de26cca630713b214770c953ede56d80feee5628b909d2a5d332ca130b')
const prior = JSON.parse(predecessor)

// #63 uses the revised, still-pending Fire Watch source. Prior 13-file evidence is superseded.
export const elliotSteps = Object.freeze([
  ['20261228193000', 'SygShift', 'patrol_checkpoint_evidence_recovery',
    '02e8fbc48f2381b3461dd303d66834935b2a65fa4e32b51d4f4367321f7d1939', '85b5bf2913633ff7415fb2580338c15a2a4b61608027cbd5b14d548ebfbde4b1', 6,
    'e22167e0e842034ee311d20ed5bb5bae78aff36d33b258da25e5894fd2a5a261'],
  ['20261228193107', 'Sygilant', 'patrol_early_observation_drafts',
    '0e3ab3534121fd5a8a961d090b8afe667d3931b1bb5f10d849a3e35e9675dae4', '65f9ff46dd30e5922432b70e171878e23de783dc71a8e7fe6e8e68d92defbf83', 6,
    'f21363cbb3bf7781bfb0f57be1acd221d46c641e1aadb552a95e6c44418cf63d'],
  ['20261228193538', 'Sygilant', 'assigned_supervisor_report_scope',
    'd0db1dd8610370211bb155ccd4df31b465aecddb2865be65021f8339be860e3b', '29fa65a360a094b32037d928c6234dd418a9deec2f6ed029b5b3b14c0fde2fc5', 11,
    '85eb13fe3871a99327962d9071ad6503eabd0f19f5192215fcd9076c7aaa5e1e'],
  ['20261228193751', 'Sygilant', 'shared_patrol_draft_membership',
    '9989c5466e069536d37cf31f84809a446f7f01623fcd89be85331b6af4c9c35e', 'fc1adb8584859f1a747fe4f09a46540bc8b381c858f12ba097dc03a331c58f23', 5,
    '1b05cf98acdb18423cc9f38236fd0843085aeb96b0e6c3984af61edcb706821b'],
  ['20261228193953', 'Sygilant', 'patrol_training_review_ledger',
    '9f08a4f0ba9f7e54aab84bb67c8814524f57b029425a7c9440f7ad09424cecdd', '15f0672ad0dde05a1f906323501033cf348d0bb8af51eceebfad108c4874df16', 13,
    'faea32034625050ee56c0ea70b185baebe70bb9feabbda9fc827145384b98933'],
  ['20261228194743', 'Sygilant', 'patrol_incident_references',
    'eee0b0dda4a14fea8a4f372bff3ec1d9681c584005381557be8d6ac158c7dea7', '30a57613418f68fe145d32fdeb5426befccd4aeb23d702082725cadd9da75d3d', 12,
    '6b4bfc4818db2c7ba925afc28aa19dd44871927d9411cdb3227da40ce9e7ce16'],
  ['20261228195526', 'Sygilant', 'patrol_incident_reviewer_lookup',
    '478fd0f1d60013ef3150d779916d86c5b3d65b4e1d151d147cdde5a49f9dc73f', 'c4f51d630df9197a8e1bead657f142df75389232c6b20a2ca7db7e2173d5e96a', 8,
    '803ea8d87f10f943af71683f068cabc6e12ac16f502b76e9bb59a4a09015e86c'],
  ['20261228200723', 'SygShift', 'patrol_route_automatic_code',
    'eafa34e5e1974b31817402ab86c9e3176c7721701fc5c470a0a8ca629974ad3f', 'c285967696e312c32f2ce110ed8b221eba05f85fd5a630eece3f3fc8768cfc17', 5,
    '59066f69c619bd9fc0ea1daf5dfdabb408c66ebc60b37bc5b060753bff47e8c7'],
  ['20261228201028', 'SygShift', 'patrol_checkpoint_fact_guards',
    '87fe7c1ecea22baf12442f00dd64503e787b0ac72b1b29b5610456c401edc91e', '2c57ff0985a70822d35f7f39eeafe7cf9672738e366d9d494fdc9ad17ee4d5f0', 5,
    '50e0a7760d4570aa30bb6d5362dcc280a0fc6f4228d60b05716c6af8b7dbc7cd'],
  ['20261228201627', 'SygShift', 'banner_finite_windows',
    '1f23fba4aab475276c86141892d136f34bacd69c3343b8b046548e93d24214d5', 'e7fb2646f1383a8ed3339c307f74be08ec2f1d4f56ffb21e6cdb60ea32ff946c', 8,
    'c747e1420dfd56081b029ed591cbb99fde42ef56bd4521f8c7654ee6957b6de6'],
  ['20261228202700', 'Sygilant', 'report_media_origin',
    'cc8b8fa9a39bb7d39503bdc375e694224b3264fc5c09871781fbc9e16e486647', 'cc25f2c1aa8bc4f3508f429588c7eeca0bc4ca524edaf4f6d37a6334f247eac7', 18,
    '10477982a9100c6b27b2564a70e3193f895c7950f45341de21581220d15d1c0b'],
  ['20261228202938', 'Sygilant', 'patrol_reconnect_conflicts',
    'ddeb1f7ec9734f309c3191149c83723355680f52f34e97a1879941dba8c3d2b0', '7a144b6ef4abaf01955342d49e5f25b5390908c23787ea432d1a6deab8c6306f', 10,
    '898f2ddcf48cfeb6156747541bf4513ee8d90cdd91e7e67803b74cfa63934d36'],
  ['20261228203439', 'Sygilant', 'assigned_supervisor_fire_watch_scope',
    'f56284ae8b9e18af79d1f8f0e84adebc98ad8be4ea86c943cba04c81c9a880ce', '6768dbefdd3a809e5378c5b3e350a2e99c48e32affae1266bf49c2884dc1fc96', 12,
    'c9211df19c7d347234832c98d93ab50268ed93c2b9f8cbadf14af543dc28f175'],
  ['20261228235855', 'Sygilant', 'operations_manager_internal_certification',
    'c8a19bd7fe3a23ebc4a50bba098f8bb52d76ab3da8c4b7cdb793373bc1bcd412', 'a0390e45388882536a268dcedd9dfc629164ab492a00f884602b02cfc96f70ce', 27,
    '0f882a7353e30a041af9573a5d806d041c8ee7831c5b8cb4976b066a341f5cd1'],
].map(([version, owner, name, sourceHash, orderedStatementsSha256, statementCount, statementArraySha256]) =>
  Object.freeze({version, owner, name, sourceHash, orderedStatementsSha256, statementCount, statementArraySha256})))

// The existing 14-file rehearsal is a different inventory. Never infer the scope
// from a supplied manifest or allow arbitrary subsets of the pending sources.
export const elliotSteps16 = Object.freeze([
  ...elliotSteps,
  Object.freeze({
    version: '20261229010307', owner: 'Sygilant', name: 'patrol_visit_independent_credit',
    sourceHash: '4bb4a0b179504ab86532c78924d4e7c66b7cc75f02c10fd8e9c606a15d62cb38',
    orderedStatementsSha256: '902fd1ac97d0f06af585087c596e4359e876e87b859c058941005633b7b1c49f', statementCount: 28,
    statementArraySha256: '8dc01750746fffbc06dbd54b847e53d34cb30f54fdf2ad7e118a5901661c956e',
  }),
  Object.freeze({
    version: '20261229010336', owner: 'Sygilant', name: 'patrol_urgent_inbox',
    sourceHash: '203884713ead91b677840a8ca5504fc24a40c2bfe87d6663bfa4ab52aee01899',
    orderedStatementsSha256: '61aa69c3ca9e8db87300c91282cf37c8c50ae29e8ccd4bf807b1d39a0da54608', statementCount: 24,
    statementArraySha256: 'e4e540410aed85a7fd3ec29e17b6852ab5f95a7f90ff18983072a2350c5c0bcf',
  }),
])

export function reviewElliotManifest(current, appliedCount, scope = 14) {
  assert.ok(scope === 14 || scope === 16, 'Expected the original 14 or expanded 16 source set')
  const steps = scope === 16 ? elliotSteps16 : elliotSteps
  assert.ok(Number.isSafeInteger(appliedCount) && appliedCount >= 0 && appliedCount <= steps.length, 'Expected a specific step from 0 to ' + steps.length)
  const entries = steps.slice(0, appliedCount).map(({sourceHash: _source, ...entry}) => entry)
  const sources = steps.map(({version, name, owner, sourceHash}) =>
    ({version, name, owner, filename: version + '_' + name + '.sql', normalizedSourceSha256: sourceHash}))
  const expected = {...prior, entries: [...prior.entries, ...entries], localSources: [...prior.localSources, ...sources]}
  assert.ok(verifyOwnershipBaseline(current, expected).accepted, 'Unexpected historical, ledger or owning-source change')
  assert.deepEqual(current.entries.map(row => row.version), expected.entries.map(row => row.version), 'Out of order ledger')
  const byVersion = new Map(sources.map(item => [item.version, item]))
  for (const file of current.localSources) {
    const step = byVersion.get(file.version)
    if (!step) continue
    assert.equal(file.owner, step.owner)
    assert.equal(file.filename, step.filename)
    assert.equal(file.name, step.name)
    byVersion.delete(file.version)
  }
  assert.equal(byVersion.size, 0, 'Missing reviewed source identity')
  for (const [i, item] of entries.entries()) {
    const actual = current.entries[prior.entries.length + i]
    for (const key of Object.keys(item)) assert.equal(actual[key], item[key], 'Incorrect applied statement evidence: ' + key)
    assert.equal(actual.sourceMatch, 'exact-version-and-name')
    assert.equal(actual.statementArrayState, 'array')
  }
  return { expectedStep: appliedCount, entries: current.entries.length, requiresIndependentReview: true, releaseAuthorized: false }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const scope = process.argv.length === 4 ? 14 : 16
  assert.ok((scope === 14 || (process.argv.length === 5 && process.argv[4] === '--scope=16'))
    && /^(?:[0-9]|1[0-6])$/.test(process.argv[3]) && Number(process.argv[3]) <= scope,
  'Expected a captured manifest path and an explicit step (0-14, or 0-16 with --scope=16)')
  console.log(JSON.stringify(reviewElliotManifest(JSON.parse(readFileSync(process.argv[2], 'utf8')), Number(process.argv[3]), scope)))
}
