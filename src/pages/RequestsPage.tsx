import { SygilantRelatedWork } from '../components/SygilantRelatedWork'
import { useRecoveredSearch } from '../hooks/useScopedRecovery'
import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useSearchParams } from 'react-router-dom'
import {
  CalendarCheck2,
  CalendarOff,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  CircleOff,
  ClipboardCheck,
  Clock3,
  DatabaseZap,
  FileText,
  History,
  Megaphone,
  Plus,
  Route,
  Search,
  ShieldAlert,
  TriangleAlert,
  Umbrella,
  UserCheck,
  UsersRound,
} from 'lucide-react'
import { DataStatePanel } from '../components/DataStatePanel'
import { ModalDialog } from '../components/ModalDialog'
import { ReleaseLeaveDatesDialog } from '../components/ReleaseLeaveDatesDialog'
import { leavePeriods, type DateRelease } from '../schedule/leaveDates'
import { TimeOffRequestModal, TimeOffReviewDialog } from '../components/TimeOffRequestModal'
import {
  cancelApprovedTimeOff,
  decideShiftRequest,
  endApprovedTimeOffNow,
  employeeName,
  getCallOffCoverageWorkspace,
  getRequestCenter,
  getTimeOffRequestPage,
  reportCallOff,
  resolveCallOffCoverage,
  requestShiftLocation,
  requestShiftTitle,
  withdrawTimeOff,
  type CallOffReport,
  type CallOffCoverageMode,
  type RequestShift,
  type ShiftWorkRequest,
  type TimeOffRequest,
  type TimeOffRequestKind,
  timeOffPageStatusSchema,
  type UpcomingAssignment,
} from '../data/requests'
import { isSupabaseConfigured } from '../lib/supabase'
import { formatDualTimeRange, OPERATIONAL_TIME_ZONE } from '../lib/time'
import { formatPersonalShiftRange } from '../lib/shiftDisplay'
import { isContinentalUsTimeZone } from '../lib/usTimeZones'
import { buildCoverageCandidateDirectory } from './coverageCandidates'
import { getSessionContextWithSignal } from '../data/auth'
import { useTimeOffPage } from './useTimeOffPage'

type RequestAction =
  | { kind: 'withdraw-time-off'; requestId: string }
  | { kind: 'cancel-time-off'; requestId: string; note: string }
  | { kind: 'end-time-off-now'; requestId: string; note: string }
  | { kind: 'report-call-off'; shiftId: string; reason: string }
  | { kind: 'decide-shift'; requestId: string; decision: 'approved' | 'declined'; note: string | null }

function useRequestAction() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async (action: RequestAction) => {
      switch (action.kind) {
        case 'withdraw-time-off': return withdrawTimeOff(action.requestId)
        case 'cancel-time-off': return cancelApprovedTimeOff(action.requestId, action.note)
        case 'end-time-off-now': return endApprovedTimeOffNow(action.requestId, action.note)
        case 'report-call-off': return reportCallOff(action.shiftId, action.reason)
        case 'decide-shift': return decideShiftRequest(action.requestId, action.decision, action.note)
      }
    },
    onMutate: async (action) => {
      if (action.kind !== 'decide-shift') return undefined

      await queryClient.cancelQueries({ queryKey: ['request-center'] })
      const previous = queryClient.getQueryData<Awaited<ReturnType<typeof getRequestCenter>>>(['request-center'])

      if (previous) {
        queryClient.setQueryData<Awaited<ReturnType<typeof getRequestCenter>>>(['request-center'], {
          ...previous,
          timeOff: previous.timeOff,
          shiftRequests: previous.shiftRequests.filter((request) => request.id !== action.requestId),
        })
      }

      return { previous }
    },
    onError: async (_error, action, context) => {
      if (context?.previous) {
        queryClient.setQueryData(['request-center'], context.previous)
      }
      if (action.kind === 'cancel-time-off' || action.kind === 'end-time-off-now') await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['request-center'] }),
        queryClient.invalidateQueries({ queryKey: ['time-off-request-page'] }),
      ])
    },
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['request-center'] }),
        queryClient.invalidateQueries({ queryKey: ['time-off-request-page'] }),
        queryClient.invalidateQueries({ queryKey: ['open-opportunities'] }),
        queryClient.invalidateQueries({ queryKey: ['weekly-schedule'] }),
        queryClient.invalidateQueries({ queryKey: ['personal-schedule-range'] }),
        queryClient.invalidateQueries({ queryKey: ['availability-workspace'] }),
        queryClient.invalidateQueries({ queryKey: ['scheduler-roster'] }),
        queryClient.invalidateQueries({ queryKey: ['time-off-request-context'] }),
        queryClient.invalidateQueries({ queryKey: ['attendance-report'] }),
        queryClient.invalidateQueries({ queryKey: ['accountability-workspace'] }),
        queryClient.invalidateQueries({ queryKey: ['daily-attendance-review'] }),
        queryClient.invalidateQueries({ queryKey: ['time-command-attendance-summary'] }),
      ])
    },
  })
}

function formatShiftDate(shift: RequestShift, employeeTimeZone: string | null): string {
  return formatPersonalShiftRange(shift.starts_at, shift.ends_at, shift.time_zone, employeeTimeZone)
}

function StatusBadge({ status }: { status: string }) {
  const labels: Record<string, string> = {
    approved: 'Approved',
    canceled: 'Canceled',
    declined: 'Declined',
    pending: 'Pending review',
    withdrawn: 'Withdrawn',
    ended_early: 'Ended early',
  }
  return <span className={`status-badge status-badge--${status === 'ended_early' ? 'canceled' : status}`}>{labels[status] ?? status.replaceAll('_', ' ')}</span>
}

function formatRequestDate(date: string): string {
  return new Intl.DateTimeFormat('en-US', {
    day: '2-digit',
    month: '2-digit',
    timeZone: OPERATIONAL_TIME_ZONE,
    year: 'numeric',
  }).format(new Date(`${date}T12:00:00Z`))
}

function formatRequestDateRange(request: Pick<TimeOffRequest, 'starts_on' | 'ends_on'>): string {
  const start = formatRequestDate(request.starts_on)
  const end = formatRequestDate(request.ends_on)
  return start === end ? start : `${start} – ${end}`
}

function formatSubmittedDate(value: string): string {
  return new Intl.DateTimeFormat('en-US', {
    day: '2-digit',
    month: '2-digit',
    timeZone: OPERATIONAL_TIME_ZONE,
    year: 'numeric',
  }).format(new Date(value))
}

function formatLeaveTimestamp(value: string, timeZone: string): string {
  const options: Intl.DateTimeFormatOptions = {
    month: '2-digit', day: '2-digit', year: 'numeric', hour: 'numeric', minute: '2-digit', timeZoneName: 'short',
  }
  try {
    return new Intl.DateTimeFormat('en-US', { ...options, timeZone }).format(new Date(value))
  } catch {
    return new Intl.DateTimeFormat('en-US', { ...options, timeZone: 'UTC' }).format(new Date(value))
  }
}

function timeOffDisplayStatus(request: TimeOffRequest): string {
  return request.earlyReturn ? 'ended_early' : request.status
}

function timeOffTypeLabel(value: TimeOffRequestKind | null): string {
  if (value === 'paid_vacation') return 'Paid vacation'
  if (value === 'sick_time') return 'Sick time'
  if (value === 'unpaid_time_off') return 'Unpaid time off'
  return 'Time off'
}

function requestedTimeLabel(minutes: number | null): string {
  if (minutes == null) return 'Calculated during review'
  const hours = minutes / 60
  return `${hours.toFixed(hours % 1 === 0 ? 0 : 1)} hr`
}

function timeOffDurationLabel(request: TimeOffRequest, affectedShiftCount: number): string {
  if (request.partial_day_start && request.partial_day_end) {
    return `${requestedTimeLabel(request.requested_minutes)} partial day`
  }
  const dayLabel = request.starts_on === request.ends_on ? 'Full day' : 'Multiple full days'
  if (affectedShiftCount === 0 || request.requested_minutes === 0) return `${dayLabel} · no scheduled hours affected`
  if (request.requested_minutes == null) return dayLabel
  return `${dayLabel} · ${requestedTimeLabel(request.requested_minutes)} scheduled`
}

interface PendingCallOff {
  assignment: UpcomingAssignment
  reason: string
}

function GuardCallOffForm({
  assignments,
  employeeTimeZone,
  onConfirm,
}: {
  assignments: UpcomingAssignment[]
  employeeTimeZone: string | null
  onConfirm: (pending: PendingCallOff) => void
}) {
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const assignment = assignments.find((item) => item.id === String(form.get('assignmentId')))
    if (!assignment) return
    onConfirm({ assignment, reason: String(form.get('reason')).trim() })
  }

  return (
    <section className="request-form-card request-form-card--urgent" aria-labelledby="call-off-form-title">
      <div className="request-card-heading">
        <TriangleAlert aria-hidden="true" size={24} />
        <div>
          <h2 id="call-off-form-title">Report a call-off</h2>
          <p>This is only for a current or upcoming shift already assigned to you.</p>
        </div>
      </div>
      <form className="request-form" onSubmit={submit}>
        <label className="field-stack">
          <span>Assigned shift</span>
          <select disabled={assignments.length === 0} name="assignmentId" required>
            <option value="">Select a shift</option>
            {assignments.map((assignment) => (
              <option value={assignment.id} key={assignment.id}>
                {requestShiftTitle(assignment.shift)} · {formatShiftDate(assignment.shift, employeeTimeZone)}
              </option>
            ))}
          </select>
        </label>
        <label className="field-stack">
          <span>Reason</span>
          <textarea disabled={assignments.length === 0} maxLength={2000} name="reason" required rows={3} />
        </label>
        {assignments.length === 0 ? <p className="form-note">You have no active assigned shifts to call off.</p> : null}
        <button className="secondary-button danger-button" disabled={assignments.length === 0} type="submit">
          Review call-off
        </button>
      </form>
    </section>
  )
}

