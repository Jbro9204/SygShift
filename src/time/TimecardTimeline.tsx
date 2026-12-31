import type { TimeEventKind, TimeMaintenanceEvent } from '../data/timekeeping'
import { formatOperationalDateTime } from '../lib/time'
import { formatUsDateKey } from './timeRules'
import { duration } from './assignmentRepair'
import { missingEndpoint, summarizeTimecard, type CardPunch, type previewTimecard } from './timecardPreview'
import './TimecardTimeline.css'

const labels: Record<TimeEventKind, string> = {
  clock_in: 'Clock-in', clock_out: 'Clock-out', break_start: 'Break start', break_end: 'Break end',
}

function stamp(punch: CardPunch) {
  return labels[punch.kind] + ' · ' + formatOperationalDateTime(punch.effectiveAt, { includeTimeZoneName: true })
}

export function PunchButton({ event, busy, onCorrect }: {
  event: TimeMaintenanceEvent; busy: boolean; onCorrect: (event: TimeMaintenanceEvent) => void
}) {
  return <button disabled={busy} type="button" className="secondary-button secondary-button--small" onClick={() => onCorrect(event)}>
    {event.voided && 'Review restore · '}{stamp(event)}{event.latestAction === 'automatic_clock_out' ? ' · Automatic' : ''}
  </button>
}

export function TimecardTimeline({ groups, busy, onCorrect, onFill }: {
  groups: TimeMaintenanceEvent[][]
  busy: boolean
  onCorrect: (event: TimeMaintenanceEvent) => void
  onFill: (event: TimeMaintenanceEvent, kind: TimeEventKind) => void
}) {
  if (!groups.length) return null
  return <section className="timecard-timeline" aria-label="Current timecards">
    <div><h3>Current timecards</h3><small>Mountain time · Select a punch to correct it. Only add verified missing time.</small></div>
    {groups.map((group) => {
      const first = group[0]
      const missing = missingEndpoint(group)
      const { minutes } = summarizeTimecard(group)
      return <article key={first.occurrenceKey}>
        <div className="timecard-timeline__title">
          <strong>{formatUsDateKey(first.operationalDate)} · {first.locationName}</strong>
          <span className={'payroll-status payroll-status--' + (minutes === null ? 'hold' : 'ready')}>
            {minutes === null ? 'Review sequence' : duration(minutes) + ' worked'}
          </span>
        </div>
        <div className="timecard-timeline__actions">
          {group.map(event => <PunchButton key={event.id} event={event} busy={busy} onCorrect={onCorrect} />)}
          {missing ? <button type="button" className="secondary-button secondary-button--small" disabled={busy} onClick={() => onFill(first, missing)}>
            Add missing {labels[missing].toLowerCase()}
          </button> : null}
        </div>
      </article>
    })}
  </section>
}

type Preview = ReturnType<typeof previewTimecard>

function Line({ label, items }: { label: string; items: CardPunch[] }) {
  return <div className="timecard-change__line">
    <strong>{label}</strong>
    <span>{items.length ? items.map(stamp).join(' → ') : 'No active punches'}</span>
  </div>
}

export function TimecardChangePreview({ preview, error, title, original }: {
  preview: Preview | null
  error?: string | null
  title: string
  original?: TimeMaintenanceEvent
}) {
  if (!error && !preview) return null
  return <div className="timecard-change" aria-live="polite">
    <strong>{title}</strong>
    {original ? <Line label="Selected" items={[original]} /> : null}
    {preview ? <>
      <Line label="Before" items={preview.current} />
      <Line label="After" items={preview.next} />
      {preview.minutes !== null && !preview.blocker ? <strong>Estimated worked time: {duration(preview.minutes)}</strong> : null}
      {preview.warnings.map((warning) => <span key={warning}>{warning}</span>)}
      <small>Check the date and AM/PM. Preview includes loaded punches only. Verify pay and overtime after saving.</small>
    </> : null}
    {error || preview?.blocker ? <strong role="alert" className="field-error">{error || preview?.blocker}</strong> : null}
  </div>
}
