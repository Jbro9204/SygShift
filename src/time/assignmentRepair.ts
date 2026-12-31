import { useQueries } from '@tanstack/react-query'
import type { TimeMaintenanceEvent, TimeMaintenanceShiftOption } from '../data/timekeeping'
import { getShiftRepair, type MissingPunch, type ShiftRepair, type TimeOperationsWorkspace } from '../data/timeOperations'
import { dateKeyInTimeZone, formatOperationalDateTime } from '../lib/time'
import { summarizeTimecard, timecardShiftId } from './timecardPreview'

export type Assignment = TimeOperationsWorkspace['shifts'][number]

export function duration(minutes: number | null) {
  return minutes === null ? 'Check sequence' : Math.floor(minutes / 60) + 'h ' + (minutes % 60) + 'm'
}

export function assignmentWindow(shift: Assignment) {
  const options = { timeZone: shift.timeZone, includeTimeZoneName: true }
  return formatOperationalDateTime(shift.startsAt, options) + ' – ' + formatOperationalDateTime(shift.endsAt, options)
}

// Site/Post options intentionally collapse repeated visits to one location.
// Operations supplies the individual published slots; the picker can also
// include completed assignments that have left the Operations list.
export function useWorkdayAssignments(workspace: TimeOperationsWorkspace | null, employeeId: string, day: string,
  options: TimeMaintenanceShiftOption[], managerId: string | undefined, groups: TimeMaintenanceEvent[][],
  focus?: { shiftId?: string | null; locationName?: string }, voidedEvents: TimeMaintenanceEvent[] = []) {
  const assigned = new Map<string, Assignment>()
  for (const option of workspace ? options : []) {
    if (!option.selectedEmployeeAssigned || option.scheduleStatus !== 'published') continue
    if (dateKeyInTimeZone(new Date(option.startsAt)) !== day) continue
    assigned.set(option.shiftId, {
      ...option, employeeId, postId: option.postId ?? null, location: option.locationName,
    })
  }
  for (const shift of workspace?.shifts ?? []) {
    if (shift.employeeId === employeeId && dateKeyInTimeZone(new Date(shift.startsAt)) === day) assigned.set(shift.shiftId, shift)
  }
  // Completed slots can leave both lists. Recover their window and zone
  // from the checked editor, only for known assignment IDs on this workday.
  const omitted = new Map<string, string>()
  for (const event of workspace ? voidedEvents : []) {
    const id = timecardShiftId(event)
    if (id && event.employeeId === employeeId && event.operationalDate === day && event.voided) omitted.set(id, event.locationName)
  }
  if (workspace && focus?.shiftId) omitted.set(focus.shiftId, focus.locationName ?? 'Selected assignment')
  for (const group of workspace ? groups : []) {
    const id = timecardShiftId(group[0])
    if (id) omitted.set(id, group[0].locationName)
  }
  for (const item of workspace?.exceptions ?? []) {
    if (item.employeeId === employeeId && item.status === 'unresolved' && item.exceptionCode === 'missing_clock_in'
      && dateKeyInTimeZone(new Date(item.scheduledStartAt)) === day) omitted.set(item.shiftId, item.location)
  }
  const ids = [...omitted.keys()].filter(id => !assigned.has(id))
  const lookups = useQueries({ queries: ids.map(id => ({
    queryKey: ['time-shift-repair', managerId, employeeId, day, id],
    queryFn: () => getShiftRepair(employeeId, day, id),
    retry: false,
    staleTime: 15_000,
  })) })
  lookups.forEach(({ data: slot, isSuccess }, index) => {
    if (!isSuccess || slot.employeeId !== employeeId || slot.shiftId !== ids[index] || slot.operationalDate !== day
      || dateKeyInTimeZone(new Date(slot.startsAt)) !== day) return
    assigned.set(slot.shiftId, { ...slot, location: omitted.get(slot.shiftId)!, postId: null })
  })
  return {
    assignments: [...assigned.values()].sort((a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt)),
    checking: lookups.some(result => result.isPending),
    unavailable: ids.some(id => !assigned.has(id)),
  }
}

