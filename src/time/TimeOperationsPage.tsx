import { useMemo, useRef, useState, type FormEvent } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { addDays, format } from 'date-fns'
import { BellRing, CheckCircle2, Clock3, FileClock, ShieldAlert } from 'lucide-react'
import { Link } from 'react-router-dom'
import { DataStatePanel } from '../components/DataStatePanel'
import { ModalDialog } from '../components/ModalDialog'
import { CoverageWorkflowDialog } from '../pages/RequestsPage'
import { TimeMaintenanceWorkbench, type TimeMaintenanceFocusRequest } from '../pages/TimePage'
import { getSessionContext } from '../data/auth'
import { getPendingTimeEventCorrections, type PendingCorrection } from '../data/timekeeping'
import {
  acknowledgeOperationalAlert,
  cancelTimeAdjustmentRequest,
  cancelEmployeeCallOff,
  createManualTimeEntry,
  editManualTimeEntry,
  formatTimeOperationsPostLabel,
  getMissingTimeRequestWorkspace,
  getTimekeepingOperationsWorkspace,
  isCallOffReportCurrent,
  isOperationalAlertLive,
  reportEmployeeCallOff,
  resolveOperationalException,
  reviewMissingTimeRequest,
  reviewTimeAdjustmentRequest,
  submitTimeAdjustmentRequest,
  updateEmployeeCallOff,
  resolveZonedFormDateTime,
  type OperationalException,
  type ManualTimeEntry,
  type EmployeeCallOffReport,
  type TimeAdjustmentRequest,
  type TimeOperationsWorkspace,
} from '../data/timeOperations'
import { isSupabaseConfigured } from '../lib/supabase'
import { dateKeyInTimeZone, formatOperationalDateTime, operationalToday } from '../lib/time'
import { reviewPath, useReviewScope } from './reviewScope'
import { adjacentOperationalDate } from './manualPunchWorkday'
import { TimeButton, TimePageHeader, TimeStatusBadge } from './TimeKit'
import { pendingTimeRequestCount, timeCorrectionReviewPath } from './timeCorrectionWorkflow'
import { ZonedDateTimeField } from './ZonedDateTimeField'

type DialogName = 'adjustment' | 'manual' | 'calloff' | null

const EXCEPTION_QUEUE_BATCH_SIZE = 10

function dateKey(value: Date): string {
  return format(value, 'yyyy-MM-dd')
}

function readableStatus(value: string): string {
  return value.replaceAll('_', ' ').replace(/\b\w/g, (letter) => letter.toUpperCase())
}

function coverageStatusLabel(report: EmployeeCallOffReport): string {
  if (!report.coverageStatus) return 'Coverage plan unfinished'
  if (report.coverageStatus === 'open_pool') return 'Open shift published'
  if (report.coverageStatus === 'patrol_review') return 'Patrol review requested'
  return readableStatus(report.coverageStatus)
}

function invalidateOperations(queryClient: ReturnType<typeof useQueryClient>) {
  return Promise.all([
    queryClient.invalidateQueries({ queryKey: ['time-operations-workspace'] }),
    queryClient.invalidateQueries({ queryKey: ['time-exceptions-review'] }),
    queryClient.invalidateQueries({ queryKey: ['time-command-review'] }),
    queryClient.invalidateQueries({ queryKey: ['time-command-operations-workspace'] }),
    queryClient.invalidateQueries({ queryKey: ['time-team-review'] }),
    queryClient.invalidateQueries({ queryKey: ['time-team-summary'] }),
    queryClient.invalidateQueries({ queryKey: ['time-payroll-review'] }),
    queryClient.invalidateQueries({ queryKey: ['daily-attendance-review'] }),
    queryClient.invalidateQueries({ queryKey: ['time-maintenance'] }),
    queryClient.invalidateQueries({ queryKey: ['timekeeping-review'] }),
    queryClient.invalidateQueries({ queryKey: ['timekeeping-dashboard'] }),
    queryClient.invalidateQueries({ queryKey: ['my-time-review'] }),
    queryClient.invalidateQueries({ queryKey: ['my-missing-time-workspace'] }),
    queryClient.invalidateQueries({ queryKey: ['missing-time-request-workspace'] }),
    queryClient.invalidateQueries({ queryKey: ['time-event-correction-queue'] }),
    queryClient.invalidateQueries({ queryKey: ['request-center'] }),
    queryClient.invalidateQueries({ queryKey: ['open-opportunities'] }),
    queryClient.invalidateQueries({ queryKey: ['weekly-schedule'] }),
    queryClient.invalidateQueries({ queryKey: ['time-operations-shell-alerts'] }),
  ])
}