function CallOffConfirmation({
  employeeTimeZone,
  pending,
  mutation,
  onClose,
}: {
  employeeTimeZone: string | null
  pending: PendingCallOff
  mutation: ReturnType<typeof useRequestAction>
  onClose: () => void
}) {
  return (
    <ModalDialog
      busy={mutation.isPending}
      busyLabel="Recording call-off..."
      description="Confirming records the call-off immediately and queues a supervisor alert."
      onClose={onClose}
      title="Confirm this call-off"
    >
      <div className="confirmation-summary">
        <strong>{requestShiftTitle(pending.assignment.shift)}</strong>
        <span>{formatShiftDate(pending.assignment.shift, employeeTimeZone)}</span>
        <span>{requestShiftLocation(pending.assignment.shift)}</span>
      </div>
      <p className="modal-warning">
        SygShift will record the call-off and queue an email alert for supervisors. A supervisor must
        review it before publishing the replacement opening.
      </p>
      <div className="modal-actions">
        <button className="secondary-button" onClick={onClose} type="button">Go back</button>
        <button
          className="primary-action danger-primary"
          disabled={mutation.isPending}
          onClick={() => mutation.mutate({
            kind: 'report-call-off',
            shiftId: pending.assignment.shift.id,
            reason: pending.reason,
          }, { onSuccess: onClose })}
          type="button"
        >
          {mutation.isPending ? 'Reporting…' : 'Confirm call-off'}
        </button>
      </div>
    </ModalDialog>
  )
}

type RequestTab = 'time-off' | 'shift-requests' | 'call-offs'

const requestTabs: Array<{
  description: string
  icon: typeof CalendarOff
  id: RequestTab
  label: string
}> = [
  { id: 'time-off', label: 'Time Off', description: 'Request and track planned time away', icon: Umbrella },
  { id: 'shift-requests', label: 'Shift Requests', description: 'Track requests for open shifts', icon: CalendarCheck2 },
  { id: 'call-offs', label: 'Call-Offs', description: 'Urgent absence and coverage work', icon: TriangleAlert },
]

function RequestWorkspaceTabs({
  activeTab,
  callOffCount,
  onChange,
  shiftRequestCount,
  timeOffCount,
}: {
  activeTab: RequestTab
  callOffCount: number | null
  onChange: (tab: RequestTab) => void
  shiftRequestCount: number | null
  timeOffCount: number | null
}) {
  const counts: Record<RequestTab, number | null> = {
    'call-offs': callOffCount,
    'shift-requests': shiftRequestCount,
    'time-off': timeOffCount,
  }

  return (
    <nav aria-label="Request workspace" className="request-workspace-tabs">
      {requestTabs.map((tab) => {
        const Icon = tab.icon
        return (
          <button
            aria-current={activeTab === tab.id ? 'page' : undefined}
            className={activeTab === tab.id ? 'is-active' : ''}
            key={tab.id}
            onClick={() => onChange(tab.id)}
            type="button"
          >
            <Icon aria-hidden="true" size={20} />
            <span><strong>{tab.label}</strong><small>{tab.description}</small></span>
            {counts[tab.id] !== null ? <em aria-label={`${counts[tab.id]} items`}>{counts[tab.id]}</em> : null}
          </button>
        )
      })}
    </nav>
  )
}

function TimeOffRequestCard({
  highlighted = false,
  manager,
  mutationPending,
  onReview,
  onWithdraw,
  onCancel,
  onEndNow,
  onReleaseDates,
  ownRequest,
  request,
}: {
  highlighted?: boolean
  manager: boolean
  mutationPending: boolean
  onReview?: (requestId: string) => void
  onWithdraw?: (requestId: string) => void
  onCancel?: (requestId: string) => void
  onEndNow?: (requestId: string) => void
  onReleaseDates?: (release: DateRelease) => void
  ownRequest: boolean
  request: TimeOffRequest
}) {
  const shiftNames = request.affected_shifts
    .slice(0, 2)
    .map((shift) => shift.postName ?? shift.eventName ?? shift.location)
  const partialTime = request.partial_day_start && request.partial_day_end
    ? `${request.partial_day_start.slice(0, 5)} – ${request.partial_day_end.slice(0, 5)}`
    : null
  const affectedShiftCount = Math.max(request.affected_shift_count, request.affected_shifts.length)
  const released = request.cancellationContext?.released
  const hasReleases = Boolean(released?.length)

  return (
    <article className={`time-off-record${highlighted ? ' time-off-record--highlighted' : ''}`} id={`request-${request.id}`}>
      <header className="time-off-record__header">
        <div>
          {manager ? <span className="time-off-record__employee">{employeeName(request.employee)}{request.employee_number ? ` · ${request.employee_number}` : ''}</span> : null}
          <h3>{timeOffTypeLabel(request.request_type)}</h3>
          {request.status === 'withdrawn' ? <small className="time-off-request-id">Request ID: {request.id}</small> : null}
          <p>{request.earlyReturn || hasReleases ? 'Originally approved: ' : ''}{formatRequestDateRange(request)}{partialTime ? ` · ${partialTime}` : ''}</p>
          {released?.length ? <>
            <p>Released dates: {leavePeriods(released)}</p>
            {request.status === 'approved' && !request.earlyReturn &&
              <p><strong>Still approved: {leavePeriods(request.cancellationContext?.remaining ?? [])}</strong></p>}
          </> : null}
        </div>
        <StatusBadge status={timeOffDisplayStatus(request)} />
      </header>
      <dl className="time-off-record__details">
        <div><dt>{request.earlyReturn ? 'Leave ended' : hasReleases ? 'Original expected return' : 'Expected return'}</dt><dd>{request.earlyReturn ? formatLeaveTimestamp(request.earlyReturn.endedAt, request.earlyReturn.timeZone) : request.return_on ? formatRequestDate(request.return_on) : 'Not provided'}</dd></div>
        <div><dt>{request.earlyReturn || hasReleases ? 'Original requested time' : 'Requested time'}</dt><dd>{timeOffDurationLabel(request, affectedShiftCount)}</dd></div>
        <div>
          <dt>{hasReleases ? 'Originally affected shifts' : 'Affected shifts'}</dt>
          <dd>{affectedShiftCount > 0 ? `${affectedShiftCount} published shift${affectedShiftCount === 1 ? '' : 's'}` : 'No published shifts found'}</dd>
          {shiftNames.length > 0 ? <small>{shiftNames.join(' · ')}{affectedShiftCount > shiftNames.length ? ` +${affectedShiftCount - shiftNames.length} more` : ''}</small> : null}
        </div>
        <div><dt>Submitted</dt><dd>{formatSubmittedDate(request.created_at)}</dd></div>
      </dl>
      <div className="time-off-record__notes">
        <div><span>Reason</span><p>{request.reason || 'No reason was provided.'}</p></div>
        {request.decision_note ? <div><span>Decision note</span><p>{request.decision_note}</p></div> : null}
        {request.decided_at ? <div><span>Decision recorded</span><p>{formatSubmittedDate(request.decided_at)}{request.decided_by_name ? ` by ${request.decided_by_name}` : ''}</p></div> : null}
        {request.cancellation ? <div><span>Cancellation</span><p>{request.cancellation.note}</p><small>{formatSubmittedDate(request.cancellation.canceledAt)} by {request.cancellation.canceledByName}. The original approval above is retained.</small></div> : null}
        {request.earlyReturn ? <div><span>Early return</span><p>{request.earlyReturn.note}</p><small>Recorded {formatLeaveTimestamp(request.earlyReturn.recordedAt, request.earlyReturn.timeZone)} by {request.earlyReturn.endedByName}. Approved leave before the end time and the original approval are retained. The remaining scheduling restriction is released; no shift is assigned automatically.</small></div> : null}
      </div>
      {request.cancellationContextUnavailable ? <p className="form-note" role="note">Action availability could not be verified for this historical request. Ask HR to review it before making changes.</p> : null}
      {request.status === 'pending' ? (
        <footer className="time-off-record__actions">
          {manager && ownRequest ? <span className="time-off-record__self-note">Your request is waiting for a different authorized reviewer.</span> : null}
          {manager && !ownRequest && onReview ? <button className="primary-action" onClick={() => onReview(request.id)} type="button">Review request</button> : null}
          {ownRequest && onWithdraw ? <button className="secondary-button" disabled={mutationPending} onClick={() => onWithdraw(request.id)} type="button">Withdraw request</button> : null}
        </footer>
      ) : null}
      {request.status === 'approved' && !request.earlyReturn && !request.cancellationContextUnavailable && manager && !ownRequest ? (
        <footer className="time-off-record__actions">
          {request.cancellationContext?.canReleaseDates && onReleaseDates && <button className="primary-action"
            disabled={mutationPending} type="button" onClick={() => onReleaseDates({ id: request.id, employeeId: request.employee_id,
              name: employeeName(request.employee), context: request.cancellationContext! })}>Release selected dates</button>}
          {request.cancellationContext?.canEndNow && <p className="form-note">End leave now means the employee is returning immediately. It releases all unused leave on this request.</p>}
          {request.cancellationContext?.canCancel && request.cancellationContext.released?.length
            ? <p className="form-note">Only future leave remains. Cancel approved time off to release all remaining dates.</p>
            : request.cancellationContext?.canCancel && request.cancellationContext.canReleaseDates
              ? <p className="form-note">This leave has not started. Release just the dates you need, or cancel the entire request.</p>
              : null}
          {request.cancellationContext?.canEndNow && onEndNow
            ? <button className="secondary-button" disabled={mutationPending} onClick={() => onEndNow(request.id)} type="button">End leave now</button>
            : request.cancellationContext?.canCancel && onCancel
              ? <button className="secondary-button" disabled={mutationPending} onClick={() => onCancel(request.id)} type="button">Cancel approved time off</button>
              : <p className="form-note">{request.cancellationContext?.blockReason ?? (request.employment_type_snapshot === 'salary' ? 'Salary time off requires HR or Payroll reconciliation before cancellation because it can affect salary-default hours.' : 'Leave changes are unavailable until eligibility is verified. Refresh the request or contact HR.')}</p>}
        </footer>
      ) : null}
    </article>
  )
}

