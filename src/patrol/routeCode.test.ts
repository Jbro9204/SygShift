import { expect, it } from 'vitest'
import { isAllocatedPatrolRouteCode, patrolRouteCode } from './routeCode'

it.each([
  ['Cherry Tree Overnight', 'cherry-tree-overnight'],
  ['  --Cherry..Tree —   Overnight!! ', 'cherry-tree-overnight'],
  ['巡回', 'patrol'], ['X', 'patrol'], ['...', 'patrol'], ['A B', 'a-b'], ['10 Hill', '10-hill'],
])('normalizes %s without depending on locale', (name, code) => {
  expect(patrolRouteCode(name)).toBe(code)
})

it('reserves hyphen and digit space for duplicates, and rejects a different code on readback', () => {
  const name = 'a'.repeat(60) + '-long-route'
  for (const ordinal of [1, 2, 10, 9999]) {
    const code = patrolRouteCode(name, ordinal)
    expect(code).toMatch(/^[a-z0-9][a-z0-9-]{1,62}$/)
    expect(code).not.toContain('--')
    expect(isAllocatedPatrolRouteCode(name, code)).toBe(true)
  }
  for (const code of ['hill-1','hill-02','hill-other','other-2']) expect(isAllocatedPatrolRouteCode('Hill', code)).toBe(false)
})
