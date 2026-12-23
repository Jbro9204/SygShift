import { onlineManager, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  cancelApprovedTimeOff, endApprovedTimeOffNow, getTimeOffRequestPage,
  type TimeOffPageCursor, type TimeOffRequest,
} from '../data/requests'
import { schedulerCheck } from '../lib/schedulerCheck'
import { formatOperationalDateTime } from '../lib/time'
import { ModalDialog } from './ModalDialog'
import { ReleaseLeaveDatesDialog } from './ReleaseLeaveDatesDialog'
import { leavePeriods, type DateRelease } from '../schedule/leaveDates'

type ShiftWindow = { startsAt: string; endsAt: string }
type Props = ShiftWindow & {
  additionalWindows?: ShiftWindow[]
  weekOnly?: boolean
  viewerId: string
  employeeId: string
  employeeName: string
  employeeNumber?: string | null
  coverageSummary?: string
  onClose: () => void
  onResolved: () => Promise<void>
}

function dateLabel(value: string) {
  return value.replace(/^(\d{4})-(\d\d)-(\d\d)$/, '$2/$3/$1')
}

// Never cache leave notes, decision notes, or other employees' search results in the Scheduler.
function matchingLeave(row: TimeOffRequest, props: Props) {
  if (row.employee_id !== props.employeeId || row.status !== 'approved' || row.earlyReturn || row.cancellation) return null
  const context = row.cancellationContext
  if (!context || row.cancellationContextUnavailable || !(Date.parse(context.startsAt) < Date.parse(context.endsAt))) {
    throw new Error('Leave window unavailable.')
  }
  if (![props, ...(props.additionalWindows ?? [])].some(window =>
    (context.remaining ?? [context]).some(period =>
      Date.parse(window.startsAt) < Date.parse(period.endsAt) && Date.parse(window.endsAt) > Date.parse(period.startsAt)),
  )) return null
  const action = context.blockReason ? null : context.phase === 'future' && context.canCancel ? 'cancel'
    : context.phase === 'in_progress' && context.canEndNow ? 'end' : null
  const dates = row.starts_on === row.ends_on ? dateLabel(row.starts_on)
    : dateLabel(row.starts_on) + ' – ' + dateLabel(row.ends_on)
  const options = { includeTimeZoneName: true, timeZone: context.timeZone }
  const label = context.released?.length && context.remaining
    ? leavePeriods(context.remaining) + ' · All day · ' + context.timeZone
    : row.partial_day_start || row.partial_day_end
    ? formatOperationalDateTime(context.startsAt, options) + ' – ' + formatOperationalDateTime(context.endsAt, options)
    : dates + ' · All day · ' + context.timeZone
  const kind = row.request_type === 'paid_vacation' ? 'Paid vacation' : row.request_type === 'sick_time' ? 'Sick time'
    : row.request_type === 'unpaid_time_off' ? 'Unpaid time off' : 'Approved time off'
  const version = JSON.stringify([row.id, row.updated_at, action, context.startsAt, context.endsAt, context.revision, kind, label])
  return { id: row.id, action, version, label, kind, context, blockReason: context.blockReason }
}

type Leave = NonNullable<ReturnType<typeof matchingLeave>>

async function getConflicts(props: Props, signal: AbortSignal) {
  const search = props.employeeNumber?.trim() || props.employeeName.trim()
  if (!search || !props.viewerId || !props.employeeId || ![props, ...(props.additionalWindows ?? [])]
    .every(window => Date.parse(window.startsAt) < Date.parse(window.endsAt))) throw new Error('Invalid selection.')
  const result: Leave[] = []
  let cursor: TimeOffPageCursor | null = null
  do {
    const page = await getTimeOffRequestPage({
      employeeId: props.viewerId, search, bucket: 'history', status: 'approved', limit: 50, cursor, signal,
    })
    if (!page.permissions.canManage || page.employeeId !== props.viewerId) throw new Error('Access changed.')
    for (const row of page.items) {
      const match = matchingLeave(row, props)
      if (match) result.push(match)
    }
    if (page.page.nextCursor && page.page.nextCursor.id === cursor?.id) throw new Error('Invalid page.')
    cursor = page.page.nextCursor
  } while (cursor)
  return result
}

