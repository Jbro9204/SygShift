type VisitWindow = {
  id: string
  stopId: string
  requirementId?: string
  hitNumber: number
  dueStartAt: string
  dueEndAt: string
}

// A stop can have several single-hit requirements. The database ordinal
// restarts for each requirement; leave that identity untouched for writes.
export function patrolHitNumber(windows: VisitWindow[], visit: VisitWindow) {
  const sameStop = windows.filter(row => row.stopId === visit.stopId)
  if (new Set(sameStop.map(row => row.hitNumber)).size === sameStop.length) return visit.hitNumber
  // Match the report and advisory timing order even for identical windows.
  const ordinal = sameStop.sort((a, b) => Date.parse(a.dueStartAt) - Date.parse(b.dueStartAt)
    || Date.parse(a.dueEndAt) - Date.parse(b.dueEndAt) || a.hitNumber - b.hitNumber
    || (a.requirementId ?? '').localeCompare(b.requirementId ?? '') || a.id.localeCompare(b.id))
    .findIndex(row => row.id === visit.id)
  return ordinal < 0 ? visit.hitNumber : ordinal + 1
}
