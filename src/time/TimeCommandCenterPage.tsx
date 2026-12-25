import { Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import {
  AlertTriangle,
  ArrowRight,
  CalendarDays,
  CheckCircle2,
  ClipboardCheck,
  Clock3,
  FileClock,
  History,
  LockKeyhole,
  ShieldAlert,
  ShieldCheck,
  Timer,
  UserRoundCheck,
} from 'lucide-react'
import { DataStatePanel } from '../components/DataStatePanel'
import { canAccessRoute } from '../app/accessPolicy'
import { getSessionContext } from '../data/auth'
import { getTimekeepingOperationsWorkspace } from '../data/timeOperations'
import {
  getLiveTimeRoster,
  getOwnTimekeepingReview,
  getPayrollExportHistory,
  getPayrollPeriodContext,
  getTimekeepingDashboard,
  getTimekeepingReview,
  payrollHours,
} from '../data/timekeeping'
import { isSupabaseConfigured } from '../lib/supabase'
import { formatOperationalDateTime } from '../lib/time'
import { buildTimeCommandCenterModel, canViewTeamTime } from './timeCommandCenter'
import { canViewOwnTime } from './timePermissions'
import { currentPayrollPeriod, formatUsDateKey, payrollPeriodFromBoundary } from './timeRules'
import { shouldRetryTimekeepingReview } from './timekeepingReviewRetry'
import { reviewPath } from './reviewScope'
import {
  TimeAlertCard,
  TimeEmptyState,
  TimeMetricCard,
  TimePageHeader,
  TimeSectionHeader,
  TimeStatusBadge,
} from './TimeKit'

export function TimeCommandCenterPage() {
  const sessionQuery = useQuery({
    queryKey: ['session-context'],
    queryFn: getSessionContext,
    enabled: isSupabaseConfigured,
  })
  const ownTimeAllowed = canViewOwnTime(sessionQuery.data)
  const dashboardQuery = useQuery({
    queryKey: ['time-command-dashboard'],
    queryFn: () => getTimekeepingDashboard(),
    enabled: isSupabaseConfigured && sessionQuery.isSuccess && ownTimeAllowed,
    refetchInterval: 15_000,
  })
  const periodQuery = useQuery({
    enabled: isSupabaseConfigured && sessionQuery.isSuccess && ownTimeAllowed,
    queryKey: ['time-command-payroll-period'],
    queryFn: getPayrollPeriodContext,
  })
  const fallbackPeriod = currentPayrollPeriod()
  const activePeriod = periodQuery.data ? payrollPeriodFromBoundary(periodQuery.data) : fallbackPeriod
  const fromDate = activePeriod.fromDate || fallbackPeriod.fromDate
  const throughDate = activePeriod.throughDate || fallbackPeriod.throughDate
  const teamAllowed = canViewTeamTime(sessionQuery.data)
  const teamRouteAllowed = canAccessRoute('/time/team', sessionQuery.data)
  const reviewQueueAllowed = canAccessRoute('/time/review', sessionQuery.data)
  const operationsRouteAllowed = canAccessRoute('/time/operations', sessionQuery.data)
  const payrollAllowed = canAccessRoute('/payroll', sessionQuery.data)
  const attendanceReviewAllowed = canAccessRoute('/time/daily-review', sessionQuery.data)
  const accountabilityAllowed = canAccessRoute('/time/accountability', sessionQuery.data)

  const reviewQuery = useQuery({
    enabled: isSupabaseConfigured && Boolean(dashboardQuery.data) && periodQuery.isSuccess,
    queryKey: ['time-command-review', teamAllowed ? 'team' : 'self', dashboardQuery.data?.employee.id, fromDate, throughDate],
    queryFn: () => {
      if (teamAllowed) return getTimekeepingReview({ fromDate, throughDate })
      return getOwnTimekeepingReview({
        employeeId: dashboardQuery.data?.employee.id ?? '',
        fromDate,
        throughDate,
      })
    },
    retry: shouldRetryTimekeepingReview,
    refetchInterval: teamAllowed ? 60_000 : false,
  })
  const liveRosterQuery = useQuery({
    enabled: isSupabaseConfigured && teamAllowed,
    queryKey: ['live-time-roster'],
    queryFn: getLiveTimeRoster,
    refetchInterval: 15_000,
  })
  const operationsWorkspaceQuery = useQuery({
    enabled: isSupabaseConfigured && teamAllowed && periodQuery.isSuccess,
    queryKey: ['time-command-operations-workspace', fromDate, throughDate],
    queryFn: () => getTimekeepingOperationsWorkspace(fromDate, throughDate),
    refetchInterval: 30_000,
  })
  const exportHistoryQuery = useQuery({
    enabled: isSupabaseConfigured && payrollAllowed,
    queryKey: ['time-command-export-history'],
    queryFn: () => getPayrollExportHistory(10),
  })

  if (!isSupabaseConfigured) {
    return (
      <main className="page page--sygshift-time">
        <TimePageHeader
          eyebrow="SygShift Time"
          summary="The Time module is ready for the secure database connection. Existing punch workflows are preserved."
          title="Time Command Center"
        />
        <TimeEmptyState icon={ShieldAlert} title="Secure time data is not connected">
          <p>Connect Supabase before live punches, payroll readiness, or command-center metrics can load.</p>
        </TimeEmptyState>
      </main>
    )
  }

  if (sessionQuery.isPending || (ownTimeAllowed && (dashboardQuery.isPending || periodQuery.isPending))) {
    return (
      <main className="page page--sygshift-time">
        <DataStatePanel icon={Timer} title="Loading SygShift Time">
          <p>Building your Time Command Center from current punch, review, and payroll data.</p>
        </DataStatePanel>
      </main>
    )
  }

  if (sessionQuery.isError || !ownTimeAllowed) {
    return (
      <main className="page page--sygshift-time">
        <DataStatePanel icon={ShieldAlert} title="Time & Attendance is not enabled" tone="error">
          <p>Your account does not currently have Time & Attendance access. Ask an admin to add time.self.view or time.punch if this is incorrect.</p>
        </DataStatePanel>
      </main>
    )
  }

  if (dashboardQuery.isError) {
    return (
      <main className="page page--sygshift-time">
        <DataStatePanel icon={ShieldAlert} title="Time Command Center unavailable" tone="error">
          <p>{dashboardQuery.error.message}</p>
        </DataStatePanel>
      </main>
    )
  }

  const dashboard = dashboardQuery.data
  if (!dashboard) {
    return (
      <main className="page page--sygshift-time">
        <DataStatePanel icon={Timer} title="Loading SygShift Time">
          <p>Waiting for your current clock and schedule data to finish loading.</p>
        </DataStatePanel>
      </main>
    )
  }

  const model = buildTimeCommandCenterModel({
    dashboard,
    exportHistory: exportHistoryQuery.data,
    liveRoster: liveRosterQuery.data,
    operationsWorkspace: operationsWorkspaceQuery.data,
    payrollPeriod: activePeriod,
    review: reviewQuery.data,
    session: sessionQuery.data,
  })
  const loadingMetrics = reviewQuery.isPending || (teamAllowed && (liveRosterQuery.isPending || operationsWorkspaceQuery.isPending))
  const partialError = reviewQuery.isError || liveRosterQuery.isError || operationsWorkspaceQuery.isError || periodQuery.isError || exportHistoryQuery.isError
  const employeeView = model.roleMode === 'employee' || model.roleMode === 'salary'

  return (
    <main className="page page--sygshift-time">
      <TimePageHeader
        actions={
          <>
            <Link className="time-button time-button--secondary" to="/time/my-time"><UserRoundCheck aria-hidden="true" size={18} /><span>My Time</span></Link>
            {teamRouteAllowed ? <Link className="time-button time-button--primary" to="/time/team"><Timer aria-hidden="true" size={18} /><span>Team Time</span></Link> : null}
          </>
        }
        eyebrow="SygShift Time"
        summary="A calm command center for clock status, exceptions, payroll readiness, and time maintenance."
        title="Time Command Center"
      />

      {partialError ? (
        <TimeAlertCard icon={AlertTriangle} title="Some time data could not be loaded" tone="warning">
          <p>The page is showing the safe data that loaded successfully. Open Time Maintenance if you need to work a record directly.</p>
        </TimeAlertCard>
      ) : null}

      <section className="time-command-grid time-command-grid--period time-command-grid--period-single" aria-label="Current pay period">
        <article className="time-card time-period-card">
          <div>
            <p className="eyebrow">Current Pay Period</p>
            <h2>{formatUsDateKey(model.period.fromDate)} – {formatUsDateKey(model.period.throughDate)}</h2>
            <p>{model.period.daysRemaining} day{model.period.daysRemaining === 1 ? '' : 's'} remaining. Payroll rules use {periodQuery.data?.weekStartsOnLabel ?? 'Sunday'} through Saturday.</p>
          </div>
          <TimeStatusBadge tone={model.period.status === 'exported' ? 'good' : 'neutral'}>{model.period.status}</TimeStatusBadge>
        </article>
      </section>

      {reviewQuery.isError || periodQuery.isError
        ? <p role="alert">Payroll status is unavailable. Check the selected period and retry before making payroll decisions.</p>
        : !reviewQuery.data || !periodQuery.data
          ? <p role="status">Checking recorded time and payroll status…</p>
          : employeeView ? (
        <EmployeeTimeOverview model={model} loadingMetrics={loadingMetrics} />
      ) : (
        <OperationsTimeOverview
          attendanceReviewAllowed={attendanceReviewAllowed}
          accountabilityAllowed={accountabilityAllowed}
          model={model}
          loadingMetrics={loadingMetrics}
          payrollAllowed={payrollAllowed}
          operationsRouteAllowed={operationsRouteAllowed}
          reviewQueueAllowed={reviewQueueAllowed}
          teamAllowed={teamAllowed}
          teamRouteAllowed={teamRouteAllowed}
        />
      )}
    </main>
  )
}

function EmployeeTimeOverview({
  loadingMetrics,
  model,
}: {
  loadingMetrics: boolean
  model: ReturnType<typeof buildTimeCommandCenterModel>
}) {
  return (
    <>
      <TimeSectionHeader
        eyebrow="Employee view"
        summary="Only your own time, corrections, and pay-period summary are shown here."
        title="My Time Snapshot"
      />
      <section className="time-command-grid" aria-busy={loadingMetrics}>
        <TimeMetricCard detail="Full shifts starting today." icon={Clock3} label="Today" to="/time/my-time" value={`${payrollHours(model.self.todayPaidMinutes)} hrs`} />
        <TimeMetricCard detail="Current workweek total from reviewed rows." icon={CalendarDays} label="This Week" to="/time/my-time" value={`${payrollHours(model.self.weeklyPaidMinutes)} hrs`} />
        <TimeMetricCard detail="Current pay-period total from your rows." icon={FileClock} label="Pay Period" to="/time/my-time" value={`${payrollHours(model.self.payPeriodPaidMinutes)} hrs`} />
        <TimeMetricCard
          detail="Correction requests tied to your time records."
          icon={AlertTriangle}
          label="Needs Review"
          tone={model.self.pendingCorrections > 0 ? 'warning' : 'good'}
          to="/time/my-time"
          value={model.self.pendingCorrections}
        />
      </section>
      <section className="time-action-panel">
        <TimeSectionHeader title="What you can do next" summary="Review your hours, report a call-off, or request a correction from one place." />
        <div className="time-action-panel__actions">
          <Link className="time-button time-button--primary" to="/time/my-time"><ArrowRight aria-hidden="true" size={18} /><span>Open My Time</span></Link>
          <Link className="time-button time-button--secondary" to="/time/my-time?report=call-off"><ShieldAlert aria-hidden="true" size={18} /><span>Report Sick / Call-Off</span></Link>
          <Link className="time-button time-button--secondary" to="/time/my-time?request=missing-time"><FileClock aria-hidden="true" size={18} /><span>Request missing time</span></Link>
        </div>
      </section>
    </>
  )
}

function OperationsTimeOverview({
  accountabilityAllowed,
  attendanceReviewAllowed,
  loadingMetrics,
  model,
  payrollAllowed,
  operationsRouteAllowed,
  reviewQueueAllowed,
  teamAllowed,
  teamRouteAllowed,
}: {
  accountabilityAllowed: boolean
  attendanceReviewAllowed: boolean
  loadingMetrics: boolean
  model: ReturnType<typeof buildTimeCommandCenterModel>
  payrollAllowed: boolean
  operationsRouteAllowed: boolean
  reviewQueueAllowed: boolean
  teamAllowed: boolean
  teamRouteAllowed: boolean
}) {
  return (
    <>
      <TimeSectionHeader
        eyebrow="Operations view"
        summary="Summary cards show what needs attention without turning the command center into a giant editable table."
        title="Payroll and Attendance Readiness"
      />
      <section className="time-command-grid" aria-busy={loadingMetrics}>
        <TimeMetricCard
          detail={model.payrollReadiness.waitingOnly
            ? `Awaiting clock-out: ${model.payrollReadiness.inProgress}. No correction needed.`
            : model.payrollReadiness.onHold ? 'Open Payroll Review Queue to check outstanding items.' : model.payrollReadiness.percent === null ? 'No eligible payroll rows for this period. Check Team Time and the review dates.' : `${model.payrollReadiness.ready} of ${model.payrollReadiness.total} rows ready.`}
          icon={CheckCircle2}
          label="Payroll Ready"
          tone={model.payrollReadiness.blocked > 0 || model.payrollReadiness.onHold ? 'warning' : 'good'}
          to={payrollAllowed ? reviewPath('/payroll/review', model.period) : undefined}
          value={model.payrollReadiness.waitingOnly ? 'In progress' : model.payrollReadiness.percent === null ? (model.payrollReadiness.onHold ? 'On hold' : 'No rows') : `${model.payrollReadiness.percent}%`}
        />
        <TimeMetricCard
          detail={`Blocked rows · ${model.exceptions.highPriority} high priority · ${model.exceptions.adminAction} pending requests.`}
          icon={AlertTriangle}
          label="Exceptions"
          tone={model.exceptions.total > 0 || model.exceptions.adminAction > 0 ? 'warning' : 'good'}
          to={reviewQueueAllowed ? reviewPath(model.exceptions.total === 0 && model.exceptions.adminAction > 0 ? '/time/review?show=pending_correction' : '/time/review', model.period) : undefined}
          value={model.exceptions.total}
        />
        <TimeMetricCard
          detail={`${model.clockedIn.atScheduledLocation} scheduled · ${model.clockedIn.atUnexpectedLocation} unexpected${model.clockedIn.longShiftCount > 0 ? ` · ${model.clockedIn.longShiftCount} over 14h` : ''}.`}
          icon={Timer}
          label="Clocked In Now"
          tone={model.clockedIn.atUnexpectedLocation > 0 || model.clockedIn.longShiftCount > 0 ? 'warning' : 'neutral'}
          to={teamRouteAllowed ? '/time/team?status=working' : undefined}
          value={teamAllowed ? model.clockedIn.count : 'Self only'}
        />
        <TimeMetricCard
          detail={`${model.missingPunches.missingReviewRows} payroll rows · ${model.missingPunches.liveMissingClockIns.length} live missed starts in Time Operations.`}
          icon={FileClock}
          label="Missing Punches"
          tone={model.missingPunches.incompleteShifts > 0 ? 'danger' : 'good'}
          to={operationsRouteAllowed && model.missingPunches.liveMissingClockIns.length > 0 && (!reviewQueueAllowed || !model.missingPunches.missingReviewRows)
            ? reviewPath('/time/operations', model.period)
            : (reviewQueueAllowed ? reviewPath('/time/review?show=missing_punches', model.period) : undefined)}
          value={model.missingPunches.incompleteShifts}
        />
        <TimeMetricCard
          detail={`Employees with OT this period. Near limits: ${model.overtimeRisk.approachingDaily} shift days · ${model.overtimeRisk.approachingWeekly} payroll weeks.`}
          icon={History}
          label="Overtime Risk"
          tone={model.overtimeRisk.alreadyInOvertime > 0 ? 'warning' : 'neutral'}
          to={teamRouteAllowed ? '/time/team' : undefined}
          value={model.overtimeRisk.alreadyInOvertime}
        />
        <TimeMetricCard
          detail="Export status comes from locked payroll export history."
          icon={LockKeyhole}
          label="Payroll Lock"
          tone={model.period.status === 'exported' ? 'good' : 'neutral'}
          to={payrollAllowed ? '/time/payroll' : undefined}
          value={model.period.status === 'exported' ? 'Exported' : 'Open'}
        />
      </section>

      {model.missingPunches.liveMissingClockIns.length > 0 ? (
        <section className="time-live-no-show-panel" aria-label="Scheduled employees not clocked in">
          <TimeSectionHeader
            action={operationsRouteAllowed ? <Link className="time-button time-button--secondary" to={reviewPath('/time/operations', model.period)}><ClipboardCheck aria-hidden="true" size={18} /><span>Open Time Operations</span></Link> : undefined}
            eyebrow="Dispatch attention"
            summary="These employees are scheduled now and have not clocked in after the 15-minute grace period."
            title="Scheduled employees not clocked in"
          />
          <div className="time-live-no-show-list">
            {model.missingPunches.liveMissingClockIns.slice(0, 5).map((exception) => (
              <article className="time-live-no-show-row" key={exception.id}>
                <div>
                  <strong>{exception.employeeName}</strong>
                  <span>{exception.location}</span>
                </div>
                <span>Scheduled {formatOperationalDateTime(exception.scheduledStartAt, { timeZone: 'America/Denver' })}</span>
              </article>
            ))}
          </div>
          {model.missingPunches.liveMissingClockIns.length > 5 ? (
            <p className="time-live-no-show-panel__summary">
              Showing the five longest-waiting employees. Open Time Operations to review all {model.missingPunches.liveMissingClockIns.length} records.
            </p>
          ) : null}
        </section>
      ) : null}

      <section className="time-action-panel">
        <TimeSectionHeader title="Quick actions" summary="Actions are shown only when your role or permissions allow them." />
        <div className="time-action-panel__actions">
          {teamRouteAllowed ? <Link className="time-button time-button--primary" to="/time/team"><UserRoundCheck aria-hidden="true" size={18} /><span>Team Attendance</span></Link> : null}
          {attendanceReviewAllowed ? <Link className="time-button time-button--secondary" to="/time/daily-review"><ClipboardCheck aria-hidden="true" size={18} /><span>Daily Attendance Review</span></Link> : null}
          {accountabilityAllowed ? <Link className="time-button time-button--secondary" to="/time/accountability"><ShieldCheck aria-hidden="true" size={18} /><span>Accountability Tracker</span></Link> : null}
          {reviewQueueAllowed ? <Link className="time-button time-button--secondary" to={reviewPath('/time/review', model.period)}><AlertTriangle aria-hidden="true" size={18} /><span>Review Queue</span></Link> : null}
          {operationsRouteAllowed ? <Link className="time-button time-button--secondary" to="/time/operations"><ClipboardCheck aria-hidden="true" size={18} /><span>Time Operations</span></Link> : null}
          {payrollAllowed ? <Link className="time-button time-button--secondary" to="/time/payroll"><FileClock aria-hidden="true" size={18} /><span>Payroll</span></Link> : null}
        </div>
      </section>
    </>
  )
}

export function TimeFuturePage({ area }: { area: 'My Time' | 'Team Attendance' | 'Exceptions' | 'Timecards' | 'Payroll' | 'Time Rules' }) {
  return (
    <main className="page page--sygshift-time">
      <TimePageHeader
        eyebrow="SygShift Time"
        summary="This area is intentionally reserved for the next dedicated build phase. The current production tools remain available."
        title={area}
      />
      <TimeAlertCard icon={ShieldAlert} title={`${area} is staged for a future phase`} tone="neutral">
        <p>Phase 1 created the structure without pretending this screen is finished. Use Time Maintenance until this dedicated area is built and validated.</p>
      </TimeAlertCard>
      <div className="time-action-panel__actions">
        <Link className="time-button time-button--primary" to="/time/tools"><Timer aria-hidden="true" size={18} /><span>Open Time Maintenance</span></Link>
      </div>
    </main>
  )
}
