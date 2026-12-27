import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { addDays, format, subDays } from 'date-fns'
import {
  AlertTriangle,
  CalendarDays,
  CheckCircle2,
  CircleAlert,
  Clock3,
  FileClock,
  History,
  ShieldAlert,
  Timer,
} from 'lucide-react'
import './personal-hours.css'
import { DataStatePanel } from '../components/DataStatePanel'
import { ModalDialog } from '../components/ModalDialog'
import { getSessionContext } from '../data/auth'
import {
  formatTimeOperationsPostLabel,
  getMissingTimeRequestWorkspace,
  possibleZonedLocalDateTimeInstants,
  submitMissingTimeRequest,
  zonedLocalDateTimeToUtc,
  type MissingTimeRequestWorkspace,
  type TimeAdjustmentRequest,
} from '../data/timeOperations'
import {
  getOwnTimekeepingReview,
  getPayrollPeriodContext,
  getTimekeepingDashboard,
  payrollHours,
  requestTimeEventCorrection,
  type PendingCorrection,
  type TimeEventKind,
  type TimekeepingDashboard,
  type TimekeepingEvent,
  type TimekeepingReviewRow,
} from '../data/timekeeping'
import { isSupabaseConfigured } from '../lib/supabase'
import {
  bindViewDateSelectionOwner,
  readViewDateSelection,
  saveViewDateSelection,
  validViewDateKey,
  type MyTimeDateSelection,
} from '../lib/sessionViewDateSelection'
import { dateKeyInTimeZone, formatDualTimeRange, formatOperationalDateTime } from '../lib/time'
import { continentalUsTimeZoneLabel } from '../lib/usTimeZones'
import { AttendanceReportModal, AttendanceReportSuccess } from './AttendanceReport'
import { canViewOwnTime } from './timePermissions'
import { isActiveInProgressTimeRow } from './timePayroll'
import { hasPunchConflict } from './payrollEvidence'
import { exceptionCopy } from './exceptionCopy'
import { payrollWeekStartForDate } from './payrollBoundary'
import {
  hasSplitPayrollAllocation,
  payrollAllocatedPaidMinutes,
  payrollAllocatedPaidMinutesForWeek,
  payrollAllocationRemainderMinutes,
  payrollOccurrenceMinutes,
} from './payrollAllocations'
import { currentPayrollPeriod, formatUsDateKey, payrollPeriodFromBoundary } from './timeRules'
import { useAttendanceReport } from './useAttendanceReport'
import { ZonedTimeOccurrenceChoice } from './ZonedDateTimeField'
import {
  TimeAlertCard,
  TimeButton,
  TimeEmptyState,
  TimeMetricCard,
  TimePageHeader,
  TimeSectionHeader,
  TimeStatusBadge,
} from './TimeKit'

type TimeCorrectionMode = 'change_time' | 'void' | 'review_note'

const eventLabels: Record<TimeEventKind, string> = {
  break_end: 'Break ended',
  break_start: 'Break started',
  clock_in: 'Clocked in',
  clock_out: 'Clocked out',
}

const isPendingMissingTime = (request: TimeAdjustmentRequest) =>
  request.status === 'submitted' || request.status === 'under_review'

type RequestPeriod = { fromDate: string, throughDate: string }

function inRequestPeriod(request: TimeAdjustmentRequest, period: RequestPeriod) {
  const day = request.employeeWorkDate ?? request.workDate
  return day >= period.fromDate && day <= period.throughDate
}

// Match Sygilant's personal timecard badges. A resumed shift can contain
// earlier closed segments. Apply the existing open-shift guard to the latest.
function personalShiftStatus(row: TimekeepingReviewRow, now: Date) {
  if (row.rowKind !== 'time_event') return row.payrollReady ? 'ready' : 'flagged'
  const last = row.eventTimeline?.at(-1)
  const resumed = row.firstClockIn && row.lastClockOut && last && last.kind !== 'clock_out'
    && Date.parse(last.effectiveAt) > Date.parse(row.lastClockOut)
  const current = resumed ? {
    ...row,
    firstClockIn: row.eventTimeline.filter(item => item.kind === 'clock_in').at(-1)?.effectiveAt ?? row.firstClockIn,
    lastClockOut: null,
    exceptionCodes: row.exceptionCodes.filter(code => code !== 'multiple_work_segments'),
  } : row
  if (isActiveInProgressTimeRow(current, now)) return 'active'
  return !row.payrollReady || hasPunchConflict(row) || !row.firstClockIn || !row.lastClockOut || resumed ? 'flagged' : 'ready'
}

function PeriodCount({ label, count, detail, query }: {
  label: string
  count: number
  detail: string
  query: { isError: boolean; isPending: boolean }
}) {
  return <TimeMetricCard
    detail={query.isError ? 'Retry in Correction Status below.' : detail}
    icon={AlertTriangle}
    label={label}
    tone={query.isError ? 'warning' : query.isPending ? 'neutral' : count ? 'warning' : 'good'}
    value={query.isError ? 'Unavailable' : query.isPending ? 'Loading…' : count}
  />
}

function pendingDetail(requests: { id: string }[], basis: string) {
  return requests.length ? basis + ' Pending: ' + requests.map(item => 'Request #' + item.id.slice(0, 8)).join(' · ') : basis
}

