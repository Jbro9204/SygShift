type Punch = { id: string; shiftId: string | null; recordedAt: string; effectiveAt?: string; kind: string; voided?: boolean }

const stamp = (e: Punch) => Date.parse(e.effectiveAt ?? e.recordedAt)

// Recent events are a partial view. Only reject a proven inversion of a
// neighboring punch; the server still checks the complete ledger on review.
export function correctionConflict(target: Punch, events: readonly Punch[], proposed: string, zone: string): string | null {
  if (!target.shiftId) return null
  const at = stamp(target)
  const next = Date.parse(proposed)
  if (!Number.isFinite(next) || !Number.isFinite(at) || next === at) return null
  const nearby = events.filter(e => !e.voided && e.id !== target.id && e.shiftId === target.shiftId)
    .sort((a, b) => stamp(a) - stamp(b))
  const event = next > at ? nearby.find(e => stamp(e) > at && stamp(e) <= next)
    : nearby.reverse().find(e => stamp(e) < at && stamp(e) >= next)
  if (!event) return null
  const label = new Intl.DateTimeFormat('en-US', {
    timeZone: zone, month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', second: '2-digit', timeZoneName: 'short',
  }).format(stamp(event))
  return 'This change would cross the ' + event.kind.replaceAll('_', ' ') + ' at ' + label
    + '. Choose a time ' + (next > at ? 'before' : 'after') + ' that punch. If both times are wrong, ask your supervisor to review the entire shift.'
}