export function TimeOperationsPage() {
  const today = operationalToday()
  const queryClient = useQueryClient()
  const { fromDate, throughDate, setPeriod, validPeriod } = useReviewScope({
    fromDate: dateKey(addDays(today, -14)), throughDate: dateKey(addDays(today, 42)),
  }, 366)
  const [receipt, setReceipt] = useState('')
  const [dialog, setDialog] = useState<DialogName>(null)
  const [selectedRequest, setSelectedRequest] = useState<TimeAdjustmentRequest | null>(null)
  const [exceptionId, setExceptionId] = useState<string | null>(null)
  const [selectedManualEntry, setSelectedManualEntry] = useState<ManualTimeEntry | null>(null)
  const [selectedCallOff, setSelectedCallOff] = useState<EmployeeCallOffReport | null>(null)
  const [coverageCallOff, setCoverageCallOff] = useState<EmployeeCallOffReport | null>(null)
  const [exceptionVisibleCount, setExceptionVisibleCount] = useState(EXCEPTION_QUEUE_BATCH_SIZE)
  const sessionQuery = useQuery({ enabled: isSupabaseConfigured, queryFn: getSessionContext, queryKey: ['session-context'] })
  const workspaceQuery = useQuery({
    enabled: isSupabaseConfigured && sessionQuery.isSuccess && validPeriod,
    queryFn: () => getTimekeepingOperationsWorkspace(fromDate, throughDate),
    queryKey: ['time-operations-workspace', fromDate, throughDate],
    refetchInterval: 30_000,
  })
  const missingTimeWorkspaceQuery = useQuery({
    enabled: isSupabaseConfigured && sessionQuery.isSuccess && validPeriod,
    queryFn: () => getMissingTimeRequestWorkspace(fromDate, throughDate),
    queryKey: ['missing-time-request-workspace', fromDate, throughDate],
    refetchInterval: 30_000,
  })
  const eventCorrectionQuery = useQuery({
    enabled: isSupabaseConfigured && sessionQuery.isSuccess && validPeriod,
    queryFn: () => getPendingTimeEventCorrections({ fromDate, throughDate }),
    queryKey: ['time-event-correction-queue', fromDate, throughDate],
    refetchInterval: 30_000,
  })
  const workspace = workspaceQuery.data
  const adjustmentRequests = useMemo(() => {
    const requests = [...(workspace?.adjustmentRequests ?? []), ...(missingTimeWorkspaceQuery.data?.requests ?? [])]
    return [...new Map(requests.map((request) => [request.id, request])).values()]
  }, [missingTimeWorkspaceQuery.data?.requests, workspace?.adjustmentRequests])
  const ownRequests = useMemo(
    () => adjustmentRequests.filter((request) => request.employeeId === sessionQuery.data?.employeeId),
    [adjustmentRequests, sessionQuery.data?.employeeId],
  )
  const eventCorrections = eventCorrectionQuery.data ?? []
  const ownEventCorrections = eventCorrections.filter((request) => request.employeeId === sessionQuery.data?.employeeId)

  const dateControls = (
    <section className="time-operations-range" aria-label="Workspace date range">
      <label><span>From</span><input max={throughDate} onChange={(event) => { setPeriod({ fromDate: event.target.value, throughDate }); setExceptionVisibleCount(EXCEPTION_QUEUE_BATCH_SIZE) }} type="date" value={fromDate} /></label>
      <label><span>Through</span><input min={fromDate} onChange={(event) => { setPeriod({ fromDate, throughDate: event.target.value }); setExceptionVisibleCount(EXCEPTION_QUEUE_BATCH_SIZE) }} type="date" value={throughDate} /></label>
    </section>
  )
  if (!validPeriod) return <main className="page page--sygshift-time">{dateControls}<p role="alert">Choose a valid date range of up to one year.</p></main>
  if (!isSupabaseConfigured || sessionQuery.isPending || workspaceQuery.isPending || missingTimeWorkspaceQuery.isPending || eventCorrectionQuery.isPending) {
    return <main className="page page--sygshift-time"><DataStatePanel icon={Clock3} title="Loading time workflows"><p>Loading requests, exceptions, manual entries, and operational alerts.</p></DataStatePanel></main>
  }
  if (sessionQuery.isError || workspaceQuery.isError || missingTimeWorkspaceQuery.isError || eventCorrectionQuery.isError || !workspace) {
    return <main className="page page--sygshift-time"><DataStatePanel icon={ShieldAlert} title="Time workflows unavailable" tone="error"><p>{workspaceQuery.error?.message ?? missingTimeWorkspaceQuery.error?.message ?? eventCorrectionQuery.error?.message ?? sessionQuery.error?.message ?? 'The secure workspace could not be loaded.'}</p></DataStatePanel></main>
  }

  const unresolved = workspace.exceptions.filter((exception) => exception.status === 'unresolved')
  const selectedException = unresolved.find((exception) => exception.id === exceptionId)
  async function saved(message: string) {
    setReceipt(message)
    await invalidateOperations(queryClient)
  }
  const visibleUnresolved = unresolved.slice(0, exceptionVisibleCount)
  const hiddenExceptionCount = Math.max(0, unresolved.length - visibleUnresolved.length)
  const pending = adjustmentRequests.filter((request) => request.status === 'submitted' || request.status === 'under_review')
  const visiblePending = workspace.canReviewAdjustments ? pending : ownRequests.filter((request) => request.status === 'submitted' || request.status === 'under_review')
  const visibleEventCorrections = workspace.canReviewAdjustments ? eventCorrections : ownEventCorrections
  const pendingRequestTotal = pendingTimeRequestCount(visiblePending.length, visibleEventCorrections.length)
  const ownOpenRequestTotal = pendingTimeRequestCount(
    ownRequests.filter((request) => request.status === 'submitted' || request.status === 'under_review').length,
    ownEventCorrections.length,
  )
  const urgent = workspace.alerts.filter((alert) => (
    isOperationalAlertLive(alert, workspace.serverTimestamp)
    && alert.priority === 'urgent'
    && !alert.acknowledgedAt
  ))
  const activeCallOffReports = workspace.callOffReports.filter((report) => (
    isCallOffReportCurrent(report, workspace.serverTimestamp)
  ))

  return (
    <main className="page page--sygshift-time">
      <TimePageHeader
        actions={<div className="time-operations-header-actions"><TimeButton onClick={() => setDialog('adjustment')} variant="secondary">Request a time change</TimeButton>{workspace.canCreateManualEntry ? <TimeButton onClick={() => setDialog('manual')} variant="secondary">Add manual time</TimeButton> : null}{workspace.canReportCallOff ? <TimeButton onClick={() => setDialog('calloff')} variant="danger">Report Sick / Call-Off</TimeButton> : null}</div>}
        eyebrow="Time workflows"
        summary="Review exceptions without rewriting valid punches, process employee requests, and document operational attendance decisions."
        title="Time Operations"
      />

      {dateControls}
      {receipt ? <p className="inline-success" role="status">{receipt}</p> : null}

      {urgent.length > 0 ? <AlertQueue alerts={urgent} onChanged={() => invalidateOperations(queryClient)} /> : null}

      <section className="time-operations-metrics" aria-label="Time workflow totals">
        <article><span>Unresolved exceptions</span><strong>{unresolved.length}</strong><small>Automatic clock-outs and missed starts</small></article>
        <article><span>Requests awaiting review</span><strong>{pendingRequestTotal}</strong><small>Employee-submitted time changes</small></article>
        <article><span>Manual entries</span><strong>{workspace.manualEntries.length}</strong><small>Audited paired time records</small></article>
        <article><span>Your open requests</span><strong>{ownOpenRequestTotal}</strong><small>Track decisions and history here</small></article>
      </section>

      <div className="time-operations-grid">
        <section className="time-operations-panel time-operations-panel--compact-queue">
          <div className="time-operations-panel__heading"><div><p className="eyebrow">Exception queue</p><h2>Operational time exceptions</h2></div><TimeStatusBadge tone={unresolved.length ? 'warning' : 'good'}>{unresolved.length ? `${unresolved.length} open` : 'Clear'}</TimeStatusBadge></div>
          {workspace.canViewOperations ? unresolved.length ? visibleUnresolved.map((exception) => (
            <article className="time-workflow-row time-workflow-row--compact" key={exception.id}>
              <div><strong>{exception.employeeName}</strong><span>{readableStatus(exception.exceptionCode)} · {exception.location}</span><small>{formatOperationalDateTime(exception.scheduledStartAt, { timeZone: 'America/Denver' })} – {formatOperationalDateTime(exception.scheduledEndAt, { timeZone: 'America/Denver' })}</small></div>
              {workspace.canResolveExceptions || sessionQuery.data.permissions?.includes('time.manage') ?
                <TimeButton onClick={() => { setReceipt(''); setExceptionId(exception.id) }} variant="secondary">Review</TimeButton> : null}
            </article>
          )) : <EmptyMessage icon={CheckCircle2} title="No unresolved operational exceptions" /> : <EmptyMessage icon={ShieldAlert} title="Operations access is not enabled" />}
          {workspace.canViewOperations && unresolved.length > EXCEPTION_QUEUE_BATCH_SIZE ? (
            <div className="time-operations-queue-controls" aria-live="polite">
              <span>Showing {visibleUnresolved.length} of {unresolved.length}</span>
              <div>
                {hiddenExceptionCount > 0 ? <TimeButton onClick={() => setExceptionVisibleCount((count) => Math.min(count + EXCEPTION_QUEUE_BATCH_SIZE, unresolved.length))} type="button" variant="secondary">Show next {Math.min(EXCEPTION_QUEUE_BATCH_SIZE, hiddenExceptionCount)}</TimeButton> : null}
                {exceptionVisibleCount > EXCEPTION_QUEUE_BATCH_SIZE ? <TimeButton onClick={() => setExceptionVisibleCount(EXCEPTION_QUEUE_BATCH_SIZE)} type="button" variant="secondary">Show first 10</TimeButton> : null}
              </div>
            </div>
          ) : null}
        </section>

        <section className="time-operations-panel">
          <div className="time-operations-panel__heading"><div><p className="eyebrow">Employee requests</p><h2>Time-adjustment decisions</h2></div><TimeStatusBadge tone={pendingRequestTotal ? 'warning' : 'good'}>{pendingRequestTotal ? `${pendingRequestTotal} waiting` : 'Clear'}</TimeStatusBadge></div>
          {pendingRequestTotal ? (
            <>
              {visiblePending.map((request) => (
                <article className="time-workflow-row" key={request.id}>
                  <div><strong>{request.employeeName}</strong><span>{readableStatus(request.issueType)} · {request.workDate}</span><small>{request.reason} · {readableStatus(request.status)}</small><RequestDecisionHistory actions={workspace.adjustmentRequestActions.filter((action) => action.requestId === request.id)} /></div>
                  {workspace.canReviewAdjustments ? <TimeButton onClick={() => setSelectedRequest(request)} variant="secondary">Review</TimeButton> : <CancelRequestButton id={request.id} onChanged={() => invalidateOperations(queryClient)} />}
                </article>
              ))}
              {visibleEventCorrections.map((correction) => (
                <PunchCorrectionRequestRow
                  canReview={workspace.canReviewAdjustments}
                  correction={correction}
                  key={correction.id}
                  shift={workspace.shifts.find((shift) => shift.employeeId === correction.employeeId && shift.shiftId === correction.shiftId)}
                />
              ))}
            </>
          ) : <EmptyMessage icon={FileClock} title="No time-adjustment requests in this range" />}
        </section>
      </div>

      {workspace.canViewOperations ? (
        <section className="time-operations-panel">
          <div className="time-operations-panel__heading"><div><p className="eyebrow">Audit history</p><h2>Manual time entries</h2></div></div>
          {workspace.manualEntries.length ? workspace.manualEntries.map((entry) => (
            <article className="time-workflow-row time-workflow-row--wide" key={entry.id}>
              <div><strong>{entry.employeeName}</strong><span>{formatOperationalDateTime(entry.clockInAt)} – {formatOperationalDateTime(entry.clockOutAt)}</span><small>{entry.reason} · entered by {entry.createdBy}{entry.lastEditedAt ? ` · last edited ${formatOperationalDateTime(entry.lastEditedAt)}` : ''}</small></div>
              <div className="time-workflow-row__actions"><TimeStatusBadge tone="good">{readableStatus(entry.approvalStatus)}</TimeStatusBadge>{workspace.canEditManualEntry ? <TimeButton onClick={() => setSelectedManualEntry(entry)} variant="secondary">Edit</TimeButton> : null}</div>
            </article>
          )) : <EmptyMessage icon={Clock3} title="No manual entries in this range" />}
        </section>
      ) : null}

      {workspace.canViewOperations ? (
        <section className="time-operations-panel">
          <div className="time-operations-panel__heading"><div><p className="eyebrow">Active attendance</p><h2>Current sick and call-off records</h2></div><TimeStatusBadge tone={activeCallOffReports.length ? 'warning' : 'good'}>{activeCallOffReports.length ? `${activeCallOffReports.length} active` : 'Clear'}</TimeStatusBadge></div>
          {activeCallOffReports.length ? activeCallOffReports.map((report) => (
            <article className="time-workflow-row time-workflow-row--wide" key={report.id}>
              <div><strong>{report.employeeName}</strong><span>{readableStatus(report.callOffType)} · {report.location}</span><small>{formatOperationalDateTime(report.startsAt, { timeZone: report.timeZone })} – {formatOperationalDateTime(report.endsAt, { timeZone: report.timeZone })} · received by {report.receivedBy || 'authorized user'}</small></div>
              <div className="time-workflow-row__actions"><TimeStatusBadge tone="warning">{coverageStatusLabel(report)}</TimeStatusBadge>{workspace.canReportCallOff ? <><TimeButton onClick={() => setCoverageCallOff(report)} variant="primary">{report.coverageStatus ? 'Review coverage' : 'Finish coverage'}</TimeButton><TimeButton onClick={() => setSelectedCallOff(report)} variant="secondary">Maintain</TimeButton></> : null}</div>
            </article>
          )) : <EmptyMessage icon={CheckCircle2} title="No active call-offs in this range" />}
        </section>
      ) : null}

      {dialog === 'adjustment' ? <AdjustmentDialog onClose={() => setDialog(null)} onSaved={() => invalidateOperations(queryClient)} workspace={workspace} employeeId={sessionQuery.data.employeeId} /> : null}
      {dialog === 'manual' ? <ManualEntryDialog onClose={() => setDialog(null)} onSaved={() => saved('Manual clock-in and clock-out saved. Check any remaining exceptions before adding more time.')} workspace={workspace} /> : null}
      {dialog === 'calloff' ? <CallOffDialog onClose={() => setDialog(null)} onSaved={() => invalidateOperations(queryClient)} workspace={workspace} /> : null}
      {selectedRequest ? <RequestReviewDialog onClose={() => setSelectedRequest(null)} onSaved={() => invalidateOperations(queryClient)} request={selectedRequest} /> : null}
      {selectedException && workspace.canViewOperations ? <ExceptionReviewDialog
        canCorrect={sessionQuery.data.permissions?.includes('time.manage') ?? false}
        canResolve={workspace.canResolveExceptions}
        exception={selectedException}
        key={selectedException.id}
        onClose={() => setExceptionId(null)}
        onSaved={saved}
      /> : null}
      {selectedManualEntry ? <ManualEntryEditDialog entry={selectedManualEntry} onClose={() => setSelectedManualEntry(null)} onSaved={() => saved('Manual time correction saved. The original punches remain in the audit history.')} workspace={workspace} /> : null}
      {selectedCallOff ? <CallOffMaintenanceDialog onClose={() => setSelectedCallOff(null)} onSaved={() => invalidateOperations(queryClient)} report={selectedCallOff} /> : null}
      {coverageCallOff ? <CoverageWorkflowDialog initialMode={coverageCallOff.replacementNeeded ? 'open_pool' : 'no_replacement'} onClose={() => setCoverageCallOff(null)} onSaved={() => invalidateOperations(queryClient)} report={coverageCallOff} /> : null}
    </main>
  )
}