function TimeOffWorkspace({
  accessGeneration,
  refreshKey,
  linkedRequest,
  highlightedRequestId,
  manager,
  mutation,
  onNewRequest,
  onReview,
  onWithdraw,
  onCancel,
  onEndNow,
  viewerEmployeeId,
}: {
  accessGeneration: number
  refreshKey: number
  linkedRequest: TimeOffRequest | null
  highlightedRequestId: string | null
  manager: boolean
  mutation: ReturnType<typeof useRequestAction>
  onNewRequest: () => void
  onReview: (requestId: string) => void
  onWithdraw: (request: TimeOffRequest) => void
  onCancel: (request: TimeOffRequest) => void
  onEndNow: (request: TimeOffRequest) => void
  viewerEmployeeId: string
}) {
  const [searchDraft, setSearchDraft] = useRecoveredSearch('time-off-requests')
  const [search, setSearch] = useState('')
  const [savedStatus, setStatus] = useRecoveredSearch('time-off-status')
  const status = timeOffPageStatusSchema.safeParse(savedStatus).data ?? 'all'
  const [refresh, setRefresh] = useState(0)
  useEffect(() => {
    const timeout = window.setTimeout(() => setSearch(searchDraft.trim().toLowerCase()), 250)
    return () => window.clearTimeout(timeout)
  }, [searchDraft])
  const input = { employeeId: viewerEmployeeId, accessGeneration, search, status, refreshKey: refreshKey + refresh }
  const first = useTimeOffPage({ ...input, bucket: manager ? 'pending' : 'upcoming' })
  const second = useTimeOffPage({ ...input, bucket: manager ? 'history' : 'past' })
  const filtersPending = searchDraft.trim().toLowerCase() !== search
  const firstData = first.query.isError || filtersPending ? undefined : first.query.data
  const secondData = second.query.isError || filtersPending ? undefined : second.query.data
  const counts = firstData?.counts ?? secondData?.counts
  const managerPending = firstData?.items ?? []
  const managerHistory = secondData?.items ?? []
  const employeeUpcoming = managerPending
  const employeeHistory = managerHistory

  function pageStatus(page: typeof first) {
    if (page.query.isError) return <div className="inline-alert" role="alert">Time-off requests could not be loaded. Your saved requests have not changed. <button className="secondary-button" onClick={() => void page.query.refetch()} type="button">Try again</button></div>
    if (page.query.isPending || filtersPending) return <p role="status">Loading matching time-off requests…</p>
    const data = page.query.data
    if (!data) return null
    return <nav className="communications-pagination communications-pagination--compact" aria-label={`${page === first ? 'Current' : 'History'} time-off pages`}>
      <span>Page {page.index + 1} · {data.page.total} matching requests{page.query.isFetching ? ' · Refreshing…' : ''}</span>
      <button className="secondary-button" disabled={page.index === 0 || page.query.isFetching} onClick={page.newer} type="button"><ChevronLeft aria-hidden="true" size={16} />Newer requests</button>
      <button className="secondary-button" disabled={!data.page.hasMore || page.query.isFetching} onClick={page.older} type="button">Older requests<ChevronRight aria-hidden="true" size={16} /></button>
    </nav>
  }

  const [release, setRelease] = useState<DateRelease | null>(null)
  const renderRecords = (items: TimeOffRequest[]) => items.map((request) => (
    <TimeOffRequestCard
      highlighted={request.id === highlightedRequestId}
      key={request.id}
      manager={manager}
      mutationPending={mutation.isPending}
      onReview={onReview}
      onWithdraw={() => onWithdraw(request)}
      onCancel={() => onCancel(request)}
      onEndNow={() => onEndNow(request)}
      onReleaseDates={setRelease}
      ownRequest={request.employee_id === viewerEmployeeId}
      request={request}
    />
  ))

  return (
    <div className="time-off-workspace">
      {manager && release && <ReleaseLeaveDatesDialog viewerId={viewerEmployeeId} target={release} onClose={() => setRelease(null)} />}
      <section className="time-off-workspace__welcome" aria-labelledby="time-off-workspace-title">
        <div className="time-off-workspace__welcome-icon"><CalendarOff aria-hidden="true" size={28} /></div>
        <div>
          <p className="eyebrow">Planned leave</p>
          <h2 id="time-off-workspace-title">{manager ? 'Time Off workspace' : 'Your time off, all in one place'}</h2>
          <p>{manager ? 'Review new requests, see every decision, and keep the team’s leave record easy to follow.' : 'Submit a request in a few steps, see schedule impact before sending, and follow the decision here.'}</p>
        </div>
        <button className="primary-action" onClick={onNewRequest} type="button"><Plus aria-hidden="true" size={18} />New time-off request</button>
      </section>

      <section className="time-off-status-summary" aria-label={manager ? 'Time-off request totals' : 'My time-off status'}>
        <article className={(counts?.pending ?? 0) > 0 ? 'is-attention' : ''}><Clock3 aria-hidden="true" size={20} /><span>{manager ? 'Awaiting review' : 'Pending'}</span><strong>{counts?.pending ?? '—'}</strong></article>
        <article><CheckCircle2 aria-hidden="true" size={20} /><span>Approved</span><strong>{counts?.approved ?? '—'}</strong></article>
        <article><History aria-hidden="true" size={20} /><span>{manager ? 'Closed' : 'Past / closed'}</span><strong>{(manager ? counts?.closed : counts?.pastOrClosed) ?? '—'}</strong></article>
        <article><FileText aria-hidden="true" size={20} /><span>All requests</span><strong>{counts?.all ?? '—'}</strong></article>
      </section>

      {(
        <section className="time-off-workspace__filters" aria-label="Filter time-off requests">
          <label><span>Search requests</span><div><Search aria-hidden="true" size={18} /><input onChange={(event) => setSearchDraft(event.target.value)} placeholder={manager ? 'Employee, date, type, or reason' : 'Date, type, or reason'} type="search" value={searchDraft} /></div></label>
          <label><span>Status</span><select onChange={(event) => setStatus(event.target.value)} value={status}><option value="all">All statuses</option><option value="pending">Pending review</option><option value="approved">Approved</option><option value="declined">Declined</option><option value="withdrawn">Withdrawn</option><option value="canceled">Canceled</option><option value="ended_early">Ended early</option></select></label>
          <div className="time-off-workspace__filter-actions">
            {status !== 'all' || searchDraft ? <button className="secondary-button" onClick={() => { setSearchDraft(''); setStatus('') }} type="button">Clear filters</button> : null}
            <button className="secondary-button" onClick={() => setRefresh((value) => value + 1)} type="button">Refresh requests</button>
          </div>
        </section>
      )}
      <p className="form-note">Totals cover all authorized requests matching your search, not only the current page. Status filters apply to the lists below.</p>
      {linkedRequest && ![...managerPending, ...managerHistory].some((request) => request.id === linkedRequest.id) ? <section aria-label="Selected time-off request">{renderRecords([linkedRequest])}</section> : null}

      {manager ? (
        <div className="time-off-workspace__sections">
          <section className="time-off-request-section" aria-labelledby="pending-time-off-title">
            <div className="time-off-request-section__heading"><div><p className="eyebrow">Needs action</p><h2 id="pending-time-off-title">Pending Time Off review</h2><span>Open each request to confirm dates, return date, estimated time, and affected published shifts.</span></div><strong>{firstData?.page.total ?? '—'}</strong></div>
            <div className="time-off-record-list">{renderRecords(managerPending)}{firstData && managerPending.length === 0 ? <p className="request-list-empty">No pending time-off requests match these filters.</p> : null}</div>{pageStatus(first)}
          </section>
          <section className="time-off-request-section" aria-labelledby="time-off-history-title">
            <div className="time-off-request-section__heading"><div><p className="eyebrow">Tracking</p><h2 id="time-off-history-title">Decision history</h2><span>Approved, declined, withdrawn, and canceled requests remain visible here.</span></div><strong>{secondData?.page.total ?? '—'}</strong></div>
            <div className="time-off-record-list">{renderRecords(managerHistory)}{secondData && managerHistory.length === 0 ? <p className="request-list-empty">No completed requests match these filters.</p> : null}</div>{pageStatus(second)}
          </section>
        </div>
      ) : (
        <div className="time-off-workspace__sections">
          <section className="time-off-request-section" aria-labelledby="upcoming-time-off-title">
            <div className="time-off-request-section__heading"><div><p className="eyebrow">Next up</p><h2 id="upcoming-time-off-title">Upcoming requests</h2><span>Pending and approved time away that has not ended yet.</span></div><strong>{firstData?.page.total ?? '—'}</strong></div>
            <div className="time-off-record-list">{renderRecords(employeeUpcoming)}{firstData && employeeUpcoming.length === 0 ? <p className="request-list-empty">You have no upcoming time-off requests matching these filters.</p> : null}</div>{pageStatus(first)}
          </section>
          <section className="time-off-request-section" aria-labelledby="past-time-off-title">
            <div className="time-off-request-section__heading"><div><p className="eyebrow">History</p><h2 id="past-time-off-title">Past and closed requests</h2><span>Previous requests and their final decisions stay here for reference.</span></div><strong>{secondData?.page.total ?? '—'}</strong></div>
            <div className="time-off-record-list">{renderRecords(employeeHistory)}{secondData && employeeHistory.length === 0 ? <p className="request-list-empty">No past or closed time-off requests matching these filters.</p> : null}</div>{pageStatus(second)}
          </section>
        </div>
      )}
    </div>
  )
}

