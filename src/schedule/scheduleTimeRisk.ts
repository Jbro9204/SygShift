export function scheduleTimeRisk(
  ranges: readonly { startsAt: string; endsAt: string }[],
  start: string,
  end: string,
  serverTime: number | null,
  original?: { starts_at: string; ends_at: string },
) {
  const changed = ranges.filter(r => !original || Date.parse(r.startsAt) !== Date.parse(original.starts_at) || Date.parse(r.endsAt) !== Date.parse(original.ends_at))
  if (!changed.length) return { blocked: false, warning: '' }
  if (start === end) return { blocked: true, warning: 'Start and end cannot be the same. Choose a different end time.' }
  const past = changed.some(r => serverTime != null && Date.parse(r.startsAt) < serverTime
    && (!original || Date.parse(r.startsAt) !== Date.parse(original.starts_at)))
  const long = changed.some(r => Date.parse(r.endsAt) - Date.parse(r.startsAt) >= 16 * 3600000)
  return {
    blocked: false,
    warning: [past && 'A shift starts in the past.', long && 'A shift lasts at least 16 hours.'].filter(Boolean).join(' '),
  }
}