export function SchedulerTimeOffDialog(props: Props) {
  const { employeeId, viewerId, startsAt, endsAt, additionalWindows, employeeNumber, employeeName } = props
  const scope = JSON.stringify([employeeId, viewerId, startsAt, endsAt, additionalWindows, employeeNumber, employeeName, props.weekOnly])
  return createPortal(<LeaveReview key={scope} {...props} />, document.body)
}

function LeaveReview(props: Props) {
  const { viewerId, employeeId, employeeName, employeeNumber, coverageSummary, onResolved, onClose } = props
  const client = useQueryClient()
  const [selection, setSelection] = useState<Leave | null>(null)
  const [release, setRelease] = useState<DateRelease | null>(null)
  const [note, setNote] = useState('')
  const [refreshFailed, setRefreshFailed] = useState(false)
  const confirming = useRef<AbortController | null>(null)
  useEffect(() => () => confirming.current?.abort(), [])
  const self = viewerId === employeeId
  const queryKey = ['scheduler-time-off', viewerId, employeeId, employeeNumber, employeeName, props.startsAt, props.endsAt, props.additionalWindows]
  const query = useQuery({
    queryKey,
    queryFn: ({ signal }) => schedulerCheck(signal, requestSignal => getConflicts(props, requestSignal)),
    enabled: !self, retry: false, gcTime: 0, staleTime: 0,
  })
  const change = useMutation({
    // Never queue a leave change for automatic execution after reconnect.
    networkMode: 'always', retry: false, gcTime: 0,
    mutationFn: async (leave: Leave) => {
      const controller = confirming.current
      if (!controller || !onlineManager.isOnline()) throw new Error('Confirmation required.')
      const page = await schedulerCheck(controller.signal, signal =>
        getTimeOffRequestPage({ employeeId: viewerId, requestId: leave.id, signal }))
      const fresh = page.items.length === 1 && page.permissions.canManage && page.employeeId === viewerId
        ? matchingLeave(page.items[0], props) : null
      if (controller.signal.aborted || !onlineManager.isOnline() || !fresh?.action || fresh.version !== leave.version || self || !note.trim()) throw new Error('Request changed.')
      const update = fresh.action === 'end' ? endApprovedTimeOffNow : cancelApprovedTimeOff
      await update(fresh.id, note.trim())
    },
    onSettled: async () => {
      const results = await Promise.allSettled([
        client.invalidateQueries({ queryKey, exact: true }, { throwOnError: true }), Promise.resolve().then(onResolved),
        ...['request-center', 'time-off-request-page', 'time-off-request-context', 'open-opportunities',
          'personal-schedule-range', 'attendance-report', 'accountability-workspace', 'daily-attendance-review',
          'time-command-attendance-summary'].map(key => client.invalidateQueries({ queryKey: [key] })),
      ])
      setRefreshFailed(!onlineManager.isOnline() || results.some(result => result.status === 'rejected'))
      confirming.current = null
    },
  })
  const end = selection?.action === 'end'
  const pending = change.isPending
  const verified = query.isSuccess && query.fetchStatus === 'idle' && query.data.some(item => item.version === selection?.version)
  const confirm = () => {
    if (!selection || !verified || pending || confirming.current || !note.trim()) return
    confirming.current = new AbortController()
    change.mutate(selection)
  }
  const back = () => {
    change.reset()
    setSelection(null)
    setNote('')
  }

  if (release) return <ReleaseLeaveDatesDialog target={release} viewerId={viewerId}
    onClose={() => setRelease(null)} onResolved={onResolved} />
  return (
    <ModalDialog title="Manage time off" eyebrow="Scheduler" description={[employeeName, employeeNumber].filter(Boolean).join(' · ')}
      busy={pending} busyLabel="Verifying time off and refreshing availability…" onClose={onClose}>
      <div className="time-off-review-form">
        {self ? <p className="form-note">Another authorized reviewer must change your approved time off.</p>
          : change.isSuccess ? (
            <div role="status">
              <strong>{end ? 'Leave ended.' : 'Time off canceled.'}</strong>
              <p>{selection?.label}</p>
              <p>History retained. Check availability and coverage, then assign the shift and publish separately.</p>
              {query.isError || refreshFailed ? <p>Refresh the roster before assigning. Availability could not be rechecked.</p>
                : query.data?.length ? <p>Other approved time off still overlaps this selection.</p> : null}
            </div>
          ) : (
            <>
              {coverageSummary && <p className="form-note">{coverageSummary}</p>}
              {query.isPaused && <p role="status">Offline. Reconnect to verify time off. No change will be queued.</p>}
              {query.isFetching && !pending && <p role="status">Checking approved time off…</p>}
              {query.isError && <div className="inline-alert" role="alert">Could not verify approved time off. Check your HR access and MFA, or review the request under Workforce → Time Off.</div>}
              {selection ? (
                <>
                  <div className="time-off-record__header"><div><h3>{selection.kind}</h3><p>{selection.label}</p></div></div>
                  <p className="form-note">{end
                    ? 'Only the remaining leave ends, starting when you confirm. Earlier leave stays on record. To keep later dates approved, go back and release selected dates instead.'
                    : selection.context.released?.length
                      ? 'This cancels all remaining approved dates shown above, even outside this week. Previously released dates stay in history.'
                      : 'This cancels the entire request shown above, even outside this week. Confirm the employee no longer needs any of these dates.'} Your reason and the original approval stay in history. No shifts will be assigned or published.</p>
                  <label className="field-stack"><span>{end ? 'Early-return reason' : 'Cancellation reason'}</span>
                    <textarea required rows={3} maxLength={2000} disabled={pending} value={note} onChange={event => setNote(event.target.value)} />
                  </label>
                  {change.isError && <div className="inline-alert" role="alert">The change could not be confirmed. Check the latest time-off status before retrying.</div>}
                  {!verified && !pending && query.isSuccess && !query.isFetching && <p role="status">This request changed. Go back to review the latest dates and actions.</p>}
                </>
              ) : query.isSuccess && !query.isFetching ? (
                <>
                  {!query.data.length && <p role="status">No matching approved time off found. Recheck the roster for other restrictions before assigning.</p>}
                  {query.data.map(leave => (
                    <article className="time-off-record" key={leave.id}>
                      <div className="time-off-record__header"><div><h3>{leave.kind}</h3><p>{leave.label}</p></div></div>
                      {leave.action === 'end' && <p className="form-note">End leave now means the employee is returning immediately. It releases all unused leave on this request.</p>}
                      {leave.action === 'cancel' && leave.context.released?.length
                        ? <p className="form-note">Only future leave remains. Cancel approved time off to release all remaining dates.</p>
                        : leave.action === 'cancel' && leave.context.canReleaseDates && <p className="form-note">This leave has not started. Release just the dates you need, or cancel the entire request.</p>}
                      <div className="time-off-record__actions">
                        {leave.context.canReleaseDates && <button type="button" className="primary-action"
                          onClick={() => setRelease({ id: leave.id, employeeId, name: employeeName, context: leave.context })}>Release selected dates</button>}
                        {leave.action ? <button className="secondary-button" type="button" onClick={() => setSelection(leave)}>
                          {leave.action === 'end' ? 'End leave now' : 'Cancel approved time off'}
                        </button> : <p className="form-note">{leave.blockReason ?? 'Ask HR to review this request before making changes.'}</p>}
                      </div>
                    </article>
                  ))}
                </>
              ) : null}
            </>
          )}
        <div className="modal-actions">
          {selection && !change.isSuccess ? <button className="secondary-button" type="button" disabled={pending} onClick={back}>Back to requests</button>
            : <button className="secondary-button" type="button" onClick={onClose}>{props.weekOnly ? 'Back to schedule' : 'Back to shift'}</button>}
          {!self && (query.isError || change.isError || (!selection && !query.data?.length)) &&
            <button className="secondary-button" type="button" disabled={pending || query.isFetching} onClick={() => void query.refetch()}>Refresh requests</button>}
          {selection && !change.isSuccess && <button className="primary-action danger-primary" type="button"
            disabled={pending || !verified || !note.trim()} onClick={confirm}>
            {end ? 'Confirm end leave now' : 'Confirm cancellation'}
          </button>}
          {change.isSuccess && !!query.data?.length && <button className="primary-action" type="button" onClick={back}>Review remaining time off</button>}
        </div>
      </div>
    </ModalDialog>
  )
}