export function missingKinds(group: TimeMaintenanceEvent[]): MissingPunch['kind'][] {
  if (!group.length) return ['clock_in', 'clock_out']
  const kinds = group.map(p => p.kind).join(',')
  if (/^clock_in(,break_start,break_end)*$/.test(kinds)) return ['clock_out']
  if (/^(break_start,break_end,)*clock_out$/.test(kinds)) return ['clock_in']
  return []
}

export function repairBlocker(shift: Assignment, day: string, group: TimeMaintenanceEvent[], current: ShiftRepair,
  voids: TimeMaintenanceEvent[] = []) {
  if (current.blocked) return current.blocked
  if (current.employeeId !== shift.employeeId || current.operationalDate !== day || current.shiftId !== shift.shiftId
    || current.assignedShiftId !== shift.shiftId || current.timeZone !== shift.timeZone
    || Date.parse(current.startsAt) !== Date.parse(shift.startsAt) || Date.parse(current.endsAt) !== Date.parse(shift.endsAt)) {
    return 'The published assignment changed or is ambiguous. Review the current assignment before correcting time.'
  }
  // The checked editor includes voided history; the effective timeline does
  // not. Reconcile both sets by exact identity before allowing any new pair.
  const records = [...group, ...voids]
  if (current.events.length !== records.length || new Set(current.events.map(event => event.id)).size !== records.length
    || current.events.some(p => p.shiftId !== shift.shiftId || p.displayShiftId !== shift.shiftId
      || !records.some(e => e.id === p.id && e.kind === p.kind && p.voided === e.voided
        && e.employeeId === shift.employeeId && e.operationalDate === day && e.shiftId === shift.shiftId
        && timecardShiftId(e) === shift.shiftId && Date.parse(e.effectiveAt) === Date.parse(p.effectiveAt)))) {
    return 'Punches differ from this assignment. Review earlier revisions and corrections before adding time.'
  }
  return ''
}

export function previewMissingPunches(shift: Assignment, group: TimeMaintenanceEvent[],
  groups: TimeMaintenanceEvent[][], punches: MissingPunch[]) {
  const proposed = [...group, ...punches.map(p => ({ ...p, id: p.kind }))]
    .sort((a, b) => Date.parse(a.effectiveAt) - Date.parse(b.effectiveAt))
  const { spans, minutes } = summarizeTimecard(proposed)
  if (minutes === null || spans.length !== 1) return { error: 'Check both dates, the order of the punches and any unpaid breaks.' }
  const { start, end } = spans[0]
  const from = Date.parse(shift.startsAt)
  const through = Date.parse(shift.endsAt)
  if (start >= through || end <= from || start < from - 4 * 3_600_000 || end > through + 4 * 3_600_000) {
    return { error: 'These times do not match the assigned shift. Check the assignment and both dates.' }
  }
  for (const other of groups) {
    if (timecardShiftId(other[0]) === shift.shiftId) continue
    const summary = summarizeTimecard(other)
    // Use precise instants for collision checks. A departure and the next
    // arrival can coincide; an unpaid break still belongs to its own shift.
    if (summary.spans.some(span => start < span.end && span.start < end)
      || other.some(p => start < Date.parse(p.effectiveAt) && Date.parse(p.effectiveAt) < end)) {
      return { error: 'These times overlap recorded work. Review the existing punches before saving.' }
    }
    if (punches.length === 2 && summary.minutes === null && other[0].operationalDate === dateKeyInTimeZone(new Date(from))) {
      return { error: 'Another assignment has incomplete punches. Review its time before adding this shift.' }
    }
  }
  return { minutes, outside: start < from || end > through, long: end - start > 14 * 3_600_000 }
}
