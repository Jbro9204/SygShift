import type { TimeEventKind, TimeMaintenanceEvent, TimeMaintenanceShiftOption } from '../data/timekeeping'
import { zonedLocalDateTimeToUtc } from '../data/timeOperations'
import { OPERATIONAL_TIME_ZONE, operationalToday } from '../lib/time'
import { ACTIVE_CLOCK_IN_REVIEW_LIMIT_HOURS } from './timePayroll'

export type CardPunch = Pick<TimeMaintenanceEvent, 'id' | 'kind' | 'effectiveAt'>
type CardShift = Pick<TimeMaintenanceShiftOption, 'shiftId' | 'startsAt' | 'endsAt' | 'selectedEmployeeAssigned'>

export interface PunchDraft {
  action: 'add' | 'adjust' | 'void' | 'move' | 'restore'
  original?: TimeMaintenanceEvent
  kind: TimeEventKind
  effectiveAt: string
  shiftId: string | null
  shift?: CardShift
  employeeId: string
  workday: string
  location: string
  serverTimestamp?: string
}

export function resolveDraftInstant(date: string, time: string, originalInstant?: string, occurrenceInstant?: string) {
  try {
    const instant = zonedLocalDateTimeToUtc(date + 'T' + time, OPERATIONAL_TIME_ZONE, {
      originalInstant, occurrenceInstant, originalTimeZone: OPERATIONAL_TIME_ZONE,
    })
    return { instant, error: null }
  } catch (error) {
    return { instant: null, error: error instanceof Error ? error.message : 'Check this date and time.' }
  }
}

function chronological(a: CardPunch, b: CardPunch) {
  return Date.parse(a.effectiveAt) - Date.parse(b.effectiveAt) || a.id.localeCompare(b.id)
}

// A Site/Post edit may change the display link without moving the worked
// occurrence. Keep the display ID on the RPC as its separate stale-write check.
export function timecardShiftId(event: Pick<TimeMaintenanceEvent, 'employeeId' | 'occurrenceKey' | 'shiftId'>) {
  const { occurrenceKey, employeeId } = event
  const match = /^(shift|unscheduled-session|unresolved-event):([^:]+):employee:([^:]+)$/.exec(occurrenceKey)
  if (match && match[3] === employeeId) return match[1] === 'shift' ? match[2] : null
  if (occurrenceKey.startsWith('unscheduled:' + employeeId + ':')) return null
  return event.shiftId
}

export function timecardGroups(events: TimeMaintenanceEvent[], employeeId: string) {
  const groups = new Map<string, TimeMaintenanceEvent[]>()
  for (const event of events) {
    if (event.employeeId !== employeeId || event.voided) continue
    const key = event.occurrenceKey
    const group = groups.get(key) ?? []
    group.push(event)
    groups.set(key, group)
  }
  return [...groups.values()].map((group) => group.sort(chronological))
    .sort((a, b) => chronological(b[0], a[0]))
}

export function missingEndpoint(punches: CardPunch[]) {
  if (!punches.length || punches[0].kind !== 'clock_in') return 'clock_in'
  if (punches.at(-1)?.kind !== 'clock_out') return 'clock_out'
  return null
}

// Elapsed instants, not wall-clock hours. Gaps between split segments and
// completed breaks are unpaid. An incomplete sequence has no estimated total.
export function summarizeTimecard(punches: CardPunch[]) {
  let start: number | undefined
  let breakStart: number | undefined
  let unpaid = 0
  let elapsed = 0
  let invalid = false
  const spans: Array<{ start: number; end: number }> = []
  for (const punch of punches) {
    const at = Date.parse(punch.effectiveAt)
    if (punch.kind === 'clock_in') {
      if (start !== undefined) invalid = true
      start = at
    } else if (punch.kind === 'break_start') {
      if (start === undefined || breakStart !== undefined) invalid = true
      breakStart = at
    } else if (punch.kind === 'break_end') {
      if (breakStart === undefined || at <= breakStart) invalid = true
      else unpaid += at - breakStart
      breakStart = undefined
    } else {
      if (start === undefined || breakStart !== undefined || at <= start) invalid = true
      else {
        spans.push({ start, end: at })
        elapsed += at - start
      }
      start = undefined
    }
  }
  const complete = !invalid && start === undefined && breakStart === undefined && spans.length > 0
  return { spans, openStart: start, minutes: complete ? Math.round((elapsed - unpaid) / 60_000) : null }
}

function matchesTarget(group: TimeMaintenanceEvent[], draft: PunchDraft) {
  if (draft.original && draft.action !== 'move') return group[0].occurrenceKey === draft.original.occurrenceKey
  if (draft.shiftId) return timecardShiftId(group[0]) === draft.shiftId
  return timecardShiftId(group[0]) === null && group[0].operationalDate === draft.workday && group[0].locationName === draft.location
}