const manualEntryChangedMessage = 'This manual entry changed. Close this window and reopen the updated entry before saving.'

function ManualEntryEditDialog({ entry, onClose, onSaved, workspace }: { entry: ManualTimeEntry; onClose: () => void; onSaved: () => Promise<unknown>; workspace: TimeOperationsWorkspace }) {
  const queryClient = useQueryClient()
  const [confirmWarnings, setConfirmWarnings] = useState(false)
  const [postId, setPostId] = useState(entry.postId ?? '')
  const [formError, setFormError] = useState('')
  const submitting = useRef(false)
  const mutation = useMutation({
    mutationFn: editManualTimeEntry,
    onSuccess: async () => { await onSaved(); onClose() },
    onError: async (error) => {
      if (error.message === manualEntryChangedMessage) {
        await queryClient.invalidateQueries({ queryKey: ['time-operations-workspace'] })
      }
    },
    onSettled: () => { submitting.current = false },
  })
  const current = workspace.manualEntries.find((row) => row.id === entry.id)
  const changed = mutation.error?.message === manualEntryChangedMessage || !current
    || current.clockInAt !== entry.clockInAt || current.clockOutAt !== entry.clockOutAt
    || current.lastEditedAt !== entry.lastEditedAt
  const error = changed && !mutation.isPending ? manualEntryChangedMessage : formError || mutation.error?.message
  const linkedShift = workspace.shifts.find((shift) => shift.employeeId === entry.employeeId && shift.shiftId === entry.shiftId)
  const timeZone = linkedShift?.timeZone ?? workspace.posts.find((post) => post.id === postId)?.timeZone ?? 'America/Denver'
  const originalTimeZone = linkedShift?.timeZone
    ?? workspace.posts.find((post) => post.id === entry.postId)?.timeZone ?? 'America/Denver'
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (submitting.current || changed) return
    const data = new FormData(event.currentTarget)
    setFormError('')
    if (entry.shiftId && !linkedShift) {
      setFormError('The linked shift is unavailable. Verify the shift before editing this entry.')
      return
    }
    try {
      submitting.current = true
      mutation.mutate({
        id: entry.id,
        expectedClockInAt: entry.clockInAt,
        expectedClockOutAt: entry.clockOutAt,
        expectedLastEditedAt: entry.lastEditedAt,
        clockInAt: resolveZonedFormDateTime(data, 'clockInAt', timeZone, entry.clockInAt, originalTimeZone),
        clockOutAt: resolveZonedFormDateTime(data, 'clockOutAt', timeZone, entry.clockOutAt, originalTimeZone),
        shiftId: entry.shiftId,
        postId: linkedShift ? linkedShift.postId : (postId || null),
        reason: String(data.get('reason')),
        notes: String(data.get('notes') || '') || null,
        confirmWarnings,
      })
    } catch (failure) {
      submitting.current = false
      setFormError(failure instanceof Error ? failure.message : 'Check the corrected date and time.')
    }
  }
  return (
    <ModalDialog busy={mutation.isPending} className="modal-dialog--time-workflow" description="The source punches remain intact. SygShift appends corrections and a before-and-after audit record." onClose={onClose} title={`Edit ${entry.employeeName}'s manual time`}>
      <form className="time-workflow-form" inert={mutation.isPending} onSubmit={submit}>
        <label>
          <span>Related scheduled shift</span>
          <select disabled value={entry.shiftId ?? ''}>
            <option value={entry.shiftId ?? ''}>{linkedShift
              ? `${formatOperationalDateTime(linkedShift.startsAt, { timeZone: linkedShift.timeZone })} · ${linkedShift.location}`
              : entry.shiftId ? 'Original shift unavailable' : 'No related shift'}</option>
          </select>
        </label>
        <p className="field-help">{entry.shiftId
          ? 'This pair stays on its original shift. You can correct the times here. For a wrong assignment, ask Payroll to review both punches.'
          : 'This pair stays unlinked. You can correct the times and Site/Post here without assigning a shift.'}</p>
        <label>
          <span>Site / post</span>
          <select disabled={Boolean(entry.shiftId)} onChange={(event) => setPostId(event.target.value)} required={!entry.shiftId} value={linkedShift ? (linkedShift.postId ?? '') : postId}>
            <option value="">{linkedShift && !linkedShift.postId ? 'Event location comes from the linked shift' : 'Choose site / post'}</option>
            {workspace.posts.map((post) => <option key={post.id} value={post.id}>{formatTimeOperationsPostLabel(post)}</option>)}
          </select>
          <small className="field-help">For patrol time, choose the exact client/accounting Site/Post, such as MG Properties, PERA, or Patrol Libraries and Elevon. Use a general Patrol post only when that was the actual assignment.</small>
        </label>
        <div className="time-workflow-form__two"><ZonedDateTimeField label="Clock-in" name="clockInAt" originalInstant={entry.clockInAt} originalTimeZone={originalTimeZone} required showError={false} timeZone={timeZone} /><ZonedDateTimeField label="Clock-out" name="clockOutAt" originalInstant={entry.clockOutAt} originalTimeZone={originalTimeZone} required showError={false} timeZone={timeZone} /></div>
        <label><span>Edit reason</span><input maxLength={200} name="reason" required /></label>
        <label><span>Notes</span><textarea defaultValue={entry.notes ?? ''} maxLength={1000} name="notes" rows={3} /></label>
        <label className="time-workflow-confirm"><input checked={confirmWarnings} onChange={(event) => setConfirmWarnings(event.target.checked)} type="checkbox" /><span>I reviewed the corrected times and authorize saving if SygShift detects a disclosed warning.</span></label>
        {error ? <div className="inline-alert" role="alert">{error}</div> : null}
        {entry.shiftId && !linkedShift ? <p role="alert">The linked shift is unavailable. Verify the original shift before editing.</p> : null}
        <div className="time-workflow-form__actions"><TimeButton onClick={onClose} type="button" variant="secondary">Cancel</TimeButton><TimeButton disabled={changed || Boolean(entry.shiftId && !linkedShift)} loading={mutation.isPending} type="submit" variant="primary">Save correction</TimeButton></div>
      </form>
    </ModalDialog>
  )
}

