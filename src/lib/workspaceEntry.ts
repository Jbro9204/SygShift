import { routeAccessPolicies } from '../app/accessPolicy'

const key = 'sygshift:pending-workspace:v1'
const lifetime = 90_000

// Store only a known local route. No query strings, identifiers, or authentication data.
function eligible(path: unknown): path is string {
  return typeof path === 'string' && Object.hasOwn(routeAccessPolicies, path)
    && !/^\/(auth|login|hr|forgot-password|password-recovery)(\/|$)/.test(path)
}

function pending() {
  const item = JSON.parse(sessionStorage.getItem(key) ?? 'null')
  const age = Date.now() - item?.at
  return eligible(item?.path) && Number.isFinite(age) && age >= 0 && age < lifetime ? item.path as string : null
}

export function beginWorkspaceEntry(path: string) {
  if (!eligible(path)) return false
  try {
    if (pending()) return false
    sessionStorage.setItem(key, JSON.stringify({ path, at: Date.now() }))
    return true
  } catch { return false }
}

export function finishWorkspaceEntry(destination: '/' | '/sygsphere') {
  try {
    const path = pending()
    sessionStorage.removeItem(key)
    return path && destination === '/' ? path : destination
  } catch {
    clearWorkspaceEntry()
    return destination
  }
}

export function clearWorkspaceEntry() {
  try { sessionStorage.removeItem(key) } catch { /* No stored route available. */ }
}
