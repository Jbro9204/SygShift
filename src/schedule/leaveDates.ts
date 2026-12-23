import type { TimeOffRequest } from '../data/requests'

type Period = { from: string; through: string }
type Context = NonNullable<TimeOffRequest['cancellationContext']>
export type DateRelease = {
  id: string
  employeeId: string
  name: string
  context: Context
}

function asDate(key: string) {
  return key.replace(/^(\d{4})-(\d\d)-(\d\d)$/, '$2/$3/$1')
}

export function leavePeriods(spans: Period[]) {
  return spans.map(({ from, through }) => from === through ? asDate(from) : asDate(from) + ' – ' + asDate(through)).join(', ')
}

function nextDate(key: string, offset: number) {
  const midnight = new Date(key + 'T00:00:00Z')
  midnight.setUTCDate(midnight.getUTCDate() + offset)
  return midnight.toISOString().slice(0, 10)
}

// Date arithmetic only; the database resolves midnights in the saved leave zone.
export function releasePreview(context: Context, from: string, through: string) {
  const spans = context.remaining ?? []
  if (!context.canReleaseDates || !context.firstReleasableOn || context.revision == null ||
    !from || !through || from > through || from < context.firstReleasableOn ||
    !spans.some(span => from >= span.from && through <= span.through)) return null
  const remaining: Period[] = []
  for (const span of spans) {
    if (from > span.through || through < span.from) remaining.push(span)
    else {
      if (from > span.from) remaining.push({ from: span.from, through: nextDate(from, -1) })
      if (through < span.through) remaining.push({ from: nextDate(through, 1), through: span.through })
    }
  }
  return remaining
}