function WithdrawTimeOffDialog({
  mutation,
  onClose,
  onWithdrawn,
  request,
}: {
  mutation: ReturnType<typeof useRequestAction>
  onClose: () => void
  onWithdrawn: (request: TimeOffRequest) => void
  request: TimeOffRequest
}) {
  return (
    <ModalDialog
      busy={mutation.isPending}
      busyLabel="Withdrawing your request..."
      description="This removes the request from the approval queue but keeps its history for your records."
      onClose={onClose}
      title="Withdraw time-off request?"
    >
      <div className="time-off-withdraw-summary">
        <strong>{timeOffTypeLabel(request.request_type)}</strong>
        <span>{formatRequestDateRange(request)}</span>
        <small className="time-off-request-id">Request ID: {request.id}</small>
        <small>{request.reason || 'No reason was provided.'}</small>
      </div>
      {mutation.isError ? <div className="inline-alert" role="alert">The request could not be withdrawn. Refresh its status and try again.</div> : null}
      <div className="modal-actions">
        <button className="secondary-button" disabled={mutation.isPending} onClick={onClose} type="button">Keep request</button>
        <button
          className="primary-action danger-primary"
          disabled={mutation.isPending}
          onClick={() => mutation.mutate({ kind: 'withdraw-time-off', requestId: request.id }, { onSuccess: () => onWithdrawn(request) })}
          type="button"
        >
          {mutation.isPending ? 'Withdrawing…' : 'Withdraw request'}
        </button>
      </div>
    </ModalDialog>
  )
}

function CancelTimeOffDialog({ endNow, mutation, onClose, onCanceled, request, statusVerified, statusPending, onRefresh }: {
  endNow: boolean
  mutation: ReturnType<typeof useRequestAction>
  onClose: () => void
  onCanceled: () => void
  request: TimeOffRequest
  statusVerified: boolean
  statusPending: boolean
  onRefresh: () => void
}) {
  const [note, setNote] = useState('')
  const stillActionable = statusVerified && request.status === 'approved' && !request.earlyReturn
    && (endNow ? request.cancellationContext?.canEndNow : request.cancellationContext?.canCancel) === true
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!stillActionable || !note.trim() || mutation.isPending) return
    mutation.mutate({ kind: endNow ? 'end-time-off-now' : 'cancel-time-off', requestId: request.id, note: note.trim() }, { onSuccess: onCanceled })
  }
  return (
    <ModalDialog busy={mutation.isPending} busyLabel={endNow ? 'Ending leave now...' : 'Canceling approved time off...'} onClose={onClose}
      title={endNow ? 'End approved leave now?' : 'Cancel approved time off?'} description={endNow ? 'Release only the unused remainder of this approved unpaid leave. Earlier leave and the original approval remain in history.' : 'Only future, unused hourly or flex time off can be canceled here. Original approval and request history are preserved.'}>
      <form className="time-off-review-form" onSubmit={submit}>
        {request.cancellationContext?.released?.length ? <p className="form-note">Remaining approved dates: {leavePeriods(request.cancellationContext.remaining ?? [])}. This action releases all unused dates.</p> : null}
        <div className="time-off-withdraw-summary"><strong>{employeeName(request.employee)}</strong><span>{endNow || request.cancellationContext?.released?.length ? 'Originally approved: ' : ''}{formatRequestDateRange(request)}</span>{endNow && request.cancellationContext ? <small>Leave time zone: {request.cancellationContext.timeZone}. Original end: {formatLeaveTimestamp(request.cancellationContext.endsAt, request.cancellationContext.timeZone)}.</small> : null}</div>
        <p className="form-note">{endNow ? 'The server records the end time when you confirm. The employee can be considered for shifts starting then, including tonight, but any time before that stays approved leave. This does not assign a shift, change published schedules, or change hours, pay, or leave balances. HR-linked leave and locked payroll require separate reconciliation.' : 'Cancel only when the employee no longer needs this leave. This removes the time-off scheduling restriction; it does not assign a shift, change published schedules, or change hours, pay, or leave balances. HR-linked leave and locked payroll require separate reconciliation.'}</p>
        <label className="field-stack"><span>{endNow ? 'Early-return reason' : 'Cancellation reason'}</span><textarea data-dialog-autofocus disabled={mutation.isPending} maxLength={2000} onChange={(event) => setNote(event.target.value)} required rows={3} value={note} /></label>
        {!statusVerified ? <div className="inline-alert" role={statusPending ? 'status' : 'alert'}>{statusPending ? 'Checking the current request status…' : 'The current request status could not be verified. Your reason is still here; refresh before confirming.'}{!statusPending ? <button className="secondary-button" onClick={onRefresh} type="button">Refresh request status</button> : null}</div>
          : !stillActionable ? <div className="inline-alert" role="status">{request.earlyReturn ? 'The refreshed record already ended early. Review its retained history; no further change is needed.' : request.status === 'canceled' ? 'The refreshed record is already canceled. Review its cancellation history; no further cancellation is needed.' : request.cancellationContext?.blockReason ?? 'The refreshed request is no longer eligible for this action. Close this dialog and review its current status.'}</div> : null}
        {mutation.isError ? <div className="inline-alert" role="alert">{mutation.error.message}</div> : null}
        <div className="modal-actions">
          <button className="secondary-button" disabled={mutation.isPending} onClick={onClose} type="button">{stillActionable ? 'Keep approved time off' : 'Close'}</button>
          <button className="primary-action danger-primary" disabled={mutation.isPending || !stillActionable || !note.trim()} type="submit">{mutation.isPending ? endNow ? 'Ending leave…' : 'Canceling…' : endNow ? 'Confirm end leave now' : 'Confirm cancellation'}</button>
        </div>
      </form>
    </ModalDialog>
  )
}

type DecisionDialogState = {
  decision: 'approved' | 'declined'
  id: string
  label: string
}

function DecisionDialog({
  state,
  mutation,
  onClose,
  onDecided,
}: {
  state: DecisionDialogState
  mutation: ReturnType<typeof useRequestAction>
  onClose: () => void
  onDecided: (message: string) => void
}) {
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const note = String(new FormData(event.currentTarget).get('note')).trim() || null
    mutation.mutate({ kind: 'decide-shift', requestId: state.id, decision: state.decision, note }, {
      onSuccess: () => {
        onDecided(`Shift request ${state.decision}.`)
        onClose()
      },
    })
  }

  return (
    <ModalDialog
      busy={mutation.isPending}
      busyLabel="Saving decision..."
      onClose={onClose}
      title={`${state.decision === 'approved' ? 'Approve' : 'Decline'} ${state.label}`}
    >
      <form className="request-form" onSubmit={submit}>
        <label className="field-stack">
          <span>Decision note {state.decision === 'approved' ? <small>Optional</small> : null}</span>
          <textarea autoFocus maxLength={2000} name="note" required={state.decision === 'declined'} rows={4} />
        </label>
        <div className="modal-actions">
          <button className="secondary-button" onClick={onClose} type="button">Cancel</button>
          <button className="primary-action" disabled={mutation.isPending} type="submit">
            {mutation.isPending ? 'Saving…' : `Confirm ${state.decision === 'approved' ? 'approval' : 'decline'}`}
          </button>
        </div>
      </form>
    </ModalDialog>
  )
}

