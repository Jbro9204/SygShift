// Use only the scoped intervals returned to this reviewer. Elapsed shift
// time, gaps between visits and interrupted entries are not time at a stop.
export function recordedSiteTime(intervals: { startedAt: string | null; endedAt: string | null; durationSeconds: number | null }[]) {
  const recorded = intervals.flatMap(({startedAt, endedAt, durationSeconds}) => {
    if (!startedAt || !endedAt || durationSeconds === null) return []
    const start = Date.parse(startedAt)
    const end = Date.parse(endedAt)
    return end >= start && Math.floor((end - start) / 1000) === durationSeconds ? [{start, end}] : []
  }).sort((left,right) => left.start - right.start)
  if (!recorded.length) return null
  let total = 0
  let last = -Infinity
  for (const interval of recorded) {
    total += Math.max(0, interval.end - Math.max(interval.start, last))
    last = Math.max(last, interval.end)
  }
  return Math.floor(total / 1000)
}
