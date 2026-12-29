import { useMemo, useRef, useState, type FormEvent } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { addDays, format } from 'date-fns'
import { BellRing, CheckCircle2, Clock3, FileClock, ShieldAlert } from 'lucide-react'
import { Link, useSearchParams } from 'react-router-dom'
import { DataStatePanel } from '../components/DataStatePanel'
import { ModalDialog } from '../components/ModalDialog'
import { CoverageWorkflowDialog } from '../pages/RequestsPage'
import { TimeMaintenanceWorkbench, type TimeMaintenanceFocusRequest } from '../pages/TimePage'
import { getSessionContext } from '../data/auth'
import { continentalUsTimeZoneShortLabel, isContinentalUsTimeZone } from '../lib/usTimeZones'
import { getPendingTimeEventCorrections, reviewTimeEventCorrection, type PendingCorrection } from '../data/timekeeping'
import {
  acknowledgeOperationalAlert,
  cancelTimeAdjustmentRequest,
  cancelEmployeeCallOff,
  createManualTimeEntry,
  editManualTimeEntry,
  voidManualTimeEntry,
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
import { dateKeyInTimeZone, formatOperationalDateTime, formatReviewPunch, operationalToday } from '../lib/time'
import { reviewPath, useReviewScope } from './reviewScope'
import { adjacentOperationalDate } from './manualPunchWorkday'
import { TimeButton, TimePageHeader, TimeStatusBadge } from './TimeKit'
import { pendingTimeRequestCount } from './timeCorrectionWorkflow'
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
  const [params] = useSearchParams()
  const scopes = params.getAll('scope')
  const training = scopes.length === 1 && scopes[0] === 'training'
  if (scopes.length && !training) return <main className="page page--sygshift-time">
    <p role="alert">Check the account scope in this link. <Link to="/time/operations">Open regular review</Link></p>
  </main>
  return <ScopedOperations key={training ? 'training' : 'regular'} training={training} />
}