export function MyTimePage() {
  const queryClient = useQueryClient()
  const [searchParams, setSearchParams] = useSearchParams()
  const [correctionEvent, setCorrectionEvent] = useState<TimekeepingEvent | null>(null)
  const [missingTimeRequestOpen, setMissingTimeRequestOpen] = useState(false)
  const requestedFromDate = searchParams.get('from')
  const requestedThroughDate = searchParams.get('through')
  const requestedRange = useMemo(() => validViewDateKey(requestedFromDate)
    && validViewDateKey(requestedThroughDate)
    && requestedFromDate <= requestedThroughDate
    ? { fromDate: requestedFromDate, throughDate: requestedThroughDate }
    : null, [requestedFromDate, requestedThroughDate])
  const [selectedRange, setSelectedRange] = useState<MyTimeDateSelection | null>(requestedRange)
  const [selectionOwnerId, setSelectionOwnerId] = useState<string | null>(null)
  const sessionQuery = useQuery({
    queryFn: getSessionContext,
    queryKey: ['session-context'],
    enabled: isSupabaseConfigured,
  })
  const ownTimeAllowed = canViewOwnTime(sessionQuery.data)
  const dashboardQuery = useQuery({
    queryFn: () => getTimekeepingDashboard(),
    queryKey: ['my-time-dashboard', sessionQuery.data?.employeeId],
    enabled: isSupabaseConfigured && sessionQuery.isSuccess && ownTimeAllowed,
    refetchInterval: 15_000,
  })

  const dashboard = dashboardQuery.data
  const attendanceReport = useAttendanceReport(dashboard?.operationalDate)
  const periodQuery = useQuery({
    enabled: isSupabaseConfigured && sessionQuery.isSuccess && ownTimeAllowed,
    queryFn: getPayrollPeriodContext,
    queryKey: ['my-time-payroll-period', sessionQuery.data?.employeeId],
  })
  const payrollPeriod = useMemo(() => periodQuery.data
    ? payrollPeriodFromBoundary(periodQuery.data)
    : currentPayrollPeriod(dashboard?.serverTimestamp ? new Date(dashboard.serverTimestamp) : undefined), [dashboard?.serverTimestamp, periodQuery.data])
  const availablePeriods = useMemo(
    () => periodQuery.data?.availablePeriods.length
      ? periodQuery.data.availablePeriods
      : [{ offset: 0, ...payrollPeriod }],
    [payrollPeriod, periodQuery.data?.availablePeriods],
  )
  const selectedPeriod = availablePeriods.find((period) => (
    period.fromDate === selectedRange?.fromDate && period.throughDate === selectedRange.throughDate
  )) ?? availablePeriods[0]
  const activeSelectionOwnerId = sessionQuery.data?.employeeId ?? null
  const selectionReady = Boolean(
    activeSelectionOwnerId
    && selectionOwnerId === activeSelectionOwnerId
    && selectedRange
    && selectedPeriod.fromDate === selectedRange.fromDate
    && selectedPeriod.throughDate === selectedRange.throughDate,
  )
  const missingTimeHistoryFromDate = format(
    subDays(new Date(`${payrollPeriod.throughDate}T12:00:00`), 365),
    'yyyy-MM-dd',
  )
  const reviewQuery = useQuery({
    enabled: isSupabaseConfigured && ownTimeAllowed && Boolean(dashboard?.employee.id) && periodQuery.isSuccess && selectionReady,
    queryFn: () => getOwnTimekeepingReview({
      employeeId: dashboard?.employee.id ?? '',
      fromDate: selectedPeriod.fromDate,
      throughDate: selectedPeriod.throughDate,
    }),
    queryKey: ['my-time-review', dashboard?.employee.id, selectedPeriod.fromDate, selectedPeriod.throughDate],
  })
  const currentReviewQuery = useQuery({
    enabled: isSupabaseConfigured && ownTimeAllowed && Boolean(dashboard?.employee.id) && periodQuery.isSuccess,
    queryFn: () => getOwnTimekeepingReview({ employeeId: dashboard?.employee.id ?? '', fromDate: payrollPeriod.fromDate, throughDate: payrollPeriod.throughDate }),
    queryKey: ['my-time-review', dashboard?.employee.id, payrollPeriod.fromDate, payrollPeriod.throughDate],
  })
  const missingTimeWorkspaceQuery = useQuery({
    enabled: isSupabaseConfigured && ownTimeAllowed && periodQuery.isSuccess,
    queryFn: () => getMissingTimeRequestWorkspace(missingTimeHistoryFromDate, payrollPeriod.throughDate, 'self'),
    queryKey: ['my-missing-time-workspace', activeSelectionOwnerId, missingTimeHistoryFromDate, payrollPeriod.throughDate],
  })

  useEffect(() => {
    if (!activeSelectionOwnerId || !periodQuery.isSuccess || availablePeriods.length === 0) return
    const ownerChanged = selectionOwnerId !== null && selectionOwnerId !== activeSelectionOwnerId
    bindViewDateSelectionOwner(activeSelectionOwnerId)
    const storedRange = ownerChanged ? null : readViewDateSelection(activeSelectionOwnerId, 'my-time')
    const candidate = ownerChanged ? null : requestedRange ?? storedRange
    const resolved = availablePeriods.find((period) => (
      period.fromDate === candidate?.fromDate && period.throughDate === candidate.throughDate
    )) ?? availablePeriods[0]
    const nextRange = { fromDate: resolved.fromDate, throughDate: resolved.throughDate }

    setSelectedRange((current) => current?.fromDate === nextRange.fromDate && current.throughDate === nextRange.throughDate
      ? current
      : nextRange)
    setSelectionOwnerId(activeSelectionOwnerId)
    saveViewDateSelection(activeSelectionOwnerId, 'my-time', nextRange)

    const requestTime = searchParams.get('request') === 'missing-time'
    if (requestTime || requestedFromDate !== nextRange.fromDate || requestedThroughDate !== nextRange.throughDate) {
      const nextParams = new URLSearchParams(searchParams)
      if (requestTime) {
        nextParams.delete('request')
        if (!ownerChanged) setMissingTimeRequestOpen(true)
      }
      nextParams.set('from', nextRange.fromDate)
      nextParams.set('through', nextRange.throughDate)
      setSearchParams(nextParams, { replace: true })
    }
  }, [
    activeSelectionOwnerId,
    availablePeriods,
    periodQuery.isSuccess,
    requestedRange,
    requestedFromDate,
    requestedThroughDate,
    searchParams,
    selectionOwnerId,
    setSearchParams,
  ])

  function selectPayPeriod(offset: number) {
    const period = availablePeriods.find((candidate) => candidate.offset === offset) ?? availablePeriods[0]
    if (!activeSelectionOwnerId || !period) return
    const nextRange = { fromDate: period.fromDate, throughDate: period.throughDate }
    setSelectedRange(nextRange)
    setSelectionOwnerId(activeSelectionOwnerId)
    saveViewDateSelection(activeSelectionOwnerId, 'my-time', nextRange)
    const nextParams = new URLSearchParams(searchParams)
    nextParams.set('from', nextRange.fromDate)
    nextParams.set('through', nextRange.throughDate)
    setSearchParams(nextParams, { replace: true })
  }

  const reviewPeriod = reviewQuery.data
    ? { fromDate: reviewQuery.data.fromDate, throughDate: reviewQuery.data.throughDate }
    : selectedPeriod
  const rows = useMemo(() => reviewQuery.data?.rows ?? [], [reviewQuery.data?.rows])
  const currentRows = useMemo(() => currentReviewQuery.data?.rows ?? [], [currentReviewQuery.data?.rows])
  const todayRows = useMemo(
    () => dashboard ? currentRows.filter((row) => row.operationalDate === dashboard.operationalDate) : [],
    [dashboard, currentRows],
  )
  const correctionMutation = useMutation({
    mutationFn: (input: { timeEventId: string; replacementTime: string | null; voided: boolean; reason: string }) => requestTimeEventCorrection(input),
    onSuccess: async () => {
      setCorrectionEvent(null)
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['my-time-dashboard'] }),
        queryClient.invalidateQueries({ queryKey: ['my-time-review'] }),
        queryClient.invalidateQueries({ queryKey: ['time-command-review'] }),
        queryClient.invalidateQueries({ queryKey: ['time-exceptions-review'] }),
      ])
    },
  })
  const missingTimeMutation = useMutation({
    mutationFn: submitMissingTimeRequest,
    onSuccess: async () => {
      setMissingTimeRequestOpen(false)
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['my-missing-time-workspace'] }),
        queryClient.invalidateQueries({ queryKey: ['time-operations-workspace'] }),
        queryClient.invalidateQueries({ queryKey: ['missing-time-request-workspace'] }),
      ])
    },
  })

  const selfMissing = useMemo(() => (missingTimeWorkspaceQuery.data?.requests ?? [])
    .filter((request) => request.employeeId === dashboard?.employee.id), [dashboard?.employee.id, missingTimeWorkspaceQuery.data?.requests])
  const correctionsUnavailable = reviewQuery.isError || missingTimeWorkspaceQuery.isError
  const correctionsLoading = reviewQuery.isPending || missingTimeWorkspaceQuery.isPending
  const pendingPunches = reviewQuery.data?.pendingCorrections ?? []
  const periodMissing = selfMissing.filter(request => isPendingMissingTime(request) && inRequestPeriod(request, selectedPeriod))
  const reviewNow = new Date(reviewQuery.data?.serverTimestamp ?? dashboard?.serverTimestamp ?? '')
  const flagged = rows.filter(row => row.rowKind === 'time_event' && personalShiftStatus(row, reviewNow) === 'flagged').length
  const totals = useMemo(() => {
    const payrollToday = periodQuery.data
      ? dateKeyInTimeZone(new Date(periodQuery.data.serverTimestamp), periodQuery.data.timeZone)
      : null
    const activeWeek = payrollToday ? payrollWeekStartForDate(payrollToday, periodQuery.data?.weekStartsOn) : null
    return {
      payPeriod: payrollAllocatedPaidMinutes(rows, selectedPeriod),
      overtime: rows.reduce((sum, row) => sum + row.overtimeMinutes, 0),
      today: sumOccurrencePaidMinutes(todayRows),
      week: activeWeek ? payrollAllocatedPaidMinutesForWeek(currentRows, activeWeek) : 0,
    }
  }, [rows, selectedPeriod, todayRows, currentRows, periodQuery.data])

  if (!isSupabaseConfigured) {
    return (
      <main className="page page--sygshift-time">
        <TimePageHeader
          eyebrow="SygShift Time"
          summary="My Time is ready for the secure database connection. Existing punch history will be preserved."
          title="My Time"
        />
        <TimeEmptyState icon={ShieldAlert} title="Secure time data is not connected">
          <p>Connect Supabase before live clock status, punch history, or pay-period totals can load.</p>
        </TimeEmptyState>
      </main>
    )
  }

  if (sessionQuery.isPending || (ownTimeAllowed && (dashboardQuery.isPending || periodQuery.isPending || !selectionReady))) {
    return (
      <main className="page page--sygshift-time">
        <DataStatePanel icon={Timer} title="Loading My Time">
          <p>Loading your clock status, assigned shifts, recent punches, and pay-period summary.</p>
        </DataStatePanel>
      </main>
    )
  }

  if (sessionQuery.isError || !ownTimeAllowed) {
    return (
      <main className="page page--sygshift-time">
        <TimePageHeader
          eyebrow="My Time"
          summary="Time & Attendance access is controlled by permissions."
          title="My Time"
        />
        <TimeEmptyState icon={ShieldAlert} title="My Time is not enabled for your account">
          <p>Ask an admin to add time.self.view or time.punch if you should be able to view or use the time clock.</p>
        </TimeEmptyState>
      </main>
    )
  }

  if (dashboardQuery.isError || periodQuery.isError || !dashboard) {
    return (
      <main className="page page--sygshift-time">
        <DataStatePanel icon={ShieldAlert} title="My Time unavailable" tone="error">
          <p>{dashboardQuery.error?.message ?? periodQuery.error?.message ?? 'Your time dashboard could not be loaded.'}</p>
        </DataStatePanel>
      </main>
    )
  }

  return (
    <main className="page page--sygshift-time">
      <TimePageHeader
        eyebrow="My Time"
        summary="Review your current or previous two pay periods, recent punches, and correction requests. Your live time clock remains available above."
        title="My Time"
      />

      {reviewQuery.isError ? (
        <TimeAlertCard icon={AlertTriangle} title="Pay-period details could not be loaded" tone="warning">
          <p>{reviewQuery.error.message} Your live clock status is unchanged. Select another period or refresh to try again.</p>
        </TimeAlertCard>
      ) : null}

      {attendanceReport.mutation.isError ? (
        <TimeAlertCard icon={CircleAlert} title="Attendance report could not be sent" tone="danger">
          <p>{attendanceReport.mutation.error.message}</p>
        </TimeAlertCard>
      ) : null}
      {correctionMutation.isError ? (
        <TimeAlertCard icon={CircleAlert} title="Correction request could not be saved" tone="danger">
          <p>{correctionMutation.error.message}</p>
        </TimeAlertCard>
      ) : null}
      {missingTimeMutation.isError ? (
        <TimeAlertCard icon={CircleAlert} title="Missing-time request could not be saved" tone="danger">
          <p>{missingTimeMutation.error.message}</p>
        </TimeAlertCard>
      ) : null}
      {attendanceReport.mutation.isSuccess ? (
        <AttendanceReportSuccess result={attendanceReport.mutation.data} />
      ) : null}
      {correctionMutation.isSuccess ? (
        <TimeAlertCard icon={CheckCircle2} title="Correction request sent" tone="good">
          <p>Request #{correctionMutation.data?.id?.slice(0, 8)} was saved for supervisor/admin review. The original punch remains unchanged until it is approved.</p>
        </TimeAlertCard>
      ) : null}
      {missingTimeMutation.isSuccess ? (
        <TimeAlertCard icon={CheckCircle2} title="Missing-time request sent" tone="good">
          <p>Request #{missingTimeMutation.data?.id?.slice(0, 8)} is pending authorized review. It will not change payroll until it is approved.</p>
        </TimeAlertCard>
      ) : null}

      <section className="my-time-dashboard-grid">
        <section className="time-card my-time-summary-card">
          <TimeSectionHeader
            eyebrow={selectedPeriod.offset === 0 ? 'Current pay period' : selectedPeriod.offset === 1 ? 'Previous pay period' : 'Two periods ago'}
            summary={`${formatUsDateKey(reviewPeriod.fromDate)} - ${formatUsDateKey(reviewPeriod.throughDate)}`}
            title="Your Hours"
          />
          <label className="my-time-period-picker">
            <span>Pay period</span>
            <select aria-label="Pay period" onChange={(event) => selectPayPeriod(Number(event.target.value))} value={selectedPeriod.offset}>
              {availablePeriods.map((period) => {
                const start = formatUsDateKey(period.fromDate)
                const end = formatUsDateKey(period.throughDate)
                const label = period.offset === 0 ? 'Current' : period.offset === 1 ? 'Previous' : 'Earlier'
                return (
                  <option key={period.offset} value={period.offset} aria-label={`${label}: ${start} – ${end}`}>
                    {label} · {start.slice(0, 5)}–{end.slice(0, 5)}
                  </option>
                )
              })}
            </select>
            <small>History is for review. Contact Timekeeping about errors; selecting a period does not change your live clock or approved payroll.</small>
          </label>
          <div className="time-command-grid my-time-summary-card__metrics" aria-busy={periodQuery.isPending || correctionsLoading}>
            <TimeMetricCard detail="Full shifts starting today." icon={Clock3} label="Today" value={currentReviewQuery.isPending ? 'Loading…' : currentReviewQuery.isError ? 'Unavailable' : `${payrollHours(totals.today)} hrs`} />
            <TimeMetricCard detail="Paid time for the current week." icon={CalendarDays} label="This Week" value={currentReviewQuery.isPending ? 'Loading…' : currentReviewQuery.isError ? 'Unavailable' : `${payrollHours(totals.week)} hrs`} />
            <TimeMetricCard
              detail={reviewQuery.isSuccess ? `${totals.payPeriod} paid minutes. Decimal hours are rounded.` + (totals.overtime ? ` Includes ${payrollHours(totals.overtime)} hrs overtime.` : '') : 'Paid time in the selected pay period.'}
              icon={FileClock} label="Selected Period"
              value={reviewQuery.isPending ? 'Loading…' : reviewQuery.isError ? 'Unavailable' : `${payrollHours(totals.payPeriod)} hrs`} />
            <PeriodCount label="Flagged shifts" count={flagged} query={reviewQuery}
              detail="Timecards needing review in the selected period. Flags are not requests." />
            <PeriodCount label="Pending punch corrections" count={pendingPunches.length} query={reviewQuery}
              detail={pendingDetail(pendingPunches, 'Selected pay period.')} />
            <PeriodCount label="Pending missing-time requests" count={periodMissing.length} query={missingTimeWorkspaceQuery}
              detail={pendingDetail(periodMissing, 'Selected period by employee work date, or recorded work date on older requests.')} />
          </div>
        </section>
        <section className="time-card my-time-self-service-card">
          <TimeSectionHeader
            eyebrow="Self-service"
            summary="Send the right request without changing the original time record."
            title="Report or correct time"
          />
          <div className="my-time-self-service-card__actions">
            <TimeButton icon={AlertTriangle} onClick={() => attendanceReport.setOpen(true)} variant="secondary">
              Report sick / call-off
            </TimeButton>
            <p>Use this if you cannot work. Dispatch is notified immediately.</p>
            <TimeButton icon={FileClock} onClick={() => setMissingTimeRequestOpen(true)} variant="secondary">
              Request missing time
            </TimeButton>
            <p>Use this when an entire worked shift is missing. An explanation is required for review.</p>
          </div>
        </section>
      </section>

      {!reviewQuery.isError ? <MyTimeRows
        employeeTimeZone={dashboard.employee.timeZone}
        loading={reviewQuery.isPending}
        onRequestCorrection={setCorrectionEvent}
        recentEvents={dashboard.recentEvents}
        rows={rows}
        reviewNow={reviewNow}
      /> : null}

      <section className="my-time-two-column">
        <RecentPunchesPanel dashboard={dashboard} onRequestCorrection={setCorrectionEvent} />
        <CorrectionPanel
          corrections={pendingPunches}
          selectedPeriod={selectedPeriod}
          historyRange={formatUsDateKey(missingTimeHistoryFromDate) + ' – ' + formatUsDateKey(payrollPeriod.throughDate)}
          employeeTimeZone={dashboard.employee.timeZone}
          employeeUsername={dashboard.employee.username}
          loading={correctionsLoading}
          onRetry={correctionsUnavailable ? () => {
            if (reviewQuery.isError) void reviewQuery.refetch()
            if (missingTimeWorkspaceQuery.isError) void missingTimeWorkspaceQuery.refetch()
          } : undefined}
          retrying={(reviewQuery.isError && reviewQuery.isFetching)
            || (missingTimeWorkspaceQuery.isError && missingTimeWorkspaceQuery.isFetching)}
          missingRequests={selfMissing}
          punchDecisions={missingTimeWorkspaceQuery.data?.punchDecisions?.filter((row) => row.employeeId === dashboard.employee.id)}
        />
      </section>

      {attendanceReport.open ? (
        <AttendanceReportModal
          {...attendanceReport.form}
          onClose={() => attendanceReport.setOpen(false)}
          shifts={dashboard.eligibleShifts}
          timeZone={dashboard.employee.timeZone}
        />
      ) : null}
      {correctionEvent ? (
        <TimeCorrectionRequestModal
          events={dashboard.recentEvents}
          employeeTimeZone={dashboard.employee.timeZone}
          event={correctionEvent}
          onClose={() => setCorrectionEvent(null)}
          onSubmit={(input) => correctionMutation.mutate(input)}
          pending={correctionMutation.isPending}
        />
      ) : null}
      {missingTimeRequestOpen ? (
        <MissingTimeRequestModal
          employeeName={dashboard.employee.displayName}
          employeeTimeZone={dashboard.employee.timeZone}
          errorMessage={missingTimeMutation.error?.message}
          onClose={() => setMissingTimeRequestOpen(false)}
          onSubmit={(input) => missingTimeMutation.mutate(input)}
          operationalDate={dateKeyInTimeZone(new Date(dashboard.serverTimestamp), dashboard.employee.timeZone)}
          pending={missingTimeMutation.isPending}
          posts={missingTimeWorkspaceQuery.data?.posts ?? []}
        />
      ) : null}
    </main>
  )
}