const coverageChoices: Array<{
  description: string
  icon: typeof UserCheck
  label: string
  value: CallOffCoverageMode
}> = [
  { value: 'assigned_guard', label: 'Coverage already found', description: 'Choose the qualified guard who agreed to work this shift.', icon: UserCheck },
  { value: 'open_pool', label: 'Find an available guard', description: 'Open the shift and notify eligible Flex guards first.', icon: UsersRound },
  { value: 'patrol_review', label: 'Request patrol review', description: 'Ask Dispatch to review a one-night patrol fallback without changing the standing route.', icon: Route },
  { value: 'no_replacement', label: 'No replacement needed', description: 'Close the staffing need while preserving the original schedule and absence record.', icon: CircleOff },
]

export function CoverageWorkflowDialog({
  report,
  onClose,
  onSaved,
  initialMode = 'open_pool',
}: {
  report: Pick<CallOffReport, 'id'>
  onClose: () => void
  onSaved: (message: string) => void | Promise<unknown>
  initialMode?: CallOffCoverageMode
}) {
  const queryClient = useQueryClient()
  const [step, setStep] = useState(1)
  const [mode, setMode] = useState<CallOffCoverageMode>(initialMode)
  const [replacementEmployeeId, setReplacementEmployeeId] = useState('')
  const [search, setSearch] = useRecoveredSearch('RequestsPage-2')
  const [showUnavailable, setShowUnavailable] = useState(false)
  const [title, setTitle] = useState('Open shift available')
  const [body, setBody] = useState('A qualified guard is needed for this opening. Review the shift details and request it if you are available.')
  const [reason, setReason] = useState('')
  const [allowOvertime, setAllowOvertime] = useState(false)
  const [idempotencyKey] = useState(() => crypto.randomUUID())
  const workspaceQuery = useQuery({
    queryKey: ['call-off-coverage', report.id],
    queryFn: () => getCallOffCoverageWorkspace(report.id),
    refetchInterval: query => query.state.data?.actionable ? 60_000 : false,
    refetchOnWindowFocus: 'always',
  })
  const mutation = useMutation({
    mutationFn: resolveCallOffCoverage,
    onSuccess: async (result) => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['request-center'] }),
        queryClient.invalidateQueries({ queryKey: ['open-opportunities'] }),
        queryClient.invalidateQueries({ queryKey: ['weekly-schedule'] }),
        queryClient.invalidateQueries({ queryKey: ['call-off-coverage', report.id] }),
      ])
      const label = result.status === 'assigned'
        ? 'Replacement assigned and original schedule preserved.'
        : result.status === 'open_pool'
          ? 'Opening published. Eligible Flex guards will be notified first.'
          : result.status === 'patrol_review'
            ? 'Dispatch was notified to review a one-night patrol fallback.'
            : 'Absence recorded; no replacement is required.'
      await onSaved(label)
      onClose()
    },
  })

  const workspace = workspaceQuery.data
  const candidateDirectory = useMemo(
    () => buildCoverageCandidateDirectory(workspace?.candidates ?? [], search, showUnavailable),
    [search, showUnavailable, workspace?.candidates],
  )
  const selectedCandidate = workspace?.candidates.find((candidate) => candidate.id === replacementEmployeeId) ?? null
  const actionable = workspace?.actionable === true
  const completed = workspace?.coverageCase?.status === 'assigned' || workspace?.coverageCase?.status === 'no_replacement' || workspace?.coverageCase?.status === 'closed'
  const selectedCandidateReady = Boolean(selectedCandidate?.eligible)
    && (!selectedCandidate?.requiresOvertimeApproval || allowOvertime)
  const canContinueFromChoice = mode !== 'assigned_guard' || selectedCandidateReady
  const canSave = reason.trim().length >= 8
    && canContinueFromChoice
    && (mode !== 'open_pool' || (title.trim().length > 0 && body.trim().length > 0))

  function submit() {
    if (!canSave) return
    mutation.mutate({
      callOffId: report.id,
      mode,
      replacementEmployeeId: mode === 'assigned_guard' ? replacementEmployeeId : null,
      announcementTitle: mode === 'open_pool' ? title.trim() : null,
      announcementBody: mode === 'open_pool' ? body.trim() : null,
      reason,
      allowOvertime: mode === 'assigned_guard' ? Boolean(selectedCandidate?.requiresOvertimeApproval && allowOvertime) : allowOvertime,
      idempotencyKey,
    })
  }

  return (
    <ModalDialog
      busy={mutation.isPending}
      busyLabel="Saving the coverage decision..."
      className="modal-dialog--coverage-workflow"
      description="The original assignment stays in the permanent history. Follow the three short steps to handle coverage."
      onClose={onClose}
      title="Handle an employee absence"
    >
      {workspaceQuery.isPending ? <DataStatePanel icon={ClipboardCheck} title="Loading the shift"><p>Checking the original assignment and qualified coverage options.</p></DataStatePanel> : null}
      {workspaceQuery.isError ? <DataStatePanel icon={ShieldAlert} title="Coverage review unavailable" tone="error"><p>{workspaceQuery.error.message}</p></DataStatePanel> : null}
      {workspace && !actionable ? (
        <div className="coverage-complete">
          <CircleOff aria-hidden="true" size={28} />
          <div><h3>This coverage window is closed</h3><p>{workspace.nonActionableReason || 'This call-off no longer requires live replacement coverage. Its history is still available for review.'}</p></div>
          <button className="primary-action" onClick={onClose} type="button">Done</button>
        </div>
      ) : workspace && completed ? (
        <div className="coverage-complete">
          <CheckCircle2 aria-hidden="true" size={28} />
          <div><h3>This coverage case is complete</h3><p>The original assignment and every management action remain in the audit history.</p></div>
          <button className="primary-action" onClick={onClose} type="button">Done</button>
        </div>
      ) : workspace ? (
        <div className="coverage-workflow">
          <ol className="coverage-steps" aria-label="Coverage workflow progress">
            {['Review absence', 'Choose coverage', 'Confirm'].map((label, index) => {
              const number = index + 1
              return <li aria-current={step === number ? 'step' : undefined} className={step >= number ? 'is-active' : ''} key={label}><span>{step > number ? <CheckCircle2 size={16} /> : number}</span><strong>{label}</strong></li>
            })}
          </ol>

          {step === 1 ? <section className="coverage-panel">
            <div className="coverage-original">
              <div><span>Employee</span><strong>{workspace.callOff.employeeName}</strong></div>
              <div><span>Original shift</span><strong>{workspace.shift.title}</strong></div>
              <div><span>When</span><strong>{formatDualTimeRange(workspace.shift.startsAt, workspace.shift.endsAt, workspace.shift.timeZone)}</strong></div>
              <div><span>Location</span><strong>{workspace.shift.location}</strong></div>
            </div>
            <div className="coverage-preservation-note"><ShieldAlert aria-hidden="true" size={20} /><div><strong>The original schedule will not disappear</strong><p>SygShift stores a permanent snapshot of the employee, assignment, shift, site, and times before any coverage change is made.</p></div></div>
            <div className="coverage-reported-note"><span>Reported reason</span><p>{workspace.callOff.reason || 'No reason was recorded.'}</p></div>
          </section> : null}

          {step === 2 ? <section className="coverage-panel">
            <fieldset className="coverage-choice-grid">
              <legend>How should this shift be handled?</legend>
              {coverageChoices.map((choice) => {
                const Icon = choice.icon
                const unavailable = choice.value === 'patrol_review' && !workspace.patrolFallback.available
                return <label className={mode === choice.value ? 'is-selected' : ''} key={choice.value}><input checked={mode === choice.value} disabled={unavailable} name="coverage-mode" onChange={() => setMode(choice.value)} type="radio" value={choice.value} /><Icon aria-hidden="true" size={22} /><span><strong>{choice.label}</strong><small>{choice.description}</small>{unavailable ? <em>{workspace.patrolFallback.message}</em> : null}</span></label>
              })}
            </fieldset>

            {mode === 'assigned_guard' ? <div className="coverage-candidate-picker">
              <label><span>Find the guard</span><div className="coverage-search"><Search aria-hidden="true" size={19} /><input onChange={(event) => setSearch(event.target.value)} placeholder="Name or employee number" value={search} /></div></label>
              <div className="coverage-candidate-summary" aria-live="polite">
                <span><strong>{candidateDirectory.availableCount}</strong> eligible for this shift{candidateDirectory.overtimeCount > 0 ? ` · ${candidateDirectory.overtimeCount} require overtime approval` : ''}</span>
                {candidateDirectory.unavailableCount > 0 && !search.trim() ? <button aria-expanded={showUnavailable} className="coverage-unavailable-toggle" onClick={() => setShowUnavailable((current) => !current)} type="button">{showUnavailable ? 'Hide unavailable' : `Show unavailable (${candidateDirectory.unavailableCount})`}</button> : null}
              </div>
              <div aria-label="Qualified coverage employees" className="coverage-candidate-list" role="radiogroup">
                {candidateDirectory.sections.map((section) => <section aria-labelledby={`coverage-candidate-${section.key}`} className="coverage-candidate-group" key={section.key} role="group">
                  <div className="coverage-candidate-group__heading"><div><h3 id={`coverage-candidate-${section.key}`}>{section.label}</h3><p>{section.description}</p></div><span>{section.candidates.length}</span></div>
                  <div className="coverage-candidate-group__options">
                    {section.candidates.map((candidate) => <label className={replacementEmployeeId === candidate.id ? 'is-selected' : ''} key={candidate.id}><input checked={replacementEmployeeId === candidate.id} disabled={!candidate.eligible} name="replacement-employee" onChange={() => { setReplacementEmployeeId(candidate.id); setAllowOvertime(false) }} type="radio" /><span><strong>{candidate.name}</strong><small>{candidate.employeeNumber ? `${candidate.employeeNumber} · ` : ''}{candidate.isFlex ? 'Flex' : candidate.workClassification || candidate.employmentType} · {candidate.noOverlap ? 'No shift conflict' : 'Schedule conflict'}{candidate.requiresOvertimeApproval ? ` · ${Math.round(candidate.overtimeMinutes / 60 * 10) / 10} projected overtime hr` : ' · No projected overtime'}</small>{candidate.staffingUntil && <em>Unavailable until {formatLeaveTimestamp(candidate.staffingUntil, 'America/Denver')} · Confirm before assigning.</em>}{candidate.blockReason ? <em>{candidate.blockReason}</em> : null}</span></label>)}
                  </div>
                </section>)}
                {candidateDirectory.matchingCount === 0 ? <p className="coverage-candidate-empty">No employees match that search.</p> : null}
                {candidateDirectory.matchingCount > 0 && candidateDirectory.sections.length === 0 ? <p className="coverage-candidate-empty">No eligible employees are available. Show unavailable employees to review the conflicts.</p> : null}
              </div>
              {selectedCandidate?.requiresOvertimeApproval ? <label className="coverage-overtime-confirm"><input checked={allowOvertime} onChange={(event) => setAllowOvertime(event.target.checked)} type="checkbox" /><span><strong>Overtime is approved for this replacement</strong><small>Required before SygShift can assign this guard.</small></span></label> : null}
            </div> : null}

            {mode === 'open_pool' ? <div className="coverage-opening-fields">
              <div className="coverage-wave-note"><UsersRound aria-hidden="true" size={20} /><div><strong>Flex-first notification order</strong><p>Eligible Flex guards are notified now. Other eligible guards follow after 10 minutes. Overtime candidates are included only if you approve the final wave.</p></div></div>
              <label><span>Opening title</span><input maxLength={160} onChange={(event) => setTitle(event.target.value)} required value={title} /></label>
              <label><span>Message to qualified guards</span><textarea maxLength={4000} onChange={(event) => setBody(event.target.value)} required rows={4} value={body} /></label>
              <label className="coverage-overtime-confirm"><input checked={allowOvertime} onChange={(event) => setAllowOvertime(event.target.checked)} type="checkbox" /><span><strong>Allow an overtime notification wave after 20 minutes</strong><small>No overtime assignment is automatic; management must still approve the guard request.</small></span></label>
            </div> : null}

            {mode === 'patrol_review' ? <div className="coverage-wave-note"><Route aria-hidden="true" size={20} /><div><strong>Dispatch approval is required</strong><p>{workspace.patrolFallback.message} The absent employee’s reason is not included in the guard-facing notice.</p></div></div> : null}
            {mode === 'no_replacement' ? <div className="coverage-wave-note"><CircleOff aria-hidden="true" size={20} /><div><strong>The shift will not enter the open pool</strong><p>The absence and original assignment remain documented, and no replacement notification is sent.</p></div></div> : null}
          </section> : null}

          {step === 3 ? <section className="coverage-panel coverage-review">
            <h3>Review before saving</h3>
            {selectedCandidate?.staffingUntil && <p className="inline-alert" role="status">Unavailable until {formatLeaveTimestamp(selectedCandidate.staffingUntil, 'America/Denver')}. Confirm availability before assigning.</p>}
            <dl><div><dt>Original assignment</dt><dd>{workspace.callOff.employeeName} · preserved</dd></div><div><dt>Coverage plan</dt><dd>{coverageChoices.find((choice) => choice.value === mode)?.label}</dd></div>{selectedCandidate ? <div><dt>Replacement</dt><dd>{selectedCandidate.name}{selectedCandidate.requiresOvertimeApproval ? ' · overtime approved' : ''}</dd></div> : null}<div><dt>Shift</dt><dd>{workspace.shift.title} · {workspace.shift.location}</dd></div></dl>
            <label htmlFor="coverage-management-note"><span>Required management note</span><textarea aria-label="Required management note" autoFocus id="coverage-management-note" maxLength={2000} minLength={8} onChange={(event) => setReason(event.target.value)} placeholder="Record who confirmed the plan and any operational details needed for the audit history." required rows={4} value={reason} /><small>{reason.trim().length}/2,000 · minimum 8 characters</small></label>
            {mutation.isError ? <div className="inline-alert" role="alert">{mutation.error.message}</div> : null}
          </section> : null}

          <div className="coverage-workflow__actions">
            <button className="secondary-button" onClick={step === 1 ? onClose : () => setStep((current) => current - 1)} type="button">{step === 1 ? 'Cancel' : <><ChevronLeft aria-hidden="true" size={18} />Back</>}</button>
            {step < 3 ? <button className="primary-action" disabled={step === 2 && !canContinueFromChoice} onClick={() => setStep((current) => current + 1)} type="button">Continue<ChevronRight aria-hidden="true" size={18} /></button> : <button className="primary-action" disabled={!canSave || mutation.isPending} onClick={submit} type="button">{mutation.isPending ? 'Saving…' : 'Save coverage plan'}</button>}
          </div>
        </div>
      ) : null}
    </ModalDialog>
  )
}

