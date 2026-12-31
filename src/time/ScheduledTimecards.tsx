import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import type { TimeMaintenanceEvent } from '../data/timekeeping'
import { getShiftRepair, type ShiftRepair } from '../data/timeOperations'
import { isContinentalUsTimeZone } from '../lib/usTimeZones'
import { AssignmentRepairDialog } from './AssignmentRepairDialog'
import { assignmentWindow, duration, missingKinds, repairBlocker, type Assignment } from './assignmentRepair'
import { PunchButton } from './TimecardTimeline'
import { summarizeTimecard, timecardShiftId } from './timecardPreview'
import { formatUsDateKey } from './timeRules'

interface Props {
  assignments: Assignment[]
  groups: TimeMaintenanceEvent[][]
  voidedEvents?: TimeMaintenanceEvent[]
  day: string
  managerId: string
  employeeName: string
  zone?: string | null
  canCreate: boolean
  busy: boolean
  ambiguous: boolean
  focus?: { shiftId?: string | null; scheduledStartsAt?: string | null; scheduledEndsAt?: string | null }
  onCorrect: (event: TimeMaintenanceEvent) => void
  onSaved: (message: string) => void
  refresh: () => Promise<void>
}

export function ScheduledTimecards(props: Props) {
  const { assignments, day, groups } = props
  if (!assignments.length) return null
  const summaries = groups.filter(group => group[0].operationalDate === day).map(summarizeTimecard)
  const total = summaries.reduce((sum, item) => sum + (item.minutes ?? 0), 0)
  const spans = summaries.flatMap(item => item.spans).sort((a, b) => a.start - b.start)
  const conflict = spans.some((span, i) => i > 0 && spans[i - 1].end > span.start)
  const staleFocus = props.focus?.shiftId && !assignments.some(shift => shift.shiftId === props.focus?.shiftId)
  return <section className="timecard-timeline" aria-label="Scheduled assignments">
    <div>
      <h3>{formatUsDateKey(day)} · Scheduled assignments</h3>
      <small>Workday and punches in Mountain time. {conflict ? 'Overlapping punches need review.'
        : 'Complete records: ' + duration(total) + ' worked, excluding unpaid breaks.'}</small>
    </div>
    {staleFocus ? <p role="alert">The selected shift does not match a current assignment. Check the schedule and original punches.</p> : null}
    {assignments.map(shift => <ScheduledCard {...props} key={shift.shiftId} shift={shift} staleFocus={Boolean(staleFocus)} />)}
  </section>
}

function ScheduledCard(props: Props & { shift: Assignment; staleFocus: boolean }) {
  const { shift, groups, day, zone, managerId, focus, busy } = props
  const [editing, setEditing] = useState<{ snapshot: ShiftRepair; zone: string; original: TimeMaintenanceEvent[] } | null>(null)
  const group = groups.filter(events => timecardShiftId(events[0]) === shift.shiftId).flat()
  // Evidence only: never mix voids into the current ledger or repair preview.
  const voids = props.voidedEvents?.filter(event => event.voided && event.operationalDate === day
    && event.employeeId === shift.employeeId && timecardShiftId(event) === shift.shiftId) ?? []
  const mismatched = groups.some(events => events.some(p =>
    (p.shiftId === shift.shiftId || timecardShiftId(p) === shift.shiftId)
    && (p.shiftId !== timecardShiftId(p) || p.operationalDate !== day)))
  const { minutes } = summarizeTimecard(group)
  const missing = missingKinds(group)
  const pair = missing.length === 2
  const wrongWindow = focus?.shiftId === shift.shiftId
    && ((focus.scheduledStartsAt && Date.parse(focus.scheduledStartsAt) !== Date.parse(shift.startsAt))
      || (focus.scheduledEndsAt && Date.parse(focus.scheduledEndsAt) !== Date.parse(shift.endsAt)))
  const issue = props.staleFocus || wrongWindow || mismatched
    ? 'Review the assignment and prior corrections. The selected shift or punch link does not match.'
    : props.ambiguous ? 'Select the original punch or open the exact assignment in Team Attendance.'
    : focus?.shiftId && focus.shiftId !== shift.shiftId ? 'Open this assignment from its own review to add time.'
    : managerId === shift.employeeId ? 'Another time manager must review your own assignment.'
    : pair && !props.canCreate ? 'A manager with manual entry permission must verify both punches.'
    : !isContinentalUsTimeZone(zone) ? 'Verify the employee’s time zone before adding time.'
    : ''
  const check = useQuery({
    enabled: missing.length > 0 && !issue,
    queryKey: ['time-shift-repair', managerId, shift.employeeId, day, shift.shiftId],
    queryFn: () => getShiftRepair(shift.employeeId, day, shift.shiftId),
    retry: false,
    staleTime: 15_000,
    refetchInterval: 30_000,
  })
  const current = check.data
  const disabled = issue || (check.isError ? 'Could not verify this assignment. Review the schedule and reload the timecard.'
    : !current ? 'Checking the assignment, punches and payroll locks…' : repairBlocker(shift, day, group, current, voids))
  const label = pair ? 'Add missing shift' : missing[0] === 'clock_in' ? 'Add missing clock-in' : 'Add missing clock-out'
  return <article>
    <div className="timecard-timeline__title">
      <strong>{shift.location} · #{shift.shiftId.slice(0, 8)}</strong>
      <span className={'payroll-status payroll-status--' + (minutes === null ? 'hold' : 'ready')}>
        {pair ? (voids.length ? 'No effective punches' : 'No punches') : minutes === null ? 'Review sequence' : duration(minutes) + ' worked'}
      </span>
    </div>
    <span>Scheduled · {assignmentWindow(shift)}</span>
    <div className="timecard-timeline__actions">
      {group.map(event => <PunchButton key={event.id} event={event} busy={busy} onCorrect={props.onCorrect} />)}
      {missing.length ? <button type="button" className="secondary-button secondary-button--small"
        disabled={busy || Boolean(disabled)} onClick={() => {
          if (current && !disabled && zone) setEditing({ snapshot: current, zone, original: group })
        }}>{label}</button> : null}
    </div>
    {voids.length > 0 && <details>
      <summary>Voided punches · {voids.length} excluded from worked time</summary>
      <p>Verify the original and check for a replacement before restoring. Do not add the same time twice.</p>
      <div className="timecard-timeline__actions">
        {voids.map(event => <PunchButton key={event.id} event={event} busy={busy} onCorrect={props.onCorrect} />)}
      </div>
    </details>}
    {missing.length ? (pair || disabled ? <small>{pair ? 'Missing clock-in and clock-out. ' : ''}{disabled}</small> : null)
      : mismatched || minutes === null ? <small>Review the assignment and original punch sequence before correcting time.</small> : null}
    {editing ? <AssignmentRepairDialog shift={shift} group={editing.original} groups={groups}
      employeeName={props.employeeName} zone={editing.zone} snapshot={editing.snapshot}
      changed={busy || Boolean(disabled) || editing.zone !== zone || editing.snapshot.version !== current?.version}
      onClose={() => setEditing(null)} onSaved={props.onSaved} refresh={props.refresh} /> : null}
  </article>
}
