import type { TimekeepingReviewRow, TimeMaintenanceEvent } from '../data/timekeeping'
import { adjacentOperationalDate } from './manualPunchWorkday'
import { timecardShiftId } from './timecardPreview'

const WINDOW_PAD_MS = 4 * 60 * 60 * 1000

export function punchSourceLabel(event: TimeMaintenanceEvent): string {
  const source = event.source === 'system' || event.latestAction === 'automatic_clock_out' ? 'Automatic / system'
    : event.source === 'supervisor' ? 'Supervisor'
    : event.source === 'import' ? 'Import' : 'Employee'
  const corrected = Date.parse(event.recordedAt) !== Date.parse(event.effectiveAt)
    || (event.recordedKind && event.recordedKind !== event.kind)
    || event.latestAction === 'time_adjust' || event.latestAction === 'punch_type_update'
  return corrected ? source + ' · Corrected' : source
}

export interface ExceptionPunchFocus {
  employeeId: string
  operationalDate: string
  shiftId?: string | null
  eventIds?: string[]
  punchConflictEventIds?: string[]
  scheduledStartsAt?: string | null
  scheduledEndsAt?: string | null
  exceptionCodes?: string[]
}

export function reviewPunchEvidence(row: TimekeepingReviewRow) {
  return {
    eventIds: row.eventTimeline.map((event) => event.id),
    punchConflictEventIds: row.punchConflictEventIds,
    scheduledStartsAt: row.scheduledStartsAt,
    scheduledEndsAt: row.scheduledEndsAt,
    exceptionCodes: row.exceptionCodes,
  }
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
  const conflictIds = focus.punchConflictEventIds
  const firstDay = conflictIds?.length ? adjacentOperationalDate(focus.operationalDate, -1) : focus.operationalDate
  const lastDay = conflictIds?.length ? adjacentOperationalDate(focus.operationalDate, 1) : focus.operationalDate
  return events.filter((event) => {
    if (event.employeeId !== focus.employeeId || event.voided) return false
    // Explicit evidence can span revisions and the adjacent overnight workday.
    if (event.operationalDate < firstDay || event.operationalDate > lastDay) return false
    if (conflictIds?.length) return conflictIds.includes(event.id)
    if (focus.shiftId && timecardShiftId(event) !== focus.shiftId) return false
    if (focus.eventIds?.length && !focus.eventIds.includes(event.id)
      && !inPunchWindow(event.effectiveAt, focus.scheduledStartsAt, focus.scheduledEndsAt)) return false
    return inPunchWindow(event.effectiveAt, focus.scheduledStartsAt, focus.scheduledEndsAt)
  })
}

export function needsExceptionPunchPicker(focus: ExceptionPunchFocus, candidates: TimeMaintenanceEvent[], dayGroupCount: number) {
  if (focus.punchConflictEventIds?.length) return true
  if (!focus.shiftId) return dayGroupCount > 0 || candidates.length > 0
  return candidates.length > 1
}

export function exactExceptionPunch(focus: ExceptionPunchFocus, candidates: TimeMaintenanceEvent[]) {
  if (!focus.exceptionCodes?.length || candidates.length !== 1) return null
  if (focus.punchConflictEventIds?.length || focus.exceptionCodes.includes('invalid_sequence')) return null
  const punch = candidates[0]
  if (focus.exceptionCodes.includes('missing_clock_in') && punch.kind !== 'clock_in') return null
  if (focus.exceptionCodes.includes('missing_clock_out') && punch.kind !== 'clock_out') return null
  return punch
}
