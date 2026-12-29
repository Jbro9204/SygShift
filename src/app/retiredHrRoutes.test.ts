import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { isPeopleHandoff, peopleHandoffTargets } from '../lib/peopleHandoff'
import { retiredHrPageInBundle } from './retiredHrBuild'

const router = readFileSync('src/app/router.tsx','utf8')
const routes = readFileSync('src/app/RouteElements.tsx','utf8')
const paths = Array.from(router.matchAll(/path: '(hr(?:\/[^']*)?)',\s*element: <PeopleHandoff \/>/g), m => '/'+m[1])

describe('retired HR route boundary', () => {
  it('blocks even a single rebundled legacy page without blocking documents or the handoff', () => {
    const allowed = ['src/pages/MyDocumentsPage.tsx', 'src/components/PeopleHandoff.tsx', 'src/data/hrDocuments.ts']
    expect(retiredHrPageInBundle(allowed)).toBeUndefined()
    for (const path of ['/repo/src/pages/HrisEmployeeFilePage.tsx', 'C:\\app\\src\\pages\\HrisStage9Page.tsx?import', 'src/pages/HrisIdentityReadinessPage.tsx']) {
      expect(retiredHrPageInBundle([...allowed, path])).toBe(path)
    }
  })
  it('keeps all bookmarks but removes old route modules from the client graph', () => {
    expect(paths).toHaveLength(18)
    expect(new Set(paths).size).toBe(18)
    expect(routes + router).not.toMatch(/Hris\w+PageRoute|pages\/Hris/)
    expect(router).toContain('<MyDocumentsPageRoute />')
    expect(isPeopleHandoff('/my-documents')).toBe(false)
    expect(isPeopleHandoff('/hris')).toBe(false)
  })
  it.each(paths)('handles %s through a fixed handoff without forwarding private context', path => {
    expect(isPeopleHandoff(path)).toBe(true)
    expect(peopleHandoffTargets(path, [])).toEqual([])
    expect(peopleHandoffTargets(path + '?person=private#private', ['hr.people.view','hr.people.manage'])
      .every(t => !t.href.includes('private'))).toBe(true)
  })
})