function ShiftRequestsWorkspace({
  employeeTimeZone,
  highlightedRequestId,
  manager,
  onDecision,
  requests,
}: {
  employeeTimeZone: string | null
  highlightedRequestId: string | null
  manager: boolean
  onDecision: (state: DecisionDialogState) => void
  requests: ShiftWorkRequest[]
}) {
  const [search, setSearch] = useRecoveredSearch('RequestsPage-3')
  const normalizedSearch = search.trim().toLocaleLowerCase()
  const visible = requests.filter((request) => !normalizedSearch || [
    employeeName(request.employee),
    requestShiftTitle(request.shift),
    requestShiftLocation(request.shift),
    request.status,
  ].some((value) => value.toLocaleLowerCase().includes(normalizedSearch)))
  const pending = requests.filter((request) => request.status === 'pending').length

  return (
    <div className="request-secondary-workspace">
      <section className="request-secondary-workspace__intro">
        <div><CalendarCheck2 aria-hidden="true" size={25} /><span><p className="eyebrow">Open coverage</p><h2>{manager ? 'Shift request review' : 'My shift requests'}</h2><small>{manager ? 'Approve qualified employees for open shifts without mixing this queue into planned leave.' : 'See the status of shifts you asked to work.'}</small></span></div>
        <strong>{pending}<small>pending</small></strong>
      </section>
      {manager && requests.length > 0 ? <label className="request-list-search"><span>Search shift requests</span><div><Search aria-hidden="true" size={18} /><input onChange={(event) => setSearch(event.target.value)} placeholder="Employee, shift, or location" type="search" value={search} /></div></label> : null}
      <section className="request-list-panel" aria-labelledby="shift-requests-list-title">
        <div className="request-list-panel__heading"><div><p className="eyebrow">{manager ? 'Review queue' : 'Tracking'}</p><h2 id="shift-requests-list-title">{manager ? 'Open-shift requests' : 'Request history'}</h2></div><strong>{visible.length}</strong></div>
        <div className="request-queue-list">
          {visible.map((request) => (
            <article className={`request-queue-record${request.id === highlightedRequestId ? ' request-queue-record--highlighted' : ''}`} id={`request-${request.id}`} key={request.id}>
              <div className="request-queue-record__main">
                {manager ? <span className="request-queue-record__person">{employeeName(request.employee)}</span> : null}
                <h3>{requestShiftTitle(request.shift)}</h3>
                <p>{formatShiftDate(request.shift, employeeTimeZone)} · {requestShiftLocation(request.shift)}</p>
                {request.employee_note ? <blockquote>{request.employee_note}</blockquote> : null}
                {request.decision_note ? <small>Decision note: {request.decision_note}</small> : null}
              </div>
              <div className="request-queue-record__actions">
                <StatusBadge status={request.status} />
                {manager && request.status === 'pending' ? <div><button className="secondary-button" onClick={() => onDecision({ decision: 'declined', id: request.id, label: 'shift request' })} type="button">Decline</button><button className="primary-action" onClick={() => onDecision({ decision: 'approved', id: request.id, label: 'shift request' })} type="button">Approve & assign</button></div> : null}
              </div>
            </article>
          ))}
          {visible.length === 0 ? <p className="request-list-empty">{search ? 'No shift requests match that search.' : manager ? 'There are no shift requests waiting for review.' : 'You have not requested an open shift yet.'}</p> : null}
        </div>
      </section>
    </div>
  )
}

function callOffStatus(report: CallOffReport): string {
  if (report.resolved_at) return 'Coverage resolved'
  if (report.announcement_id) return 'Opening published'
  if (report.acknowledged_at) return 'Under review'
  return 'Coverage review needed'
}

