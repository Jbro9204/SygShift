import { createContext } from 'react'
import { assignmentName, type ScheduleBuilderEmployee, type ScheduleShift } from '../data/schedule'
import type { ScheduleWallClockRange } from './timeBasis'

export interface LeaveTarget {
  employee: ScheduleBuilderEmployee
  windows: ScheduleWallClockRange[]
  shift?: ScheduleShift
  siteId?: string | null
  weekOnly?: boolean
}

export const LeaveReviewContext = createContext<{
  viewerId: string
  open: (target: LeaveTarget) => void
} | null>(null)

export function hasLeaveConflict(blockers: string[]) {
  return blockers.some(reason => reason === 'Approved time off overlaps this shift.')
}

export function shiftWindow(shift: ScheduleShift) {
  return { startsAt: shift.starts_at, endsAt: shift.ends_at }
}

// Coverage belongs to a shift, not to a leave request. Never infer that one
// officer replaced another just because they are working at the same time.
export function coverageSummary(target: LeaveTarget, shifts: ScheduleShift[]) {
  if (target.weekOnly) return 'Check each affected shift for existing coverage before adding this employee back.'
  const relevant = shifts.filter(shift => {
    if (target.shift) return shift.id === target.shift.id
    if (!target.siteId || (shift.post?.site.id ?? shift.event?.site?.id) !== target.siteId) return false
    return target.windows.some(window => Date.parse(shift.starts_at) < Date.parse(window.endsAt)
      && Date.parse(shift.ends_at) > Date.parse(window.startsAt))
  })
  const names = new Set<string>()
  for (const shift of relevant) {
    for (const assignment of shift.assignments) {
      if (assignment.status !== 'canceled') names.add(assignmentName(assignment))
    }
    if (shift.coverage?.replacementEmployeeName) names.add(shift.coverage.replacementEmployeeName)
  }
  if (!names.size) return 'Check coverage again before assigning. No one will be moved automatically.'
  const label = target.shift ? 'On this shift' : 'Overlapping coverage at this site'
  return label + ': ' + Array.from(names).join(', ') + '. Review coverage before changing any assignment.'
}
