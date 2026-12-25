import { consumeWorkspaceLogout, signalWorkspaceLogout } from "./workspaceLogout"
import { clearWorkspaceEntry } from './workspaceEntry'

// An origin-local logout barrier, never a credential or a grant of access.
// A new explicit login can open it; silent refresh and visibility events cannot.
// Keep the generation after login so a late response from an old tab is stale.
const key = 'sygshift:browser-sign-out:v1'
let fallback: string | null = null
let localLogin: string | null = null

export function signOutStamp(): string | null {
  const remote = consumeWorkspaceLogout()
  if (remote) writeStamp("out:" + remote)
  try { return fallback ?? localStorage.getItem(key) } catch { return fallback }
}

export function browserSignedOut(): boolean {
  return signOutStamp()?.startsWith('out:') === true
}

function writeStamp(value: string) {
  if (value.startsWith('out:')) clearWorkspaceEntry()
  try {
    localStorage.setItem(key, value)
    fallback = null
  } catch {
    fallback = value
  }
}

export function beginBrowserSignOut() {
  signalWorkspaceLogout()
  writeStamp('out:' + (globalThis.crypto?.randomUUID?.() ?? Date.now()))
}

export function confirmExplicitLogin(expected: string | null) {
  if (expected !== signOutStamp()) throw new Error('Your sign-in changed. Sign in again.')
  if (expected?.startsWith('out:')) {
    localLogin = 'in:' + expected.slice(4)
    writeStamp(localLogin)
  }
}

export function watchBrowserSignOut(invalidate: () => void) {
  let observed = signOutStamp()
  function check() {
    const current = signOutStamp()
    // A frozen tab can miss the sign-out and see only the next login.
    // A replacement generation must retire this tab, not the new account.
    const missedLogout = current?.startsWith('in:') && current !== localLogin
      && current.slice(3) !== observed?.split(':')[1]
    observed = current
    if (current?.startsWith('out:') || missedLogout) {
      clearWorkspaceEntry()
      invalidate()
    }
  }
  function onStorage(event: StorageEvent) {
    if (event.key === key) check()
  }
  window.addEventListener('storage', onStorage)
  window.addEventListener('pageshow', check)
  window.addEventListener("focus", check)
  document.addEventListener("visibilitychange", check)
  // A second window may be visible without regaining focus. Don't repeat
  // cleanup once this origin has observed the other app's logout.
  const timer = window.setInterval(() => {
    if (observed !== signOutStamp()) check()
  }, 5000)
  return () => {
    window.clearInterval(timer)
    window.removeEventListener("focus", check)
    document.removeEventListener("visibilitychange", check)
    window.removeEventListener('storage', onStorage)
    window.removeEventListener('pageshow', check)
  }
}