function RecentPunchesPanel({
  dashboard,
  onRequestCorrection,
}: {
  dashboard: TimekeepingDashboard
  onRequestCorrection: (event: TimekeepingEvent) => void
}) {
  const employeeTimeZone = dashboard.employee.timeZone
  const recentPunchDays = useMemo(
    () => groupRecentPunchesByDay(dashboard.recentEvents, employeeTimeZone),
    [dashboard.recentEvents, employeeTimeZone],
  )
  const [selectedDateKey, setSelectedDateKey] = useState<string | null>(null)
  const selectedDay = recentPunchDays.find((day) => day.dateKey === selectedDateKey) ?? recentPunchDays[0] ?? null

  return (
    <section className="time-card">
      <TimeSectionHeader
        eyebrow="Recent activity"
        summary={`Updated ${formatOperationalDateTime(dashboard.serverTimestamp, { includeTimeZoneName: true, timeZone: employeeTimeZone })}`}
        title="Recent Punches"
      />
      {recentPunchDays.length > 0 && selectedDay ? (
        <>
          <div className="recent-punch-day-tabs" role="tablist" aria-label="Recent punch days">
            {recentPunchDays.map((day) => {
              const selected = day.dateKey === selectedDay.dateKey
              return (
                <button
                  aria-selected={selected}
                  className={`recent-punch-day-tab${selected ? ' recent-punch-day-tab--active' : ''}`}
                  key={day.dateKey}
                  onClick={() => setSelectedDateKey(day.dateKey)}
                  role="tab"
                  type="button"
                >
                  <strong>{recentPunchDayLabel(day.dateKey, dashboard.operationalDate)}</strong>
                  <span>{day.events.length} {day.events.length === 1 ? 'punch' : 'punches'}</span>
                </button>
              )
            })}
          </div>
          <ul className="time-event-list time-event-list--day">
            {selectedDay.events.map((event) => (
              <li className={`time-event${event.voided ? ' time-event--voided' : ''}`} key={event.id}>
                <span><History aria-hidden="true" size={18} /></span>
                <div>
                  <strong>{eventLabels[event.kind]}</strong>
                  <small>{formatOperationalDateTime(event.effectiveAt ?? event.recordedAt, { includeTimeZoneName: true, timeZone: employeeTimeZone })}</small>
                  <small>{event.workType === 'training' ? 'Paid training' : 'Worked time'}</small>
                </div>
                {event.voided || event.pendingCorrection ? (
                  <em>{event.voided ? 'Voided' : 'Correction pending'}</em>
                ) : (
                  <button
                    className="secondary-button secondary-button--small time-event__correction-button"
                    onClick={() => onRequestCorrection(event)}
                    type="button"
                  >
                    Request correction
                  </button>
                )}
              </li>
            ))}
          </ul>
        </>
      ) : (
        <TimeEmptyState icon={History} title="No recent punches">
          <p>Your recent clock activity will appear here after time is recorded.</p>
        </TimeEmptyState>
      )}
    </section>
  )
}

