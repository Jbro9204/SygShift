import { useContext, useState } from 'react'
import { hasLeaveConflict, LeaveReviewContext, shiftWindow, type LeaveTarget } from '../schedule/leaveReview'
import { rosterFilters, type GuardView, type GuardFilter } from '../schedule/schedulerView'
import { Search, ShieldCheck } from 'lucide-react'
import { compareScheduleBuilderEmployeesByFirstName, scheduleEmployeeName, type ScheduleBuilderEmployee } from '../data/schedule'
import { useSaveClearance, type RosterData, type RosterEmployee, type RosterQuery } from '../data/schedulerRoster'
import { hourLabel } from '../lib/schedulerCheck'
import { formatPersonalShiftRange } from '../lib/shiftDisplay'
import './SchedulerRoster.css'

const badge = { default: 'Site default', approved: 'Approved', preferred: 'Preferred', restricted: 'Blocked' }
const smallButton = 'secondary-button secondary-button--small'

function usDate(key: string) {
  const [year, month, day] = key.split('-')
  return [month, day, year].join('/')
}

function projectedWeeks(row: RosterEmployee) {
  const preview = row.projection
  if (!preview) return []
  return preview.affectedWeeks?.length
    ? [...preview.affectedWeeks].sort((a, b) => a.weekStartsOn.localeCompare(b.weekStartsOn))
    : [preview]
}

function hourSummary(row: RosterEmployee, weekKey: string) {
  const weeks = projectedWeeks(row)
  const total = hourLabel(row.currentMinutes) + (row.overtimeMinutes ? ' (' + hourLabel(row.overtimeMinutes) + ' OT)' : '')
  if (!weeks.length) return total
  const projected = weeks.map((week) => [
    (weeks.length > 1 || week.weekStartsOn !== weekKey) && usDate(week.weekStartsOn),
    hourLabel(week.resultingMinutes) + ' projected',
    week.additionalOvertimeMinutes != null && '+' + hourLabel(week.additionalOvertimeMinutes) + ' OT',
  ].filter(Boolean).join(' ')).join(' · ')
  return total + ' → ' + projected
}

function siteDetails(row: RosterEmployee) {
  return [
    row.guardLicenseNumber === null ? 'No BFN on file' : row.guardLicenseNumber && 'BFN ' + row.guardLicenseNumber,
    row.status !== 'default' && badge[row.status],
    row.trained && 'Site trained',
    row.expiresOn && (row.expired ? 'Expired ' : 'Through ') + usDate(row.expiresOn),
    row.hasWorkedHere && 'Previously scheduled here',
    !row.fieldStaff && 'Non-field role',
  ].filter(Boolean).join(' · ')
}

function eligible(row: RosterEmployee) {
  return row.qualified && !row.blockers.length
}

function ConflictLinks({ row, name }: { row: RosterEmployee; name: string }) {
  return row.overlaps?.map(item => {
    const query = new URLSearchParams({
      week: item.week, conflict: item.shiftId, revision: String(item.revision), state: item.status,
    })
    return <div key={item.shiftId}>
      <strong>{name} · {item.location}</strong>
      <p>{formatPersonalShiftRange(item.startsAt, item.endsAt, item.timeZone, item.timeZone)} · {item.status} revision {item.revision}</p>
      <a href={'/scheduler?' + query} target="_blank" rel="noopener noreferrer">Review conflicting shift in Scheduler (new tab)</a>
    </div>
  })
}

function orderedRows(roster: RosterQuery, employees: ScheduleBuilderEmployee[], selectedId?: string) {
  return employees.flatMap((employee) => {
    const row = roster.byId.get(employee.id)
    return row && (roster.showAll || eligible(row) || employee.id === selectedId) ? [{ employee, row }] : []
  }).sort((a, b) => a.row.currentMinutes - b.row.currentMinutes
    || compareScheduleBuilderEmployeesByFirstName(a.employee, b.employee))
}

function ShowAll({ roster }: { roster: RosterQuery }) {
  return (
    <button aria-pressed={roster.showAll} className={smallButton} onClick={() => roster.setShowAll(!roster.showAll)} type="button">
      {roster.showAll ? 'Eligible only' : 'Show all'}
    </button>
  )
}

function RosterFeedback({ roster }: { roster: RosterQuery }) {
  if (roster.isPaused) return <span className="scheduler-muted" role="status">Offline. Reconnect to verify eligibility.</span>
  if (roster.isError) return (
    <div className="roster-line" role="alert">
      <span className="scheduler-save-error">{roster.error?.message}</span>
      <button className={smallButton} disabled={roster.isFetching} onClick={() => void roster.refetch()} type="button">Retry roster</button>
    </div>
  )
  if (roster.isFetching) return <span className="scheduler-muted" role="status">Checking eligibility…</span>
  if (!roster.data) return <span className="scheduler-muted">Choose a shift or site to check eligibility.</span>
  return null
}

