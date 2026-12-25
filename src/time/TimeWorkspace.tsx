import { useEffect, useMemo, useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { NavLink, Outlet, useLocation } from 'react-router-dom'
import {
  AlertTriangle,
  BriefcaseBusiness,
  CheckCircle2,
  ChevronDown,
  ClipboardCheck,
  Clock3,
  Coffee,
  Gauge,
  ListChecks,
  ShieldAlert,
  Timer,
  UserRound,
  UsersRound,
} from 'lucide-react'
import { getSessionContext } from '../data/auth'
import { canAccessRoute } from '../app/accessPolicy'
import { isUrgentCallOffLocation } from '../app/urgentCallOff'
import {
  EarlyClockInAcknowledgmentNotice,
  EarlyClockInWarningDialog,
} from '../components/EarlyClockInWarningDialog'
import {
  activeTimeState,
  selfClockInPlan,
  getTimekeepingDashboard,
  isEarlyClockInBlockedError,
  nextTimeEventKinds,
  recordTimeEvent,
  type TimeEventKind,
  type TimekeepingShift,
} from '../data/timekeeping'
import { isSupabaseConfigured } from '../lib/supabase'
import { compactShiftOption, shiftLabel } from './liveClock'
import { formatDualTimeRange, formatOperationalDate } from '../lib/time'
import { BreakPolicyNotice, LiveClockDurations } from './LiveClockDurations'
import { continentalUsTimeZoneShortLabel } from '../lib/usTimeZones'
import { applyTimeEventToCachedDashboards, refreshTimekeepingQueriesAfterPunch } from './timeQuerySync'
import { useEarlyClockInRestriction } from './useEarlyClockInRestriction'
import { ClockInAvailability, UpcomingShiftNotice } from './ClockInAvailability'
import {
  canUseOwnTimeClock,
  canViewOwnTime,
} from './timePermissions'
import { TimeButton, TimeStatusBadge } from './TimeKit'
import { UrgentCallOffPage } from './AttendanceReport'

const actionLabels: Record<TimeEventKind, string> = {
  break_end: 'End break',
  break_start: 'Start break',
  clock_in: 'Clock in',
  clock_out: 'Clock out',
}

function shiftDetails(shift: TimekeepingShift, employeeTimeZone: string) {
  return `${shiftLabel(shift)} · ${formatOperationalDate(new Date(shift.startsAt), employeeTimeZone)} · ${employeeShiftTimeLabel(shift, employeeTimeZone)}`
}

function employeeShiftTimeLabel(shift: TimekeepingShift, employeeTimeZone: string): string {
  const employeeTime = `Employee Time — ${continentalUsTimeZoneShortLabel(employeeTimeZone)}: ${formatDualTimeRange(shift.startsAt, shift.endsAt, employeeTimeZone)}`
  if (shift.timeZone === employeeTimeZone) return employeeTime
  return `${employeeTime} · Site Time — ${continentalUsTimeZoneShortLabel(shift.timeZone)}: ${formatDualTimeRange(shift.startsAt, shift.endsAt, shift.timeZone)}`
}

function activeShift(dashboard: Awaited<ReturnType<typeof getTimekeepingDashboard>>): TimekeepingShift | null {
  const shiftId = dashboard.lastEvent?.shiftId
  return shiftId ? dashboard.eligibleShifts.find((shift) => shift.shiftId === shiftId) ?? null : null
}

export function TimeWorkspace() {
  const { pathname, search } = useLocation()
  // The checkpoint allows this exact URL for call-off reporting, not for the full Time workspace.
  return isUrgentCallOffLocation(pathname, search) ? <UrgentCallOffPage /> : <StandardTimeWorkspace />
}

function StandardTimeWorkspace() {
  const queryClient = useQueryClient()
  const location = useLocation()
  const punchLock = useRef(false)
  const earlyClockIn = useEarlyClockInRestriction()
  const [selectedShiftId, setSelectedShiftId] = useState<string | null>(null)
  const sessionQuery = useQuery({
    enabled: isSupabaseConfigured,
    queryFn: getSessionContext,
    queryKey: ['session-context'],
  })
  const session = sessionQuery.data
  const ownTimeAllowed = location.pathname === '/time/my-time' && canViewOwnTime(session)
  const punchAllowed = canUseOwnTimeClock(session)
  const teamAllowed = canAccessRoute('/time/team', session)
  const reviewAllowed = canAccessRoute('/time/review', session)
  const operationsAllowed = canAccessRoute('/time/operations', session)
  const accountabilityAllowed = canAccessRoute('/time/accountability', session)
  const reviewQueuePathActive = location.pathname === '/time/daily-review' || location.pathname === '/time/exceptions'
  const dashboardQuery = useQuery({
    enabled: isSupabaseConfigured && sessionQuery.isSuccess && ownTimeAllowed,
    queryFn: () => getTimekeepingDashboard(),
    queryKey: ['my-time-dashboard'],
    refetchInterval: 15_000,
  })
  const dashboard = dashboardQuery.data
  const employeeTimeZone = dashboard?.employee.timeZone
  const state = activeTimeState(dashboard?.lastEvent ?? null)
  const plan = useMemo(
    () => dashboard ? selfClockInPlan(dashboard, selectedShiftId) : null,
    [dashboard, selectedShiftId],
  )
  const currentShift = dashboard && state !== 'off_clock' ? activeShift(dashboard) : null
  const nextKinds = nextTimeEventKinds(state)
  const clockInLabel = plan?.resume ? 'Resume work' : actionLabels.clock_in

  useEffect(() => {
    if (selectedShiftId && plan?.target?.shiftId !== selectedShiftId) setSelectedShiftId(null)
  }, [plan, selectedShiftId])

  const punchMutation = useMutation({
    // Reject offline punches now; never let reconnect submit at a different time.
    networkMode: 'always',
    retry: false,
    mutationFn: async (input: { kind: TimeEventKind; shiftId?: string | null }) => {
      if (navigator.onLine === false) throw new Error('You are offline. No punch was sent. Reconnect and check your time before trying again.')
      return recordTimeEvent(input)
    },
    onError: earlyClockIn.handleMutationError,
    onSuccess: (event) => {
      earlyClockIn.clearForRecordedPunch()
      applyTimeEventToCachedDashboards(queryClient, event)
      setSelectedShiftId(null)
    },
    onSettled: async () => {
      punchLock.current = false
      await refreshTimekeepingQueriesAfterPunch(queryClient)
    },
  })

  const tabs = [
    { icon: Gauge, label: 'Overview', path: '/time', visible: true, end: true },
    { icon: UserRound, label: 'My Time', path: '/time/my-time', visible: canAccessRoute('/time/my-time', session) },
    { icon: UsersRound, label: 'Team', path: '/time/team', visible: teamAllowed },
    { icon: ListChecks, label: 'Review Queue', path: '/time/review', visible: reviewAllowed },
    { icon: BriefcaseBusiness, label: 'Operations', path: '/time/operations', visible: operationsAllowed },
    { icon: ClipboardCheck, label: 'Accountability', path: '/time/accountability', visible: accountabilityAllowed },
  ].filter((tab) => tab.visible)

  function record(kind: TimeEventKind) {
    if (!punchAllowed || !dashboard || dashboardQuery.isError || punchLock.current || punchMutation.isPending) return
    if (kind === 'clock_in' && !plan?.target) return
    if (kind === 'clock_in' && plan?.resume && !window.confirm('Resume work on the same shift? This starts a new time segment and keeps your previous punches.')) return
    punchLock.current = true
    punchMutation.mutate({
      kind,
      shiftId: kind === 'clock_in' ? plan?.target?.shiftId : undefined,
    })
  }

  return (
    <section className="time-workspace-shell">
      <header className="time-workspace-header">
        <div>
          <p className="eyebrow">SygShift Time</p>
          <h1>Time &amp; Attendance</h1>
        </div>
        {ownTimeAllowed ? (
          <section aria-label="Current time clock" className={`time-workspace-clock time-workspace-clock--${state}`}>
            <div className="time-workspace-clock__status">
              {state === 'working' ? <Timer aria-hidden="true" size={22} /> : state === 'on_break' ? <Coffee aria-hidden="true" size={22} /> : <Clock3 aria-hidden="true" size={22} />}
              <div>
                <span>Clock status</span>
                <strong>{dashboardQuery.isError ? 'Status unavailable' : !dashboard ? 'Loading clock status...' : state === 'working' ? 'Clocked in' : state === 'on_break' ? 'On break' : 'Off clock'}</strong>
              </div>
              <TimeStatusBadge tone={state === 'working' ? 'good' : state === 'on_break' ? 'warning' : 'neutral'}>
                {state === 'working' ? 'Working' : state === 'on_break' ? 'Break' : !plan || dashboardQuery.isError ? 'Unavailable' : plan.missing ? 'Off duty' : plan.target ? 'Ready' : 'Choose shift'}
              </TimeStatusBadge>
            </div>
            {state === 'off_clock' && plan && !plan.missing && employeeTimeZone ? (
              <label className="time-workspace-clock__shift">
                <span>Clock into</span>
                <span className="clock-shift-picker">
                  <select
                    aria-label="Shift for clock in"
                    title={plan.target ? shiftDetails(plan.target, employeeTimeZone) : 'Choose shift'}
                    disabled={punchMutation.isPending}
                    onChange={(event) => setSelectedShiftId(event.target.value || null)}
                    value={plan.target?.shiftId ?? ''}
                  >
                    {plan.choices.shifts.length > 1 ? <option value="">Choose shift</option> : null}
                    {plan.choices.shifts.map((shift) => (
                      <option key={shift.assignmentId} value={shift.shiftId} title={shiftDetails(shift, employeeTimeZone)}>
                        {compactShiftOption(shift, employeeTimeZone)}
                      </option>
                    ))}
                    {plan.upcoming && <option disabled value="upcoming">
                      Too early · {compactShiftOption(plan.upcoming, employeeTimeZone)}
                    </option>}
                  </select>
                  <span className="clock-shift-picker__display" aria-hidden="true">
                    {plan.target ? compactShiftOption(plan.target, employeeTimeZone) : 'Choose shift'}
                    <ChevronDown size={18} />
                  </span>
                </span>
                {plan.target && <small className="clock-shift-details">{shiftDetails(plan.target, employeeTimeZone)}</small>}
                {plan.upcoming && <UpcomingShiftNotice shift={plan.upcoming} timeZone={employeeTimeZone} />}
              </label>
            ) : plan?.missing && employeeTimeZone && punchAllowed && !dashboardQuery.isError ? (
              <ClockInAvailability plan={plan} timeZone={employeeTimeZone} />
            ) : currentShift ? (
              <span className="time-workspace-clock__current">{shiftLabel(currentShift)}</span>
            ) : null}
            <div className="time-workspace-clock__actions">
              {nextKinds.map((kind) => (
                <TimeButton
                  aria-describedby={punchAllowed && !dashboardQuery.isError && (kind === 'break_start' || kind === 'break_end') ? 'workspace-break-policy' : undefined}
                  disabled={!punchAllowed || !dashboard || dashboardQuery.isError || (kind === 'clock_in' && !plan?.target)}
                  key={kind}
                  loading={punchMutation.isPending}
                  onClick={() => record(kind)}
                  variant={kind === 'clock_out' ? 'danger' : 'primary'}
                >
                  {kind === 'clock_in' ? clockInLabel : actionLabels[kind]}
                </TimeButton>
              ))}
            </div>
            {dashboard && !dashboardQuery.isError && state !== 'off_clock' && punchAllowed && <BreakPolicyNotice id="workspace-break-policy" onBreak={state === 'on_break'} />}
            {dashboard && !dashboardQuery.isError && state !== 'off_clock' && <LiveClockDurations dashboard={dashboard} receivedAt={dashboardQuery.dataUpdatedAt} />}
          </section>
        ) : null}
      </header>

      {punchMutation.isError && !isEarlyClockInBlockedError(punchMutation.error) ? (
        <div className="time-workspace-clock-error" role="alert">
          <ShieldAlert aria-hidden="true" size={20} />
          <span>{punchMutation.error instanceof Error ? punchMutation.error.message : 'The time action could not be completed.'}</span>
          {plan && !plan.missing && state === 'off_clock' && employeeTimeZone && punchAllowed ? (
            <ClockInAvailability plan={plan} timeZone={employeeTimeZone} refused />
          ) : null}
        </div>
      ) : punchMutation.isSuccess ? (
        <div className="sr-only" aria-live="polite"><CheckCircle2 aria-hidden="true" /> Time clock updated.</div>
      ) : dashboardQuery.isError ? (
        <div className="time-workspace-clock-error" role="alert">
          <AlertTriangle aria-hidden="true" size={20} />
          <span>Your clock status could not be loaded. Other authorized time tools remain available.</span>
          <TimeButton onClick={() => void dashboardQuery.refetch()}>Retry clock status</TimeButton>
        </div>
      ) : null}
      {earlyClockIn.acknowledged ? <EarlyClockInAcknowledgmentNotice details={earlyClockIn.acknowledged} /> : null}

      {location.state?.fromTimeTools && <p className="form-note" role="status">
        {location.pathname === '/time/team'
          ? 'Time Tools now opens Team Attendance. Find an employee to review their timecard.'
          : 'Time Tools now opens My Time. Choose a punch to request a correction.'}
      </p>}
      <nav aria-label="Time and Attendance sections" className="time-workspace-tabs">
        {tabs.map((tab) => {
          const Icon = tab.icon
          return (
            <NavLink
              className={({ isActive }) => (isActive || (tab.path === '/time/review' && reviewQueuePathActive)) ? 'time-workspace-tab time-workspace-tab--active' : 'time-workspace-tab'}
              end={tab.end}
              key={tab.path}
              state={{ from: location.pathname }}
              to={tab.path}
            >
              <Icon aria-hidden="true" size={18} />
              <span>{tab.label}</span>
            </NavLink>
          )
        })}
      </nav>

      <div className="time-workspace-content">
        <Outlet context={session} />
      </div>
      {earlyClockIn.restriction ? (
        <EarlyClockInWarningDialog
          details={earlyClockIn.restriction}
          onAcknowledge={earlyClockIn.acknowledge}
        />
      ) : null}
    </section>
  )
}