function CallOffWorkspace({
  assignments,
  callOffs,
  employeeTimeZone,
  manager,
  onConfirm,
  onReviewCoverage,
}: {
  assignments: UpcomingAssignment[]
  callOffs: CallOffReport[]
  employeeTimeZone: string | null
  manager: boolean
  onConfirm: (pending: PendingCallOff) => void
  onReviewCoverage: (report: CallOffReport) => void
}) {
  const [search, setSearch] = useRecoveredSearch('RequestsPage-4')
  const normalizedSearch = search.trim().toLocaleLowerCase()
  const visible = callOffs.filter((report) => !normalizedSearch || [
    employeeName(report.employee),
    requestShiftTitle(report.shift),
    requestShiftLocation(report.shift),
    report.reason,
  ].some((value) => value?.toLocaleLowerCase().includes(normalizedSearch)))

  return (
    <div className="request-secondary-workspace request-secondary-workspace--call-offs">
      <section className="call-off-purpose-note">
        <ShieldAlert aria-hidden="true" size={23} />
        <div><strong>Call-offs are for urgent attendance changes.</strong><p>Use Time Off for planned leave. A call-off alerts operations and starts the coverage workflow for an assigned shift.</p></div>
      </section>
      {!manager ? <GuardCallOffForm assignments={assignments} employeeTimeZone={employeeTimeZone} onConfirm={onConfirm} /> : null}
      {manager && callOffs.length > 0 ? <label className="request-list-search"><span>Search call-offs</span><div><Search aria-hidden="true" size={18} /><input onChange={(event) => setSearch(event.target.value)} placeholder="Employee, shift, location, or reason" type="search" value={search} /></div></label> : null}
      <section className="request-list-panel" aria-labelledby="call-off-list-title">
        <div className="request-list-panel__heading"><div><p className="eyebrow">{manager ? 'Urgent queue' : 'Tracking'}</p><h2 id="call-off-list-title">{manager ? 'Absences requiring coverage review' : 'My reported call-offs'}</h2><span>{manager ? 'The original assignment stays in history while you choose a coverage plan.' : 'Operations can see these reports and their current coverage status.'}</span></div><strong>{visible.length}</strong></div>
        <div className="request-queue-list">
          {visible.map((report) => (
            <article className="request-queue-record request-queue-record--urgent" key={report.id}>
              <div className="request-queue-record__main">
                {manager ? <span className="request-queue-record__person">{employeeName(report.employee)}</span> : null}
                <h3>{requestShiftTitle(report.shift)}</h3>
                <p>{formatShiftDate(report.shift, employeeTimeZone)} · {requestShiftLocation(report.shift)}</p>
                <blockquote>{report.reason || 'No reason was recorded.'}</blockquote>
              </div>
              <div className="request-queue-record__actions">
                <span className={`status-badge ${report.resolved_at ? 'status-badge--approved' : 'status-badge--pending'}`}>{callOffStatus(report)}</span>
                {manager && !report.resolved_at ? <button className="primary-action" onClick={() => onReviewCoverage(report)} type="button"><Megaphone aria-hidden="true" size={18} />Review coverage</button> : null}
              </div>
            </article>
          ))}
          {visible.length === 0 ? <p className="request-list-empty">{search ? 'No call-offs match that search.' : manager ? 'No absences currently require coverage review.' : 'You have no active call-off reports.'}</p> : null}
        </div>
      </section>
    </div>
  )
}

