// @vitest-environment jsdom
import { StrictMode } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { clearScopedRecovery, createScopedRecovery, bindRecoveryOwner } from '../lib/scopedRecovery'
import { RecoveryContext, useRecoveredSearch, useRecoveryBinding } from './useScopedRecovery'

function Input() {
  const [value, change] = useRecoveredSearch('directory')
  return <input value={value} onChange={e => change(e.target.value)} />
}
function Bound({ owner, path }: { owner: string; path: string }) {
  const recovery = useRecoveryBinding(owner, path)
  return <RecoveryContext.Provider value={recovery}><Input /></RecoveryContext.Provider>
}

afterEach(() => {
  cleanup()
  window.sessionStorage.clear()
  vi.restoreAllMocks()
  vi.useRealTimers()
})

describe('full reload recovery', () => {
  const page = (owner = 'employee:session:role', path = '/directory') =>
    <StrictMode><Bound owner={owner} path={path} /></StrictMode>
  const field = () => screen.getByRole('textbox') as HTMLInputElement
  const type = (value: string) => fireEvent.change(field(), { target: { value } })
  it('retains the last keystroke across repeated remounts and never resurrects cleared text', () => {
    render(page())
    type('McTeste')
    type('McTester')
    for (let i = 0; i < 5; i++) {
      cleanup()
      render(page())
      expect(field().value).toBe('McTester')
    }
    type('')
    cleanup()
    render(page())
    expect(field().value).toBe('')
  })

  it.each(['other:session:role', 'employee:new:role', 'employee:session:reduced'])('isolates %s and ignores late writes', next => {
    const view = render(page())
    const stale = createScopedRecovery('employee:session:role', '/directory')
    type('private search')
    view.rerender(page(next))
    expect(field().value).toBe('')
    type('new search')
    stale.remove('search:directory')
    stale.write('search:directory', 'stale')
    cleanup()
    render(page(next))
    expect(field().value).toBe('new search')
    cleanup()
    render(page())
    expect(field().value).toBe('')
  })

  it('separates routes, protects checkpoints, removes only its own data on logout', () => {
    window.sessionStorage.setItem('unrelated', 'keep me')
    const view = render(page())
    type('one')
    view.rerender(page(undefined, '/other'))
    expect(field().value).toBe('')
    type('two')
    view.rerender(page(''))
    expect(field().value).toBe('')
    view.rerender(page())
    expect(field().value).toBe('one')
    clearScopedRecovery()
    expect(window.sessionStorage.length).toBe(1)
    expect(window.sessionStorage.getItem('unrelated')).toBe('keep me')
  })

  it('rejects expired, corrupt, oversized and sensitive data without offering the prior draft', () => {
    vi.useFakeTimers()
    bindRecoveryOwner('account')
    const store = createScopedRecovery('account', '/help')
    for (const unsafe of [{ signature: 'x' }, { file: 'x' }, 'password: sample', 'token https://example.com', 'x'.repeat(33_000)]) {
      store.write('draft', 'previous')
      store.write('draft', unsafe)
      expect(store.read('draft')).toBeNull()
    }
    store.write('draft', 'body')
    vi.advanceTimersByTime(8 * 60 * 60 * 1000)
    expect(store.read('draft')).toBeNull()
    store.write('draft', 'body')
    const key = Object.keys(sessionStorage).find(name => name.includes('draft'))
    expect(key).toBeTruthy()
    sessionStorage.setItem(key!, '{')
    expect(store.read('draft')).toBeNull()
  })

  it('keeps typing available if the browser refuses storage', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('blocked') })
    render(page())
    type('still editable')
    expect(field().value).toBe('still editable')
  })
})