type RecentPunchDay = {
  dateKey: string
  events: TimekeepingEvent[]
}

function groupRecentPunchesByDay(events: TimekeepingEvent[], timeZone: string): RecentPunchDay[] {
  const grouped = new Map<string, TimekeepingEvent[]>()

  for (const event of events) {
    const dateKey = operationalDateKey(event.effectiveAt ?? event.recordedAt, timeZone)
    const dayEvents = grouped.get(dateKey) ?? []
    dayEvents.push(event)
    grouped.set(dateKey, dayEvents)
  }

  return [...grouped.entries()]
    .map(([dateKey, dayEvents]) => ({
      dateKey,
      events: dayEvents.sort((left, right) => new Date(right.effectiveAt ?? right.recordedAt).getTime() - new Date(left.effectiveAt ?? left.recordedAt).getTime()),
    }))
    .sort((left, right) => right.dateKey.localeCompare(left.dateKey))
    .slice(0, 7)
}

function operationalDateKey(value: string, timeZone: string): string {
  const parts = new Intl.DateTimeFormat('en-US', {
    day: '2-digit',
    month: '2-digit',
    timeZone,
    year: 'numeric',
  }).formatToParts(new Date(value))
  const part = (type: Intl.DateTimeFormatPartTypes) => parts.find((item) => item.type === type)?.value ?? ''
  return `${part('year')}-${part('month')}-${part('day')}`
}

function recentPunchDayLabel(dateKey: string, operationalToday: string): string {
  if (dateKey === operationalToday) return 'Today'
  const yesterday = format(subDays(new Date(`${operationalToday}T12:00:00`), 1), 'yyyy-MM-dd')
  if (dateKey === yesterday) return 'Yesterday'
  return format(new Date(`${dateKey}T12:00:00`), 'EEE MM/dd')
}

