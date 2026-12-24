// This cross-origin marker can only invalidate a local session. It carries no
// user details or credentials and is never evidence of a login or MFA.
const marker = "__Secure-syg-workspace-logout"
const seen = marker + ":seen"

function onCompanyHost() {
  return typeof window !== "undefined" && window.location.protocol === "https:"
    && ["sygilant.us", "app.sygilant.us"].includes(window.location.hostname)
}

export function signalWorkspaceLogout() {
  if (!onCompanyHost()) return
  try {
    const nonce = crypto.randomUUID()
    document.cookie = marker + "=" + nonce + "; Domain=sygilant.us; Path=/; Secure; SameSite=Strict; Max-Age=2592000"
    window.localStorage.setItem(seen, nonce)
  } catch { /* Origin-local logout and server revocation still run. */ }
}

export function consumeWorkspaceLogout() {
  if (!onCompanyHost()) return null
  try {
    const value = document.cookie.split(/;\s*/).find(part => part.startsWith(marker + "="))?.slice(marker.length + 1)
    if (!value || !/^[0-9a-f-]{36}$/i.test(value) || window.localStorage.getItem(seen) === value) return null
    window.localStorage.setItem(seen, value)
    return value
  } catch { return null }
}
