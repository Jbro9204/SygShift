import type { PatrolReport } from '../data/patrol'

export function patrolSelectionSummary(rows: PatrolReport['rows']): PatrolReport['summary'] {
  // A team can have two officer records for one required slot. Count the
  // service once, retaining each officer's actual evidence and incident rows.
  const required = new Map<string, string>()
  const total = { required: 0, completed: 0, missed: 0, extra: 0, makeupAssigned: 0, makeupCompleted: 0, incidents: 0, evidence: 0 }
  for (const row of rows) {
    if (row.classification === 'required') {
      const key = row.sharedPatrolId && row.stopId && row.hitNumber
        ? [row.sharedPatrolId,row.stopId,row.hitNumber].join(':') : row.recordId
      const previous = required.get(key)
      if (!previous || row.status === 'completed' || (previous !== 'completed' && row.status === 'missed')) required.set(key, row.status)
    } else if (row.classification === 'extra') total.extra++
    else if (row.status === 'completed') total.makeupCompleted++
    else if (row.status === 'assigned') total.makeupAssigned++
    if (row.outcome === 'incident') total.incidents++
    total.evidence += row.evidenceCount
  }
  total.required = required.size
  for (const status of required.values()) {
    if (status === 'completed') total.completed++
    if (status === 'missed') total.missed++
  }
  return total
}