export function CorrectionPanel({
  historyRange,
  selectedPeriod,
  corrections,
  punchDecisions = [],
  employeeTimeZone,
  employeeUsername,
  loading,
  missingRequests,
  onRetry,
  retrying,
}: {
  punchDecisions?: MissingTimeRequestWorkspace['punchDecisions']
  historyRange?: string
  selectedPeriod?: RequestPeriod
  corrections: PendingCorrection[]
  employeeTimeZone: string
  employeeUsername: string
  loading: boolean
  missingRequests: TimeAdjustmentRequest[]
  onRetry?: () => void
  retrying?: boolean
}) {
  const pendingMissingRequests = missingRequests.filter(isPendingMissingTime)
  const selectedRequests = pendingMissingRequests.filter(request => !selectedPeriod || inRequestPeriod(request, selectedPeriod))
  const otherRequests = pendingMissingRequests.filter(request => selectedPeriod && !inRequestPeriod(request, selectedPeriod))
  const hasPendingRequests = corrections.length > 0 || selectedRequests.length > 0

  function missingCard(request: TimeAdjustmentRequest) {
    return (
      <article className="my-time-correction-card" key={request.id}>
        <div className="my-time-correction-card__identity">
          <span>Employee</span>
          <div><strong>{request.employeeName}</strong><small>@{employeeUsername}</small></div>
        </div>
        <TimeStatusBadge tone="warning">{request.status === 'under_review' ? 'Under Review' : 'Pending'}</TimeStatusBadge>
        <strong>Missing worked time</strong>
        <small>Request #{request.id.slice(0, 8)}</small>
        <span>{formatUsDateKey(request.employeeWorkDate ?? request.workDate)} · {request.requestedLocation ?? 'Site/Post pending'}</span>
        <p>{request.reason}</p>
        <small>
          {request.requestedClockInAt ? formatOperationalDateTime(request.requestedClockInAt, { includeTimeZoneName: true, timeZone: request.requestedTimeZone ?? employeeTimeZone }) : 'Clock-in pending'}
          {' – '}
          {request.requestedClockOutAt ? formatOperationalDateTime(request.requestedClockOutAt, { includeTimeZoneName: true, timeZone: request.requestedTimeZone ?? employeeTimeZone }) : 'Clock-out pending'}
          {request.requestedUnpaidBreakMinutes > 0 ? ` · ${request.requestedUnpaidBreakMinutes} unpaid break min` : ''}
        </small>
      </article>
    )
  }

  return (
    <section className="time-card">
      <TimeSectionHeader
        eyebrow="Corrections"
        summary={historyRange
          ? 'Pending requests for the selected pay period appear first. Request history covers ' + historyRange + '.'
          : 'Corrections never overwrite the original punch. They remain visible until reviewed.'}
        title="Correction Status"
      />
      {onRetry ? (
        <TimeAlertCard icon={AlertTriangle} title="Correction status unavailable" tone="warning">
          <p role="alert">Some requests may be missing or out of date. Retry before submitting another request.</p>
          <TimeButton loading={retrying} onClick={onRetry}>Retry corrections</TimeButton>
        </TimeAlertCard>
      ) : null}
      {loading && !hasPendingRequests && !onRetry ? (
        <DataStatePanel icon={Timer} title="Loading corrections">
          <p>Checking your correction requests.</p>
        </DataStatePanel>
      ) : hasPendingRequests ? (
        <div className="my-time-correction-list">
          {corrections.map((correction) => (
            <article className="my-time-correction-card" key={correction.id}>
              <div className="my-time-correction-card__identity">
                <span>Employee</span>
                <div><strong>{correction.employeeName}</strong><small>@{correction.username || employeeUsername}</small></div>
              </div>
              <TimeStatusBadge tone="warning">Pending</TimeStatusBadge>
              <strong>{eventLabels[correction.kind]}</strong>
              <small>Request #{correction.id.slice(0, 8)}</small>
              <span>{formatOperationalDateTime(correction.replacementTime ?? correction.recordedAt, { includeTimeZoneName: true, timeZone: employeeTimeZone })}</span>
              <p>{correction.reason}</p>
            </article>
          ))}
          {selectedRequests.map(missingCard)}
        </div>
      ) : onRetry ? null : (
        <TimeAlertCard icon={CheckCircle2} title="No pending correction requests for this period" tone="good">
          <p>Select Request correction beside a punch, or Request missing time for a whole shift.</p>
        </TimeAlertCard>
      )}
      {otherRequests.length ? (
        <section aria-label="Pending missing time in other pay periods">
          <h3>Request history · Other pay periods ({otherRequests.length})</h3>
          <p>These missing-time requests are still open. They are not included in this period’s totals.</p>
          <div className="my-time-correction-list">{otherRequests.map(missingCard)}</div>
        </section>
      ) : null}
      {punchDecisions.length ? <details className="time-request-history">
        <summary>Past punch decisions ({punchDecisions.length})</summary>
        {punchDecisions.map((decision) => <p key={decision.id}>
          #{decision.id.slice(0, 8)} · {decision.kind.replaceAll('_', ' ')} · {formatOperationalDateTime(decision.recordedAt, { timeZone: employeeTimeZone, includeTimeZoneName: true })}
          <br />{decision.approved ? 'Approved' : 'Declined'} · {formatOperationalDateTime(decision.reviewedAt, { timeZone: employeeTimeZone, includeTimeZoneName: true })}
          {decision.decisionNote ? ' · ' + decision.decisionNote : ''}
        </p>)}
      </details> : null}
      {missingRequests.some((item) => !pendingMissingRequests.includes(item)) ? (
        <details className="time-request-history">
          <summary>Past missing-time decisions</summary>
          {missingRequests.filter((item) => !pendingMissingRequests.includes(item)).map((request) => (
            <p key={request.id}>#{request.id.slice(0, 8)} · {formatUsDateKey(request.employeeWorkDate ?? request.workDate)} · {request.status}
              {request.reviewedAt ? ' · ' + formatOperationalDateTime(request.reviewedAt, { timeZone: employeeTimeZone, includeTimeZoneName: true }) : ''}
              {request.decisionNote ? ' · ' + request.decisionNote : ''}</p>
          ))}
        </details>
      ) : null}
    </section>
  )
}

function missingTimeCandidates(day: string, time: string, zone: string) {
  if (!day || !time) return { choices: [], error: '' }
  try {
    return { choices: possibleZonedLocalDateTimeInstants(`${day}T${time}`, zone), error: '' }
  } catch (error) {
    return { choices: [], error: error instanceof Error ? error.message : 'Check the date and time.' }
  }
}

function chosenInstant(choices: string[], occurrence: string) {
  return choices.length === 1 ? choices[0] : choices.includes(occurrence) ? occurrence : ''
}

