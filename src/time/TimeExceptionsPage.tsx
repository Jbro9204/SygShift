import { useEffect, useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  AlertTriangle,
  CheckCircle2,
  FileClock,
  Search,
  ShieldAlert,
  Timer,
  UserRoundCheck,
} from 'lucide-react'
import { DataStatePanel } from '../components/DataStatePanel'
import { ModalDialog } from '../components/ModalDialog'
import { canAccessRoute } from '../app/accessPolicy'
import { getSessionContext } from '../data/auth'
import {
  getPayrollRules,
  getTimekeepingReview,
  getTrainingPayrollPreview,
  payrollHours,
  resolveTimekeepingException,
  reviewTimeEventCorrection,
  type PayrollException,
  type PendingCorrection,
  type TimekeepingExceptionDetail,
  type TimekeepingExceptionResolutionAction,
  type TimekeepingReviewRow,
} from '../data/timekeeping'
import { shouldRetryTimekeepingReview, timekeepingReviewErrorMessage } from './timekeepingReviewRetry'
import { isSupabaseConfigured } from '../lib/supabase'
import { formatOperationalDateTime, formatReviewPunch } from '../lib/time'
import { TimeMaintenanceWorkbench, type TimeMaintenanceFocusRequest } from '../pages/TimePage'
import { canExportPayroll, canManageTime, canResolveTimeExceptions, canViewTeamTime } from './timePermissions'
import { punchConflictGuidance, punchConflictLabel, workedTimePayrollReview } from './timePayroll'
import { hasPunchConflict } from './payrollEvidence'
import { reviewPunchEvidence } from './exceptionPunchFocus'
import { payrollOccurrenceMinutes } from './payrollAllocations'
import { reviewPath, useReviewScope } from './reviewScope'
import { TimeReviewQueueNavigation } from './TimeReviewQueueNavigation'
import { completedPayrollPeriod, currentPayrollPeriod, formatUsDateKey, shiftPayrollPeriod, type TimePeriod } from './timeRules'
import {
  TimeAlertCard,
  TimeButton,
  TimeMetricCard,
  TimePageHeader,
  TimeSectionHeader,
  TimeStatusBadge,
} from './TimeKit'

type ExceptionCode = PayrollException | 'pending_correction'
type ExceptionFilter = 'all' | 'missing_punches' | ExceptionCode
type ExceptionSort = 'priority' | 'date' | 'employee'

const exceptionCopy: Record<PayrollException | 'pending_correction', { label: string; help: string }> = {
  invalid_sequence: {
    help: 'This issue cannot be dismissed or approved. Correct the punch records before locking payroll.',
    label: 'Invalid sequence',
  },
  missing_clock_in: {
    help: 'Check the employee’s existing clock-in, including the previous day for overnight work. Correct its time or shift link. Add a single clock-in only if it is absent.',
    label: 'Missing clock-in',
  },
  missing_clock_out: {
    help: 'Check the next day and shift link for an existing clock-out. Add only the missing punch, never another pair.',
    label: 'Missing clock-out',
  },
  pending_correction: {
    help: 'An employee correction request is waiting for supervisor/admin review.',
    label: 'Pending correction',
  },
  unscheduled: {
    help: 'The employee clocked time that is not tied to a schedule block. Fix Site/Post or confirm an Other label.',
    label: 'Unscheduled',
  },
  zero_paid_minutes: {
    help: 'The row has no payable minutes after review. Correct the times or void the bad punch.',
    label: 'Zero paid time',
  },
  multiple_work_segments: {
    help: 'The employee has more than one complete work segment. Confirm the unpaid gap and approve it only when the punches accurately describe the day.',
    label: 'Multiple work segments',
  },
  payroll_assignment_unresolved: {
    help: 'The worked occurrence is missing a reliable payroll-week anchor. Review the schedule and punches, then assign the correct Sunday payroll week with a documented reason.',
    label: 'Payroll week unresolved',
  },
}

const resolutionActionCopy: Record<TimekeepingExceptionResolutionAction, string> = {
  approved_exception: 'Approve valid exception',
  dismissed_false_positive: 'Dismiss false positive',
  reopened: 'Reopen decision',
}

function rulesForPeriod(rules?: Awaited<ReturnType<typeof getPayrollRules>>): Parameters<typeof currentPayrollPeriod>[1] {
  if (!rules) return undefined
  return {
    payDateAnchor: rules.payDateAnchor,
    payFrequency: rules.payFrequency,
    weekStartsOn: rules.weekStartsOn,
  }
}

function rowLocation(row: TimekeepingReviewRow): string {
  return [row.siteCode, row.siteName, row.postName ?? row.eventName].filter(Boolean).join(' / ') || row.locationName
}

function rowWindow(row: TimekeepingReviewRow): string {
  const clockIn = row.firstClockIn ? formatOperationalDateTime(row.firstClockIn, { includeTimeZoneName: true, timeZone: row.timeZone }) : 'Missing clock-in'
  const clockOut = row.lastClockOut ? formatOperationalDateTime(row.lastClockOut, { includeTimeZoneName: true, timeZone: row.timeZone }) : 'Missing clock-out'
  return `${clockIn} - ${clockOut}`
}

const timeReviewRefreshKeys = [
  'payroll-training-preview',
  'time-exceptions-review', 'time-payroll-review', 'timekeeping-review', 'time-command-review',
  'time-command-attendance-summary', 'time-team-review', 'time-team-summary', 'time-maintenance',
  'timekeeping-dashboard', 'time-event-correction-queue', 'time-operations-workspace',
  'missing-time-request-workspace', 'my-missing-time-workspace', 'my-time-review',
  'time-command-operations-workspace', 'daily-attendance-review', 'time-operations-shell-alerts',
] as const