function EmptyMessage({ icon: Icon, title }: { icon: typeof Clock3; title: string }) {
  return <div className="time-workflow-empty"><Icon aria-hidden="true" size={25} /><strong>{title}</strong></div>
}

function PunchCorrectionRequestRow({
  canReview,
  correction,
  shift,
}: {
  canReview: boolean
  correction: PendingCorrection
  shift?: TimeOperationsWorkspace['shifts'][number]
}) {
  // Operations allows 367 days; payroll review allows only 46. A clock-out may be the next day.
  const date = dateKeyInTimeZone(new Date(shift?.startsAt ?? correction.recordedAt))
  const fromDate = shift ? date : adjacentOperationalDate(date, -1)
  const throughDate = shift ? date : adjacentOperationalDate(date, 1)
  return (
    <article className="time-workflow-row" key={correction.id}>
      <div>
        <strong>{correction.employeeName}</strong>
        <span>{correction.voided ? 'Void punch' : `Correct ${readableStatus(correction.kind)}`} · {formatOperationalDateTime(correction.recordedAt)}</span>
        <small>{correction.reason} · Awaiting review</small>
      </div>
      {canReview ? (
        <Link className="time-button time-button--secondary" to={timeCorrectionReviewPath({ employeeId: correction.employeeId, fromDate, throughDate })}>Review</Link>
      ) : <TimeStatusBadge tone="warning">Awaiting review</TimeStatusBadge>}
    </article>
  )
}