export function previewTimecard(events: TimeMaintenanceEvent[], draft: PunchDraft) {
  const groups = timecardGroups(events, draft.employeeId)
  const current = groups.find((group) => matchesTarget(group, draft)) ?? []
  const other = groups.filter((group) => group !== current)
  const remaining = current.filter((event) => event.id !== draft.original?.id)
  const proposed: CardPunch = { id: draft.original?.id ?? 'new', kind: draft.kind, effectiveAt: draft.effectiveAt }
  const next = draft.action === 'void' ? remaining : [...remaining, proposed].sort(chronological)
  const after = summarizeTimecard(next)
  const warnings: string[] = []
  const at = Date.parse(draft.effectiveAt)
  const windowPadding = 4 * 3_600_000
  let blocker = ''
  if (draft.action !== 'void') {
    const duplicate = events.some((event) => event.employeeId === draft.employeeId
      && !event.voided && event.id !== draft.original?.id && event.kind === draft.kind
      && Math.floor(Date.parse(event.effectiveAt) / 60_000) === Math.floor(at / 60_000))
    const index = next.indexOf(proposed)
    const repeatedEndpoint = (draft.kind === 'clock_in' || draft.kind === 'clock_out')
      && (next[index - 1]?.kind === draft.kind || next[index + 1]?.kind === draft.kind)
    if (duplicate || repeatedEndpoint) {
      blocker = 'This punch conflicts with an existing punch. Correct the existing record instead of adding a duplicate.'
    } else if (draft.serverTimestamp && at > Date.parse(draft.serverTimestamp) + 15 * 60_000) {
      blocker = 'This punch is more than 15 minutes ahead of server time. Check the date and AM/PM.'
    } else if (draft.shift && (at < Date.parse(draft.shift.startsAt) - windowPadding || at > Date.parse(draft.shift.endsAt) + windowPadding)) {
      blocker = 'Outside the shift window. Check the workday, AM/PM and assignment. Punches can be up to four hours before or after the shift.'
    } else if (draft.action === 'move' && (!draft.original || !draft.shift?.selectedEmployeeAssigned || draft.shift.shiftId === timecardShiftId(draft.original))) {
      blocker = 'Choose a different shift assigned to this employee.'
    }
    if (!blocker && draft.shift && !draft.shift.selectedEmployeeAssigned) {
      warnings.push('This employee is not assigned to the selected shift. Verify coverage before saving.')
    }
    if (!blocker && draft.shift && (at < Date.parse(draft.shift.startsAt) || at > Date.parse(draft.shift.endsAt))) {
      warnings.push('Outside scheduled hours. Verify the actual punch time.')
    }
    let uncertain = ''
    for (const group of other) {
      const comparison = summarizeTimecard(group.filter(event => event.id !== draft.original?.id))
      const message = 'Overlaps recorded work at ' + group[0].locationName + '. Check both shifts before saving.'
      // An open shift may just be missing its clock-out. Only block a known
      // collision created by the endpoint under review, not unrelated repairs.
      const collision = comparison.spans.some(span =>
        (span.start < at && at < span.end) || after.spans.some(({ start, end }) =>
          start < span.end && span.start < end && (start === at || end === at)))
      if (collision && (draft.kind === 'clock_in' || draft.kind === 'clock_out')) {
        blocker ||= message
        break
      }
      if (collision || (comparison.openStart !== undefined && comparison.openStart < at
        && at - comparison.openStart <= 24 * 3_600_000)) uncertain ||= message
    }
    if (!blocker && uncertain) warnings.push(uncertain)
    if (after.spans.some(({ start, end }) => end - start >= ACTIVE_CLOCK_IN_REVIEW_LIMIT_HOURS * 3_600_000)) {
      warnings.push('Long shift (14 hours or more). Verify the end date, breaks and overtime.')
    }
    if (next.length && operationalToday(new Date(next[0].effectiveAt)).getTime() !== operationalToday(new Date(next[next.length - 1].effectiveAt)).getTime()) {
      warnings.push('Overnight work stays on its starting workday. Check the calendar date of the clock-out.')
    }
    if (draft.action === 'add' && draft.shift && draft.kind === 'clock_in' && !remaining.some((event) => event.kind === 'clock_out' && Date.parse(event.effectiveAt) > at)) {
      warnings.push('For an ended shift the system may add the scheduled clock-out. Verify it before adding anything else.')
    }
  }
  if (next.length && after.minutes === null) warnings.push('The sequence is still incomplete or out of order. Review it before payroll.')
  if (draft.action === 'move') warnings.push('Only this punch moves. Check the original shift for a missing punch afterward.')
  return { current, next, blocker, warnings, minutes: after.minutes }
}
