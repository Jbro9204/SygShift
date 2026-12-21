// Only explicitly selected fields. Never persist credentials, uploads, results,
// workflow decisions or signatures. Nothing here grants access or sends a request.
const prefix = 'sygshift:unfinished:v1:'
const ownerKey = prefix + 'owner'
const lifetime = 8 * 60 * 60 * 1000
const maxLength = 32_768

export interface ScopedRecovery {
  scopeKey: string
  read<T>(key: string): T | null
  write<T>(key: string, value: T): void
  remove(key: string): void
}

export const disabledRecovery: ScopedRecovery = {
  scopeKey: '', read: () => null, write: () => {}, remove: () => {},
}

function storage(): Storage | null {
  try { return window.sessionStorage } catch { return null }
}

function safe(value: unknown): boolean {
  if (value == null || typeof value === 'number' || typeof value === 'boolean') return true
  if (typeof value === 'string') {
    if (/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value) || /^TKT-\d{6,10}$/i.test(value)) return true
    return !/(?:https?:\/\/|\bBearer\s+|\beyJ[\w-]+\.[\w-]+\.|\b(?:password|passcode|secret|api[_ -]?key|access[_ -]?token|mfa|otp|ssn|routing|bank account)\b\s*(?:is\b|[:=#]|\d)|\b\d{3}[- ]?\d{2}[- ]?\d{4}\b|\b(?:\d[ -]?){13,19}\b)/i.test(value)
  }
  if (Array.isArray(value)) return value.every(safe)
  if (typeof value !== 'object' || Object.getPrototypeOf(value) !== Object.prototype) return false
  return Object.entries(value).every(([field, item]) =>
    !/^(?:__proto__|constructor|prototype|password|otp|ssn|accessToken|refreshToken|signature|file|files|attachments|privateNote)$/i.test(field) && safe(item))
}

function parse(raw: string | null): { value: unknown } | null {
  if (!raw || raw.length > maxLength) return null
  try {
    const data = JSON.parse(raw)
    const age = Date.now() - data.at
    return Number.isSafeInteger(data.at) && age >= 0 && age < lifetime && safe(data.value) ? data : null
  } catch { return null }
}

export function clearScopedRecovery() {
  const store = storage()
  if (!store) return
  try {
    store.removeItem(ownerKey)
    for (let i = store.length - 1; i >= 0; i--) {
      const key = store.key(i)
      if (key?.startsWith(prefix)) store.removeItem(key)
    }
  } catch { /* A blocked storage API must never block sign-out. */ }
}

export function bindRecoveryOwner(scope: string) {
  const store = storage()
  if (!store || !scope) return
  try {
    if (store.getItem(ownerKey) !== scope) {
      clearScopedRecovery()
      store.setItem(ownerKey, scope)
      return
    }
    for (let i = store.length - 1; i >= 0; i--) {
      const key = store.key(i)
      if (key?.startsWith(prefix) && key !== ownerKey && !parse(store.getItem(key))) store.removeItem(key)
    }
  } catch { /* Best effort in browsers with restricted storage. */ }
}

export function createScopedRecovery(scope: string, path: string): ScopedRecovery {
  if (!scope || !path) return disabledRecovery
  const keyFor = (key: string) => prefix + JSON.stringify([path, key])
  function current() {
    const store = storage()
    return store?.getItem(ownerKey) === scope ? store : null
  }
  function remove(key: string) {
    try { current()?.removeItem(keyFor(key)) } catch { /* unavailable */ }
  }
  return {
    scopeKey: JSON.stringify([scope, path]),
    remove,
    read<T>(key: string) {
      try {
        const record = parse(current()?.getItem(keyFor(key)) ?? null)
        return (record?.value ?? null) as T | null
      } catch { return null }
    },
    write(key, value) {
      try {
        const raw = JSON.stringify({ at: Date.now(), value })
        if (raw.length > maxLength || !safe(value)) return remove(key)
        current()?.setItem(keyFor(key), raw)
      } catch { remove(key) } // Do not offer stale text after a failed write.
    },
  }
}
