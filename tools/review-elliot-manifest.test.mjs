import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdtempSync, readFileSync, rmdirSync, unlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { elliotSteps, elliotSteps16, reviewElliotManifest } from './review-elliot-manifest.mjs'

const previous = JSON.parse(readFileSync(new URL('../docs/reliability/migration-ownership-2026-12-28-training-windows.json', import.meta.url), 'utf8'))
function fixture(count, steps = elliotSteps) {
  const localSources = steps.map(({version, owner, name, sourceHash}) =>
    ({owner, version, name, filename: version + '_' + name + '.sql', normalizedSourceSha256: sourceHash}))
  const entries = steps.slice(0,count).map(step =>
    ({...step, statementArrayState: 'array', sourceMatch: 'exact-version-and-name'}))
  return {...previous, entries: previous.entries.concat(entries), localSources: previous.localSources.concat(localSources)}
}
test('Elliot evidence is bound to all four SygShift sources and ten paired sources including #106', () => {
  assert.equal(previous.entries.length, 628)
  assert.equal(elliotSteps.length, 14)
  assert.equal(elliotSteps.at(-1).name, 'operations_manager_internal_certification')
  const ours = fixture(0).localSources.slice(previous.localSources.length).filter(s => s.owner === 'SygShift')
  assert.equal(ours.length, 4)
  for (const file of ours) {
    const sql = readFileSync(new URL('../supabase/migrations/' + file.filename, import.meta.url), 'utf8').replaceAll('\r\n','\n')
    assert.equal(createHash('sha256').update(sql).digest('hex'), file.normalizedSourceSha256)
  }
})
test('an explicit exact stage is required and no projected step authorizes release', () => {
  for (let count=0; count<=14; count++) {
    const stage = fixture(count)
    assert.deepEqual(reviewElliotManifest(stage,count), {expectedStep:count, entries:628+count, requiresIndependentReview:true, releaseAuthorized:false})
    assert.throws(()=>reviewElliotManifest(stage,count===14?13:count+1))
    if (count>0) assert.throws(()=>reviewElliotManifest({...stage, entries:stage.entries.toReversed()},count))
  }
  for (const bad of [undefined, null, -1, 0.5, '1', 15]) assert.throws(()=>reviewElliotManifest(fixture(0),bad))
  assert.throws(()=>reviewElliotManifest(previous,0))
})
test('the expanded pair requires all 16 sources at every step, never an inferred subset or deployment approval', () => {
  assert.equal(elliotSteps16.length,16)
  assert.deepEqual(elliotSteps16.slice(0,14),elliotSteps)
  assert.deepEqual(elliotSteps16.slice(-2).map(s=>[s.version,s.owner,s.name,s.statementCount]), [
    ['20261229010307','Sygilant','patrol_visit_independent_credit',28],
    ['20261229010336','Sygilant','patrol_urgent_inbox',24],
  ])
  for (let count=0; count<=16; count++) {
    const expanded = fixture(count,elliotSteps16)
    assert.deepEqual(reviewElliotManifest(expanded,count,16), {
      expectedStep:count, entries:628+count, requiresIndependentReview:true, releaseAuthorized:false,
    })
    assert.throws(()=>reviewElliotManifest(expanded,count))
    assert.throws(()=>reviewElliotManifest(expanded,count===16?15:count+1,16))
    if (count<=14) assert.throws(()=>reviewElliotManifest(fixture(count),count,16))
    for (const omit of [14,15]) {
      const partial = structuredClone(expanded)
      partial.localSources.splice(previous.localSources.length+omit,1)
      assert.throws(()=>reviewElliotManifest(partial,count,16))
    }
  }
  const expanded = fixture(16,elliotSteps16)
  for (const bad of [0,13,15,'16',null,{},17]) assert.throws(()=>reviewElliotManifest(expanded,16,bad))
  for (const bad of [-1,15.5,'16',17]) assert.throws(()=>reviewElliotManifest(expanded,bad,16))
  const swapped = structuredClone(expanded)
  swapped.entries.push(...swapped.entries.splice(-2).reverse())
  assert.throws(()=>reviewElliotManifest(swapped,16,16))
  const duplicate = structuredClone(expanded)
  duplicate.entries.push(duplicate.entries.at(-1))
  assert.throws(()=>reviewElliotManifest(duplicate,16,16))
})
test('CLI binds both the explicit 16-source option and the exact step, never authorizing release', t => {
  const root = mkdtempSync(join(tmpdir(),'elliot-review-'))
  const file = join(root,'synthetic.json')
  const tool = fileURLToPath(new URL('./review-elliot-manifest.mjs',import.meta.url))
  const contents = JSON.stringify(fixture(16,elliotSteps16))
  writeFileSync(file,contents,{ flag:'wx' })
  t.after(()=>{ unlinkSync(file); rmdirSync(root) })
  const run = (...args) => execFileSync(process.execPath,[tool,file,...args],{
    encoding:'utf8',stdio:['ignore','pipe','pipe'],timeout:10000,windowsHide:true,
  })
  assert.deepEqual(JSON.parse(run('16','--scope=16')),{
    expectedStep:16,entries:644,requiresIndependentReview:true,releaseAuthorized:false,
  })
  for (const args of [['16'],['14'],['15','--scope=16'],['16','--scope=15'],['016','--scope=16'],
    ['16','--scope=16','--apply'],['17','--scope=16']]) {
    assert.throws(()=>run(...args),error=>error.status===1 && error.stderr.includes('AssertionError'))
  }
  assert.equal(readFileSync(file,'utf8'),contents)
})
for (const steps of [elliotSteps,elliotSteps16]) test('source, historical and applied evidence cannot drift at any exact step in scope '+steps.length, () => {
  const changed = (field, index, delta, count=steps.length) => {
    const f = fixture(count,steps)
    f[field][index] = {...f[field][index], ...delta}
    assert.throws(()=>reviewElliotManifest(f,count,steps.length))
  }
  changed('entries',0,{statementArraySha256:'modified'})
  changed('localSources',0,{normalizedSourceSha256:'modified'})
  for(let i=0;i<steps.length;i++) {
    for(const key of ['version','name','owner','sourceMatch','statementCount','statementArraySha256','orderedStatementsSha256','statementArrayState']) {
      changed('entries',628+i,{[key]:'modified'},i+1)
    }
    for(const key of ['owner','name','filename','version','normalizedSourceSha256']) {
      changed('localSources',previous.localSources.length+i,{[key]:'modified'},0)
    }
  }
})