export function MissingTimeRequestModal({
  employeeTimeZone,
  errorMessage,
  employeeName,
  onClose,
  onSubmit,
  operationalDate,
  pending,
  posts,
}: {
  employeeName: string
  employeeTimeZone: string
  errorMessage?: string
  onClose: () => void
  onSubmit: (input: {
    employeeTimeZone: string
    confirmedOvernight: boolean
    workDate: string
    requestedClockInAt: string
    requestedClockOutAt: string
    postId: string
    unpaidBreakMinutes: number
    reason: string
  }) => void
  operationalDate: string
  pending: boolean
  posts: MissingTimeRequestWorkspace['posts']
}) {
  const [workDate, setWorkDate] = useState(operationalDate)
  const [clockInTime, setClockInTime] = useState('08:00')
  const [clockOutTime, setClockOutTime] = useState('16:00')
  const [postId, setPostId] = useState('')
  const [unpaidBreakMinutes, setUnpaidBreakMinutes] = useState(0)
  const [reason, setReason] = useState('')
  const [inOccurrence, setInOccurrence] = useState('')
  const [outOccurrence, setOutOccurrence] = useState('')
  const [nextDay, setNextDay] = useState(false)
  const selectedPost = posts.find((post) => post.id === postId)
  const [confirmedRange, setConfirmedRange] = useState('')
  const { start, end, repeatedRange, overnight, endDate, tomorrow } = useMemo(() => {
    const start = missingTimeCandidates(workDate, clockInTime, employeeTimeZone)
    const sameDayEnd = missingTimeCandidates(workDate, clockOutTime, employeeTimeZone)
    // When the clock rolls back, even an earlier wall time can be later on the same day.
    const repeatedRange = clockOutTime <= clockInTime && start.choices.length > 1 && sameDayEnd.choices.length > 1
    const overnight = repeatedRange ? nextDay : Boolean(workDate && clockOutTime && clockOutTime < clockInTime)
    const tomorrow = workDate ? format(addDays(new Date(`${workDate}T12:00:00`), 1), 'yyyy-MM-dd') : ''
    const endDate = overnight ? tomorrow : workDate
    const end = overnight ? missingTimeCandidates(endDate, clockOutTime, employeeTimeZone) : sameDayEnd
    return { start, end, repeatedRange, overnight, endDate, tomorrow }
  }, [workDate, clockInTime, clockOutTime, employeeTimeZone, nextDay])
  const requestedClockInAt = chosenInstant(start.choices, inOccurrence)
  const requestedClockOutAt = chosenInstant(end.choices, outOccurrence)
  const elapsed = requestedClockInAt && requestedClockOutAt
    ? (Date.parse(requestedClockOutAt) - Date.parse(requestedClockInAt)) / 60000 : null
  const conversionError = start.error || end.error || (elapsed === null ? ''
    : elapsed <= 0 ? 'Clock-out must follow clock-in. Check the times and any repeated-hour selections.'
    : elapsed > 1440 ? 'Report up to 24 hours at a time.'
    : elapsed <= unpaidBreakMinutes ? 'The unpaid break must be shorter than the elapsed time.' : '')
  const range = [employeeTimeZone, requestedClockInAt, requestedClockOutAt, postId, unpaidBreakMinutes].join('|')
  const ready = Boolean(selectedPost && elapsed !== null && !conversionError
    && reason.trim().length >= 10 && (!overnight || confirmedRange === range))

  function resetEnd(useNextDay = false) {
    setNextDay(useNextDay)
    setOutOccurrence('')
    setConfirmedRange('')
  }

  function preview(timeZone: string) {
    const options = { timeZone, includeTimeZoneName: true }
    try {
      return formatOperationalDateTime(requestedClockInAt, options) + ' – ' + formatOperationalDateTime(requestedClockOutAt, options)
    } catch {
      return 'Time zone unavailable. Confirm the site with Timekeeping.'
    }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!ready || !selectedPost || pending) return

    onSubmit({
      employeeTimeZone, confirmedOvernight: overnight && confirmedRange === range,
      postId, reason: reason.trim(), requestedClockInAt, requestedClockOutAt, unpaidBreakMinutes, workDate,
    })
  }

  return (
    <ModalDialog
      busy={pending}
      busyLabel="Submitting missing-time request..."
      className="modal-dialog--missing-time-request"
      description="Report an entire worked shift that is missing. Your identity is filled automatically. No punches or payroll hours are created until an authorized reviewer approves this request."
      onClose={onClose}
      title="Request missing time"
    >
      <form className="missing-time-request-form" onSubmit={submit}>
        <section className="missing-time-request-identity" aria-label="Requesting employee">
          <span>Employee</span>
          <strong>{employeeName}</strong>
          <small>Enter both times in your employee time zone: {continentalUsTimeZoneLabel(employeeTimeZone)} ({employeeTimeZone}).</small>
        </section>

        <div className="missing-time-request-grid">
          <label>
            <span>Work date</span>
            <input disabled={pending} max={operationalDate} onChange={(event) => { setWorkDate(event.target.value); setInOccurrence(''); resetEnd() }} required type="date" value={workDate} />
          </label>
          <label>
            <span>Clock-in time</span>
            <input disabled={pending} onChange={(event) => { setClockInTime(event.target.value); setInOccurrence(''); resetEnd() }} required type="time" value={clockInTime} />
          </label>
          <label>
            <span>Clock-out time</span>
            <input disabled={pending} onChange={(event) => { setClockOutTime(event.target.value); resetEnd() }} required type="time" value={clockOutTime} />
            <small>For overnight work, confirm the next day's date below.</small>
          </label>
          {repeatedRange ? <label>
            <span>Clock-out day</span>
            <select disabled={pending} value={endDate} onChange={(event) => resetEnd(event.target.value === tomorrow)}>
              <option value={workDate}>Same day · {formatUsDateKey(workDate)}</option>
              <option value={tomorrow}>Next day · {formatUsDateKey(tomorrow)}</option>
            </select>
          </label> : null}
          {start.choices.length > 1 ? <ZonedTimeOccurrenceChoice disabled={pending} label="Clock-in time" name="missingClockIn" showError={false}
            occurrence={{ value: inOccurrence, onChange: (instant) => { setInOccurrence(instant); setConfirmedRange('') } }}
            timeZone={employeeTimeZone} value={`${workDate}T${clockInTime}`} /> : null}
          {end.choices.length > 1 ? <ZonedTimeOccurrenceChoice disabled={pending} label="Clock-out time" name="missingClockOut" showError={false}
            occurrence={{ value: outOccurrence, onChange: (instant) => { setOutOccurrence(instant); setConfirmedRange('') } }}
            timeZone={employeeTimeZone} value={`${endDate}T${clockOutTime}`} /> : null}
          <label>
            <span>Unpaid break</span>
            <select disabled={pending} onChange={(event) => { setUnpaidBreakMinutes(Number(event.target.value)); setConfirmedRange('') }} value={unpaidBreakMinutes}>
              <option value={0}>No unpaid break</option>
              <option value={15}>15 minutes</option>
              <option value={30}>30 minutes</option>
              <option value={45}>45 minutes</option>
              <option value={60}>60 minutes</option>
            </select>
          </label>
        </div>

        {conversionError ? <p className="form-feedback form-feedback--error" role="alert">{conversionError}</p> : null}
        <label className="missing-time-request-post">
          <span>Site / Post</span>
          <select disabled={pending} onChange={(event) => { setPostId(event.target.value); setConfirmedRange('') }} required value={postId}>
            <option value="">Choose where you worked</option>
            {posts.map((post) => <option key={post.id} value={post.id}>{formatTimeOperationsPostLabel(post)}</option>)}
          </select>
        </label>

        {elapsed !== null && !conversionError ? <div aria-live="polite">
          <p>{preview(employeeTimeZone)}</p>
          <p>{elapsed} elapsed min · {unpaidBreakMinutes} unpaid break min · {elapsed - unpaidBreakMinutes} worked min</p>
          {selectedPost && selectedPost.timeZone !== employeeTimeZone ? (
            <p>At the site ({selectedPost.timeZone}): {preview(selectedPost.timeZone)}</p>
          ) : null}
        </div> : null}
        {overnight && elapsed !== null && !conversionError ? <label className="time-workflow-confirm">
          <input checked={confirmedRange === range} disabled={pending} type="checkbox"
            onChange={(event) => setConfirmedRange(event.target.checked ? range : '')} />
          <span>Confirm overnight work: clock-out is on {formatUsDateKey(endDate)} at {clockOutTime} in {employeeTimeZone}.</span>
        </label> : null}
        {errorMessage ? <p className="form-feedback form-feedback--error" role="alert">{errorMessage}</p> : null}
        <label className="missing-time-request-reason">
          <span>Explanation <strong>Required</strong></span>
          <textarea
            disabled={pending}
            maxLength={1000}
            minLength={10}
            onChange={(event) => setReason(event.target.value)}
            placeholder="Explain why the time is missing and any details the reviewer should verify."
            required
            rows={5}
            value={reason}
          />
          <small>{reason.trim().length}/1000 characters · minimum 10</small>
        </label>

        {posts.length === 0 ? (
          <TimeAlertCard icon={AlertTriangle} title="Site/Post list unavailable" tone="warning">
            <p>The request cannot be submitted until the active Site/Post list loads. Close this window and try again.</p>
          </TimeAlertCard>
        ) : null}

        <div className="missing-time-request-actions">
          <TimeButton disabled={pending} onClick={onClose} type="button" variant="secondary">Cancel</TimeButton>
          <TimeButton disabled={!ready} loading={pending} type="submit" variant="primary">Submit for review</TimeButton>
        </div>
      </form>
    </ModalDialog>
  )
}

