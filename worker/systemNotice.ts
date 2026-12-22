// Only the Worker can supply a trusted action. Never use a payload URL as a button target.
export const systemAction = Symbol('systemAction')

const events = {
  schedule_published: ['Schedule published', 'Check your shifts and report any discrepancies to Scheduling.', '/schedule', 'View schedule'],
  announcement_published: ['New announcement', 'Read the announcement and check whether a response is required.', '/notifications', 'View notifications'],
  call_off_supervisor_alert: ['Coverage needs review', 'A call-off was reported. Check whether the shift still needs coverage.', '/my-actions', 'Review coverage'],
  automatic_clock_out_employee: ['Automatic clock-out', 'The system ended your shift. Review the recorded time and request a correction if needed.', '/timekeeping', 'Review my time'],
  direct_employee_notification: ['Task notification', 'Review your assigned work, due date and any required response.', '/my-actions', 'Review my actions'],
} as const

export function denverTimestamp(value: Date) {
  return new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/Denver', month: '2-digit', day: '2-digit', year: 'numeric',
    hour: 'numeric', minute: '2-digit', timeZoneName: 'short',
  }).format(value)
}

function safeLabel(value: unknown) {
  if (typeof value !== 'string' || /[<>@]|https?:|www\.|[\u202a-\u202e\u2066-\u2069]/iu.test(value)) return ''
  return Array.from(value.replace(/\s+/gu, ' ').trim()).slice(0, 80).join('')
}

function weekRange(value: unknown) {
  if (typeof value !== 'string' || !/^\d{4}-\d\d-\d\d$/u.test(value)) return ''
  const start = new Date(value + 'T00:00:00Z')
  if (!Number.isFinite(start.getTime()) || start.toISOString().slice(0, 10) !== value) return ''
  const format = new Intl.DateTimeFormat('en-US', { timeZone:'UTC', month:'2-digit', day:'2-digit', year:'numeric' })
  return format.format(start) + ' – ' + format.format(new Date(start.getTime() + 6 * 86_400_000))
}

export function operationalNotice(kind: string, source: unknown) {
  if (!Object.hasOwn(events, kind)) return null
  const [subject, next, path, label] = events[kind as keyof typeof events]
  const context = (source && typeof source === 'object' ? source : {}) as Record<string, unknown>
  const valid = context.messageType === kind
  const when = valid && typeof context.eventAt === 'string' ? new Date(context.eventAt) : null
  const url = 'https://sygilant.us' + path
  const week = kind === 'schedule_published' && valid ? weekRange(context.week) : ''
  const place = valid && ['call_off_supervisor_alert','automatic_clock_out_employee','announcement_published'].includes(kind)
    ? [safeLabel(context.site), safeLabel(context.post)].filter(Boolean).join(' · ') : ''
  const text = [
    subject, week && 'Week: ' + week, place && 'Site / post: ' + place,
    when && Number.isFinite(when.getTime()) ? 'Notice created: ' + denverTimestamp(when) : 'Sent: ' + denverTimestamp(new Date()),
    next, label + ': ' + url,
  ].filter(Boolean).join('\n\n')
  return { subject, text, [systemAction]: { url, label } }
}
