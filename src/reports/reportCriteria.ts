import { dateKeyInTimeZone, OPERATIONAL_TIME_ZONE } from '../lib/time'

export function validReportDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith('0000')) return false
  const day = new Date(`${value}T00:00:00Z`)
  return Number.isFinite(day.valueOf()) && day.toISOString().slice(0, 10) === value
}

export function validReportRange(from: string, through: string, maxDays = 366): boolean {
  return validReportDate(from) && validReportDate(through) && from <= through
    && Date.parse(through) - Date.parse(from) < maxDays * 86_400_000
}

export function checkedReportRange<T extends { fromDate: string; throughDate: string }>(report: T, from: string, through: string): T {
  if (report.fromDate !== from || report.throughDate !== through) {
    throw new Error('The returned report did not match your date range. Refresh the report to try again.')
  }
  return report
}

export function defaultReportRange(now = new Date()) {
  const through = dateKeyInTimeZone(now, OPERATIONAL_TIME_ZONE)
  const from = new Date(Date.parse(through) - 13 * 86_400_000).toISOString().slice(0, 10)
  return { from, through }
}

const formats = new Map<string, Intl.DateTimeFormat>()

/** Display a recorded instant in an explicit zone, never the browser's zone. */
export function reportTimestamp(value: string | null, zone = OPERATIONAL_TIME_ZONE, empty = 'Not recorded'): string {
  if (!value) return empty
  const instant = new Date(value)
  if (!validReportDate(value.slice(0, 10)) || !Number.isFinite(instant.valueOf()) || !/(?:Z|[+-]\d\d:?\d\d)$/i.test(value)) return 'Time unavailable'
  const cached = formats.get(zone)
  if (cached) return cached.format(instant)
  try {
    const formatter = new Intl.DateTimeFormat('en-US', {
      month: '2-digit', day: '2-digit', year: 'numeric', timeZone: zone,
      hour: 'numeric', minute: '2-digit', timeZoneName: 'short',
    })
    formats.set(zone, formatter)
    return formatter.format(instant)
  } catch {
    // A malformed zone cannot be presented as the property's local time.
    return zone === 'UTC' ? 'Time unavailable' : reportTimestamp(value, 'UTC')
  }
}
