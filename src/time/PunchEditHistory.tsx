import { useState } from 'react'
import { ModalDialog } from '../components/ModalDialog'
import type { TimeEventKind, TimeMaintenanceEvent } from '../data/timekeeping'
import { formatOperationalDateTime } from '../lib/time'
import './TimecardTimeline.css'

const punchNames: Record<TimeEventKind, string> = {
  clock_in: 'Clock-in', clock_out: 'Clock-out', break_start: 'Break start', break_end: 'Break end',
}
const actionNames = new Map([
  ['correction', 'Punch corrected'], ['void', 'Punch voided'], ['matching_request', 'Matching request approved'],
  ['manual_add', 'Manual punch added'], ['automatic_clock_out', 'Automatic clock-out'],
  ['location_update', 'Location updated'], ['site_post_update', 'Site/Post updated'],
  ['work_type_update', 'Work type updated'], ['payroll_category_update', 'Payroll category updated'],
])

function stamp(at: string) {
  return formatOperationalDateTime(at, { includeTimeZoneName: true })
}

function snapshot(kind: TimeEventKind, at: string) {
  return punchNames[kind] + ' · ' + stamp(at)
}

// Rows arrive in approval order. A kind-only adjustment must carry forward
// the prior corrected time, not the original timestamp. Notes and matching
// request decisions never advance the punch.
function edits(event: TimeMaintenanceEvent) {
  let kind = event.recordedKind ?? event.kind
  let at = event.recordedAt
  return (event.editHistory ?? []).map((item) => {
    const before = snapshot(kind, at)
    if (item.action === 'correction') {
      kind = item.kind ?? kind
      at = item.time ?? at
    }
    const after = item.action === 'void' ? 'Voided' : item.action === 'correction' ? snapshot(kind, at) : null
    return { ...item, before, after }
  })
}

export function PunchEditHistory({ event }: { event: TimeMaintenanceEvent }) {
  const [open, setOpen] = useState(false)
  const count = event.editHistory?.length ?? 0
  if (!count) return event.latestNote ? <small>{event.latestNote}</small> : null
  return <>
    <button type="button" className="secondary-button secondary-button--small" onClick={() => setOpen(true)}
      aria-label={'Edit history (' + count + ') · ' + snapshot(event.kind, event.effectiveAt)}>
      Edit history ({count})
    </button>
    {open && <ModalDialog title="Punch edit history" eyebrow={event.employeeName} onClose={() => setOpen(false)}
      description={event.locationName + ' · Mountain time · Oldest to newest'}>
      <section className="timecard-timeline" aria-label="Punch changes">
        <article>
          <strong>Original punch</strong>
          <div>{snapshot(event.recordedKind ?? event.kind, event.recordedAt)}</div>
          <small>{event.createdByName ?? event.source.replaceAll('_', ' ')}</small>
        </article>
        {edits(event).map((item, index) => (
          <article key={item.at + ':' + index}>
            <strong>{actionNames.get(item.action) ?? item.action.replaceAll('_', ' ')}</strong>
            <small>{item.by ?? (item.action === 'automatic_clock_out' ? 'System' : 'Editor not recorded')} · {stamp(item.at)}</small>
            {item.after && <>
              <div className="timecard-change__line"><strong>Before</strong><div>{item.before}</div></div>
              <div className="timecard-change__line"><strong>After</strong><div>{item.after}</div></div>
            </>}
            <div>{item.reason || 'No note recorded.'}</div>
            {item.decision && <small>{item.decision}</small>}
          </article>
        ))}
      </section>
    </ModalDialog>}
  </>
}