interface PickerProps {
  roster: RosterQuery
  selectedId: string
}

export function RosterOptions({ roster, employees, selectedId, label }: PickerProps & {
  employees: ScheduleBuilderEmployee[]
  label: (employee: ScheduleBuilderEmployee) => string
}) {
  const current = employees.find(({ id }) => id === selectedId)
  return (
    <>
      {selectedId && (!current || !roster.byId.has(selectedId)) ? (
        <option disabled value={selectedId}>{current ? label(current) : 'Current employee'} · Eligibility unverified</option>
      ) : null}
      {orderedRows(roster, employees, selectedId).map(({ row, employee }) => (
        <option disabled={row.blockers.length > 0} key={employee.id} value={employee.id}>
          {[scheduleEmployeeName(employee), hourSummary(row, roster.weekKey), ...row.blockers, ...row.warnings, siteDetails(row),
            employee.employee_number, employee.has_armed_guard_credential && 'Armed credential',
            employee.employment_type].filter(Boolean).join(' · ')}
        </option>
      ))}
    </>
  )
}

export function ManageTimeOff({ target, disabled, showName }: {
  target: LeaveTarget
  disabled?: boolean
  showName?: boolean
}) {
  const review = useContext(LeaveReviewContext)
  if (!review || review.viewerId === target.employee.id || !target.windows.length) return null
  const name = scheduleEmployeeName(target.employee)
  return <button type="button" className={smallButton} disabled={disabled}
    aria-label={'Manage time off for ' + name} onClick={() => review.open(target)}>
    Manage time off{showName ? ' · ' + name : ''}
  </button>
}

export function RosterStatus({ roster, selectedId, employees, leaveTarget, saving }: PickerProps & {
  employees?: ScheduleBuilderEmployee[]
  leaveTarget?: (employee: ScheduleBuilderEmployee) => LeaveTarget | null
  saving?: boolean
}) {
  const row = roster.byId.get(selectedId)
  const review = useContext(LeaveReviewContext)
  const blocked = review && leaveTarget && roster.hasShift && roster.data
    ? (employees ?? []).filter(employee => employee.id !== review.viewerId &&
        hasLeaveConflict(roster.byId.get(employee.id)?.blockers ?? []))
    : []
  const conflicts = !roster.isFetching && roster.hasShift && roster.data
    ? (employees ?? []).filter(person => roster.byId.get(person.id)?.overlaps?.length)
    : []
  return (
    <div className="roster-picker">
      <RosterFeedback roster={roster} />
      {roster.data ? (
        <div className="roster-line">
          <ShowAll roster={roster} />
          <span className="scheduler-muted">Fewest hours first · Sun–Sat, all sites</span>
        </div>
      ) : null}
      {blocked.length > 0 && (
        <div className="roster-line">
          <span className="scheduler-muted">Approved time off · {blocked.map(person => scheduleEmployeeName(person)).join(', ')}</span>
          {blocked.map(employee => {
            if (!roster.showAll && employee.id !== selectedId && blocked.length > 1) return null
            const target = leaveTarget?.(employee)
            return target ? <ManageTimeOff key={employee.id} target={target} showName disabled={saving || roster.isFetching} /> : null
          })}
          {!roster.showAll && blocked.length > 1 && <span className="scheduler-muted">Choose Show all to manage time off.</span>}
        </div>
      )}
      {conflicts.length > 0 && <details>
        <summary>Overlapping assignments · {conflicts.map(person => scheduleEmployeeName(person)).join(', ')}</summary>
        <p>Review the other shift before moving or replacing coverage. Recheck this roster after any change.</p>
        {conflicts.map(person => <ConflictLinks key={person.id} name={scheduleEmployeeName(person)} row={roster.byId.get(person.id)!} />)}
        <button type="button" className={smallButton} disabled={saving} onClick={() => void roster.refetch()}>Recheck roster</button>
      </details>}
      {row ? (
        <div aria-live="polite">
          <strong>{hourSummary(row, roster.weekKey)}</strong>
          <p className="scheduler-muted">{[siteDetails(row), ...row.warnings].filter(Boolean).join(' · ')}</p>
          {row.blockers.length ? <p className="scheduler-save-error">{row.blockers.join(' · ')}</p> : null}
        </div>
      ) : selectedId && roster.data ? <p className="scheduler-save-error">Employee not on the active roster.</p> : null}
    </div>
  )
}

interface RosterPanelProps {
  view: GuardView
  onViewChange: (view: GuardView) => void
  roster: RosterQuery
  employees: ScheduleBuilderEmployee[]
  siteName: string
  shiftLabel?: string
  opening?: LeaveTarget['shift']
  onAssign?: (employeeId: string) => void
  disabled?: boolean
}

