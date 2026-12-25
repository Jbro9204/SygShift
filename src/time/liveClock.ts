import type { TimekeepingDashboard, TimekeepingEvent, TimekeepingShift } from '../data/timekeeping'
import { shiftDisplayTitle, shiftRequirementLabel } from '../lib/shiftDisplay'
import { formatTimeZoneClock } from '../lib/time'

export function shiftLabel(shift: TimekeepingShift): string {
  const post = shiftDisplayTitle(shift, '').trim()
  const role = shiftRequirementLabel(shift.requiresArmed)
  const parts = [shift.siteName?.trim(), post, new RegExp(`\\b${role}$`, 'i').test(post) ? '' : role]
  return parts.filter((part, index) => part && parts.findIndex(p => p?.toLowerCase() === part.toLowerCase()) === index).join(' · ')
}

export function compactShiftOption(shift: TimekeepingShift, zone: string): string {
  const start = formatTimeZoneClock(shift.startsAt, zone)
  const end = formatTimeZoneClock(shift.endsAt, zone)
  const sameDate = start.date === end.date
  const sameZone = start.abbreviation === end.abbreviation
  const samePeriod = start.civilianTime.slice(-2) === end.civilianTime.slice(-2)
  const first = sameDate && sameZone && samePeriod ? start.civilianTime.slice(0, -3) : start.civilianTime
  return `${shiftLabel(shift)} · ${first}${sameZone ? '' : ' ' + start.abbreviation}–${end.civilianTime} ${end.abbreviation}${sameDate ? '' : ' (+1 day)'}`
}

const instant = (event: TimekeepingEvent) => Date.parse(event.effectiveAt ?? event.recordedAt)

// Display only. A resumed shift starts another segment; never treat the gap
// between clock-out and clock-in as time worked. Do not infer missing punches.
export function currentSegment(
  { lastEvent, recentEvents, serverTimestamp }: Pick<TimekeepingDashboard, 'lastEvent' | 'recentEvents' | 'serverTimestamp'>,
  sinceRefresh: number,
) {
  if (!lastEvent || lastEvent.voided || lastEvent.kind === 'clock_out') return null
  const now = Date.parse(serverTimestamp) + sinceRefresh
  const events = [lastEvent, ...recentEvents.filter(e => !e.voided && e.id !== lastEvent.id)]
    .sort((a, b) => instant(b) - instant(a))
  if (events[0].id !== lastEvent.id || !Number.isFinite(now)) return null
  let end = now
  let onBreak = lastEvent.kind === 'break_start'
  let breaks = 0
  for (const e of events) {
    const at = instant(e)
    if (!Number.isFinite(at) || at > end || (e.shiftId && lastEvent.shiftId && e.shiftId !== lastEvent.shiftId)) return null
    if (onBreak) {
      if (e.kind !== 'break_start') return null
      breaks += end - at
    } else if (e.kind === 'clock_in') {
      return { elapsed: now - at, breaks, worked: now - at - breaks }
    } else if (e.kind !== 'break_end') return null
    onBreak = !onBreak
    end = at
  }
  return null
}