function ScopedOperations({ training }: { training: boolean }) {
  const today = operationalToday()
  const queryClient = useQueryClient()
  const { fromDate, throughDate, setPeriod, validPeriod } = useReviewScope({
    fromDate: dateKey(addDays(today, -14)), throughDate: dateKey(addDays(today, 42)),
  }, 366)
  const [receipt, setReceipt] = useState('')
  const [dialog, setDialog] = useState<DialogName>(null)
  const [parameters, setParameters] = useSearchParams()
  const requestId = parameters.get('request')
  const [voidEntry, setVoidEntry] = useState<ManualTimeEntry | null>(null)
  function chooseRequest(id?: string) {
    const next = new URLSearchParams(parameters)
    if (id) next.set('request', id)
    else next.delete('request')
    setParameters(next, { replace: true })
  }
  const [exceptionId, setExceptionId] = useState<string | null>(null)
  const [selectedManualEntry, setSelectedManualEntry] = useState<ManualTimeEntry | null>(null)
  const [selectedCallOff, setSelectedCallOff] = useState<EmployeeCallOffReport | null>(null)
  const [coverageCallOff, setCoverageCallOff] = useState<EmployeeCallOffReport | null>(null)
  const [exceptionVisibleCount, setExceptionVisibleCount] = useState(EXCEPTION_QUEUE_BATCH_SIZE)
  const sessionQuery = useQuery({ enabled: isSupabaseConfigured, queryFn: getSessionContext, queryKey: ['session-context'] })
  const trainingAllowed = sessionQuery.data?.permissions?.includes('time.export_payroll')
    && sessionQuery.data.permissions.includes('time.adjustments.review')
  const enabled = isSupabaseConfigured && sessionQuery.isSuccess && validPeriod && (!training || Boolean(trainingAllowed))
  const cacheScope = [training ? 'training' : 'team', sessionQuery.data?.employeeId]
  const workspaceQuery = useQuery({
    enabled,
    queryFn: () => getTimekeepingOperationsWorkspace(fromDate, throughDate, training),
    queryKey: ['time-operations-workspace', fromDate, throughDate, ...cacheScope],
    refetchInterval: 30_000,
  })
  const missingTimeWorkspaceQuery = useQuery({
    enabled,
    queryFn: () => getMissingTimeRequestWorkspace(fromDate, throughDate, training ? 'training' : 'team'),
    queryKey: ['missing-time-request-workspace', fromDate, throughDate, ...cacheScope],
    refetchInterval: 30_000,
  })
  const eventCorrectionQuery = useQuery({
    enabled,
    queryFn: () => getPendingTimeEventCorrections({ fromDate, throughDate, training }),
    queryKey: ['time-event-correction-queue', fromDate, throughDate, ...cacheScope],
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
  if (sessionQuery.isError || (training && sessionQuery.isSuccess && !trainingAllowed)) {
    return <main className="page page--sygshift-time"><p role="alert">Request review access could not be verified.
      {training && <Link to="/time/operations"> Open regular review</Link>}</p></main>
  }
  if (!isSupabaseConfigured || sessionQuery.isPending || workspaceQuery.isPending || missingTimeWorkspaceQuery.isPending || eventCorrectionQuery.isPending) {
    return <main className="page page--sygshift-time"><DataStatePanel icon={Clock3} title="Loading time workflows"><p>Loading requests, exceptions, manual entries, and operational alerts.</p></DataStatePanel></main>
  }
  if (workspaceQuery.isError || missingTimeWorkspaceQuery.isError || eventCorrectionQuery.isError || !workspace) {
    return <main className="page page--sygshift-time"><DataStatePanel icon={ShieldAlert} title="Time workflows unavailable" tone="error"><p>{workspaceQuery.error?.message ?? missingTimeWorkspaceQuery.error?.message ?? eventCorrectionQuery.error?.message ?? 'The secure workspace could not be loaded.'}</p></DataStatePanel></main>
  }

  const unresolved = workspace.exceptions.filter((exception) => exception.status === 'unresolved')
  const missingStarts = unresolved.filter(row => row.exceptionCode === 'missing_clock_in')
  const openAutomatic = unresolved.filter(row => row.exceptionCode === 'automatic_clock_out')
  const resolvedAutomatic = workspace.exceptions.filter(row => row.exceptionCode === 'automatic_clock_out' && row.status === 'resolved')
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
  const selectedRequest = workspace.canReviewAdjustments ? visiblePending.find((request) => request.id === requestId) : undefined
  const selectedCorrection = visibleEventCorrections.find((request) => request.id === requestId)
  const completedRequests = (workspace.canReviewAdjustments ? adjustmentRequests : ownRequests)
    .filter((request) => request.status !== 'submitted' && request.status !== 'under_review')
  const punchDecisions = (missingTimeWorkspaceQuery.data?.punchDecisions ?? [])
    .filter((decision) => workspace.canReviewAdjustments || decision.employeeId === sessionQuery.data.employeeId)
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
        actions={<div className="time-operations-header-actions">
          {trainingAllowed && <Link className="time-button time-button--secondary"
            to={reviewPath(training ? '/time/operations' : '/time/operations?scope=training', { fromDate, throughDate })}>
            {training ? 'Return to regular review' : 'Review test requests'}
          </Link>}
          {!training && <>
            <TimeButton onClick={() => setDialog('adjustment')} variant="secondary">Request a time change</TimeButton>
            {workspace.canCreateManualEntry ? <TimeButton onClick={() => setDialog('manual')} variant="secondary">Add manual time</TimeButton> : null}
            {workspace.canReportCallOff ? <TimeButton onClick={() => setDialog('calloff')} variant="danger">Report Sick / Call-Off</TimeButton> : null}
          </>}
        </div>}
        eyebrow="Time workflows"
        summary={training ? 'Test accounts only. Review missing shifts and punch corrections here. Decisions do not affect official payroll.'
          : 'Review exceptions without rewriting valid punches, process employee requests, and document operational attendance decisions.'}
        title={training ? 'Test account requests' : 'Time Operations'}
      />

      {dateControls}
      {requestId && !selectedRequest && !selectedCorrection ? (
        <p className="inline-alert" role="status">
          This request is not pending in your current range. Check decision history or change the dates.
          <TimeButton onClick={() => chooseRequest()} variant="secondary">Show queue</TimeButton>
        </p>
      ) : null}
      {receipt ? <p className="inline-success" role="status">{receipt}</p> : null}

      {!training && urgent.length > 0 ? <AlertQueue alerts={urgent} onChanged={() => invalidateOperations(queryClient)} /> : null}

      {!training && <section className="time-operations-metrics" aria-label="Time workflow totals">
        <article><span>Unresolved exceptions</span><strong>{unresolved.length}</strong><small>Missing starts: {missingStarts.length} · Open automatic clock-outs: {openAutomatic.length}</small></article>
        <article><span>Requests awaiting review</span><strong>{pendingRequestTotal}</strong><small>Employee-submitted time changes</small></article>
        <article><span>Manual entries</span><strong>{workspace.manualEntries.length}</strong><small>Audited paired time records</small></article>
        <article><span>Your open requests</span><strong>{ownOpenRequestTotal}</strong><small>Track decisions and history here</small></article>
      </section>}

      <div className={training ? undefined : 'time-operations-grid'}>
        {!training && <section className="time-operations-panel time-operations-panel--compact-queue">
          <div className="time-operations-panel__heading"><div><p className="eyebrow">Exception queue</p><h2>Operational time exceptions</h2></div><TimeStatusBadge tone={unresolved.length ? 'warning' : 'good'}>{unresolved.length ? `${unresolved.length} open` : 'Clear'}</TimeStatusBadge></div>
          {workspace.canViewOperations ? unresolved.length ? visibleUnresolved.map((exception) => (
            <article className="time-workflow-row time-workflow-row--compact" key={exception.id}>
              <div><strong>{exception.employeeName}</strong><span>{readableStatus(exception.exceptionCode)} · {exception.location}</span><small>{zonedTimestamp(exception.scheduledStartAt, 'America/Denver')} – {zonedTimestamp(exception.scheduledEndAt, 'America/Denver')}</small></div>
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
          {workspace.canViewOperations && <details className="time-request-history">
            <summary>Resolved automatic clock-outs ({resolvedAutomatic.length})</summary>
            <p>Audit history for the selected dates. These records are no longer awaiting action.</p>
            {resolvedAutomatic.map(row => <article key={row.id} className="time-workflow-row">
              <div><strong>{row.employeeName} · {row.location}</strong>
                <span>Scheduled end: {zonedTimestamp(row.scheduledEndAt)}</span>
                <small>{row.resolutionMethod ? readableStatus(row.resolutionMethod) : 'Resolved'} {row.resolvedAt && zonedTimestamp(row.resolvedAt)} {row.resolvedBy}</small>
                {row.resolutionNote && <small>{row.resolutionNote}</small>}
              </div>
            </article>)}
          </details>}
        </section>}

        <section className="time-operations-panel">
          <div className="time-operations-panel__heading"><div><p className="eyebrow">Employee requests</p><h2>Time-adjustment decisions</h2></div><TimeStatusBadge tone={pendingRequestTotal ? 'warning' : 'good'}>{pendingRequestTotal ? `${pendingRequestTotal} waiting` : 'Clear'}</TimeStatusBadge></div>
          {pendingRequestTotal ? (
            <>
              {visiblePending.map((request) => (
                <article className="time-workflow-row" key={request.id}>
                  <div><strong>{request.employeeName}</strong><span>{readableStatus(request.issueType)} · {request.employeeWorkDate ?? request.workDate} · #{request.id.slice(0, 8)}</span><small>{request.reason} · {readableStatus(request.status)}</small><RequestDecisionHistory actions={workspace.adjustmentRequestActions.filter((action) => action.requestId === request.id)} /></div>
                  {workspace.canReviewAdjustments ? <TimeButton onClick={() => chooseRequest(request.id)} variant="secondary">Review</TimeButton> : <CancelRequestButton id={request.id} onChanged={() => invalidateOperations(queryClient)} />}
                </article>
              ))}
              {visibleEventCorrections.map((correction) => (
                <PunchCorrectionRequestRow
                  training={training}
                  canReview={workspace.canReviewAdjustments}
                  correction={correction}
                  key={correction.id}
                  shift={workspace.shifts.find((shift) => shift.employeeId === correction.employeeId && shift.shiftId === correction.shiftId)}
                />
              ))}
            </>
          ) : <EmptyMessage icon={FileClock} title="No time-adjustment requests in this range" />}
          {punchDecisions.length ? <details className="time-request-history">
            <summary>Reviewed punches ({punchDecisions.length})</summary>
            {punchDecisions.map((row) => <p key={row.id}>
              {row.employeeName} · #{row.id.slice(0, 8)} · {readableStatus(row.kind)} · {formatReviewPunch(row.recordedAt)}
              <br />{row.approved ? 'Approved' : 'Declined'} · {zonedTimestamp(row.reviewedAt)} · {row.decisionNote || 'No decision note recorded.'}
            </p>)}
          </details> : null}
          {completedRequests.length ? (
            <details className="time-request-history">
              <summary>Reviewed requests ({completedRequests.length})</summary>
              {completedRequests.map((request) => <article className="time-workflow-row" key={request.id}>
                <div>
                  <strong>{request.employeeName} · {readableStatus(request.status)}</strong>
                  <span>{request.employeeWorkDate ?? request.workDate} · {readableStatus(request.issueType)} · #{request.id.slice(0, 8)}</span>
                  <small>{request.decisionNote || 'No decision note recorded.'}</small>
                  <small>{request.reviewer} {request.reviewedAt ? zonedTimestamp(request.reviewedAt) : null}</small>
                  <RequestDecisionHistory actions={workspace.adjustmentRequestActions.filter((action) => action.requestId === request.id)} />
                </div>
              </article>)}
            </details>
          ) : null}
        </section>
      </div>

      {!training && workspace.canViewOperations ? (
        <section className="time-operations-panel">
          <div className="time-operations-panel__heading"><div><p className="eyebrow">Audit history</p><h2>Manual time entries</h2></div></div>
          {workspace.manualEntries.length ? workspace.manualEntries.map((entry) => (
            <article className="time-workflow-row time-workflow-row--wide" key={entry.id}>
              <div><strong>{entry.employeeName}</strong><span>{zonedTimestamp(entry.clockInAt)} – {zonedTimestamp(entry.clockOutAt)}</span><small>{entry.reason} · entered by {entry.createdBy}{entry.lastEditedAt ? ` · last edited ${zonedTimestamp(entry.lastEditedAt)}` : ''}</small>
                {entry.history.length ? <details className="time-request-history">
                  <summary>Entry history</summary>
                  {entry.history.map((item) => <p key={item.id}>
                    {item.afterValues?.voided ? 'Voided' : readableStatus(item.action)} · {item.actor} · {zonedTimestamp(item.createdAt)} · {item.reason}
                  </p>)}
                </details> : null}
              </div>
              <div className="time-workflow-row__actions">
                <TimeStatusBadge tone={entry.approvalStatus === 'approved' ? 'good' : 'warning'}>
                  {entry.history.some((item) => item.afterValues?.voided) ? 'Voided' : readableStatus(entry.approvalStatus)}
                </TimeStatusBadge>
                {workspace.canEditManualEntry && entry.approvalStatus === 'approved' ? <>
                  <TimeButton onClick={() => setSelectedManualEntry(entry)} variant="secondary">Edit</TimeButton>
                  {entry.employeeId !== sessionQuery.data.employeeId ?
                    <TimeButton onClick={() => setVoidEntry(entry)} variant="danger">Void pair</TimeButton> : null}
                </> : null}
              </div>
            </article>
          )) : <EmptyMessage icon={Clock3} title="No manual entries in this range" />}
        </section>
      ) : null}

      {!training && workspace.canViewOperations ? (
        <section className="time-operations-panel">
          <div className="time-operations-panel__heading"><div><p className="eyebrow">Active attendance</p><h2>Current sick and call-off records</h2></div><TimeStatusBadge tone={activeCallOffReports.length ? 'warning' : 'good'}>{activeCallOffReports.length ? `${activeCallOffReports.length} active` : 'Clear'}</TimeStatusBadge></div>
          {activeCallOffReports.length ? activeCallOffReports.map((report) => (
            <article className="time-workflow-row time-workflow-row--wide" key={report.id}>
              <div><strong>{report.employeeName}</strong><span>{readableStatus(report.callOffType)} · {report.location}</span><small>{zonedTimestamp(report.startsAt, report.timeZone)} – {zonedTimestamp(report.endsAt, report.timeZone)} · received by {report.receivedBy || 'authorized user'}</small></div>
              <div className="time-workflow-row__actions"><TimeStatusBadge tone="warning">{coverageStatusLabel(report)}</TimeStatusBadge>{workspace.canReportCallOff ? <><TimeButton onClick={() => setCoverageCallOff(report)} variant="primary">{report.coverageStatus ? 'Review coverage' : 'Finish coverage'}</TimeButton><TimeButton onClick={() => setSelectedCallOff(report)} variant="secondary">Maintain</TimeButton></> : null}</div>
            </article>
          )) : <EmptyMessage icon={CheckCircle2} title="No active call-offs in this range" />}
        </section>
      ) : null}

      {dialog === 'adjustment' ? <AdjustmentDialog onClose={() => setDialog(null)} onSaved={() => invalidateOperations(queryClient)} workspace={workspace} employeeId={sessionQuery.data.employeeId} /> : null}
      {dialog === 'manual' ? <ManualEntryDialog onClose={() => setDialog(null)} onSaved={() => saved('Manual clock-in and clock-out saved. Check any remaining exceptions before adding more time.')} workspace={workspace} /> : null}
      {dialog === 'calloff' ? <CallOffDialog onClose={() => setDialog(null)} onSaved={() => invalidateOperations(queryClient)} workspace={workspace} /> : null}
      {selectedRequest ? <RequestReviewDialog training={training} key={JSON.stringify(selectedRequest)} onClose={() => chooseRequest()}
        onSaved={() => saved('Decision recorded. Check the updated request and decision history.')} request={selectedRequest} /> : null}
      {selectedCorrection ? <PunchReviewDialog training={training} key={selectedCorrection.id} correction={selectedCorrection}
        canReview={sessionQuery.data.permissions?.includes('time.manage') === true && selectedCorrection.requestedBy !== sessionQuery.data.employeeId}
        onClose={() => chooseRequest()} onSaved={() => saved('Punch decision recorded with its review note.')} /> : null}
      {voidEntry ? <VoidPairDialog entry={voidEntry} onClose={() => setVoidEntry(null)}
        onSaved={() => saved('Both punches voided. The original pair and reason remain in entry history.')} /> : null}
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

function zonedTimestamp(value: string, timeZone = 'America/Denver') {
  return formatOperationalDateTime(value, { timeZone, includeTimeZoneName: true })
}

function VoidPairDialog({ entry, onClose, onSaved }: { entry: ManualTimeEntry; onClose: () => void; onSaved: () => Promise<void> }) {
  const [reason, setReason] = useState('')
  const [confirmed, setConfirmed] = useState(false)
  const valid = confirmed && reason.trim().length >= 10
  const mutation = useMutation({
    mutationFn: voidManualTimeEntry,
    onSuccess: async () => { await onSaved(); onClose() },
  })
  return (
    <ModalDialog busy={mutation.isPending} className="modal-dialog--time-workflow" onClose={onClose}
      title="Void both punches?" description="Use only when the entire pair was entered in error. For a wrong time, edit instead.">
      <form className="time-workflow-form" inert={mutation.isPending} onSubmit={(event) => {
        event.preventDefault()
        if (valid && !mutation.isPending) mutation.mutate({ entry, reason })
      }}>
        <div className="time-request-summary">
          <strong>{entry.employeeName} · #{entry.id.slice(0, 8)}</strong>
          <span>In: {zonedTimestamp(entry.clockInAt)}</span>
          <span>Out: {zonedTimestamp(entry.clockOutAt)}</span>
          <small>{entry.reason}</small>
        </div>
        <label><span>Reason for voiding both punches</span>
          <textarea required minLength={10} maxLength={1000} rows={3} value={reason}
            onChange={(event) => { setReason(event.target.value); setConfirmed(false) }} />
          <small>At least 10 characters. This decision is recorded in entry history.</small>
        </label>
        <label className="time-workflow-confirm">
          <input type="checkbox" checked={confirmed} onChange={(event) => setConfirmed(event.target.checked)} />
          <span>I verified that neither punch should count toward paid time.</span>
        </label>
        {mutation.isError ? <p className="inline-alert" role="alert">{mutation.error.message}</p> : null}
        <div className="time-workflow-form__actions">
          <TimeButton onClick={onClose} type="button" variant="secondary">Keep both punches</TimeButton>
          <TimeButton type="submit" variant="danger" loading={mutation.isPending} disabled={!valid}>Void both punches</TimeButton>
        </div>
      </form>
    </ModalDialog>
  )
}

function PunchReviewDialog({ correction, canReview, onClose, onSaved, training }: {
  training: boolean
  correction: PendingCorrection; canReview: boolean; onClose: () => void; onSaved: () => Promise<void>
}) {
  const [note, setNote] = useState('')
  const [decision, setDecision] = useState('')
  const mutation = useMutation({
    mutationFn: (input: Parameters<typeof reviewTimeEventCorrection>[0]) => reviewTimeEventCorrection(training ? { ...input, training } : input),
    onSuccess: async () => { await onSaved(); onClose() },
  })
  const valid = canReview && Boolean(decision) && note.trim().length >= 3
  return (
    <ModalDialog busy={mutation.isPending} className="modal-dialog--time-workflow" onClose={onClose}
      title="Review punch correction" description={training ? 'Test account only. This decision does not affect official payroll.' : 'Approval changes the effective time. The original punch is retained.'}>
      <form className="time-workflow-form" inert={mutation.isPending} onSubmit={(event) => {
        event.preventDefault()
        if (valid && !mutation.isPending) mutation.mutate({ correctionId: correction.id, approved: decision === 'approve', note: note.trim() })
      }}>
        <div className="time-request-summary">
          <strong>{correction.employeeName} · {readableStatus(correction.kind)} · #{correction.id.slice(0, 8)}</strong>
          <span>Original: {formatReviewPunch(correction.recordedAt)}</span>
          <span>Requested: {correction.voided ? 'Void punch' : correction.replacementTime ? formatReviewPunch(correction.replacementTime) : 'No replacement time'}</span>
          <small>{correction.reason}</small>
        </div>
        {canReview ? <>
          <label><span>Decision</span><select required value={decision} onChange={(event) => setDecision(event.target.value)}>
            <option value="">Choose a decision</option>
            <option value="approve">Approve</option>
            <option value="decline">Decline</option>
          </select></label>
          <label><span>Decision note</span>
            <textarea required minLength={3} maxLength={1000} rows={3} value={note} onChange={(event) => setNote(event.target.value)} />
            <small>At least 3 characters. The employee will see this note.</small>
          </label>
        </> : <p>This request needs another authorized time manager to review it.</p>}
        {mutation.isError ? <p className="inline-alert" role="alert">{mutation.error.message}</p> : null}
        <div className="time-workflow-form__actions">
          <TimeButton onClick={onClose} type="button" variant="secondary">Close</TimeButton>
          {canReview ? <TimeButton type="submit" variant="primary" loading={mutation.isPending} disabled={!valid}>Save decision</TimeButton> : null}
        </div>
      </form>
    </ModalDialog>
  )
}

function checkManualClockOut(clockOut: string, serverTime: string) {
  if (Date.parse(clockOut) > Date.parse(serverTime) + 15 * 60_000) {
    throw new Error('Manual time cannot be more than 15 minutes ahead of server time. Check the date and time zone.')
  }
}

function warningDisclosed(message?: string) {
  return Boolean(message && /^(?:Confirmation required|Review and confirm these warnings before approval): [a-z_]+(?:, [a-z_]+)*\.?$/i.test(message))
}

// The first submission always asks the server to evaluate the entry. Only
// a second explicit confirmation of the same payload can accept warnings.
function withDisclosedWarnings<T extends object>(next: T, previous: (Partial<T> & { confirmWarnings?: boolean }) | undefined,
  error: Error | null, confirmed: boolean) {
  const same = previous && JSON.stringify({ ...previous, confirmWarnings: false }) === JSON.stringify({ ...next, confirmWarnings: false })
  return { ...next, confirmWarnings: Boolean(confirmed && same && warningDisclosed(error?.message)) }
}

function warningText(message: string) {
  return warningDisclosed(message) ? message.replaceAll('_', ' ') : message
}

function ManualTimeBasis({ zone }: { zone?: string | null }) {
  return isContinentalUsTimeZone(zone)
    ? <p>Enter both punches in the employee’s {continentalUsTimeZoneShortLabel(zone)} time. Site time is for reference only. Enter completed work only.</p>
    : <p role="alert">Refresh to verify the employee’s time zone before entering time.</p>
}

const patrolPostHelp = 'Choose the site and post where the employee worked. Use a general patrol post only for a general patrol assignment.'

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
      setConfirmWarnings(false)
      if (error.message === manualEntryChangedMessage) {
        await queryClient.invalidateQueries({ queryKey: ['time-operations-workspace'] })
      }
    },
    onSettled: () => { submitting.current = false },
  })
  const current = workspace.manualEntries.find((row) => row.id === entry.id)
  const changed = mutation.error?.message === manualEntryChangedMessage || !current
    || current.clockInAt !== entry.clockInAt || current.clockOutAt !== entry.clockOutAt
    || current.lastEditedAt !== entry.lastEditedAt || current.shiftId !== entry.shiftId
    || current.employeeId !== entry.employeeId || current.employeeTimeZone !== entry.employeeTimeZone
    || current.postId !== entry.postId || current.linkedShiftAvailable !== entry.linkedShiftAvailable
  const error = changed && !mutation.isPending ? manualEntryChangedMessage : formError || mutation.error?.message
  const linkedShift = workspace.shifts.find((shift) => shift.employeeId === entry.employeeId && shift.shiftId === entry.shiftId)
  const timeZone = entry.employeeTimeZone ?? workspace.employees.find((row) => row.id === entry.employeeId)?.timeZone
  const siteZone = entry.linkedShiftTimeZone ?? linkedShift?.timeZone ?? workspace.posts.find((post) => post.id === postId)?.timeZone
  const shiftUnavailable = Boolean(entry.shiftId && !(entry.linkedShiftAvailable ?? Boolean(linkedShift)))
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (submitting.current || changed || !confirmWarnings || shiftUnavailable || !isContinentalUsTimeZone(timeZone)) return
    const data = new FormData(event.currentTarget)
    setFormError('')
    try {
      const clockOutAt = resolveZonedFormDateTime(data, 'clockOutAt', timeZone, entry.clockOutAt, timeZone)
      checkManualClockOut(clockOutAt, workspace.serverTimestamp)
      submitting.current = true
      mutation.mutate(withDisclosedWarnings({
        id: entry.id,
        expectedClockInAt: entry.clockInAt,
        expectedClockOutAt: entry.clockOutAt,
        expectedLastEditedAt: entry.lastEditedAt,
        clockInAt: resolveZonedFormDateTime(data, 'clockInAt', timeZone, entry.clockInAt, timeZone),
        clockOutAt,
        shiftId: entry.shiftId,
        postId: linkedShift ? linkedShift.postId : (postId || null),
        reason: String(data.get('reason')),
        notes: String(data.get('notes') || '') || null,
      }, mutation.variables, mutation.error, confirmWarnings))
    } catch (failure) {
      submitting.current = false
      setFormError(failure instanceof Error ? failure.message : 'Check the corrected date and time.')
    }
  }
  return (
    <ModalDialog busy={mutation.isPending} className="modal-dialog--time-workflow" description="The source punches remain intact. SygShift appends corrections and a before-and-after audit record." onClose={onClose} title={`Edit ${entry.employeeName}'s manual time`}>
      <form className="time-workflow-form" inert={mutation.isPending} onSubmit={submit} onChangeCapture={(event) => {
        if (!(event.target instanceof HTMLInputElement && event.target.type === 'checkbox')) {
          setConfirmWarnings(false)
          if (warningDisclosed(mutation.error?.message)) mutation.reset()
        }
      }}>
        <ManualTimeBasis zone={timeZone} />
        <label>
          <span>Related scheduled shift</span>
          <select disabled value={entry.shiftId ?? ''}>
            <option value={entry.shiftId ?? ''}>{linkedShift
              ? `${zonedTimestamp(linkedShift.startsAt, timeZone ?? linkedShift.timeZone)} · ${linkedShift.location}`
              : entry.shiftId ? `Original #${entry.shiftId.slice(0, 8)}${entry.linkedShiftStart && timeZone ? ' · ' + zonedTimestamp(entry.linkedShiftStart, timeZone) : ''}` : 'No related shift'}</option>
          </select>
        </label>
        {shiftUnavailable ? <p role="alert">The original shift was canceled or could not be verified. Ask Payroll to review the pair before voiding and replacing it.</p> : <p className="field-help">{entry.shiftId
          ? 'This pair stays on its original shift. You can correct the times here. For a wrong assignment, ask Payroll to review both punches.'
          : 'This pair stays unlinked. You can correct the times and Site/Post here without assigning a shift.'}</p>}
        <label>
          <span>Site / post</span>
          <select disabled={Boolean(entry.shiftId)} onChange={(event) => setPostId(event.target.value)} required={!entry.shiftId} value={linkedShift ? (linkedShift.postId ?? '') : postId}>
            <option value="">{linkedShift && !linkedShift.postId ? 'Event location comes from the linked shift' : 'Choose site / post'}</option>
            {workspace.posts.map((post) => <option key={post.id} value={post.id}>{formatTimeOperationsPostLabel(post)}</option>)}
          </select>
          <small className="field-help">{patrolPostHelp}</small>
        </label>
        {isContinentalUsTimeZone(timeZone) && <div className="time-workflow-form__two">
          <ZonedDateTimeField label="Clock-in" name="clockInAt" originalInstant={entry.clockInAt} required timeZone={timeZone} sitePreviewTimeZone={siteZone} />
          <ZonedDateTimeField label="Clock-out" name="clockOutAt" originalInstant={entry.clockOutAt} required timeZone={timeZone} sitePreviewTimeZone={siteZone} />
        </div>}
        <label><span>Edit reason</span><input maxLength={200} name="reason" required /></label>
        <label><span>Notes</span><textarea defaultValue={entry.notes ?? ''} maxLength={1000} name="notes" rows={3} /></label>
        <label className="time-workflow-confirm"><input checked={confirmWarnings} onChange={(event) => setConfirmWarnings(event.target.checked)} type="checkbox" /><span>{warningDisclosed(mutation.error?.message) ? 'I authorize the warnings shown below.' : 'I verified the corrected times and location.'}</span></label>
        {error ? <div className="inline-alert" role="alert">{warningText(error)}</div> : null}
        <div className="time-workflow-form__actions"><TimeButton onClick={onClose} type="button" variant="secondary">Cancel</TimeButton><TimeButton disabled={!confirmWarnings || changed || shiftUnavailable || !isContinentalUsTimeZone(timeZone)} loading={mutation.isPending} type="submit" variant="primary">Save correction</TimeButton></div>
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
  training,
  shift,
}: {
  canReview: boolean
  correction: PendingCorrection
  training: boolean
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
        <span>{correction.voided ? 'Void punch' : `Correct ${readableStatus(correction.kind)}`} · {formatReviewPunch(correction.recordedAt)} · #{correction.id.slice(0, 8)}</span>
        <small>{correction.reason} · Awaiting review</small>
      </div>
      {canReview ? (
        <Link className="time-button time-button--secondary" to={'/time/operations?' + new URLSearchParams({
          from: fromDate, through: throughDate, show: 'pending_correction', employee: correction.employeeId, request: correction.id,
          ...(training ? { scope: 'training' } : {}),
        })}>Review</Link>
      ) : <TimeStatusBadge tone="warning">Awaiting review</TimeStatusBadge>}
    </article>
  )
}

function RequestDecisionHistory({ actions }: { actions: TimeOperationsWorkspace['adjustmentRequestActions'] }) {
  if (actions.length === 0) return null
  return <details className="time-request-history"><summary>Decision history</summary><ol>{actions.map((action) => <li key={action.id}><strong>{readableStatus(action.action)}</strong><span>{action.note || 'No additional note.'}</span><small>{action.actor} · {zonedTimestamp(action.createdAt)}</small></li>)}</ol></details>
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
      <label><span>Scheduled shift (optional)</span><select name="shiftId" onChange={(event) => { setShiftId(event.target.value); if (event.target.value) setIssueType('both_punches') }} value={shiftId}><option value="">No scheduled shift / missing shift</option>{employeeShifts.map((shift) => <option key={shift.shiftId} value={shift.shiftId}>{zonedTimestamp(shift.startsAt, shift.timeZone)} · {shift.location}</option>)}</select></label>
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
  const timeZone = workspace.employees.find((row) => row.id === employeeId)?.timeZone
  const siteZone = linkedShift?.timeZone ?? workspace.posts.find((post) => post.id === postId)?.timeZone
  const eligible = workspace.canResolveExceptions && linkedShift ? workspace.exceptions.filter((item) =>
    item.status === 'unresolved' && item.exceptionCode === 'missing_clock_in' && item.employeeId === employeeId
    && item.shiftId === linkedShift.shiftId && dateKeyInTimeZone(new Date(item.scheduledStartAt)) === workDate) : []
  const mutation = useMutation({
    mutationFn: (entry: Parameters<typeof createManualTimeEntry>[0]) => createManualTimeEntry(entry),
    onError: () => setConfirmWarnings(false),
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
      if (!isContinentalUsTimeZone(timeZone)) throw new Error('Refresh to verify the employee’s time zone.')
      const clockInAt = resolveZonedFormDateTime(data, 'clockInAt', timeZone)
      const clockOutAt = resolveZonedFormDateTime(data, 'clockOutAt', timeZone)
      if (Date.parse(clockOutAt) <= Date.parse(clockInAt)) throw new Error('Clock-out must follow clock-in. Check both dates for overnight work.')
      checkManualClockOut(clockOutAt, workspace.serverTimestamp)
      if (!confirmWarnings) throw new Error('Check the box to confirm the employee, times and location.')
      const exception = eligible.find((item) => item.id === exceptionId)
      if (exceptionId && (!exception || Date.parse(clockOutAt) <= Date.parse(exception.scheduledStartAt)
        || Date.parse(clockInAt) >= Date.parse(exception.scheduledEndAt))) {
        throw new Error('The selected exception must still be open and match this employee, shift and worked time.')
      }
      if (workspace.manualEntries.some((entry) => entry.approvalStatus === 'approved' && entry.employeeId === employeeId
        && Date.parse(entry.clockInAt) === Date.parse(clockInAt) && Date.parse(entry.clockOutAt) === Date.parse(clockOutAt))) {
        throw new Error('This clock-in and clock-out are already recorded. Review the existing manual entry instead.')
      }
      submitting.current = true
      mutation.mutate(withDisclosedWarnings({
        employeeId, workDate, clockInAt, clockOutAt, shiftId: linkedShift?.shiftId ?? null,
        postId: linkedShift ? linkedShift.postId : (postId || null), exceptionId: exception?.id ?? null,
        reason: String(data.get('reason')).trim(), notes: String(data.get('notes') || '') || null,
      }, mutation.variables, mutation.error, confirmWarnings))
    } catch (error) {
      submitting.current = false
      setFormError(error instanceof Error ? error.message : 'Check the manual entry.')
    }
  }
  return (
    <ModalDialog busy={mutation.isPending} className="modal-dialog--time-workflow" description="Use this only when both punches are missing. For a single missing punch, check the existing time record and add only the missing event." onClose={onClose} title="Add manual time">
      <form className="time-workflow-form" inert={mutation.isPending} onSubmit={submit} key={formVersion}
        onChangeCapture={(event) => {
          if (!(event.target instanceof HTMLInputElement && event.target.type === 'checkbox')) {
            setConfirmWarnings(false)
            if (warningDisclosed(mutation.error?.message)) mutation.reset()
          }
        }}>
        <label><span>Employee</span><select onChange={(event) => resetTarget(event.target.value, '')} required value={employeeId}><option value="">Choose employee</option>{workspace.employees.map((employee) => <option key={employee.id} value={employee.id}>{employee.name}</option>)}</select></label>
        <label><span>Related scheduled shift</span><select onChange={(event) => resetTarget(employeeId, event.target.value)} value={shiftId}><option value="">No related shift</option>{shifts.map((shift) => <option key={shift.shiftId} value={shift.shiftId}>{zonedTimestamp(shift.startsAt, shift.timeZone)} · {shift.location}</option>)}</select></label>
        <label>
          <span>Site / post</span>
          <select disabled={Boolean(linkedShift)} onChange={(event) => setPostId(event.target.value)} required={!linkedShift} value={linkedShift ? (linkedShift.postId ?? '') : postId}>
            <option value="">{linkedShift && !linkedShift.postId ? 'Event location comes from the linked shift' : 'Choose site / post'}</option>
            {workspace.posts.map((post) => <option key={post.id} value={post.id}>{formatTimeOperationsPostLabel(post)}</option>)}
          </select>
          <small className="field-help">{patrolPostHelp}</small>
        </label>
        <label><span>Work date</span><input name="workDate" onChange={(event) => { setWorkDate(event.target.value); setExceptionId(''); setConfirmWarnings(false) }} readOnly={Boolean(linkedShift)} required type="date" value={workDate} /></label>
        {eligible.length || exceptionId ? <label><span>Exception being resolved</span>
          <select name="exceptionId" onChange={(event) => setExceptionId(event.target.value)} value={exceptionId}>
            <option value="">None</option>
            {eligible.map((item) => <option key={item.id} value={item.id}>{readableStatus(item.exceptionCode)} · {item.location} · {zonedTimestamp(item.scheduledStartAt)}</option>)}
            {exceptionId && !eligible.some((item) => item.id === exceptionId) ? <option disabled value={exceptionId}>No longer available — review selection</option> : null}
          </select>
        </label> : null}
        {employeeId && <ManualTimeBasis zone={timeZone} />}
        <div className="time-workflow-form__two">
          <ZonedDateTimeField label="Clock-in" name="clockInAt" required disabled={!isContinentalUsTimeZone(timeZone)} showError={false} timeZone={timeZone ?? undefined} sitePreviewTimeZone={siteZone} />
          <ZonedDateTimeField label="Clock-out" name="clockOutAt" required disabled={!isContinentalUsTimeZone(timeZone)} showError={false} timeZone={timeZone ?? undefined} sitePreviewTimeZone={siteZone} />
        </div>
        <label><span>Entry reason</span><input maxLength={200} name="reason" required /></label>
        <label><span>Notes</span><textarea maxLength={1000} name="notes" rows={3} /></label>
        <label className="time-workflow-confirm"><input checked={confirmWarnings} onChange={(event) => setConfirmWarnings(event.target.checked)} type="checkbox" /><span>{warningDisclosed(mutation.error?.message) ? 'I authorize the warnings shown below.' : 'I verified both punches are missing, the employee, times and location.'}</span></label>
        {formError || mutation.isError ? <div className="inline-alert" role="alert">{warningText(formError || mutation.error?.message || '')}</div> : null}
        <div className="time-workflow-form__actions"><TimeButton onClick={onClose} type="button" variant="secondary">Cancel</TimeButton><TimeButton disabled={!confirmWarnings} loading={mutation.isPending} type="submit" variant="primary">Save manual entry</TimeButton></div>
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
      <label><span>Scheduled shift</span><select name="shiftId" required><option value="">Choose shift</option>{shifts.map((shift) => <option key={shift.shiftId} value={shift.shiftId}>{zonedTimestamp(shift.startsAt, shift.timeZone)} · {shift.location}</option>)}</select></label>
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
  return <ModalDialog busy={mutation.isPending} className="modal-dialog--time-workflow modal-dialog--call-off" description="Updates and cancellations are permission-checked and added to the permanent call-off audit history." onClose={onClose} title={`Maintain ${report.employeeName}'s call-off`}><form className="time-workflow-form" onSubmit={submit}><div className="time-request-summary"><strong>{report.location}</strong><span>{zonedTimestamp(report.startsAt, report.timeZone)} – {zonedTimestamp(report.endsAt, report.timeZone)}</span><small>Received by {report.receivedBy || 'authorized user'} · {zonedTimestamp(report.callReceivedAt, report.timeZone)}</small></div><div className="time-workflow-mode" role="group" aria-label="Maintenance action"><TimeButton onClick={() => setMode('update')} type="button" variant={mode === 'update' ? 'primary' : 'secondary'}>Update record</TimeButton><TimeButton onClick={() => setMode('cancel')} type="button" variant={mode === 'cancel' ? 'danger' : 'secondary'}>Cancel call-off</TimeButton></div>{mode === 'update' ? <><label><span>Call-off type</span><select defaultValue={report.callOffType} name="callOffType"><option value="sick">Sick</option><option value="other">Other</option></select></label><label><span>Reason</span><input defaultValue={report.reason} maxLength={200} name="reason" required /></label><label><span>Update notes</span><textarea maxLength={1000} name="notes" rows={3} /></label><label><span>Operational details</span><textarea defaultValue={report.operationalDetails ?? ''} maxLength={1000} name="operationalDetails" rows={3} /></label><label className="time-workflow-confirm"><input defaultChecked={report.replacementNeeded} name="replacementNeeded" type="checkbox" /><span>Replacement coverage is needed.</span></label></> : <label><span>Cancellation reason</span><textarea maxLength={1000} name="cancellationReason" required rows={4} /></label>}{mutation.isError ? <div className="inline-alert" role="alert">{mutation.error.message}</div> : null}<div className="time-workflow-form__actions"><TimeButton onClick={onClose} type="button" variant="secondary">Close</TimeButton><TimeButton type="submit" variant={mode === 'cancel' ? 'danger' : 'primary'}>{mode === 'cancel' ? 'Confirm cancellation' : 'Save call-off update'}</TimeButton></div></form></ModalDialog>
}

function RequestReviewDialog({ onClose, onSaved, request, training }: { onClose: () => void; onSaved: () => Promise<unknown>; request: TimeAdjustmentRequest; training: boolean }) {
  const [decision, setDecision] = useState<'under_review' | 'approved' | 'partially_approved' | 'rejected'>('under_review')
  const [confirmWarnings, setConfirmWarnings] = useState(false)
  const [decisionNote, setDecisionNote] = useState('')
  const approving = decision === 'approved' || decision === 'partially_approved'
  const validDecision = decisionNote.trim().length >= 3 && (!approving || confirmWarnings)
  const isMissingTimeRequest = request.issueType === 'missing_shift' && Boolean(request.requestedPostId)
  const requestTimeZone = request.requestedTimeZone ?? 'America/Denver'
  const mutation = useMutation({
    mutationFn: async (input: { id: string; status: typeof decision; decisionNote: string; confirmWarnings: boolean }) => {
      if (isMissingTimeRequest) {
        if (input.status === 'partially_approved') throw new Error('Missing-time requests must be approved, rejected, or left under review.')
        return reviewMissingTimeRequest({ ...input, status: input.status, ...(training ? { training } : {}) })
      }
      return reviewTimeAdjustmentRequest(training ? { ...input, training } : input)
    },
    onSuccess: async () => { await onSaved(); onClose() },
    onError: () => setConfirmWarnings(false),
  })
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!validDecision || mutation.isPending) return
    mutation.mutate(withDisclosedWarnings({ id: request.id, status: decision, decisionNote: decisionNote.trim() },
      mutation.variables, mutation.error, approving && confirmWarnings))
  }
  function resetApproval() {
    setConfirmWarnings(false)
    if (warningDisclosed(mutation.error?.message)) mutation.reset()
  }
  return (
    <ModalDialog busy={mutation.isPending} className="modal-dialog--time-workflow" description={training ? 'Test account only. This decision does not affect official payroll.' : 'The original request and every decision remain in audit history.'} onClose={onClose} title={`Review ${request.employeeName}'s request`}>
      <form className="time-workflow-form" inert={mutation.isPending} onSubmit={submit}>
        <div className="time-request-summary">
          <strong>{readableStatus(request.issueType)} · {request.employeeWorkDate ?? request.workDate} · #{request.id.slice(0, 8)}</strong>
          <small>Times shown in {requestTimeZone}.</small>
          {request.requestedSiteTimeZone && request.requestedSiteTimeZone !== requestTimeZone && request.requestedClockInAt && request.requestedClockOutAt ?
            <small>Site equivalent: {zonedTimestamp(request.requestedClockInAt, request.requestedSiteTimeZone)} – {zonedTimestamp(request.requestedClockOutAt, request.requestedSiteTimeZone)}</small> : null}
          {request.requestedLocation ? <span>{request.requestedLocation}</span> : null}
          <span>{request.reason}</span>
          <small>{request.requestedClockInAt ? `Requested in: ${zonedTimestamp(request.requestedClockInAt, requestTimeZone)}` : 'No clock-in requested'} · {request.requestedClockOutAt ? `Requested out: ${zonedTimestamp(request.requestedClockOutAt, requestTimeZone)}` : 'No clock-out requested'}</small>
          {isMissingTimeRequest ? <small>{request.requestedUnpaidBreakMinutes > 0 ? `${request.requestedUnpaidBreakMinutes} unpaid break minutes` : 'No unpaid break reported'} · {training ? 'No payroll effect for test accounts' : 'No payroll effect until approved'}</small> : null}
        </div>
        <label>
          <span>Decision</span>
          <select onChange={(event) => { resetApproval(); setDecision(event.target.value as typeof decision) }} value={decision}>
            <option value="under_review">Mark under review</option>
            <option value="approved">Approve</option>
            {!isMissingTimeRequest ? <option value="partially_approved">Partially approve</option> : null}
            <option value="rejected">Reject</option>
          </select>
        </label>
        <label><span>Decision note</span><textarea minLength={3} maxLength={1000} name="decisionNote" required rows={4} onChange={(event) => { resetApproval(); setDecisionNote(event.target.value) }} value={decisionNote} /><small>Explain your decision in at least 3 characters.</small></label>
        {decision === 'approved' || decision === 'partially_approved' ? <label className="time-workflow-confirm"><input checked={confirmWarnings} onChange={(event) => setConfirmWarnings(event.target.checked)} type="checkbox" /><span>{warningDisclosed(mutation.error?.message) ? 'I authorize the warnings shown below.' : 'I verified the requested times, Site/Post and unpaid break.'}</span></label> : null}
        {mutation.isError ? <div className="inline-alert" role="alert">{warningText(mutation.error.message)}</div> : null}
        <div className="time-workflow-form__actions"><TimeButton onClick={onClose} type="button" variant="secondary">Cancel</TimeButton><TimeButton disabled={!validDecision} loading={mutation.isPending} type="submit" variant="primary">Save decision</TimeButton></div>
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
          <small>{zonedTimestamp(exception.scheduledStartAt, 'America/Denver')} – {zonedTimestamp(exception.scheduledEndAt, 'America/Denver')}</small>
        </div>
        <p>If you already corrected the time, verify the saved punches. Do not add another clock-in or a manual pair to clear this alert.</p>
        {canCorrect ? <div className="time-workflow-form__actions">
          <TimeButton onClick={() => setFocus({ ...period, employeeId: exception.employeeId, shiftId: exception.shiftId,
            locationName: exception.location, scheduledStartsAt: exception.scheduledStartAt,
            scheduledEndsAt: exception.scheduledEndAt, requestId: Date.now() })}>Check or correct punches</TimeButton>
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
  return <section className="operational-alert-queue" aria-label="Urgent operational alerts"><div className="operational-alert-queue__heading"><BellRing aria-hidden="true" size={24} /><div><strong>Urgent attendance action required</strong><span>Corrected attendance and schedule changes clear automatically. Unresolved items move to payroll review after the live response window.</span></div></div>{alerts.map((alert) => <article key={alert.id}><div><strong>{alert.title}</strong><span>{alert.summary}</span><small>{zonedTimestamp(alert.createdAt)}</small></div><div className="time-workflow-row__actions">{alert.directPath ? <Link className="time-button time-button--primary" to={alert.directPath}><span>Handle coverage</span></Link> : null}<TimeButton disabled={mutation.isPending} onClick={() => mutation.mutate(alert.id)} variant="secondary">Acknowledge</TimeButton></div></article>)}</section>
}
