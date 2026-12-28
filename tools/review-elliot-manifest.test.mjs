import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { elliotSteps, reviewElliotManifest } from './review-elliot-manifest.mjs'

const previous = JSON.parse(readFileSync(new URL('../docs/reliability/migration-ownership-2026-12-28-training-windows.json', import.meta.url), 'utf8'))
function fixture(count) {
  const localSources = elliotSteps.map(({version, owner, name, sourceHash}) =>
    ({owner, version, name, filename: version + '_' + name + '.sql', normalizedSourceSha256: sourceHash}))
  const entries = elliotSteps.slice(0,count).map(step =>
    ({...step, statementArrayState: 'array', sourceMatch: 'exact-version-and-name'}))
  return {...previous, entries: previous.entries.concat(entries), localSources: previous.localSources.concat(localSources)}
}
test('Elliot evidence is bound to all four SygShift sources and nine paired sources', () => {
  assert.equal(previous.entries.length, 628)
  assert.equal(elliotSteps.length, 13)
  const ours = fixture(0).localSources.slice(previous.localSources.length).filter(s => s.owner === 'SygShift')
  assert.equal(ours.length, 4)
  for (const file of ours) {
    const sql = readFileSync(new URL('../supabase/migrations/' + file.filename, import.meta.url), 'utf8').replaceAll('\r\n','\n')
    assert.equal(createHash('sha256').update(sql).digest('hex'), file.normalizedSourceSha256)
  }
})
test('an explicit exact stage is required and no projected step authorizes release', () => {
  for (let count=0; count<=13; count++) {
    const stage = fixture(count)
    assert.deepEqual(reviewElliotManifest(stage,count), {expectedStep:count, entries:628+count, requiresIndependentReview:true, releaseAuthorized:false})
    assert.throws(()=>reviewElliotManifest(stage,count===13?12:count+1))
    if (count>0) assert.throws(()=>reviewElliotManifest({...stage, entries:stage.entries.toReversed()},count))
  }
  for (const bad of [undefined, null, -1, 0.5, '1', 14]) assert.throws(()=>reviewElliotManifest(fixture(0),bad))
  assert.throws(()=>reviewElliotManifest(previous,0))
})
test('source, historical and applied evidence cannot drift at any exact step', () => {
  const changed = (field, index, delta, count=13) => {
    const f = fixture(count)
    f[field][index] = {...f[field][index], ...delta}
    assert.throws(()=>reviewElliotManifest(f,count))
  }
  changed('entries',0,{statementArraySha256:'modified'})
  changed('localSources',0,{normalizedSourceSha256:'modified'})
  for(let i=0;i<13;i++) {
    for(const key of ['version','name','owner','sourceMatch','statementCount','statementArraySha256','orderedStatementsSha256','statementArrayState']) {
      changed('entries',628+i,{[key]:'modified'},i+1)
    }
    for(const key of ['owner','name','filename','version','normalizedSourceSha256']) {
      changed('localSources',previous.localSources.length+i,{[key]:'modified'},0)
    }
  }
})
