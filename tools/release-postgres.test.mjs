import test from 'node:test'
import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import { releaseDatabaseTools } from './release-postgres.mjs'

test('release requires the production major for every local database tool', () => {
  const env = { POSTGRES_BIN: 'fixture' }
  const version = () => 'postgres (PostgreSQL) 17.12 (Ubuntu)\n'
  assert.equal(releaseDatabaseTools(env, version), resolve('fixture'))
  for (const wrong of ['16.9', '18.0', '170.1']) {
    assert.throws(() => releaseDatabaseTools(env, tool =>
      tool.includes('psql') ? 'psql (PostgreSQL) ' + wrong : version()), /Expected PostgreSQL 17/)
  }
})
