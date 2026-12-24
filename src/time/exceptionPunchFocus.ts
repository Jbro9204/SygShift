import type { TimeMaintenanceEvent } from '../data/timekeeping'
import { timecardShiftId } from './timecardPreview'

const WINDOW_PAD_MS = 4 * 60 * 60 * 1000

export interface ExceptionPunchFocus {
  employeeId: string
  operationalDate: string
  shiftId?: string | null
  eventIds?: string[]
  scheduledStartsAt?: string | null
  scheduledEndsAt?: string | null
  exceptionCodes?: string[]
}

function inPunchWindow(effectiveAt: string, startsAt?: string | null, endsAt?: string | null) {
  if (!startsAt || !endsAt) return true
  const instant = Date.parse(effectiveAt)
  return instant >= Date.parse(startsAt) - WINDOW_PAD_MS && instant <= Date.parse(endsAt) + WINDOW_PAD_MS
}

export function exceptionPunchCandidates(
  events: TimeMaintenanceEvent[],
  focus: ExceptionPunchFocus,
) {
  return events.filter((event) => {
    if (event.employeeId !== focus.employeeId || event.voided) return false
    if (event.operationalDate !== focus.operationalDate) return false
    if (focus.shiftId && timecardShiftId(event) !== focus.shiftId) return false
    if (focus.eventIds?.length && !focus.eventIds.includes(event.id)
      && !inPunchWindow(event.effectiveAt, focus.scheduledStartsAt, focus.scheduledEndsAt)) return false
    return inPunchWindow(event.effectiveAt, focus.scheduledStartsAt, focus.scheduledEndsAt)
  })
}

export function needsExceptionPunchPicker(focus: ExceptionPunchFocus, candidates: TimeMaintenanceEvent[], dayGroupCount: number) {
  if (!focus.shiftId) return dayGroupCount > 0 || candidates.length > 0
  return candidates.length > 1
}

export function exactExceptionPunch(focus: ExceptionPunchFocus, candidates: TimeMaintenanceEvent[]) {
  if (!focus.exceptionCodes?.length || candidates.length !== 1) return null
  const punch = candidates[0]
  if (focus.exceptionCodes.includes('missing_clock_in') && punch.kind !== 'clock_in') return null
  if (focus.exceptionCodes.includes('missing_clock_out') && punch.kind !== 'clock_out') return null
  return punch
}
