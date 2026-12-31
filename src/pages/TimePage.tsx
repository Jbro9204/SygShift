import { useEffect, useEffectEvent, useMemo, useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, useSearchParams } from 'react-router-dom'
import {
  Archive,
  BadgeCheck,
  CalendarClock,
  CheckCircle2,
  CircleAlert,
  Clock3,
  Coffee,
  Download,
  FileClock,
  FileWarning,
  History,
  LockKeyhole,
  Pencil,
  ShieldAlert,
  Timer,
  UserRound,
} from 'lucide-react'
import { DataStatePanel } from '../components/DataStatePanel'
import { ModalDialog } from '../components/ModalDialog'
import {
  EarlyClockInAcknowledgmentNotice,
  EarlyClockInWarningDialog,
} from '../components/EarlyClockInWarningDialog'
import { canAccessRoute } from '../app/accessPolicy'
import { shiftDisplayTitle, shiftRequirementLabel } from '../lib/shiftDisplay'
import {
  activeTimeState,
  createPayrollExportBatch,
  correctTimeRecordPayrollCategory,
  correctTimeRecordWorkType,
  selfClockInPlan,
  getLiveTimeRoster,
  getOwnTimekeepingReview,
  getPayrollExportHistory,
  getTeamAttendanceSummary,
  getTimeMaintenanceLocationOptions,
  getTimeMaintenanceShiftOptions,
  shiftOptionsForOperationalDate,
  getTimeMaintenance,
  getTimekeepingDashboard,
  getTimekeepingReview,
  isEarlyClockInBlockedError,
  nextTimeEventKinds,
  payrollCategoryAllocation,
  payrollCategoryLabel,
  payrollHours,
  reconcileTimecardPunch,
  recordTimeEvent,
  restoreTimecardPunch,
  reviewRowsToPayrollSummaryCsv,
  reviewTimeEventCorrection,
  sortTimeMaintenanceEmployees,
  summarizeOperationalRowsByEmployee,
  summarizePayrollRowsByEmployee,
  supervisorCorrectTimeEvent,
  supervisorRecordTimeEvent,
  supervisorUpdateTimeEventSitePost,
  supervisorUpdateTimeEventLocation,
  verifiedTimekeepingBaseline,
  type PendingCorrection,
  type LiveTimeRosterRow,
  type PayrollCategory,
  type PayrollExportBatch,
  type PayrollEmployeeSummary,
  type TeamAttendanceSummaryRow,
  type TimeMaintenanceEvent,
  type TimeMaintenanceLocationOption,
  type TimeMaintenanceShiftOption,
  type TimeEventKind,
  type TimekeepingDashboard,
  type TimekeepingEvent,
  type TimekeepingReview,
  type TimekeepingReviewRow,
  type TimekeepingShift,
  type TimekeepingState,
  type WorkType,
} from '../data/timekeeping'
import { getSessionContext } from '../data/auth'
import { getTimekeepingOperationsWorkspace, zonedLocalDateTimeToUtc } from '../data/timeOperations'
import { isSupabaseConfigured } from '../lib/supabase'
import { formatDualTime, formatOperationalDateTime, formatReviewPunch, OPERATIONAL_TIME_ZONE, operationalToday } from '../lib/time'
import { personalDisplayTimeZone } from '../lib/usTimeZones'
import { TimeCommandCenterPage } from '../time/TimeCommandCenterPage'
import { ZonedTimeOccurrenceChoice } from '../time/ZonedDateTimeField'
import { payrollLockBlocker, workedTimePayrollReview } from '../time/timePayroll'
import { hasPunchConflict, isPartialPayrollWeek, partialWeekWarning } from '../time/payrollEvidence'
import { currentPayrollWeek, formatUsDateKey } from '../time/timeRules'
import { shouldRetryTimekeepingReview, timekeepingReviewErrorMessage, validTimeReviewPeriod } from '../time/timekeepingReviewRetry'
import { adjacentOperationalDate, recommendedManualPunchTimestamp } from '../time/manualPunchWorkday'
import { TimecardChangePreview, TimecardTimeline } from '../time/TimecardTimeline'
import { ScheduledTimecards } from '../time/ScheduledTimecards'
import { useWorkdayAssignments } from '../time/assignmentRepair'
import { PunchEditHistory } from '../time/PunchEditHistory'
import { missingEndpoint, previewTimecard, resolveDraftInstant, timecardGroups, timecardShiftId } from '../time/timecardPreview'
import { exactExceptionPunch, exceptionPunchCandidates, needsExceptionPunchPicker, punchSourceLabel, reviewPunchEvidence } from '../time/exceptionPunchFocus'
import {
  canCreateManualTimeEntry,
  canExportPayroll as sessionCanExportPayroll,
  canManageTime as sessionCanManageTime,
  canUseOwnTimeClock,
  canViewOwnTime,
} from '../time/timePermissions'
import { applyTimeEventToCachedDashboards, refreshTimekeepingQueriesAfterPunch } from '../time/timeQuerySync'
import { useEarlyClockInRestriction } from '../time/useEarlyClockInRestriction'
import { ClockInAvailability } from '../time/ClockInAvailability'

const actionLabels: Record<TimeEventKind, string> = {
  clock_in: 'Clock in',
  break_start: 'Start break',
  break_end: 'End break',
  clock_out: 'Clock out',
}

const eventLabels: Record<TimeEventKind, string> = {
  clock_in: 'Clocked in',
  break_start: 'Break started',
  break_end: 'Break ended',
  clock_out: 'Clocked out',
}

const rowKindLabels: Record<TimekeepingReviewRow['rowKind'], string> = {
  salary_default: 'Salary default',
  time_event: 'Time clock',
}

const stateCopy: Record<TimekeepingState, { title: string; body: string }> = {
  off_clock: {
    title: 'You are currently off the clock.',
    body: 'Choose the correct assigned shift when one is available. If no shift is listed, the punch is recorded as unscheduled time for supervisor review.',
  },
  working: {
    title: 'You are clocked in.',
    body: 'You can start a break or clock out. The official time is recorded by the secure server.',
  },
  on_break: {
    title: 'You are on break.',
    body: 'End the break before clocking out so payroll can calculate the paid and unpaid time correctly.',
  },
}

function formatDateKey(date: Date): string {
  return new Intl.DateTimeFormat('en-CA', {
    day: '2-digit',
    month: '2-digit',
    timeZone: OPERATIONAL_TIME_ZONE,
    year: 'numeric',
  }).format(date)
}

function payrollWeekRange(dateKey: string): { fromDate: string; throughDate: string } {
  const [year, month, day] = dateKey.split('-').map(Number)
  const date = new Date(year, month - 1, day, 12)
  const start = new Date(date)
  start.setDate(date.getDate() - date.getDay())
  const end = new Date(start)
  end.setDate(start.getDate() + 6)
  return {
    fromDate: formatDateKey(start),
    throughDate: formatDateKey(end),
  }
}

function isPayrollRowReady(row: TimekeepingReviewRow): boolean {
  return row.payrollReady && !row.mixedPayrollCategories
}

function formatTime(value: string, timeZone = OPERATIONAL_TIME_ZONE): string {
  return formatDualTime(value, { includeTimeZoneName: true, timeZone })
}

function formatDate(value: string): string {
  return new Intl.DateTimeFormat('en-US', {
    day: '2-digit',
    month: '2-digit',
    timeZone: OPERATIONAL_TIME_ZONE,
    weekday: 'short',
    year: 'numeric',
  }).format(new Date(value))
}

function formatDateOnly(value: string): string {
  return new Intl.DateTimeFormat('en-US', {
    day: '2-digit',
    month: '2-digit',
    timeZone: OPERATIONAL_TIME_ZONE,
    year: 'numeric',
  }).format(new Date(`${value}T12:00:00`))
}

function dateInputValue(value: string): string {
  return new Intl.DateTimeFormat('en-CA', {
    day: '2-digit',
    month: '2-digit',
    timeZone: OPERATIONAL_TIME_ZONE,
    year: 'numeric',
  }).format(new Date(value))
}

function timeInputValue(value: string): string {
  const parts = new Intl.DateTimeFormat('en-US', {
    hour: '2-digit',
    hourCycle: 'h23',
    minute: '2-digit',
    timeZone: OPERATIONAL_TIME_ZONE,
  }).formatToParts(new Date(value))
  const hour = parts.find((part) => part.type === 'hour')?.value ?? '00'
  const minute = parts.find((part) => part.type === 'minute')?.value ?? '00'
  return `${hour}:${minute}`
}

function shortDigest(digest: string): string {
  return `${digest.slice(0, 10)}…${digest.slice(-6)}`
}

function shiftTitle(shift: TimekeepingShift): string {
  return shiftDisplayTitle(shift)
}

function shiftLocation(shift: TimekeepingShift): string {
  return [shift.siteCode, shift.siteName ?? shift.locationName].filter(Boolean).join(' · ') || 'Location pending'
}

function sitePostOptionTitle(option: TimeMaintenanceShiftOption): string {
  const site = [option.siteCode, option.siteName ?? option.locationName].filter(Boolean).join(' · ') || option.locationName
  const post = option.postName ?? option.eventName
  if (!post || post === site) return `${site} - Site`
  return `${site} - ${post}`
}

function sitePostOptionSchedule(option: TimeMaintenanceShiftOption): string {
  const assignedNames = option.assignedEmployees.map((employee) => employee.name).join(', ')
  const assignedText = assignedNames ? ` · assigned: ${assignedNames}` : ' · open/unassigned'
  return `${formatDate(option.startsAt)} · ${formatTime(option.startsAt, option.timeZone)} - ${formatTime(option.endsAt, option.timeZone)} · ${option.scheduleStatus} r${option.scheduleRevision}${assignedText}`
}

function activeShift(dashboard: TimekeepingDashboard): TimekeepingShift | null {
  const activeShiftId = dashboard.lastEvent?.shiftId
  if (!activeShiftId) return null
  return dashboard.eligibleShifts.find((shift) => shift.shiftId === activeShiftId) ?? null
}

function maintenanceEventLabel(event: TimeMaintenanceEvent): string {
  return eventLabels[event.kind]
}

function MaintenanceEventStatus({ event }: { event: TimeMaintenanceEvent }) {
  if (event.voided) return <span className="payroll-status payroll-status--hold">Voided</span>
  if (event.pendingCorrectionCount > 0) return <span className="payroll-status payroll-status--hold">Correction pending</span>
  if (event.latestAction === 'site_post_update') return <span className="payroll-status payroll-status--ready">Site/Post fixed</span>
  if (event.latestAction === 'time_adjust') return <span className="payroll-status payroll-status--ready">Adjusted</span>
  if (event.latestAction === 'punch_type_update') return <span className="payroll-status payroll-status--ready">Punch type fixed</span>
  if (event.latestAction === 'manual_add') return <span className="payroll-status payroll-status--ready">Manual</span>
  if (event.latestAction === 'location_update') return <span className="payroll-status payroll-status--ready">Location fixed</span>
  if (event.latestAction === 'work_type_update') return <span className="payroll-status payroll-status--ready">Time category fixed</span>
  if (event.latestAction === 'automatic_clock_out') return <span className="payroll-status payroll-status--hold">Auto clock-out</span>
  if (event.latestAction) return <span className="payroll-status payroll-status--ready">Updated</span>
  return <span className="payroll-status payroll-status--ready">Active</span>
}

export interface TimeMaintenanceFocusRequest {
  employeeId: string
  shiftId?: string | null
  locationName?: string
  fromDate: string
  throughDate: string
  requestId: number
  eventIds?: string[]
  punchConflictEventIds?: string[]
  scheduledStartsAt?: string | null
  scheduledEndsAt?: string | null
  exceptionCodes?: string[]
}

const MANUAL_SITE_POST_OPTION = '__manual_site_post__'
const ACTIVE_SITE_POST_OPTION_PREFIX = '__active_site_post__:'

function activeSitePostOptionValue(postId: string): string {
  return `${ACTIVE_SITE_POST_OPTION_PREFIX}${postId}`
}

function activeSitePostOptionId(value: string): string | null {
  return value.startsWith(ACTIVE_SITE_POST_OPTION_PREFIX)
    ? value.slice(ACTIVE_SITE_POST_OPTION_PREFIX.length)
    : null
}

function activeSitePostOptionTitle(option: TimeMaintenanceLocationOption): string {
  const site = [option.siteCode, option.siteName].filter(Boolean).join(' · ')
  return `${site} - ${option.postName}`
}

function activeSitePostLocationName(option: TimeMaintenanceLocationOption): string {
  return option.siteName === option.postName
    ? option.siteName
    : `${option.siteName} / ${option.postName}`
}

interface TimeMaintenanceOverviewRow {
  employeeId: string
  employeeName: string
  username: string
  employmentType: TeamAttendanceSummaryRow['employmentType']
  role: TeamAttendanceSummaryRow['role']
  clockState: TimekeepingState
  liveStatusSince: string | null
  currentLocation: string
  firstClockIn: string | null
  lastClockOut: string | null
  eventCount: number
  scheduledShiftCount: number
  scheduledSummary: string
  paidMinutes: number
  breakMinutes: number
  overtimeMinutes: number
  workedShiftCount: number
  exceptionCount: number
  pendingCorrectionCount: number
}

function maintenanceClockLabel(state: TimekeepingState): string {
  if (state === 'working') return 'Clocked in'
  if (state === 'on_break') return 'On break'
  return 'Off clock'
}

function maintenanceSummaryLocation(row: TeamAttendanceSummaryRow, live: LiveTimeRosterRow | undefined): string {
  const liveLocation = live
    ? [live.siteCode, live.siteName, live.postName ?? live.eventName].filter(Boolean).join(' / ')
      || live.locationName
    : null

  return liveLocation
    || [row.scheduledSiteCode, row.scheduledSiteName, row.scheduledPostName ?? row.scheduledEventName].filter(Boolean).join(' / ')
    || row.scheduledLocationName
    || 'No location in range'
}

function maintenanceScheduledSummary(row: TeamAttendanceSummaryRow): string {
  if (row.scheduledShiftCount === 0) return 'No scheduled shifts in range'
  const location = [row.scheduledSiteCode, row.scheduledSiteName, row.scheduledPostName ?? row.scheduledEventName].filter(Boolean).join(' / ')
    || row.scheduledLocationName
    || 'Scheduled location'
  return `${row.scheduledShiftCount} scheduled · ${location}`
}

function buildTimeMaintenanceOverviewRows(
  attendanceRows: TeamAttendanceSummaryRow[],
  payrollSummaries: PayrollEmployeeSummary[],
  pendingCorrections: PendingCorrection[],
  liveRosterRows: LiveTimeRosterRow[],
): TimeMaintenanceOverviewRow[] {
  const payrollByEmployee = new Map(payrollSummaries.map((summary) => [summary.employeeId, summary]))
  const attendanceByEmployee = new Map(attendanceRows.map((row) => [row.employeeId, row]))
  const liveByEmployee = new Map(liveRosterRows.map((row) => [row.employeeId, row]))
  const pendingByEmployee = new Map<string, number>()

  for (const correction of pendingCorrections) {
    pendingByEmployee.set(correction.employeeId, (pendingByEmployee.get(correction.employeeId) ?? 0) + 1)
  }

  const rows = new Map<string, TimeMaintenanceOverviewRow>()

  for (const attendance of attendanceRows) {
    const payroll = payrollByEmployee.get(attendance.employeeId)
    const live = liveByEmployee.get(attendance.employeeId)
    rows.set(attendance.employeeId, {
      breakMinutes: payroll?.breakMinutes ?? 0,
      clockState: live?.status ?? 'off_clock',
      currentLocation: maintenanceSummaryLocation(attendance, live),
      employeeId: attendance.employeeId,
      employeeName: attendance.employeeName,
      employmentType: attendance.employmentType,
      eventCount: attendance.eventCount,
      exceptionCount: payroll?.exceptionCount ?? 0,
      firstClockIn: attendance.firstClockIn,
      lastClockOut: attendance.lastClockOut,
      liveStatusSince: live?.statusSince ?? null,
      overtimeMinutes: payroll?.overtimeMinutes ?? 0,
      paidMinutes: payroll?.paidMinutes ?? 0,
      pendingCorrectionCount: pendingByEmployee.get(attendance.employeeId) ?? 0,
      role: attendance.role,
      scheduledShiftCount: attendance.scheduledShiftCount,
      scheduledSummary: maintenanceScheduledSummary(attendance),
      username: attendance.username,
      workedShiftCount: payroll?.workedShiftCount ?? 0,
    })
  }

  for (const payroll of payrollSummaries) {
    if (rows.has(payroll.employeeId)) continue
    const attendance = attendanceByEmployee.get(payroll.employeeId)
    const live = liveByEmployee.get(payroll.employeeId)
    rows.set(payroll.employeeId, {
      breakMinutes: payroll.breakMinutes,
      clockState: live?.status ?? 'off_clock',
      currentLocation: attendance ? maintenanceSummaryLocation(attendance, live) : live?.locationName ?? 'Time clock activity',
      employeeId: payroll.employeeId,
      employeeName: payroll.employeeName,
      employmentType: payroll.employmentType,
      eventCount: attendance?.eventCount ?? 0,
      exceptionCount: payroll.exceptionCount,
      firstClockIn: attendance?.firstClockIn ?? null,
      lastClockOut: attendance?.lastClockOut ?? null,
      liveStatusSince: live?.statusSince ?? null,
      overtimeMinutes: payroll.overtimeMinutes,
      paidMinutes: payroll.paidMinutes,
      pendingCorrectionCount: pendingByEmployee.get(payroll.employeeId) ?? 0,
      role: payroll.role,
      scheduledShiftCount: attendance?.scheduledShiftCount ?? 0,
      scheduledSummary: attendance ? maintenanceScheduledSummary(attendance) : 'No scheduled shifts in range',
      username: payroll.username,
      workedShiftCount: payroll.workedShiftCount,
    })
  }

  return [...rows.values()].sort((left, right) => {
    const stateWeight: Record<TimekeepingState, number> = { working: 0, on_break: 1, off_clock: 2 }
    const stateCompare = stateWeight[left.clockState] - stateWeight[right.clockState]
    if (stateCompare !== 0) return stateCompare
    return left.employeeName.localeCompare(right.employeeName, undefined, { sensitivity: 'base' })
  })
}