function reviewSnapshot(row: TimekeepingReviewRow) {
  return JSON.stringify([row.employeeId, row.operationalDate, row.shiftId, row.payrollOccurrenceKey,
    row.reviewStatus, row.paidMinutes, row.exceptionCodes, row.exceptionDetails, row.eventTimeline,
    row.punchConflictReasons, row.punchConflictEventIds])
}

function segmentTotalsAgree(row: TimekeepingReviewRow) {
  return row.workedSegments.reduce((sum, segment) => sum + segment.paidMinutes, 0) === payrollOccurrenceMinutes(row).paidMinutes
}

function filterExceptionRows(rows: TimekeepingReviewRow[], filter: ExceptionFilter): TimekeepingReviewRow[] {
  const exceptionRows = rows.filter((row) => !row.payrollReady || row.exceptionCodes.length > 0 || row.mixedPayrollCategories)
  if (filter === 'all') return exceptionRows
  if (filter === 'missing_punches') {
    return exceptionRows.filter((row) => row.exceptionCodes.includes('missing_clock_in') || row.exceptionCodes.includes('missing_clock_out'))
  }
  if (filter === 'pending_correction') return exceptionRows.filter((row) => row.exceptionCodes.includes('pending_correction'))
  return exceptionRows.filter((row) => row.exceptionCodes.includes(filter))
}

function countException(rows: TimekeepingReviewRow[], code: ExceptionFilter): number {
  return filterExceptionRows(rows, code).length
}

function periodLabel(period: Pick<TimePeriod, 'fromDate' | 'throughDate'>): string {
  return `${formatUsDateKey(period.fromDate)} - ${formatUsDateKey(period.throughDate)}`
}

function exceptionFilterFromSearch(value: string | null): ExceptionFilter {
  if (
    value === 'missing_punches'
    || value === 'unscheduled'
    || value === 'missing_clock_in'
    || value === 'missing_clock_out'
    || value === 'invalid_sequence'
    || value === 'zero_paid_minutes'
    || value === 'multiple_work_segments'
    || value === 'payroll_assignment_unresolved'
    || value === 'pending_correction'
  ) {
    return value
  }
  return 'all'
}

function filterRowsForEmployee(rows: TimekeepingReviewRow[], focusedEmployeeId: string | null): TimekeepingReviewRow[] {
  return focusedEmployeeId ? rows.filter((row) => row.employeeId === focusedEmployeeId) : rows
}

function PendingCorrectionCard({
  correction,
  disabled,
  note,
  onDecision,
  onNoteChange,
}: {
  correction: PendingCorrection
  disabled: boolean
  note: string
  onDecision: (approved: boolean, note: string | null) => void
  onNoteChange: (value: string) => void
}) {
  return (
    <article className="time-exception-card time-exception-card--pending">
      <div>
        <TimeStatusBadge tone="warning">{correction.voided ? 'Void requested' : 'Time change requested'}</TimeStatusBadge>
        <strong>{correction.employeeName}</strong>
        <small>Request #{correction.id.slice(0, 8)}</small><span>@{correction.username} · {correction.kind.replaceAll('_', ' ')}</span>
        <small>
          Original {formatReviewPunch(correction.recordedAt)}
          {correction.replacementTime ? ` · requested ${formatReviewPunch(correction.replacementTime)}` : ''}
        </small>
        <p>{correction.reason}</p>
      </div>
      <label>
        <span>Decision note</span>
        <textarea
          maxLength={240}
          onChange={(event) => onNoteChange(event.target.value)}
          required minLength={3} placeholder="Required for either decision (at least 3 characters)."
          rows={2}
          value={note}
        />
      </label>
      <div className="time-exception-card__actions">
        <TimeButton disabled={disabled || note.trim().length < 3} onClick={() => onDecision(false, note.trim() || null)} variant="danger">Decline</TimeButton>
        <TimeButton disabled={disabled || note.trim().length < 3} onClick={() => onDecision(true, note.trim() || null)} variant="primary">Approve</TimeButton>
      </div>
    </article>
  )
}

export function TimeExceptionsPage() {
  const [params] = useSearchParams()
  const scopes = params.getAll('scope')
  const training = scopes.length === 1 && scopes[0] === 'training'
  if (scopes.length && !training) return <main className="page page--sygshift-time">
    <p role="alert">Check the account scope in this link. <Link to="/time/review">Open employee review</Link></p>
  </main>
  // Never carry pending decisions, selected punches or receipts across scopes.
  return <ScopedExceptions key={training ? 'training' : 'official'} training={training} />
}