export function RequestsPage() {
  const [searchParams, setSearchParams] = useSearchParams()
  const [pendingCallOff, setPendingCallOff] = useState<PendingCallOff | null>(null)
  const [decision, setDecision] = useState<DecisionDialogState | null>(null)
  const [timeOffOpen, setTimeOffOpen] = useState(false)
  const [timeOffReviewId, setTimeOffReviewId] = useState<string | null>(null)
  const [withdrawRequest, setWithdrawRequest] = useState<TimeOffRequest | null>(null)
  const [cancelRequest, setCancelRequest] = useState<TimeOffRequest | null>(null)
  const [timeOffRefreshKey, setTimeOffRefreshKey] = useState(0)
  const [selectionAccount, setSelectionAccount] = useState<string | null>(null)
  const [endLeaveNow, setEndLeaveNow] = useState(false)
  const [announcement, setAnnouncement] = useState<Pick<CallOffReport, 'id'> | null>(null)
  const [actionMessage, setActionMessage] = useState<string | null>(null)
  const linkedCallOffId = searchParams.get('callOff')
  const linkedRequestId = searchParams.get('request')
  const requestedTab = searchParams.get('tab')
  const activeTab: RequestTab = linkedCallOffId
    ? 'call-offs'
    : requestedTab === 'shift-requests' || requestedTab === 'call-offs'
      ? requestedTab
      : 'time-off'
  const sessionQuery = useQuery({ queryKey: ['session-context'], queryFn: ({ signal }) => getSessionContextWithSignal(signal), enabled: isSupabaseConfigured })
  const session = sessionQuery.data
  const accountScope = session ? `${session.employeeId}:${session.accessGeneration}` : null
  const requestQuery = useQuery({
    queryKey: ['request-center'],
    queryFn: getRequestCenter,
    enabled: isSupabaseConfigured && activeTab !== 'time-off',
  })
  const mutation = useRequestAction()
  const privileged = activeTab === 'time-off'
    ? (session?.permissions.includes('requests.manage') ?? false)
    : (requestQuery.data?.permissions.canManage ?? false)
  const guardAssignments = useMemo(() => requestQuery.data?.upcomingAssignments ?? [], [requestQuery.data?.upcomingAssignments])
  // A manager's profile is not the time basis of another employee's request.
  const requestTimeZone = privileged ? null : requestQuery.data?.employeeTimeZone ?? session?.timeZone ?? null
  const viewerTimeZone = isContinentalUsTimeZone(session?.timeZone)
    ? session.timeZone
    : OPERATIONAL_TIME_ZONE
  const linkedQuery = useQuery({
    queryKey: ['time-off-request-page', session?.employeeId, session?.accessGeneration, 'exact', linkedRequestId, timeOffRefreshKey],
    queryFn: ({ signal }) => getTimeOffRequestPage({ employeeId: session!.employeeId, requestId: linkedRequestId, limit: 1, signal }),
    enabled: activeTab === 'time-off' && Boolean(linkedRequestId && session),
    retry: false,
  })
  const linkedRequest = linkedQuery.isError ? null : linkedQuery.data?.items[0] ?? null
  const modalRequest = cancelRequest ?? withdrawRequest
  const modalQuery = useQuery({
    queryKey: ['time-off-request-page', session?.employeeId, session?.accessGeneration, 'exact-action', modalRequest?.id],
    queryFn: ({ signal }) => getTimeOffRequestPage({ employeeId: session!.employeeId, requestId: modalRequest!.id, limit: 1, signal }),
    enabled: Boolean(session && modalRequest),
    retry: false,
  })
  const verifiedModalRequest = modalQuery.data?.items[0]?.id === modalRequest?.id ? modalQuery.data?.items[0] : modalRequest
  const previousAccount = useRef<string | null>(null)

  useEffect(() => {
    const account = accountScope
    const previous = previousAccount.current
    previousAccount.current = account
    if (previous === null || previous === account) return
    setTimeOffReviewId(null)
    setCancelRequest(null)
    setWithdrawRequest(null)
    setTimeOffOpen(false)
    setActionMessage(null)
  }, [accountScope])

  useEffect(() => {
    if (privileged && linkedCallOffId && !announcement) {
      setAnnouncement({ id: linkedCallOffId })
    }
  }, [announcement, linkedCallOffId, privileged])

  useEffect(() => {
    if (searchParams.get('new') === 'time-off') setTimeOffOpen(true)
  }, [searchParams])

  useEffect(() => {
    if (activeTab !== 'time-off' || !linkedRequestId || !session) return
    if (!linkedRequest) return

    document.getElementById(`request-${linkedRequestId}`)?.scrollIntoView?.({ behavior: 'smooth', block: 'center' })

    if (privileged && linkedRequest.status === 'pending' && linkedRequest.employee_id !== session.employeeId && !timeOffReviewId) {
      setSelectionAccount(`${session.employeeId}:${session.accessGeneration}`)
      setTimeOffReviewId(linkedRequestId)
      return
    }
    if (privileged && linkedRequest.status === 'pending' && linkedRequest.employee_id === session.employeeId) {
      if (!actionMessage) {
        setActionMessage('Your request is waiting for a different authorized reviewer. You can withdraw it while it is pending.')
      }
    }
  }, [actionMessage, activeTab, linkedRequestId, linkedRequest, privileged, session, timeOffReviewId])

  useEffect(() => {
    if (!linkedRequestId || !requestQuery.data || activeTab !== 'shift-requests') return
    document.getElementById(`request-${linkedRequestId}`)?.scrollIntoView?.({ behavior: 'smooth', block: 'center' })
  }, [activeTab, linkedRequestId, requestQuery.data])

  function updateSearchParams(update: (next: URLSearchParams) => void) {
    const next = new URLSearchParams(searchParams)
    update(next)
    setSearchParams(next, { replace: true })
  }

  function changeTab(tab: RequestTab) {
    updateSearchParams((next) => {
      next.set('tab', tab)
      next.delete('request')
      next.delete('callOff')
      next.delete('new')
    })
    setActionMessage(null)
  }

  function openTimeOffRequest() {
    setSelectionAccount(accountScope)
    setTimeOffOpen(true)
    updateSearchParams((next) => {
      next.set('tab', 'time-off')
      next.set('new', 'time-off')
      next.delete('request')
    })
  }

  function closeTimeOffRequest() {
    setTimeOffOpen(false)
    if (searchParams.get('new') !== 'time-off') return
    updateSearchParams((next) => next.delete('new'))
  }

  function openTimeOffReview(requestId: string) {
    setSelectionAccount(accountScope)
    setTimeOffReviewId(requestId)
    updateSearchParams((next) => {
      next.set('tab', 'time-off')
      next.set('request', requestId)
    })
  }

  function closeTimeOffReview() {
    setTimeOffReviewId(null)
    if (!linkedRequestId) return
    updateSearchParams((next) => next.delete('request'))
  }

  function openWithdrawRequest(request: TimeOffRequest) {
    setSelectionAccount(accountScope)
    mutation.reset()
    setWithdrawRequest(request)
  }

  function closeWithdrawRequest() {
    if (mutation.isPending) return
    mutation.reset()
    setWithdrawRequest(null)
  }

  function finishWithdrawRequest(request: TimeOffRequest) {
    setActionMessage(`Your request was withdrawn and remains in your history: ${timeOffTypeLabel(request.request_type)} · ${formatRequestDateRange(request)} · Request ID: ${request.id}`)
    setWithdrawRequest(null)
    setTimeOffRefreshKey((value) => value + 1)
  }

  function openCancelRequest(request: TimeOffRequest) {
    setSelectionAccount(accountScope)
    mutation.reset()
    setEndLeaveNow(false)
    setCancelRequest(request)
  }

  function openEndLeaveNow(request: TimeOffRequest) {
    setSelectionAccount(accountScope)
    mutation.reset()
    setEndLeaveNow(true)
    setCancelRequest(request)
  }

  function closeCancelRequest() {
    if (mutation.isPending) return
    mutation.reset()
    setCancelRequest(null)
  }

  function finishCancelRequest() {
    setActionMessage(endLeaveNow
      ? 'Leave ended now and its earlier approved portion was retained. The employee can be considered for scheduling from the recorded end time; no shift was assigned automatically.'
      : 'Approved time off was canceled and its history was retained. The employee can be considered for scheduling again; no shift was assigned automatically.')
    setCancelRequest(null)
    setTimeOffRefreshKey((value) => value + 1)
  }

  function closeCoverageWorkflow() {
    setAnnouncement(null)
    if (!linkedCallOffId) return
    const next = new URLSearchParams(searchParams)
    next.set('tab', 'call-offs')
    next.delete('callOff')
    setSearchParams(next, { replace: true })
  }

  function openCoverageWorkflow(report: CallOffReport) {
    setAnnouncement(report)
    updateSearchParams((next) => {
      next.set('tab', 'call-offs')
      next.set('callOff', report.id)
      next.delete('request')
    })
  }

  return (
    <div className="page page--requests">
      <section className="page-intro workforce-intro">
        <div>
          <p className="eyebrow">Workforce · Self-service</p>
          <h1>Time Off</h1>
          <p className="page-summary">
            {privileged
              ? 'Request your own planned leave and manage the team’s time-off decisions from one dedicated workspace.'
              : 'Request planned time away, follow every decision, and keep urgent call-offs separate.'}
            {activeTab === 'time-off' ? <SygilantRelatedWork workflow="leave" /> : null}
          </p>
        </div>
      </section>

      {!isSupabaseConfigured ? (
        <DataStatePanel icon={DatabaseZap} title="Request workflows ready for the secure connection" tone="setup">
          <p>Requests remain unavailable until authentication and the protected database are connected.</p>
          <ul>
            <li>Guard time-off and call-off forms</li>
            <li>Supervisor approvals protected by MFA</li>
            <li>Durable alert and announcement delivery queues</li>
          </ul>
        </DataStatePanel>
      ) : (activeTab === 'time-off' ? sessionQuery.isPending : requestQuery.isPending) ? (
        <DataStatePanel icon={ClipboardCheck} title="Loading Time Off">
          <p>Getting your requests, current statuses, and any work waiting for review.</p>
        </DataStatePanel>
      ) : (activeTab === 'time-off' ? sessionQuery.isError : requestQuery.isError) ? (
        <DataStatePanel icon={ShieldAlert} title="Time Off could not be loaded" tone="error">
          <p>Your request records are temporarily unavailable. Nothing was changed. Try again in a moment.</p>
          <button className="secondary-button" onClick={() => void (activeTab === 'time-off' ? sessionQuery.refetch() : requestQuery.refetch())} type="button">Try again</button>
        </DataStatePanel>
      ) : (
        <>
          {mutation.isError && activeTab !== 'time-off' ? <div className="inline-alert" role="alert">{mutation.error.message}</div> : null}
          {actionMessage ? <div className="form-feedback form-feedback--success" role="status">{actionMessage}</div> : null}
          <RequestWorkspaceTabs
            activeTab={activeTab}
            callOffCount={requestQuery.data?.callOffs.filter((report) => !report.resolved_at).length ?? null}
            onChange={changeTab}
            shiftRequestCount={requestQuery.data?.shiftRequests.filter((request) => request.status === 'pending').length ?? null}
            timeOffCount={null}
          />
          {activeTab === 'time-off' && session ? (
            <>
            {linkedQuery.isError ? <div className="inline-alert" role="alert">The linked request could not be loaded. Your saved requests have not changed. <button className="secondary-button" onClick={() => void linkedQuery.refetch()} type="button">Try linked request again</button></div> : null}
            {linkedRequestId && linkedQuery.isSuccess && !linkedRequest ? <p role="status">The linked request is unavailable for this account.</p> : null}
            <TimeOffWorkspace
              key={`${session.employeeId}:${session.accessGeneration}`}
              accessGeneration={session.accessGeneration}
              refreshKey={timeOffRefreshKey}
              linkedRequest={linkedRequest}
              highlightedRequestId={linkedRequestId}
              manager={privileged}
              mutation={mutation}
              onNewRequest={openTimeOffRequest}
              onReview={openTimeOffReview}
              onWithdraw={openWithdrawRequest}
              onCancel={openCancelRequest}
              onEndNow={openEndLeaveNow}
              viewerEmployeeId={session.employeeId}
            />
            </>
          ) : activeTab === 'shift-requests' && requestQuery.data ? (
            <ShiftRequestsWorkspace
              employeeTimeZone={requestTimeZone}
              highlightedRequestId={linkedRequestId}
              manager={privileged}
              onDecision={setDecision}
              requests={requestQuery.data.shiftRequests}
            />
          ) : requestQuery.data ? (
            <CallOffWorkspace
              employeeTimeZone={requestTimeZone}
              assignments={guardAssignments}
              callOffs={requestQuery.data.callOffs}
              manager={privileged}
              onConfirm={setPendingCallOff}
              onReviewCoverage={openCoverageWorkflow}
            />
          ) : null}
        </>
      )}

      {pendingCallOff ? <CallOffConfirmation employeeTimeZone={requestTimeZone} mutation={mutation} onClose={() => setPendingCallOff(null)} pending={pendingCallOff} /> : null}
      {session && timeOffOpen && (selectionAccount === accountScope || searchParams.get('new') === 'time-off') ? (
        <TimeOffRequestModal
          key={accountScope}
          employeeId={session.employeeId}
          employeeTimeZone={viewerTimeZone}
          onClose={closeTimeOffRequest}
          onSubmitted={() => { setActionMessage('Time-off request submitted for review.'); setTimeOffRefreshKey((value) => value + 1) }}
          requestHistoryPath="/time-off?tab=time-off"
        />
      ) : null}
      {timeOffReviewId && selectionAccount === accountScope ? (
        <TimeOffReviewDialog
          onClose={closeTimeOffReview}
          onDecided={(message) => { setActionMessage(message); setTimeOffRefreshKey((value) => value + 1) }}
          requestId={timeOffReviewId}
        />
      ) : null}
      {decision ? (
        <DecisionDialog
          mutation={mutation}
          onClose={() => setDecision(null)}
          onDecided={setActionMessage}
          state={decision}
        />
      ) : null}
      {withdrawRequest && verifiedModalRequest && selectionAccount === accountScope ? (
        <WithdrawTimeOffDialog
          mutation={mutation}
          onClose={closeWithdrawRequest}
          onWithdrawn={finishWithdrawRequest}
          request={verifiedModalRequest}
        />
      ) : null}
      {cancelRequest && verifiedModalRequest && selectionAccount === accountScope ? <CancelTimeOffDialog endNow={endLeaveNow} mutation={mutation} onClose={closeCancelRequest} onCanceled={finishCancelRequest} request={verifiedModalRequest}
        statusVerified={modalQuery.isSuccess && modalQuery.data.items.length === 1} statusPending={modalQuery.isFetching} onRefresh={() => void modalQuery.refetch()} /> : null}
      {announcement ? <CoverageWorkflowDialog onClose={closeCoverageWorkflow} onSaved={setActionMessage} report={announcement} /> : null}
    </div>
  )
}