function ClearanceControls({ roster, employees, siteName, siteId }: RosterPanelProps & { siteId: string }) {
  const save = useSaveClearance()
  const [open, setOpen] = useState(false)
  const [employeeId, setEmployeeId] = useState('')
  const [mode, setMode] = useState<RosterData['mode'] | null>(null)
  const row = roster.byId.get(employeeId)
  const busy = save.isPending || roster.isFetching
  return (
    <div className="roster-settings">
      <button aria-expanded={open} className={smallButton} disabled={save.isPending}
        onClick={() => { setOpen(!open); setMode(null); setEmployeeId(''); save.reset() }} type="button">
        <ShieldCheck aria-hidden="true" size={16} />{open ? 'Close site settings' : 'Manage site clearance'}
      </button>
      {open ? (
        <div className="roster-settings__body" onChange={() => save.reset()}>
          <strong>{siteName} · All weeks</strong>
          <div className="roster-line">
            <label className="field-stack">
              Site access
              <select disabled={busy} value={mode ?? roster.data?.mode}
                onChange={(event) => setMode(event.target.value as RosterData['mode'])}>
                <option value="standard">Standard</option>
                <option value="restricted">Restricted</option>
              </select>
            </label>
            <button className={smallButton} disabled={busy || !mode || mode === roster.data?.mode}
              onClick={() => mode && save.mutate({ siteId, mode })} type="button">
              {save.isPending && 'mode' in save.variables ? 'Saving access…' : 'Save site access'}
            </button>
          </div>
          <p className="scheduler-muted">
            Restricted sites require active approval or preferred status. Training alone does not grant access.
            Blocking applies in either mode.
          </p>
          <label className="field-stack">
            Employee clearance
            <select disabled={busy} onChange={(event) => setEmployeeId(event.target.value)} value={employeeId}>
              <option value="">Choose an employee</option>
              {employees.map((employee) => {
                const item = roster.byId.get(employee.id)
                return item ? (
                  <option key={employee.id} value={employee.id}>
                    {[scheduleEmployeeName(employee), employee.employee_number, badge[item.status], item.expired && 'Expired'].filter(Boolean).join(' · ')}
                  </option>
                ) : null
              })}
            </select>
          </label>
          {row ? (
            <form className="roster-line" key={[employeeId, row.status, row.trained, row.expiresOn].join(':')}
              onSubmit={(event) => {
                event.preventDefault()
                if (busy) return
                const form = new FormData(event.currentTarget)
                save.mutate({
                  siteId, employeeId,
                  status: form.get('status') as RosterEmployee['status'],
                  trained: form.has('trained'),
                  expiresOn: String(form.get('expiresOn') || '') || null,
                })
              }}>
              <label className="field-stack">
                Clearance
                <select defaultValue={row.status} disabled={busy} name="status">
                  {Object.entries(badge).map(([key, name]) => <option key={key} value={key}>{name}</option>)}
                </select>
              </label>
              <label className="field-stack">
                Last valid date (optional)
                <input defaultValue={row.expiresOn ?? ''} disabled={busy} name="expiresOn" type="date" />
              </label>
              <label className="check-field">
                <input defaultChecked={row.trained} disabled={busy} name="trained" type="checkbox" />
                Site trained
              </label>
              <button className="primary-action" disabled={busy} type="submit">
                {save.isPending && 'employeeId' in save.variables ? 'Saving clearance…' : 'Save clearance'}
              </button>
            </form>
          ) : null}
          {save.isError ? <p className="scheduler-save-error" role="alert">{save.error.message}</p> : null}
          {save.isSuccess ? <p className="scheduler-muted" role="status">{'mode' in save.variables ? 'Site access saved.' : 'Employee clearance saved.'}</p> : null}
        </div>
      ) : null}
    </div>
  )
}

function matches(filter: GuardFilter, row: RosterEmployee, employee: ScheduleBuilderEmployee) {
  switch (filter) {
    case 'Available': return row.available
    case 'No OT': return row.overtimeMinutes === 0 && projectedWeeks(row).every((week) => week.overtimeMinutes === 0)
    case 'Previous here': return row.hasWorkedHere
    case 'Site trained': return row.trained && !row.expired
    case 'Armed': return employee.has_armed_guard_credential
    case 'Qualified': return row.qualified
  }
}