function RequestDecisionHistory({ actions }: { actions: TimeOperationsWorkspace['adjustmentRequestActions'] }) {
  if (actions.length === 0) return null
  return <details className="time-request-history"><summary>Decision history</summary><ol>{actions.map((action) => <li key={action.id}><strong>{readableStatus(action.action)}</strong><span>{action.note || 'No additional note.'}</span><small>{action.actor} · {formatOperationalDateTime(action.createdAt)}</small></li>)}</ol></details>
}

function AdjustmentDialog({ employeeId, onClose, onSaved, workspace }: { employeeId: string; onClose: () => void; onSaved: () => Promise<unknown>; workspace: TimeOperationsWorkspace }) {
  const employeeShifts = workspace.shifts.filter((shift) => shift.employeeId === employeeId)
  const [issueType, setIssueType] = useState<'clock_in' | 'clock_out' | 'both_punches' | 'missing_shift' | 'other'>('both_punches')
  const [shiftId, setShiftId] = useState('')
  const selectedShift = employeeShifts.find((shift) => shift.shiftId === shiftId)
  const timeZone = selectedShift?.timeZone ?? 'America/Denver'
  const mutation = useMutation({ mutationFn: ({ data, timeZone, issueType }: { data: FormData; timeZone: string; issueType: TimeAdjustmentRequest['issueType'] }) => submitTimeAdjustmentRequest({
    shiftId: String(data.get('shiftId') || '') || null,
    workDate: String(data.get('workDate')),
    issueType,
    requestedClockInAt: data.get('clockInAt') ? resolveZonedFormDateTime(data, 'clockInAt', timeZone) : null,
    requestedClockOutAt: data.get('clockOutAt') ? resolveZonedFormDateTime(data, 'clockOutAt', timeZone) : null,
    reason: String(data.get('reason')),
    notes: String(data.get('notes') || '') || null,
  }), onSuccess: async () => { await onSaved(); onClose() } })
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    mutation.mutate({ data: new FormData(event.currentTarget), timeZone, issueType })
  }
  return <ModalDialog busy={mutation.isPending} className="modal-dialog--time-workflow" description="Submitting a request does not change payroll until an authorized reviewer approves it." onClose={onClose} title="Request a time adjustment">
    <form className="time-workflow-form" inert={mutation.isPending} onSubmit={submit}>
      <label><span>Scheduled shift (optional)</span><select name="shiftId" onChange={(event) => { setShiftId(event.target.value); if (event.target.value) setIssueType('both_punches') }} value={shiftId}><option value="">No scheduled shift / missing shift</option>{employeeShifts.map((shift) => <option key={shift.shiftId} value={shift.shiftId}>{formatOperationalDateTime(shift.startsAt, { timeZone: shift.timeZone })} · {shift.location}</option>)}</select></label>
      <label><span>Work date</span><input name="workDate" required type="date" /></label>
      <label><span>What needs correction?</span><select onChange={(event) => setIssueType(event.target.value as typeof issueType)} value={issueType}><option value="clock_in">Clock-in</option><option value="clock_out">Clock-out</option><option value="both_punches">Both punches</option><option value="missing_shift">Missing shift</option><option value="other">Other issue</option></select></label>
      <div className="time-workflow-form__two"><ZonedDateTimeField label="Requested clock-in" name="clockInAt" showError={false} timeZone={timeZone} /><ZonedDateTimeField label="Requested clock-out" name="clockOutAt" showError={false} timeZone={timeZone} /></div>
      <label><span>Reason</span><input maxLength={160} name="reason" required /></label>
      <label><span>Notes</span><textarea maxLength={1000} name="notes" rows={4} /></label>
      {mutation.isError ? <div className="inline-alert" role="alert">{mutation.error.message}</div> : null}
      <div className="time-workflow-form__actions"><TimeButton onClick={onClose} type="button" variant="secondary">Cancel</TimeButton><TimeButton type="submit" variant="primary">Submit request</TimeButton></div>
    </form>
  </ModalDialog>
}