function ScopedExceptions({ training }: { training: boolean }) {
  const queryClient = useQueryClient()
  const [focusRequest, setFocusRequest] = useState<TimeMaintenanceFocusRequest | null>(null)
  const [selection, setSelection] = useState<TimekeepingReviewRow | null>(null)
  const [receipt, setReceipt] = useState('')
  const [correctionMode, setCorrectionMode] = useState(false)
  const [resolutionReason, setResolutionReason] = useState('')
  const [pendingResolution, setPendingResolution] = useState<{
    action: TimekeepingExceptionResolutionAction
    detail: TimekeepingExceptionDetail
  } | null>(null)
  const [searchQuery, setSearchQuery] = useState('')
  const [sortOrder, setSortOrder] = useState<ExceptionSort>('priority')
  const [pageSize, setPageSize] = useState(10)
  const [page, setPage] = useState(1)
  const [pendingPage, setPendingPage] = useState(1)
  const [decisionNotes, setDecisionNotes] = useState<Record<string, string>>({})

  const sessionQuery = useQuery({
    enabled: isSupabaseConfigured,
    queryFn: getSessionContext,
    queryKey: ['session-context'],
  })
  const teamAllowed = canViewTeamTime(sessionQuery.data)
  const trainingAllowed = teamAllowed && canExportPayroll(sessionQuery.data)
  const manageAllowed = canManageTime(sessionQuery.data)
  const resolveAllowed = canResolveTimeExceptions(sessionQuery.data)
  const teamRouteAllowed = canAccessRoute('/time/team', sessionQuery.data)
  const payrollRouteAllowed = canAccessRoute('/time/payroll', sessionQuery.data)
  const dailyReviewRouteAllowed = canAccessRoute('/time/daily-review', sessionQuery.data)
  const rulesQuery = useQuery({
    enabled: isSupabaseConfigured && sessionQuery.isSuccess && teamAllowed,
    queryFn: getPayrollRules,
    queryKey: ['time-exceptions-rules'],
  })

  const activePeriod = currentPayrollPeriod(undefined, rulesForPeriod(rulesQuery.data))
  const completedPeriod = completedPayrollPeriod(undefined, rulesForPeriod(rulesQuery.data))
  const { fromDate, throughDate, validPeriod, params: searchParams, setPeriod, updateScope } = useReviewScope(activePeriod, 45)
  const focusedEmployeeId = searchParams.get('employee')
  const filter = exceptionFilterFromSearch(searchParams.get('show'))

  const reviewQuery = useQuery({
    enabled: isSupabaseConfigured && sessionQuery.isSuccess && teamAllowed && validPeriod && (!training || trainingAllowed),
    queryFn: () => training ? getTrainingPayrollPreview({ fromDate, throughDate }) : getTimekeepingReview({ fromDate, throughDate }),
    queryKey: training
      ? ['time-exceptions-review', fromDate, throughDate, 'training', sessionQuery.data?.employeeId]
      : ['time-exceptions-review', fromDate, throughDate],
    refetchInterval: 60_000,
    retry: shouldRetryTimekeepingReview,
  })
  const decisionMutation = useMutation({
    mutationFn: (input: { approved: boolean; correctionId: string; note: string | null }) => reviewTimeEventCorrection(training ? { ...input, training } : input),
    onSuccess: async (_result, variables) => {
      setReceipt(variables.approved ? 'Correction approved. Check remaining blockers before adding time.' : 'Correction declined. The original punch is unchanged.')
      setDecisionNotes((current) => {
        const next = { ...current }
        delete next[variables.correctionId]
        return next
      })
      await Promise.all(timeReviewRefreshKeys.map((key) => queryClient.invalidateQueries({ queryKey: [key] })))
    },
  })
  const resolutionMutation = useMutation({
    mutationFn: (input: {
      action: TimekeepingExceptionResolutionAction
      detail: TimekeepingExceptionDetail
      reason: string
      row: TimekeepingReviewRow
    }) => resolveTimekeepingException({
      action: input.action,
      employeeId: input.row.employeeId,
      exceptionCode: input.detail.code,
      occurrenceFingerprint: input.detail.fingerprint,
      operationalDate: input.row.operationalDate,
      reason: input.reason,
      shiftId: input.row.shiftId,
    }),
    onSuccess: async () => {
      setReceipt('Exception decision recorded. The original punches are unchanged.')
      closeExceptionModal()
      await Promise.all(timeReviewRefreshKeys.map((key) => queryClient.invalidateQueries({ queryKey: [key] })))
    },
  })

  const review = useMemo(() => validPeriod && !reviewQuery.isError && (!training || trainingAllowed)
    ? workedTimePayrollReview(reviewQuery.data) : undefined,
  [validPeriod, reviewQuery.isError, reviewQuery.data, training, trainingAllowed])
  const focusedRows = useMemo(
    () => filterRowsForEmployee(review?.rows ?? [], focusedEmployeeId),
    [focusedEmployeeId, review?.rows],
  )
  const exceptionRows = useMemo(() => {
    const normalizedSearch = searchQuery.trim().toLocaleLowerCase()
    return filterExceptionRows(focusedRows, filter)
      .filter((row) => !normalizedSearch || [
        row.employeeName,
        row.username,
        row.operationalDate,
        rowLocation(row),
        ...(hasPunchConflict(row) ? [punchConflictLabel(row)] : []),
        ...row.exceptionCodes.map((code) => exceptionCopy[code].label),
      ].some((value) => value.toLocaleLowerCase().includes(normalizedSearch)))
      .sort((left, right) => {
        if (sortOrder === 'employee') return left.employeeName.localeCompare(right.employeeName) || left.operationalDate.localeCompare(right.operationalDate)
        if (sortOrder === 'date') return right.operationalDate.localeCompare(left.operationalDate) || left.employeeName.localeCompare(right.employeeName)
        const leftHard = left.exceptionDetails.some((detail) => detail.policy === 'hard') ? 0 : 1
        const rightHard = right.exceptionDetails.some((detail) => detail.policy === 'hard') ? 0 : 1
        return leftHard - rightHard || right.operationalDate.localeCompare(left.operationalDate) || left.employeeName.localeCompare(right.employeeName)
      })
  }, [filter, focusedRows, searchQuery, sortOrder])
  const focusedPendingCorrections = useMemo(
    () => (review?.pendingCorrections ?? []).filter((correction) => !focusedEmployeeId || correction.employeeId === focusedEmployeeId),
    [focusedEmployeeId, review?.pendingCorrections],
  )
  const selectedExceptionRow = useMemo(() => {
    if (!selection || correctionMode) return selection
    if (reviewQuery.isError) return null
    const snapshot = reviewSnapshot(selection)
    return exceptionRows.find((row) => row.employeeId === selection.employeeId && reviewSnapshot(row) === snapshot)
  }, [selection, correctionMode, reviewQuery.isError, exceptionRows])
  const selectedOccurrence = selectedExceptionRow && payrollOccurrenceMinutes(selectedExceptionRow)
  const segmentsAgree = selectedExceptionRow && segmentTotalsAgree(selectedExceptionRow)
  const history = review?.exceptionResolutionHistory.filter((item) => !focusedEmployeeId || item.employeeId === focusedEmployeeId) ?? []
  const matchedPendingCorrections = useMemo(() => {
    const normalizedSearch = searchQuery.trim().toLocaleLowerCase()
    return focusedPendingCorrections
      .filter((correction) => !normalizedSearch || [correction.employeeName, correction.username, correction.reason, correction.kind, '#' + correction.id]
        .some((value) => value.toLocaleLowerCase().includes(normalizedSearch)))
      .sort((left, right) => sortOrder === 'employee'
        ? left.employeeName.localeCompare(right.employeeName)
        : right.recordedAt.localeCompare(left.recordedAt) || left.employeeName.localeCompare(right.employeeName))
  }, [focusedPendingCorrections, searchQuery, sortOrder])
  const pageCount = Math.max(1, Math.ceil(exceptionRows.length / pageSize))
  const safePage = Math.min(page, pageCount)
  const visibleExceptionRows = exceptionRows.slice((safePage - 1) * pageSize, safePage * pageSize)
  const pendingPageCount = Math.max(1, Math.ceil(matchedPendingCorrections.length / pageSize))
  const safePendingPage = Math.min(pendingPage, pendingPageCount)
  const visiblePendingCorrections = matchedPendingCorrections.slice((safePendingPage - 1) * pageSize, safePendingPage * pageSize)
  const previousPeriod = shiftPayrollPeriod(validPeriod ? { fromDate } : completedPeriod, -1, rulesForPeriod(rulesQuery.data))
  const totalPending = focusedPendingCorrections.length
  const totalExceptions = focusedEmployeeId
    ? filterExceptionRows(focusedRows, 'all').length
    : review?.summary.exceptionCount ?? 0
  const focusedPaidMinutes = focusedEmployeeId
    ? focusedRows.reduce((sum, row) => sum + row.paidMinutes, 0)
    : review?.summary.paidMinutes ?? 0
  const unresolvedRows = exceptionRows.length
  const pageTitle = filter === 'pending_correction' ? 'Correction Requests' : 'Exceptions'

  useEffect(() => {
    setPage(1)
    setPendingPage(1)
  }, [filter, focusedEmployeeId, fromDate, pageSize, searchQuery, sortOrder, throughDate])

  function focusRow(row: TimekeepingReviewRow) {
    setSelection(row)
    setReceipt('')
    resolutionMutation.reset()
    setCorrectionMode(false)
    setResolutionReason('')
    setPendingResolution(null)
    setFocusRequest({
      employeeId: row.employeeId,
      fromDate: row.operationalDate,
      shiftId: row.shiftId,
      requestId: Date.now(),
      throughDate: row.operationalDate,
      ...reviewPunchEvidence(row),
    })
  }

  function closeExceptionModal() {
    setSelection(null)
    setFocusRequest(null)
    setCorrectionMode(false)
    setResolutionReason('')
    setPendingResolution(null)
  }

  if (!isSupabaseConfigured) {
    return (
      <main className="page page--sygshift-time">
        <TimePageHeader eyebrow="Time Exceptions" summary="Secure database connection is required before exceptions can load." title="Time Exceptions" />
        <DataStatePanel icon={ShieldAlert} title="Secure time data is not connected" tone="setup">
          <p>Connect Supabase before payroll exceptions and correction tools can run.</p>
        </DataStatePanel>
      </main>
    )
  }

  if (sessionQuery.isPending) {
    return (
      <main className="page page--sygshift-time">
        <DataStatePanel icon={Timer} title="Loading Time Exceptions">
          <p>Verifying your access and loading payroll exception data.</p>
        </DataStatePanel>
      </main>
    )
  }

  if (sessionQuery.isError || !teamAllowed) {
    return (
      <main className="page page--sygshift-time">
        <TimePageHeader eyebrow="Time Exceptions" summary="Exception review is controlled by Time permissions." title="Time Exceptions" />
        <DataStatePanel icon={ShieldAlert} title="Time Exceptions are not available" tone="error">
          <p>Your account needs time.view, time.manage, or time.export_payroll access with MFA.</p>
        </DataStatePanel>
      </main>
    )
  }

  if (training && !trainingAllowed) {
    return <main className="page page--sygshift-time">
      <DataStatePanel icon={ShieldAlert} title="Test account review is not available" tone="error">
        <p>Payroll review access and verification are required.</p>
        <TimeButton onClick={() => updateScope({ scope: null, employee: null })}>Return to employee review</TimeButton>
      </DataStatePanel>
    </main>
  }
  return (
    <main className="page page--sygshift-time">
      <TimePageHeader
        actions={
          <>
            {teamRouteAllowed && validPeriod ? <Link className="time-button time-button--secondary" to={reviewPath('/time/team', { fromDate, throughDate })}><UserRoundCheck aria-hidden="true" size={18} /><span>Team Attendance</span></Link> : null}
            {payrollRouteAllowed && validPeriod && !training ? <Link className="time-button time-button--secondary" to={reviewPath('/time/payroll', { fromDate, throughDate })}><FileClock aria-hidden="true" size={18} /><span>Payroll</span></Link> : null}
          </>
        }
        eyebrow="Review Queue"
        summary={focusedEmployeeId
          ? `Reviewing ${review?.rows.find(row => row.employeeId === focusedEmployeeId)?.employeeName ?? review?.pendingCorrections.find(item => item.employeeId === focusedEmployeeId)?.employeeName ?? 'one employee'} · ${periodLabel({ fromDate, throughDate })}. Use Show all employees to clear this filter.`
          : 'Find and fix the records that can block payroll: missing punches, unscheduled time, bad punch order, and pending correction requests.'}
        title={pageTitle}
      />

      <TimeReviewQueueNavigation canAccessDailyReview={dailyReviewRouteAllowed && !training} canAccessExceptions period={validPeriod ? { fromDate, throughDate } : undefined} />
      {trainingAllowed && <section className="time-card" aria-label="Account scope">
        <label className="time-workflow-confirm">
          <input type="checkbox" checked={training} disabled={decisionMutation.isPending || resolutionMutation.isPending}
            onChange={() => updateScope({ scope: training ? null : 'training', employee: null })} />
          <span>Review test accounts</span>
        </label>
        <p>{training ? 'Test accounts only. Decisions affect test records, never official payroll.' : 'Employee review excludes test accounts.'}</p>
        {training && validPeriod && sessionQuery.data?.permissions?.includes('time.adjustments.review') &&
          <Link className="time-button time-button--secondary" to={reviewPath('/time/operations?scope=training', { fromDate, throughDate })}>Review test requests and missing shifts</Link>}
      </section>}
      {receipt ? <p className="inline-success" role="status">{receipt}</p> : null}
      {selection && !selectedExceptionRow && !resolutionMutation.isPending ? <p role="status">The time record changed. Reopen the latest blocker if it still needs attention.</p> : null}

      {rulesQuery.isError ? (
        <TimeAlertCard icon={AlertTriangle} title="Payroll rules could not be loaded" tone="warning">
          <p>{rulesQuery.error.message}</p>
        </TimeAlertCard>
      ) : null}
      {decisionMutation.isError ? (
        <TimeAlertCard icon={AlertTriangle} title="Correction decision could not be saved" tone="danger">
          <p>{decisionMutation.error.message}</p>
        </TimeAlertCard>
      ) : null}
      {resolutionMutation.isError && !selectedExceptionRow ? (
        <TimeAlertCard icon={AlertTriangle} title="Exception decision could not be saved" tone="danger">
          <p>{resolutionMutation.error.message}</p>
        </TimeAlertCard>
      ) : null}

      <section className="time-card time-team-controls" aria-label="Exception date range and filters">
        <TimeSectionHeader
          eyebrow="Payroll range"
          summary={validPeriod ? `Current view: ${periodLabel({ fromDate, throughDate })}` : 'Choose a valid date range of up to 46 days.'}
          title="Exception review range"
        />
        <div className="time-team-controls__grid time-team-controls__grid--review">
          <label className="time-team-search">
            <span>Find record</span>
            <span className="time-team-search__field"><Search aria-hidden="true" size={18} /><input onChange={(event) => setSearchQuery(event.target.value)} placeholder="Employee, date, location, or issue" type="search" value={searchQuery} /></span>
          </label>
          <label><span>From</span><input max={throughDate} onChange={(event) => setPeriod({ fromDate: event.target.value, throughDate })} type="date" value={fromDate} /></label>
          <label><span>Through</span><input min={fromDate} onChange={(event) => setPeriod({ fromDate, throughDate: event.target.value })} type="date" value={throughDate} /></label>
          <label>
            <span>Show</span>
            <select onChange={(event) => updateScope({ show: event.target.value === 'all' ? null : event.target.value })} value={filter}>
              <option value="all">All exceptions</option>
              <option value="missing_punches">Missing punches</option>
              <option value="unscheduled">Unscheduled</option>
              <option value="missing_clock_in">Missing clock-in</option>
              <option value="missing_clock_out">Missing clock-out</option>
              <option value="invalid_sequence">Invalid sequence</option>
              <option value="zero_paid_minutes">Zero paid time</option>
              <option value="multiple_work_segments">Multiple work segments</option>
              <option value="pending_correction">Pending correction</option>
              <option value="payroll_assignment_unresolved">Payroll week unresolved</option>
            </select>
          </label>
          <label>
            <span>Sort</span>
            <select onChange={(event) => setSortOrder(event.target.value as ExceptionSort)} value={sortOrder}>
              <option value="priority">Highest priority</option>
              <option value="date">Newest workday</option>
              <option value="employee">Employee name</option>
            </select>
          </label>
          <label>
            <span>Rows</span>
            <select onChange={(event) => setPageSize(Number(event.target.value))} value={pageSize}>
              <option value={10}>10 per page</option>
              <option value={25}>25 per page</option>
              <option value={50}>50 per page</option>
            </select>
          </label>
        </div>
        <div className="payroll-period-controls__actions">
          <TimeButton aria-pressed={fromDate === completedPeriod.fromDate && throughDate === completedPeriod.throughDate} onClick={() => setPeriod(completedPeriod)} variant={fromDate === completedPeriod.fromDate && throughDate === completedPeriod.throughDate ? 'primary' : 'secondary'}>Last completed pay period</TimeButton>
          <TimeButton aria-pressed={fromDate === activePeriod.fromDate && throughDate === activePeriod.throughDate} onClick={() => setPeriod(activePeriod)} variant={fromDate === activePeriod.fromDate && throughDate === activePeriod.throughDate ? 'primary' : 'secondary'}>Current open period</TimeButton>
          <TimeButton onClick={() => setPeriod(previousPeriod)} variant="secondary">Previous period</TimeButton>
          {focusedEmployeeId ? <TimeButton onClick={() => updateScope({ employee: null })}>Show all employees</TimeButton> : null}
        </div>
      </section>

      {review && <section className="time-command-grid time-command-grid--exception-summary" aria-label="Exception summary">
        <TimeMetricCard detail="Worked rows currently blocking payroll readiness." icon={AlertTriangle} label="Blocked Rows" tone={totalExceptions > 0 ? 'danger' : 'good'} value={totalExceptions} />
        <TimeMetricCard detail="Employee correction requests waiting for action." icon={FileClock} label="Pending Requests" tone={totalPending > 0 ? 'warning' : 'good'} value={totalPending} />
        <TimeMetricCard detail="Unscheduled rows need Site/Post correction or a manual label." icon={ShieldAlert} label="Unscheduled" tone={countException(focusedRows, 'unscheduled') > 0 ? 'warning' : 'good'} value={countException(focusedRows, 'unscheduled')} />
        <TimeMetricCard detail="Paid hours across worked-time rows in this range." icon={CheckCircle2} label="Paid Hours" value={`${payrollHours(focusedPaidMinutes)} hr`} />
      </section>}

      <section className="time-card time-exception-reference" aria-label="Exception meanings">
        <TimeSectionHeader
          eyebrow="What to fix"
          summary="Each exception tells you what kind of payroll cleanup is needed."
          title="Exception guide"
        />
        <div className="time-exception-guide">
          {Object.entries(exceptionCopy).map(([code, copy]) => (
            <article className={filter === code ? 'time-exception-guide__item time-exception-guide__item--selected' : 'time-exception-guide__item'} key={code}>
              <strong>{copy.label}</strong>
              <span>{copy.help}</span>
            </article>
          ))}
        </div>
      </section>

      <section className="time-card time-team-panel" aria-labelledby="exception-list-title">
        <TimeSectionHeader
          eyebrow="Payroll blockers"
          summary="Open a blocker to review its punches, worked segments, unpaid gaps, and the rule that needs a decision."
          title="Rows needing review"
        />
        {!validPeriod ? <p role="alert">Choose a valid date range of up to 46 days.</p> : reviewQuery.isPending ? (
          <DataStatePanel icon={Timer} title="Loading exceptions">
            <p>Checking payroll rows and correction requests.</p>
          </DataStatePanel>
        ) : reviewQuery.isError ? (
          <DataStatePanel icon={ShieldAlert} title="Exception review unavailable" tone="error"><p>{timekeepingReviewErrorMessage(reviewQuery.error)}</p><TimeButton disabled={reviewQuery.isFetching} onClick={() => void reviewQuery.refetch()}>Retry</TimeButton></DataStatePanel>
        ) : unresolvedRows === 0 ? (
          <DataStatePanel icon={CheckCircle2} title="No rows match this exception view">
            <p>{totalPending ? 'Review the pending employee requests below.' : filter === 'all' ? 'No payroll blockers were found in this range.' : 'Change the filter to see other exception types.'}</p>
          </DataStatePanel>
        ) : (
          <div className="time-exception-card-list">
            {visibleExceptionRows.map((row) => (
              <article className="time-exception-card" key={`${row.employeeId}-${row.operationalDate}-${row.shiftId ?? row.locationName}-${row.firstClockIn ?? 'missing-in'}-${row.lastClockOut ?? 'missing-out'}`}>
                <div>
                  <strong>{row.employeeName}</strong>
                  <span>{formatUsDateKey(row.operationalDate)} · {rowLocation(row)}</span>
                  <small>{rowWindow(row)}</small>
                  {row.mixedWorkTypes ? <small>Needs classification review</small> : row.workType === 'training' ? <small>Paid training</small> : null}
                  <div className="time-exception-card__badges">
                    {row.mixedPayrollCategories ? <TimeStatusBadge tone="warning">Mixed payroll categories</TimeStatusBadge> : null}
                    {row.exceptionCodes.map((code) => (
                      <TimeStatusBadge key={code} tone={code === 'invalid_sequence' ? 'danger' : 'warning'}>
                        {code === 'invalid_sequence' ? punchConflictLabel(row) : exceptionCopy[code].label}
                      </TimeStatusBadge>
                    ))}
                  </div>
                  {row.payrollNotes.length > 0 ? <p>{row.payrollNotes.join(' ')}</p> : null}
                </div>
                {manageAllowed || resolveAllowed ? (
                  <TimeButton onClick={() => focusRow(row)} variant="secondary">Review blocker</TimeButton>
                ) : (
                  <span>View only</span>
                )}
              </article>
            ))}
          </div>
        )}
        {exceptionRows.length > pageSize ? (
          <div className="payroll-pagination" aria-label="Time exception pages">
            <span>Showing {(safePage - 1) * pageSize + 1}-{Math.min(safePage * pageSize, exceptionRows.length)} of {exceptionRows.length}</span>
            <div>
              <TimeButton disabled={safePage === 1} onClick={() => setPage((current) => Math.max(1, current - 1))} variant="secondary">Previous</TimeButton>
              <span>Page {safePage} of {pageCount}</span>
              <TimeButton disabled={safePage === pageCount} onClick={() => setPage((current) => Math.min(pageCount, current + 1))} variant="secondary">Next</TimeButton>
            </div>
          </div>
        ) : null}
      </section>

      {manageAllowed && review && focusedPendingCorrections.length > 0 ? (
        <section className="time-card time-team-panel" aria-labelledby="pending-correction-review-title">
          <TimeSectionHeader
            eyebrow="Employee requests"
            summary={training ? 'These corrections apply to test accounts only.' : 'Approve or decline employee-submitted correction requests before payroll can be locked.'}
            title="Pending correction requests"
          />
          <div className="time-exception-card-list time-exception-card-list--pending">
            {visiblePendingCorrections.map((correction) => (
              <PendingCorrectionCard
                correction={correction}
                disabled={decisionMutation.isPending}
                key={correction.id}
                note={decisionNotes[correction.id] ?? ''}
                onDecision={(approved, note) => decisionMutation.mutate({ approved, correctionId: correction.id, note })}
                onNoteChange={(value) => setDecisionNotes((current) => ({ ...current, [correction.id]: value }))}
              />
            ))}
          </div>
          {matchedPendingCorrections.length > pageSize ? (
            <div className="payroll-pagination" aria-label="Pending correction pages">
              <span>Showing {(safePendingPage - 1) * pageSize + 1}-{Math.min(safePendingPage * pageSize, matchedPendingCorrections.length)} of {matchedPendingCorrections.length}</span>
              <div>
                <TimeButton disabled={safePendingPage === 1} onClick={() => setPendingPage((current) => Math.max(1, current - 1))} variant="secondary">Previous</TimeButton>
                <span>Page {safePendingPage} of {pendingPageCount}</span>
                <TimeButton disabled={safePendingPage === pendingPageCount} onClick={() => setPendingPage((current) => Math.min(pendingPageCount, current + 1))} variant="secondary">Next</TimeButton>
              </div>
            </div>
          ) : null}
        </section>
      ) : null}

      {review && (
        focusedRows.some((row) => row.reviewStatus === 'corrected' || row.reviewStatus === 'approved_exception' || row.reviewStatus === 'dismissed_false_positive')
        || history.length > 0
      ) ? (
        <section className="time-card time-team-panel" aria-labelledby="resolved-exception-title">
          <TimeSectionHeader
            eyebrow="Audit history"
            summary="Resolved findings stay visible without changing or deleting the original punches."
            title="Resolved this period"
          />
          <div className="time-exception-card-list">
            {focusedRows
              .filter((row) => row.reviewStatus === 'corrected' || row.reviewStatus === 'approved_exception' || row.reviewStatus === 'dismissed_false_positive')
              .map((row) => (
                <article className="time-exception-card time-exception-card--resolved" key={`resolved-${row.employeeId}-${row.operationalDate}-${row.shiftId ?? row.locationName}`}>
                  <div>
                    <TimeStatusBadge tone="good">
                      {row.reviewStatus === 'corrected' ? 'Corrected timekeeping error' : row.reviewStatus === 'approved_exception' ? 'Approved valid exception' : 'Dismissed false positive'}
                    </TimeStatusBadge>
                    <strong>{row.employeeName}</strong>
                    <span>{formatUsDateKey(row.operationalDate)} · {rowLocation(row)}</span>
                    {row.mixedWorkTypes ? <small>Needs classification review</small> : row.workType === 'training' ? <small>Paid training</small> : null}
                    <small>{payrollHours(row.paidMinutes)} paid hr · {payrollHours(row.unpaidGapMinutes)} unpaid-gap hr</small>
                  </div>
                </article>
              ))}
            {history.map((resolution) => (
              <article className="time-exception-card time-exception-card--history" key={resolution.id}>
                <div>
                  <TimeStatusBadge tone={resolution.action === 'reopened' ? 'warning' : 'good'}>{resolutionActionCopy[resolution.action]}</TimeStatusBadge>
                  <strong>{exceptionCopy[resolution.exceptionCode].label}</strong>
                  <span>{formatUsDateKey(resolution.operationalDate)} · {resolution.resolvedByName ?? 'Authorized administrator'}</span>
                  <p>{resolution.reason}</p>
                </div>
              </article>
            ))}
          </div>
        </section>
      ) : null}

      {manageAllowed || resolveAllowed ? (
        selectedExceptionRow ? (
          <ModalDialog
            className="modal-dialog--wide modal-dialog--time-maintenance"
            description={`${selectedExceptionRow.employeeName} · ${formatUsDateKey(selectedExceptionRow.operationalDate)} · ${rowLocation(selectedExceptionRow)}`}
            busy={resolutionMutation.isPending}
            busyLabel="Recording the audited exception decision..."
            onClose={closeExceptionModal}
            title={correctionMode ? 'Correct payroll exception' : 'Review payroll exception'}
          >
            {correctionMode && manageAllowed ? <div className="time-maintenance-modal-body">
              <TimeMaintenanceWorkbench
                defaultDate={selectedExceptionRow.operationalDate}
                defaultPeriod={{ fromDate: selectedExceptionRow.operationalDate, throughDate: selectedExceptionRow.operationalDate }}
                focusRequest={focusRequest}
                initialEmployeeId={selectedExceptionRow.employeeId}
                lockEmployeeFilter
                onClose={closeExceptionModal}
                onSaved={(message) => { closeExceptionModal(); setReceipt(message) }}
                headingEyebrow="Exception correction"
                headingSummary="Check the employee’s punches and shift links first. If a punch already exists, correct it instead of adding a duplicate."
                headingTitle="Fix punch records"
              />
            </div> : (
              <div className="time-exception-review">
                <div className="time-exception-review__summary">
                  <article>
                    <span>Scheduled shift</span>
                    <strong>{selectedExceptionRow.scheduledStartsAt && selectedExceptionRow.scheduledEndsAt
                      ? `${formatOperationalDateTime(selectedExceptionRow.scheduledStartsAt, { timeZone: selectedExceptionRow.timeZone })} - ${formatOperationalDateTime(selectedExceptionRow.scheduledEndsAt, { timeZone: selectedExceptionRow.timeZone })}`
                      : 'No linked schedule block'}</strong>
                  </article>
                  <article><span>Paid in this range</span><strong>{payrollHours(selectedExceptionRow.paidMinutes)} hr</strong></article>
                  {selectedOccurrence && selectedOccurrence.paidMinutes !== selectedExceptionRow.paidMinutes ?
                    <article><span>Full shift paid time</span><strong>{payrollHours(selectedOccurrence.paidMinutes)} hr</strong></article> : null}
                  <article><span>Unpaid gaps · full shift</span><strong>{payrollHours(selectedOccurrence?.unpaidGapMinutes ?? 0)} hr</strong></article>
                  <article><span>Time category</span><strong>{selectedExceptionRow.mixedWorkTypes ? 'Needs classification review' : selectedExceptionRow.workType === 'training' ? 'Paid training' : 'Worked time'}</strong></article>
                  <article><span>Review state</span><strong>{selectedExceptionRow.reviewStatus.replaceAll('_', ' ')}</strong></article>
                </div>

                <section className="time-exception-review__section">
                  <h3>Punch timeline</h3>
                  {hasPunchConflict(selectedExceptionRow) ? (
                    <TimeAlertCard icon={ShieldAlert} title={punchConflictLabel(selectedExceptionRow)} tone="danger">
                      <p>Payroll blocked. {punchConflictGuidance}</p>
                    </TimeAlertCard>
                  ) : null}
                  <div className="time-exception-timeline">
                    {selectedExceptionRow.eventTimeline.map((event) => (
                      <article key={event.id}>
                        <TimeStatusBadge tone={event.kind === 'clock_in' || event.kind === 'break_end' ? 'good' : 'neutral'}>{event.kind.replaceAll('_', ' ')}</TimeStatusBadge>
                        <strong>{formatReviewPunch(event.effectiveAt, selectedExceptionRow.timeZone)}</strong>
                      </article>
                    ))}
                  </div>
                </section>

                <section className="time-exception-review__section">
                  <h3>Calculated work segments</h3>
                  {!segmentsAgree ?
                    <p role="alert">Segment times do not match the shift total. Verify dates, shift links and duplicate punches before relying on these hours.</p> : null}
                  <div className="time-exception-segments">
                    {selectedExceptionRow.workedSegments.map((segment) => (
                      <article key={segment.segmentNumber}>
                        <strong>Segment {segment.segmentNumber}</strong>
                        <span>{formatOperationalDateTime(segment.startsAt, { timeZone: selectedExceptionRow.timeZone })} - {segment.endsAt ? formatOperationalDateTime(segment.endsAt, { timeZone: selectedExceptionRow.timeZone }) : 'Open'}</span>
                        {segmentsAgree ? <small>{payrollHours(segment.paidMinutes)} paid hr{segment.breakMinutes > 0 ? ` · ${payrollHours(segment.breakMinutes)} unpaid break hr` : ''}</small> : null}
                      </article>
                    ))}
                    {selectedExceptionRow.unpaidGaps.map((gap) => (
                      <article className="time-exception-segments__gap" key={`${gap.startsAt}-${gap.endsAt}`}>
                        <strong>Unpaid gap</strong>
                        <span>{formatOperationalDateTime(gap.startsAt, { timeZone: selectedExceptionRow.timeZone })} - {formatOperationalDateTime(gap.endsAt, { timeZone: selectedExceptionRow.timeZone })}</span>
                        <small>{payrollHours(gap.minutes)} unpaid hr</small>
                      </article>
                    ))}
                  </div>
                </section>

                <section className="time-exception-review__section">
                  <h3>Rules requiring review</h3>
                  <div className="time-exception-rule-list">
                    {selectedExceptionRow.exceptionDetails.filter((detail) => detail.status === 'unresolved').map((detail) => (
                      <article className={detail.policy === 'hard' ? 'time-exception-rule time-exception-rule--hard' : 'time-exception-rule'} key={`${detail.code}-${detail.fingerprint}`}>
                        <div>
                          <TimeStatusBadge tone={detail.policy === 'hard' ? 'danger' : 'warning'}>{detail.policy === 'hard' ? 'Hard blocker' : 'Human review allowed'}</TimeStatusBadge>
                          <strong>{exceptionCopy[detail.code].label}</strong>
                          <p>{exceptionCopy[detail.code].help}</p>
                          {detail.reason ? <small>Last decision note: {detail.reason}</small> : null}
                        </div>
                        {detail.policy === 'reviewable' && !hasPunchConflict(selectedExceptionRow) && resolveAllowed && !pendingResolution ? (
                          <div className="time-exception-rule__actions">
                            <TimeButton onClick={() => setPendingResolution({ action: 'dismissed_false_positive', detail })} variant="secondary">Dismiss false positive</TimeButton>
                            <TimeButton onClick={() => setPendingResolution({ action: 'approved_exception', detail })} variant="primary">Approve valid exception</TimeButton>
                          </div>
                        ) : null}
                      </article>
                    ))}
                  </div>
                </section>

                {pendingResolution ? (
                  <section className="time-exception-decision" aria-live="polite">
                    <h3>Confirm: {resolutionActionCopy[pendingResolution.action]} · {exceptionCopy[pendingResolution.detail.code].label}</h3>
                    <p>This applies only to this exact set of punches. Any later punch change requires a new review.</p>
                    <label>
                      <span>Required reason</span>
                      <textarea autoFocus maxLength={1000} minLength={8} onChange={(event) => setResolutionReason(event.target.value)} placeholder="Explain what happened and why this record is valid or why the finding is incorrect." rows={4} value={resolutionReason} />
                    </label>
                    {resolutionMutation.isError ? <p className="inline-alert" role="alert">{resolutionMutation.error.message}</p> : null}
                    <div className="time-exception-decision__actions">
                      <TimeButton onClick={() => { setPendingResolution(null); setResolutionReason('') }} variant="secondary">Cancel</TimeButton>
                      <TimeButton disabled={resolutionReason.trim().length < 8} loading={resolutionMutation.isPending} onClick={() => resolutionMutation.mutate({ action: pendingResolution.action, detail: pendingResolution.detail, reason: resolutionReason.trim(), row: selectedExceptionRow })} variant="primary">Confirm audited decision</TimeButton>
                    </div>
                  </section>
                ) : null}

                <div className="time-exception-review__footer">
                  <TimeButton onClick={closeExceptionModal} variant="secondary">Leave unresolved</TimeButton>
                  {manageAllowed && !pendingResolution ? <TimeButton onClick={() => setCorrectionMode(true)} variant="secondary">Fix blocker</TimeButton> : null}
                </div>
              </div>
            )}
          </ModalDialog>
        ) : null
      ) : null}
    </main>
  )
}