export function TimeMaintenanceWorkbench({
  defaultPeriod,
  defaultDate,
  focusRequest,
  headingEyebrow = 'Time maintenance',
  headingSummary = 'Search an employee, review their punches, add missing events, and correct mistakes without erasing the original history.',
  headingTitle = 'Work employee time records',
  initialEmployeeId,
  lockEmployeeFilter = false,
  onClose,
  onSaved,
  onPeriodChange,
}: {
  defaultPeriod?: { fromDate: string; throughDate: string }
  defaultDate: string
  focusRequest: TimeMaintenanceFocusRequest | null
  headingEyebrow?: string
  headingSummary?: string
  headingTitle?: string
  initialEmployeeId?: string
  lockEmployeeFilter?: boolean
  onClose?: () => void
  onSaved?: (message: string) => void
  onPeriodChange?: (period: { fromDate: string; throughDate: string }) => void
}) {
  const queryClient = useQueryClient()
  const sessionQuery = useQuery({
    enabled: isSupabaseConfigured,
    queryFn: getSessionContext,
    queryKey: ['session-context'],
  })
  const canOpenReviewQueue = canAccessRoute('/time/review', sessionQuery.data)
  const [params] = useSearchParams()
  const workbenchRef = useRef<HTMLElement | null>(null)
  const defaultMaintenancePeriod = useMemo(() => defaultPeriod ?? currentPayrollWeek(), [defaultPeriod])
  const [fromDate, setFromDate] = useState(defaultMaintenancePeriod.fromDate)
  const [throughDate, setThroughDate] = useState(defaultMaintenancePeriod.throughDate)
  const [employeeId, setEmployeeId] = useState(focusRequest?.employeeId ?? initialEmployeeId ?? '')
  const addEmployeeId = employeeId
  const addFormRef = useRef<HTMLFormElement>(null)
  const savingPunch = useRef(false)
  const focusedDay = lockEmployeeFilter && focusRequest?.fromDate === focusRequest?.throughDate ? focusRequest?.fromDate : undefined
  const initialDay = focusedDay ?? (defaultDate >= fromDate && defaultDate <= throughDate ? defaultDate : fromDate || defaultDate)
  const [addKind, setAddKind] = useState<TimeEventKind>('clock_in')
  const [addDate, setAddDate] = useState(initialDay)
  const [addOperationalDate, setAddOperationalDate] = useState(initialDay)
  const [addTime, setAddTime] = useState('08:00')
  const [addOriginalInstant, setAddOriginalInstant] = useState<string | undefined>()
  const [addReason, setAddReason] = useState('')
  const [addShiftId, setAddShiftId] = useState<string | null>(focusRequest?.shiftId ?? null)
  const [addLocationPostId, setAddLocationPostId] = useState<string | null>(null)
  const [addManualLocation, setAddManualLocation] = useState('')
  const [addUsesManualLocation, setAddUsesManualLocation] = useState(false)
  const [addContext, setAddContext] = useState<string | null>(null)
  const [addSuccessMessage, setAddSuccessMessage] = useState<string | null>(null)
  const [selectedEvent, setSelectedEvent] = useState<TimeMaintenanceEvent | null>(null)
  const [pickedCandidateId, setPickedCandidateId] = useState<string | null>(null)
  const [correctionMode, setCorrectionMode] = useState<'adjust' | 'void' | 'site_post' | 'work_type' | 'payroll_category' | 'move' | 'restore'>('adjust')
  const [moveDay, setMoveDay] = useState(initialDay)
  const [confirmedChange, setConfirmedChange] = useState(false)
  const [addOccurrence, setAddOccurrence] = useState<string>()
  const [correctionOccurrence, setCorrectionOccurrence] = useState<string>()
  const [correctionResult, setCorrectionResult] = useState('')
  const [correctionDate, setCorrectionDate] = useState(defaultDate)
  const [correctionTime, setCorrectionTime] = useState('08:00')
  const [correctionKind, setCorrectionKind] = useState<TimeEventKind>('clock_in')
  const [correctionShiftId, setCorrectionShiftId] = useState('')
  const [correctionManualLocation, setCorrectionManualLocation] = useState('')
  const [correctionReason, setCorrectionReason] = useState('')
  const [correctionWorkType, setCorrectionWorkType] = useState<WorkType>('post')
  const [correctionPayrollCategory, setCorrectionPayrollCategory] = useState<PayrollCategory>('regular')
  const showOverview = !lockEmployeeFilter && employeeId === ''
  // A correction drawer needs the employee's ledger, not a second team-wide
  // review. Keep verified totals available on demand for that exact workday.
  const validPeriod = validTimeReviewPeriod(fromDate, throughDate)
  const [requestedTotals, setRequestedTotals] = useState('')
  const totalsScope = employeeId + ':' + fromDate + ':' + throughDate
  const showTotals = !focusedDay || requestedTotals === totalsScope
  const overviewSummaryQuery = useQuery({
    enabled: isSupabaseConfigured && validPeriod && showTotals,
    queryKey: ['time-maintenance-overview', fromDate, throughDate],
    queryFn: () => getTeamAttendanceSummary({ fromDate, throughDate }),
    refetchInterval: 30_000,
  })
  const liveRosterQuery = useQuery({
    enabled: isSupabaseConfigured && validPeriod && showOverview,
    queryKey: ['live-time-roster'],
    queryFn: getLiveTimeRoster,
    refetchInterval: 15_000,
  })
  const overviewReviewQuery = useQuery({
    enabled: isSupabaseConfigured && validPeriod && showTotals,
    queryKey: ['time-maintenance-review-summary', fromDate, throughDate],
    queryFn: () => getTimekeepingReview({ fromDate, throughDate }),
    retry: shouldRetryTimekeepingReview,
    staleTime: 30_000,
  })
  const conflictDay = focusRequest?.punchConflictEventIds?.length && focusRequest.employeeId === employeeId
    ? focusRequest.fromDate : null
  const maintenanceFrom = conflictDay ? adjacentOperationalDate(conflictDay, -1) : fromDate
  const maintenanceThrough = conflictDay ? adjacentOperationalDate(conflictDay, 1) : throughDate
  const maintenanceQuery = useQuery({
    enabled: validPeriod && (!lockEmployeeFilter || employeeId !== ''),
    queryKey: ['time-maintenance', maintenanceFrom, maintenanceThrough, employeeId || null],
    queryFn: () => getTimeMaintenance({ employeeId: employeeId || null, fromDate: maintenanceFrom, throughDate: maintenanceThrough }),
    refetchInterval: 30_000,
  })
  const shiftOptionsEmployeeId = selectedEvent?.employeeId ?? (employeeId || null)
  const targetDay = selectedEvent && correctionMode === 'move' ? moveDay : selectedEvent?.operationalDate ?? addOperationalDate
  const outsideRange = targetDay < maintenanceFrom || targetDay > maintenanceThrough
  const targetQuery = useQuery({
    enabled: Boolean(validPeriod && employeeId && targetDay && outsideRange),
    queryKey: ['time-maintenance', targetDay, targetDay, employeeId],
    queryFn: () => getTimeMaintenance({ employeeId, fromDate: targetDay, throughDate: targetDay }),
  })
  const addShiftOptionsQuery = useQuery({
    enabled: validPeriod && addEmployeeId !== '' && addOperationalDate !== '',
    queryKey: ['time-maintenance-add-shift-options', addOperationalDate, addEmployeeId],
    queryFn: () => getTimeMaintenanceShiftOptions({
      employeeId: addEmployeeId,
      fromDate: addOperationalDate,
      throughDate: addOperationalDate,
    }),
  })
  const manager = sessionQuery.data
  const reviewAssignments = Boolean(isSupabaseConfigured && validPeriod && employeeId && !conflictDay
    && addOperationalDate && !params.has('scope') && manager?.hasMfa && sessionCanManageTime(manager))
  // Site-local dates can differ from the Mountain workday by one day.
  const firstSiteDate = adjacentOperationalDate(addOperationalDate, -1)
  const lastSiteDate = adjacentOperationalDate(addOperationalDate, 1)
  const operations = useQuery({
    enabled: reviewAssignments,
    queryKey: ['time-operations-workspace', firstSiteDate, lastSiteDate, 'team', manager?.employeeId],
    queryFn: () => getTimekeepingOperationsWorkspace(firstSiteDate, lastSiteDate),
    refetchInterval: 30_000,
    retry: false,
  })
  const shiftOptionsQuery = useQuery({
    enabled: validPeriod && selectedEvent !== null && Boolean(targetDay),
    queryKey: ['time-maintenance-shift-options', targetDay, shiftOptionsEmployeeId],
    queryFn: () => getTimeMaintenanceShiftOptions({
      employeeId: shiftOptionsEmployeeId,
      fromDate: targetDay,
      throughDate: targetDay,
    }),
  })
  const locationOptionsQuery = useQuery({
    enabled: addEmployeeId !== '' || (selectedEvent !== null && correctionMode === 'site_post'),
    queryKey: ['time-maintenance-location-options'],
    queryFn: getTimeMaintenanceLocationOptions,
    staleTime: 5 * 60_000,
  })
  const refreshTimeQueries = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['time-maintenance'] }),
      queryClient.invalidateQueries({ queryKey: ['time-maintenance-overview'] }),
      queryClient.invalidateQueries({ queryKey: ['time-maintenance-review-summary'] }),
      queryClient.invalidateQueries({ queryKey: ['time-maintenance-shift-options'] }),
      queryClient.invalidateQueries({ queryKey: ['time-maintenance-add-shift-options'] }),
      queryClient.invalidateQueries({ queryKey: ['time-shift-repair'] }),
      queryClient.invalidateQueries({ queryKey: ['time-maintenance-location-options'] }),
      queryClient.invalidateQueries({ queryKey: ['time-payroll-review'] }),
      queryClient.invalidateQueries({ queryKey: ['timekeeping-review'] }),
      queryClient.invalidateQueries({ queryKey: ['my-time-review'] }),
      queryClient.invalidateQueries({ queryKey: ['time-command-review'] }),
      queryClient.invalidateQueries({ queryKey: ['live-time-roster'] }),
      queryClient.invalidateQueries({ queryKey: ['time-team-review'] }),
      queryClient.invalidateQueries({ queryKey: ['time-team-summary'] }),
      queryClient.invalidateQueries({ queryKey: ['time-exceptions-review'] }),
      queryClient.invalidateQueries({ queryKey: ['daily-attendance-review'] }),
      queryClient.invalidateQueries({ queryKey: ['time-operations-workspace'] }),
      queryClient.invalidateQueries({ queryKey: ['time-command-operations-workspace'] }),
      queryClient.invalidateQueries({ queryKey: ['time-event-correction-queue'] }),
      queryClient.invalidateQueries({ queryKey: ['time-command-dashboard'] }),
      queryClient.invalidateQueries({ queryKey: ['my-time-dashboard'] }),
      queryClient.invalidateQueries({ queryKey: ['my-timekeeping-review'] }),
      queryClient.invalidateQueries({ queryKey: ['time-command-attendance-summary'] }),
      queryClient.invalidateQueries({ queryKey: ['overview-metrics'] }),
      queryClient.invalidateQueries({ queryKey: ['timekeeping-dashboard'] }),
      queryClient.invalidateQueries({ queryKey: ['time-operations-shell-alerts'] }),
    ])
  }
  const addMutation = useMutation({
    mutationFn: (occurrenceInstant?: string) => {
      const activeLocation = locationOptionsQuery.data?.find((option) => option.postId === addLocationPostId) ?? null
      if (addLocationPostId && !activeLocation) {
        throw new Error('Choose an active Site/Post before saving this time event.')
      }
      return supervisorRecordTimeEvent({
        effectiveAt: zonedLocalDateTimeToUtc(`${addDate}T${addTime}`, OPERATIONAL_TIME_ZONE, {
          occurrenceInstant,
          originalInstant: addOriginalInstant,
          originalTimeZone: OPERATIONAL_TIME_ZONE,
        }),
        employeeId: addEmployeeId,
        kind: addKind,
        locationName: activeLocation
          ? activeSitePostLocationName(activeLocation)
          : addUsesManualLocation ? addManualLocation.trim() : null,
        reason: addReason.trim(),
        shiftId: activeLocation || addUsesManualLocation ? null : addShiftId,
        timeZone: activeLocation?.timeZone ?? 'America/Denver',
      })
    },
    onSuccess: async (savedEvent) => {
      setAddReason('')
      setAddContext(null)
      const message = savedEvent.automaticClockOutAt
        ? `Clock-in saved. SygShift also added the scheduled clock-out at ${formatTime(savedEvent.automaticClockOutAt, 'America/Denver')}. Do not add another clock-out for this work session.`
        : `${actionLabels[savedEvent.kind]} saved. Check the updated timecard before entering another punch.`
      setAddSuccessMessage(message)
      await refreshTimeQueries()
      onSaved?.(message)
    },
    onError: refreshTimeQueries,
    onSettled: () => { savingPunch.current = false },
  })
  const correctionMutation = useMutation<unknown, Error, string | undefined>({
    mutationFn: (occurrenceInstant?: string) => {
      if (!selectedEvent) throw new Error('Select a time event first.')
      if (correctionMode === 'move' || correctionMode === 'restore') {
        const input = {
          eventId: selectedEvent.id,
          expectedAt: selectedEvent.effectiveAt,
          expectedShiftId: selectedEvent.shiftId,
          newAt: zonedLocalDateTimeToUtc(`${correctionDate}T${correctionTime}`, OPERATIONAL_TIME_ZONE, {
            occurrenceInstant, originalInstant: selectedEvent.effectiveAt, originalTimeZone: OPERATIONAL_TIME_ZONE,
          }),
          reason: correctionReason.trim(),
        }
        if (correctionMode === 'restore') return restoreTimecardPunch(input)
        return reconcileTimecardPunch({ ...input, shiftId: correctionShiftId, expectedKind: selectedEvent.kind })
      }
      if (correctionMode === 'site_post') {
        if (correctionShiftId === MANUAL_SITE_POST_OPTION) {
          return supervisorUpdateTimeEventLocation({
            locationName: correctionManualLocation.trim(),
            reason: correctionReason.trim(),
            timeEventId: selectedEvent.id,
            timeZone: selectedEvent.timeZone,
          })
        }
        const activePostId = activeSitePostOptionId(correctionShiftId)
        if (activePostId) {
          const activeLocation = locationOptionsQuery.data?.find((option) => option.postId === activePostId)
          if (!activeLocation) throw new Error('Choose an active Site/Post before saving this correction.')
          return supervisorUpdateTimeEventLocation({
            locationName: activeSitePostLocationName(activeLocation),
            reason: correctionReason.trim(),
            timeEventId: selectedEvent.id,
            timeZone: activeLocation.timeZone,
          })
        }
        return supervisorUpdateTimeEventSitePost({
          reason: correctionReason.trim(),
          shiftId: correctionShiftId,
          timeEventId: selectedEvent.id,
        })
      }
      if (correctionMode === 'work_type') {
        return correctTimeRecordWorkType({
          reason: correctionReason.trim(),
          timeEventId: selectedEvent.id,
          workType: correctionWorkType,
        })
      }
      if (correctionMode === 'payroll_category') {
        return correctTimeRecordPayrollCategory({
          payrollCategory: correctionPayrollCategory,
          reason: correctionReason.trim(),
          timeEventId: selectedEvent.id,
        })
      }
      return supervisorCorrectTimeEvent({
        expectedAt: selectedEvent.effectiveAt,
        expectedKind: selectedEvent.kind,
        reason: correctionReason.trim(),
        replacementKind: correctionMode === 'adjust' ? correctionKind : null,
        replacementTime: correctionMode === 'adjust' ? zonedLocalDateTimeToUtc(`${correctionDate}T${correctionTime}`, OPERATIONAL_TIME_ZONE, {
          occurrenceInstant,
          originalInstant: selectedEvent.effectiveAt,
          originalTimeZone: OPERATIONAL_TIME_ZONE,
        }) : null,
        timeEventId: selectedEvent.id,
        voided: correctionMode === 'void',
      })
    },
    onSuccess: async () => {
      const message = correctionMode === 'void' ? 'Punch voided. Original evidence retained.'
        : correctionMode === 'move' ? 'Punch moved. Review both shifts and payroll.'
          : correctionMode === 'restore' ? 'Replacement punch saved. The void remains in the audit history.'
            : 'Correction saved. Review the updated hours and any outstanding findings.'
      setCorrectionResult(message)
      await refreshTimeQueries()
      setSelectedEvent(null)
      setCorrectionShiftId('')
      setCorrectionManualLocation('')
      setCorrectionReason('')
      onSaved?.(message)
    },
    onError: refreshTimeQueries,
    onSettled: () => { savingPunch.current = false },
  })
  const maintenance = maintenanceQuery.data
  const events = maintenance?.events ?? []
  const employees = useMemo(
    () => sortTimeMaintenanceEmployees(maintenance?.employees ?? []),
    [maintenance?.employees],
  )
  const overviewPayrollSummaries = useMemo(() => {
    const workedReview = workedTimePayrollReview(overviewReviewQuery.data)
    return summarizePayrollRowsByEmployee(workedReview?.rows ?? [])
  }, [overviewReviewQuery.data])
  const overviewOperationalSummaries = useMemo(() => {
    const workedReview = workedTimePayrollReview(overviewReviewQuery.data)
    return summarizeOperationalRowsByEmployee(workedReview?.rows ?? [], { fromDate, throughDate })
  }, [fromDate, overviewReviewQuery.data, throughDate])
  const overviewRows = useMemo(() => buildTimeMaintenanceOverviewRows(
    overviewSummaryQuery.data?.rows ?? [],
    overviewOperationalSummaries,
    overviewReviewQuery.data?.pendingCorrections ?? [],
    liveRosterQuery.data?.rows ?? [],
  ), [liveRosterQuery.data?.rows, overviewOperationalSummaries, overviewReviewQuery.data?.pendingCorrections, overviewSummaryQuery.data?.rows])
  const selectedAttendanceSummary = useMemo(
    () => overviewSummaryQuery.data?.rows.find((row) => row.employeeId === employeeId) ?? null,
    [employeeId, overviewSummaryQuery.data?.rows],
  )
  const selectedOperationalSummary = useMemo(
    () => overviewOperationalSummaries.find((row) => row.employeeId === employeeId) ?? null,
    [employeeId, overviewOperationalSummaries],
  )
  const selectedPayrollSummary = useMemo(
    () => overviewPayrollSummaries.find((row) => row.employeeId === employeeId) ?? null,
    [employeeId, overviewPayrollSummaries],
  )
  const selectedPendingCorrections = useMemo(
    () => overviewReviewQuery.data?.pendingCorrections.filter((correction) => correction.employeeId === employeeId).length ?? 0,
    [employeeId, overviewReviewQuery.data?.pendingCorrections],
  )
  const selectedScheduledMinutes = selectedAttendanceSummary?.scheduledMinutes ?? 0
  const selectedWorkedMinutes = selectedOperationalSummary?.paidMinutes
  const selectedPayrollAllocatedMinutes = selectedPayrollSummary?.paidMinutes
  const selectedDifferenceMinutes = selectedWorkedMinutes === undefined ? null : selectedWorkedMinutes - selectedScheduledMinutes
  const selectedNeedsAttention = (selectedOperationalSummary?.exceptionCount ?? 0) + selectedPendingCorrections
  const selectedHasDifferentPayrollAllocation = (selectedWorkedMinutes ?? 0) !== (selectedPayrollAllocatedMinutes ?? 0)
    || (selectedOperationalSummary?.overtimeMinutes ?? 0) !== (selectedPayrollSummary?.overtimeMinutes ?? 0)
  const loadedEvents = outsideRange ? [...events, ...(targetQuery.data?.events ?? [])] : events
  const targetReady = !outsideRange || targetQuery.isSuccess
  const groups = timecardGroups(loadedEvents, employeeId)
  const workdayGroups = groups.filter((group) => group[0].operationalDate === addOperationalDate)
  const punchFocus = useMemo(() => focusRequest ? {
    employeeId: focusRequest.employeeId,
    operationalDate: conflictDay ?? addOperationalDate,
    shiftId: focusRequest.shiftId,
    eventIds: focusRequest.eventIds,
    punchConflictEventIds: focusRequest.punchConflictEventIds,
    scheduledStartsAt: focusRequest.scheduledStartsAt,
    scheduledEndsAt: focusRequest.scheduledEndsAt,
    exceptionCodes: focusRequest.exceptionCodes,
  } : null, [addOperationalDate, conflictDay, focusRequest])
  const punchCandidates = punchFocus ? exceptionPunchCandidates(loadedEvents, punchFocus) : []
  const visibleEvents = showOverview ? [] : conflictDay ? punchCandidates : events.filter((event) => event.employeeId === employeeId)
  const punchCandidateKey = punchCandidates.map((event) => event.id).join(',')
  const candidatePickerRequired = Boolean(punchFocus && needsExceptionPunchPicker(punchFocus, punchCandidates, workdayGroups.length) && (conflictDay || !pickedCandidateId))
  const pickedCandidate = punchCandidates.find((event) => event.id === pickedCandidateId) ?? null
  const focusedShiftId = focusRequest?.shiftId ?? (pickedCandidate ? timecardShiftId(pickedCandidate) : null)
  const dayGroups = workdayGroups.filter((group) => !focusedShiftId || timecardShiftId(group[0]) === focusedShiftId)
  const workspace = reviewAssignments && operations.isSuccess && operations.data.canViewOperations ? operations.data : null
  const employee = workspace?.employees.find(person => person.id === employeeId)
  const voidedEvents = loadedEvents.filter(event => event.employeeId === employeeId && event.voided && event.operationalDate === addOperationalDate)
  const { assignments, checking, unavailable } = useWorkdayAssignments(targetReady ? workspace : null, employeeId,
    addOperationalDate, addShiftOptionsQuery.data ?? [], manager?.employeeId, workdayGroups,
    focusRequest?.employeeId === employeeId ? focusRequest : undefined, voidedEvents)
  const separateGroups = dayGroups.filter(group => !assignments.some(shift => shift.shiftId === timecardShiftId(group[0])))
  const overviewEventCount = overviewRows.reduce((total, row) => total + row.eventCount, 0)
  const overviewPendingCount = overviewRows.reduce((total, row) => total + row.pendingCorrectionCount, 0)
  const overviewExceptionCount = overviewRows.reduce((total, row) => total + row.exceptionCount, 0)
  const overviewPaidMinutes = overviewRows.reduce((total, row) => total + row.paidMinutes, 0)
  const addShiftOptions = useMemo(() => {
    const options = shiftOptionsForOperationalDate(addShiftOptionsQuery.data ?? [], addOperationalDate)
    return options.sort((left, right) => {
      if (left.selectedEmployeeAssigned !== right.selectedEmployeeAssigned) return left.selectedEmployeeAssigned ? -1 : 1
      return sitePostOptionTitle(left).localeCompare(sitePostOptionTitle(right), undefined, { sensitivity: 'base' })
    })
  }, [addOperationalDate, addShiftOptionsQuery.data])
  const addActiveLocationOptions = useMemo(() => {
    const scheduledPostIds = new Set(addShiftOptions.map((option) => option.postId).filter(Boolean))
    return (locationOptionsQuery.data ?? []).filter((option) => !scheduledPostIds.has(option.postId))
  }, [addShiftOptions, locationOptionsQuery.data])
  const addShift = addShiftOptions.find((option) => option.shiftId === addShiftId)
  const addLocation = locationOptionsQuery.data?.find((option) => option.postId === addLocationPostId)
  const addTarget = addShift || addLocation || (addUsesManualLocation && addManualLocation.trim())
  const addInstant = useMemo(() => !addTime ? { instant: null, error: null } : resolveDraftInstant(addDate, addTime, addOriginalInstant, addOccurrence),
    [addDate, addTime, addOriginalInstant, addOccurrence])
  const assignedCard = assignments.find(shift => shift.shiftId === addShiftId)
  const scheduledEnd = assignedCard?.endsAt ?? (addShift?.selectedEmployeeAssigned ? addShift.endsAt : null)
  const emptyAssignment = reviewAssignments && scheduledEnd && maintenance
    && Date.parse(scheduledEnd) <= Date.parse(maintenance.serverTimestamp)
    && !groups.some(group => timecardShiftId(group[0]) === addShiftId)
  const addError = emptyAssignment
    ? 'Both punches are missing. Use Add missing shift under Scheduled assignments after verifying the times.'
    : assignedCard && !addShift
    ? 'This assignment has its own timecard under Scheduled assignments. Check the recorded punches there.'
    : addShiftId && !addShift && !addShiftOptionsQuery.isPending
    ? 'The selected shift is no longer available for this workday. Review the current timecard and choose the correct shift.'
    : addTarget ? addInstant.error : null
  const addPreview = addTarget && addInstant.instant ? previewTimecard(loadedEvents, {
    action: 'add', kind: addKind, employeeId, shiftId: addShiftId, shift: addShift, workday: addOperationalDate,
    serverTimestamp: maintenance?.serverTimestamp,
    effectiveAt: addInstant.instant, location: addLocation ? activeSitePostLocationName(addLocation) : addManualLocation.trim(),
  }) : null
  const canAdd = addEmployeeId !== '' && employees.some((employee) => employee.id === employeeId)
    && targetReady && Boolean(addPreview) && !addPreview?.blocker && !addError
    && (!focusedDay || addOperationalDate === focusedDay)
    && (!focusedShiftId || addShiftId === focusedShiftId)
    && !candidatePickerRequired
    && addReason.trim().length > 0
    && (addLocationPostId !== null || (addUsesManualLocation ? addManualLocation.trim().length > 0 : addShiftId !== null))
    && !addMutation.isPending
  const timedCorrection = correctionMode === 'adjust' || correctionMode === 'move' || correctionMode === 'restore'
  const needsConfirmation = correctionMode === 'move' || correctionMode === 'restore' || correctionMode === 'void'
  const currentEvent = loadedEvents.find((event) => event.id === selectedEvent?.id && event.employeeId === employeeId)
  const eventChanged = selectedEvent && (!currentEvent || currentEvent.kind !== selectedEvent.kind
    || currentEvent.occurrenceKey !== selectedEvent.occurrenceKey
    || currentEvent.shiftId !== selectedEvent.shiftId || currentEvent.effectiveAt !== selectedEvent.effectiveAt
    || currentEvent.voided !== selectedEvent.voided || currentEvent.maintenanceNoteCount !== selectedEvent.maintenanceNoteCount)
  const correctionInstant = useMemo(() => resolveDraftInstant(correctionDate, correctionTime, selectedEvent?.effectiveAt, correctionOccurrence),
    [correctionDate, correctionTime, selectedEvent?.effectiveAt, correctionOccurrence])
  const ownedShiftId = selectedEvent ? timecardShiftId(selectedEvent) : null
  const destinationId = correctionMode === 'move' ? correctionShiftId : ownedShiftId
  const destination = shiftOptionsQuery.data?.find((option) => option.shiftId === destinationId)
  const correctionAt = timedCorrection ? correctionInstant.instant : selectedEvent?.effectiveAt
  const repairError = !selectedEvent || (correctionMode !== 'move' && correctionMode !== 'restore') ? null
    : selectedEvent.employeeId === sessionQuery.data?.employeeId ? 'Another time manager must repair your own timecard.'
      : selectedEvent.pendingCorrectionCount ? 'Review the pending request for this punch first.'
        : correctionMode === 'restore' && !ownedShiftId && !selectedEvent.shiftId ? 'Restoring a punch requires an original assigned shift.'
          : null
  const correctionPreview = selectedEvent && correctionAt && (timedCorrection || correctionMode === 'void')
    ? previewTimecard(loadedEvents, {
      action: correctionMode === 'restore' || correctionMode === 'move' || correctionMode === 'void' ? correctionMode : 'adjust',
      original: selectedEvent, employeeId, shiftId: destinationId ?? null, shift: destination, workday: targetDay,
      serverTimestamp: maintenance?.serverTimestamp,
      kind: correctionMode === 'adjust' ? correctionKind : selectedEvent.kind, effectiveAt: correctionAt,
      location: destination?.locationName ?? selectedEvent.locationName,
    }) : null
  const unchanged = correctionMode === 'adjust' && selectedEvent && correctionKind === selectedEvent.kind
    && correctionAt && Math.floor(Date.parse(correctionAt) / 60000) === Math.floor(Date.parse(selectedEvent.effectiveAt) / 60000)
  function closeCorrection() {
    if (correctionMutation.isPending) return
    if ((!unchanged || correctionReason.trim() || confirmedChange) &&
      !window.confirm('Discard unsaved punch changes? Cancel to keep editing.')) return
    setSelectedEvent(null)
  }
  const canCorrect = !unchanged && selectedEvent !== null && !eventChanged && targetReady && !repairError
    && (!timedCorrection || Boolean(correctionPreview)) && !correctionPreview?.blocker
    && (!needsConfirmation || (confirmedChange && correctionReason.trim().length >= 8))
    && (correctionMode !== 'move' || Boolean(destination?.selectedEmployeeAssigned && destination.scheduleStatus === 'published' && destination.operationalDate === moveDay))
    && (!selectedEvent.voided || correctionMode === 'restore')
    && correctionReason.trim().length > 0 && correctionReason.length <= 700
    && (correctionMode !== 'payroll_category' || correctionReason.trim().length >= 8)
    && !correctionMutation.isPending
    && (correctionMode !== 'site_post' || (correctionShiftId !== '' && (correctionShiftId !== MANUAL_SITE_POST_OPTION || correctionManualLocation.trim().length > 0)))
  const correctionShiftOptions = useMemo(() => {
    const options = shiftOptionsQuery.data ?? []
    return options.filter((option) => option.operationalDate === targetDay)
  }, [targetDay, shiftOptionsQuery.data])
  const moveChoices = correctionShiftOptions.filter((shift) => shift.scheduleStatus === 'published'
    && shift.selectedEmployeeAssigned && shift.shiftId !== ownedShiftId)
  const correctionActiveLocationOptions = useMemo(() => {
    const scheduledPostIds = new Set(correctionShiftOptions.map((option) => option.postId).filter(Boolean))
    return (locationOptionsQuery.data ?? []).filter((option) => !scheduledPostIds.has(option.postId))
  }, [correctionShiftOptions, locationOptionsQuery.data])

  useEffect(() => {
    if (!focusRequest) return
    setEmployeeId(focusRequest.employeeId)
    setFromDate(focusRequest.fromDate)
    setThroughDate(focusRequest.throughDate)
    window.requestAnimationFrame(() => {
      workbenchRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
    })
  }, [focusRequest])

  useEffect(() => {
    if (!initialEmployeeId || focusRequest) return
    setEmployeeId(initialEmployeeId)
  }, [initialEmployeeId, focusRequest])

  useEffect(() => {
    if (validPeriod) onPeriodChange?.({ fromDate, throughDate })
  }, [fromDate, onPeriodChange, throughDate, validPeriod])

  const resetDraft = useEffectEvent((date: string) => chooseAddWorkday(date))
  const selectFocusedShift = useEffectEvent((shift: TimeMaintenanceShiftOption) => chooseScheduledShift(shift))
  useEffect(() => {
    setSelectedEvent(null)
    setCorrectionShiftId('')
    setCorrectionManualLocation('')
    setCorrectionReason('')
    setCorrectionResult('')
    resetDraft(initialDay)
    setAddShiftId(focusRequest?.shiftId ?? null)
    setPickedCandidateId(null)
  }, [employeeId, fromDate, throughDate, initialDay, focusRequest?.shiftId, focusRequest?.requestId])

  const focusedSelection = useRef('')
  useEffect(() => {
    if (candidatePickerRequired || !focusedShiftId || !addShift || !maintenanceQuery.isSuccess) {
      focusedSelection.current = ''
      return
    }
    const selection = employeeId + ':' + addShift.shiftId
    if (selection === focusedSelection.current) return
    focusedSelection.current = selection
    selectFocusedShift(addShift)
  }, [employeeId, focusedShiftId, addShift, maintenanceQuery.isSuccess, candidatePickerRequired])

  const openedExceptionPunch = useRef('')
  const punchCandidatesRef = useRef(punchCandidates)
  punchCandidatesRef.current = punchCandidates
  const openExactExceptionPunch = useEffectEvent((punch: TimeMaintenanceEvent) => {
    beginCorrection(punch, punch.voided ? 'restore' : 'adjust')
  })
  useEffect(() => {
    if (!punchFocus || candidatePickerRequired || !maintenanceQuery.isSuccess) return
    const punch = exactExceptionPunch(punchFocus, punchCandidatesRef.current)
    if (!punch) return
    const key = punchFocus.employeeId + ':' + punch.id + ':' + (focusRequest?.requestId ?? 0)
    if (openedExceptionPunch.current === key) return
    openedExceptionPunch.current = key
    openExactExceptionPunch(punch)
  }, [candidatePickerRequired, focusRequest?.requestId, maintenanceQuery.isSuccess, punchCandidateKey, punchFocus])

  function beginCorrection(event: TimeMaintenanceEvent, mode: 'adjust' | 'restore') {
    if (event.employeeId !== employeeId || addMutation.isPending || correctionMutation.isPending) return
    correctionMutation.reset()
    setCorrectionResult('')
    setAddSuccessMessage(null)
    setConfirmedChange(false)
    setCorrectionOccurrence(undefined)
    setMoveDay(event.operationalDate)
    setSelectedEvent(event)
    setCorrectionMode(mode)
    setCorrectionDate(dateInputValue(event.effectiveAt))
    setCorrectionTime(timeInputValue(event.effectiveAt))
    setCorrectionKind(event.kind)
    setCorrectionShiftId(event.shiftId ?? '')
    setCorrectionManualLocation(event.locationName === 'Unscheduled' || event.locationName === 'Unscheduled Location' ? '' : event.locationName)
    setCorrectionReason('')
    setCorrectionWorkType(event.workType)
    setCorrectionPayrollCategory(event.payrollCategory)
  }

  function prefillRelatedPunch(event: TimeMaintenanceEvent, kind: TimeEventKind) {
    if (event.employeeId !== employeeId || addMutation.isPending) return
    const owner = timecardShiftId(event)
    chooseAddWorkday(event.operationalDate)
    setAddKind(kind)
    setAddShiftId(owner)
    setAddLocationPostId(null)
    const hasManualLocation = owner === null
      && event.locationName !== 'Unscheduled'
      && event.locationName !== 'Unscheduled Location'
    setAddUsesManualLocation(hasManualLocation)
    setAddManualLocation(hasManualLocation ? event.locationName : '')
    setAddContext(owner
      ? `${event.employeeName} · ${event.locationName} · same shift`
      : `${event.employeeName} · unscheduled time`)
    const shift = addShiftOptions.find((option) => option.shiftId === owner)
    if (shift) applyRecommendedAddTime(shift, kind)
    else setAddTime('')
    addFormRef.current?.scrollIntoView?.({ block: 'nearest', behavior: 'smooth' })
    addFormRef.current?.querySelector<HTMLInputElement>('input[type="time"]')?.focus()
  }

  function chooseAddWorkday(nextWorkday: string) {
    if (!nextWorkday || addMutation.isPending) return
    setAddOperationalDate(nextWorkday)
    setAddDate(nextWorkday)
    setAddKind('clock_in')
    setAddTime('08:00')
    setAddReason('')
    setAddOccurrence(undefined)
    setCorrectionResult('')
    setAddOriginalInstant(undefined)
    setAddShiftId(null)
    setAddLocationPostId(null)
    setAddManualLocation('')
    setAddUsesManualLocation(false)
    setAddContext(null)
    setAddSuccessMessage(null)
    addMutation.reset()
  }

  function moveAddWorkday(days: -1 | 1) {
    chooseAddWorkday(adjacentOperationalDate(addOperationalDate, days))
  }

  function applyRecommendedAddTime(option: TimeMaintenanceShiftOption, kind: TimeEventKind) {
    setAddOccurrence(undefined)
    const recommended = recommendedManualPunchTimestamp({ ...option, timeZone: OPERATIONAL_TIME_ZONE }, kind)
    setAddOriginalInstant(recommended ? (kind === 'clock_in' ? option.startsAt : option.endsAt) : undefined)
    if (recommended) {
      setAddDate(recommended.date)
      setAddTime(recommended.time)
    } else setAddTime('')
  }

  function chooseScheduledShift(selectedShift: TimeMaintenanceShiftOption) {
    setAddOriginalInstant(undefined)
    setAddOccurrence(undefined)
    const matching = dayGroups.find((group) => timecardShiftId(group[0]) === selectedShift.shiftId)
    const missing = missingEndpoint(matching ?? [])
    setAddOperationalDate(selectedShift.operationalDate)
    if (missing && missing !== addKind) {
      setAddKind(missing)
      applyRecommendedAddTime(selectedShift, missing)
    } else if (missing) {
      applyRecommendedAddTime(selectedShift, addKind)
    } else {
      setAddKind('clock_in')
      setAddTime('')
      setAddContext('Already paired. Correct the existing punch above, or verify a separate work segment.')
    }
  }

  return (
    <section className="time-maintenance-workbench" aria-labelledby="time-maintenance-title" ref={workbenchRef}>
      <div className="time-maintenance-heading">
        <div>
          <p className="eyebrow">{headingEyebrow}</p>
          <h2 id="time-maintenance-title">{headingTitle}</h2>
          <p>{headingSummary}</p>
        </div>
        <div className="time-maintenance-heading__controls">
          <div className="time-review-range" aria-label="Time maintenance date range">
            <label><span>From</span><input disabled={Boolean(focusedDay) || addMutation.isPending} max={throughDate} onChange={(event) => setFromDate(event.target.value)} type="date" value={fromDate} /></label>
            <label><span>Through</span><input disabled={Boolean(focusedDay) || addMutation.isPending} min={fromDate} onChange={(event) => setThroughDate(event.target.value)} type="date" value={throughDate} /></label>
          </div>
          {onClose ? <button className="secondary-button" disabled={addMutation.isPending || correctionMutation.isPending} onClick={onClose} type="button">Close details</button> : null}
        </div>
      </div>

      {!validPeriod ? (
        <p role="alert">Choose a valid date range of up to 46 days.</p>
      ) : maintenanceQuery.isPending ? (
        <DataStatePanel icon={FileClock} title="Loading time maintenance"><p>Retrieving employee time events and maintenance history.</p></DataStatePanel>
      ) : maintenanceQuery.isError ? (
        <DataStatePanel icon={ShieldAlert} title="Time maintenance unavailable" tone="error">
          <p>{maintenanceQuery.error.message}</p>
          <button className="secondary-button" disabled={maintenanceQuery.isFetching} onClick={() => void maintenanceQuery.refetch()} type="button">Retry</button>
        </DataStatePanel>
      ) : maintenance ? (
        <>
          {!showTotals ? (
            <button className="secondary-button" onClick={() => setRequestedTotals(totalsScope)} type="button">Show verified totals</button>
          ) : overviewReviewQuery.isSuccess && overviewSummaryQuery.isSuccess ? <section className="time-review-metrics" aria-label="Time maintenance totals">
            {showOverview ? (
              <>
                <article><span>People</span><strong>{overviewRows.length}</strong><small>Employees with time or schedule activity</small></article>
                <article><span>Punches</span><strong>{overviewEventCount}</strong><small>Clock events in range</small></article>
                <article className={overviewPendingCount + overviewExceptionCount ? 'import-metric--attention' : ''}><span>Needs review</span><strong>{overviewPendingCount + overviewExceptionCount}</strong><small>Corrections or payroll exceptions</small></article>
                <article><span>Paid hours</span><strong>{payrollHours(overviewPaidMinutes)}</strong><small>Worked time in range</small></article>
              </>
            ) : (
              <>
                <article><span>Scheduled</span><strong>{payrollHours(selectedScheduledMinutes)} hr</strong><small>Published schedule in this range</small></article>
                <article><span>Worked</span><strong>{selectedWorkedMinutes === undefined ? '—' : `${payrollHours(selectedWorkedMinutes)} hr`}</strong><small>Complete paid occurrences owned by a workday in this range</small></article>
                <article className={selectedDifferenceMinutes !== null && selectedDifferenceMinutes !== 0 ? 'import-metric--attention' : ''}>
                  <span>Worked vs schedule</span>
                  <strong>{selectedDifferenceMinutes === null ? '—' : `${selectedDifferenceMinutes > 0 ? '+' : ''}${payrollHours(selectedDifferenceMinutes)} hr`}</strong>
                  <small>Punch-based worked time minus scheduled coverage. Clocked-out gaps stay unpaid.</small>
                </article>
                <article className={selectedNeedsAttention ? 'import-metric--attention time-maintenance-attention' : ''}>
                  <span>Needs attention</span>
                  <strong>{selectedNeedsAttention}</strong>
                  <small>Payroll exceptions or pending corrections</small>
                  {selectedNeedsAttention && canOpenReviewQueue ? (
                    <Link
                      className="time-maintenance-attention__link"
                      to={`/time/review?employee=${encodeURIComponent(employeeId)}&from=${encodeURIComponent(fromDate)}&through=${encodeURIComponent(throughDate)}`}
                    >
                      Review this employee
                    </Link>
                  ) : null}
                </article>
              </>
            )}
          </section> : !showOverview && (overviewReviewQuery.isPending || overviewSummaryQuery.isPending) ? <p role="status">Loading verified totals…</p> : null}

          {showTotals && !showOverview && overviewSummaryQuery.isError ? (
            <DataStatePanel icon={ShieldAlert} title="Scheduled totals unavailable" tone="error">
              <button className="secondary-button" disabled={overviewSummaryQuery.isFetching} onClick={() => void overviewSummaryQuery.refetch()} type="button">Retry</button>
            </DataStatePanel>
          ) : null}
          {showTotals && !showOverview && overviewReviewQuery.isError ? (
            <DataStatePanel icon={ShieldAlert} title="Verified worked total unavailable" tone="error">
              <p>{timekeepingReviewErrorMessage(overviewReviewQuery.error)}</p>
              <button className="secondary-button" onClick={() => void overviewReviewQuery.refetch()} type="button">Try again</button>
            </DataStatePanel>
          ) : null}

          {showTotals && !showOverview && overviewReviewQuery.isSuccess ? (
            <details className="time-maintenance-breakdown">
              <summary>View hours breakdown</summary>
              <div className="time-maintenance-breakdown__grid">
                <span><small>Regular category</small><strong>{payrollHours(selectedOperationalSummary?.regularCategoryMinutes ?? 0)} hr</strong></span>
                <span><small>EP</small><strong>{payrollHours(selectedOperationalSummary?.epMinutes ?? 0)} hr</strong></span>
                <span><small>TRUEP</small><strong>{payrollHours(selectedOperationalSummary?.truepMinutes ?? 0)} hr</strong></span>
                {(selectedOperationalSummary?.unclassifiedCategoryMinutes ?? 0) > 0 ? <span><small>Legacy unclassified</small><strong>{payrollHours(selectedOperationalSummary?.unclassifiedCategoryMinutes ?? 0)} hr</strong></span> : null}
                <span><small>Non-overtime</small><strong>{payrollHours(selectedOperationalSummary?.regularMinutes ?? 0)} hr</strong></span>
                <span><small>Overtime</small><strong>{payrollHours(selectedOperationalSummary?.overtimeMinutes ?? 0)} hr</strong></span>
                <span><small>Unpaid breaks</small><strong>{payrollHours(selectedOperationalSummary?.breakMinutes ?? 0)} hr</strong></span>
                <span><small>Completed work segments</small><strong>{selectedOperationalSummary?.workedShiftCount ?? 0}</strong></span>
              </div>
              <small>Full shifts by start date. Regular, EP, and TRUEP are work categories, not extra hours. Non-OT + OT = total worked.</small>
              {selectedHasDifferentPayrollAllocation ? (
                <p className="time-maintenance-breakdown__allocation-note">
                  <strong>Payroll boundary allocation:</strong> {payrollHours(selectedPayrollAllocatedMinutes ?? 0)} hr falls inside these selected dates ({payrollHours(selectedPayrollSummary?.regularMinutes ?? 0)} non-OT + {payrollHours(selectedPayrollSummary?.overtimeMinutes ?? 0)} OT). Operations keeps overnight shifts on the start date. Payroll counts only minutes in the selected range.
                </p>
              ) : null}
            </details>
          ) : null}

          {correctionResult ? <div className="inline-success" role="status">{correctionResult}</div> : null}
          {targetQuery.isError && outsideRange ? <div className="inline-alert" role="alert">Could not verify the selected workday. {targetQuery.error.message}</div> : null}
          {candidatePickerRequired ? (
            <section className="time-maintenance-context" role="group" aria-label="Choose the punch or assignment to correct">
              <span>Choose the punch or assignment to correct</span>
              <p>{conflictDay
                ? 'Compare the flagged punches, including adjacent workdays. Verify the workday and source before correcting a record.'
                : 'More than one punch or assignment matches this workday. Select the exact record before correcting or adding time.'}</p>
              {punchCandidates.length ? punchCandidates.map((event) => (
                <button className="secondary-button secondary-button--small" key={event.id} onClick={() => {
                  if (!conflictDay) {
                    setPickedCandidateId(event.id)
                    setAddShiftId(timecardShiftId(event))
                  }
                  beginCorrection(event, event.voided ? 'restore' : 'adjust')
                }} type="button">
                  <strong>
                    {punchSourceLabel(event)} · {maintenanceEventLabel(event)} · {formatOperationalDateTime(event.effectiveAt, { includeTimeZoneName: true })}
                    <br />
                    Workday {formatUsDateKey(event.operationalDate)} · {event.locationName} · Choose punch {event.id}
                  </strong>
                </button>
              )) : conflictDay ? <p role="alert">The flagged punches are no longer available. Refresh payroll review before making a correction.</p> : workdayGroups.map((group) => (
                <button className="secondary-button secondary-button--small" key={group[0].occurrenceKey} onClick={() => {
                  setPickedCandidateId(group[0].id)
                  setAddShiftId(timecardShiftId(group[0]))
                }} type="button">
                  Choose assignment {group[0].locationName}
                </button>
              ))}
            </section>
          ) : null}
          {reviewAssignments && operations.isPending ? <p role="status">Loading scheduled assignments…</p> : null}
          {reviewAssignments && !operations.isPending && !workspace ? <p>Assignments could not be verified. Reload before adding a missing shift.</p> : null}
          {checking ? <p role="status">Checking assignments…</p> : unavailable
            ? <p role="alert">Cannot verify all assignments. Check the current schedule and original punches.</p> : null}
          {workspace && manager && !checking ? <ScheduledTimecards key={employeeId + ':' + addOperationalDate}
            assignments={assignments} day={addOperationalDate} groups={groups}
            voidedEvents={voidedEvents}
            focus={focusRequest ? { ...focusRequest, shiftId: focusedShiftId } : undefined}
            ambiguous={focusRequest?.shiftId === null && !focusedShiftId}
            managerId={manager.employeeId} employeeName={employee?.name ?? 'Employee'} zone={employee?.timeZone}
            canCreate={workspace.canCreateManualEntry && canCreateManualTimeEntry(manager)}
            busy={addMutation.isPending || correctionMutation.isPending}
            onCorrect={event => beginCorrection(event, event.voided ? 'restore' : 'adjust')}
            refresh={refreshTimeQueries}
            onSaved={message => { chooseAddWorkday(addOperationalDate); setCorrectionResult(message); onSaved?.(message) }}
          /> : null}
          {!conflictDay && !(reviewAssignments && operations.isPending) ? <TimecardTimeline
            groups={separateGroups}
            busy={addMutation.isPending || correctionMutation.isPending}
            onCorrect={(event) => beginCorrection(event, 'adjust')}
            onFill={prefillRelatedPunch}
          /> : null}
          {!conflictDay ? <div className="time-maintenance-tools">
            <label className="time-maintenance-filter">
              <span>Employee filter</span>
              <select
                disabled={lockEmployeeFilter || addMutation.isPending}
                onChange={(event) => setEmployeeId(event.target.value)}
                value={employeeId}
              >
                {lockEmployeeFilter ? null : <option value="">All active employees</option>}
                {employees.map((employee) => (
                  <option key={employee.id} value={employee.id}>{employee.displayName} (@{employee.username})</option>
                ))}
              </select>
              {lockEmployeeFilter ? <small>Detail view is locked to the selected employee.</small> : null}
            </label>

            <form
              className="time-maintenance-add"
              ref={addFormRef}
              onChange={(event) => {
                if (event.target instanceof HTMLSelectElement && event.target.name === 'addPunchOccurrence') {
                  setAddOccurrence(event.target.value || undefined)
                }
                if (!addMutation.isPending && addMutation.isError) addMutation.reset()
                setAddSuccessMessage(null)
              }}
              onSubmit={(event) => {
                event.preventDefault()
                if (!canAdd || savingPunch.current) return
                savingPunch.current = true
                setAddSuccessMessage(null)
                addMutation.mutate(String(new FormData(event.currentTarget).get('addPunchOccurrence') ?? '') || undefined)
              }}
            >
              <div>
                <p className="eyebrow">Add missing punch</p>
                <h3>{employees.find((employee) => employee.id === employeeId)?.displayName ?? 'Select an employee'} · {formatDateOnly(addOperationalDate)}</h3>
              </div>
              <label>
                <span>Employee</span>
                <select
                  disabled={lockEmployeeFilter || addMutation.isPending}
                  onChange={(event) => setEmployeeId(event.target.value)}
                  required
                  value={addEmployeeId}
                >
                  <option value="">Choose employee</option>
                  {employees.map((employee) => (
                    <option key={employee.id} value={employee.id}>{employee.displayName} (@{employee.username})</option>
                  ))}
                </select>
              </label>
              <label>
                <span>Punch type</span>
                <select disabled={addMutation.isPending} onChange={(event) => {
                  const nextKind = event.target.value as TimeEventKind
                  setAddKind(nextKind)
                  setAddOccurrence(undefined)
                  setAddOriginalInstant(undefined)
                  const selectedShift = addShiftOptions.find((option) => option.shiftId === addShiftId)
                  if (!selectedShift) return
                  applyRecommendedAddTime(selectedShift, nextKind)
                }} value={addKind}>
                  {Object.entries(actionLabels).map(([kind, label]) => <option key={kind} value={kind}>{label}</option>)}
                </select>
              </label>
              <label><span>Punch date</span><input disabled={addMutation.isPending} onChange={(event) => { setAddDate(event.target.value); setAddOriginalInstant(undefined); setAddOccurrence(undefined) }} required type="date" value={addDate} /></label>
              <label><span>Time / Mountain</span><input disabled={addMutation.isPending} onChange={(event) => { setAddTime(event.target.value); setAddOriginalInstant(undefined); setAddOccurrence(undefined) }} required type="time" value={addTime} /></label>
              <ZonedTimeOccurrenceChoice disabled={addMutation.isPending} label="Punch time" name="addPunch" originalInstant={addOriginalInstant} originalTimeZone={OPERATIONAL_TIME_ZONE} showError={false} timeZone={OPERATIONAL_TIME_ZONE} value={`${addDate}T${addTime}`} />
              <div className="time-maintenance-add__site-post">
                <div className="time-maintenance-workday">
                  <label htmlFor="time-maintenance-workday">Workday</label>
                  <div className="time-maintenance-workday__controls">
                    <button aria-label="Previous workday" className="secondary-button secondary-button--small" disabled={Boolean(focusedDay) || addMutation.isPending} onClick={() => moveAddWorkday(-1)} type="button">Previous</button>
                    <input
                      id="time-maintenance-workday"
                      disabled={Boolean(focusedDay) || addMutation.isPending}
                      onChange={(event) => chooseAddWorkday(event.target.value)}
                      required
                      type="date"
                      value={addOperationalDate}
                    />
                    <button aria-label="Next workday" className="secondary-button secondary-button--small" disabled={Boolean(focusedDay) || addMutation.isPending} onClick={() => moveAddWorkday(1)} type="button">Next</button>
                  </div>
                  <small>
                    {addShiftId
                      ? 'Changing the workday clears this shift link and loads the correct day’s Site/Post choices.'
                      : 'For an overnight shift, use the date the shift starts.'}
                  </small>
                </div>
                <label>
                  <span>Site/Post</span>
                  <select
                    disabled={Boolean(focusedShiftId) || candidatePickerRequired || addMutation.isPending || !addEmployeeId || addShiftOptionsQuery.isPending || locationOptionsQuery.isPending}
                    onChange={(event) => {
                      const value = event.target.value
                      const useManualLocation = value === MANUAL_SITE_POST_OPTION
                      const activePostId = activeSitePostOptionId(value)
                      const selectedShift = addShiftOptions.find((option) => option.shiftId === value)
                      setAddUsesManualLocation(useManualLocation)
                      setAddLocationPostId(activePostId)
                      setAddShiftId(useManualLocation || activePostId || value === '' ? null : value)
                      if (!useManualLocation) setAddManualLocation('')
                      setAddContext(null)
                      setAddOriginalInstant(undefined)
                      setAddOccurrence(undefined)
                      if (selectedShift) {
                        chooseScheduledShift(selectedShift)
                      }
                    }}
                    required
                    value={addLocationPostId
                      ? activeSitePostOptionValue(addLocationPostId)
                      : addUsesManualLocation ? MANUAL_SITE_POST_OPTION : addShiftId ?? ''}
                  >
                    <option value="">{addShiftOptionsQuery.isPending || locationOptionsQuery.isPending ? 'Loading Site/Post options...' : 'Choose Site/Post'}</option>
                    {addShiftOptions.filter((option) => option.selectedEmployeeAssigned).length ? (
                      <optgroup label="Assigned shifts">
                        {addShiftOptions.filter((option) => option.selectedEmployeeAssigned).map((option) => (
                          <option key={option.shiftId} value={option.shiftId}>
                            Workday {formatDateOnly(option.operationalDate)} · {sitePostOptionTitle(option)} · {formatTime(option.startsAt, option.timeZone)} - {formatTime(option.endsAt, option.timeZone)}
                          </option>
                        ))}
                      </optgroup>
                    ) : null}
                    {addShiftOptions.filter((option) => !option.selectedEmployeeAssigned).length ? (
                      <optgroup label="Other scheduled Site/Posts">
                        {addShiftOptions.filter((option) => !option.selectedEmployeeAssigned).map((option) => (
                          <option key={option.shiftId} value={option.shiftId}>
                            Workday {formatDateOnly(option.operationalDate)} · {sitePostOptionTitle(option)} · {formatTime(option.startsAt, option.timeZone)} - {formatTime(option.endsAt, option.timeZone)}
                          </option>
                        ))}
                      </optgroup>
                    ) : null}
                    {addActiveLocationOptions.length ? (
                      <optgroup label="All active Site/Posts">
                        {addActiveLocationOptions.map((option) => (
                          <option key={option.postId} value={activeSitePostOptionValue(option.postId)}>
                            {activeSitePostOptionTitle(option)}
                          </option>
                        ))}
                      </optgroup>
                    ) : null}
                    <option value={MANUAL_SITE_POST_OPTION}>Other location</option>
                  </select>
                  <small>Scheduled shifts appear first. Every active Site/Post remains available even when no shift exists on this workday.</small>
                </label>
                {addUsesManualLocation ? (
                  <label>
                    <span>Other location</span>
                    <input
                      disabled={addMutation.isPending}
                      maxLength={180}
                      onChange={(event) => setAddManualLocation(event.target.value)}
                      placeholder="Enter the verified work location"
                      required
                      value={addManualLocation}
                    />
                  </label>
                ) : null}
                {addShiftOptionsQuery.isError ? <small className="field-error">{addShiftOptionsQuery.error.message}</small> : null}
                {locationOptionsQuery.isError ? <small className="field-error">{locationOptionsQuery.error.message}</small> : null}
              </div>
              <TimecardChangePreview
                title={addShift ? `Scheduled · ${formatTime(addShift.startsAt)} – ${formatTime(addShift.endsAt)}` : 'Proposed punch · Mountain time'}
                preview={addPreview}
                error={addError}
              />
              <label className="time-maintenance-add__reason">
                <span>Reason</span>
                <textarea
                  disabled={addMutation.isPending}
                  maxLength={700}
                  onChange={(event) => setAddReason(event.target.value)}
                  placeholder="Example: Employee forgot to clock out; verified by supervisor."
                  required
                  rows={2}
                  value={addReason}
                />
              </label>
              {addContext ? (
                <div className="time-maintenance-context">
                  <span>Linked context</span>
                  <strong>{addContext}</strong>
                  <button
                    className="text-button"
                    disabled={Boolean(focusedShiftId) || addMutation.isPending}
                    onClick={() => {
                      setAddShiftId(null)
                      setAddManualLocation('')
                      setAddUsesManualLocation(false)
                      setAddContext(null)
                      setAddOriginalInstant(undefined)
                    }}
                    type="button"
                  >
                    Clear shift link
                  </button>
                </div>
              ) : null}
              <button className="primary-action" disabled={!canAdd} type="submit">
                {addMutation.isPending ? 'Saving...' : 'Add time event'}
              </button>
            </form>
          </div> : null}

          {addSuccessMessage ? (
            <div className="inline-success time-maintenance-entry-success" role="status">
              <span>{addSuccessMessage}</span>
              {!focusedDay ? <button className="secondary-button secondary-button--small" onClick={() => moveAddWorkday(1)} type="button">
                Add next workday
              </button> : null}
            </div>
          ) : null}
          {addMutation.isError ? <div className="inline-alert" role="alert">{addMutation.error.message}</div> : null}
          {selectedEvent ? (
            <ModalDialog
              busy={correctionMutation.isPending}
              busyLabel="Saving time correction..."
              className="modal-dialog--time-workflow modal-dialog--time-correction"
              description={`${selectedEvent.employeeName} · Workday ${formatDateOnly(selectedEvent.operationalDate)} · Punch ${formatOperationalDateTime(selectedEvent.effectiveAt, { includeTimeZoneName: true, timeZone: selectedEvent.timeZone })} · Event #${selectedEvent.id.slice(0, 8)}`}
              onClose={closeCorrection}
              title="Correct punch"
            >
              <form
                className="time-correction-editor time-correction-editor--modal"
                inert={correctionMutation.isPending}
                onChange={(event) => {
                  const field = event.target
                  if (field instanceof HTMLSelectElement && field.name === 'correctedPunchOccurrence') {
                    setCorrectionOccurrence(field.value || undefined)
                  }
                  if (!(field instanceof HTMLInputElement && field.type === 'checkbox')) setConfirmedChange(false)
                  if (!correctionMutation.isPending && correctionMutation.isError) correctionMutation.reset()
                }}
                onSubmit={(event) => {
                  event.preventDefault()
                  if (!canCorrect || savingPunch.current) return
                  savingPunch.current = true
                  correctionMutation.mutate(String(new FormData(event.currentTarget).get('correctedPunchOccurrence') ?? '') || undefined)
                }}
              >
              {selectedEvent.voided ? (
              <div className="time-correction-editor__guidance">Restore creates one replacement on the original assigned shift. The void stays in the audit history. Verify the actual time and check for an existing replacement.</div>
              ) : <div className="time-correction-editor__mode" role="radiogroup" aria-label="Correction type">
                <label><input checked={correctionMode === 'adjust'} onChange={() => setCorrectionMode('adjust')} type="radio" /> Change punch</label>
                <label><input checked={correctionMode === 'move'} onChange={() => {
                  setCorrectionMode('move')
                  setCorrectionShiftId('')
                  setMoveDay(selectedEvent.operationalDate)
                  setCorrectionKind(selectedEvent.kind)
                }} type="radio" /> Move to assigned shift</label>
                <label><input checked={correctionMode === 'site_post'} onChange={() => {
                  setCorrectionMode('site_post')
                  setCorrectionShiftId(selectedEvent.shiftId ?? '')
                }} type="radio" /> Fix Site/Post</label>
                <label><input checked={correctionMode === 'work_type'} onChange={() => {
                  setCorrectionMode('work_type')
                  setCorrectionWorkType(selectedEvent.workType)
                }} type="radio" /> Time category</label>
                <label><input checked={correctionMode === 'payroll_category'} onChange={() => {
                  setCorrectionMode('payroll_category')
                  setCorrectionPayrollCategory(selectedEvent.payrollCategory)
                }} type="radio" /> Payroll category</label>
                <label><input checked={correctionMode === 'void'} onChange={() => setCorrectionMode('void')} type="radio" /> Void duplicate/accidental</label>
              </div>}
              {correctionMode === 'move' ? (
                <div className="time-correction-editor__fields">
                  <label>
                    <span>Destination workday</span>
                    <input type="date" required disabled={correctionMutation.isPending} value={moveDay} onChange={(event) => {
                      setMoveDay(event.target.value)
                      setCorrectionShiftId('')
                    }} />
                  </label>
                  <label className="time-correction-editor__field--wide">
                    <span>Assigned destination shift</span>
                    <select required value={correctionShiftId} disabled={shiftOptionsQuery.isPending || correctionMutation.isPending} onChange={(event) => setCorrectionShiftId(event.target.value)}>
                      <option value="">Select the verified assignment</option>
                      {moveChoices.map((shift) => (
                        <option key={shift.shiftId} value={shift.shiftId}>
                          {sitePostOptionTitle(shift)} · {formatTime(shift.startsAt)} – {formatTime(shift.endsAt)}
                        </option>
                      ))}
                    </select>
                    {shiftOptionsQuery.isError ? <small className="field-error">{shiftOptionsQuery.error.message}</small> : null}
                    {shiftOptionsQuery.isSuccess && moveChoices.length === 0 ? <small>No other published assignments for this workday. Check the destination date.</small> : null}
                    <small>Displayed Site/Post: {selectedEvent.locationName}. Only this punch moves, keeping its type. Verify the actual date and time below.</small>
                    {ownedShiftId !== selectedEvent.shiftId ? <small>This label differs from the workday assignment. Moving the punch updates its actual shift.</small> : null}
                  </label>
                </div>
              ) : null}
              {timedCorrection ? (
                <div className="time-correction-editor__fields">
                  <label className="time-correction-editor__field--wide">
                    <span>Punch type</span>
                    <select disabled={correctionMode !== 'adjust' || correctionMutation.isPending} onChange={(event) => setCorrectionKind(event.target.value as TimeEventKind)} value={correctionKind}>
                      {Object.entries(actionLabels).map(([kind, label]) => <option key={kind} value={kind}>{label}</option>)}
                    </select>
                  </label>
                  <label><span>New date</span><input disabled={correctionMutation.isPending} onChange={(event) => { setCorrectionDate(event.target.value); setCorrectionOccurrence(undefined) }} required type="date" value={correctionDate} /></label>
                  <label><span>New time / Mountain</span><input disabled={correctionMutation.isPending} onChange={(event) => { setCorrectionTime(event.target.value); setCorrectionOccurrence(undefined) }} required type="time" value={correctionTime} /></label>
                  <ZonedTimeOccurrenceChoice disabled={correctionMutation.isPending} label="Corrected punch" name="correctedPunch" originalInstant={selectedEvent.effectiveAt} originalTimeZone={OPERATIONAL_TIME_ZONE} showError={false} timeZone={OPERATIONAL_TIME_ZONE} value={`${correctionDate}T${correctionTime}`} />
                </div>
              ) : null}
              {correctionMode === 'void' ? (
                <p className="time-correction-editor__guidance">Void is reserved for a duplicate or accidental punch. To fix Clock In versus Clock Out, use Change punch so the original event remains in the audit history.</p>
              ) : null}
              {correctionMode === 'site_post' ? (
                <label className="time-correction-editor__location">
                  <span>Correct Site/Post</span>
                  <small>Change the Site/Post label for this work. To transfer a single punch, use Move to assigned shift.</small>
                  <select
                    disabled={shiftOptionsQuery.isPending || locationOptionsQuery.isPending}
                    onChange={(event) => setCorrectionShiftId(event.target.value)}
                    required
                    value={correctionShiftId}
                  >
                    <option value="">{shiftOptionsQuery.isPending || locationOptionsQuery.isPending ? 'Loading Site/Post options...' : 'Choose the correct Site/Post'}</option>
                    {correctionShiftOptions.length ? (
                      <optgroup label="Scheduled shifts">
                        {correctionShiftOptions.map((option) => (
                          <option key={option.shiftId} value={option.shiftId}>
                            {sitePostOptionTitle(option)}
                          </option>
                        ))}
                      </optgroup>
                    ) : null}
                    {correctionActiveLocationOptions.length ? (
                      <optgroup label="All active Site/Posts">
                        {correctionActiveLocationOptions.map((option) => (
                          <option key={option.postId} value={activeSitePostOptionValue(option.postId)}>
                            {activeSitePostOptionTitle(option)}
                          </option>
                        ))}
                      </optgroup>
                    ) : null}
                    <option value={MANUAL_SITE_POST_OPTION}>Other / manual label only</option>
                  </select>
                  {correctionShiftId === MANUAL_SITE_POST_OPTION ? (
                    <>
                      <input
                        maxLength={180}
                        onChange={(event) => setCorrectionManualLocation(event.target.value)}
                        placeholder="Example: Cobalt / Executive Protection"
                        required
                        type="text"
                        value={correctionManualLocation}
                      />
                      <small>Use this only when the schedule block does not exist yet. It fixes the payroll label but does not link the punch to a schedule block.</small>
                    </>
                  ) : activeSitePostOptionId(correctionShiftId) ? (
                    <small>This uses the canonical active Site/Post and preserves the punch even though it is not linked to a scheduled shift.</small>
                  ) : correctionShiftOptions.length > 0 && correctionShiftId ? (
                    <small>{sitePostOptionSchedule(correctionShiftOptions.find((option) => option.shiftId === correctionShiftId) ?? correctionShiftOptions[0])}</small>
                  ) : (
                    <small>Select a scheduled shift when one exists. Otherwise choose the verified active Site/Post.</small>
                  )}
                  {shiftOptionsQuery.isError ? <small className="field-error">{shiftOptionsQuery.error.message}</small> : null}
                  {locationOptionsQuery.isError ? <small className="field-error">{locationOptionsQuery.error.message}</small> : null}
                </label>
              ) : null}
              {correctionMode === 'work_type' ? (
                <label className="time-correction-editor__location">
                  <span>Paid work classification</span>
                  <select onChange={(event) => setCorrectionWorkType(event.target.value as WorkType)} value={correctionWorkType}>
                    <option value="post">Worked time</option>
                    <option value="training">Paid training</option>
                  </select>
                  <small>This updates every punch in this employee's same shift/day occurrence and preserves the original punches in the audit history.</small>
                </label>
              ) : null}
              {correctionMode === 'payroll_category' ? (
                <label className="time-correction-editor__location">
                  <span>Payroll category</span>
                  <select onChange={(event) => setCorrectionPayrollCategory(event.target.value as PayrollCategory)} value={correctionPayrollCategory}>
                    <option value="regular">Regular</option>
                    <option value="ep">EP</option>
                    <option value="truep">TRUEP</option>
                  </select>
                  <small>
                    Current category: {selectedEvent.payrollCategoryLabel}. This updates every punch in the same worked occurrence,
                    keeps the original punches, and requires a reason of at least 8 characters.
                  </small>
                </label>
              ) : null}
              <TimecardChangePreview
                title={destination
                  ? `${destination.locationName} · ${formatTime(destination.startsAt)} – ${formatTime(destination.endsAt)}`
                  : correctionMode === 'move' ? 'Destination shift · Mountain time' : 'Timecard preview · Mountain time'}
                original={selectedEvent}
                preview={correctionPreview}
                error={eventChanged ? 'This record changed while open. Close and review the refreshed timecard.' : repairError ?? (timedCorrection ? correctionInstant.error : null)}
              />
              <label className="time-maintenance-add__reason">
                <span>Reason</span>
                <textarea
                  maxLength={700}
                  minLength={needsConfirmation || correctionMode === 'payroll_category' ? 8 : 1}
                  onChange={(event) => setCorrectionReason(event.target.value)}
                  placeholder={correctionMode === 'void' ? 'Explain why this punch is a duplicate or accidental entry.' : 'Explain why this punch is being corrected.'}
                  required
                  rows={2}
                  value={correctionReason}
                />
              </label>
              {needsConfirmation ? <label className="timecard-confirm">
                <input checked={confirmedChange} disabled={correctionMutation.isPending} type="checkbox" required onChange={(event) => setConfirmedChange(event.target.checked)} />
                I verified this {correctionMode === 'move' ? 'transfer' : correctionMode} against the employee’s timecard and documented why (8–700 characters).
              </label> : null}
              {correctionMutation.isError ? <div className="inline-alert time-correction-editor__error" role="alert">{correctionMutation.error.message}</div> : null}
              <div className="time-correction-editor__actions">
                <button className="secondary-button" disabled={correctionMutation.isPending} onClick={closeCorrection} type="button">Cancel</button>
                {unchanged && <span role="status">Change the punch type or time before saving.</span>}
                <button className={correctionMode === 'void' ? 'danger-primary' : 'primary-action'} disabled={!canCorrect} type="submit">
                  {correctionMutation.isPending ? 'Saving...' : correctionMode === 'void' ? 'Void punch' : correctionMode === 'move' ? 'Move punch' : correctionMode === 'restore' ? 'Restore punch' : correctionMode === 'site_post' ? 'Save Site/Post' : correctionMode === 'work_type' ? 'Save work type' : correctionMode === 'payroll_category' ? 'Save payroll category' : 'Save corrected punch'}
                </button>
              </div>
              </form>
            </ModalDialog>
          ) : null}

          {showOverview ? (
            overviewSummaryQuery.isPending || overviewReviewQuery.isPending || liveRosterQuery.isPending ? (
              <DataStatePanel icon={FileClock} title="Loading employee summaries">
                <p>Building the team overview for this pay-period range.</p>
              </DataStatePanel>
            ) : overviewSummaryQuery.isError ? (
              <DataStatePanel icon={ShieldAlert} title="Employee summaries unavailable" tone="error">
                <p>{overviewSummaryQuery.error.message}</p>
                <button className="secondary-button" disabled={overviewSummaryQuery.isFetching} onClick={() => void overviewSummaryQuery.refetch()} type="button">Retry</button>
              </DataStatePanel>
            ) : overviewReviewQuery.isError ? (
              <DataStatePanel icon={ShieldAlert} title="Worked totals unavailable" tone="error">
                <p>{timekeepingReviewErrorMessage(overviewReviewQuery.error)}</p>
                <button className="secondary-button" disabled={overviewReviewQuery.isFetching} onClick={() => void overviewReviewQuery.refetch()} type="button">Retry</button>
              </DataStatePanel>
            ) : liveRosterQuery.isError ? (
              <DataStatePanel icon={ShieldAlert} title="Current clock status unavailable" tone="error">
                <p>{liveRosterQuery.error.message}</p>
                <button className="secondary-button" onClick={() => void liveRosterQuery.refetch()} type="button">Try again</button>
              </DataStatePanel>
            ) : overviewRows.length === 0 ? (
              <DataStatePanel icon={UserRound} title="No team time activity in this range">
                <p>No scheduled or clocked time was found for the selected dates. Choose an employee above if you need to add a verified missing punch.</p>
              </DataStatePanel>
            ) : (
              <div className="time-maintenance-overview">
                <div className="time-maintenance-overview__heading">
                  <div>
                    <p className="eyebrow">Team overview</p>
                    <h3>Review by employee first</h3>
                    <p>Select an employee to open their punch-level maintenance record. The full punch list is intentionally hidden from the all-employee view.</p>
                  </div>
                </div>
                <div className="time-review-table-wrap">
                  <table className="time-review-table time-maintenance-overview-table">
                    <thead>
                      <tr>
                        <th>Employee</th>
                        <th>Status</th>
                        <th>Worked time</th>
                        <th>Schedule / location</th>
                        <th>Activity</th>
                        <th>Action</th>
                      </tr>
                    </thead>
                    <tbody>
                      {overviewRows.map((row) => {
                        const clockState = row.clockState
                        const reviewCount = row.pendingCorrectionCount + row.exceptionCount
                        return (
                          <tr key={row.employeeId}>
                            <td>
                              <strong>{row.employeeName}</strong>
                              <span>@{row.username} · {row.employmentType}</span>
                            </td>
                            <td>
                              <span className={clockState === 'on_break' ? 'payroll-status payroll-status--hold' : 'payroll-status payroll-status--ready'}>
                                {maintenanceClockLabel(clockState)}
                              </span>
                              {row.liveStatusSince
                                ? <small>Since {formatTime(row.liveStatusSince)}</small>
                                : <small>Live roster verified</small>}
                            </td>
                            <td>
                              <strong>{payrollHours(row.paidMinutes)} hr paid</strong>
                              <span>{row.workedShiftCount} worked row{row.workedShiftCount === 1 ? '' : 's'}</span>
                              <small>{payrollHours(row.breakMinutes)} hr break · {payrollHours(row.overtimeMinutes)} hr OT</small>
                            </td>
                            <td>
                              <strong>{row.currentLocation}</strong>
                              <span>{row.scheduledSummary}</span>
                            </td>
                            <td>
                              <strong>{row.eventCount} punch{row.eventCount === 1 ? '' : 'es'}</strong>
                              {row.firstClockIn ? <span>First: {formatDateOnly(dateInputValue(row.firstClockIn))}</span> : <span>No clock-in</span>}
                              {reviewCount > 0 ? <small className="field-error">{reviewCount} item{reviewCount === 1 ? '' : 's'} need review</small> : <small>Ready for detail review</small>}
                            </td>
                            <td>
                              <button
                                className="secondary-button secondary-button--small"
                                onClick={() => setEmployeeId(row.employeeId)}
                                type="button"
                              >
                                View details
                              </button>
                            </td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            )
          ) : visibleEvents.length === 0 ? (
            !conflictDay && <DataStatePanel icon={UserRound} title="No employee time events in this range">
              <p>This employee has no punch-level time events in the selected range. Add a missing punch only when a supervisor has verified the time.</p>
            </DataStatePanel>
          ) : (
            <div className="time-review-table-wrap">
              <table className="time-review-table time-maintenance-table">
                <thead>
                  <tr>
                    <th>Workday / punch time</th>
                    <th>Punch</th>
                    <th>Site/Post</th>
                    <th>Status</th>
                    <th>Maintenance</th>
                  </tr>
                </thead>
                <tbody>
                  {visibleEvents.map((event) => (
                    <tr className={event.voided ? 'time-maintenance-row--voided' : ''} key={event.id}>
                      <td>
                        <strong>Workday {formatDateOnly(event.operationalDate)}</strong>
                        <span>{formatDateOnly(dateInputValue(event.effectiveAt))} · {formatTime(event.effectiveAt, event.timeZone)}</span>
                        {event.effectiveAt !== event.recordedAt ? <small>Original: {formatTime(event.recordedAt, event.timeZone)}</small> : null}
                      </td>
                      <td>
                        <strong>{maintenanceEventLabel(event)}</strong>
                        <span>{event.source.replaceAll('_', ' ')}</span>
                        <small title={event.id} style={{ userSelect: 'all' }}>#{event.id.slice(0, 8)}</small>
                        {event.recordedKind && event.recordedKind !== event.kind ? <small>Originally: {eventLabels[event.recordedKind]}</small> : null}
                        {event.workType === 'training' ? <small>Paid training</small> : null}
                        <small>Payroll: {event.payrollCategoryLabel}</small>
                      </td>
                      <td>
                        <strong>{event.locationName}</strong>
                        <span>{[event.siteCode, event.postName ?? event.eventName].filter(Boolean).join(' · ') || 'Unscheduled'}</span>
                      </td>
                      <td>
                        <MaintenanceEventStatus event={event} />
                        <PunchEditHistory event={event} />
                      </td>
                      <td>
                        <div className="time-maintenance-actions">
                          {!event.voided && !focusedDay && event.operationalDate !== addOperationalDate ? (
                            <button className="secondary-button secondary-button--small" disabled={addMutation.isPending} onClick={() => chooseAddWorkday(event.operationalDate)} type="button">
                              View workday
                            </button>
                          ) : null}
                          <button className="secondary-button secondary-button--small" disabled={addMutation.isPending} onClick={() => beginCorrection(event, event.voided ? 'restore' : 'adjust')} type="button">
                            <Pencil aria-hidden="true" size={15} /> {event.voided ? 'Restore punch' : 'Correct punch'}
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      ) : null}
    </section>
  )
}

function VerifiedTimekeepingSetup() {
  return (
    <>
      <section className="time-hero-card" aria-labelledby="timekeeping-foundation-title">
        <div className="time-hero-card__icon"><Timer aria-hidden="true" size={31} /></div>
        <div>
          <p className="eyebrow">Timekeeping foundation</p>
          <h2 id="timekeeping-foundation-title">Clock-in rules are ready for the secure database.</h2>
          <p>
            SygShift is built around schedule-linked punches, server-recorded official time, audit-only
            device timestamps, break tracking, and correction records that cannot quietly overwrite history.
          </p>
        </div>
        <span className="import-state-pill"><CheckCircle2 aria-hidden="true" size={17} /> Controlled</span>
      </section>

      <section className="time-rule-grid" aria-label="Timekeeping safeguards">
        {verifiedTimekeepingBaseline.guarantees.map((guarantee) => (
          <article key={guarantee}>
            <BadgeCheck aria-hidden="true" size={22} />
            <span>{guarantee}</span>
          </article>
        ))}
      </section>

      <section className="time-layout">
        <article className="time-panel">
          <div className="section-heading">
            <div>
              <p className="eyebrow">Punch window</p>
              <h2>Easy for guards, strict for payroll</h2>
            </div>
          </div>
          <p className="time-panel__lead">{verifiedTimekeepingBaseline.punchWindow}</p>
          <div className="time-action-row">
            <button className="primary-action" disabled type="button">Clock in</button>
            <button className="secondary-button" disabled type="button">Start break</button>
            <button className="secondary-button" disabled type="button">Clock out</button>
          </div>
        </article>

        <DataStatePanel icon={FileClock} title="Connect Supabase to record live punches" tone="setup">
          <p>
            The page is ready, but live time punches stay disabled until a signed-in employee account is connected.
            Direct table writes remain closed; employees punch only through the controlled workflow.
          </p>
        </DataStatePanel>
      </section>
    </>
  )
}

function ShiftPicker({
  plan,
  displayTimeZone,
  onSelect,
}: {
  plan: ReturnType<typeof selfClockInPlan>
  displayTimeZone: string
  onSelect: (shiftId: string | null) => void
}) {
  const { choices } = plan
  const selectedShiftId = plan.target?.shiftId
  const shifts = choices.shifts
  if (plan.missing) {
    return (
      <div className="time-shift-empty">
        <CalendarClock aria-hidden="true" size={25} />
        <ClockInAvailability plan={plan} timeZone={displayTimeZone} />
      </div>
    )
  }

  return (
    <fieldset className="time-shift-list">
      <legend>Choose the shift you are clocking into</legend>
      {choices.hiddenCount > 0 ? (
        <p className="time-shift-list__note">
          Showing only shifts available for clock-in right now.
        </p>
      ) : null}
      {shifts.map((shift) => (
        <label className={selectedShiftId === shift.shiftId ? 'time-shift-option time-shift-option--selected' : 'time-shift-option'} key={shift.shiftId}>
          <input
            checked={selectedShiftId === shift.shiftId}
            name="time-shift"
            onChange={() => onSelect(shift.shiftId)}
            type="radio"
          />
          <span>
            <strong>{shiftTitle(shift)}</strong>
            <small>{shiftLocation(shift)}</small>
            <em>{formatOperationalDateTime(shift.startsAt, { timeZone: displayTimeZone })} - {formatTime(shift.endsAt, displayTimeZone)}</em>
          </span>
          <b>{shiftRequirementLabel(shift.requiresArmed)}</b>
          {shift.isOvertime ? <b>Projected OT</b> : null}
        </label>
      ))}
    </fieldset>
  )
}

function PunchControls({
  canPunch,
  dashboard,
  pending,
  onPunch,
}: {
  canPunch: boolean
  dashboard: TimekeepingDashboard
  pending: boolean
  onPunch: (kind: TimeEventKind, shiftId?: string | null) => void
}) {
  const state = activeTimeState(dashboard.lastEvent)
  const [selectedShiftId, setSelectedShiftId] = useState<string | null>(null)
  const copy = stateCopy[state]
  const displayTimeZone = personalDisplayTimeZone(dashboard.employee.timeZone)
  const currentShift = activeShift(dashboard)
  const actions = nextTimeEventKinds(state)
  const plan = selfClockInPlan(dashboard, selectedShiftId)
  const clockInLabel = plan.resume ? 'Resume work' : actionLabels.clock_in

  useEffect(() => {
    if (selectedShiftId && plan.target?.shiftId !== selectedShiftId) setSelectedShiftId(null)
  }, [plan.target, selectedShiftId])

  return (
    <section className={`time-clock-card time-clock-card--${state}`} aria-labelledby="time-clock-title">
      <div className="time-clock-card__header">
        <div>
          <p className="eyebrow">Current status</p>
          <h2 id="time-clock-title">{copy.title}</h2>
          <p>{copy.body}</p>
        </div>
        <div className="time-server-box">
          <span>Official server time</span>
          <strong>{formatTime(dashboard.serverTimestamp, displayTimeZone)}</strong>
        </div>
      </div>

      {state === 'off_clock' ? (
        <ShiftPicker
          plan={plan}
          displayTimeZone={displayTimeZone}
          onSelect={setSelectedShiftId}
        />
      ) : currentShift ? (
        <div className="active-shift-card">
          <Clock3 aria-hidden="true" size={23} />
          <div>
            <strong>{shiftTitle(currentShift)}</strong>
            <span>{shiftLocation(currentShift)} · {formatTime(currentShift.startsAt, displayTimeZone)} - {formatTime(currentShift.endsAt, displayTimeZone)}</span>
          </div>
        </div>
      ) : (
        <div className="active-shift-card">
          <Clock3 aria-hidden="true" size={23} />
          <div>
            <strong>Unscheduled active time</strong>
            <span>This session will stay visible for supervisor payroll review.</span>
          </div>
        </div>
      )}

      <div className="time-action-row">
        {actions.map((kind) => (
          <button
            className={kind === 'clock_in' || kind === 'clock_out' ? 'primary-action' : 'secondary-button'}
            disabled={pending || !canPunch || (kind === 'clock_in' && !plan.target)}
            key={kind}
            onClick={() => {
              if (kind === 'clock_in' && !plan.target) return
              if (kind === 'clock_in' && plan?.resume && !window.confirm('Resume work on the same shift? This starts a new time segment and keeps your previous punches.')) return
              onPunch(kind, kind === 'clock_in' ? plan.target?.shiftId : undefined)
            }}
            type="button"
          >
            {kind === 'break_start' || kind === 'break_end' ? <Coffee aria-hidden="true" size={18} /> : <Timer aria-hidden="true" size={18} />}
            {pending ? 'Recording...' : kind === 'clock_in' ? clockInLabel : actionLabels[kind]}
          </button>
        ))}
      </div>
      <small className="my-time-official-note">
        {canPunch
          ? 'Official time is recorded by the secure server. This panel updates as soon as the punch is saved.'
          : 'Your account can view time, but time clock punches are not enabled.'}
      </small>
    </section>
  )
}

function RecentEvents({ events }: { events: TimekeepingEvent[] }) {
  if (events.length === 0) {
    return (
      <DataStatePanel icon={History} title="No punches recorded today">
        <p>Your clock-in, break, and clock-out events will appear here as soon as they are recorded.</p>
      </DataStatePanel>
    )
  }

  return (
    <section className="time-panel" aria-labelledby="recent-time-title">
      <div className="section-heading">
        <div>
          <p className="eyebrow">Today</p>
          <h2 id="recent-time-title">Recorded time events</h2>
        </div>
      </div>
      <ol className="time-event-list">
        {events.map((event) => (
          <li className={event.voided ? 'time-event time-event--voided' : 'time-event'} key={event.id}>
            <span><Clock3 aria-hidden="true" size={18} /></span>
            <div>
              <strong>{eventLabels[event.kind]}</strong>
              <small>{formatDate(event.recordedAt)} · {formatTime(event.recordedAt)} · {event.source.replaceAll('_', ' ')}</small>
            </div>
            {event.voided ? <em>Voided</em> : event.pendingCorrection ? <em>Correction pending</em> : null}
          </li>
        ))}
      </ol>
    </section>
  )
}

function exceptionLabel(code: string): string {
  return code.replaceAll('_', ' ')
}

function exportPayrollCsv(review: TimekeepingReview) {
  const csv = reviewRowsToPayrollSummaryCsv(review.rows)
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = `sygshift-payroll-summary-${review.fromDate}-to-${review.throughDate}.csv`
  anchor.click()
  URL.revokeObjectURL(url)
}

function PayrollRulesPanel({ review }: { review: TimekeepingReview }) {
  const rules = review.payrollRules
  if (!rules) return null

  return (
    <section className="payroll-rules-panel" aria-label="Active payroll rules">
      <article>
        <span>Payroll week</span>
        <strong>{rules.weekStartsOnLabel} 12:00 AM - Saturday 11:59 PM</strong>
        <small>{formatDateOnly(review.fromDate)} to {formatDateOnly(review.throughDate)}</small>
      </article>
      <article>
        <span>Overtime</span>
        <strong>{payrollHours(rules.dailyOvertimeMinutes)} daily / {payrollHours(rules.weeklyOvertimeMinutes)} weekly</strong>
        <small>Daily and consecutive OT are counted first. Weekly OT excludes those minutes.</small>
      </article>
      <article>
        <span>Export source</span>
        <strong>Clock-in/out records only</strong>
        <small>Scheduled hours and salary defaults are excluded from payroll export.</small>
      </article>
      <article>
        <span>Breaks</span>
        <strong>{rules.unpaidBreaks ? 'Unpaid' : 'Paid'}</strong>
        <small>Typical break: {rules.defaultBreakMinutes} minutes.</small>
      </article>
    </section>
  )
}

function MyTimeHistory({ dashboard, defaultDate }: { dashboard: TimekeepingDashboard; defaultDate: string }) {
  const defaultPayrollWeek = useMemo(() => payrollWeekRange(defaultDate), [defaultDate])
  const [fromDate, setFromDate] = useState(defaultPayrollWeek.fromDate)
  const [throughDate, setThroughDate] = useState(defaultPayrollWeek.throughDate)
  const reviewQuery = useQuery({
    queryKey: ['my-timekeeping-review', dashboard.employee.id, fromDate, throughDate],
    queryFn: () => getOwnTimekeepingReview({
      employeeId: dashboard.employee.id,
      fromDate,
      throughDate,
    }),
  })
  const review = reviewQuery.data

  return (
    <section className="my-time-history" aria-labelledby="my-time-history-title">
      <div className="my-time-history__heading">
        <div>
          <p className="eyebrow">My time</p>
          <h2 id="my-time-history-title">My Time & Attendance</h2>
          <p>
            View your own pay-period time, breaks, overtime, salary defaults, and pending corrections.
            Team payroll tools stay separate for supervisors and admins.
          </p>
        </div>
        <div className="time-review-range" aria-label="My time date range">
          <label><span>From</span><input max={throughDate} onChange={(event) => setFromDate(event.target.value)} type="date" value={fromDate} /></label>
          <label><span>Through</span><input min={fromDate} onChange={(event) => setThroughDate(event.target.value)} type="date" value={throughDate} /></label>
        </div>
      </div>

      {reviewQuery.isPending ? (
        <DataStatePanel icon={FileClock} title="Loading your time"><p>Calculating your time records for the selected range.</p></DataStatePanel>
      ) : reviewQuery.isError ? (
        <DataStatePanel icon={ShieldAlert} title="Your time could not be loaded" tone="error"><p>{reviewQuery.error.message}</p></DataStatePanel>
      ) : review ? (
        <>
          <section className="my-time-history__metrics" aria-label="My time totals">
            <article>
              <span>Total paid</span>
              <strong>{payrollHours(review.summary.paidMinutes)} hr</strong>
              <small>Total paid time in this range.</small>
            </article>
            <article>
              <span>Regular category</span>
              <strong>{payrollHours(review.summary.regularCategoryMinutes ?? 0)} hr</strong>
              <small>Includes overtime in this category.</small>
            </article>
            <article><span>EP</span><strong>{payrollHours(review.summary.epMinutes ?? 0)} hr</strong><small>Executive Protection hours.</small></article>
            <article><span>TRUEP</span><strong>{payrollHours(review.summary.truepMinutes ?? 0)} hr</strong><small>TRUEP hours.</small></article>
            <article><span>Non-overtime</span><strong>{payrollHours(review.summary.regularMinutes)} hr</strong><small>Worked hours before overtime.</small></article>
            <article className={review.summary.overtimeMinutes ? 'import-metric--attention' : ''}>
              <span>OT</span>
              <strong>{payrollHours(review.summary.overtimeMinutes)} hr</strong>
              <small>Daily, consecutive or weekly overtime, already included in one category.</small>
            </article>
            {(review.summary.unclassifiedCategoryMinutes ?? 0) > 0 ? <article className="import-metric--attention"><span>Legacy unclassified</span><strong>{payrollHours(review.summary.unclassifiedCategoryMinutes ?? 0)} hr</strong><small>Historical locked hours without a recorded category.</small></article> : null}
            <article className={review.summary.pendingCorrectionCount ? 'import-metric--attention' : ''}>
              <span>Corrections</span>
              <strong>{review.summary.pendingCorrectionCount}</strong>
              <small>Waiting for supervisor review.</small>
            </article>
          </section>
          <div className="inline-note">Regular, EP, and TRUEP partition actual clocked worked hours only. Salary defaults stay separate. Do not add overtime on top of those category totals.</div>

          {review.rows.length === 0 ? (
            <DataStatePanel icon={FileClock} title="No time records in this range">
              <p>Your punches or salary default will appear here once time exists for the selected dates.</p>
            </DataStatePanel>
          ) : (
            <div className="my-time-history__list" aria-label="My time records">
              {review.rows.map((row) => (
                <article className="my-time-row" key={`${row.employeeId}-${row.shiftId ?? row.rowKind}-${row.operationalDate}`}>
                  <div className="my-time-row__date">
                    <strong>{formatDateOnly(row.operationalDate)}</strong>
                    <span>{row.rowKind === 'salary_default' ? 'Salary default' : row.locationName}</span>
                  </div>
                  <div>
                    <strong>{row.postName ?? row.eventName ?? row.locationName}</strong>
                    <span>
                      {row.firstClockIn ? formatTime(row.firstClockIn, row.timeZone) : '—'}
                      {' '}to{' '}
                      {row.lastClockOut ? formatTime(row.lastClockOut, row.timeZone) : '—'}
                    </span>
                    {row.payrollNotes.length > 0 ? <small>{row.payrollNotes.join(' ')}</small> : null}
                  </div>
                  <div className="my-time-row__hours">
                    <strong>{payrollHours(row.paidMinutes)} hr</strong>
                    <span>{row.rowKind === 'salary_default'
                      ? 'Salary default'
                      : `${row.mixedPayrollCategories ? 'Conflicting payroll categories' : row.payrollCategoryLabel ?? payrollCategoryLabel(row.payrollCategory)} · ${row.breakMinutes} break min`}</span>
                  </div>
                  <div className="my-time-row__status">
                    {isPayrollRowReady(row) ? (
                      <span className="payroll-status payroll-status--ready">Ready</span>
                    ) : (
                      <span className="payroll-status payroll-status--hold">Needs review</span>
                    )}
                    {row.exceptionCodes.length > 0 ? <small>{row.exceptionCodes.map(exceptionLabel).join(', ')}</small> : null}
                  </div>
                </article>
              ))}
            </div>
          )}
        </>
      ) : null}
    </section>
  )
}

function PayrollReviewTable({
  canManageTime,
  rows,
  onReviewEmployeeTime,
}: {
  canManageTime: boolean
  rows: TimekeepingReviewRow[]
  onReviewEmployeeTime: (row: TimekeepingReviewRow) => void
}) {
  if (rows.length === 0) {
    return (
      <DataStatePanel icon={FileClock} title="No time records in this range">
        <p>Recorded punches will appear here once employees begin using the time clock.</p>
      </DataStatePanel>
    )
  }

  return (
    <div className="time-review-table-wrap">
      <table className="time-review-table">
        <thead>
          <tr>
            <th>Employee</th>
            <th>Type</th>
            <th>Date</th>
            <th>Location</th>
            <th>Clock in</th>
            <th>Clock out</th>
            <th>Payroll category</th>
            <th>Regular category</th>
            <th>EP</th>
            <th>TRUEP</th>
            <th>Non-OT</th>
            <th>OT <span className="sr-only">included in category totals</span></th>
            <th>Total worked</th>
            <th>Status</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => {
            const categoryMinutes = payrollCategoryAllocation(row)
            return (
            <tr key={`${row.employeeId}-${row.shiftId ?? 'unscheduled'}-${row.operationalDate}`}>
              <td>
                <strong>{row.employeeName}</strong>
                <span>@{row.username}</span>
                {canManageTime ? (
                  <button className="time-review-jump-button" onClick={() => onReviewEmployeeTime(row)} type="button">
                    Review / edit time
                  </button>
                ) : null}
              </td>
              <td>
                <strong>{rowKindLabels[row.rowKind]}</strong>
                {row.weekStartsOn && row.weekEndsOn ? <span>{formatDateOnly(row.weekStartsOn)} - {formatDateOnly(row.weekEndsOn)}</span> : null}
              </td>
              <td>{formatDateOnly(row.operationalDate)}</td>
              <td>
                <strong>{row.locationName}</strong>
                <span>{[row.siteCode, row.postName ?? row.eventName].filter(Boolean).join(' · ') || 'Time clock'}</span>
              </td>
              <td>{row.firstClockIn ? formatTime(row.firstClockIn, row.timeZone) : row.rowKind === 'salary_default' ? 'Payroll default' : 'Missing'}</td>
              <td>{row.lastClockOut ? formatTime(row.lastClockOut, row.timeZone) : row.rowKind === 'salary_default' ? 'Payroll default' : 'Missing'}</td>
              <td>
                <strong>{row.mixedPayrollCategories ? 'Needs review' : row.payrollCategoryLabel ?? payrollCategoryLabel(row.payrollCategory)}</strong>
                {!row.payrollCategory ? <span>Legacy locked row</span> : null}
              </td>
              <td><strong>{payrollHours(categoryMinutes.regularCategoryMinutes)} hr</strong></td>
              <td><strong>{payrollHours(categoryMinutes.epMinutes)} hr</strong></td>
              <td><strong>{payrollHours(categoryMinutes.truepMinutes)} hr</strong></td>
              <td>
                <strong>{payrollHours(row.regularMinutes)} hr</strong>
                {row.salaryDefaultMinutes > 0 ? <span>{payrollHours(row.salaryDefaultMinutes)} salary default</span> : null}
              </td>
              <td>
                <strong>{payrollHours(row.overtimeMinutes)} hr</strong>
                {row.timeOffMinutes > 0 ? <span>{payrollHours(row.timeOffMinutes)} time off</span> : null}
              </td>
              <td>
                <strong>{payrollHours(row.paidMinutes)} hr</strong>
                <span>{row.breakMinutes} break min</span>
              </td>
              <td>
                {isPayrollRowReady(row) ? (
                  <span className="payroll-status payroll-status--ready">Ready</span>
                ) : (
                  <span className="payroll-status payroll-status--hold">Needs review</span>
                )}
                {row.exceptionCodes.length > 0 ? (
                  <small>{row.exceptionCodes.map(exceptionLabel).join(', ')}</small>
                ) : null}
                {row.payrollNotes.length > 0 ? (
                  <small>{row.payrollNotes.join(' ')}</small>
                ) : null}
              </td>
            </tr>
          )})}
        </tbody>
      </table>
    </div>
  )
}

function CorrectionReviewCard({
  correction,
  pending,
  onDecision,
}: {
  correction: PendingCorrection
  pending: boolean
  onDecision: (approved: boolean, note: string | null) => void
}) {
  const [decisionNote, setDecisionNote] = useState('')

  return (
    <article className="correction-card">
      <div>
        <span className="payroll-status payroll-status--hold">{correction.voided ? 'Void requested' : 'Time change requested'}</span>
        <h3>{correction.employeeName}</h3><small>Request #{correction.id.slice(0, 8)}</small>
        <p>
          {eventLabels[correction.kind]} at {formatReviewPunch(correction.recordedAt)}
          {correction.replacementTime ? ` → ${formatReviewPunch(correction.replacementTime)}` : ''}
        </p>
        <blockquote>{correction.reason}</blockquote>
      </div>
      <div className="correction-card__actions">
        <button
          className="secondary-button"
          disabled={pending || decisionNote.trim().length < 3}
          onClick={() => onDecision(true, decisionNote.trim())}
          type="button"
        >
          Approve
        </button>
        <label>
          <span >Decision note for {correction.employeeName}</span>
          <textarea
            maxLength={700}
            onChange={(event) => setDecisionNote(event.target.value)}
            required minLength={3} placeholder="Required for either decision (at least 3 characters)"
            rows={2}
            value={decisionNote}
          />
        </label>
        <button
          className="danger-primary"
          disabled={pending || decisionNote.trim().length < 3}
          onClick={() => onDecision(false, decisionNote.trim())}
          type="button"
        >
          Decline
        </button>
      </div>
    </article>
  )
}

function PendingCorrections({
  corrections,
  pending,
  onDecision,
}: {
  corrections: PendingCorrection[]
  pending: boolean
  onDecision: (correctionId: string, approved: boolean, note: string | null) => void
}) {
  if (corrections.length === 0) {
    return (
      <DataStatePanel icon={CheckCircle2} title="No correction requests are waiting">
        <p>Employee correction requests will appear here before they affect payroll-ready totals.</p>
      </DataStatePanel>
    )
  }

  return (
    <div className="correction-list">
      {corrections.map((correction) => (
        <CorrectionReviewCard
          correction={correction}
          key={correction.id}
          onDecision={(approved, note) => onDecision(correction.id, approved, note)}
          pending={pending}
        />
      ))}
    </div>
  )
}

function PayrollExportHistoryList({ batches }: { batches: PayrollExportBatch[] }) {
  if (batches.length === 0) {
    return (
      <DataStatePanel icon={Archive} title="No locked payroll exports yet">
        <p>Locked batches will appear here after a supervisor exports a clean review range.</p>
      </DataStatePanel>
    )
  }

  return (
    <ol className="payroll-export-history-list">
      {batches.map((batch) => (
        <li className="payroll-export-history-item" key={batch.id}>
          <div>
            <strong>{batch.fromDate} to {batch.throughDate}</strong>
            <span>{batch.rowCount} rows · {payrollHours(batch.paidMinutes)} paid hours · locked by {batch.createdByName ?? 'Unknown'}</span>
            <small>{formatDate(batch.createdAt)} · {formatTime(batch.createdAt)} · {shortDigest(batch.digest)}</small>
          </div>
          <p>{batch.note}</p>
        </li>
      ))}
    </ol>
  )
}

function SupervisorTimeReview({
  canExportPayroll,
  canManageTime,
  defaultDate,
  onReviewEmployeeTime,
}: {
  canExportPayroll: boolean
  canManageTime: boolean
  defaultDate: string
  onReviewEmployeeTime: (row: TimekeepingReviewRow) => void
}) {
  const queryClient = useQueryClient()
  const defaultPayrollWeek = useMemo(() => payrollWeekRange(defaultDate), [defaultDate])
  const [fromDate, setFromDate] = useState(defaultPayrollWeek.fromDate)
  const [throughDate, setThroughDate] = useState(defaultPayrollWeek.throughDate)
  const [exportNote, setExportNote] = useState('')
  const [lastExport, setLastExport] = useState<PayrollExportBatch | null>(null)
  const reviewQuery = useQuery({
    queryKey: ['timekeeping-review', fromDate, throughDate],
    queryFn: () => getTimekeepingReview({ fromDate, throughDate }),
    retry: shouldRetryTimekeepingReview,
  })
  const exportHistoryQuery = useQuery({
    queryKey: ['payroll-export-history'],
    queryFn: () => getPayrollExportHistory(12),
  })
  const correctionMutation = useMutation({
    mutationFn: (input: { correctionId: string; approved: boolean; note: string | null }) => reviewTimeEventCorrection(input),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['timekeeping-review'] }),
        queryClient.invalidateQueries({ queryKey: ['timekeeping-dashboard'] }),
      ])
    },
  })
  const exportMutation = useMutation({
    mutationFn: (note: string) => createPayrollExportBatch({ fromDate, throughDate, note }),
    onSuccess: async (batch) => {
      setLastExport(batch)
      setExportNote('')
      await queryClient.invalidateQueries({ queryKey: ['payroll-export-history'] })
    },
  })
  const review = useMemo(() => workedTimePayrollReview(reviewQuery.data), [reviewQuery.data])
  const lockBlockedReason = payrollLockBlocker(reviewQuery.data)
  const canLockExport = Boolean(canExportPayroll && review && lockBlockedReason === '' && exportNote.trim().length > 0 && !exportMutation.isPending)

  return (
    <section className="time-review-workbench" aria-labelledby="supervisor-time-title">
      <div className="time-review-workbench__heading">
        <div>
          <p className="eyebrow">Supervisor payroll review</p>
          <h2 id="supervisor-time-title">Review time before payroll export</h2>
          <p>Rows stay marked “Needs review” until the punch sequence is complete and correction requests are resolved.</p>
        </div>
        <div className="time-review-range" aria-label="Time review date range">
          <label><span>From</span><input max={throughDate} onChange={(event) => setFromDate(event.target.value)} type="date" value={fromDate} /></label>
          <label><span>Through</span><input min={fromDate} onChange={(event) => setThroughDate(event.target.value)} type="date" value={throughDate} /></label>
        </div>
      </div>

      {reviewQuery.isPending ? (
        <DataStatePanel icon={FileClock} title="Loading payroll review"><p>Calculating paid time, breaks, corrections, and exception flags.</p></DataStatePanel>
      ) : reviewQuery.isError ? (
        <DataStatePanel icon={ShieldAlert} title="Payroll review unavailable" tone="error"><p>{timekeepingReviewErrorMessage(reviewQuery.error)}</p></DataStatePanel>
      ) : review ? (
        <>
          <section className="time-review-metrics" aria-label="Payroll review totals">
            <article><span>Worked rows</span><strong>{review.summary.rowCount}</strong><small>Clock-in/out groups in range</small></article>
            <article><span>Total worked</span><strong>{payrollHours(review.summary.paidMinutes)}</strong><small>Worked-time export preview</small></article>
            <article><span>Regular category</span><strong>{payrollHours(review.summary.regularCategoryMinutes ?? 0)}</strong><small>Includes OT worked in this category</small></article>
            <article><span>EP</span><strong>{payrollHours(review.summary.epMinutes ?? 0)}</strong><small>Executive Protection hours</small></article>
            <article><span>TRUEP</span><strong>{payrollHours(review.summary.truepMinutes ?? 0)}</strong><small>TRUEP hours</small></article>
            <article><span>Non-overtime</span><strong>{payrollHours(review.summary.regularMinutes)}</strong><small>Worked hours before overtime</small></article>
            <article className={review.summary.overtimeMinutes ? 'import-metric--attention' : ''}><span>OT</span><strong>{payrollHours(review.summary.overtimeMinutes)}</strong><small>Included in one category total</small></article>
            {(review.summary.unclassifiedCategoryMinutes ?? 0) > 0 ? <article className="import-metric--attention"><span>Legacy unclassified</span><strong>{payrollHours(review.summary.unclassifiedCategoryMinutes ?? 0)}</strong><small>Preserved historical locked hours</small></article> : null}
          </section>

          <PayrollRulesPanel review={review} />
          {isPartialPayrollWeek(fromDate, throughDate, review.payrollRules?.weekStartsOn) ? <div className="inline-note">{partialWeekWarning}</div> : null}

          <div className="inline-note">
            Payroll export includes only time recorded by SygShift clock-in/out punches. Scheduled shifts and salary
            default rows are not exported. Regular, EP, and TRUEP partition total worked hours; overtime is already included in one category and must not be added again.
          </div>

          {correctionMutation.isError ? <div className="inline-alert" role="alert">{correctionMutation.error.message}</div> : null}

          <div className="time-review-actions">
            <p><FileWarning aria-hidden="true" size={18} /> CSV is a preview for checking totals. Locking creates the official payroll audit batch.</p>
            {canExportPayroll ? (
              <button className="secondary-button" disabled={review.rows.length === 0} onClick={() => exportPayrollCsv(review)} type="button">
                <Download aria-hidden="true" size={18} /> Export Summary CSV
              </button>
            ) : null}
          </div>

          {canExportPayroll ? (
            <section className="payroll-lock-panel" aria-labelledby="payroll-lock-title">
            <div className="payroll-lock-panel__copy">
              <p className="eyebrow">Controlled export</p>
              <h3 id="payroll-lock-title">Lock clean payroll for this range</h3>
              <p>
                The database rechecks the review before saving anything. If a correction is pending,
                a clock-out is missing, or any row is not ready, the export is blocked.
              </p>
              {lastExport ? (
                <div className="payroll-lock-success" role="status">
                  <CheckCircle2 aria-hidden="true" size={18} />
                  <span>
                    {lastExport.duplicate ? 'This exact payroll batch was already locked.' : 'Payroll export locked.'}
                    {' '}Batch {shortDigest(lastExport.digest)} · {lastExport.rowCount} rows · {payrollHours(lastExport.paidMinutes)} paid hours.
                  </span>
                </div>
              ) : null}
              {exportMutation.isError ? <div className="inline-alert" role="alert">{exportMutation.error.message}</div> : null}
            </div>
            <div className="payroll-lock-controls">
              <label>
                <span>Audit note</span>
                <textarea
                  maxLength={240}
                  onChange={(event) => setExportNote(event.target.value)}
                  placeholder="Example: Reviewed and ready for payroll."
                  rows={3}
                  value={exportNote}
                />
              </label>
              <button
                className="primary-action"
                disabled={!canLockExport}
                onClick={() => exportMutation.mutate(exportNote.trim())}
                type="button"
              >
                <LockKeyhole aria-hidden="true" size={18} />
                {exportMutation.isPending ? 'Locking payroll…' : 'Lock payroll export'}
              </button>
              <small>{lockBlockedReason || (exportNote.trim() ? 'Ready to lock. The server will verify it one more time.' : 'Add a short note before locking payroll.')}</small>
            </div>
            </section>
          ) : null}

          <PayrollReviewTable canManageTime={canManageTime} onReviewEmployeeTime={onReviewEmployeeTime} rows={review.rows} />

          {canManageTime ? (
            <section className="time-panel time-corrections-panel" aria-labelledby="pending-corrections-title">
              <div className="section-heading">
                <div>
                  <p className="eyebrow">Corrections</p>
                  <h2 id="pending-corrections-title">Pending correction requests</h2>
                </div>
              </div>
              <PendingCorrections
                corrections={review.pendingCorrections}
                onDecision={(correctionId, approved, note) => correctionMutation.mutate({ correctionId, approved, note })}
                pending={correctionMutation.isPending}
              />
            </section>
          ) : null}

          <section className="time-panel payroll-history-panel" aria-labelledby="payroll-history-title">
            <div className="section-heading">
              <div>
                <p className="eyebrow">Payroll history</p>
                <h2 id="payroll-history-title">Recent locked export batches</h2>
              </div>
            </div>
            {exportHistoryQuery.isPending ? (
              <DataStatePanel icon={Archive} title="Loading locked exports"><p>Retrieving recent payroll batches from the audit history.</p></DataStatePanel>
            ) : exportHistoryQuery.isError ? (
              <DataStatePanel icon={ShieldAlert} title="Payroll history unavailable" tone="error"><p>{exportHistoryQuery.error.message}</p></DataStatePanel>
            ) : (
              <PayrollExportHistoryList batches={exportHistoryQuery.data} />
            )}
          </section>
        </>
      ) : null}
    </section>
  )
}

function LiveTimekeeping() {
  const queryClient = useQueryClient()
  const punchLocked = useRef(false)
  const earlyClockIn = useEarlyClockInRestriction()
  const [maintenanceFocusRequest, setMaintenanceFocusRequest] = useState<TimeMaintenanceFocusRequest | null>(null)
  const sessionQuery = useQuery({
    queryKey: ['session-context'],
    queryFn: getSessionContext,
    enabled: isSupabaseConfigured,
  })
  const operationalDate = useMemo(() => formatDateKey(operationalToday()), [])
  const ownTimeAllowed = canViewOwnTime(sessionQuery.data)
  const punchAllowed = canUseOwnTimeClock(sessionQuery.data)
  const dashboardQuery = useQuery({
    queryKey: ['timekeeping-dashboard', 'current'],
    queryFn: () => getTimekeepingDashboard(),
    enabled: isSupabaseConfigured && sessionQuery.isSuccess && ownTimeAllowed,
    refetchInterval: 15_000,
  })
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
    },
    onSettled: async () => {
      punchLocked.current = false
      await refreshTimekeepingQueriesAfterPunch(queryClient)
    },
  })

  function recordPunch(kind: TimeEventKind, shiftId?: string | null) {
    if (!punchAllowed || punchLocked.current || punchMutation.isPending) return
    punchLocked.current = true
    punchMutation.mutate({ kind, shiftId })
  }

  if (sessionQuery.isPending || (ownTimeAllowed && dashboardQuery.isPending)) {
    return <DataStatePanel icon={Timer} title="Loading timekeeping"><p>Retrieving your assigned shifts, current status, and today&apos;s recorded punches.</p></DataStatePanel>
  }

  if (sessionQuery.isError || !ownTimeAllowed) {
    return <DataStatePanel icon={ShieldAlert} title="Timekeeping is not enabled" tone="error"><p>Your account does not currently have Time & Attendance access. Ask an admin to add time.self.view or time.punch if this is incorrect.</p></DataStatePanel>
  }

  if (dashboardQuery.isError) {
    return <DataStatePanel icon={ShieldAlert} title="Timekeeping unavailable" tone="error"><p>{dashboardQuery.error.message}</p></DataStatePanel>
  }

  const dashboard = dashboardQuery.data
  if (!dashboard) {
    return <DataStatePanel icon={Timer} title="Loading timekeeping"><p>Waiting for your current clock and schedule data to finish loading.</p></DataStatePanel>
  }

  const session = sessionQuery.data
  const canManageTime = sessionCanManageTime(session)
  const canExportPayroll = sessionCanExportPayroll(session)
  const canReviewPayroll = canManageTime || canExportPayroll

  return (
    <>
      <section className="time-hero-card" aria-labelledby="live-time-title">
        <div className="time-hero-card__icon"><FileClock aria-hidden="true" size={31} /></div>
        <div>
          <p className="eyebrow">Time & Attendance</p>
          <h2 id="live-time-title">{dashboard.employee.displayName}</h2>
          <p>
            @{dashboard.employee.username} · {dashboard.employee.role} · {dashboard.employee.employmentType}
            {' '}employee · Official day {dashboard.operationalDate}
          </p>
        </div>
        <span className={dashboard.pendingCorrectionCount ? 'import-state-pill import-state-pill--attention' : 'import-state-pill'}>
          {dashboard.pendingCorrectionCount ? <CircleAlert aria-hidden="true" size={17} /> : <CheckCircle2 aria-hidden="true" size={17} />}
          {dashboard.pendingCorrectionCount ? `${dashboard.pendingCorrectionCount} ${dashboard.pendingCorrectionCount === 1 ? 'correction' : 'corrections'} pending` : 'No pending corrections'}
        </span>
      </section>

      {punchMutation.isError && !isEarlyClockInBlockedError(punchMutation.error) ? <div className="inline-alert" role="alert">{punchMutation.error instanceof Error ? punchMutation.error.message : 'The time action could not be completed.'}</div> : null}
      {earlyClockIn.acknowledged ? <EarlyClockInAcknowledgmentNotice details={earlyClockIn.acknowledged} /> : null}

      <div className="time-layout">
        <PunchControls
          canPunch={punchAllowed}
          dashboard={dashboard}
          onPunch={recordPunch}
          pending={punchMutation.isPending}
        />

        <section className="time-panel time-panel--guardrails" aria-labelledby="time-rules-title">
          <div className="section-heading">
            <div>
              <p className="eyebrow">Payroll guardrails</p>
              <h2 id="time-rules-title">What SygShift protects</h2>
            </div>
          </div>
          <ul>
            <li>Server time is the official payroll time.</li>
            <li>Device time is stored only for audit comparison.</li>
            <li>Breaks must be closed before clock-out.</li>
            <li>Corrections never overwrite the original punch.</li>
          </ul>
        </section>
      </div>

      <RecentEvents events={dashboard.recentEvents} />

      <MyTimeHistory dashboard={dashboard} defaultDate={dashboard.operationalDate} />

      {canReviewPayroll ? (
        <>
          {canManageTime ? <TimeMaintenanceWorkbench
            defaultDate={operationalDate}
            focusRequest={maintenanceFocusRequest}
            lockEmployeeFilter={Boolean(maintenanceFocusRequest?.punchConflictEventIds?.length)}
            onClose={maintenanceFocusRequest?.punchConflictEventIds?.length ? () => setMaintenanceFocusRequest(null) : undefined}
          /> : null}
          <SupervisorTimeReview
            canExportPayroll={canExportPayroll}
            canManageTime={canManageTime}
            defaultDate={operationalDate}
            onReviewEmployeeTime={(row) => {
              if (!canManageTime) return
              setMaintenanceFocusRequest({
                employeeId: row.employeeId,
                fromDate: row.operationalDate,
                requestId: Date.now(),
                throughDate: row.operationalDate,
                ...(hasPunchConflict(row) ? { shiftId: row.shiftId, ...reviewPunchEvidence(row) } : {}),
              })
            }}
          />
        </>
      ) : null}
      {earlyClockIn.restriction ? (
        <EarlyClockInWarningDialog
          details={earlyClockIn.restriction}
          onAcknowledge={earlyClockIn.acknowledge}
        />
      ) : null}
    </>
  )
}

export function LegacyTimeToolsPage() {
  return (
    <div className="page page--timekeeping">
      <section className="page-intro workforce-intro">
        <div>
          <p className="eyebrow">Operations</p>
          <h1>Time & Attendance</h1>
          <p className="page-summary">
            Clock into scheduled shifts, record breaks, preserve original punch history, and prepare clean
            payroll evidence without making employees fight the system.
          </p>
        </div>
        <div className="access-note"><ShieldAlert aria-hidden="true" size={19} /> Server time is official</div>
      </section>
      {isSupabaseConfigured ? <LiveTimekeeping /> : <VerifiedTimekeepingSetup />}
    </div>
  )
}

export function TimePage() {
  return <TimeCommandCenterPage />
}
