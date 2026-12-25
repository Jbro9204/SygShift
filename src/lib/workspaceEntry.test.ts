import { beforeEach, describe, expect, it, vi } from 'vitest'
import { beginWorkspaceEntry, finishWorkspaceEntry } from './workspaceEntry'
import { beginBrowserSignOut } from './browserSignOut'

describe('direct employee workspaces', () => {
  beforeEach(() => { sessionStorage.clear(); vi.restoreAllMocks() })
  it('restores My Time only after a full handoff, never a restricted launch', () => {
    expect(beginWorkspaceEntry('/time/my-time')).toBe(true)
    expect(beginWorkspaceEntry('/actions')).toBe(false)
    expect(finishWorkspaceEntry('/')).toBe('/time/my-time')
    expect(finishWorkspaceEntry('/')).toBe('/')
    expect(beginWorkspaceEntry('/account-security')).toBe(true)
    expect(finishWorkspaceEntry('/sygsphere')).toBe('/sygsphere')
  })
  it('discards the saved local route on sign-out', () => {
    expect(beginWorkspaceEntry('/time/team')).toBe(true)
    try {
      beginBrowserSignOut()
      expect(finishWorkspaceEntry('/')).toBe('/')
    } finally {
      localStorage.removeItem('sygshift:browser-sign-out:v1')
    }
  })
  it('discards expired and unknown paths', () => {
    const now = Date.now()
    expect(beginWorkspaceEntry('/schedule')).toBe(true)
    vi.spyOn(Date, 'now').mockReturnValue(now+100_000)
    expect(finishWorkspaceEntry('/')).toBe('/')
    for (const destination of ['https://example.org', '/login', '/account?employee=other', '/unknown']) {
      expect(beginWorkspaceEntry(destination)).toBe(false)
    }
  })
})
