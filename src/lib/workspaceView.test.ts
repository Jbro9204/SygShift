// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest'
import { webcrypto } from 'node:crypto'
import { returnToVerifiedLaunch, shareTheme, workspaceMismatch, workspaceTheme } from './workspaceView'
const origin = { protocol: 'https:', hostname: 'app.sygilant.us', pathname: '/' }
function setup() {
  const values = new Map<string, string>()
  vi.stubGlobal('document', {
    get cookie() { return [...values].map(([key, val]) => key + '=' + val).join('; ') },
    set cookie(line: string) {
      const [pair] = line.split(';')
      const [key, value] = pair.split('=')
      values.set(key, value)
    },
  })
  vi.stubGlobal('window', { location: { ...origin } })
  vi.stubGlobal('crypto', webcrypto)
}
afterEach(() => vi.unstubAllGlobals())

it('shares only explicit appearance selections on the two company origins', () => {
  setup()
  shareTheme('dark')
  expect(workspaceTheme()).toBe('dark')
  Object.assign(window.location, { hostname: 'sygilant.us' })
  expect(workspaceTheme()).toBe('dark')
  shareTheme('light')
  expect(workspaceTheme()).toBe('light')
  Object.assign(window.location, { hostname: 'other.invalid' })
  expect(workspaceTheme()).toBeUndefined()
})

it('catches stale direct opens without creating a redirect loop', async () => {
  setup()
  const salt = webcrypto.randomUUID()
  const value = await webcrypto.subtle.digest('SHA-256', new TextEncoder().encode('workspace-view:' + salt + ':mctester'))
  document.cookie = '__Secure-syg-workspace-view=' + salt + '.' + Buffer.from(value).toString('hex')
  expect(await workspaceMismatch('mctester')).toBe(false)
  expect(await workspaceMismatch('different')).toBe(true)
  const replace = vi.fn()
  Object.assign(window.location, { replace })
  sessionStorage.clear()
  expect(returnToVerifiedLaunch()).toBe(true)
  expect(replace).toHaveBeenCalledWith('https://sygilant.us/apps/sygshift')
  expect(returnToVerifiedLaunch()).toBe(false)
  sessionStorage.clear()
  Object.assign(window.location, { pathname: '/time' })
  expect(returnToVerifiedLaunch()).toBe(false)
})