function ManualEntryDialog({ onClose, onSaved, workspace }: { onClose: () => void; onSaved: () => Promise<unknown>; workspace: TimeOperationsWorkspace }) {
  const [employeeId, setEmployeeId] = useState('')
  const [shiftId, setShiftId] = useState('')
  const [postId, setPostId] = useState('')
  const [confirmWarnings, setConfirmWarnings] = useState(false)
  const [exceptionId, setExceptionId] = useState('')
  const [workDate, setWorkDate] = useState(() => dateKeyInTimeZone(new Date(workspace.serverTimestamp)))
  const [formVersion, setFormVersion] = useState(0)
  const [formError, setFormError] = useState('')
  const submitting = useRef(false)
  const shifts = workspace.shifts.filter((shift) => shift.employeeId === employeeId)
  const linkedShift = shifts.find((shift) => shift.shiftId === shiftId)
  const timeZone = linkedShift?.timeZone ?? workspace.posts.find((post) => post.id === postId)?.timeZone ?? 'America/Denver'
  const eligible = workspace.canResolveExceptions && linkedShift ? workspace.exceptions.filter((item) =>
    item.status === 'unresolved' && item.exceptionCode === 'missing_clock_in' && item.employeeId === employeeId
    && item.shiftId === linkedShift.shiftId && dateKeyInTimeZone(new Date(item.scheduledStartAt)) === workDate) : []
  const mutation = useMutation({
    mutationFn: (entry: Parameters<typeof createManualTimeEntry>[0]) => createManualTimeEntry(entry),
    onSuccess: async () => { await onSaved(); onClose() },
    onSettled: () => { submitting.current = false },
  })
  function resetTarget(nextEmployee: string, nextShift: string) {
    if (submitting.current) return
    if (employeeId) setFormVersion((value) => value + 1)
    setEmployeeId(nextEmployee)
    setShiftId(nextShift)
    setPostId('')
    setExceptionId('')
    setConfirmWarnings(false)
    setFormError('')
    mutation.reset()
    const shift = workspace.shifts.find((item) => item.employeeId === nextEmployee && item.shiftId === nextShift)
    setWorkDate(dateKeyInTimeZone(new Date(shift?.startsAt ?? workspace.serverTimestamp)))
  }
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (submitting.current) return
    const data = new FormData(event.currentTarget)
    setFormError('')
    try {
      if (!workspace.employees.some((person) => person.id === employeeId)
        || (shiftId && !linkedShift) || (!linkedShift && !workspace.posts.some((post) => post.id === postId))) {
        throw new Error('The employee, shift or post is no longer available. Review the selection.')
      }
      const clockInAt = resolveZonedFormDateTime(data, 'clockInAt', timeZone)
      const clockOutAt = resolveZonedFormDateTime(data, 'clockOutAt', timeZone)
      if (Date.parse(clockOutAt) <= Date.parse(clockInAt)) throw new Error('Clock-out must follow clock-in. Check both dates for overnight work.')
      const exception = eligible.find((item) => item.id === exceptionId)
      if (exceptionId && (!exception || Date.parse(clockOutAt) <= Date.parse(exception.scheduledStartAt)
        || Date.parse(clockInAt) >= Date.parse(exception.scheduledEndAt))) {
        throw new Error('The selected exception must still be open and match this employee, shift and worked time.')
      }
      if (workspace.manualEntries.some((entry) => entry.employeeId === employeeId
        && Date.parse(entry.clockInAt) === Date.parse(clockInAt) && Date.parse(entry.clockOutAt) === Date.parse(clockOutAt))) {
        throw new Error('This clock-in and clock-out are already recorded. Review the existing manual entry instead.')
      }
      submitting.current = true
      mutation.mutate({
        employeeId, workDate, clockInAt, clockOutAt, shiftId: linkedShift?.shiftId ?? null,
        postId: linkedShift ? linkedShift.postId : (postId || null), exceptionId: exception?.id ?? null,
        reason: String(data.get('reason')).trim(), notes: String(data.get('notes') || '') || null, confirmWarnings,
      })
    } catch (error) {
      submitting.current = false
      setFormError(error instanceof Error ? error.message : 'Check the manual entry.')
    }
  }
  return (
    <ModalDialog busy={mutation.isPending} className="modal-dialog--time-workflow" description="Use this only when both punches are missing. For a single missing punch, check the existing time record and add only the missing event." onClose={onClose} title="Add manual time">
      <form className="time-workflow-form" inert={mutation.isPending} onSubmit={submit} key={formVersion}
        onChangeCapture={(event) => {
          if (!(event.target instanceof HTMLInputElement && event.target.type === 'checkbox')) setConfirmWarnings(false)
        }}>
        <label><span>Employee</span><select onChange={(event) => resetTarget(event.target.value, '')} required value={employeeId}><option value="">Choose employee</option>{workspace.employees.map((employee) => <option key={employee.id} value={employee.id}>{employee.name}</option>)}</select></label>
        <label><span>Related scheduled shift</span><select onChange={(event) => resetTarget(employeeId, event.target.value)} value={shiftId}><option value="">No related shift</option>{shifts.map((shift) => <option key={shift.shiftId} value={shift.shiftId}>{formatOperationalDateTime(shift.startsAt, { timeZone: shift.timeZone })} · {shift.location}</option>)}</select></label>
        <label>
          <span>Site / post</span>
          <select disabled={Boolean(linkedShift)} onChange={(event) => setPostId(event.target.value)} required={!linkedShift} value={linkedShift ? (linkedShift.postId ?? '') : postId}>
            <option value="">{linkedShift && !linkedShift.postId ? 'Event location comes from the linked shift' : 'Choose site / post'}</option>
            {workspace.posts.map((post) => <option key={post.id} value={post.id}>{formatTimeOperationsPostLabel(post)}</option>)}
          </select>
          <small className="field-help">For patrol time, choose the exact client/accounting Site/Post, such as MG Properties, PERA, or Patrol Libraries and Elevon. Use a general Patrol post only when that was the actual assignment.</small>
        </label>
        <label><span>Work date</span><input name="workDate" onChange={(event) => { setWorkDate(event.target.value); setExceptionId(''); setConfirmWarnings(false) }} readOnly={Boolean(linkedShift)} required type="date" value={workDate} /></label>
        {eligible.length || exceptionId ? <label><span>Exception being resolved</span>
          <select name="exceptionId" onChange={(event) => setExceptionId(event.target.value)} value={exceptionId}>
            <option value="">None</option>
            {eligible.map((item) => <option key={item.id} value={item.id}>{readableStatus(item.exceptionCode)} · {item.location} · {formatOperationalDateTime(item.scheduledStartAt)}</option>)}
            {exceptionId && !eligible.some((item) => item.id === exceptionId) ? <option disabled value={exceptionId}>No longer available — review selection</option> : null}
          </select>
        </label> : null}
        <div className="time-workflow-form__two"><ZonedDateTimeField label="Clock-in" name="clockInAt" required showError={false} timeZone={timeZone} /><ZonedDateTimeField label="Clock-out" name="clockOutAt" required showError={false} timeZone={timeZone} /></div>
        <label><span>Entry reason</span><input maxLength={200} name="reason" required /></label>
        <label><span>Notes</span><textarea maxLength={1000} name="notes" rows={3} /></label>
        <label className="time-workflow-confirm"><input checked={confirmWarnings} onChange={(event) => setConfirmWarnings(event.target.checked)} type="checkbox" /><span>I reviewed the times and authorize saving if SygShift detects a schedule, overlap, or long-shift warning.</span></label>
        {formError || mutation.isError ? <div className="inline-alert" role="alert">{formError || mutation.error?.message}</div> : null}
        <div className="time-workflow-form__actions"><TimeButton onClick={onClose} type="button" variant="secondary">Cancel</TimeButton><TimeButton loading={mutation.isPending} type="submit" variant="primary">Save manual entry</TimeButton></div>
      </form>
    </ModalDialog>
  )
}

function CallOffDialog({ onClose, onSaved, workspace }: { onClose: () => void; onSaved: () => Promise<unknown>; workspace: TimeOperationsWorkspace }) {
  const [employeeId, setEmployeeId] = useState('')
  const [recordedCallOff, setRecordedCallOff] = useState<{ id: string; replacementNeeded: boolean } | null>(null)
  const mutation = useMutation({ mutationFn: ({ data, employeeId, originalInstant }: { data: FormData; employeeId: string; originalInstant: string }) => reportEmployeeCallOff({ employeeId, shiftId: String(data.get('shiftId')), callOffType: data.get('callOffType') as 'sick' | 'other', reason: String(data.get('reason')), callReceivedAt: resolveZonedFormDateTime(data, 'callReceivedAt', 'America/Denver', originalInstant, 'America/Denver'), notes: String(data.get('notes') || '') || null, replacementNeeded: data.get('replacementNeeded') === 'on', operationalDetails: String(data.get('operationalDetails') || '') || null }), onSuccess: async (result, input) => { await onSaved(); setRecordedCallOff({ id: result.id, replacementNeeded: input.data.get('replacementNeeded') === 'on' }) } })
  const shifts = workspace.shifts.filter((shift) => shift.employeeId === employeeId && new Date(shift.endsAt) >= new Date(workspace.serverTimestamp))
  function submit(event: FormEvent<HTMLFormElement>) { event.preventDefault(); mutation.mutate({ data: new FormData(event.currentTarget), employeeId, originalInstant: workspace.serverTimestamp }) }
  if (recordedCallOff) return <CoverageWorkflowDialog initialMode={recordedCallOff.replacementNeeded ? 'open_pool' : 'no_replacement'} onClose={onClose} onSaved={async () => { await onSaved() }} report={recordedCallOff} />
  return <ModalDialog busy={mutation.isPending} className="modal-dialog--time-workflow modal-dialog--call-off" description="Creates a persistent urgent alert and keeps the original scheduled shift in the audit record." onClose={onClose} title="Report Sick / Call-Off">
    <form className="time-workflow-form" inert={mutation.isPending} onSubmit={submit}>
      <label><span>Employee</span><select onChange={(event) => setEmployeeId(event.target.value)} required value={employeeId}><option value="">Choose employee</option>{workspace.employees.map((employee) => <option key={employee.id} value={employee.id}>{employee.name}</option>)}</select></label>
      <label><span>Scheduled shift</span><select name="shiftId" required><option value="">Choose shift</option>{shifts.map((shift) => <option key={shift.shiftId} value={shift.shiftId}>{formatOperationalDateTime(shift.startsAt, { timeZone: shift.timeZone })} · {shift.location}</option>)}</select></label>
      <div className="time-workflow-form__two"><label><span>Call-off type</span><select name="callOffType"><option value="sick">Sick</option><option value="other">Other</option></select></label><ZonedDateTimeField label="Call received" name="callReceivedAt" originalInstant={workspace.serverTimestamp} originalTimeZone="America/Denver" required showError={false} timeZone="America/Denver" /></div>
      <label><span>Reason</span><input maxLength={200} name="reason" required /></label>
      <label><span>Notes</span><textarea maxLength={1000} name="notes" rows={3} /></label>
      <label><span>Operational details</span><textarea maxLength={1000} name="operationalDetails" rows={3} /></label>
      <label className="time-workflow-confirm"><input defaultChecked name="replacementNeeded" type="checkbox" /><span>Replacement coverage is needed.</span></label>
      {mutation.isError ? <div className="inline-alert" role="alert">{mutation.error.message}</div> : null}
      <div className="time-workflow-form__actions"><TimeButton onClick={onClose} type="button" variant="secondary">Cancel</TimeButton><TimeButton type="submit" variant="danger">Record call-off</TimeButton></div>
    </form>
  </ModalDialog>
}

