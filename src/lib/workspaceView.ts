// Presentation hints only. They never establish identity, privileges or assurance.
// A mismatch stops a stale restore; only the authenticated launch can switch accounts.
const name = '__Secure-syg-workspace-view'
const themeName = '__Secure-syg-display'
function companyHost() {
  return typeof window !== 'undefined' && window.location.protocol === 'https:'
    && ['sygilant.us', 'app.sygilant.us'].includes(window.location.hostname)
}
function read(key: string) {
  try {
    if (companyHost()) return document.cookie.split(/;\s*/).find(part => part.startsWith(key + '='))?.slice(key.length + 1)
  } catch { /* Browsers can restrict cross-site preferences. */ }
}
function write(key: string, value: string, age: number) {
  try {
    if (companyHost()) document.cookie = key + '=' + value + '; Domain=sygilant.us; Path=/; Secure; SameSite=Strict; Max-Age=' + age
  } catch { /* Keep the origin-local session and settings available. */ }
}
export function workspaceTheme() {
  const value = read(themeName)
  return value === 'dark' || value === 'light' ? value : undefined
}
export function shareTheme(value: 'light' | 'dark') { write(themeName, value, 31536000) }

async function tag(id: string, salt: string) {
  const data = new TextEncoder().encode('workspace-view:' + salt + ':' + id)
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', data))
  return Array.from(hash, b => b.toString(16).padStart(2, '0')).join('')
}
// Only the company landing pages may return automatically to the fixed launch URL.
// A failed handoff must stop after one attempt instead of bouncing between apps.
export function returnToVerifiedLaunch() {
  if (!companyHost() || !['/', '/home', '/dashboard'].includes(window.location.pathname)) return false
  try {
    const key = 'sygshift:last-account-check'
    const now = Date.now()
    if (now - Number(sessionStorage.getItem(key) ?? 0) < 120000) return false
    sessionStorage.setItem(key, String(now))
    window.location.replace('https://sygilant.us/apps/sygshift')
    return true
  } catch { return false }
}
export async function workspaceMismatch(id: string) {
  const marker = read(name)
  if (!marker || !/^[a-f0-9-]{36}\.[a-f0-9]{64}$/.test(marker)) return false
  const [salt, value] = marker.split('.')
  try { return value !== await tag(id, salt) } catch { return true }
}
