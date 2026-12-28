// Match the database's ASCII-only translation, independent of locale.
// Availability is confirmed only by the serialized save, including archives.
export function patrolRouteCode(name: string, ordinal = 1) {
  const normalized = name.replace(/[A-Z]/g, (letter) => letter.toLowerCase()).replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '').slice(0, 63).replace(/-$/, '')
  const base = normalized.length < 2 ? 'patrol' : normalized
  const suffix = ordinal > 1 ? '-' + ordinal : ''
  return base.slice(0, 63 - suffix.length).replace(/-$/, '') + suffix
}

export function isAllocatedPatrolRouteCode(name: string, code: string) {
  if (code === patrolRouteCode(name)) return true
  const ordinal = Number(/-(\d+)$/.exec(code)?.[1])
  return Number.isSafeInteger(ordinal) && ordinal >= 2 && code === patrolRouteCode(name, ordinal)
}