function CallOffMaintenanceDialog({ onClose, onSaved, report }: { onClose: () => void; onSaved: () => Promise<unknown>; report: EmployeeCallOffReport }) {
  const [mode, setMode] = useState<'update' | 'cancel'>('update')
  const mutation = useMutation({
    mutationFn: async (form: FormData) => {
      if (mode === 'cancel') return cancelEmployeeCallOff(report.id, String(form.get('cancellationReason')))
      return updateEmployeeCallOff({
        id: report.id,
        callOffType: form.get('callOffType') as 'sick' | 'other',
        reason: String(form.get('reason')),
        notes: String(form.get('notes') || '') || null,
        operationalDetails: String(form.get('operationalDetails') || '') || null,
        replacementNeeded: form.get('replacementNeeded') === 'on',
      })
    },
    onSuccess: async () => { await onSaved(); onClose() },
  })
  function submit(event: FormEvent<HTMLFormElement>) { event.preventDefault(); mutation.mutate(new FormData(event.currentTarget)) }
  return <ModalDialog busy={mutation.isPending} className="modal-dialog--time-workflow modal-dialog--call-off" description="Updates and cancellations are permission-checked and added to the permanent call-off audit history." onClose={onClose} title={`Maintain ${report.employeeName}'s call-off`}><form className="time-workflow-form" onSubmit={submit}><div className="time-request-summary"><strong>{report.location}</strong><span>{formatOperationalDateTime(report.startsAt, { timeZone: report.timeZone })} – {formatOperationalDateTime(report.endsAt, { timeZone: report.timeZone })}</span><small>Received by {report.receivedBy || 'authorized user'} · {formatOperationalDateTime(report.callReceivedAt, { timeZone: report.timeZone })}</small></div><div className="time-workflow-mode" role="group" aria-label="Maintenance action"><TimeButton onClick={() => setMode('update')} type="button" variant={mode === 'update' ? 'primary' : 'secondary'}>Update record</TimeButton><TimeButton onClick={() => setMode('cancel')} type="button" variant={mode === 'cancel' ? 'danger' : 'secondary'}>Cancel call-off</TimeButton></div>{mode === 'update' ? <><label><span>Call-off type</span><select defaultValue={report.callOffType} name="callOffType"><option value="sick">Sick</option><option value="other">Other</option></select></label><label><span>Reason</span><input defaultValue={report.reason} maxLength={200} name="reason" required /></label><label><span>Update notes</span><textarea maxLength={1000} name="notes" rows={3} /></label><label><span>Operational details</span><textarea defaultValue={report.operationalDetails ?? ''} maxLength={1000} name="operationalDetails" rows={3} /></label><label className="time-workflow-confirm"><input defaultChecked={report.replacementNeeded} name="replacementNeeded" type="checkbox" /><span>Replacement coverage is needed.</span></label></> : <label><span>Cancellation reason</span><textarea maxLength={1000} name="cancellationReason" required rows={4} /></label>}{mutation.isError ? <div className="inline-alert" role="alert">{mutation.error.message}</div> : null}<div className="time-workflow-form__actions"><TimeButton onClick={onClose} type="button" variant="secondary">Close</TimeButton><TimeButton type="submit" variant={mode === 'cancel' ? 'danger' : 'primary'}>{mode === 'cancel' ? 'Confirm cancellation' : 'Save call-off update'}</TimeButton></div></form></ModalDialog>
}

function RequestReviewDialog({ onClose, onSaved, request }: { onClose: () => void; onSaved: () => Promise<unknown>; request: TimeAdjustmentRequest }) {
  const [decision, setDecision] = useState<'under_review' | 'approved' | 'partially_approved' | 'rejected'>('under_review')
  const [confirmWarnings, setConfirmWarnings] = useState(false)
  const isMissingTimeRequest = request.issueType === 'missing_shift' && Boolean(request.requestedPostId)
  const requestTimeZone = request.requestedTimeZone ?? 'America/Denver'
  const mutation = useMutation({
    mutationFn: async (input: { id: string; status: typeof decision; decisionNote: string; confirmWarnings: boolean }) => {
      if (isMissingTimeRequest) {
        if (input.status === 'partially_approved') throw new Error('Missing-time requests must be approved, rejected, or left under review.')
        return reviewMissingTimeRequest({ ...input, status: input.status })
      }
      return reviewTimeAdjustmentRequest(input)
    },
    onSuccess: async () => { await onSaved(); onClose() },
  })
  function submit(event: FormEvent<HTMLFormElement>) { event.preventDefault(); const data = new FormData(event.currentTarget); mutation.mutate({ id: request.id, status: decision, decisionNote: String(data.get('decisionNote')), confirmWarnings }) }
  return (
    <ModalDialog busy={mutation.isPending} className="modal-dialog--time-workflow" description="The original request and every decision remain in audit history." onClose={onClose} title={`Review ${request.employeeName}'s request`}>
      <form className="time-workflow-form" onSubmit={submit}>
        <div className="time-request-summary">
          <strong>{readableStatus(request.issueType)} · {request.workDate}</strong>
          {request.requestedLocation ? <span>{request.requestedLocation}</span> : null}
          <span>{request.reason}</span>
          <small>{request.requestedClockInAt ? `Requested in: ${formatOperationalDateTime(request.requestedClockInAt, { timeZone: requestTimeZone })}` : 'No clock-in requested'} · {request.requestedClockOutAt ? `Requested out: ${formatOperationalDateTime(request.requestedClockOutAt, { timeZone: requestTimeZone })}` : 'No clock-out requested'}</small>
          {isMissingTimeRequest ? <small>{request.requestedUnpaidBreakMinutes > 0 ? `${request.requestedUnpaidBreakMinutes} unpaid break minutes` : 'No unpaid break reported'} · No payroll effect until approved</small> : null}
        </div>
        <label>
          <span>Decision</span>
          <select onChange={(event) => setDecision(event.target.value as typeof decision)} value={decision}>
            <option value="under_review">Mark under review</option>
            <option value="approved">Approve</option>
            {!isMissingTimeRequest ? <option value="partially_approved">Partially approve</option> : null}
            <option value="rejected">Reject</option>
          </select>
        </label>
        <label><span>Decision note</span><textarea maxLength={1000} name="decisionNote" required rows={4} /></label>
        {decision === 'approved' || decision === 'partially_approved' ? <label className="time-workflow-confirm"><input checked={confirmWarnings} onChange={(event) => setConfirmWarnings(event.target.checked)} type="checkbox" /><span>I reviewed the requested times, Site/Post, unpaid break, and authorize any disclosed validation warnings.</span></label> : null}
        {mutation.isError ? <div className="inline-alert" role="alert">{mutation.error.message}</div> : null}
        <div className="time-workflow-form__actions"><TimeButton onClick={onClose} type="button" variant="secondary">Cancel</TimeButton><TimeButton type="submit" variant="primary">Save decision</TimeButton></div>
      </form>
    </ModalDialog>
  )
}