function MyTimeRows({
  employeeTimeZone,
  loading,
  onRequestCorrection,
  recentEvents,
  rows,
  reviewNow,
}: {
  employeeTimeZone: string
  loading: boolean
  onRequestCorrection: (event: TimekeepingEvent) => void
  recentEvents: TimekeepingEvent[]
  rows: TimekeepingReviewRow[]
  reviewNow: Date
}) {

  return (
    <section className="my-time-history">
      <div className="my-time-history__heading">
        <div>
          <p className="eyebrow">Pay-period detail</p>
          <h2>My Timecards</h2>
          <p>These are your time records for the selected pay period, not a pay stub. Contact Timekeeping about errors. Final payroll review remains controlled by authorized operations users.</p>
        </div>
      </div>
      {loading ? (
        <DataStatePanel icon={Timer} title="Loading timecards">
          <p>Retrieving your selected pay-period records.</p>
        </DataStatePanel>
      ) : rows.length > 0 ? (
        <div className="my-time-history__list">
          {rows.map((row) => (
            <MyTimecardRow
              key={row.payrollOccurrenceKey || `${row.rowKind}-${row.employeeId}-${row.operationalDate}-${row.shiftId ?? row.locationName}`}
              employeeTimeZone={employeeTimeZone}
              onRequestCorrection={onRequestCorrection}
              recentEvents={recentEvents}
              row={row}
              serverNow={reviewNow}
            />
          ))}
        </div>
      ) : (
        <TimeEmptyState icon={FileClock} title="No timecards in this pay period">
          <p>Your own pay-period rows will appear here after punches, salary defaults, or approved time records exist.</p>
        </TimeEmptyState>
      )}
    </section>
  )
}

function MyTimecardRow({
  employeeTimeZone,
  onRequestCorrection,
  recentEvents,
  row,
  serverNow,
}: {
  employeeTimeZone: string
  onRequestCorrection: (event: TimekeepingEvent) => void
  recentEvents: TimekeepingEvent[]
  row: TimekeepingReviewRow
  serverNow: Date
}) {
  const status = personalShiftStatus(row, serverNow)
  const activeInProgress = status === 'active'
  const visibleExceptions = activeInProgress
    ? row.exceptionCodes.filter((code) => code !== 'missing_clock_out' && code !== 'zero_paid_minutes')
    : row.exceptionCodes
  const ready = status !== 'flagged'
  const correctionEvent = findCorrectionEventForRow(row, recentEvents, employeeTimeZone)
  const occurrenceMinutes = payrollOccurrenceMinutes(row)
  const allocationNote = myTimePayrollAllocationNote(row)

  return (
    <article className="my-time-row">
      <div className="my-time-row__date">
        <strong>{formatUsDateKey(row.operationalDate)}</strong>
        <span>{row.rowKind === 'salary_default' ? 'Salary default' : 'Time clock'}</span>
      </div>
      <div>
        <strong>{row.locationName}</strong>
        <span>{[row.siteCode, row.siteName, row.postName, row.eventName].filter(Boolean).join(' - ') || 'Location pending'}</span>
        <small>{formatRowWindow(row, employeeTimeZone, activeInProgress)}{row.mixedWorkTypes ? ' · Needs classification review' : row.workType === 'training' ? ' · Paid training' : ''}</small>
        {allocationNote ? <small><strong>Payroll allocation:</strong> {allocationNote}</small> : null}
      </div>
      <div className="my-time-row__hours">
        <strong>{payrollHours(occurrenceMinutes.paidMinutes)} hrs</strong>
        {occurrenceMinutes.overtimeMinutes > 0 ? <small>Full shift includes {payrollHours(occurrenceMinutes.overtimeMinutes)} hrs OT</small> : null}
        {row.rowKind === 'time_event' ? <span>
          {occurrenceMinutes.grossMinutes} elapsed min · {occurrenceMinutes.breakMinutes} unpaid break min · {occurrenceMinutes.paidMinutes} worked min
        </span> : null}
      </div>
      <div className="my-time-row__status">
        <TimeStatusBadge tone={ready ? 'good' : 'warning'}>{activeInProgress ? 'In progress' : ready ? 'Ready' : 'Needs review'}</TimeStatusBadge>
        {visibleExceptions.length > 0 ? <small>{visibleExceptions.map(code => exceptionCopy[code].label).join(', ')}</small> : null}
      </div>
      <div className="my-time-row__actions">
        {correctionEvent?.voided || correctionEvent?.pendingCorrection ? (
          <small>{correctionEvent.voided ? 'Voided' : 'Correction pending'}</small>
        ) : correctionEvent ? (
          <button
            className="secondary-button secondary-button--small"
            onClick={() => onRequestCorrection(correctionEvent)}
            type="button"
          >
            Request correction
          </button>
        ) : (
          <small>Contact Timekeeping if this record needs correction.</small>
        )}
      </div>
    </article>
  )
}

function findCorrectionEventForRow(row: TimekeepingReviewRow, events: TimekeepingEvent[], timeZone: string): TimekeepingEvent | null {
  if (row.rowKind !== 'time_event') return null
  const rowDate = row.operationalDate
  const candidates = events.filter((event) => {
    if (row.shiftId) return event.shiftId === row.shiftId
    return dateInputValue(event.effectiveAt ?? event.recordedAt, timeZone) === rowDate
  })
  return candidates.find((event) => event.kind === 'clock_out')
    ?? candidates.find((event) => event.kind === 'clock_in')
    ?? candidates[0]
    ?? null
}

import { correctionConflict } from '../lib/correctionConflict'