function GuardList({ roster, employees, onAssign, disabled, view, onViewChange, opening }: RosterPanelProps) {
  const { search, filters, limit } = view
  const active = roster.hasShift ? filters : filters.filter(filter => filter !== 'Available')
  const needle = search.trim().toLowerCase()
  const rows = orderedRows(roster, employees).filter(({ row, employee }) => {
    const text = [scheduleEmployeeName(employee), employee.first_name, employee.last_name, employee.employee_number, employee.role, row.guardLicenseNumber].join(' ')
    return text.toLowerCase().includes(needle) && active.every((filter) => matches(filter, row, employee))
  })
  return (
    <>
      <div className="roster-line">
        <label className="scheduler-employee-search scheduler-employee-search--inline">
          <Search aria-hidden="true" size={17} />
          <input aria-label="Search eligible guards" onChange={(event) => onViewChange({ ...view, search: event.target.value, limit: 5 })}
            placeholder="Name, number, BFN or role" type="search" value={search} />
        </label>
        <div className="segmented-control" role="group" aria-label="Roster filters">
          {rosterFilters.map((filter) => {
            const checked = active.includes(filter)
            return (
              <button aria-pressed={checked} className={checked ? 'is-active' : ''} disabled={filter === 'Available' && !roster.hasShift}
                key={filter} onClick={() => {
                  onViewChange({ ...view, limit: 5,
                    filters: checked ? active.filter((name) => name !== filter) : [...active, filter] })
                }} type="button">{filter}</button>
            )
          })}
        </div>
        <ShowAll roster={roster} />
      </div>
      <div className="roster-line">
        <strong aria-live="polite">{rows.length} {roster.showAll ? 'matching' : 'eligible'}</strong>
        <span className="scheduler-muted">Fewest scheduled hours first · All sites · Sun–Sat, Denver · Week of {usDate(roster.weekKey)}</span>
      </div>
      {!rows.length ? <p className="scheduler-muted">No matches. Clear filters or show all employees to review eligibility.</p> : null}
      <ul className="roster-list">
        {rows.slice(0, limit).map(({ employee, row }) => {
          const name = scheduleEmployeeName(employee)
          const blocked = row.blockers.length > 0
          const needsReview = row.warnings.length > 0 || !row.qualified || !row.available
          return (
            <li key={employee.id}>
              <div>
                <strong>{name}</strong> <span className="scheduler-muted">{employee.employee_number}</span>
                <p className="scheduler-muted">
                  {[employee.has_armed_guard_credential && 'Armed credential',
                    row.qualified && 'Qualified', roster.hasShift && row.available && 'Available', siteDetails(row)].filter(Boolean).join(' · ')}
                </p>
                {blocked ? <p className="roster-blocked">{row.blockers.join(' · ')}</p> : null}
                {!roster.isFetching && <ConflictLinks row={row} name={name} />}
                {opening && hasLeaveConflict(row.blockers) && <ManageTimeOff
                  target={{ employee, shift: opening, windows: [shiftWindow(opening)] }} disabled={disabled || roster.isFetching} />}
                {row.warnings.length ? <p className="roster-warning">{row.warnings.join(' · ')}</p> : null}
              </div>
              <strong className="roster-hours">
                {hourSummary(row, roster.weekKey)}
                {row.overtimeMinutes > 0 ? (
                  <span className="status-badge status-badge--leave">{hourLabel(row.overtimeMinutes)} scheduled OT</span>
                ) : projectedWeeks(row).some((week) => week.overtimeMinutes > 0) ? (
                  <span className="status-badge status-badge--leave">Projected OT</span>
                ) : null}
              </strong>
              <span className={'status-badge status-badge--' + (blocked ? 'separated' : needsReview ? 'leave' : 'active')}>
                {blocked ? 'Blocked' : needsReview ? 'Review' : 'Eligible'}
              </span>
              {onAssign ? <button className={smallButton} disabled={disabled || roster.blocksSelection(employee.id)}
                aria-label={'Assign ' + name} onClick={() => onAssign(employee.id)} type="button">Assign</button> : null}
            </li>
          )
        })}
      </ul>
      {rows.length > limit ? (
        <button className={smallButton} onClick={() => onViewChange({ ...view, limit: limit + 10 })} type="button">Show more ({rows.length - limit} left)</button>
      ) : null}
    </>
  )
}

export function SchedulerRoster(props: RosterPanelProps) {
  const { roster, siteName, shiftLabel } = props
  const { data } = roster
  return (
    <section className="scheduler-roster" aria-label="Eligible guards">
      <div className="roster-line">
        <h3>Eligible guards · {siteName}</h3>
        {data?.siteId ? <span className="status-badge">{data.mode === 'restricted' ? 'Restricted site' : 'Standard site'}</span> : null}
        {shiftLabel ? <strong>{shiftLabel}</strong> : null}
      </div>
      <RosterFeedback roster={roster} />
      {data?.canManage && data.siteId ? <ClearanceControls key={'clearance:' + roster.scope} {...props} siteId={data.siteId} /> : null}
      {data ? <GuardList key={'guards:' + roster.scope} {...props} /> : null}
    </section>
  )
}