function ExceptionReviewDialog({ canCorrect, canResolve, exception, onClose, onSaved }: {
  canCorrect: boolean
  canResolve: boolean
  exception: OperationalException
  onClose: () => void
  onSaved: (message: string) => Promise<void>
}) {
  const [focus, setFocus] = useState<TimeMaintenanceFocusRequest | null>(null)
  const [method, setMethod] = useState('')
  const [note, setNote] = useState('')
  const submitting = useRef(false)
  const date = dateKeyInTimeZone(new Date(exception.scheduledStartAt), 'America/Denver')
  const period = { fromDate: date, throughDate: date }
  const mutation = useMutation({
    mutationFn: resolveOperationalException,
    onSuccess: async () => {
      await onSaved('Operational decision recorded. No payroll punches were changed.')
      onClose()
    },
    onSettled: () => { submitting.current = false },
  })
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (submitting.current || !canResolve || !method || note.trim().length < 8) return
    submitting.current = true
    mutation.mutate({ id: exception.id, action: method === 'dismissed' ? 'dismissed' : 'resolved', method, note: note.trim() })
  }
  if (focus && canCorrect) {
    return (
      <ModalDialog className="modal-dialog--wide modal-dialog--time-maintenance" description={exception.location} onClose={onClose} title={`Check ${exception.employeeName}’s punches`}>
        <div className="time-maintenance-modal-body">
          <TimeMaintenanceWorkbench
            defaultDate={date}
            defaultPeriod={period}
            focusRequest={focus}
            initialEmployeeId={exception.employeeId}
            lockEmployeeFilter
            onClose={() => setFocus(null)}
            onSaved={(message) => { onClose(); void onSaved(message) }}
          />
        </div>
      </ModalDialog>
    )
  }
  return (
    <ModalDialog busy={mutation.isPending} busyLabel="Recording operational decision…" className="modal-dialog--time-workflow"
      description="This is an operational alert. Resolving it documents what happened without changing punches or payroll."
      onClose={onClose} title={`Review ${readableStatus(exception.exceptionCode)}`}>
      <form className="time-workflow-form" inert={mutation.isPending} onSubmit={submit}>
        <div className="time-request-summary">
          <strong>{exception.employeeName}</strong><span>{exception.location}</span>
          <small>{formatOperationalDateTime(exception.scheduledStartAt, { timeZone: 'America/Denver' })} – {formatOperationalDateTime(exception.scheduledEndAt, { timeZone: 'America/Denver' })}</small>
        </div>
        <p>If you already corrected the time, verify the saved punches. Do not add another clock-in or a manual pair to clear this alert.</p>
        {canCorrect ? <div className="time-workflow-form__actions">
          <TimeButton onClick={() => setFocus({ ...period, employeeId: exception.employeeId, shiftId: exception.shiftId, requestId: Date.now() })}>Check or correct punches</TimeButton>
          <Link className="time-button time-button--secondary" to={reviewPath('/time/review', period, exception.employeeId)}>Check payroll blockers</Link>
        </div> : null}
        {canResolve ? <>
          <label><span>Resolution</span>
            <select required onChange={(event) => { setMethod(event.target.value); setNote('') }} value={method}>
              <option value="">Choose a verified outcome</option>
              <option value="resolved_adjustment">Resolved by punch correction</option>
              <option value="resolved_manual_entry">Resolved by manual time entry</option>
              <option value="resolved_call_off">Confirmed call-off</option>
              <option value="resolved_shift_canceled">Shift canceled</option>
              <option value="dismissed">Dismiss incorrect exception</option>
            </select>
          </label>
          <label><span>Documented reason</span><textarea maxLength={1000} minLength={8} onChange={(event) => setNote(event.target.value)} placeholder="Describe the evidence you verified (at least 8 characters)." required rows={4} value={note} /></label>
          {mutation.isError ? <div className="inline-alert" role="alert">{mutation.error.message}</div> : null}
        </> : null}
        <div className="time-workflow-form__actions">
          <TimeButton onClick={onClose} variant="secondary">Leave unresolved</TimeButton>
          {canResolve ? <TimeButton disabled={!method || note.trim().length < 8} loading={mutation.isPending} type="submit" variant="primary">Save resolution</TimeButton> : null}
        </div>
      </form>
    </ModalDialog>
  )
}

function CancelRequestButton({ id, onChanged }: { id: string; onChanged: () => Promise<unknown> }) {
  const mutation = useMutation({ mutationFn: cancelTimeAdjustmentRequest, onSuccess: onChanged })
  return <TimeButton disabled={mutation.isPending} onClick={() => mutation.mutate(id)} variant="secondary">Cancel request</TimeButton>
}

function AlertQueue({ alerts, onChanged }: { alerts: TimeOperationsWorkspace['alerts']; onChanged: () => Promise<unknown> }) {
  const mutation = useMutation({ mutationFn: acknowledgeOperationalAlert, onSuccess: onChanged })
  return <section className="operational-alert-queue" aria-label="Urgent operational alerts"><div className="operational-alert-queue__heading"><BellRing aria-hidden="true" size={24} /><div><strong>Urgent attendance action required</strong><span>Corrected attendance and schedule changes clear automatically. Unresolved items move to payroll review after the live response window.</span></div></div>{alerts.map((alert) => <article key={alert.id}><div><strong>{alert.title}</strong><span>{alert.summary}</span><small>{formatOperationalDateTime(alert.createdAt)}</small></div><div className="time-workflow-row__actions">{alert.directPath ? <Link className="time-button time-button--primary" to={alert.directPath}><span>Handle coverage</span></Link> : null}<TimeButton disabled={mutation.isPending} onClick={() => mutation.mutate(alert.id)} variant="secondary">Acknowledge</TimeButton></div></article>)}</section>
}