function TimeCorrectionRequestModal({
  events,
  employeeTimeZone,
  event,
  onClose,
  onSubmit,
  pending,
}: {
  employeeTimeZone: string
  event: TimekeepingEvent
  events: TimekeepingEvent[]
  onClose: () => void
  onSubmit: (input: { timeEventId: string; replacementTime: string | null; voided: boolean; reason: string }) => void
  pending: boolean
}) {
  const [mode, setMode] = useState<TimeCorrectionMode>('change_time')
  const [date, setDate] = useState(dateInputValue(event.effectiveAt ?? event.recordedAt, employeeTimeZone))
  const [time, setTime] = useState(timeInputValue(event.effectiveAt ?? event.recordedAt, employeeTimeZone))
  const [reason, setReason] = useState('')
  const [conversionError, setConversionError] = useState<string | null>(null)
  const reasonReady = reason.trim().length >= 8
  const canSubmit = reasonReady && !pending

  function submit(formEvent: FormEvent<HTMLFormElement>) {
    formEvent.preventDefault()
    if (!canSubmit) return
    let replacementTime: string | null = event.effectiveAt ?? event.recordedAt
    if (mode === 'void') replacementTime = null
    if (mode === 'change_time') {
      try {
        replacementTime = zonedLocalDateTimeToUtc(`${date}T${time}`, employeeTimeZone, {
          occurrenceInstant: String(new FormData(formEvent.currentTarget).get('requestedCorrectionOccurrence') ?? '') || undefined,
          originalInstant: event.effectiveAt ?? event.recordedAt,
          originalTimeZone: employeeTimeZone,
        })
      } catch (error) {
        setConversionError(error instanceof Error ? error.message : 'Enter a valid date and time for your time zone.')
        return
      }
    }
    const conflict = mode === 'change_time' && replacementTime && correctionConflict(event, events, replacementTime, employeeTimeZone)
    if (conflict) {
      setConversionError(conflict)
      return
    }
    setConversionError(null)
    onSubmit({
      reason: correctionReason(mode, reason),
      replacementTime: mode === 'void' ? null : replacementTime,
      timeEventId: event.id,
      voided: mode === 'void',
    })
  }

  return (
    <ModalDialog
      busy={pending}
      busyLabel="Sending correction request..."
      className="modal-dialog--time-correction-request"
      description="Request a supervisor/admin review without changing the original punch until it is approved."
      onClose={onClose}
      title="Request a time-card correction"
    >
      <form className="time-correction-request-form" onSubmit={submit}>
        <article className="time-correction-request-punch">
          <span>{eventLabels[event.kind]}</span>
          <strong>{formatOperationalDateTime(event.effectiveAt ?? event.recordedAt, { includeTimeZoneName: true, timeZone: employeeTimeZone })}</strong>
          <small>Original punch remains protected while this request is reviewed.</small>
        </article>

        <fieldset className="time-correction-request-modes">
          <legend>What needs to change?</legend>
          <label className={mode === 'change_time' ? 'time-correction-request-mode time-correction-request-mode--selected' : 'time-correction-request-mode'}>
            <input checked={mode === 'change_time'} disabled={pending} name="time-correction-mode" onChange={() => setMode('change_time')} type="radio" />
            <span><strong>Wrong time</strong><small>Request a corrected date/time for this punch.</small></span>
          </label>
          <label className={mode === 'void' ? 'time-correction-request-mode time-correction-request-mode--selected' : 'time-correction-request-mode'}>
            <input checked={mode === 'void'} disabled={pending} name="time-correction-mode" onChange={() => setMode('void')} type="radio" />
            <span><strong>Wrong punch</strong><small>Ask for this punch to be voided.</small></span>
          </label>
          <label className={mode === 'review_note' ? 'time-correction-request-mode time-correction-request-mode--selected' : 'time-correction-request-mode'}>
            <input checked={mode === 'review_note'} disabled={pending} name="time-correction-mode" onChange={() => setMode('review_note')} type="radio" />
            <span><strong>Other issue</strong><small>Use for break, missing punch, or location issues that need supervisor help.</small></span>
          </label>
        </fieldset>

        {mode === 'change_time' ? (
          <div className="time-correction-request-fields">
            <label>
              <span>Correct date</span>
              <input disabled={pending} onChange={(inputEvent) => { setConversionError(null); setDate(inputEvent.target.value) }} required type="date" value={date} />
            </label>
            <label>
              <span>Correct time / {continentalUsTimeZoneLabel(employeeTimeZone)}</span>
              <input disabled={pending} onChange={(inputEvent) => { setConversionError(null); setTime(inputEvent.target.value) }} required type="time" value={time} />
            </label>
            <ZonedTimeOccurrenceChoice disabled={pending} label="Corrected time" name="requestedCorrection" originalInstant={event.effectiveAt ?? event.recordedAt} originalTimeZone={employeeTimeZone} showError={false} timeZone={employeeTimeZone} value={`${date}T${time}`} />
          </div>
        ) : null}

        {conversionError ? <p className="form-feedback form-feedback--error" role="alert">{conversionError}</p> : null}

        <label className="time-correction-request-reason">
          <span>Explain the request</span>
          <textarea
            disabled={pending}
            maxLength={2000}
            onChange={(inputEvent) => setReason(inputEvent.target.value)}
            placeholder="Example: I forgot to clock out at the end of my shift. I left at 6:00 PM."
            rows={5}
            value={reason}
          />
          <small>{reason.trim().length < 8 ? 'Enter at least 8 characters so payroll has context.' : `${reason.trim().length}/2000 characters`}</small>
        </label>

        <div className="modal-actions time-correction-request-actions">
          <button className="secondary-button" disabled={pending} onClick={onClose} type="button">Cancel</button>
          <TimeButton disabled={!canSubmit} loading={pending} type="submit" variant="primary">
            Send correction request
          </TimeButton>
        </div>
      </form>
    </ModalDialog>
  )
}

function correctionReason(mode: TimeCorrectionMode, reason: string): string {
  const prefix = mode === 'change_time'
    ? 'Employee requested time correction'
    : mode === 'void'
      ? 'Employee requested punch void'
      : 'Employee requested time-card review'
  return `${prefix}: ${reason.trim()}`
}

function dateInputValue(value: string, timeZone: string): string {
  return new Intl.DateTimeFormat('en-CA', {
    day: '2-digit',
    month: '2-digit',
    timeZone,
    year: 'numeric',
  }).format(new Date(value))
}

function timeInputValue(value: string, timeZone: string): string {
  const parts = new Intl.DateTimeFormat('en-US', {
    hour: '2-digit',
    hourCycle: 'h23',
    minute: '2-digit',
    timeZone,
  }).formatToParts(new Date(value))
  const hour = parts.find((part) => part.type === 'hour')?.value ?? '00'
  const minute = parts.find((part) => part.type === 'minute')?.value ?? '00'
  return `${hour}:${minute}`
}

function formatRowWindow(row: TimekeepingReviewRow, timeZone: string, activeInProgress = false): string {
  if (row.firstClockIn || row.lastClockOut) {
    const clockIn = row.firstClockIn ? formatOperationalDateTime(row.firstClockIn, { includeTimeZoneName: true, timeZone }) : 'Missing clock-in'
    const clockOut = row.lastClockOut ? formatOperationalDateTime(row.lastClockOut, { includeTimeZoneName: true, timeZone }) : activeInProgress ? 'Clocked in now' : 'Missing clock-out'
    return `${clockIn} - ${clockOut}`
  }
  if (row.scheduledStartsAt && row.scheduledEndsAt) return formatDualTimeRange(row.scheduledStartsAt, row.scheduledEndsAt, timeZone)
  return 'No punch window recorded yet.'
}

function myTimePayrollAllocationNote(row: TimekeepingReviewRow): string | null {
  if (!hasSplitPayrollAllocation(row)) return null

  const occurrence = payrollOccurrenceMinutes(row)
  const allocations = row.payrollWeekAllocations ?? []
  const breakdown = allocations.map((allocation) => (
    `${payrollHours(allocation.paidMinutes)} hrs to ${formatUsDateKey(allocation.weekStartsOn)}–${formatUsDateKey(allocation.weekEndsOn)}`
    + (allocation.overtimeMinutes > 0 ? ` (includes ${payrollHours(allocation.overtimeMinutes)} hrs OT)` : '')
  ))
  const remainder = payrollAllocationRemainderMinutes(row)
  if (remainder > 0) breakdown.push(`${payrollHours(remainder)} hrs to an adjacent pay period`)

  return breakdown.length > 0
    ? `This remains one ${payrollHours(occurrence.paidMinutes)}-hour timecard. ${breakdown.join('; ')}.`
    : `This remains one ${payrollHours(occurrence.paidMinutes)}-hour timecard. Allocation details are unavailable for this historical record.`
}

function sumOccurrencePaidMinutes(rows: TimekeepingReviewRow[]): number {
  return rows.reduce((total, row) => total + payrollOccurrenceMinutes(row).paidMinutes, 0)
}
