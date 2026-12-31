import { scheduleTimeRisk } from '../schedule/scheduleTimeRisk'
import { useRecoveredSearch } from '../hooks/useScopedRecovery'
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { addDays, addWeeks, format, startOfWeek } from 'date-fns'
import { AlertCircle, BellRing, CalendarCheck2, CalendarDays, CalendarPlus, ChevronLeft, ChevronRight, Copy, DatabaseZap, Edit3, MapPin, Maximize2, MoveHorizontal, Plus, Route, Search, Send, ShieldAlert, Sparkles, Trash2 } from 'lucide-react'
import { Link, useSearchParams } from 'react-router-dom'
import { DataStatePanel } from '../components/DataStatePanel'
import { ModalDialog } from '../components/ModalDialog'
import { ScheduleTimeBasisPanel, type ScheduleTimePreviewRow } from '../components/ScheduleTimeBasisPanel'
import { SchedulePublicationWarning } from '../components/SchedulePublicationWarning'
import { SchedulePublicationReview } from '../components/SchedulePublicationReview'
import { canCheckSchedulePublication } from '../data/schedulePublication'
import { VacancyPatrolRecoveryDialog } from '../components/VacancyPatrolRecoveryDialog'
import {
  getAvailabilityWorkspace,
  type AvailabilityRecord,
} from '../data/availability'
import { getSessionContext, type SessionContext } from '../data/auth'
import {
  addScheduleDraftShiftAssignment,
  assignmentName,
  cancelScheduleDraft,
  copyScheduleWeekToDraft,
  ensureScheduleDraft,
  employeeScheduleRows,
  createSupervisorCoveragePlanBatch,
  getConcurrentDispatchOverlapPreview,
  getSchedulerWeek,
  getScheduleBuilderOptions,
  getScheduledOvertimeCreatePreview,
  getScheduledOvertimePreview,
  getScheduledOvertimeUpdatePreview,
  getWeeklySchedule,
  publishEmployeeScheduleSlice,
  publishScheduleDraft,
  queueSchedulePublishedNotification,
  removeScheduleDraftShift,
  resolveScheduleReviewShift,
  scheduleEmployeeName,
  scheduleReadScope,
  scheduleRows,
  shiftOperationalDate,
  shiftTimeRange,
  updateScheduleDraftShift,
  type PayrollCategory,
  type PublicationScope,
  type ScheduleBuilderEmployee,
  type ScheduleBuilderPost,
  type ScheduledOvertimeCreatePreview,
  type ScheduleShift,
  type WeeklySchedule,
} from '../data/schedule'
import { notificationProcessSummary, processNotificationBatch } from '../data/operations'
import { getMaintenanceStatus } from '../data/maintenance'
import {
  getVacancyPatrolRecoveryMap,
  type VacancyPatrolRecoveryMapItem,
} from '../data/vacancyPatrolRecovery'
import { parseImportedScheduleNote, restoreShiftNoteReferences, visibleShiftNotes } from '../data/sourceNotes'
import { formatPersonalShiftRange, isClosedPublishedVacancy, shiftDisplayTitle, shiftRequirementLabel, trainingSiteCode } from '../lib/shiftDisplay'
import { getSupabaseClient, isSupabaseConfigured } from '../lib/supabase'
import { formatDualClockTime, formatDualTime, operationalToday } from '../lib/time'
import { continentalUsTimeZoneLabel, continentalUsTimeZones, personalDisplayTimeZone } from '../lib/usTimeZones'
import {
  bindViewDateSelectionOwner,
  readViewDateSelection,
  saveViewDateSelection,
  validViewDateKey,
  type ScheduleDateSelection,
  type ViewDateSelectionSurface,
} from '../lib/sessionViewDateSelection'
import { canAccessRoute, scheduleTeamViewPermissions } from '../app/accessPolicy'
import { getEmployeeActionCenter } from '../data/actionCenter'
import { scheduledOvertimePreviewBlocksSave } from '../scheduleDraftEdit'
import { hourLabel, schedulerCheck } from '../lib/schedulerCheck'
import { ShiftHours } from './SchedulerHours'
import { SchedulerRoster, RosterOptions, RosterStatus, ManageTimeOff } from './SchedulerRoster'
import { SchedulerTimeOffDialog } from '../components/SchedulerTimeOffDialog'
import { LeaveReviewContext, coverageSummary, hasLeaveConflict, shiftWindow, type LeaveTarget } from '../schedule/leaveReview'
import { StaffingAdvisories, StaffingEditor } from '../components/StaffingAdvisories'
import { useStaffingAdvisories } from '../data/staffingAdvisories'
import { useSchedulerRoster, type RosterQuery } from '../data/schedulerRoster'
import './schedulerHours.css'
import { downloadScheduleCalendar } from '../schedule/calendar'
import { copyWeekFailureMessage } from '../schedule/copyWeekFeedback'
import { usePersonalScheduleDateBasis } from '../schedule/personalScheduleDate'
import { useSchedulerWorkspace } from '../schedule/schedulerWorkspace'
import { initialGuardView, useSchedulerViewHandoff, useSchedulerViewRecovery, type GridView, type GuardView } from '../schedule/schedulerView'
import '../schedule/schedulerWorkspace.css'
import {
  runAfterScheduleWallClockPreflight,
  inspectScheduleWallClockRange,
  inspectScheduleWallClockRangesForDates,
  scheduleWallClockToInstant,
  requireScheduleRepeatedTimeConfirmation,
  scheduleRepeatedTimeConfirmationKey,
  scheduleTimeBasisLabel,
  storedScheduleRepeatedTimeEditError,
} from '../schedule/timeBasis'

interface OpenShiftFormState {
  mode: 'post' | 'event'
  postId: string
  eventName: string
  eventLocationName: string
  eventSiteId: string
  eventTimeZone: string
  shiftDate: string
  startTime: string
  endTime: string
  headcount: string
  armedHeadcount: string
  employeeId: string
  selectionNotice?: string
  explicitException?: boolean
  assignmentRequirement: 'armed' | 'unarmed'
  isOvertime: boolean
  notes: string
  publishAnnouncement: boolean
  repeatEnabled: boolean
  repeatThroughDate: string
  repeatWeekdays: number[]
  availabilityOverrideNote: string
  credentialOverrideNote: string
  credentialOverrideConfirmedKnown: boolean
  credentialOverrideConfirmedResponsibility: boolean
  overtimeOverrideNote: string
  workType: 'post' | 'training'
  payrollCategory: PayrollCategory
  dispatchMode: 'primary_shift' | 'concurrent_duty'
}

interface SchedulerCoverageLane {
  id: string
  name: string
  label: string
  shifts: ScheduleShift[]
}

interface SchedulerCoverageGroup {
  id: string
  code: string | null
  name: string
  openSlots: number
  weekOpenSlots: number
  reviewCount: number
  shiftCount: number
  status: 'covered' | 'has-open' | 'needs-review' | 'empty'
  lanes: SchedulerCoverageLane[]
}

type EmployeeScheduleRange = '1w' | '2w' | 'month'

interface ShiftEditorState {
  originalShift: ScheduleShift
  editableShift?: ScheduleShift
  status: 'preparing' | 'ready' | 'error'
  message?: string
}

function defaultOpenShiftForm(weekKey: string): OpenShiftFormState {
  return {
    mode: 'post',
    postId: '',
    eventName: '',
    eventLocationName: '',
    eventSiteId: '',
    eventTimeZone: '',
    shiftDate: weekKey,
    startTime: '08:00',
    endTime: '16:00',
    headcount: '1',
    armedHeadcount: '0',
    employeeId: '',
    assignmentRequirement: 'unarmed',
    isOvertime: false,
    notes: '',
    publishAnnouncement: true,
    repeatEnabled: false,
    repeatThroughDate: localDateToDateKey(addDays(dateKeyToLocalDate(weekKey), 6)),
    repeatWeekdays: [new Date(`${weekKey}T00:00:00`).getDay()],
    availabilityOverrideNote: '',
    credentialOverrideNote: '',
    credentialOverrideConfirmedKnown: false,
    credentialOverrideConfirmedResponsibility: false,
    overtimeOverrideNote: '',
    workType: 'post',
    payrollCategory: 'regular',
    dispatchMode: 'primary_shift',
  }
}

function isDispatchCoverageShift(shift: ScheduleShift): boolean {
  return shift.assignment_type === 'dispatch_primary' || shift.assignment_type === 'dispatch_phone_duty'
}

function dispatchCoverageLabel(shift: ScheduleShift): string | null {
  if (shift.assignment_type === 'dispatch_primary') return 'Paid dispatch shift'
  if (shift.assignment_type === 'dispatch_phone_duty') return 'Concurrent dispatch duty'
  return null
}

function payrollCategoryLabel(category: PayrollCategory): string {
  if (category === 'ep') return 'EP'
  if (category === 'truep') return 'TRUEP'
  return 'Regular'
}

function PayrollCategorySelector({
  name,
  onChange,
  value,
}: {
  name: string
  onChange: (category: PayrollCategory) => void
  value: PayrollCategory
}) {
  const options: Array<{ description: string; label: string; value: PayrollCategory }> = [
    { description: 'Default payroll classification.', label: 'Regular', value: 'regular' },
    { description: 'Separates these worked hours into the EP payroll column.', label: 'EP', value: 'ep' },
    { description: 'Separates these worked hours into the TRUEP payroll column.', label: 'TRUEP', value: 'truep' },
  ]

  return (
    <fieldset className="schedule-payroll-category">
      <legend>Payroll classification</legend>
      {options.map((option) => (
        <label className={value === option.value ? 'is-selected' : ''} key={option.value}>
          <input
            checked={value === option.value}
            name={name}
            onChange={() => onChange(option.value)}
            type="radio"
            value={option.value}
          />
          <span>
            <strong>{option.label}</strong>
            <small>{option.description}</small>
          </span>
        </label>
      ))}
      <p>Classification controls separate payroll export columns. Finance and Payroll continue to control rates and overtime treatment.</p>
    </fieldset>
  )
}

function overtimeCountedShiftLabel(shift: ScheduledOvertimeCreatePreview['countedShifts'][number]): string {
  const date = new Intl.DateTimeFormat('en-US', {
    day: '2-digit',
    month: '2-digit',
    timeZone: shift.timeZone,
    year: 'numeric',
  }).format(new Date(shift.startsAt))
  const time = `${formatDualTime(shift.startsAt, { timeZone: shift.timeZone })}–${formatDualTime(shift.endsAt, { timeZone: shift.timeZone })}`
  return `${date} · ${time} · ${(shift.minutes / 60).toFixed(2)} hrs`
}

const weekdayOptions = [
  { value: 0, shortLabel: 'Sun', label: 'Sunday' },
  { value: 1, shortLabel: 'Mon', label: 'Monday' },
  { value: 2, shortLabel: 'Tue', label: 'Tuesday' },
  { value: 3, shortLabel: 'Wed', label: 'Wednesday' },
  { value: 4, shortLabel: 'Thu', label: 'Thursday' },
  { value: 5, shortLabel: 'Fri', label: 'Friday' },
  { value: 6, shortLabel: 'Sat', label: 'Saturday' },
]

function dateKeyToLocalDate(dateKey: string): Date {
  return new Date(`${dateKey}T00:00:00`)
}

function localDateToDateKey(date: Date): string {
  return format(date, 'yyyy-MM-dd')
}

function selectedOpenShiftDateKeys(form: OpenShiftFormState, weekStartsOn: string, weekEndsOn: string): string[] {
  const startKey = form.shiftDate
  if (!validViewDateKey(startKey) || startKey < weekStartsOn || startKey > weekEndsOn) return []
  if (!form.repeatEnabled) return [startKey]

  const endKey = form.repeatThroughDate
  if (!validViewDateKey(endKey) || endKey < startKey || endKey > weekEndsOn) return []
  const selectedWeekdays = new Set(form.repeatWeekdays)
  const dates: string[] = []

  for (
    let current = dateKeyToLocalDate(startKey);
    localDateToDateKey(current) <= endKey;
    current = addDays(current, 1)
  ) {
    if (selectedWeekdays.has(current.getDay())) {
      dates.push(localDateToDateKey(current))
    }
  }

  return dates
}

function builderEmployeeName(employee: ScheduleBuilderEmployee): string {
  return scheduleEmployeeName(employee)
}

function builderEmployeeOptionLabel(employee: ScheduleBuilderEmployee): string {
  const details = [
    employee.employee_number,
    employee.has_armed_guard_credential ? 'armed credential on file' : 'no armed credential on file',
    employee.employment_type === 'salary' ? 'salary' : null,
    employee.employment_type === 'flex' ? 'flex' : null,
  ].filter(Boolean)
  return `${builderEmployeeName(employee)}${details.length ? ` · ${details.join(' · ')}` : ''}`
}

function selectedBuilderEmployee(employees: ScheduleBuilderEmployee[], employeeId: string | null | undefined): ScheduleBuilderEmployee | null {
  if (!employeeId) return null
  return employees.find((employee) => employee.id === employeeId) ?? null
}

// Both editors already request the server-verified roster for the exact opening
// (including unsaved timing changes). Never rank a whole draft or stale results.
function verifiedSuggestions(shift: ScheduleShift, employees: ScheduleBuilderEmployee[], roster: RosterQuery) {
  if (!roster.data || roster.isFetching || !roster.hasShift || !operationalOpenSlots(shift)) return []
  return employees.flatMap(employee => {
    const row = roster.byId.get(employee.id)
    if (!row?.available || !row.qualified || row.blockers.length || row.warnings.length
      || row.projection?.shiftId !== shift.id || row.projection.requiresOverride || employeeOwnsShift(shift, employee.id)
      || row.status === 'restricted') return []
    const approved = !row.expired && (row.status === 'approved' || row.status === 'preferred')
    if (!approved && (!row.fieldStaff || roster.data?.mode === 'restricted')) return []
    return [{
      employeeId: employee.id, name: builderEmployeeName(employee), minutes: row.currentMinutes,
      reason: hourLabel(row.currentMinutes) + ' scheduled · ' + hourLabel(row.projection.resultingMinutes) + ' projected',
    }]
  }).sort((a, b) => a.minutes - b.minutes || a.name.localeCompare(b.name))
}

function sessionHasAnyPermission(session: SessionContext | null | undefined, permissions: readonly string[]): boolean {
  return permissions.some((permission) => session?.permissions.includes(permission))
}

function builderEmployeeMatchesSearch(employee: ScheduleBuilderEmployee, query: string, roster: RosterQuery): boolean {
  const term = query.trim().toLocaleLowerCase()
  if (!term) return true
  const searchable = [
    builderEmployeeName(employee),
    employee.first_name, employee.last_name, employee.employee_number,
    roster.byId.get(employee.id)?.guardLicenseNumber,
    employee.role.replaceAll('_', ' '),
    employee.employment_type,
    employee.has_armed_guard_credential ? 'armed credential armed guard' : 'unarmed no armed credential',
  ].join(' ').toLocaleLowerCase()
  return searchable.includes(term)
}

function filterBuilderEmployees(
  employees: ScheduleBuilderEmployee[],
  query: string,
  selectedEmployeeId: string | null | undefined,
  roster: RosterQuery,
): ScheduleBuilderEmployee[] {
  const matches = employees.filter((employee) => builderEmployeeMatchesSearch(employee, query, roster))
  const selected = selectedBuilderEmployee(employees, selectedEmployeeId)
  if (!selected || matches.some((employee) => employee.id === selected.id)) return matches
  return [selected, ...matches]
}

function needsArmedCredentialOverride(requiresArmed: boolean, employee: ScheduleBuilderEmployee | null, assignment?: { qualified: boolean, blockers: string[] }): boolean {
  // Advance planning must use the qualification on the shift date, not today's badge.
  const qualified = assignment && !assignment.blockers.length ? assignment.qualified : employee?.has_armed_guard_credential
  return Boolean(requiresArmed && employee && !qualified)
}

function credentialOverrideComplete(required: boolean, note: string, confirmedKnown: boolean, confirmedResponsibility: boolean): boolean {
  return !required || Boolean(note.trim() && confirmedKnown && confirmedResponsibility)
}

function assignmentOverrideByKind(
  assignment: ScheduleShift['assignments'][number],
  kind: 'availability' | 'armed_credential' | 'scheduled_overtime',
) {
  return assignment.overrides?.find((override) => override.kind === kind) ?? null
}

function ArmedCredentialOverrideCard({
  compact = false,
  confirmedKnown,
  confirmedResponsibility,
  employeeName,
  note,
  onConfirmedKnownChange,
  onConfirmedResponsibilityChange,
  onNoteChange,
}: {
  compact?: boolean
  confirmedKnown: boolean
  confirmedResponsibility: boolean
  employeeName: string
  note: string
  onConfirmedKnownChange: (value: boolean) => void
  onConfirmedResponsibilityChange: (value: boolean) => void
  onNoteChange: (value: string) => void
}) {
  return (
    <div className={`availability-override-card availability-override-card--credential${compact ? ' availability-override-card--compact' : ''}`}>
      <ShieldAlert aria-hidden="true" size={18} />
      <div>
        <strong>Armed credential override required</strong>
        <p>
          {employeeName} does not have an active armed credential recorded in SygShift. Continue only if leadership has verified they are allowed to work this armed post.
        </p>
        <label className="override-check-field">
          <input
            checked={confirmedKnown}
            onChange={(event) => onConfirmedKnownChange(event.target.checked)}
            required
            type="checkbox"
          />
          <span>I understand there is no armed credential on file for this employee.</span>
        </label>
        <label className="override-check-field">
          <input
            checked={confirmedResponsibility}
            onChange={(event) => onConfirmedResponsibilityChange(event.target.checked)}
            required
            type="checkbox"
          />
          <span>I confirm they are authorized outside SygShift and this exception should be logged.</span>
        </label>
        <label>
          Override reason
          <textarea
            maxLength={2000}
            onChange={(event) => onNoteChange(event.target.value)}
            placeholder="Example: Armed license verified by Michelle; document pending upload."
            required
            rows={2}
            value={note}
          />
        </label>
      </div>
    </div>
  )
}

function timeToMinutes(value: string | null | undefined): number | null {
  if (!value) return null
  const [hoursText, minutesText] = value.split(':')
  const hours = Number(hoursText)
  const minutes = Number(minutesText)
  if (Number.isNaN(hours) || Number.isNaN(minutes)) return null
  return hours * 60 + minutes
}

function availabilityDateApplies(record: AvailabilityRecord, dateKey: string): boolean {
  if (record.approvalStatus !== 'approved' || record.availabilityStatus !== 'unavailable') return false
  if (record.startsOn > dateKey || record.endsOn < dateKey) return false
  if (record.dayOfWeek === null) return true
  const dayOfWeek = new Date(`${dateKey}T12:00:00`).getDay()
  return record.dayOfWeek === dayOfWeek
}

function availabilityTimeApplies(record: AvailabilityRecord, startTime: string, endTime: string): boolean {
  if (!record.startTime || !record.endTime) return true
  const recordStart = timeToMinutes(record.startTime)
  const recordEnd = timeToMinutes(record.endTime)
  const shiftStart = timeToMinutes(startTime)
  const shiftEnd = timeToMinutes(endTime)
  if (recordStart === null || recordEnd === null || shiftStart === null || shiftEnd === null) return true
  if (shiftEnd <= shiftStart) return true
  return recordStart < shiftEnd && recordEnd > shiftStart
}

function findAvailabilityConflict(
  records: AvailabilityRecord[],
  employeeId: string | null | undefined,
  dateKey: string,
  startTime: string,
  endTime: string,
): AvailabilityRecord | null {
  if (!employeeId || !dateKey || !startTime || !endTime) return null
  return records.find((record) =>
    record.employeeId === employeeId
    && availabilityDateApplies(record, dateKey)
    && availabilityTimeApplies(record, startTime, endTime),
  ) ?? null
}

function availabilityConflictText(record: AvailabilityRecord): string {
  const day = record.dayOfWeek === null
    ? 'selected date'
    : ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'][record.dayOfWeek]
  const time = record.startTime || record.endTime
    ? ` from ${record.startTime ? formatDualClockTime(record.startTime) : 'start'} to ${record.endTime ? formatDualClockTime(record.endTime) : 'end'}`
    : ' all day'
  return `${record.employeeName} is marked unavailable for ${day}${time}. Add an override reason if they confirmed this shift is okay.`
}

function dateKeyDisplay(dateKey: string): string {
  return format(new Date(`${dateKey}T12:00:00`), 'MM/dd/yyyy')
}

function employeeScheduleRangeLabel(range: EmployeeScheduleRange): string {
  if (range === 'month') return 'Month'
  return range === '2w' ? '2 weeks' : '1 week'
}

function employeeScheduleWeekCount(range: EmployeeScheduleRange): number {
  if (range === 'month') return 4
  return range === '2w' ? 2 : 1
}

function employeeScheduleDisplayStart(weekStart: Date): Date {
  return startOfWeek(weekStart, { weekStartsOn: 0 })
}

function employeeScheduleCoverageWeekKeys(days: Date[]): string[] {
  return [...new Set(days.map((day) => format(startOfWeek(day, { weekStartsOn: 0 }), 'yyyy-MM-dd')))]
}

function shiftSiteLabel(shift: ScheduleShift): string {
  return shift.post?.site.name
    ?? shift.event?.site?.name
    ?? shift.event?.location_name
    ?? 'Location pending'
}

function shiftPostLabel(shift: ScheduleShift): string {
  return shiftDisplayTitle({
    eventName: shift.event?.name,
    postName: shift.post?.name,
    requiresArmed: shift.requires_armed,
  }, 'Shift')
}

function employeeOwnsShift(shift: ScheduleShift, employeeId: string | null | undefined): boolean {
  if (!employeeId) return false
  return shift.assignments.some((assignment) => assignment.employee.id === employeeId)
}

function operationalAssignmentCount(shift: ScheduleShift): number {
  if (shift.coverage?.marker !== 'call_off') return shift.assignments.length
  return shift.assignments.filter((assignment) => assignment.employee.id !== shift.coverage?.absentEmployeeId).length
}

function operationalOpenSlots(shift: ScheduleShift): number {
  return Math.max(shift.headcount_required - operationalAssignmentCount(shift), 0)
}

function weekOpenSlots(shifts: ScheduleShift[]) {
  return shifts.reduce((total, shift) => total + operationalOpenSlots(shift), 0)
}

function openingLabel(week: number, remaining: number) {
  return `${week} open this week · ${remaining} today onward`
}

function vacancyPatrolRecoveryEligible(
  scheduleStatus: WeeklySchedule['status'] | undefined,
  shift: ScheduleShift,
  trustedServerTime?: string,
): boolean {
  return scheduleStatus === 'published'
    && shift.is_open
    && operationalAssignmentCount(shift) === 0
    && !shift.coverage
    && (shift.assignment_type ?? 'standard') === 'standard'
    && (shift.work_type ?? 'post') === 'post'
    && (!trustedServerTime || new Date(shift.ends_at).getTime() > new Date(trustedServerTime).getTime())
}

function vacancyPatrolStageLabel(stage: VacancyPatrolRecoveryMapItem['displayStage']): string {
  if (stage === 'requested') return 'Patrol review'
  if (stage === 'patrol_planned') return 'Patrol planned'
  if (stage === 'partial') return 'Patrol partial'
  if (stage === 'completed') return 'Patrol reconciled'
  if (stage === 'finance_reviewed') return 'Finance reviewed'
  if (stage === 'declined') return 'Patrol declined'
  return 'Patrol canceled'
}

function cleanOperationalShiftNotes(notes: string | null | undefined): string | null {
  const text = visibleShiftNotes(notes).trim()
  if (!text) return null

  const source = parseImportedScheduleNote(text)
  const hasSourceMetadata = Boolean(
    source.assignee
      || source.context
      || source.sheet
      || source.timeCell
      || source.qualification
      || source.status
      || source.importGuardrail
      || source.reviewNeeded,
  )

  if (!hasSourceMetadata) return text

  const cleanLines = text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0)
    .filter((line) => !/^(Imported schedule|Bible source|Source sheet|Source time cell|Qualification source|Assignment status|Assignment import skipped)/i.test(line))
    .filter((line) => !/needs supervisor review|supervisor cleanup|source row|source schedule/i.test(line))

  const cleaned = cleanLines.join(' ').trim()
  return cleaned || null
}

function employeeScheduleMatchesSearch(shift: ScheduleShift, query: string): boolean {
  const term = query.trim().toLocaleLowerCase()
  if (!term) return true

  const searchable = [
    shiftSiteLabel(shift),
    trainingSiteCode(shift),
    shiftPostLabel(shift),
    shift.event?.location_name,
    shift.requires_armed ? 'armed' : 'unarmed',
    shift.is_overtime ? 'overtime' : null,
    cleanOperationalShiftNotes(shift.notes),
  ]
    .filter(Boolean)
    .join(' ')
    .toLocaleLowerCase()

  return searchable.includes(term)
}

function employeeAlreadyAssignedDateKeys(
  schedule: WeeklySchedule | null | undefined, employeeId: string | null | undefined,
  dateKeys: string[], startTime: string, endTime: string, zone?: string | null,
): string[] {
  if (!schedule || !employeeId || !zone || !startTime || !endTime) return []
  const assigned = schedule.shifts.filter(shift => shift.assignment_type !== 'dispatch_phone_duty'
    && shift.assignments.some(a => a.employee.id === employeeId && ['assigned', 'confirmed', 'completed'].includes(a.status)))
  // Compare instants, not matching local calendar dates. A previous night's
  // shift can still occupy the start of a proposed shift in another zone.
  return dateKeys.filter(date => {
    const [range] = inspectScheduleWallClockRangesForDates([date], startTime, endTime, zone)
    return range && assigned.some(s => Date.parse(s.starts_at) < Date.parse(range.endsAt)
      && Date.parse(s.ends_at) > Date.parse(range.startsAt))
  })
}

function shiftLocalTimeValue(shift: ScheduleShift, instant: string, timeZone = shift.time_zone): string {
  const parts = new Intl.DateTimeFormat('en-US', {
    hour: '2-digit',
    hour12: false,
    minute: '2-digit',
    timeZone,
  }).formatToParts(new Date(instant))
  const value = (type: Intl.DateTimeFormatPartTypes) => parts.find((part) => part.type === type)?.value ?? '00'
  return `${value('hour')}:${value('minute')}`
}

function findMatchingDraftShift(draft: { shifts: ScheduleShift[] }, sourceShift: ScheduleShift): ScheduleShift | undefined {
  const sourcePostId = sourceShift.post?.id ?? null
  const sourceEventId = sourceShift.event?.id ?? null

  return draft.shifts.find((candidate) => candidate.id === sourceShift.id)
    ?? draft.shifts.find((candidate) =>
      candidate.starts_at === sourceShift.starts_at
      && candidate.ends_at === sourceShift.ends_at
      && (candidate.post?.id ?? null) === sourcePostId
      && (candidate.event?.id ?? null) === sourceEventId
      && candidate.requires_armed === sourceShift.requires_armed
    )
    ?? draft.shifts.find((candidate) =>
      candidate.starts_at === sourceShift.starts_at
      && candidate.ends_at === sourceShift.ends_at
      && (candidate.post?.site.id ?? candidate.event?.site?.id ?? null) === (sourceShift.post?.site.id ?? sourceShift.event?.site?.id ?? null)
    )
}

function ShiftTimeBasis({ shift, siteZones }: { shift: ScheduleShift; siteZones?: ReadonlyMap<string, string> }) {
  const siteId = shift.post?.site.id ?? shift.event?.site?.id
  const siteZone = siteId ? siteZones?.get(siteId) : null
  return <small className="shift-card__time-basis">
    {scheduleTimeBasisLabel(shift.time_zone_source, shift.time_zone)}
    {siteZone && siteZone !== shift.time_zone && <>
      <br />Site local: {formatPersonalShiftRange(shift.starts_at, shift.ends_at, siteZone, siteZone)}
    </>}
  </small>
}

function ShiftCard({
  canResolveVacancy,
  siteZones,
  shift,
  canEdit,
  canResolve,
  onEdit,
  onResolve,
  onResolveVacancy,
  vacancyRecovery,
  publishedView = false,
  compact = false,
  selected = false,
}: {
  siteZones?: ReadonlyMap<string, string>
  shift: ScheduleShift
  canEdit: boolean
  canResolve: boolean
  canResolveVacancy?: boolean
  onEdit: (shift: ScheduleShift) => void
  onResolve: (shift: ScheduleShift) => void
  onResolveVacancy?: (shift: ScheduleShift) => void
  vacancyRecovery?: VacancyPatrolRecoveryMapItem
  publishedView?: boolean
  compact?: boolean
  selected?: boolean
}) {
  const title = shiftPostLabel(shift)
  const trainingCode = trainingSiteCode(shift)
  const location = shift.post?.site.name ?? shift.event?.location_name ?? shift.event?.site?.name ?? null
  const closedVacancy = publishedView && isClosedPublishedVacancy(shift)
  const openSlots = closedVacancy ? 0 : operationalOpenSlots(shift)
  const source = parseImportedScheduleNote(shift.notes)
  const showSourceReview = source.reviewNeeded || (openSlots > 0 && Boolean(source.assignee))

  return (
    <article
      className={[
        source.reviewNeeded ? 'shift-card shift-card--review-needed' : 'shift-card',
        canEdit ? 'shift-card--editable' : '',
        selected ? 'is-selected' : '',
      ].filter(Boolean).join(' ')}
      onClick={() => {
        if (canEdit) onEdit(shift)
      }}
      onKeyDown={(event) => {
        if (!canEdit) return
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault()
          onEdit(shift)
        }
      }}
      role={canEdit ? 'button' : undefined}
      tabIndex={canEdit ? 0 : undefined}
      title={canEdit ? 'Edit this schedule block' : undefined}
    >
      <div className={isDispatchCoverageShift(shift) ? 'shift-card__heading shift-card__heading--dispatch' : 'shift-card__heading'}>
        <strong>{shiftTimeRange(shift)}</strong>
        {dispatchCoverageLabel(shift) ? <span className="shift-tag shift-tag--dispatch">{dispatchCoverageLabel(shift)}</span> : null}
        {shift.is_overtime ? <span className="shift-tag shift-tag--overtime" title="Schedule label only. Actual overtime is calculated from time worked.">OT</span> : null}
        {shift.payrollCategory !== 'regular' ? <span className="shift-tag shift-tag--payroll">{payrollCategoryLabel(shift.payrollCategory)}</span> : null}
        {shift.coverage?.marker === 'call_off' ? <span className="shift-tag shift-tag--call-off">CALL OFF</span> : null}
        {shift.coverage?.marker === 'coverage' ? <span className="shift-tag shift-tag--coverage">COVERAGE</span> : null}
      </div>
      <ShiftTimeBasis shift={shift} siteZones={siteZones} />
      <span className="shift-card__title">{title}</span>
      {compact && location ? <small className="shift-card__location">{location}</small> : null}
      <div className="shift-card__people">
        {shift.assignments.length > 0
          ? shift.assignments.map((assignment) => (
              <span key={assignment.id}>{assignmentName(assignment)}{shift.coverage?.marker === 'call_off' && assignment.employee.id === shift.coverage.absentEmployeeId ? ' · Called off' : ''}</span>
            ))
          : <span className="shift-card__unassigned">No one assigned</span>}
      </div>
      <div className="shift-card__footer">
        {shift.coverage?.marker === 'call_off' && !shift.coverage.replacementEmployeeName ? <span className="shift-tag shift-tag--open">Replacement needed</span> : null}
        {shift.work_type === 'training' ? <span className="shift-tag shift-tag--training">Paid training</span> : null}
        {trainingCode ? <span className="shift-tag shift-tag--training">Training site · {trainingCode}</span> : null}
        {source.reviewNeeded ? <span className="shift-tag shift-tag--review">Review needed</span> : null}
        <span className={shift.requires_armed ? 'shift-tag shift-tag--armed' : 'shift-tag'}>
          {shiftRequirementLabel(shift.requires_armed)}
        </span>
        {closedVacancy ? (
          <span className="shift-tag">Closed</span>
        ) : openSlots > 0 ? (
          <span className="shift-tag shift-tag--open">
            {`${openSlots} open`}
          </span>
        ) : (
          <span className="shift-tag shift-tag--covered">Covered</span>
        )}
        {vacancyRecovery ? (
          <>
            <span className={vacancyRecovery.displayStage === 'declined' || vacancyRecovery.displayStage === 'canceled' ? 'shift-tag shift-tag--review' : 'shift-tag shift-tag--coverage'} title={vacancyRecovery.requestNumber}>
              {vacancyPatrolStageLabel(vacancyRecovery.displayStage)}
            </span>
            {vacancyRecovery.plannedHits > 0 ? <span className="shift-tag">Planned {vacancyRecovery.plannedHits} hit{vacancyRecovery.plannedHits === 1 ? '' : 's'}</span> : null}
            {vacancyRecovery.displayStage === 'partial' ? <span className="shift-tag">{vacancyRecovery.completedHits}/{vacancyRecovery.plannedHits} complete</span> : null}
          </>
        ) : null}
      </div>
      {canResolveVacancy && onResolveVacancy && !vacancyRecovery ? (
        <button className="text-button shift-card__resolve" onClick={(event) => {
          event.stopPropagation()
          onResolveVacancy(shift)
        }} type="button">
          Resolve vacancy
        </button>
      ) : null}
      {showSourceReview ? (
        <div className="shift-card__source-note" aria-label="Schedule assignment review">
          {source.assignee ? <span><strong>Original assignee:</strong> {source.assignee}</span> : null}
          {source.context ? <span><strong>Schedule context:</strong> {source.context}</span> : null}
          {source.qualification ? <span><strong>Qualification:</strong> {source.qualification}</span> : null}
          {source.reviewNeeded && canResolve ? (
            <button className="text-button shift-card__resolve" onClick={(event) => {
              event.stopPropagation()
              onResolve(shift)
            }} type="button">
              Resolve assignment
            </button>
          ) : null}
        </div>
      ) : null}
    </article>
  )
}

function EmployeePersonalSchedulePanel({
  days,
  errorMessage,
  loading,
  onJumpToWeek,
  range,
  search,
  serverMillis,
  setRange,
  setSearch,
  shifts,
  today,
  timeZone,
  weekStart,
}: {
  days: Date[]
  errorMessage: string | null
  loading: boolean
  onJumpToWeek: (date: Date) => void
  range: EmployeeScheduleRange
  search: string
  serverMillis: number
  setRange: (range: EmployeeScheduleRange) => void
  setSearch: (value: string) => void
  shifts: ScheduleShift[]
  today: Date
  timeZone: string
  weekStart: Date
}) {
  const shiftDays = useMemo(() => {
    const buckets = new Map<string, ScheduleShift[]>()
    for (const day of days) buckets.set(format(day, 'yyyy-MM-dd'), [])
    for (const shift of shifts) {
      const dayKey = shiftOperationalDate(shift, timeZone)
      if (buckets.has(dayKey)) {
        buckets.get(dayKey)?.push(shift)
      }
    }
    for (const bucket of buckets.values()) {
      bucket.sort((left, right) => left.starts_at.localeCompare(right.starts_at))
    }
    return buckets
  }, [days, shifts, timeZone])
  const nextShift = shifts
    .filter(shift => Date.parse(shift.starts_at) > serverMillis)
    .sort((left, right) => Date.parse(left.starts_at) - Date.parse(right.starts_at))[0]
  const ongoing = shifts.some(shift => Date.parse(shift.starts_at) <= serverMillis && Date.parse(shift.ends_at) > serverMillis)
  const visibleDays = search.trim()
    ? days.filter((day) => (shiftDays.get(format(day, 'yyyy-MM-dd')) ?? []).length > 0)
    : days
  const rangeStart = days[0] ?? weekStart
  const rangeEnd = days[days.length - 1] ?? weekStart

  return (
    <section className="employee-schedule-panel" aria-labelledby="employee-schedule-title">
      <div className="employee-schedule-hero">
        <div>
          <p className="eyebrow">My schedule</p>
          <h2 id="employee-schedule-title">Your upcoming work</h2>
          <p>
            Your published shifts are shown in {continentalUsTimeZoneLabel(timeZone)}, with reporting locations and shift notes.
          </p>
        </div>
        <div className="employee-schedule-hero__summary" aria-label="Personal schedule summary">
          <article>
            <span>Showing</span>
            <strong>{employeeScheduleRangeLabel(range)}</strong>
            <small>{dateKeyDisplay(format(rangeStart, 'yyyy-MM-dd'))} - {dateKeyDisplay(format(rangeEnd, 'yyyy-MM-dd'))}</small>
          </article>
          <article>
            <span>Shifts</span>
            <strong>{shifts.length}</strong>
            <small>{loading ? 'Checking shifts…' : errorMessage || !Number.isFinite(serverMillis) ? 'Next shift unavailable'
              : nextShift ? `Next: ${dateKeyDisplay(shiftOperationalDate(nextShift, timeZone))}`
                : ongoing ? 'In scheduled shift window' : shifts.length ? 'No upcoming shifts in range' : 'No assigned shifts in range'}</small>
          </article>
        </div>
      </div>

      <div className="employee-schedule-controls" aria-label="Personal schedule controls">
        <div className="week-controls employee-schedule-week-controls">
          <button
            aria-label="Previous week"
            className="icon-button"
            onClick={() => onJumpToWeek(addWeeks(weekStart, -1))}
            type="button"
          >
            <ChevronLeft aria-hidden="true" size={22} />
          </button>
          <button
            className="secondary-button"
            onClick={() => onJumpToWeek(startOfWeek(today, { weekStartsOn: 0 }))}
            type="button"
          >
            This week
          </button>
          <button
            aria-label="Next week"
            className="icon-button"
            onClick={() => onJumpToWeek(addWeeks(weekStart, 1))}
            type="button"
          >
            <ChevronRight aria-hidden="true" size={22} />
          </button>
        </div>

        <div className="segmented-control employee-schedule-range" aria-label="Schedule range">
          {(['1w', '2w', 'month'] as EmployeeScheduleRange[]).map((option) => (
            <button
              className={range === option ? 'is-active' : ''}
              key={option}
              onClick={() => setRange(option)}
              type="button"
            >
              {employeeScheduleRangeLabel(option)}
            </button>
          ))}
        </div>

        <label className="search-field employee-schedule-search">
          <Search aria-hidden="true" size={20} />
          <span className="visually-hidden">Search your schedule</span>
          <input
            aria-describedby="employee-schedule-search-hint"
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Sites, posts or notes"
            type="search"
            value={search}
          />
        </label>
        <span className="visually-hidden" id="employee-schedule-search-hint">Search by site, training site code, post or shift notes.</span>
      </div>

      {loading ? (
        <DataStatePanel icon={CalendarDays} title="Loading your schedule">
          <p>Checking your assigned shifts for the selected date range.</p>
        </DataStatePanel>
      ) : errorMessage ? (
        <DataStatePanel icon={ShieldAlert} title="Your schedule could not be loaded" tone="error">
          <p>{errorMessage}</p>
        </DataStatePanel>
      ) : visibleDays.length === 0 ? (
        <DataStatePanel icon={Search} title="No matching shifts">
          <p>Clear the search to see the full personal schedule for this range.</p>
        </DataStatePanel>
      ) : (
        <div className="employee-schedule-days" aria-label="Personal schedule days">
          {visibleDays.map((day) => {
            const dayKey = format(day, 'yyyy-MM-dd')
            const dayShifts = shiftDays.get(dayKey) ?? []
            return (
              <article className="employee-schedule-day" key={dayKey}>
                <header>
                  <span>{format(day, 'EEE')}</span>
                  <strong>{format(day, 'MM/dd/yyyy')}</strong>
                  <small>{dayShifts.length} shift{dayShifts.length === 1 ? '' : 's'}</small>
                </header>
                {dayShifts.length ? (
                  <div className="employee-schedule-day__shifts">
                    {dayShifts.map((shift) => {
                      const notes = cleanOperationalShiftNotes(shift.notes)
                      const trainingCode = trainingSiteCode(shift)
                      return (
                        <article className="employee-shift-card" key={shift.id}>
                          <div className="employee-shift-card__time">
                            <strong>{formatPersonalShiftRange(shift.starts_at, shift.ends_at, shift.time_zone, timeZone, { showStartDate: false })}</strong>
                            {shift.is_overtime ? <span>Overtime</span> : null}
                            {shift.coverage?.marker === 'call_off' ? <span>Call off</span> : null}
                            {shift.coverage?.marker === 'coverage' ? <span>Coverage</span> : null}
                          </div>
                          <h3>{shiftPostLabel(shift)}</h3>
                          <p className="employee-shift-card__location">
                            <MapPin aria-hidden="true" size={16} />
                            {shiftSiteLabel(shift)}
                          </p>
                          {notes ? <p className="employee-shift-card__notes">{notes}</p> : null}
                          <div className="employee-shift-card__tags">
                            {shift.work_type === 'training' ? <span>Paid training</span> : null}
                            {trainingCode ? <span>Training site · {trainingCode}</span> : null}
                            {shift.payrollCategory !== 'regular' ? <span>{payrollCategoryLabel(shift.payrollCategory)}</span> : null}
                            <span>{shift.requires_armed ? 'Armed' : 'Unarmed'}</span>
                            <span>Assigned to you</span>
                          </div>
                        </article>
                      )
                    })}
                  </div>
                ) : (
                  <div className="employee-schedule-day__empty">
                    <span>No shift scheduled</span>
                  </div>
                )}
              </article>
            )
          })}
        </div>
      )}
    </section>
  )
}

function EditShiftDialog({
  draftServerTime,
  weekKey, ownerId,
  availabilityRecords,
  employees,
  focusEmployeeId,
  posts,
  shift,
  mutation,
  onClose,
  onRequestRemove,
}: {
  weekKey: string
  ownerId: string | null
  draftServerTime: number | null
  availabilityRecords: AvailabilityRecord[]
  employees: ScheduleBuilderEmployee[]
  focusEmployeeId?: string | null
  posts: ScheduleBuilderPost[]
  shift: ScheduleShift
  mutation: ReturnType<typeof useMutation<unknown, Error, {
    shiftId: string
    expectedVersionToken: string
    shiftDate: string
    startTime: string
    endTime: string
    headcount: number
    isOpen: boolean
    isOvertime: boolean
    notes?: string
    employeeId?: string | null
    availabilityOverrideNote?: string | null
    credentialOverrideNote?: string | null
    overtimeOverrideNote?: string | null
    workType?: 'post' | 'training'
    payrollCategory?: PayrollCategory
    dispatchMode?: 'primary_shift' | 'concurrent_duty'
  }>>
  onClose: () => void
  onRequestRemove: (shift: ScheduleShift) => void
}) {
  const focusedAssignment = focusEmployeeId
    ? shift.assignments.find((assignment) => assignment.employee.id === focusEmployeeId)
    : null
  const assignedEmployeeId = focusedAssignment?.employee.id ?? shift.assignments[0]?.employee.id ?? ''
  const [selectedEmployeeId, setSelectedEmployeeId] = useState(assignedEmployeeId)
  const [shiftDate, setShiftDate] = useState(shiftOperationalDate(shift))
  const [startTime, setStartTime] = useState(shiftLocalTimeValue(shift, shift.starts_at))
  const [endTime, setEndTime] = useState(shiftLocalTimeValue(shift, shift.ends_at))
  const [confirmedRepeatedTimeKey, setConfirmedRepeatedTimeKey] = useState<string | null>(null)
  const [overnightEdit, setOvernightEdit] = useState<string | null>(null)
  const [repeatedTimeError, setRepeatedTimeError] = useState<string | null>(null)
  const [headcount, setHeadcount] = useState(String(shift.headcount_required))
  const originalVisibleNotes = visibleShiftNotes(shift.notes)
  const [notes, setNotes] = useState(originalVisibleNotes)
  const [isOpen, setIsOpen] = useState(shift.is_open)
  const [isOvertime, setIsOvertime] = useState(shift.is_overtime)
  const [workType, setWorkType] = useState<'post' | 'training'>(shift.work_type ?? 'post')
  const [payrollCategory, setPayrollCategory] = useState<PayrollCategory>(shift.payrollCategory)
  const [dispatchMode, setDispatchMode] = useState<'primary_shift' | 'concurrent_duty'>(
    shift.assignment_type === 'dispatch_phone_duty' ? 'concurrent_duty' : 'primary_shift',
  )
  const [overrideNote, setOverrideNote] = useState('')
  const [credentialOverrideNote, setCredentialOverrideNote] = useState('')
  const [overtimeOverrideNote, setOvertimeOverrideNote] = useState('')
  const [credentialConfirmedKnown, setCredentialConfirmedKnown] = useState(false)
  const [credentialConfirmedResponsibility, setCredentialConfirmedResponsibility] = useState(false)
  const availabilityConflict = findAvailabilityConflict(availabilityRecords, selectedEmployeeId, shiftDate, startTime, endTime)
  const selectedEmployee = selectedBuilderEmployee(employees, selectedEmployeeId)
  const timeBasisEmployee = selectedBuilderEmployee(employees, shift.time_zone_employee_id)
  const shiftSiteId = shift.post?.site.id ?? shift.event?.site?.id ?? null
  const weekEndKey = localDateToDateKey(addDays(dateKeyToLocalDate(weekKey), 6))
  const inWeek = validViewDateKey(shiftDate) && shiftDate >= weekKey && shiftDate <= weekEndKey
  const shiftSite = posts.find((post) => post.site.id === shiftSiteId)?.site
  const shiftSiteTimeZone = shiftSite?.time_zone
    ?? (shift.time_zone_source === 'site' ? shift.time_zone : null)
  const showPayrollCategorySelector = Boolean(shiftSite?.supports_ep_truep_payroll)
    || shift.payrollCategory !== 'regular'
  const editTimePreview = useMemo(() => {
    if (!inWeek) return { error: 'Choose a date in the selected schedule week.', range: null }
    try {
      const range = inspectScheduleWallClockRange(shiftDate, startTime, endTime, shift.time_zone)
      const serializationError = storedScheduleRepeatedTimeEditError({ startsAt: shift.starts_at, endsAt: shift.ends_at }, range, shift.time_zone)
      return {
        error: serializationError,
        range: serializationError ? { ...range, startsAt: shift.starts_at, endsAt: shift.ends_at } : range,
      }
    } catch (error) {
      return {
        error: error instanceof Error ? error.message : 'The shift time could not be converted.',
        range: null,
      }
    }
  }, [endTime, inWeek, shift.ends_at, shift.starts_at, shift.time_zone, shiftDate, startTime])
  const timingReady = Boolean(inWeek && startTime && endTime && !editTimePreview.error)
  const roster = useSchedulerRoster({
    ownerId, weekKey, siteId: shiftSiteId, shiftId: shift.id, dates: [shiftDate],
    startTime, endTime, dispatchMode, requiresArmed: shift.requires_armed, training: workType === 'training',
    enabled: timingReady,
  })
  const preservesStoredRange = editTimePreview.range
    && Date.parse(editTimePreview.range.startsAt) === Date.parse(shift.starts_at)
    && Date.parse(editTimePreview.range.endsAt) === Date.parse(shift.ends_at)
  const suggestions = draftServerTime !== null && editTimePreview.range && Date.parse(editTimePreview.range.endsAt) > draftServerTime
    ? verifiedSuggestions(shift, employees, roster).slice(0, 3) : []
  const editRepeatedTimeKey = !preservesStoredRange && editTimePreview.range
    ? scheduleRepeatedTimeConfirmationKey([editTimePreview.range], shift.time_zone)
    : null
  const editRepeatedTimeNeedsConfirmation = Boolean(editRepeatedTimeKey && confirmedRepeatedTimeKey !== editRepeatedTimeKey)
  const editRisk = scheduleTimeRisk(editTimePreview.range ? [editTimePreview.range] : [], startTime, endTime, draftServerTime, shift)
  const [riskApproval, setRiskApproval] = useState('')
  const editRiskKey = JSON.stringify([shift.id, shift.time_zone, shiftDate, startTime, endTime, editRisk.warning, selectedEmployeeId])
  const editRiskPending = editRisk.blocked || Boolean(editRisk.warning && riskApproval !== editRiskKey)
  const overnightEditKey = !editRisk.blocked && timingReady && !preservesStoredRange && endTime <= startTime
    ? JSON.stringify([shift.id, shift.time_zone, shiftDate, startTime, endTime]) : null
  const overnightEditNeedsConfirmation = Boolean(overnightEditKey && overnightEdit !== overnightEditKey)
  useEffect(() => {
    setConfirmedRepeatedTimeKey(null)
    setOvernightEdit(null)
    setRiskApproval('')
    setRepeatedTimeError(null)
  }, [shiftDate, startTime, endTime, shift.time_zone])
  const editTimePreviewRows: ScheduleTimePreviewRow[] = [
    {
      label: scheduleTimeBasisLabel(shift.time_zone_source, shift.time_zone),
      timeZone: shift.time_zone,
    },
    ...(selectedEmployee ? [{
      label: `${builderEmployeeName(selectedEmployee)} · Employee Time`,
      timeZone: selectedEmployee.time_zone,
    }] : []),
    ...(shiftSiteTimeZone ? [{
      label: `${shift.post?.site.name ?? shift.event?.site?.name ?? 'Work location'} · Site Time`,
      timeZone: shiftSiteTimeZone,
    }] : []),
  ]
  const editTimeBasisDescription = shift.time_zone_source === 'employee'
    ? `This block was entered in ${timeBasisEmployee ? `${builderEmployeeName(timeBasisEmployee)}'s ` : ''}Employee Time. Reassigning it keeps the same stored start and end instant; the date and time fields remain in this existing basis.`
    : shift.time_zone_source === 'site'
      ? 'This block was entered in Site Time. Reassigning it keeps the same stored start and end instant; the date and time fields remain in the work location’s time basis.'
      : 'This block keeps its recorded time zone. Reassigning it preserves the same stored start and end instant; no employee or browser time zone silently reinterprets it.'
  const credentialOverrideRequired = needsArmedCredentialOverride(shift.requires_armed, selectedEmployee, roster.byId.get(selectedEmployeeId))
  const credentialOverrideReady = credentialOverrideComplete(
    credentialOverrideRequired,
    credentialOverrideNote,
    credentialConfirmedKnown,
    credentialConfirmedResponsibility,
  )
  const overtimePreviewQuery = useQuery({
    queryKey: ['scheduled-overtime-update-preview', ownerId, shift.id, selectedEmployeeId, shiftDate, startTime, endTime, dispatchMode],
    queryFn: ({ signal }) => schedulerCheck(signal, (bounded) => getScheduledOvertimeUpdatePreview(
      shift.id,
      selectedEmployeeId,
      shiftDate,
      startTime,
      endTime,
      isDispatchCoverageShift(shift) ? dispatchMode : 'primary_shift',
      bounded,
    )),
    retry: false,
    enabled: Boolean(selectedEmployeeId && timingReady),
    staleTime: 0,
  })
  const overtimePreview = overtimePreviewQuery.data
  const overtimeOverrideRequired = Boolean(selectedEmployeeId && overtimePreview?.requiresOverride)
  const overtimeOverrideReady = !overtimeOverrideRequired || Boolean(overtimeOverrideNote.trim())
  const overtimePreviewBlocksSave = scheduledOvertimePreviewBlocksSave(selectedEmployeeId, overtimePreviewQuery)
    || Boolean(selectedEmployeeId && (overtimePreviewQuery.isFetching || !shiftDate || !startTime || !endTime || roster.blocksSelection(selectedEmployeeId)))
  const hasUnsavedChanges = selectedEmployeeId !== assignedEmployeeId
    || shiftDate !== shiftOperationalDate(shift)
    || startTime !== shiftLocalTimeValue(shift, shift.starts_at)
    || endTime !== shiftLocalTimeValue(shift, shift.ends_at)
    || headcount !== String(shift.headcount_required)
    || notes !== originalVisibleNotes
    || isOpen !== shift.is_open
    || isOvertime !== shift.is_overtime
    || workType !== (shift.work_type ?? 'post')
    || payrollCategory !== shift.payrollCategory
    || dispatchMode !== (shift.assignment_type === 'dispatch_phone_duty' ? 'concurrent_duty' : 'primary_shift')
    || overrideNote.trim().length > 0
    || credentialOverrideNote.trim().length > 0
    || overtimeOverrideNote.trim().length > 0
    || credentialConfirmedKnown
    || credentialConfirmedResponsibility

  function requestClose() {
    if (!hasUnsavedChanges || window.confirm('Close without saving this shift change?')) {
      mutation.reset()
      onClose()
    }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (editRiskPending || !timingReady || overtimePreviewBlocksSave || (selectedEmployeeId && !selectedEmployee) || !credentialOverrideReady || !overtimeOverrideReady) return
    mutation.reset()
    const form = new FormData(event.currentTarget)
    try {
      const requested = inspectScheduleWallClockRange(String(form.get('shiftDate')), String(form.get('startTime')), String(form.get('endTime')), shift.time_zone)
      const serializationError = storedScheduleRepeatedTimeEditError({ startsAt: shift.starts_at, endsAt: shift.ends_at }, requested, shift.time_zone)
      if (serializationError) throw new Error(serializationError)
      const unchanged = Date.parse(requested.startsAt) === Date.parse(shift.starts_at) && Date.parse(requested.endsAt) === Date.parse(shift.ends_at)
      if (!unchanged && (String(form.get('startTime')) !== startTime || String(form.get('endTime')) !== endTime || String(form.get('shiftDate')) !== shiftDate)) throw new Error('Review the current shift times before saving.')
      if (!unchanged && String(form.get('endTime')) <= String(form.get('startTime')) &&
        overnightEdit !== JSON.stringify([shift.id, shift.time_zone, form.get('shiftDate'), form.get('startTime'), form.get('endTime')])) {
        throw new Error('Confirm the shift ends the next day or correct the end time.')
      }
      if (!unchanged) requireScheduleRepeatedTimeConfirmation([requested], shift.time_zone, confirmedRepeatedTimeKey)
    } catch (error) {
      setRepeatedTimeError(error instanceof Error ? error.message : 'The shift time could not be confirmed. No shift was changed.')
      return
    }
    mutation.mutate({
      shiftId: shift.id,
      expectedVersionToken: shift.versionToken ?? '',
      shiftDate: String(form.get('shiftDate')),
      startTime: String(form.get('startTime')),
      endTime: String(form.get('endTime')),
      headcount: Number.parseInt(headcount, 10),
      isOpen,
      isOvertime,
      notes: restoreShiftNoteReferences(shift.notes, notes),
      employeeId: selectedEmployeeId || null,
      availabilityOverrideNote: availabilityConflict ? overrideNote : null,
      credentialOverrideNote: credentialOverrideRequired ? credentialOverrideNote : null,
      overtimeOverrideNote: overtimeOverrideRequired ? overtimeOverrideNote : null,
      workType,
      payrollCategory,
      dispatchMode: isDispatchCoverageShift(shift) ? dispatchMode : undefined,
    }, {
      onSuccess: onClose,
    })
  }

  return (
    <ModalDialog
      busy={mutation.isPending}
      busyLabel="Saving draft shift..."
      className="modal-dialog--shift-editor"
      description="Edits are saved to the working draft. Publish the draft when the schedule is ready to go live."
      onClose={requestClose}
      title={`Edit ${shift.post?.site.name ?? shift.event?.name ?? 'shift'}`}
    >
      <form className="request-form schedule-edit-form" onSubmit={submit}>
        <ScheduleTimeBasisPanel
          basisLabel={scheduleTimeBasisLabel(shift.time_zone_source, shift.time_zone)}
          description={editTimeBasisDescription}
          endsAt={editTimePreview.range?.endsAt}
          previewError={editTimePreview.error}
          previewRows={editTimePreviewRows}
          repeatedTimes={editTimePreview.error ? [] : editTimePreview.range?.repeatedTimes}
          repeatedTimeConfirmation={editRepeatedTimeKey ? {
            checked: confirmedRepeatedTimeKey === editRepeatedTimeKey,
            onChange: (checked) => {
              setConfirmedRepeatedTimeKey(checked ? editRepeatedTimeKey : null)
              setRepeatedTimeError(null)
            },
          } : undefined}
          startsAt={editTimePreview.range?.startsAt}
        />
        <div className="form-grid schedule-edit-form__timing">
          <label><span>Date</span><input name="shiftDate" min={weekKey} max={weekEndKey} onChange={(event) => setShiftDate(event.target.value)} required type="date" value={shiftDate} /></label>
          <label><span>Start</span><input name="startTime" onChange={(event) => setStartTime(event.target.value)} required type="time" value={startTime} /></label>
          <label><span>End</span><input name="endTime" onChange={(event) => setEndTime(event.target.value)} required type="time" value={endTime} /></label>
          <label><span>Headcount</span><input min={1} name="headcount" onChange={(event) => setHeadcount(event.target.value)} required type="number" value={headcount} /></label>
        </div>
        {editRisk.warning && <div role="alert" className="schedule-workflow-confirmation">
          <strong>{editRisk.warning}</strong>
          {!editRisk.blocked && <label className="check-field"><input type="checkbox" checked={!editRiskPending} required
            onChange={event => setRiskApproval(event.target.checked ? editRiskKey : '')} />I verified the start date and duration.</label>}
        </div>}
        {overnightEditKey && <label className="schedule-workflow-confirmation check-field">
          <input type="checkbox" required checked={!overnightEditNeedsConfirmation}
            onChange={event => { setOvernightEdit(event.target.checked ? overnightEditKey : null); setRepeatedTimeError(null) }} />
          <span>Confirm overnight shift: the end time is on the next day. Check both dates above.</span>
        </label>}
        <div className="schedule-edit-form__details">
          <label className={workType === 'training' ? 'training-time-option is-selected' : 'training-time-option'}>
            <input checked={workType === 'training'} onChange={(event) => setWorkType(event.target.checked ? 'training' : 'post')} type="checkbox" />
            <span>
              <strong>Paid training time</strong>
              <small>Check only when this scheduled block is employee training. It will be identified in payroll reporting.</small>
            </span>
          </label>
          {showPayrollCategorySelector ? (
            <PayrollCategorySelector
              name="editPayrollCategory"
              onChange={setPayrollCategory}
              value={payrollCategory}
            />
          ) : null}
          {!shiftSite?.supports_ep_truep_payroll && shift.payrollCategory !== 'regular' ? (
            <p className="form-note schedule-payroll-category-note">
              This historical shift keeps its {payrollCategoryLabel(shift.payrollCategory)} classification even though the site no longer enables EP / TRUEP for new shifts.
            </p>
          ) : null}
          {isDispatchCoverageShift(shift) ? (
            <fieldset className="schedule-builder-dispatch-mode">
              <legend>Dispatch timekeeping</legend>
              <label className={dispatchMode === 'primary_shift' ? 'is-selected' : ''}>
                <input checked={dispatchMode === 'primary_shift'} name="dispatchMode" onChange={() => setDispatchMode('primary_shift')} type="radio" />
                <span><strong>Primary paid shift</strong><small>The employee clocks in and these hours flow through timekeeping, overtime, and payroll.</small></span>
              </label>
              <label className={dispatchMode === 'concurrent_duty' ? 'is-selected' : ''}>
                <input checked={dispatchMode === 'concurrent_duty'} name="dispatchMode" onChange={() => setDispatchMode('concurrent_duty')} type="radio" />
                <span><strong>Concurrent phone duty</strong><small>Use only while the employee is already working another post. No second clock session is created.</small></span>
              </label>
            </fieldset>
          ) : null}
          <label className="field-stack">
            <span>Switch / assign employee</span>
            <select
              name="employeeId"
              onChange={(event) => {
                setSelectedEmployeeId(event.target.value)
                setCredentialOverrideNote('')
                setOvertimeOverrideNote('')
                setCredentialConfirmedKnown(false)
                setCredentialConfirmedResponsibility(false)
              }}
              value={selectedEmployeeId}
            >
              <option value="">Leave open / unassigned</option>
              <RosterOptions roster={roster} employees={employees} selectedId={selectedEmployeeId} label={builderEmployeeOptionLabel} />
            </select>
          </label>
          <RosterStatus roster={roster} selectedId={selectedEmployeeId} employees={employees} saving={mutation.isPending}
            leaveTarget={employee => editTimePreview.range ? { employee, shift, windows: [editTimePreview.range] } : null} />
          <label className="field-stack">
            <span>Notes</span>
            <textarea name="notes" onChange={(event) => setNotes(event.target.value)} rows={3} value={notes} />
          </label>
        </div>
        {availabilityConflict ? (
          <div className="availability-override-card">
            <AlertCircle aria-hidden="true" size={18} />
            <div>
              <strong>Availability override required</strong>
              <p>{availabilityConflictText(availabilityConflict)}</p>
              <label>
                Override reason
                <textarea
                  maxLength={2000}
                  onChange={(event) => setOverrideNote(event.target.value)}
                  placeholder="Example: Employee confirmed they can cover this date."
                  required
                  rows={2}
                  value={overrideNote}
                />
              </label>
            </div>
          </div>
        ) : null}
        {credentialOverrideRequired && selectedEmployee ? (
          <ArmedCredentialOverrideCard
            confirmedKnown={credentialConfirmedKnown}
            confirmedResponsibility={credentialConfirmedResponsibility}
            employeeName={builderEmployeeName(selectedEmployee)}
            note={credentialOverrideNote}
            onConfirmedKnownChange={setCredentialConfirmedKnown}
            onConfirmedResponsibilityChange={setCredentialConfirmedResponsibility}
            onNoteChange={setCredentialOverrideNote}
          />
        ) : null}
        {selectedEmployeeId && <ShiftHours editing={assignedEmployeeId === selectedEmployeeId} query={overtimePreviewQuery}
          missing={!timingReady ? 'Enter the shift date within this week, start and end times to check hours.' : null} />}
        {overtimePreview?.requiresOverride && selectedEmployeeId ? (
          <div className="availability-override-card availability-override-card--overtime">
            <AlertCircle aria-hidden="true" size={18} />
            <div>
              <strong>Scheduled overtime approval required</strong>
              <label>
                Approval note
                <textarea
                  maxLength={2000}
                  onChange={(event) => setOvertimeOverrideNote(event.target.value)}
                  placeholder="Approved scheduled overtime; include the authorizing leader or operational reason."
                  required
                  rows={2}
                  value={overtimeOverrideNote}
                />
              </label>
            </div>
          </div>
        ) : null}
        <div className="schedule-builder__checks schedule-edit-form__checks">
          <label className="check-field"><input checked={isOpen} name="isOpen" onChange={(event) => setIsOpen(event.target.checked)} type="checkbox" /> Show as open if coverage is still needed</label>
          <label className="check-field"><input checked={isOvertime} name="isOvertime" onChange={(event) => setIsOvertime(event.target.checked)} type="checkbox" /> Mark as overtime (schedule label only)</label>
        </div>
        {shift.requires_armed ? <p className="form-note">This shift requires an active armed credential. If the credential is not on file yet, SygShift requires a double-confirmed override reason before saving.</p> : null}
        {suggestions.length ? (
          <div className="staffing-suggestion-card">
            <Sparkles aria-hidden="true" size={18} />
            <div>
              <strong>Suggested staffing</strong>
              <p>{suggestions.map((candidate) => `${candidate.name} (${candidate.reason})`).join('; ')}</p>
            </div>
          </div>
        ) : null}
        {mutation.isError ? <p className="form-feedback form-feedback--error" role="alert">{mutation.error.message}</p> : null}
        {repeatedTimeError ? <p className="form-feedback form-feedback--error" role="alert">{repeatedTimeError}</p> : null}
        <div className="modal-actions">
          <button
            className="secondary-button danger-button"
            onClick={() => {
              mutation.reset()
              onRequestRemove(shift)
            }}
            type="button"
          >
            <Trash2 aria-hidden="true" size={17} />
            Remove from draft
          </button>
          <button className="secondary-button" onClick={requestClose} type="button">Cancel</button>
          <button className="primary-action" disabled={mutation.isPending || Boolean(editTimePreview.error) || editRepeatedTimeNeedsConfirmation || editRiskPending || overnightEditNeedsConfirmation || Boolean(availabilityConflict && !overrideNote.trim()) || !credentialOverrideReady || overtimePreviewBlocksSave || !overtimeOverrideReady} type="submit">
            {mutation.isPending ? 'Saving...' : 'Save draft shift'}
          </button>
        </div>
      </form>
    </ModalDialog>
  )
}

function ReviewResolutionDialog({
  shift,
  employees,
  mutation,
  onClose,
}: {
  shift: ScheduleShift
  employees: ScheduleBuilderEmployee[]
  mutation: ReturnType<typeof useMutation<unknown, Error, {
    shiftId: string
    employeeId: string
    note: string | null
    credentialOverrideNote?: string | null
  }>>
  onClose: () => void
}) {
  const source = parseImportedScheduleNote(shift.notes)
  const currentAssignments = shift.assignments.filter((assignment) => assignment.status !== 'canceled')
  const currentEmployeeIds = new Set(currentAssignments.map((assignment) => assignment.employee.id))
  const [selectedEmployeeId, setSelectedEmployeeId] = useState(() => currentAssignments[0]?.employee.id ?? '')
  const [credentialOverrideNote, setCredentialOverrideNote] = useState('')
  const [credentialConfirmedKnown, setCredentialConfirmedKnown] = useState(false)
  const [credentialConfirmedResponsibility, setCredentialConfirmedResponsibility] = useState(false)
  const selectedEmployee = selectedBuilderEmployee(employees, selectedEmployeeId)
  const credentialOverrideRequired = needsArmedCredentialOverride(shift.requires_armed, selectedEmployee)
  const credentialOverrideReady = credentialOverrideComplete(
    credentialOverrideRequired,
    credentialOverrideNote,
    credentialConfirmedKnown,
    credentialConfirmedResponsibility,
  )
  const retainingCurrentCoverage = currentEmployeeIds.has(selectedEmployeeId)

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    mutation.mutate({
      shiftId: shift.id,
      employeeId: selectedEmployeeId,
      note: String(form.get('note')).trim() || null,
      credentialOverrideNote: credentialOverrideRequired ? credentialOverrideNote : null,
    })
  }

  return (
    <ModalDialog
      busy={mutation.isPending}
      busyLabel="Resolving assignment..."
      description="Approve the employees already covering this shift, or choose an active employee when coverage is still open. The original imported name remains in the audit history."
      onClose={onClose}
      title="Resolve schedule assignment"
    >
      <div className="confirmation-summary">
        <strong>{shiftPostLabel(shift)}</strong>
        <span>{shiftTimeRange(shift)}</span>
        {source.assignee ? <span>Original assignee: {source.assignee}</span> : null}
        {source.context ? <span>Schedule context: {source.context}</span> : null}
      </div>
      <form className="request-form" onSubmit={submit}>
        {currentAssignments.length > 0 ? (
          <div className="confirmation-summary">
            <strong>Current coverage</strong>
            <span>{currentAssignments.map(assignmentName).join(', ')}</span>
            <span>
              {currentAssignments.length >= shift.headcount_required
                ? 'This shift is covered. Resolve the review without adding another employee.'
                : `${shift.headcount_required - currentAssignments.length} additional employee${shift.headcount_required - currentAssignments.length === 1 ? '' : 's'} needed.`}
            </span>
          </div>
        ) : null}
        <label className="field-stack">
          <span>{currentAssignments.length > 0 ? 'Confirm employee' : 'Assign employee'}</span>
          <select
            autoFocus
            name="employeeId"
            onChange={(event) => {
              setSelectedEmployeeId(event.target.value)
              setCredentialOverrideNote('')
              setCredentialConfirmedKnown(false)
              setCredentialConfirmedResponsibility(false)
            }}
            required
            value={selectedEmployeeId}
          >
            <option value="">Choose employee</option>
            {employees.map((employee) => (
              <option key={employee.id} value={employee.id}>
                {builderEmployeeOptionLabel(employee)}
              </option>
            ))}
          </select>
        </label>
        {employees.length === 0 ? (
          <p className="form-feedback form-feedback--error">
            No active employees are available in the current schedule options.
          </p>
        ) : null}
        {credentialOverrideRequired && selectedEmployee ? (
          <ArmedCredentialOverrideCard
            confirmedKnown={credentialConfirmedKnown}
            confirmedResponsibility={credentialConfirmedResponsibility}
            employeeName={builderEmployeeName(selectedEmployee)}
            note={credentialOverrideNote}
            onConfirmedKnownChange={setCredentialConfirmedKnown}
            onConfirmedResponsibilityChange={setCredentialConfirmedResponsibility}
            onNoteChange={setCredentialOverrideNote}
          />
        ) : null}
        <label className="field-stack">
          <span>Resolution note <small>Optional</small></span>
          <textarea maxLength={2000} name="note" rows={3} />
        </label>
        {mutation.isError ? (
          <p className="form-feedback form-feedback--error" role="alert">{mutation.error.message}</p>
        ) : null}
        <div className="modal-actions">
          <button className="secondary-button" onClick={onClose} type="button">Cancel</button>
          <button className="primary-action" disabled={mutation.isPending || employees.length === 0 || !selectedEmployeeId || !credentialOverrideReady} type="submit">
            {mutation.isPending ? 'Resolving...' : retainingCurrentCoverage ? 'Approve current coverage' : 'Resolve & publish revision'}
          </button>
        </div>
      </form>
    </ModalDialog>
  )
}

function RemoveShiftDialog({
  isDraft,
  isSaving,
  mutationError,
  onClose,
  onConfirm,
  shift,
}: {
  isDraft: boolean
  isSaving: boolean
  mutationError: Error | null
  onClose: () => void
  onConfirm: (note: string | null) => void
  shift: ScheduleShift
}) {
  const [note, setNote] = useState('')
  const location = shift.post?.site.name ?? shift.event?.location_name ?? shift.event?.site?.name ?? 'Selected location'
  const block = shiftPostLabel(shift)

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    onConfirm(note.trim() || null)
  }

  return (
    <ModalDialog
      busy={isSaving}
      busyLabel={isDraft ? 'Removing shift...' : 'Opening draft and removing shift...'}
      description={isDraft
        ? 'This removes the block from the current working draft. Publish the draft when the schedule is ready.'
        : 'SygShift will open a working draft first, then remove this block from the draft. The live schedule will not change until the draft is published.'}
      onClose={onClose}
      title="Remove this shift?"
    >
      <form className="request-form" onSubmit={submit}>
        <div className="confirmation-summary">
          <strong>{location}</strong>
          <span>{block}</span>
          <span>{format(new Date(`${shiftOperationalDate(shift)}T12:00:00`), 'EEEE, MM/dd/yyyy')} · {shiftTimeRange(shift)}</span>
          {shift.assignments.length ? (
            <span>Assigned: {shift.assignments.map(assignmentName).join(', ')}</span>
          ) : (
            <span>Currently open / unassigned</span>
          )}
        </div>
        <p className="form-note">
          Use this for duplicate schedule blocks or open shifts that should not be offered in the shift pool. This saves the removal to the working draft; publish the draft when the full schedule is ready.
        </p>
        <label className="field-stack">
          <span>Removal note <small>Optional</small></span>
          <textarea
            maxLength={2000}
            onChange={(event) => setNote(event.target.value)}
            placeholder="Example: Duplicate Neon Local open shift."
            rows={3}
            value={note}
          />
        </label>
        {mutationError ? <p className="form-feedback form-feedback--error" role="alert">{mutationError.message}</p> : null}
        <div className="modal-actions">
          <button className="secondary-button" disabled={isSaving} onClick={onClose} type="button">Keep shift</button>
          <button className="primary-action danger-primary" disabled={isSaving} type="submit">
            {isSaving ? 'Saving removal...' : isDraft ? 'Save removal to draft' : 'Open draft & save removal'}
          </button>
        </div>
      </form>
    </ModalDialog>
  )
}

function SchedulerShiftModal({
  draftServerTime,
  weekKey, ownerId, suggestedId,
  availabilityRecords,
  canResolveVacancy,
  employees,
  isDraft,
  isSaving,
  onAssignEmployee,
  onClose,
  onEdit,
  onRequestRemove,
  onResolve,
  onResolveVacancy,
  saveError,
  shift,
}: {
  weekKey: string
  ownerId: string | null
  draftServerTime: number | null
  suggestedId?: string
  availabilityRecords: AvailabilityRecord[]
  canResolveVacancy: boolean
  employees: ScheduleBuilderEmployee[]
  isDraft: boolean
  isSaving: boolean
  onAssignEmployee: (employeeId: string, availabilityOverrideNote?: string | null, credentialOverrideNote?: string | null, overtimeOverrideNote?: string | null, dispatchOverlapAcknowledged?: boolean) => void
  onClose: () => void
  onEdit: () => void
  onRequestRemove: () => void
  onResolve: () => void
  onResolveVacancy: () => void
  saveError?: string | null
  shift: ScheduleShift
}) {
  const source = parseImportedScheduleNote(shift.notes)
  const openSlots = operationalOpenSlots(shift)
  const title = shiftPostLabel(shift)
  const location = shift.post?.site.name ?? shift.event?.location_name ?? shift.event?.site?.name ?? 'Unassigned location'
  const [manualEmployeeId, setManualEmployeeId] = useState(suggestedId ?? '')
  const roster = useSchedulerRoster({
    ownerId, weekKey, siteId: shift.post?.site.id ?? shift.event?.site?.id ?? null,
    shiftId: shift.id, enabled: openSlots > 0,
  })
  const suggestions = draftServerTime !== null && Date.parse(shift.ends_at) > draftServerTime
    ? verifiedSuggestions(shift, employees, roster).slice(0, 5) : []
  const [manualEmployeeSearch, setManualEmployeeSearch] = useState('')
  const [overrideNote, setOverrideNote] = useState('')
  const [credentialOverrideNote, setCredentialOverrideNote] = useState('')
  const [overtimeOverrideNote, setOvertimeOverrideNote] = useState('')
  const [dispatchOverlapAcknowledged, setDispatchOverlapAcknowledged] = useState(false)
  const [credentialConfirmedKnown, setCredentialConfirmedKnown] = useState(false)
  const [credentialConfirmedResponsibility, setCredentialConfirmedResponsibility] = useState(false)
  const visibleManualEmployees = filterBuilderEmployees(employees, manualEmployeeSearch, manualEmployeeId, roster)
  const manualConflict = findAvailabilityConflict(
    availabilityRecords,
    manualEmployeeId,
    shiftOperationalDate(shift),
    shiftLocalTimeValue(shift, shift.starts_at),
    shiftLocalTimeValue(shift, shift.ends_at),
  )
  const manualEmployee = selectedBuilderEmployee(employees, manualEmployeeId)
  const credentialOverrideRequired = needsArmedCredentialOverride(shift.requires_armed, manualEmployee, roster.byId.get(manualEmployeeId))
  const credentialOverrideReady = credentialOverrideComplete(
    credentialOverrideRequired,
    credentialOverrideNote,
    credentialConfirmedKnown,
    credentialConfirmedResponsibility,
  )
  const overtimePreviewQuery = useQuery({
    queryKey: ['scheduled-overtime-preview', ownerId, shift.id, manualEmployeeId],
    queryFn: ({ signal }) => schedulerCheck(signal, bounded => getScheduledOvertimePreview(shift.id, manualEmployeeId, bounded)),
    retry: false,
    enabled: Boolean(manualEmployeeId && openSlots > 0),
    staleTime: 0,
  })
  const overtimePreview = overtimePreviewQuery.data
  const overtimeOverrideRequired = Boolean(overtimePreview?.requiresOverride)
  const overtimeOverrideReady = !overtimeOverrideRequired || Boolean(overtimeOverrideNote.trim())
  const dispatchOverlapPreviewQuery = useQuery({
    queryKey: ['concurrent-dispatch-overlap-preview', shift.id, manualEmployeeId],
    queryFn: ({ signal }) => schedulerCheck(signal, bounded => getConcurrentDispatchOverlapPreview(shift.id, manualEmployeeId, bounded)),
    retry: false,
    enabled: Boolean(manualEmployeeId && openSlots > 0),
    staleTime: 0,
  })
  const dispatchOverlapPreview = dispatchOverlapPreviewQuery.data
  const dispatchOverlapReady = !dispatchOverlapPreview?.requiresAcknowledgement || dispatchOverlapAcknowledged

  function submitAssignment(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!manualEmployeeId || openSlots === 0 || roster.blocksSelection(manualEmployeeId) || !overtimePreviewQuery.isSuccess || overtimePreviewQuery.isFetching || !dispatchOverlapPreviewQuery.isSuccess || dispatchOverlapPreviewQuery.isFetching || !overtimeOverrideReady || !dispatchOverlapReady) return
    onAssignEmployee(
      manualEmployeeId,
      manualConflict ? overrideNote : null,
      credentialOverrideRequired ? credentialOverrideNote : null,
      overtimeOverrideRequired ? overtimeOverrideNote : null,
      dispatchOverlapPreview?.requiresAcknowledgement ? dispatchOverlapAcknowledged : false,
    )
  }

  function requestClose() {
    if ((!manualEmployeeId && !overrideNote.trim() && !credentialOverrideNote.trim() && !overtimeOverrideNote.trim()) || window.confirm('Close without adding this guard?')) {
      onClose()
    }
  }

  return (
    <ModalDialog
      busy={isSaving}
      busyLabel={isDraft ? 'Adding guard...' : 'Opening draft and adding guard...'}
      className="modal-dialog--scheduler-shift"
      description={`${location} · ${format(new Date(`${shiftOperationalDate(shift)}T12:00:00`), 'EEEE, MM/dd/yyyy')} · ${shiftTimeRange(shift)}`}
      onClose={requestClose}
      title={title}
    >
      <section className="scheduler-shift-modal" aria-label="Selected shift actions">
        <div className="scheduler-shift-modal__summary">
          <article>
            <span>Date</span>
            <strong>{format(new Date(`${shiftOperationalDate(shift)}T12:00:00`), 'MM/dd/yyyy')}</strong>
            <small>{shiftTimeRange(shift)}</small>
          </article>
          <article>
            <span>Coverage</span>
            <strong>{openSlots ? `${openSlots} open` : 'Covered'}</strong>
            <small>{operationalAssignmentCount(shift)} active / {shift.headcount_required} needed</small>
          </article>
          <article>
            <span>Requirement</span>
            <strong>{shift.requires_armed ? 'Armed' : 'Unarmed'}</strong>
            {shift.work_type === 'training' || shift.is_overtime ? <small>{[shift.work_type === 'training' ? 'Paid training' : '', shift.is_overtime ? 'Overtime noted' : ''].filter(Boolean).join(' · ')}</small> : null}
          </article>
        </div>

        <div className="scheduler-shift-modal__grid">
          <section className="scheduler-shift-panel__section">
          <span className="scheduler-shift-panel__label">Details</span>
          <dl className="scheduler-shift-details">
            <div><dt>Date</dt><dd>{format(new Date(`${shiftOperationalDate(shift)}T12:00:00`), 'EEEE, MM/dd/yyyy')}</dd></div>
            <div><dt>Time</dt><dd>{shiftTimeRange(shift)}</dd></div>
            <div><dt>Time basis</dt><dd>{scheduleTimeBasisLabel(shift.time_zone_source, shift.time_zone)}</dd></div>
            <div><dt>Needed</dt><dd>{shift.headcount_required}</dd></div>
            <div><dt>Open</dt><dd>{openSlots}</dd></div>
            <div><dt>Requirement</dt><dd>{shift.requires_armed ? 'Armed credential' : 'Unarmed'}</dd></div>
            <div><dt>Payroll classification</dt><dd>{payrollCategoryLabel(shift.payrollCategory)}</dd></div>
            {shift.work_type === 'training' ? <div><dt>Time category</dt><dd>Paid training</dd></div> : null}
          </dl>
          </section>

          <section className="scheduler-shift-panel__section">
          <span className="scheduler-shift-panel__label">Assigned</span>
          {shift.assignments.length ? (
            <div className="scheduler-assigned-list">
              {shift.assignments.map((assignment) => {
                const credentialOverride = assignmentOverrideByKind(assignment, 'armed_credential')
                const availabilityOverride = assignmentOverrideByKind(assignment, 'availability')
                const overtimeOverride = assignmentOverrideByKind(assignment, 'scheduled_overtime')

                return (
                  <article className="scheduler-assigned-card" key={assignment.id}>
                    <div>
                      <strong>{assignmentName(assignment)}</strong>
                      <span>{[assignment.employee.employee_number, assignment.status].filter(Boolean).join(' · ')}</span>
                    </div>
                    {credentialOverride || availabilityOverride || overtimeOverride ? (
                      <div className="scheduler-assigned-card__overrides" aria-label="Saved assignment overrides">
                        {credentialOverride ? (
                          <small title={credentialOverride.note}>
                            Credential override saved{credentialOverride.createdAt ? ` ${credentialOverride.createdAt}` : ''}
                          </small>
                        ) : null}
                        {availabilityOverride ? (
                          <small title={availabilityOverride.note}>
                            Availability override saved{availabilityOverride.createdAt ? ` ${availabilityOverride.createdAt}` : ''}
                          </small>
                        ) : null}
                        {overtimeOverride ? (
                          <small title={overtimeOverride.note}>
                            Scheduled overtime approved{overtimeOverride.createdAt ? ` ${overtimeOverride.createdAt}` : ''}
                          </small>
                        ) : null}
                      </div>
                    ) : null}
                  </article>
                )
              })}
            </div>
          ) : (
            <p className="scheduler-muted">No employee assigned yet.</p>
          )}
          </section>

          {source.reviewNeeded || source.assignee || source.context ? (
            <section className="scheduler-shift-panel__section scheduler-shift-panel__warning">
            <AlertCircle aria-hidden="true" size={17} />
            <div>
              <strong>{source.reviewNeeded ? 'Review needed' : 'Schedule note'}</strong>
              {source.assignee ? <span>Original assignee: {source.assignee}</span> : null}
              {source.context ? <span>Schedule context: {source.context}</span> : null}
            </div>
            </section>
          ) : null}

          <section className="scheduler-shift-panel__section">
          <span className="scheduler-shift-panel__label">Suggested staffing</span>
          {suggestions.length ? (
            <div className="scheduler-panel-suggestions">
              {suggestions.map((candidate) => (
                <article key={candidate.employeeId}>
                  <div>
                    <strong>{candidate.name}</strong>
                    <span>{candidate.reason}</span>
                  </div>
                  <button
                    className="secondary-button secondary-button--small"
                    disabled={isSaving || openSlots === 0}
                    onClick={() => {
                      setManualEmployeeId(candidate.employeeId)
                      setManualEmployeeSearch('')
                      setOverrideNote('')
                      setCredentialOverrideNote('')
                      setOvertimeOverrideNote('')
                      setDispatchOverlapAcknowledged(false)
                      setCredentialConfirmedKnown(false)
                      setCredentialConfirmedResponsibility(false)
                    }}
                    type="button"
                  >
                    Add
                  </button>
                </article>
              ))}
            </div>
          ) : (
            <p className="scheduler-muted">
              {openSlots === 0
                ? 'This position block is fully staffed.'
                : roster.isFetching ? 'Checking eligibility for this opening…'
                : !roster.data ? 'Suggestions unavailable. Check the roster below.'
                : 'No automatic suggestion is available. Choose an eligible employee below.'}
            </p>
          )}
          </section>

          <form className="scheduler-panel-assign" onSubmit={submitAssignment}>
          <label className="scheduler-employee-search">
            Search guards
            <span>
              <Search aria-hidden="true" size={17} />
              <input
                onChange={(event) => setManualEmployeeSearch(event.target.value)}
                placeholder="Search name, number, BFN, role or armed status"
                type="search"
                value={manualEmployeeSearch}
              />
            </span>
          </label>
          <label>
            Add guard to open position
            <select
              disabled={isSaving || employees.length === 0 || openSlots === 0}
              name="employeeId"
              onChange={(event) => {
                setManualEmployeeId(event.target.value)
                setOverrideNote('')
                setCredentialOverrideNote('')
                setOvertimeOverrideNote('')
                setDispatchOverlapAcknowledged(false)
                setCredentialConfirmedKnown(false)
                setCredentialConfirmedResponsibility(false)
              }}
              value={manualEmployeeId}
            >
              <option value="">Choose a guard</option>
              <RosterOptions roster={roster} employees={visibleManualEmployees} selectedId={manualEmployeeId} label={builderEmployeeOptionLabel} />
            </select>
          </label>
          <RosterStatus roster={roster} selectedId={manualEmployeeId} employees={visibleManualEmployees} saving={isSaving}
            leaveTarget={employee => ({ employee, shift, windows: [shiftWindow(shift)] })} />
          {visibleManualEmployees.length === 0 ? (
            <p className="scheduler-select-empty">No active employees match that search.</p>
          ) : null}
          {manualConflict ? (
            <div className="availability-override-card availability-override-card--compact">
              <AlertCircle aria-hidden="true" size={17} />
              <div>
                <strong>Availability override required</strong>
                <p>{availabilityConflictText(manualConflict)}</p>
                <label>
                  Override reason
                  <textarea
                    maxLength={2000}
                    onChange={(event) => setOverrideNote(event.target.value)}
                    placeholder="Employee confirmed they can work this shift."
                    required
                    rows={2}
                    value={overrideNote}
                  />
                </label>
              </div>
            </div>
          ) : null}
          {credentialOverrideRequired && manualEmployee ? (
            <ArmedCredentialOverrideCard
              compact
              confirmedKnown={credentialConfirmedKnown}
              confirmedResponsibility={credentialConfirmedResponsibility}
              employeeName={builderEmployeeName(manualEmployee)}
              note={credentialOverrideNote}
              onConfirmedKnownChange={setCredentialConfirmedKnown}
              onConfirmedResponsibilityChange={setCredentialConfirmedResponsibility}
              onNoteChange={setCredentialOverrideNote}
            />
          ) : null}
          {manualEmployeeId && openSlots > 0 && <ShiftHours query={overtimePreviewQuery} />}
          {overtimePreview?.requiresOverride ? (
            <div className="availability-override-card availability-override-card--compact availability-override-card--overtime">
              <AlertCircle aria-hidden="true" size={17} />
              <div>
                <strong>Scheduled overtime approval required</strong>
                <label>
                  Approval note
                  <textarea
                    maxLength={2000}
                    onChange={(event) => setOvertimeOverrideNote(event.target.value)}
                    placeholder="Approved scheduled overtime; include the authorizing leader or operational reason."
                    required
                    rows={2}
                    value={overtimeOverrideNote}
                  />
                </label>
              </div>
            </div>
          ) : null}
          {dispatchOverlapPreviewQuery.isPending && manualEmployeeId ? (
            <p className="form-note">Checking for concurrent Dispatch phone duty...</p>
          ) : null}
          {dispatchOverlapPreviewQuery.isError ? (
            <div className="scheduler-save-error" role="alert">Concurrent Dispatch duty could not be checked.
              <button className="secondary-button" type="button" onClick={() => void dispatchOverlapPreviewQuery.refetch()}>Retry duty check</button>
            </div>
          ) : null}
          {dispatchOverlapPreview?.requiresAcknowledgement ? (
            <div className="availability-override-card availability-override-card--compact">
              <ShieldAlert aria-hidden="true" size={17} />
              <div>
                <strong>Concurrent Dispatch duty acknowledgement</strong>
                <p>
                  This employee is already assigned to {dispatchOverlapPreview.overlappingLocation} on {dispatchOverlapPreview.overlappingDate} from {dispatchOverlapPreview.overlappingStartsAt} to {dispatchOverlapPreview.overlappingEndsAt}. SygShift will permit this only because one responsibility is Dispatch phone duty and the other is one standard site/post shift.
                </p>
                <label className="check-field">
                  <input
                    checked={dispatchOverlapAcknowledged}
                    onChange={(event) => setDispatchOverlapAcknowledged(event.target.checked)}
                    required
                    type="checkbox"
                  />
                  <span>I acknowledge this concurrent Dispatch responsibility. It will not create duplicate scheduled hours, overtime, punches, or missing-clock alerts.</span>
                </label>
              </div>
            </div>
          ) : null}
          <button className="primary-action" disabled={isSaving || employees.length === 0 || openSlots === 0 || !manualEmployeeId || roster.blocksSelection(manualEmployeeId) || overtimePreviewQuery.isFetching || dispatchOverlapPreviewQuery.isFetching || Boolean(manualConflict && !overrideNote.trim()) || !credentialOverrideReady || overtimePreviewQuery.isPending || overtimePreviewQuery.isError || !overtimeOverrideReady || dispatchOverlapPreviewQuery.isPending || dispatchOverlapPreviewQuery.isError || !dispatchOverlapReady} type="submit">
            {isSaving ? 'Adding guard...' : isDraft ? 'Add guard' : 'Open draft & add guard'}
          </button>
          {saveError ? (
            <p className="scheduler-save-error" role="alert">{saveError}</p>
          ) : null}
          <p className="form-note">
            Adding a guard fills one open position and keeps everyone already assigned. Use Edit full block only when you intentionally need to replace or remove an assignment.
          </p>
          </form>

          {!isDraft ? (
            <p className="form-note">This will open a working draft first, then apply the change so the live schedule is not changed until you publish.</p>
          ) : null}
        </div>

        <div className="scheduler-shift-modal__actions">
          <button className="secondary-button" onClick={onEdit} type="button">Edit full block</button>
          <button className="secondary-button danger-button" disabled={isSaving} onClick={onRequestRemove} type="button">
            <Trash2 aria-hidden="true" size={17} />
            Remove duplicate/open shift
          </button>
          {source.reviewNeeded ? (
            <button className="primary-action" onClick={onResolve} type="button">Resolve review</button>
          ) : null}
          {canResolveVacancy ? (
            <button className="primary-action" onClick={onResolveVacancy} type="button">
              <Route aria-hidden="true" size={17} />
              Send to Patrol
            </button>
          ) : null}
        </div>
      </section>
    </ModalDialog>
  )
}

function shiftDurationHours(shift: ScheduleShift): number {
  const start = new Date(shift.starts_at).getTime()
  const end = new Date(shift.ends_at).getTime()
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) return 0
  return (end - start) / 3_600_000
}

function mobileScheduleRowLabel(row: { id: string, name: string, code?: string | null, type?: string }, view: 'site' | 'employee'): string {
  if (view === 'employee') return 'Employee'
  if (row.code) return row.code
  if (row.type === 'event') return 'Event'
  return 'Site'
}

function EmployeeWeekDialog({
  canEditSchedule,
  siteZones,
  employeeName,
  isDraft,
  isSaving,
  onClose,
  onEdit,
  onOpenBuilder,
  onResolve,
  row,
  weekEnd,
  weekStart,
  workDays,
}: {
  siteZones: ReadonlyMap<string, string>
  canEditSchedule: boolean
  employeeName: string
  isDraft: boolean
  isSaving: boolean
  onClose: () => void
  onEdit: (shift: ScheduleShift) => void
  onOpenBuilder: (shiftDate?: string) => void
  onResolve: (shift: ScheduleShift) => void
  row: { id: string, name: string, shifts: ScheduleShift[] }
  weekEnd: Date
  weekStart: Date
  workDays: Date[]
}) {
  const shifts = [...row.shifts].sort((left, right) => left.starts_at.localeCompare(right.starts_at))
  const totalHours = shifts.reduce((total, shift) => total + shiftDurationHours(shift), 0)
  const openSlots = shifts.reduce((total, shift) => total + operationalOpenSlots(shift), 0)
  const armedCount = shifts.filter((shift) => shift.requires_armed).length
  const reviewCount = shifts.filter((shift) => parseImportedScheduleNote(shift.notes).reviewNeeded).length
  const daysToShow = workDays.length > 0 ? workDays : Array.from({ length: 7 }, (_, index) => addDays(weekStart, index))

  return (
    <ModalDialog
      busy={isSaving}
      busyLabel={isDraft ? 'Updating schedule...' : 'Opening draft...'}
      description={`${format(weekStart, 'MM/dd/yyyy')} through ${format(weekEnd, 'MM/dd/yyyy')} for ${employeeName}.`}
      onClose={onClose}
      title={`${employeeName} full week`}
    >
      <section className="employee-week-modal" aria-label={`${employeeName} full weekly schedule`}>
        <div className="employee-week-modal__summary">
          <article>
            <span>Week status</span>
            <strong>{isDraft ? 'Draft' : 'Live'}</strong>
            <small>{isDraft ? 'Unpublished changes may exist' : 'Published schedule'}</small>
          </article>
          <article>
            <span>Assigned shifts</span>
            <strong>{shifts.length}</strong>
            <small>{totalHours.toFixed(totalHours % 1 === 0 ? 0 : 1)} scheduled hours</small>
          </article>
          <article className={openSlots ? 'employee-week-modal__metric--attention' : ''}>
            <span>Open slots</span>
            <strong>{openSlots}</strong>
            <small>{openSlots ? 'Needs coverage review' : 'No open slots on assigned shifts'}</small>
          </article>
          <article className={reviewCount ? 'employee-week-modal__metric--attention' : ''}>
            <span>Flags</span>
            <strong>{reviewCount}</strong>
            <small>{armedCount} armed shift{armedCount === 1 ? '' : 's'}</small>
          </article>
        </div>

        <div className="employee-week-modal__actions" aria-label="Employee week actions">
          {canEditSchedule ? (
            <button className="secondary-button" onClick={() => onOpenBuilder()} type="button">
              <Plus aria-hidden="true" size={18} />
              Add shift for this employee
            </button>
          ) : null}
          <button className="secondary-button" onClick={onClose} type="button">
            Close full week
          </button>
        </div>

        <div className="employee-week-grid" aria-label="Full week by day">
          {daysToShow.map((day) => {
            const dayKey = format(day, 'yyyy-MM-dd')
            const dayShifts = shifts.filter((shift) => shiftOperationalDate(shift) === dayKey)
            const dayHours = dayShifts.reduce((total, shift) => total + shiftDurationHours(shift), 0)

            return (
              <article className="employee-week-day" key={dayKey}>
                <header>
                  <div>
                    <span>{format(day, 'EEEE')}</span>
                    <strong>{format(day, 'MM/dd/yyyy')}</strong>
                  </div>
                  <small>
                    {dayShifts.length ? `${dayShifts.length} shift${dayShifts.length === 1 ? '' : 's'} · ${dayHours.toFixed(dayHours % 1 === 0 ? 0 : 1)} hrs` : 'No shifts'}
                  </small>
                </header>

                <div className="employee-week-day__body">
                  {dayShifts.length ? dayShifts.map((shift) => {
                    const source = parseImportedScheduleNote(shift.notes)
                    const location = shift.post?.site.name ?? shift.event?.location_name ?? shift.event?.site?.name ?? 'Location not set'
                    const postOrEvent = shiftPostLabel(shift)
                    const assignedNames = shift.assignments.map(assignmentName)
                    const openCount = operationalOpenSlots(shift)

                    return (
                      <article
                        className={canEditSchedule ? 'employee-week-shift employee-week-shift--interactive' : 'employee-week-shift'}
                        key={shift.id}
                        onClick={() => {
                          if (canEditSchedule) onEdit(shift)
                        }}
                        onKeyDown={(event) => {
                          if (!canEditSchedule) return
                          if (event.key === 'Enter' || event.key === ' ') {
                            event.preventDefault()
                            onEdit(shift)
                          }
                        }}
                        role={canEditSchedule ? 'button' : undefined}
                        tabIndex={canEditSchedule ? 0 : undefined}
                        title={canEditSchedule ? 'Open the full shift editor' : undefined}
                      >
                        <div className="employee-week-shift__main">
                          <strong>{shiftTimeRange(shift)}</strong>
                          <ShiftTimeBasis shift={shift} siteZones={siteZones} />
                          <span>{location}</span>
                          <small>{postOrEvent}</small>
                        </div>
                        <dl className="employee-week-shift__details">
                          <div>
                            <dt>Assigned</dt>
                            <dd>{assignedNames.length ? assignedNames.join(', ') : 'No one assigned'}</dd>
                          </div>
                          <div>
                            <dt>Need</dt>
                            <dd>{shift.headcount_required} guard{shift.headcount_required === 1 ? '' : 's'}{openCount ? ` · ${openCount} open` : ''}</dd>
                          </div>
                        </dl>
                        <div className="employee-week-shift__chips">
                          {dispatchCoverageLabel(shift) ? <span className="shift-tag shift-tag--dispatch">{dispatchCoverageLabel(shift)}</span> : null}
                          {shift.coverage?.marker === 'call_off' ? <span className="shift-tag shift-tag--call-off">CALL OFF</span> : null}
                          {shift.coverage?.marker === 'coverage' ? <span className="shift-tag shift-tag--coverage">COVERAGE</span> : null}
                          {shift.requires_armed ? <span className="shift-tag shift-tag--armed">Armed</span> : <span className="shift-tag">Unarmed</span>}
                          {shift.is_overtime ? <span className="shift-tag shift-tag--overtime" title="Schedule label only. Actual overtime is calculated from time worked.">OT</span> : null}
                          {source.reviewNeeded ? <span className="shift-tag shift-tag--review">Review needed</span> : null}
                          {openCount ? <span className="shift-tag shift-tag--open">{openCount} open</span> : <span className="shift-tag shift-tag--covered">Covered</span>}
                        </div>
                        {source.reviewNeeded || source.assignee || source.context ? (
                          <p className="employee-week-shift__note">
                            {source.assignee ? `Original assignee: ${source.assignee}. ` : ''}
                            {source.context ? `Context: ${source.context}.` : ''}
                          </p>
                        ) : null}
                        {canEditSchedule ? (
                          <div className="employee-week-shift__actions">
                            <button className="secondary-button secondary-button--small" disabled={isSaving} onClick={(event) => {
                              event.stopPropagation()
                              onEdit(shift)
                            }} type="button">
                              Edit shift
                            </button>
                            {source.reviewNeeded ? (
                              <button className="primary-action primary-action--small" disabled={isSaving} onClick={(event) => {
                                event.stopPropagation()
                                onResolve(shift)
                              }} type="button">
                                Resolve
                              </button>
                            ) : null}
                          </div>
                        ) : null}
                      </article>
                    )
                  }) : (
                    <div className="employee-week-day__empty">
                      <strong>No shift scheduled</strong>
                      <span>This day is clear for this employee.</span>
                      {canEditSchedule ? (
                        <button className="secondary-button secondary-button--small" onClick={() => onOpenBuilder(dayKey)} type="button">
                          Add shift this day
                        </button>
                      ) : null}
                    </div>
                  )}
                </div>
              </article>
            )
          })}
        </div>
      </section>
    </ModalDialog>
  )
}

function CopyWeekDialog({
  errorMessage,
  isCopying,
  onClose,
  onCopy,
  onResetError,
  schedule,
  weekEnd,
  weekStart,
}: {
  errorMessage: string | null
  isCopying: boolean
  onClose: () => void
  onCopy: (input: {
    sourceScheduleId: string
    destinationWeekStartsOn: string
    includeAssignments: boolean
    includeEvents: boolean
  }) => void
  onResetError: () => void
  schedule: WeeklySchedule
  weekEnd: Date
  weekStart: Date
}) {
  const defaultDestination = format(addWeeks(weekStart, 1), 'yyyy-MM-dd')
  const [destinationWeekStartsOn, setDestinationWeekStartsOn] = useState(defaultDestination)
  const [includeAssignments, setIncludeAssignments] = useState(true)
  const [includeEvents, setIncludeEvents] = useState(false)
  const [replacementConfirmed, setReplacementConfirmed] = useState(false)
  const normalizedDestination = format(startOfWeek(dateKeyToLocalDate(destinationWeekStartsOn), { weekStartsOn: 0 }), 'yyyy-MM-dd')
  const destinationEnd = format(addDays(dateKeyToLocalDate(normalizedDestination), 6), 'MM/dd/yyyy')
  const sourceKey = `${schedule.id}:${schedule.revision}:${format(weekStart, 'yyyy-MM-dd')}`
  const previousSourceKeyRef = useRef(sourceKey)

  useEffect(() => {
    if (isCopying || previousSourceKeyRef.current === sourceKey) return
    previousSourceKeyRef.current = sourceKey
    setDestinationWeekStartsOn(format(addWeeks(weekStart, 1), 'yyyy-MM-dd'))
    setReplacementConfirmed(false)
    onResetError()
  }, [isCopying, onResetError, sourceKey, weekStart])

  function clearError() {
    if (errorMessage) onResetError()
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    clearError()
    onCopy({
      destinationWeekStartsOn: normalizedDestination,
      includeAssignments,
      includeEvents,
      sourceScheduleId: schedule.id,
    })
  }

  return (
    <ModalDialog
      busy={isCopying}
      busyLabel="Copying week into a draft..."
      className="modal-dialog--scheduler-workflow"
      description="Copy one week into another as a draft. Nothing publishes and no notification sends until you choose those actions."
      onClose={onClose}
      title="Copy week"
    >
      <form className="scheduler-workflow-modal" onSubmit={handleSubmit}>
        <p className="form-note">Week copy preserves each shift’s local start and end clock times in its current Employee or Site time zone. A daylight-saving change can make an overnight shift longer or shorter in elapsed time. Repeated clock times resolve to the second (standard-time) occurrence; a nonexistent spring-forward time stops the whole copy. Review the destination draft’s dates, offsets, and elapsed hours before publishing.</p>
        <div className="scheduler-workflow-summary">
          <article>
            <span>Source week</span>
            <strong>{format(weekStart, 'MM/dd/yyyy')} - {format(weekEnd, 'MM/dd/yyyy')}</strong>
            <small>{schedule.status === 'draft' ? 'Working draft · Not published' : `Revision ${schedule.revision} · Published schedule`}</small>
          </article>
          <article>
            <span>Destination</span>
            <strong>{format(dateKeyToLocalDate(normalizedDestination), 'MM/dd/yyyy')} - {destinationEnd}</strong>
            <small>The destination draft will be replaced by this source revision.</small>
          </article>
        </div>

        <div className="scheduler-workflow-grid">
          <label>
            Destination week starts
            <input
              min={format(addWeeks(weekStart, -6), 'yyyy-MM-dd')}
              onChange={(event) => {
                clearError()
                setDestinationWeekStartsOn(event.target.value)
              }}
              type="date"
              value={destinationWeekStartsOn}
            />
            <small>Weeks are normalized to Sunday so the planner stays aligned with payroll.</small>
          </label>
          <div className="scheduler-workflow-options" aria-label="Copy options">
            <label className="check-field">
              <input
                checked={includeAssignments}
                onChange={(event) => {
                  clearError()
                  setIncludeAssignments(event.target.checked)
                }}
                type="checkbox"
              />
              Copy assigned employees
            </label>
            <label className="check-field">
              <input
                checked={includeEvents}
                onChange={(event) => {
                  clearError()
                  setIncludeEvents(event.target.checked)
                }}
                type="checkbox"
              />
              Include one-time events
            </label>
          </div>
        </div>

        <div className="schedule-workflow-note">
          <ShieldAlert aria-hidden="true" size={18} />
          <p>
            This replaces every shift currently in the destination working draft. The destination is verified before the copy commits; if any block or active assignment cannot be copied, the existing draft remains unchanged.
          </p>
        </div>

        <label className="schedule-workflow-confirmation check-field">
          <input
            checked={replacementConfirmed}
            onChange={(event) => {
              clearError()
              setReplacementConfirmed(event.target.checked)
            }}
            type="checkbox"
          />
          I understand this will replace the destination working draft.
        </label>

        {errorMessage ? <p className="form-feedback form-feedback--error" role="alert">{errorMessage}</p> : null}

        <div className="modal-actions">
          <button className="secondary-button" disabled={isCopying} onClick={onClose} type="button">
            Cancel
          </button>
          <button className="primary-action" disabled={isCopying || !replacementConfirmed} type="submit">
            <Copy aria-hidden="true" size={18} />
            {isCopying ? 'Copying week...' : 'Copy into draft'}
          </button>
        </div>
      </form>
    </ModalDialog>
  )
}

function ScheduleNotificationDialog({
  isSending,
  onClose,
  onSend,
  schedule,
}: {
  isSending: boolean
  onClose: () => void
  onSend: (scheduleId: string) => void
  schedule: WeeklySchedule
}) {
  const startsOn = dateKeyToLocalDate(schedule.week_starts_on)
  const endsOn = addDays(startsOn, 6)

  return (
    <ModalDialog
      busy={isSending}
      busyLabel="Sending schedule notification..."
      className="modal-dialog--scheduler-workflow"
      description="Send employees the published schedule notice when the scheduler is ready. This does not happen automatically."
      onClose={onClose}
      title="Notify employees"
    >
      <section className="scheduler-workflow-modal" aria-label="Published schedule notification">
        <div className="scheduler-workflow-summary">
          <article>
            <span>Published week</span>
            <strong>{format(startsOn, 'MM/dd/yyyy')} - {format(endsOn, 'MM/dd/yyyy')}</strong>
            <small>{schedule.status === 'draft' ? 'Working draft' : `Revision ${schedule.revision}`}</small>
          </article>
          <article>
            <span>Notification</span>
            <strong>Manual send</strong>
            <small>Use this after final review, not after every draft edit.</small>
          </article>
        </div>

        <div className="schedule-workflow-note schedule-workflow-note--send">
          <BellRing aria-hidden="true" size={20} />
          <p>
            Employees will receive the approved SygShift schedule email for this published week. If you still need to change coverage, cancel and update the draft first.
          </p>
        </div>

        <div className="modal-actions">
          <button className="secondary-button" disabled={isSending} onClick={onClose} type="button">
            Cancel
          </button>
          <button className="primary-action" disabled={isSending || schedule.status !== 'published'} onClick={() => onSend(schedule.id)} type="button">
            <Send aria-hidden="true" size={18} />
            {isSending ? 'Sending...' : 'Send schedule notification'}
          </button>
        </div>
      </section>
    </ModalDialog>
  )
}

export function SchedulePage({ mode = 'master' }: { mode?: 'master' | 'scheduler' } = {}) {
  const queryClient = useQueryClient()
  const [searchParams, setSearchParams] = useSearchParams()
  const boardScrollRef = useRef<HTMLElement | null>(null)
  const topScrollRef = useRef<HTMLDivElement | null>(null)
  const isSchedulerHome = mode === 'scheduler'
  const selectionSurface: ViewDateSelectionSurface = isSchedulerHome ? 'scheduler' : 'schedule'
  const requestedWeekKey = searchParams.get('week')
  const requestedRange = searchParams.get('range')
  const requestedEmployeeRange: EmployeeScheduleRange | null = requestedRange === '1w' || requestedRange === '2w' || requestedRange === 'month'
    ? requestedRange
    : null
  const scheduleServerTimeQuery = useQuery({
    enabled: isSupabaseConfigured,
    queryFn: getMaintenanceStatus,
    queryKey: ['maintenance-status'],
    refetchInterval: 30_000,
    refetchOnWindowFocus: true,
  })
  const serverMillis = Date.parse(scheduleServerTimeQuery.isSuccess ? scheduleServerTimeQuery.data.serverTime : '')
  // Keep week navigation independent of an asynchronous time check. The live
  // Scheduler cut-off follows the server's Denver day without moving the week.
  const navigationDay = format(operationalToday(), 'yyyy-MM-dd')
  const today = useMemo(() => dateKeyToLocalDate(navigationDay), [navigationDay])
  const currentOperationalDateKey = isSchedulerHome && Number.isFinite(serverMillis)
    ? format(operationalToday(new Date(serverMillis)), 'yyyy-MM-dd') : navigationDay
  const [savedWeekStart, setWeekStart] = useState(() => startOfWeek(today, { weekStartsOn: 0 }))
  // Use the destination on the navigation render itself. Waiting until the
  // selection persistence effect runs briefly exposes the prior revision.
  const weekStart = useMemo(() => validViewDateKey(requestedWeekKey)
    ? startOfWeek(dateKeyToLocalDate(requestedWeekKey), { weekStartsOn: 0 })
    : savedWeekStart, [requestedWeekKey, savedWeekStart])
  const [search, setSearch] = useRecoveredSearch(isSchedulerHome ? 'SchedulerPage' : 'SchedulePage')
  const [employeeScheduleRange, setEmployeeScheduleRange] = useState<EmployeeScheduleRange>(requestedEmployeeRange ?? '2w')
  const [selectionOwnerId, setSelectionOwnerId] = useState<string | null>(null)
  const [siteFilter, setSiteFilter] = useState('all')
  const [expandedDraft, setExpandedDraft] = useState<string | null>(null)
  const [findShift, setFindShift] = useState('')
  const [guardSelection, setGuardSelection] = useState<{ key: string, view: GuardView } | null>(null)
  const [rosterChoice, setRosterChoice] = useState<{ shiftId: string, employeeId: string } | null>(null)
  const [scheduleView, setScheduleView] = useState<'site' | 'employee'>('site')
  const [employeeFilter, setEmployeeFilter] = useState('all')
  const [reviewOnly, setReviewOnly] = useState(false)
  const [builderOpen, setBuilderOpen] = useState(false)
  const [confirmedOpenRepeatedTimeKey, setConfirmedOpenRepeatedTimeKey] = useState<string | null>(null)
  const [confirmedOpenZone, setConfirmedOpenZone] = useState<string | null>(null)
  const [confirmedOpenOvernight, setConfirmedOpenOvernight] = useState<string | null>(null)
  const [resolvingShift, setResolvingShift] = useState<ScheduleShift | null>(null)
  const [shiftEditor, setShiftEditor] = useState<ShiftEditorState | null>(null)
  const [recheckShiftId, setRecheckShiftId] = useState<string | null>(null)
  const [removingShift, setRemovingShift] = useState<ScheduleShift | null>(null)
  const [vacancyPatrolShiftId, setVacancyPatrolShiftId] = useState<string | null>(null)
  const [selectedPlannerShiftId, setSelectedPlannerShiftId] = useState<string | null>(null)
  const [selectedSchedulerDayKey, setSelectedSchedulerDayKey] = useState<string | null>(null)
  const [employeeWeekOpen, setEmployeeWeekOpen] = useState(false)
  const [cancelDraftConfirmOpen, setCancelDraftConfirmOpen] = useState(false)
  const [publishReview, setPublishReview] = useState<(PublicationScope & { ownerId: string }) | null>(null)
  const [copyWeekOpen, setCopyWeekOpen] = useState(false)
  const [copyWeekError, setCopyWeekError] = useState<string | null>(null)
  const [notifyScheduleOpen, setNotifyScheduleOpen] = useState(false)
  const [builderMessage, setBuilderMessage] = useState<string | null>(null)
  const [boardScrollWidth, setBoardScrollWidth] = useState(0)
  const days = useMemo(() => Array.from({ length: 7 }, (_, index) => addDays(weekStart, index)), [weekStart])
  const columnDates = useMemo(() => days.map(day => format(day, 'MM/dd/yyyy')), [days])
  const visibleWeekLabel = `${columnDates[0]} – ${columnDates[6]}`
  const weekEnd = days[6]
  const weekKey = format(weekStart, 'yyyy-MM-dd')
  const weekEndKey = format(weekEnd, 'yyyy-MM-dd')
  const isHistoricalSchedulerWeek = isSchedulerHome && weekEndKey < currentOperationalDateKey
  const schedulerWorkDays = days
  const [openShiftEmployeeSearch, setOpenShiftEmployeeSearch] = useState('')
  const planningWeeks = useMemo(() => {
    const currentWeek = startOfWeek(today, { weekStartsOn: 0 })
    return Array.from({ length: 6 }, (_, index) => {
      const startsOn = addWeeks(currentWeek, index)
      return {
        key: format(startsOn, 'yyyy-MM-dd'),
        label: index === 0 ? 'This week' : `Week ${index + 1}`,
        range: `${format(startsOn, 'MM/dd/yyyy')} - ${format(addDays(startsOn, 6), 'MM/dd/yyyy')}`,
        startsOn,
      }
    })
  }, [today])
  const [openShiftForm, setOpenShiftForm] = useState<OpenShiftFormState>(() => defaultOpenShiftForm(weekKey))
  const sessionQuery = useQuery({
    queryKey: ['session-context'],
    queryFn: getSessionContext,
    enabled: isSupabaseConfigured,
  })
  const activeSelectionOwnerId = sessionQuery.data?.employeeId ?? null
  const selectionReady = Boolean(activeSelectionOwnerId && selectionOwnerId === activeSelectionOwnerId)
  const canViewTeamSchedule = sessionHasAnyPermission(sessionQuery.data, scheduleTeamViewPermissions)
  const readScope = scheduleReadScope(sessionQuery.data)
  const rosterScope = selectionReady ? JSON.stringify(readScope) : null
  function schedulerWeekKey(week: string) {
    return ['weekly-schedule', week, 'scheduler', readScope] as const
  }
  const scheduleQuery = useQuery({
    queryKey: isSchedulerHome
      ? schedulerWeekKey(weekKey)
      : ['weekly-schedule', weekKey, 'published', readScope],
    queryFn: () => isSchedulerHome ? getSchedulerWeek(weekKey) : getWeeklySchedule(weekKey),
    // Never carry a previous week's shifts or revision under the newly selected columns.
    placeholderData: undefined,
    select: payload => payload?.week_starts_on === weekKey ? payload : null,
    enabled: isSupabaseConfigured && selectionReady,
  })
  const draftServerTime = scheduleQuery.data?.status === 'draft' && Number.isFinite(serverMillis) ? serverMillis : null
  useEffect(() => {
    if (!isSupabaseConfigured || !selectionReady) return
    const client = getSupabaseClient()
    const refresh = () => {
      void queryClient.invalidateQueries({ queryKey: ['weekly-schedule'] })
      void queryClient.invalidateQueries({ queryKey: ['personal-schedule-range'] })
      void queryClient.invalidateQueries({ queryKey: ['employee-action-center', 'schedule'] })
    }
    const channel = client
      .channel(`schedule-live:${weekKey}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'schedules' }, refresh)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'shifts' }, refresh)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'shift_assignments' }, refresh)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'shift_coverage_cases' }, refresh)
      .subscribe()
    return () => { void client.removeChannel(channel) }
  }, [queryClient, selectionReady, weekKey])
  const canBuildSchedule = sessionHasAnyPermission(sessionQuery.data, [
      'scheduler.view',
      'scheduler.manage',
      'schedule.manage',
      'schedule.publish',
      'schedule.delete_shift',
      'schedule.override_warnings',
    ])
  const canManageSchedule = sessionHasAnyPermission(sessionQuery.data, [
      'scheduler.manage',
      'schedule.manage',
      'schedule.publish',
      'schedule.delete_shift',
      'schedule.override_warnings',
    ])
  const canManageSalaryShiftConfirmations = sessionHasAnyPermission(sessionQuery.data, ['schedule.salary_shifts.manage'])
  const canUseScheduler = canBuildSchedule && isSchedulerHome
  const employeeOnlySchedule = sessionQuery.isSuccess && !canViewTeamSchedule && !isSchedulerHome
  const hasVacancyPatrolRequestPermission = sessionHasAnyPermission(sessionQuery.data, ['patrol.recovery.request'])
  const detachedGrid = isSchedulerHome && searchParams.get('grid') === '1'
  const maySeeCoverage = sessionHasAnyPermission(sessionQuery.data, ['scheduler.manage','schedule.manage','schedule.publish'])
  const mayEditGrid = canManageSchedule || hasVacancyPatrolRequestPermission
  const exitDetached = useCallback(() => {
    const next = new URLSearchParams(searchParams)
    next.delete('grid')
    next.delete('view')
    setSearchParams(next, { replace: true })
  }, [searchParams, setSearchParams])
  const workspace = useSchedulerWorkspace(
    canUseScheduler && selectionReady ? activeSelectionOwnerId : null,
    mayEditGrid,
    detachedGrid,
    exitDetached,
  )
  const canEditScheduler = canManageSchedule && isSchedulerHome && workspace.editor.state === 'editing'
  const vacancyPatrolRecoveryMapQuery = useQuery({
    enabled: isSupabaseConfigured && isSchedulerHome && hasVacancyPatrolRequestPermission && scheduleQuery.data?.status === 'published',
    queryFn: () => getVacancyPatrolRecoveryMap(weekKey),
    queryKey: ['vacancy-patrol-recovery-map', weekKey],
    retry: false,
  })
  const vacancyPatrolRecoveriesByShift = useMemo(() => new Map(
    (vacancyPatrolRecoveryMapQuery.data?.recoveries ?? []).map((recovery) => [recovery.shiftId, recovery]),
  ), [vacancyPatrolRecoveryMapQuery.data?.recoveries])
  const canInitiateVacancyPatrolRecovery = workspace.editor.state === 'editing'
    && (vacancyPatrolRecoveryMapQuery.data?.permissions.canInitiate ?? hasVacancyPatrolRequestPermission)
  const personalScheduleTimeZone = personalDisplayTimeZone(sessionQuery.data?.timeZone ?? 'America/Denver')
  const {
    currentWeek: personalScheduleCurrentWeek,
    isReady: personalScheduleDateReady,
    today: personalScheduleToday,
  } = usePersonalScheduleDateBasis({
    anchorWeek: false,
    employeeId: sessionQuery.data?.employeeId,
    enabled: employeeOnlySchedule,
    onAnchorWeek: setWeekStart,
    serverTime: scheduleServerTimeQuery.data?.serverTime,
    timeZone: personalScheduleTimeZone,
  })
  useEffect(() => {
    if (!activeSelectionOwnerId || !sessionQuery.isSuccess) return
    const ownerChanged = selectionOwnerId !== null && selectionOwnerId !== activeSelectionOwnerId
    if (ownerChanged) {
      setGuardSelection(null)
      setFindShift('')
      setSiteFilter('all')
      setEmployeeFilter('all')
      setReviewOnly(false)
      setScheduleView(canViewTeamSchedule ? 'site' : 'employee')
    }
    bindViewDateSelectionOwner(activeSelectionOwnerId)
    const storedSelection = ownerChanged ? null : readViewDateSelection(activeSelectionOwnerId, selectionSurface) as ScheduleDateSelection | null
    const requestedSelection = !ownerChanged && validViewDateKey(requestedWeekKey)
      ? { range: requestedEmployeeRange ?? undefined, weekStartsOn: requestedWeekKey }
      : null
    const candidate = requestedSelection ?? storedSelection
    const defaultWeek = employeeOnlySchedule ? personalScheduleCurrentWeek : startOfWeek(today, { weekStartsOn: 0 })
    if (!candidate && !defaultWeek) return

    const resolvedWeek = candidate
      ? startOfWeek(dateKeyToLocalDate(candidate.weekStartsOn), { weekStartsOn: 0 })
      : defaultWeek!
    const nextWeekKey = format(resolvedWeek, 'yyyy-MM-dd')
    const nextRange = candidate?.range ?? (!ownerChanged ? requestedEmployeeRange : null) ?? '2w'
    const nextSelection = { range: nextRange, weekStartsOn: nextWeekKey }

    setWeekStart((current) => format(current, 'yyyy-MM-dd') === nextWeekKey ? current : resolvedWeek)
    setEmployeeScheduleRange((current) => current === nextRange ? current : nextRange)
    setOpenShiftForm((current) => selectionOwnerId === activeSelectionOwnerId ? current : defaultOpenShiftForm(nextWeekKey))
    saveViewDateSelection(activeSelectionOwnerId, selectionSurface, nextSelection)

    const selectionUrlMatches = requestedWeekKey === nextWeekKey
      && (isSchedulerHome || requestedEmployeeRange === nextRange)
    if (!selectionUrlMatches) {
      const nextParams = new URLSearchParams(searchParams)
      nextParams.set('week', nextWeekKey)
      if (isSchedulerHome) nextParams.delete('range')
      else nextParams.set('range', nextRange)
      setSearchParams(nextParams, { replace: true })
    }

    // Keep schedule queries paused during an account handoff until the URL also
    // belongs to the new owner. Otherwise the next effect can briefly adopt the
    // previous employee's historical range before the router applies this reset.
    if (!ownerChanged || selectionUrlMatches) {
      setSelectionOwnerId(activeSelectionOwnerId)
    }
  }, [
    activeSelectionOwnerId,
    employeeOnlySchedule,
    isSchedulerHome,
    personalScheduleCurrentWeek,
    canViewTeamSchedule,
    requestedEmployeeRange,
    requestedWeekKey,
    searchParams,
    selectionOwnerId,
    selectionSurface,
    sessionQuery.isSuccess,
    setSearchParams,
    today,
  ])
  const employeeScheduleStart = useMemo(() => employeeScheduleDisplayStart(weekStart), [weekStart])
  const employeeScheduleDays = useMemo(
    () => Array.from({ length: employeeScheduleWeekCount(employeeScheduleRange) * 7 }, (_, index) => addDays(employeeScheduleStart, index)),
    [employeeScheduleRange, employeeScheduleStart],
  )
  const employeeScheduleWeekKeys = useMemo(
    () => employeeScheduleCoverageWeekKeys(employeeScheduleDays),
    [employeeScheduleDays],
  )
  const employeeScheduleRangeQuery = useQuery({
    enabled: isSupabaseConfigured && employeeOnlySchedule && personalScheduleDateReady && selectionReady,
    queryFn: async () => Promise.all(employeeScheduleWeekKeys.map((key) => getWeeklySchedule(key))),
    queryKey: ['personal-schedule-range', employeeScheduleWeekKeys.join('|'), 'published', readScope],
    placeholderData: undefined,
    retry: false,
  })
  const canReviewOwnSchedule = employeeOnlySchedule && canAccessRoute('/actions', sessionQuery.data)
  const scheduleActions = useQuery({
    enabled: isSupabaseConfigured && selectionReady && canReviewOwnSchedule,
    queryKey: ['employee-action-center', 'schedule', readScope],
    refetchOnWindowFocus: 'always',
    refetchOnReconnect: 'always',
    queryFn: async () => (await getEmployeeActionCenter()).schedules
      .filter(item => item.status === 'pending' || item.status === 'viewed')
      .map(({ id, weekStartsOn, scheduleRevision, status }) => ({ id, weekStartsOn, scheduleRevision, status })),
    retry: false,
  })
  useEffect(() => {
    if (canViewTeamSchedule) return
    setScheduleView('employee')
    setEmployeeFilter('all')
    setSiteFilter('all')
    setReviewOnly(false)
  }, [canViewTeamSchedule])
  const builderOptionsQuery = useQuery({
    queryKey: ['schedule-builder-options', readScope],
    queryFn: getScheduleBuilderOptions,
    enabled: isSupabaseConfigured && canBuildSchedule && (canUseScheduler || scheduleView === 'employee'),
  })
  const availabilityQuery = useQuery({
    queryKey: ['availability-workspace', weekKey, format(weekEnd, 'yyyy-MM-dd')],
    queryFn: () => getAvailabilityWorkspace(weekKey, format(weekEnd, 'yyyy-MM-dd')),
    enabled: isSupabaseConfigured && canEditScheduler && selectionReady,
  })
  const availableSites = useMemo(() => {
    const sites = new Map<string, { id: string, name: string, time_zone: string, supports_ep_truep_payroll: boolean }>()
    for (const post of builderOptionsQuery.data?.posts ?? []) {
      sites.set(post.site.id, {
        id: post.site.id,
        name: post.site.name,
        time_zone: post.site.time_zone,
        supports_ep_truep_payroll: post.site.supports_ep_truep_payroll,
      })
    }
    return [...sites.values()].sort((left, right) => left.name.localeCompare(right.name))
  }, [builderOptionsQuery.data?.posts])
  const siteZones = useMemo(() => new Map(availableSites.map(site => [site.id, site.time_zone])), [availableSites])
  const selectedPost = builderOptionsQuery.data?.posts.find((post) => post.id === openShiftForm.postId)
  const selectedEventSite = availableSites.find((site) => site.id === openShiftForm.eventSiteId)
  const selectedSiteSupportsPayrollCategories = openShiftForm.mode === 'post'
    ? Boolean(selectedPost?.site.supports_ep_truep_payroll)
    : Boolean(selectedEventSite?.supports_ep_truep_payroll)
  const openShiftDateKeys = useMemo(
    () => selectedOpenShiftDateKeys(openShiftForm, weekKey, weekEndKey),
    [openShiftForm, weekEndKey, weekKey],
  )
  const openShiftAvailabilityConflicts = useMemo(
    () => openShiftDateKeys
      .map((dateKey) => findAvailabilityConflict(
        availabilityQuery.data?.availability ?? [],
        openShiftForm.employeeId,
        dateKey,
        openShiftForm.startTime,
        openShiftForm.endTime,
      ))
      .filter((record): record is AvailabilityRecord => Boolean(record)),
    [
      availabilityQuery.data?.availability,
      openShiftDateKeys,
      openShiftForm.employeeId,
      openShiftForm.endTime,
      openShiftForm.startTime,
    ],
  )
  const openShiftAvailabilityConflict = openShiftAvailabilityConflicts[0] ?? null
  const openShiftHeadcount = Math.max(Number.parseInt(openShiftForm.headcount, 10) || 1, 1)
  const openShiftArmedHeadcount = Math.min(
    Math.max(Number.parseInt(openShiftForm.armedHeadcount, 10) || 0, 0),
    openShiftHeadcount,
  )
  const openShiftUnarmedHeadcount = openShiftHeadcount - openShiftArmedHeadcount
  const openShiftAssignmentRequiresArmed = openShiftArmedHeadcount > 0
    && (openShiftUnarmedHeadcount === 0 || openShiftForm.assignmentRequirement === 'armed')
  const openShiftEmployee = selectedBuilderEmployee(builderOptionsQuery.data?.employees ?? [], openShiftForm.employeeId)
  const useEmployeeLocalTime = Boolean(openShiftEmployee && openShiftHeadcount === 1)
  const openShiftSiteTimeZone = openShiftForm.mode === 'post'
    ? selectedPost?.site.time_zone ?? null
    : selectedEventSite?.time_zone ?? (openShiftForm.eventTimeZone || null)
  const openShiftTimeBasisSource = useEmployeeLocalTime ? 'employee' as const : 'site' as const
  const openShiftTimeBasisZone = useEmployeeLocalTime
    ? openShiftEmployee?.time_zone ?? null
    : openShiftSiteTimeZone
  const openShiftTimePreview = useMemo(() => {
    if (!openShiftTimeBasisZone || !openShiftForm.shiftDate || !openShiftForm.startTime || !openShiftForm.endTime) {
      return { error: null, range: null, ranges: [] }
    }
    try {
      const ranges = inspectScheduleWallClockRangesForDates(
        openShiftDateKeys,
        openShiftForm.startTime,
        openShiftForm.endTime,
        openShiftTimeBasisZone,
      )
      return {
        error: null,
        range: ranges[0] ?? null,
        ranges,
      }
    } catch (error) {
      return {
        error: error instanceof Error ? error.message : 'The shift time could not be converted.',
        range: null,
        ranges: [],
      }
    }
  }, [
    openShiftForm.endTime,
    openShiftForm.shiftDate,
    openShiftForm.startTime,
    openShiftDateKeys,
    openShiftTimeBasisZone,
  ])
  const openRepeatedTimeKey = openShiftTimeBasisZone
    ? scheduleRepeatedTimeConfirmationKey(openShiftTimePreview.ranges, openShiftTimeBasisZone)
    : null
  const openRepeatedTimeNeedsConfirmation = Boolean(openRepeatedTimeKey && confirmedOpenRepeatedTimeKey !== openRepeatedTimeKey)
  const openTimeSnapshot = JSON.stringify([activeSelectionOwnerId, openShiftTimeBasisZone, openShiftDateKeys, openShiftForm.startTime, openShiftForm.endTime,
    openShiftTimeBasisSource, openShiftSiteTimeZone, openShiftEmployee?.time_zone, openShiftForm.employeeId, openShiftForm.postId, openShiftForm.eventSiteId])
  const differentZones = openShiftEmployee && openShiftSiteTimeZone && openShiftSiteTimeZone !== openShiftEmployee.time_zone
  const missingCoverage = !openShiftTimeBasisZone || !openShiftSiteTimeZone || (openShiftForm.mode === 'post' && !selectedPost)
    || !openShiftForm.startTime || !openShiftForm.endTime || !openShiftDateKeys.length || !!openShiftTimePreview.error
  const skippedPreviewDates = missingCoverage || openShiftForm.dispatchMode === 'concurrent_duty' ? [] :
    employeeAlreadyAssignedDateKeys(scheduleQuery.data, openShiftForm.employeeId, openShiftDateKeys,
      openShiftForm.startTime, openShiftForm.endTime, openShiftTimeBasisZone)
  const previewDates = openShiftDateKeys.filter(d => !skippedPreviewDates.includes(d))
  const effectiveRanges = openShiftTimePreview.ranges.filter((_, i) => !skippedPreviewDates.includes(openShiftDateKeys[i]))
  const createRisk = scheduleTimeRisk(effectiveRanges, openShiftForm.startTime, openShiftForm.endTime, serverMillis)
  const [createRiskApproval, setCreateRiskApproval] = useState('')
  const createRiskKey = JSON.stringify([openTimeSnapshot, previewDates, createRisk.warning])
  const createRiskPending = createRisk.blocked || Boolean(createRisk.warning && createRiskApproval !== createRiskKey)
  const openOvernight = !createRisk.blocked && openShiftTimePreview.range && openShiftForm.endTime <= openShiftForm.startTime
  const openTimingUnconfirmed = Boolean(createRiskPending || (differentZones && confirmedOpenZone !== openTimeSnapshot)
    || (openOvernight && confirmedOpenOvernight !== openTimeSnapshot))
  useEffect(() => {
    setConfirmedOpenRepeatedTimeKey(null)
    setConfirmedOpenZone(null)
    setConfirmedOpenOvernight(null)
    setCreateRiskApproval('')
  }, [builderOpen, openTimeSnapshot])
  const openShiftTimePreviewRows: ScheduleTimePreviewRow[] = openShiftTimeBasisZone ? [
    {
      label: scheduleTimeBasisLabel(openShiftTimeBasisSource, openShiftTimeBasisZone),
      timeZone: openShiftTimeBasisZone,
    },
    ...(openShiftEmployee ? [{
      label: `${builderEmployeeName(openShiftEmployee)} · Employee Time`,
      timeZone: openShiftEmployee.time_zone,
    }] : []),
    ...(openShiftSiteTimeZone ? [{
      label: `${(selectedPost?.site.name ?? openShiftForm.eventLocationName.trim()) || 'Work location'} · Site Time`,
      timeZone: openShiftSiteTimeZone,
    }] : []),
  ] : []
  const openShiftTimeBasisDescription = useEmployeeLocalTime && openShiftEmployee
    ? `Enter the date and times exactly as ${builderEmployeeName(openShiftEmployee)} should see them. SygShift saves the matching UTC instant while the work location remains unchanged.`
    : 'Open and multi-person coverage uses Site Time. Employee or browser time zones do not change the saved meaning of these fields.'
  const openRoster = useSchedulerRoster({
    ownerId: rosterScope, weekKey, enabled: builderOpen && canEditScheduler && !missingCoverage,
    siteId: openShiftForm.mode === 'post' ? selectedPost?.site.id ?? null : selectedEventSite?.id ?? null,
    postId: openShiftForm.mode === 'post' ? openShiftForm.postId : null,
    eventTimeZone: openShiftForm.mode === 'event' ? openShiftSiteTimeZone : null,
    useEmployeeTimeZone: openShiftHeadcount === 1, requiresArmed: openShiftAssignmentRequiresArmed, training: openShiftForm.workType === 'training',
    dates: openShiftDateKeys, startTime: openShiftForm.startTime, endTime: openShiftForm.endTime, dispatchMode: openShiftForm.dispatchMode,
  })
  const visibleOpenShiftEmployees = filterBuilderEmployees(builderOptionsQuery.data?.employees ?? [], openShiftEmployeeSearch, openShiftForm.employeeId, openRoster)
  const selectedCandidate = openRoster.byId.get(openShiftForm.employeeId)
  const openShiftCredentialOverrideRequired = needsArmedCredentialOverride(openShiftAssignmentRequiresArmed, openShiftEmployee, selectedCandidate)
  // Only clear a proposed assignment after a successful check for this exact
  // plan. Retain the all-skipped selection so it cannot become new open work.
  const invalidSelection = openShiftForm.employeeId && openRoster.data && !openRoster.isFetching
    && previewDates.length > 0 && builderOptionsQuery.isSuccess && !builderOptionsQuery.isFetching
    ? !openShiftEmployee || !selectedCandidate ? 'This employee is not on the active roster.'
      : selectedCandidate.blockers[0] || (openShiftCredentialOverrideRequired && !openShiftForm.explicitException
        ? 'This position requires an armed credential. Use Show all to review an exception.' : '')
    : ''
  useEffect(() => {
    if (!invalidSelection) return
    setOpenShiftForm(current => current !== openShiftForm ? current : {
      ...current, employeeId: '', selectionNotice: invalidSelection, explicitException: false,
      availabilityOverrideNote: '', overtimeOverrideNote: '', credentialOverrideNote: '',
      credentialOverrideConfirmedKnown: false, credentialOverrideConfirmedResponsibility: false,
      publishAnnouncement: false,
    })
    setAcknowledgedPlan('')
  }, [invalidSelection, openShiftForm])
  const needsSelection = Boolean(invalidSelection || openShiftForm.selectionNotice)
  const openShiftCredentialOverrideReady = credentialOverrideComplete(
    openShiftCredentialOverrideRequired,
    openShiftForm.credentialOverrideNote,
    openShiftForm.credentialOverrideConfirmedKnown,
    openShiftForm.credentialOverrideConfirmedResponsibility,
  )
  const [acknowledgedPlan, setAcknowledgedPlan] = useState('')
  const dutyPlan = openRoster.byId.get(openShiftForm.employeeId)?.warnings.includes('Concurrent Dispatch phone duty.')
    ? JSON.stringify([weekKey, openShiftForm.employeeId, previewDates, openShiftForm.startTime, openShiftForm.endTime,
      openShiftForm.postId, openShiftForm.eventSiteId, openShiftForm.dispatchMode, openShiftTimeBasisZone, openShiftForm.workType])
    : null
  const dutyConfirmed = !dutyPlan || acknowledgedPlan === dutyPlan
  const openShiftOvertimePreviewQuery = useQuery({
    queryKey: [
      'scheduled-overtime-create-preview',
      activeSelectionOwnerId, weekKey,
      openShiftForm.employeeId,
      openShiftForm.mode,
      openShiftForm.postId,
      openShiftForm.eventSiteId, openShiftSiteTimeZone,
      previewDates.join('|'),
      openShiftForm.startTime,
      openShiftForm.endTime,
      openShiftForm.dispatchMode,
      useEmployeeLocalTime,
    ],
    queryFn: ({ signal }) => schedulerCheck(signal, bounded => getScheduledOvertimeCreatePreview({
      weekStartsOn: weekKey,
      employeeId: openShiftForm.employeeId,
      postId: openShiftForm.mode === 'post' ? openShiftForm.postId : null,
      eventTimeZone: openShiftForm.mode === 'event' ? openShiftSiteTimeZone : null,
      shiftDates: previewDates,
      startTime: openShiftForm.startTime,
      endTime: openShiftForm.endTime,
      useEmployeeTimeZone: useEmployeeLocalTime,
      dispatchMode: openShiftForm.dispatchMode,
    }, bounded)),
    staleTime: 0,
    enabled: isSupabaseConfigured
      && canEditScheduler
      && builderOpen
      && Boolean(openShiftForm.employeeId)
      && previewDates.length > 0 && !missingCoverage
      && Boolean(openShiftForm.startTime)
      && Boolean(openShiftForm.endTime)
      && (openShiftForm.mode === 'event' ? Boolean(openShiftTimeBasisZone) : Boolean(openShiftForm.postId)),
    retry: false,
  })
  const openShiftOvertimePreviewPending = Boolean(openShiftForm.employeeId)
    && (openShiftOvertimePreviewQuery.isPending || openShiftOvertimePreviewQuery.isFetching)
  const openShiftOvertimePreviewFailed = Boolean(openShiftForm.employeeId) && openShiftOvertimePreviewQuery.isError
  const openShiftOvertimeOverrideRequired = Boolean(openShiftOvertimePreviewQuery.data?.requiresOverride)
  const openShiftOvertimeOverrideReady = !openShiftOvertimeOverrideRequired || Boolean(openShiftForm.overtimeOverrideNote.trim())

  function syncOpenScheduleWindows(updatedSchedule: WeeklySchedule | null | undefined) {
    if (!updatedSchedule) return

    setShiftEditor((current) => {
      if (!current || current.status !== 'ready' || !current.editableShift) return current
      const updatedShift = updatedSchedule.shifts.find((shift) => shift.id === current.editableShift?.id)
      if (!updatedShift) return null

      return {
        ...current,
        editableShift: updatedShift,
        originalShift: updatedShift,
      }
    })

    setResolvingShift((current) => {
      if (!current) return current
      return updatedSchedule.shifts.find((shift) => shift.id === current.id) ?? null
    })

    setRemovingShift((current) => {
      if (!current) return current
      return updatedSchedule.shifts.find((shift) => shift.id === current.id) ?? null
    })
  }

  const createOpenShiftMutation = useMutation({
    mutationFn: async () => {
      const requestedDates = selectedOpenShiftDateKeys(openShiftForm, weekKey, weekEndKey)
      if (openTimingUnconfirmed) throw new Error('Confirm the shift time details before saving.')
      if (!openShiftTimeBasisZone) {
        throw new Error('The shift time zone could not be confirmed. No new shifts were created.')
      }
      requireScheduleRepeatedTimeConfirmation(
        inspectScheduleWallClockRangesForDates(requestedDates, openShiftForm.startTime, openShiftForm.endTime, openShiftTimeBasisZone),
        openShiftTimeBasisZone,
        confirmedOpenRepeatedTimeKey,
      )
      const latestScheduleResult = await scheduleQuery.refetch()
      const latestSchedule = latestScheduleResult.data ?? scheduleQuery.data
      syncOpenScheduleWindows(latestSchedule)

      if (latestScheduleResult.isError) throw new Error('Could not refresh the latest shifts. Review the schedule before saving.')
      const skippedAssignedDates = openShiftForm.dispatchMode === 'concurrent_duty' ? [] : employeeAlreadyAssignedDateKeys(
        latestSchedule,
        openShiftForm.employeeId,
        requestedDates,
        openShiftForm.startTime,
        openShiftForm.endTime,
        openShiftTimeBasisZone,
      )
      const skippedDateSet = new Set(skippedAssignedDates)
      const dates = requestedDates.filter((dateKey) => !skippedDateSet.has(dateKey))
      if (dates.join('|') !== previewDates.join('|')) {
        throw new Error('Coverage changed while you were editing. Review the updated dates and hours before saving.')
      }

      if (dates.length === 0) {
        const employeeName = openShiftEmployee ? builderEmployeeName(openShiftEmployee) : 'The selected employee'
        throw new Error(`${employeeName} is already assigned during this time on ${skippedAssignedDates.map(dateKeyDisplay).join(', ')}. No new shifts were created.`)
      }

      if (!openShiftTimeBasisZone) {
        throw new Error('The shift time zone could not be confirmed. No new shifts were created.')
      }
      const results = await runAfterScheduleWallClockPreflight(
        dates,
        openShiftForm.startTime,
        openShiftForm.endTime,
        openShiftTimeBasisZone,
        async (validatedDates) => createSupervisorCoveragePlanBatch({
          weekStartsOn: weekKey,
          mode: openShiftForm.mode,
          postId: openShiftForm.postId || null,
          eventName: openShiftForm.eventName,
          eventLocationName: openShiftForm.eventLocationName,
          eventSiteId: openShiftForm.eventSiteId || null,
          eventTimeZone: openShiftForm.eventTimeZone,
          shiftDates: validatedDates,
          startTime: openShiftForm.startTime,
          endTime: openShiftForm.endTime,
          headcount: openShiftHeadcount,
          armedHeadcount: openShiftArmedHeadcount,
          employeeId: openShiftForm.employeeId || null,
          assignmentRequirement: openShiftAssignmentRequiresArmed ? 'armed' : 'unarmed',
          isOvertime: openShiftForm.isOvertime,
          notes: openShiftForm.notes,
          availabilityOverrideNote: openShiftAvailabilityConflict ? openShiftForm.availabilityOverrideNote : null,
          credentialOverrideNote: openShiftCredentialOverrideRequired ? openShiftForm.credentialOverrideNote : null,
          overtimeOverrideNote: openShiftOvertimeOverrideRequired ? openShiftForm.overtimeOverrideNote : null,
          publishAnnouncement: !openShiftForm.employeeId && openShiftForm.publishAnnouncement,
          workType: openShiftForm.workType,
          payrollCategory: openShiftForm.payrollCategory,
          useEmployeeTimeZone: useEmployeeLocalTime,
          expectedTimeZone: openShiftTimeBasisZone,
          dispatchOverlapAcknowledged: dutyPlan !== null && dutyConfirmed,
          dispatchMode: openShiftForm.dispatchMode,
        }),
      )
      return { dates, results, skippedAssignedDates }
    },
    onSuccess: async ({ results, skippedAssignedDates }) => {
      const result = results[results.length - 1]
      const createdCount = results.length
      const skippedMessage = skippedAssignedDates.length
        ? ` Already assigned dates skipped: ${skippedAssignedDates.map(dateKeyDisplay).join(', ')}.`
        : ''
      setBuilderMessage(
        result.assignment_id
          ? `${createdCount} assigned coverage plan${createdCount === 1 ? '' : 's'} saved to the draft. Publish the schedule draft when the week is ready.${skippedMessage}`
          : `${createdCount} open coverage plan${createdCount === 1 ? '' : 's'} saved to the draft. Publish the schedule draft when the week is ready.${skippedMessage}`,
      )
      setOpenShiftForm(defaultOpenShiftForm(weekKey))
      setOpenShiftEmployeeSearch('')
      setBuilderOpen(false)
      const refreshedScheduleResult = await scheduleQuery.refetch()
      syncOpenScheduleWindows(refreshedScheduleResult.data)
      const selectedShiftId = result
        ? (openShiftAssignmentRequiresArmed ? result.armed_shift_id : result.unarmed_shift_id)
          ?? result.unarmed_shift_id
          ?? result.armed_shift_id
          ?? result.shift_ids[0]
        : null
      setSelectedPlannerShiftId(selectedShiftId)
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['open-opportunities'] }),
        queryClient.invalidateQueries({ queryKey: ['request-center'] }),
      ])
    },
    onError: (error) => {
      setBuilderMessage(error instanceof Error ? error.message : 'The open shift could not be created.')
    },
  })
  const ensureDraftMutation = useMutation({
    mutationFn: () => ensureScheduleDraft(weekKey).then((draft) => ({ draft })),
    onSuccess: ({ draft }) => {
      if (draft) {
        queryClient.setQueryData(schedulerWeekKey(draft.week_starts_on), draft)
        setBuilderMessage('Working draft opened. The published revision only changes when you publish.')
      }
    },
    onError: (error) => {
      setBuilderMessage(error instanceof Error ? error.message : 'The schedule draft could not be opened.')
    },
  })
  const updateDraftShiftMutation = useMutation({
    mutationFn: updateScheduleDraftShift,
    onSuccess: async (updatedSchedule) => {
      queryClient.setQueryData(schedulerWeekKey(updatedSchedule.week_starts_on), updatedSchedule)
      syncOpenScheduleWindows(updatedSchedule)
      setBuilderMessage('Draft shift saved. Publish the draft when the week is ready.')
      await queryClient.invalidateQueries({ queryKey: ['open-opportunities'] })
    },
    onError: (error) => {
      setBuilderMessage(error instanceof Error ? error.message : 'The draft shift could not be saved.')
    },
  })
  const addDraftShiftAssignmentMutation = useMutation({
    mutationFn: addScheduleDraftShiftAssignment,
    onSuccess: async (updatedSchedule) => {
      queryClient.setQueryData(schedulerWeekKey(updatedSchedule.week_starts_on), updatedSchedule)
      syncOpenScheduleWindows(updatedSchedule)
      setSelectedPlannerShiftId(null)
      setBuilderMessage('Guard added to the open position. Everyone already assigned remains on the draft.')
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['weekly-schedule', weekKey] }),
        queryClient.invalidateQueries({ queryKey: ['open-opportunities'] }),
        queryClient.invalidateQueries({ queryKey: ['request-center'] }),
        queryClient.invalidateQueries({ queryKey: ['overview-metrics'] }),
      ])
    },
    onError: (error) => {
      setBuilderMessage(error instanceof Error ? error.message : 'The guard could not be added to this shift.')
    },
  })
  const removeDraftShiftMutation = useMutation({
    mutationFn: removeScheduleDraftShift,
    onSuccess: async (updatedSchedule) => {
      queryClient.setQueryData(schedulerWeekKey(updatedSchedule.week_starts_on), updatedSchedule)
      syncOpenScheduleWindows(updatedSchedule)
      setBuilderMessage('Removal saved to the working draft. Publish the draft when the week is ready.')
      setRemovingShift(null)
      updateDraftShiftMutation.reset()
      setShiftEditor(null)
      setSelectedPlannerShiftId(null)
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['weekly-schedule', weekKey] }),
        queryClient.invalidateQueries({ queryKey: ['open-opportunities'] }),
        queryClient.invalidateQueries({ queryKey: ['overview-metrics'] }),
      ])
    },
    onError: (error) => {
      setBuilderMessage(error instanceof Error ? error.message : 'The shift could not be removed from the draft.')
    },
  })

  function requestShiftRemoval(shift: ScheduleShift) {
    removeDraftShiftMutation.reset()
    updateDraftShiftMutation.reset()
    setBuilderMessage(null)
    setRemovingShift(shift)
  }
  const publishDraftMutation = useMutation({
    retry: false,
    networkMode: 'always',
    mutationFn: (input: { scheduleId: string; token: string }) => publishScheduleDraft(input.scheduleId, input.token),
    onSuccess: async (publishedSchedule) => {
      setPublishReview(null)
      queryClient.setQueryData(schedulerWeekKey(publishedSchedule.week_starts_on), publishedSchedule)
      syncOpenScheduleWindows(publishedSchedule)
      setBuilderMessage(`Revision ${publishedSchedule.revision} is now live for the full week. Send the schedule notification when employees should be alerted.`)
      updateDraftShiftMutation.reset()
      setShiftEditor(null)
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['weekly-schedule', weekKey] }),
        queryClient.invalidateQueries({ queryKey: ['personal-schedule-range'] }),
        queryClient.invalidateQueries({ queryKey: ['open-opportunities'] }),
        queryClient.invalidateQueries({ queryKey: ['overview-metrics'] }),
      ])
    },
    onError: (error) => {
      setBuilderMessage(error instanceof Error ? error.message : 'The schedule draft could not be published.')
      void queryClient.invalidateQueries({ queryKey: ['weekly-schedule', weekKey] })
    },
  })
  const notifyScheduleMutation = useMutation({
    mutationFn: async (input: { scheduleId: string }) => {
      const queued = await queueSchedulePublishedNotification(input.scheduleId)
      const delivery = await processNotificationBatch()
      return { delivery, queued }
    },
    onSuccess: async ({ delivery, queued }) => {
      setNotifyScheduleOpen(false)
      const weekLabel = `${format(new Date(`${queued.weekStartsOn}T12:00:00`), 'MM/dd/yyyy')} - ${format(new Date(`${queued.weekEndsOn}T12:00:00`), 'MM/dd/yyyy')}`
      setBuilderMessage(`Schedule notification queued for ${weekLabel}. ${notificationProcessSummary(delivery)}`)
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['notification-center'] }),
        queryClient.invalidateQueries({ queryKey: ['overview-metrics'] }),
      ])
    },
    onError: (error) => {
      setBuilderMessage(error instanceof Error ? error.message : 'The schedule notification could not be sent.')
    },
  })
  const publishEmployeeScheduleMutation = useMutation({
    retry: false,
    networkMode: 'always',
    mutationFn: (input: { scheduleId: string; employeeId: string; employeeName: string; token: string }) =>
      publishEmployeeScheduleSlice(input.scheduleId, input.employeeId, input.token),
    onSuccess: async (updatedSchedule, variables) => {
      setPublishReview(null)
      queryClient.setQueryData(schedulerWeekKey(updatedSchedule.week_starts_on), updatedSchedule)
      syncOpenScheduleWindows(updatedSchedule)
      setBuilderMessage(updatedSchedule.status === 'published'
        ? `${variables.employeeName}'s schedule is live in revision ${updatedSchedule.revision}. No unpublished changes remain.`
        : `${variables.employeeName}'s schedule is now live. The rest of the week remains in draft.`)
      updateDraftShiftMutation.reset()
      setShiftEditor(null)
      setEmployeeWeekOpen(false)
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['weekly-schedule', weekKey] }),
        queryClient.invalidateQueries({ queryKey: ['personal-schedule-range'] }),
        queryClient.invalidateQueries({ queryKey: ['open-opportunities'] }),
        queryClient.invalidateQueries({ queryKey: ['overview-metrics'] }),
      ])
    },
    onError: (error) => {
      setBuilderMessage(error instanceof Error ? error.message : 'The employee schedule could not be published.')
      void queryClient.invalidateQueries({ queryKey: ['weekly-schedule', weekKey] })
    },
  })
  function reviewPublication(person: { id: string; name: string } | null) {
    const draft = scheduleQuery.data
    if (!canEditScheduler || !selectionReady || !activeSelectionOwnerId || draft?.status !== 'draft'
      || draft.week_starts_on !== weekKey || publishDraftMutation.isPending || publishEmployeeScheduleMutation.isPending) return
    publishEmployeeScheduleMutation.reset()
    publishDraftMutation.reset()
    setBuilderMessage(null)
    setPublishReview({
      ownerId: activeSelectionOwnerId, scheduleId: draft.id, week: weekKey, revision: draft.revision,
      employeeId: person?.id ?? null, employeeName: person?.name ?? null,
    })
  }
  const copyWeekMutation = useMutation({
    mutationFn: copyScheduleWeekToDraft,
    onSuccess: async (result) => {
      const destinationWeek = new Date(`${result.schedule.week_starts_on}T12:00:00`)
      const destinationKey = format(destinationWeek, 'yyyy-MM-dd')
      queryClient.setQueryData(schedulerWeekKey(destinationKey), result.schedule)
      setCopyWeekError(null)
      setCopyWeekOpen(false)
      jumpToWeek(destinationWeek)
      setBuilderMessage(
        `Copied and verified ${result.copiedCount} shift${result.copiedCount === 1 ? '' : 's'} across ${result.siteCount} site${result.siteCount === 1 ? '' : 's'} with ${result.copiedAssignmentCount} active assignment${result.copiedAssignmentCount === 1 ? '' : 's'} into ${format(destinationWeek, 'MM/dd/yyyy')}.${
          result.skippedInactiveAssignmentCount ? ` ${result.skippedInactiveAssignmentCount} inactive or separated assignment${result.skippedInactiveAssignmentCount === 1 ? '' : 's'} left open for review.` : ''
        }${
          result.skippedApprovedTimeOffAssignmentCount ? ` ${result.skippedApprovedTimeOffAssignmentCount} assignment${result.skippedApprovedTimeOffAssignmentCount === 1 ? '' : 's'} left open because of approved time off.` : ''
        }${
          result.carriedCredentialOverrideCount ? ` ${result.carriedCredentialOverrideCount} existing armed placement${result.carriedCredentialOverrideCount === 1 ? '' : 's'} carried forward with an audited credential override.` : ''
        }`,
      )
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['weekly-schedule', destinationKey] }),
        queryClient.invalidateQueries({ queryKey: ['open-opportunities'] }),
        queryClient.invalidateQueries({ queryKey: ['overview-metrics'] }),
      ])
    },
    onError: (error) => {
      setCopyWeekError(copyWeekFailureMessage(error))
    },
  })
  const resetCopyWeekMutation = copyWeekMutation.reset
  const clearCopyWeekError = useCallback(() => {
    resetCopyWeekMutation()
    setCopyWeekError(null)
  }, [resetCopyWeekMutation])
  const cancelDraftMutation = useMutation({
    mutationFn: () => cancelScheduleDraft(scheduleQuery.data!.id),
    onSuccess: async (publishedSchedule) => {
      setCancelDraftConfirmOpen(false)
      updateDraftShiftMutation.reset()
      setShiftEditor(null)
      setBuilderOpen(false)
      queryClient.setQueryData(schedulerWeekKey(weekKey), publishedSchedule)
      setBuilderMessage(
        publishedSchedule
          ? `Draft canceled. Showing live revision ${publishedSchedule.revision}.`
          : 'Draft canceled. No published schedule exists for this week yet.',
      )
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['weekly-schedule', weekKey] }),
        queryClient.invalidateQueries({ queryKey: ['open-opportunities'] }),
        queryClient.invalidateQueries({ queryKey: ['overview-metrics'] }),
      ])
    },
    onError: (error) => {
      setBuilderMessage(error instanceof Error ? error.message : 'The schedule draft could not be canceled.')
    },
  })
  const resolveReviewMutation = useMutation({
    mutationFn: (input: {
      shiftId: string
      employeeId: string
      note: string | null
      credentialOverrideNote?: string | null
    }) => resolveScheduleReviewShift(input),
    onSuccess: async (result) => {
      setBuilderMessage(
        result.retained_current_assignment
          ? `Current coverage approved on revision ${result.schedule_revision}. The original import name remains in history.`
          : `Review item resolved on revision ${result.schedule_revision}.`,
      )
      setResolvingShift(null)
      setSelectedPlannerShiftId(result.shift_id)
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['weekly-schedule'] }),
        queryClient.invalidateQueries({ queryKey: ['personal-schedule-range'] }),
        queryClient.invalidateQueries({ queryKey: ['open-opportunities'] }),
        queryClient.invalidateQueries({ queryKey: ['request-center'] }),
        queryClient.invalidateQueries({ queryKey: ['overview-metrics'] }),
      ])
    },
  })
  const rows = useMemo(() => scheduleQuery.data ? scheduleRows(scheduleQuery.data) : [], [scheduleQuery.data])
  const employeeRows = useMemo(() => scheduleQuery.data ? employeeScheduleRows(scheduleQuery.data) : [], [scheduleQuery.data])
  const employeePersonalScheduleShifts = useMemo(() => {
    const employeeId = sessionQuery.data?.employeeId ?? null
    return (employeeScheduleRangeQuery.data ?? [])
      .flatMap((schedule) => schedule?.shifts ?? [])
      .filter((shift) => employeeOwnsShift(shift, employeeId))
      .filter((shift) => employeeScheduleMatchesSearch(shift, search))
      .sort((left, right) => left.starts_at.localeCompare(right.starts_at))
  }, [employeeScheduleRangeQuery.data, search, sessionQuery.data?.employeeId])
  const employeeFilterOptions = useMemo(() => {
    const options = new Map<string, { id: string, name: string }>()

    for (const employee of builderOptionsQuery.data?.employees ?? []) {
      options.set(employee.id, {
        id: employee.id,
        name: builderEmployeeName(employee),
      })
    }

    for (const row of employeeRows) {
      if (!options.has(row.id)) options.set(row.id, { id: row.id, name: row.name })
    }

    return [...options.values()].sort((left, right) => left.name.localeCompare(right.name))
  }, [builderOptionsQuery.data?.employees, employeeRows])
  const visibleRows = useMemo(() => {
    const term = search.trim().toLocaleLowerCase()
    return rows
      .filter((row) => scheduleView !== 'site' || siteFilter === 'all' || row.id === siteFilter)
      .map((row) => ({
        ...row,
        shifts: row.shifts.filter((shift) => {
          const source = parseImportedScheduleNote(shift.notes)
          if (reviewOnly && (!source.reviewNeeded || shiftOperationalDate(shift) < currentOperationalDateKey)) return false
          if (!term) return true
          const searchable = [
            row.name,
            row.code,
            shift.post?.name,
            shift.event?.name,
            source.assignee,
            source.context,
            ...shift.assignments.map(assignmentName),
          ]
            .filter(Boolean)
            .join(' ')
            .toLocaleLowerCase()
          return searchable.includes(term)
        }),
      }))
      .filter((row) => row.shifts.length > 0)
  }, [currentOperationalDateKey, rows, reviewOnly, scheduleView, search, siteFilter])
  const visibleEmployeeRows = useMemo(() => {
    const term = search.trim().toLocaleLowerCase()
    const selectedEmployee = employeeFilter === 'all'
      ? null
      : employeeFilterOptions.find((employee) => employee.id === employeeFilter) ?? null
    const sourceRows = selectedEmployee && !employeeRows.some((row) => row.id === selectedEmployee.id)
      ? [...employeeRows, { id: selectedEmployee.id, name: selectedEmployee.name, shifts: [] }]
      : employeeRows

    return sourceRows
      .filter((row) => employeeFilter === 'all' || row.id === employeeFilter)
      .map((row) => ({
        ...row,
        shifts: row.shifts.filter((shift) => {
          const source = parseImportedScheduleNote(shift.notes)
          if (reviewOnly && (!source.reviewNeeded || shiftOperationalDate(shift) < currentOperationalDateKey)) return false
          if (!term) return true
          const searchable = [
            row.name,
            shift.post?.name,
            shift.post?.site.name,
            shift.event?.name,
            shift.event?.location_name,
            source.context,
          ]
            .filter(Boolean)
            .join(' ')
            .toLocaleLowerCase()
          return searchable.includes(term)
        }),
      }))
      .filter((row) => employeeFilter !== 'all' || row.shifts.length > 0)
  }, [currentOperationalDateKey, employeeFilter, employeeFilterOptions, employeeRows, reviewOnly, search])
  const selectedEmployeeWeekRow = useMemo(() => {
    if (employeeFilter === 'all') return null
    const selectedEmployee = employeeFilterOptions.find((employee) => employee.id === employeeFilter) ?? null
    const visibleRow = visibleEmployeeRows.find((row) => row.id === employeeFilter)
    const sourceRow = employeeRows.find((row) => row.id === employeeFilter)
    if (visibleRow) return visibleRow
    if (sourceRow) return sourceRow
    if (selectedEmployee) return { id: selectedEmployee.id, name: selectedEmployee.name, shifts: [] }
    return null
  }, [employeeFilter, employeeFilterOptions, employeeRows, visibleEmployeeRows])
  const focusedEmployeeId = scheduleView === 'employee' && employeeFilter !== 'all' ? employeeFilter : null
  const leaveEmployee = builderOptionsQuery.data?.employees.find(e => e.id === focusedEmployeeId)
  const staffingNotices = useStaffingAdvisories(selectionReady && isSupabaseConfigured && sessionQuery.data?.hasMfa
    && sessionHasAnyPermission(sessionQuery.data, ['scheduler.view','scheduler.manage','schedule.view','schedule.manage','schedule.publish'])
    ? rosterScope : null)
  const leaveScope = canEditScheduler && selectionReady && !isHistoricalSchedulerWeek
    && sessionHasAnyPermission(sessionQuery.data, ['requests.manage']) && activeSelectionOwnerId
    ? JSON.stringify([activeSelectionOwnerId, weekKey]) : null
  const [review, setReview] = useState<{ scope: string; target: LeaveTarget } | null>(null)
  const leave = review?.scope === leaveScope ? review?.target : null
  useEffect(() => { setReview(null) }, [leaveScope])
  async function refreshAfterLeave() {
    await Promise.all(['scheduler-roster', 'availability-workspace', 'weekly-schedule',
      'scheduled-overtime-preview', 'scheduled-overtime-update-preview', 'scheduled-overtime-create-preview',
      'concurrent-dispatch-overlap-preview'].map(key => queryClient.invalidateQueries({ queryKey: [key] }, { throwOnError: true })))
  }
  const scheduleSummary = useMemo(() => {
    const shifts = rows.flatMap((row) => row.shifts)
    const assigned = shifts.reduce((total, shift) => total + operationalAssignmentCount(shift), 0)
    const open = shifts.reduce((total, shift) =>
      !isSchedulerHome && isClosedPublishedVacancy(shift) ? total : total + operationalOpenSlots(shift), 0)
    return {
      assigned,
      employees: employeeRows.length,
      open,
      remaining: weekOpenSlots(shifts.filter(shift => shiftOperationalDate(shift) >= currentOperationalDateKey)),
      review: shifts.filter((shift) => parseImportedScheduleNote(shift.notes).reviewNeeded && shiftOperationalDate(shift) >= currentOperationalDateKey).length,
      shifts: shifts.length,
      sites: rows.length,
    }
  }, [currentOperationalDateKey, employeeRows.length, isSchedulerHome, rows])
  const visibleScheduleSummary = useMemo(() => {
    const activeRows = focusedEmployeeId ? visibleEmployeeRows : visibleRows
    const shifts = activeRows.flatMap((row) => row.shifts)
    const actionableShifts = shifts.filter((shift) => shiftOperationalDate(shift) >= currentOperationalDateKey)
    return {
      open: weekOpenSlots(actionableShifts),
      weekOpen: weekOpenSlots(shifts),
      review: actionableShifts.filter((shift) => parseImportedScheduleNote(shift.notes).reviewNeeded).length,
      shifts: shifts.length,
    }
  }, [currentOperationalDateKey, focusedEmployeeId, visibleEmployeeRows, visibleRows])
  const staffingWorkItems = useMemo(() => {
    if (scheduleQuery.data?.status !== 'draft') return []
    return scheduleQuery.data.shifts
      .filter((shift) => shiftOperationalDate(shift) >= currentOperationalDateKey)
      .map((shift) => {
        const openSlots = operationalOpenSlots(shift)
        return {
          openSlots,
          shift,
          title: shift.post?.site.name
            ? `${shift.post.site.name} / ${shiftPostLabel(shift)}`
            : shiftPostLabel(shift),
        }
      })
      .filter((item) => item.openSlots > 0)
      .sort((left, right) => left.shift.starts_at.localeCompare(right.shift.starts_at))
  }, [currentOperationalDateKey, scheduleQuery.data])
  const showAllOpenings = expandedDraft === scheduleQuery.data?.id
  const reviewNeededCount = useMemo(
    () => rows.reduce((total, row) => total + row.shifts.filter((shift) =>
      parseImportedScheduleNote(shift.notes).reviewNeeded && shiftOperationalDate(shift) >= currentOperationalDateKey,
    ).length, 0),
    [currentOperationalDateKey, rows],
  )
  const reviewItems = useMemo(() => rows.flatMap((row) =>
    row.shifts
      .filter((shift) => parseImportedScheduleNote(shift.notes).reviewNeeded && shiftOperationalDate(shift) >= currentOperationalDateKey)
      .map((shift) => ({
        row,
        shift,
        source: parseImportedScheduleNote(shift.notes),
      })),
  ).sort((left, right) => left.shift.starts_at.localeCompare(right.shift.starts_at)), [currentOperationalDateKey, rows])
  const armedReviewCount = useMemo(
    () => reviewItems.filter((item) => item.shift.requires_armed).length,
    [reviewItems],
  )
  const schedulerDayBuckets = useMemo(() => schedulerWorkDays.map((day) => {
    const dayKey = format(day, 'yyyy-MM-dd')
    const schedulerRows = focusedEmployeeId ? visibleEmployeeRows : visibleRows
    const shifts = schedulerRows
      .flatMap((row) => row.shifts)
      .filter((shift) => shiftOperationalDate(shift) === dayKey)
      .sort((left, right) => left.starts_at.localeCompare(right.starts_at))
    const actionableShifts = shifts.filter((shift) => shiftOperationalDate(shift) >= currentOperationalDateKey)
    const openSlots = actionableShifts.reduce((total, shift) => total + operationalOpenSlots(shift), 0)
    const reviewCount = actionableShifts.filter((shift) => parseImportedScheduleNote(shift.notes).reviewNeeded).length
    return { day, dayKey, openSlots, reviewCount, shifts }
  }), [currentOperationalDateKey, focusedEmployeeId, schedulerWorkDays, visibleEmployeeRows, visibleRows])
  const schedulerCoverageGroups = useMemo<SchedulerCoverageGroup[]>(() => visibleRows.map((row) => {
    const lanes = new Map<string, SchedulerCoverageLane>()
    const shifts = row.shifts
    const actionableShifts = shifts.filter((shift) => shiftOperationalDate(shift) >= currentOperationalDateKey)

    for (const shift of shifts) {
      const id = shift.post?.id ?? shift.event?.id ?? shift.id
      const lane = lanes.get(id) ?? {
        id,
        label: shift.post ? 'Post' : 'Event',
        name: shift.post?.name ?? shift.event?.name ?? shift.event?.location_name ?? 'Shift',
        shifts: [],
      }
      lane.shifts.push(shift)
      lanes.set(id, lane)
    }

    const openSlots = actionableShifts.reduce((total, shift) => total + operationalOpenSlots(shift), 0)
    const reviewCount = actionableShifts.filter((shift) => parseImportedScheduleNote(shift.notes).reviewNeeded).length
    const status: SchedulerCoverageGroup['status'] = shifts.length === 0
      ? 'empty'
      : openSlots > 0
        ? 'has-open'
        : reviewCount > 0
          ? 'needs-review'
          : 'covered'

    return {
      code: row.code,
      id: row.id,
      lanes: [...lanes.values()]
        .map((lane) => ({
          ...lane,
          shifts: [...lane.shifts].sort((left, right) => left.starts_at.localeCompare(right.starts_at)),
        }))
        .sort((left, right) => left.name.localeCompare(right.name)),
      name: row.name,
      openSlots,
      weekOpenSlots: weekOpenSlots(shifts),
      reviewCount,
      shiftCount: shifts.length,
      status,
    }
  }).filter((group) => group.shiftCount > 0), [currentOperationalDateKey, visibleRows])
  const schedulerLocationSummaries = useMemo(() => rows.map((row) => {
    const shifts = row.shifts
    const actionableShifts = shifts.filter((shift) => shiftOperationalDate(shift) >= currentOperationalDateKey)
    const openSlots = actionableShifts.reduce((total, shift) => total + operationalOpenSlots(shift), 0)
    const reviewCount = actionableShifts.filter((shift) => parseImportedScheduleNote(shift.notes).reviewNeeded).length
    const status: SchedulerCoverageGroup['status'] = shifts.length === 0
      ? 'empty'
      : openSlots > 0
        ? 'has-open'
        : reviewCount > 0
          ? 'needs-review'
          : 'covered'
    return {
      code: row.code,
      id: row.id,
      name: row.name,
      openSlots,
      weekOpenSlots: weekOpenSlots(shifts),
      reviewCount,
      shiftCount: shifts.length,
      status,
    }
  }).filter((site) => site.shiftCount > 0), [currentOperationalDateKey, rows])
  const rosterSite = availableSites.find(site => site.id === siteFilter) ??
    rows.find(row => row.id === siteFilter && row.type === 'site')
  const openings = visibleRows.flatMap(row => row.shifts)
    .filter(s => operationalOpenSlots(s) > 0 && shiftOperationalDate(s) >= currentOperationalDateKey)
    .sort((a, b) => a.starts_at.localeCompare(b.starts_at))
  const chosenOpening = openings.find(s => s.id === findShift)
  const showCoverage = selectionReady && maySeeCoverage && canEditScheduler && scheduleView === 'site' && !isHistoricalSchedulerWeek && Boolean(rosterSite)
  const coverageRoster = useSchedulerRoster({
    ownerId: rosterScope, weekKey, siteId: rosterSite?.id ?? null,
    shiftId: chosenOpening?.id, enabled: showCoverage,
  })
  const handoffScope = selectionReady && canUseScheduler && canViewTeamSchedule ? JSON.stringify(readScope) : null
  const guardKey = (week: string, site: string, opening: string) => JSON.stringify([handoffScope, week, site, opening])
  const currentGuardKey = guardKey(weekKey, siteFilter, findShift)
  const guardView = guardSelection?.key === currentGuardKey ? guardSelection.view : initialGuardView
  const setGuardView = (view: GuardView) => setGuardSelection({ key: currentGuardKey, view })
  const gridView = { week: weekKey, site: siteFilter, opening: findShift, employee: employeeFilter,
    mode: scheduleView, search, reviewOnly, guards: guardView }
  function restoreGridView(next: GridView) {
    if (next.week !== weekKey) jumpToWeek(dateKeyToLocalDate(next.week))
    setScheduleView(next.mode)
    setEmployeeFilter(next.employee)
    setSearch(next.search)
    setReviewOnly(next.reviewOnly)
    setSiteFilter(next.site)
    setFindShift(next.opening)
    setGuardSelection({ key: guardKey(next.week, next.site, next.opening), view: next.guards })
  }
  useSchedulerViewRecovery(
    Boolean(handoffScope && !detachedGrid && requestedWeekKey === weekKey && scheduleQuery.isSuccess
      && scheduleQuery.data?.week_starts_on === weekKey && builderOptionsQuery.isSuccess),
    gridView, restoreGridView,
    next => (next.employee === 'all' || employeeFilterOptions.some(employee => employee.id === next.employee))
      && (next.site === 'all' || rows.some(row => row.id === next.site) || availableSites.some(site => site.id === next.site))
      && (!next.opening || rows.some(row => row.id === next.site && row.shifts.some(shift =>
        shift.id === next.opening && operationalOpenSlots(shift) > 0 && shiftOperationalDate(shift) >= currentOperationalDateKey))),
  )
  const beginViewHandoff = useSchedulerViewHandoff(
    handoffScope, detachedGrid ? searchParams.get('view') : null,
    gridView, restoreGridView,
    workspace.editor.state === 'editing',
    workspace.returnToHost,
    workspace.editor.resume,
  )
  const weeklyRoster = useSchedulerRoster({
    ownerId: rosterScope, weekKey, siteId: null, enabled: selectionReady && isSchedulerHome && maySeeCoverage && !!scheduleQuery.data,
  })
  const weeklyTeam = weeklyRoster.data?.employees ?? []
  const hoursByEmployee = new Map(weeklyTeam.map(row => [row.employeeId, row]))
  const weeklyIssues = (weeklyRoster.data?.review ?? []).map(item => ({
    ...item,
    category: item.blockers.length ? 'Blocked' : item.warnings.length && item.warnings.every(note =>
      note === 'Documented scheduled overtime approval.' || note === 'Documented armed credential override.'
      || note === 'Documented availability override.') ? 'Documented only' : 'Check',
  }))
  const blockedAssignments = weeklyIssues.filter(item => item.category === 'Blocked').length
  const checkAssignments = weeklyIssues.filter(item => item.category === 'Check').length
  function staffingCandidateNameById(id: string) {
    return employeeFilterOptions.find(item => item.id === id)?.name ?? 'Review assignment'
  }
  const weeklyOvertime = weeklyTeam.filter(row => row.overtimeMinutes > 0).sort((a, b) => b.overtimeMinutes - a.overtimeMinutes)
  const weeklyNear = weeklyTeam.filter(row => row.currentMinutes >= 2160 && !row.overtimeMinutes)
  const employeeHoursLabel = (employeeId: string) => {
    const item = hoursByEmployee.get(employeeId)
    return item ? ' · ' + hourLabel(item.currentMinutes) + (item.overtimeMinutes ? ' · ' + hourLabel(item.overtimeMinutes) + ' OT' : item.currentMinutes === 2400 ? ' · at limit' : '') : ''
  }
  useEffect(() => {
    if (!isSchedulerHome || !scheduleQuery.dataUpdatedAt) return
    for (const key of ['scheduler-roster', 'scheduled-overtime-preview', 'scheduled-overtime-create-preview', 'scheduled-overtime-update-preview', 'concurrent-dispatch-overlap-preview']) {
      void queryClient.invalidateQueries({ queryKey: [key] })
    }
  }, [isSchedulerHome, queryClient, scheduleQuery.dataUpdatedAt])
  const selectedPlannerShift = useMemo(() => {
    if (!selectedPlannerShiftId) return null
    return scheduleQuery.data?.shifts.find((shift) => shift.id === selectedPlannerShiftId) ?? null
  }, [scheduleQuery.data?.shifts, selectedPlannerShiftId])
  const requestedConflict = canUseScheduler && selectionReady && searchParams.get('conflict')
  const conflictShift = requestedConflict && scheduleQuery.isSuccess && !scheduleQuery.isFetching
    && scheduleQuery.data?.week_starts_on === requestedWeekKey
    && scheduleQuery.data?.status === searchParams.get('state')
    && String(scheduleQuery.data?.revision) === searchParams.get('revision')
    ? scheduleQuery.data?.shifts.find(shift => shift.id === requestedConflict) : null
  const selectedSchedulerDay = useMemo(() => {
    if (!selectedSchedulerDayKey) return null
    return schedulerDayBuckets.find((bucket) => bucket.dayKey === selectedSchedulerDayKey) ?? null
  }, [schedulerDayBuckets, selectedSchedulerDayKey])
  useEffect(() => {
    const board = boardScrollRef.current
    if (!board) return

    const updateScrollWidth = () => {
      setBoardScrollWidth(board.scrollWidth)
      if (topScrollRef.current) topScrollRef.current.scrollLeft = board.scrollLeft
    }

    updateScrollWidth()
    const observer = new ResizeObserver(updateScrollWidth)
    observer.observe(board)
    Array.from(board.children).forEach((child) => observer.observe(child))

    return () => observer.disconnect()
  }, [
    scheduleQuery.data,
    scheduleView,
    visibleRows,
    visibleEmployeeRows,
  ])

  useEffect(() => {
    if (!selectedPlannerShiftId) return
    if (!scheduleQuery.data?.shifts.some((shift) => shift.id === selectedPlannerShiftId)) {
      setSelectedPlannerShiftId(null)
    }
  }, [scheduleQuery.data?.shifts, selectedPlannerShiftId])

  useEffect(() => {
    if (canEditScheduler) return
    // Across an account handoff retain only the selected ID, never the old
    // employee's form, confirmation or shift values.
    if (canManageSchedule && isSchedulerHome && !selectionReady && shiftEditor?.editableShift) {
      setRecheckShiftId(shiftEditor.editableShift.id)
    } else if (!canManageSchedule || !isSchedulerHome) {
      setRecheckShiftId(null)
    }
    setBuilderOpen(false)
    setPublishReview(null)
    setCancelDraftConfirmOpen(false)
    setCopyWeekOpen(false)
    setNotifyScheduleOpen(false)
    setResolvingShift(null)
    setRemovingShift(null)
    setShiftEditor(null)
    setSelectedSchedulerDayKey(null)
    setSelectedPlannerShiftId(null)
    setVacancyPatrolShiftId(null)
  }, [canEditScheduler, canManageSchedule, isSchedulerHome, selectionReady, shiftEditor])

  useEffect(() => {
    if (!recheckShiftId || !canEditScheduler || scheduleQuery.isPending || scheduleQuery.isFetching) return
    setRecheckShiftId(null)
    // An account switch may also reset the week. A late response for the
    // previous week must never reopen an editor in the new week's grid.
    const current = scheduleQuery.isSuccess && scheduleQuery.data?.week_starts_on === weekKey
      && scheduleQuery.data.shifts.find((shift) => shift.id === recheckShiftId)
    if (current && !shiftEditor) setShiftEditor({ originalShift: current, editableShift: current, status: 'ready' })
  }, [canEditScheduler, recheckShiftId, scheduleQuery.data, scheduleQuery.isFetching, scheduleQuery.isPending, scheduleQuery.isSuccess, shiftEditor, weekKey])

  useEffect(() => {
    if (employeeWeekOpen && (scheduleView !== 'employee' || employeeFilter === 'all')) {
      setEmployeeWeekOpen(false)
    }
  }, [employeeFilter, employeeWeekOpen, scheduleView])

  function updateOpenShiftForm(update: Partial<OpenShiftFormState>) {
    const planChanged = Object.keys(update).some(key => [
      'employeeId', 'mode', 'postId', 'eventSiteId', 'eventTimeZone', 'shiftDate', 'startTime', 'endTime',
      'dispatchMode', 'workType', 'headcount', 'armedHeadcount', 'assignmentRequirement',
      'repeatEnabled', 'repeatThroughDate', 'repeatWeekdays',
    ].includes(key))
    if (planChanged) setAcknowledgedPlan('')
    setBuilderMessage(null)
    setOpenShiftForm((current) => {
      const next = { ...current, ...update }
      if (planChanged) {
        next.overtimeOverrideNote = ''
        next.availabilityOverrideNote = ''
        next.credentialOverrideNote = ''
        next.credentialOverrideConfirmedKnown = false
        next.credentialOverrideConfirmedResponsibility = false
        next.explicitException = update.explicitException ?? false
        if ('employeeId' in update) next.selectionNotice = undefined
      }
      if (update.shiftDate && validViewDateKey(update.shiftDate) && update.shiftDate >= weekKey && update.shiftDate <= weekEndKey) {
        const selectedDay = dateKeyToLocalDate(update.shiftDate).getDay()
        next.repeatThroughDate = next.repeatThroughDate < update.shiftDate ? update.shiftDate : next.repeatThroughDate
        next.repeatWeekdays = current.repeatWeekdays.includes(selectedDay)
          ? current.repeatWeekdays
          : [selectedDay]
      }
      if (update.repeatEnabled === true && next.repeatWeekdays.length === 0) {
        next.repeatWeekdays = [dateKeyToLocalDate(next.shiftDate).getDay()]
      }
      if (update.repeatEnabled === false) {
        next.repeatThroughDate = next.shiftDate
        next.repeatWeekdays = [dateKeyToLocalDate(next.shiftDate).getDay()]
      }
      return next
    })
  }

  function openShiftFormForCurrentFocus(): OpenShiftFormState {
    const base = defaultOpenShiftForm(weekKey)
    if (!focusedEmployeeId || !selectedEmployeeWeekRow) return base
    return {
      ...base,
      employeeId: focusedEmployeeId,
      publishAnnouncement: false,
    }
  }

  function jumpToWeek(nextWeekStart: Date) {
    const normalizedWeekStart = startOfWeek(nextWeekStart, { weekStartsOn: 0 })
    const nextWeekKey = format(normalizedWeekStart, 'yyyy-MM-dd')
    setPublishReview(null)
    setOpenShiftForm(defaultOpenShiftForm(nextWeekKey))
    setOpenShiftEmployeeSearch('')
    setBuilderMessage(null)
    setBuilderOpen(false)
    setCopyWeekOpen(false)
    setNotifyScheduleOpen(false)
    setSelectedSchedulerDayKey(null)
    setVacancyPatrolShiftId(null)
    if (activeSelectionOwnerId) {
      saveViewDateSelection(activeSelectionOwnerId, selectionSurface, {
        range: employeeScheduleRange,
        weekStartsOn: nextWeekKey,
      })
      const nextParams = new URLSearchParams(searchParams)
      nextParams.set('week', nextWeekKey)
      if (nextParams.has('conflict')) {
        nextParams.delete('conflict')
        nextParams.delete('revision')
        nextParams.delete('state')
      }
      if (isSchedulerHome) nextParams.delete('range')
      else nextParams.set('range', employeeScheduleRange)
      setSearchParams(nextParams, { replace: true })
    }
  }

  function selectEmployeeScheduleRange(nextRange: EmployeeScheduleRange) {
    if (!activeSelectionOwnerId) return
    saveViewDateSelection(activeSelectionOwnerId, selectionSurface, {
      range: nextRange,
      weekStartsOn: weekKey,
    })
    const nextParams = new URLSearchParams(searchParams)
    nextParams.set('week', weekKey)
    nextParams.set('range', nextRange)
    setSearchParams(nextParams, { replace: true })
  }

  function handleCreateOpenShift(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setBuilderMessage(null)
    if (needsSelection || openTimingUnconfirmed || !openShiftCredentialOverrideReady || !dutyConfirmed || openRoster.blocksSelection(openShiftForm.employeeId) || openShiftOvertimePreviewPending
      || openShiftOvertimePreviewFailed || !openShiftOvertimeOverrideReady || missingCoverage || !previewDates.length) return
    createOpenShiftMutation.mutate()
  }

  function editShift(shift: ScheduleShift) {
    if (!canEditScheduler) return
    updateDraftShiftMutation.reset()
    setSelectedPlannerShiftId(null)
    setRosterChoice(null)
    setBuilderOpen(false)
    setResolvingShift(null)
    setBuilderMessage(null)
    setShiftEditor({
      editableShift: shift,
      originalShift: shift,
      status: 'ready',
    })
  }

  function openVacancyPatrolRecovery(shift: ScheduleShift) {
    if (!canInitiateVacancyPatrolRecovery || !vacancyPatrolRecoveryEligible(scheduleQuery.data?.status, shift, scheduleServerTimeQuery.data?.serverTime)) return
    setBuilderOpen(false)
    setBuilderMessage(null)
    setSelectedPlannerShiftId(null)
    setSelectedSchedulerDayKey(null)
    setVacancyPatrolShiftId(shift.id)
  }

  function findCoverageFor(shift: ScheduleShift) {
    if (!canEditScheduler || isHistoricalSchedulerWeek) return
    setScheduleView('site')
    setSiteFilter(shift.post?.site.id ?? shift.event?.site?.id ?? 'all')
    setFindShift(shift.id)
    setSearch('')
    setReviewOnly(false)
    setRosterChoice(null)
    setSelectedPlannerShiftId(shift.id)
  }

  function closeShiftEditor() {
    updateDraftShiftMutation.reset()
    setShiftEditor(null)
  }

  function assignPlannerEmployee(
    shift: ScheduleShift,
    employeeId: string,
    availabilityOverrideNote?: string | null,
    credentialOverrideNote?: string | null,
    overtimeOverrideNote?: string | null,
    dispatchOverlapAcknowledged?: boolean,
  ) {
    setBuilderMessage(null)
    addDraftShiftAssignmentMutation.reset()
    if (scheduleQuery.data?.status === 'draft') {
      addDraftShiftAssignmentMutation.mutate({
        shiftId: shift.id,
        employeeId,
        availabilityOverrideNote,
        credentialOverrideNote,
        overtimeOverrideNote,
        dispatchOverlapAcknowledged,
      })
      return
    }

    setBuilderMessage('Opening a working draft before adding this guard...')
    ensureDraftMutation.mutate(undefined, {
      onSuccess: ({ draft }) => {
        if (!draft) return
        const copiedShift = findMatchingDraftShift(draft, shift)
        if (!copiedShift) {
          setBuilderMessage('Draft opened, but the selected shift could not be matched. Select the shift again and retry.')
          return
        }
        addDraftShiftAssignmentMutation.mutate({
          shiftId: copiedShift.id,
          employeeId,
          availabilityOverrideNote,
          credentialOverrideNote,
          overtimeOverrideNote,
          dispatchOverlapAcknowledged,
        })
      },
    })
  }

  function removeShiftFromSchedule(shift: ScheduleShift, note: string | null) {
    setBuilderMessage(null)
    removeDraftShiftMutation.reset()
    if (scheduleQuery.data?.status === 'draft') {
      removeDraftShiftMutation.mutate({ shiftId: shift.id, note })
      return
    }

    setBuilderMessage('Opening a working draft before removing this shift...')
    ensureDraftMutation.mutate(undefined, {
      onSuccess: ({ draft }) => {
        if (!draft) return
        const copiedShift = findMatchingDraftShift(draft, shift)
        if (!copiedShift) {
          setBuilderMessage('Draft opened, but the selected shift could not be matched. Select the duplicate shift in the draft and remove it there.')
          return
        }
        removeDraftShiftMutation.mutate({ shiftId: copiedShift.id, note })
      },
    })
  }

  function syncBoardScrollFromTop() {
    if (!boardScrollRef.current || !topScrollRef.current) return
    boardScrollRef.current.scrollLeft = topScrollRef.current.scrollLeft
  }

  function syncTopScrollFromBoard() {
    if (!boardScrollRef.current || !topScrollRef.current) return
    topScrollRef.current.scrollLeft = boardScrollRef.current.scrollLeft
  }

  const showSchedulerLink = !isSchedulerHome && canAccessRoute('/scheduler', sessionQuery.data)
  const showConfirmationsLink = !isSchedulerHome && canManageSalaryShiftConfirmations
  const canExportCalendar = employeeOnlySchedule
    ? employeePersonalScheduleShifts.length > 0
    : scheduleQuery.data?.status === 'published'
  const addShiftButton = canEditScheduler ? (
    <button
      className="secondary-button"
      onClick={() => {
        setBuilderOpen(true)
        setOpenShiftEmployeeSearch('')
        setOpenShiftForm(openShiftFormForCurrentFocus())
        setBuilderMessage(null)
      }}
      type="button"
    >
      <Plus aria-hidden="true" size={18} />
      Add shift or event
    </button>
  ) : null

  return (
    <LeaveReviewContext.Provider value={leaveScope && activeSelectionOwnerId ? {
      viewerId: activeSelectionOwnerId, open: target => setReview({ scope: leaveScope, target }),
    } : null}>
    <div className={isSchedulerHome ? 'page page--schedule page--scheduler' : 'page page--schedule'}
      data-grid-focus={workspace.focused || undefined}>
      <section className="page-intro schedule-intro">
        <div>
          <p className="eyebrow">{employeeOnlySchedule ? 'My schedule' : 'Operations'}</p>
          <h1>{isSchedulerHome ? 'Scheduler' : 'Schedule'}</h1>
          <p className="page-summary">
            {isSchedulerHome
              ? 'Build the week from a focused planning board, make changes safely, and publish only when coverage is ready.'
              : employeeOnlySchedule
                ? 'See your assignments from the latest published schedule.'
                : 'Published coverage for sites, events, patrol, and dispatch. Draft changes appear only in Scheduler.'}
          </p>
        </div>
        {showSchedulerLink || showConfirmationsLink || canExportCalendar ? (
          <div className="schedule-intro__actions">
            {showSchedulerLink ? <Link className="primary-action" to="/scheduler"><Edit3 aria-hidden="true" size={19} />Open Scheduler</Link> : null}
            {showConfirmationsLink ? <Link className="secondary-button" to="/shift-confirmations"><CalendarCheck2 aria-hidden="true" size={19} />Salaried Shifts</Link> : null}
            {canExportCalendar ? <button
              className="secondary-button"
              onClick={() => {
                if (employeeOnlySchedule) {
                  downloadScheduleCalendar({ revision: scheduleQuery.data?.revision ?? 1, shifts: employeePersonalScheduleShifts, week_starts_on: weekKey }, { calendarName: 'My SygShift Schedule', filename: `my-sygshift-schedule-${weekKey}.ics` })
                  return
                }
                if (scheduleQuery.data) downloadScheduleCalendar(scheduleQuery.data, { calendarName: 'SygShift Team Schedule' })
              }}
              type="button"
            >
              <CalendarPlus aria-hidden="true" size={19} />
              Add to calendar
            </button> : null}
          </div>
        ) : null}
      </section>

      {requestedConflict && <section className="roster-picker" aria-label="Conflicting assignment">
        {scheduleQuery.isFetching ? <p role="status">Checking this schedule revision…</p> : conflictShift ? <>
          <strong>{shiftSiteLabel(conflictShift)} / {shiftPostLabel(conflictShift)} · {scheduleQuery.data?.status} revision {scheduleQuery.data?.revision}</strong>
          <span>{formatPersonalShiftRange(conflictShift.starts_at, conflictShift.ends_at, conflictShift.time_zone, conflictShift.time_zone)}</span>
          {canEditScheduler && !isHistoricalSchedulerWeek && <button className="secondary-button" type="button"
            onClick={() => { setScheduleView('site'); setRosterChoice(null); setSelectedPlannerShiftId(conflictShift.id) }}>Review assignment</button>}
        </> : <p role="alert">This shift or revision is no longer available. Recheck the roster before changing coverage.</p>}
      </section>}
      <StaffingAdvisories status={staffingNotices} />
      {canUseScheduler ? (
        <div className="scheduler-display-tools" role="group" aria-label="Scheduler display">
          <button ref={workspace.focusButton} className="secondary-button secondary-button--small" onClick={workspace.toggleFocus}
            aria-pressed={workspace.focused} type="button">
            <Maximize2 aria-hidden="true" size={17} />
            {workspace.focused ? 'Exit focus' : 'Focus mode'}
          </button>
          {detachedGrid && workspace.focused && <span className="scheduler-muted">Exit focus to return to the original scheduler if it’s still open.</span>}
          {!detachedGrid ? (
            <button className="secondary-button secondary-button--small" type="button"
              disabled={!selectionReady || workspace.pending || (mayEditGrid && workspace.editor.state !== 'editing')}
              onClick={() => workspace.editor.popOut(weekKey, beginViewHandoff)}>
              Pop out grid
            </button>
          ) : null}
          {!workspace.focused ? (
            <>
              <button className="secondary-button secondary-button--small" type="button"
                aria-expanded={workspace.planner} onClick={() => workspace.togglePanel('planner')}>
                {workspace.planner ? 'Hide' : 'Show'} six-week planner
              </button>
              {canViewTeamSchedule ? (
                <button className="secondary-button secondary-button--small" type="button"
                  aria-expanded={workspace.summary} onClick={() => workspace.togglePanel('summary')}>
                  {workspace.summary ? 'Hide' : 'Show'} summary
                </button>
              ) : null}
            </>
          ) : (
            <strong>
              {scheduleQuery.data
                ? scheduleQuery.data.status === 'draft' ? 'Working draft · Not published' : `Published · Revision ${scheduleQuery.data.revision}`
                : 'Scheduler'}
            </strong>
          )}
          {workspace.focused && !isHistoricalSchedulerWeek ? addShiftButton : null}
          {workspace.editor.handoffWarning ? <span role="alert">{workspace.editor.handoffWarning}</span> : null}
          {selectionReady && mayEditGrid && workspace.editor.state !== 'editing' ? (
            <>
              <span role="status">
                {workspace.editor.state === 'checking' ? 'Checking for other editors and refreshing the week…'
                  : workspace.editor.state === 'paused' ? 'Read-only while the grid is open. Editing resumes when it closes. If the pop-out was blocked, resume here.'
                  : workspace.editor.state === 'busy' ? 'Read-only. Finish editing and close the other Scheduler window first.'
                  : workspace.editor.state === 'failed' ? 'Read-only. Could not verify the latest schedule or editing window.'
                  : 'Read-only. This browser only supports editing in the original window.'}
              </span>
              {workspace.editor.state !== 'checking' && workspace.editor.state !== 'unavailable' ? (
                <button className="secondary-button secondary-button--small" type="button"
                  onClick={workspace.editor.resume}>Resume editing here</button>
              ) : null}
            </>
          ) : null}
        </div>
      ) : null}

      {isSupabaseConfigured && isSchedulerHome && selectionReady && sessionQuery.isSuccess
        && sessionQuery.data?.employeeId && canCheckSchedulePublication(sessionQuery.data.permissions) ? (
        <SchedulePublicationWarning key={sessionQuery.data.employeeId} employeeId={sessionQuery.data.employeeId}
          refreshedAt={scheduleQuery.dataUpdatedAt} />
      ) : null}

      {builderMessage ? (
        <p className={builderMessage.toLowerCase().includes('could not') ? 'form-feedback form-feedback--error' : 'form-feedback form-feedback--success'} role="status">
          {builderMessage}
        </p>
      ) : null}

      {canEditScheduler && selectionReady && publishReview && publishReview.week === weekKey
        && publishReview.ownerId === activeSelectionOwnerId ? (
        <SchedulePublicationReview
          scope={publishReview}
          busy={publishEmployeeScheduleMutation.isPending || publishDraftMutation.isPending}
          error={publishEmployeeScheduleMutation.error ?? publishDraftMutation.error}
          onClose={() => setPublishReview(null)}
          onPublish={(token) => {
            const { scheduleId, employeeId, employeeName } = publishReview
            if (employeeId !== null) {
              publishEmployeeScheduleMutation.mutate({ scheduleId, employeeId, employeeName: employeeName!, token })
            } else {
              publishDraftMutation.mutate({ scheduleId, token })
            }
          }}
        />
      ) : null}

      {canEditScheduler && cancelDraftConfirmOpen && scheduleQuery.data?.status === 'draft' ? (
        <ModalDialog
          busy={cancelDraftMutation.isPending}
          busyLabel="Discarding schedule draft..."
          description={`This will discard the unpublished changes for ${format(weekStart, 'MM/dd/yyyy')} - ${format(weekEnd, 'MM/dd/yyyy')}.`}
          onClose={() => setCancelDraftConfirmOpen(false)}
          title="Cancel this schedule draft?"
        >
          <div className="confirmation-summary">
            <strong>This does not delete the live schedule.</strong>
            <span>The draft will be archived and the week will return to the latest published revision.</span>
            <span>Any unpublished draft edits, assignments, one-time events, or open-shift changes in this draft will not go live.</span>
          </div>
          {cancelDraftMutation.isError ? (
            <p className="form-feedback form-feedback--error" role="alert">{cancelDraftMutation.error.message}</p>
          ) : null}
          <div className="modal-actions">
            <button className="secondary-button" onClick={() => setCancelDraftConfirmOpen(false)} type="button">
              Keep working
            </button>
            <button
              className="primary-action danger-primary"
              disabled={cancelDraftMutation.isPending}
              onClick={() => cancelDraftMutation.mutate()}
              type="button"
            >
              {cancelDraftMutation.isPending ? 'Canceling draft...' : 'Discard draft'}
            </button>
          </div>
        </ModalDialog>
      ) : null}

      {canEditScheduler && copyWeekOpen && scheduleQuery.data ? (
        <CopyWeekDialog
          errorMessage={copyWeekError}
          isCopying={copyWeekMutation.isPending}
          onClose={() => {
            if (!copyWeekMutation.isPending) {
              clearCopyWeekError()
              setCopyWeekOpen(false)
            }
          }}
          onCopy={(input) => {
            setCopyWeekError(null)
            copyWeekMutation.mutate(input)
          }}
          onResetError={clearCopyWeekError}
          schedule={scheduleQuery.data}
          weekEnd={weekEnd}
          weekStart={weekStart}
        />
      ) : null}

      {canEditScheduler && notifyScheduleOpen && scheduleQuery.data ? (
        <ScheduleNotificationDialog
          isSending={notifyScheduleMutation.isPending}
          onClose={() => {
            if (!notifyScheduleMutation.isPending) setNotifyScheduleOpen(false)
          }}
          onSend={(scheduleId) => notifyScheduleMutation.mutate({ scheduleId })}
          schedule={scheduleQuery.data}
        />
      ) : null}

      {canUseScheduler && !workspace.focused ? (
        <section className={scheduleQuery.data?.status === 'draft' ? 'scheduler-workspace scheduler-workspace--draft' : 'scheduler-workspace'} aria-label="Scheduler workspace">
          <div className="scheduler-workspace__hero">
            <div>
              <p className="eyebrow">Planning command center</p>
              <h2>
                {scheduleQuery.data?.status === 'draft'
                  ? 'Working draft is open'
                  : 'Plan the next six weeks'}
              </h2>
              <p>
                {scheduleQuery.data?.status === 'draft'
                  ? 'Make changes one week at a time. Nothing goes live until you publish.'
                  : 'Choose a week, let SygShift surface the coverage needs, then add or adjust shifts before publishing.'}
              </p>
            </div>
            {canEditScheduler ? (
              <div className="scheduler-workspace__actions">
                {scheduleQuery.data?.status === 'draft' ? (
                  <>
                    {focusedEmployeeId && selectedEmployeeWeekRow ? (
                      <button
                        className="primary-action"
                        disabled={publishEmployeeScheduleMutation.isPending || publishDraftMutation.isPending}
                        onClick={() => reviewPublication({ id: focusedEmployeeId, name: selectedEmployeeWeekRow.name })}
                        type="button"
                      >
                        {publishEmployeeScheduleMutation.isPending ? 'Publishing employee...' : `Publish ${selectedEmployeeWeekRow.name} only`}
                      </button>
                    ) : null}
                    <button
                      className={focusedEmployeeId ? 'secondary-button' : 'primary-action'}
                      disabled={publishDraftMutation.isPending || publishEmployeeScheduleMutation.isPending}
                      onClick={() => reviewPublication(null)}
                      type="button"
                    >
                      {publishDraftMutation.isPending ? 'Publishing full week...' : 'Publish full week'}
                    </button>
                    <button
                      className="secondary-button"
                      disabled={cancelDraftMutation.isPending || publishDraftMutation.isPending || publishEmployeeScheduleMutation.isPending}
                      onClick={() => setCancelDraftConfirmOpen(true)}
                      type="button"
                    >
                      {cancelDraftMutation.isPending ? 'Canceling...' : 'Cancel draft'}
                    </button>
                  </>
                ) : (
                  <button
                    className="primary-action"
                    disabled={ensureDraftMutation.isPending}
                    onClick={() => ensureDraftMutation.mutate(undefined)}
                    type="button"
                  >
                    {ensureDraftMutation.isPending ? 'Opening draft...' : 'Start schedule work'}
                  </button>
                )}
                {addShiftButton}
                <button
                  className="secondary-button"
                  disabled={!scheduleQuery.data || copyWeekMutation.isPending}
                  onClick={() => {
                    clearCopyWeekError()
                    setCopyWeekOpen(true)
                  }}
                  type="button"
                >
                  <Copy aria-hidden="true" size={18} />
                  Copy week
                </button>
                {scheduleQuery.data?.status === 'published' ? (
                  <button
                    className="secondary-button"
                    disabled={notifyScheduleMutation.isPending}
                    onClick={() => {
                      notifyScheduleMutation.reset()
                      setNotifyScheduleOpen(true)
                    }}
                    type="button"
                  >
                    <BellRing aria-hidden="true" size={18} />
                    Notify employees
                  </button>
                ) : null}
              </div>
            ) : null}
          </div>

          {workspace.planner ? (
            <div className="scheduler-week-strip" aria-label="Six-week planning shortcuts">
              {planningWeeks.map((week) => (
                <button
                  className={week.key === weekKey ? 'scheduler-week-tile is-active' : 'scheduler-week-tile'}
                  key={week.key}
                  onClick={() => jumpToWeek(week.startsOn)}
                  type="button"
                >
                  <span>{week.label}</span>
                  <strong>{week.range}</strong>
                </button>
              ))}
            </div>
          ) : null}
          {workspace.planner && scheduleQuery.data?.status === 'draft' ? (
            <div className="draft-guidance-grid">
              <article>
                <span>1</span>
                <strong>Pick the week</strong>
                <p>Use the six-week strip to choose the week you want to build or clean up.</p>
              </article>
              <article>
                <span>2</span>
                <strong>Fix what matters</strong>
                <p>Open slots and review items are called out first so supervisors are not hunting through clutter.</p>
              </article>
              <article>
                <span>3</span>
                <strong>Publish safely</strong>
                <p>Publish the full week when the board is ready, or switch to one employee to publish only that person.</p>
              </article>
            </div>
          ) : null}
        </section>
      ) : null}

      {scheduleQuery.data?.status === 'draft' && canEditScheduler && !workspace.focused ? (
        <section className="panel scheduler-suggestions" aria-labelledby="scheduler-suggestions-title">
          <div className="panel-heading">
            <div>
              <p className="eyebrow">Suggested staffing</p>
              <h2 id="scheduler-suggestions-title">Open draft shifts · today onward</h2>
            </div>
            <span className={staffingWorkItems.length ? 'status-pill status-pill--attention' : 'status-pill'}>
              {scheduleSummary.remaining} open {scheduleSummary.remaining === 1 ? 'slot' : 'slots'} across {staffingWorkItems.length} {staffingWorkItems.length === 1 ? 'shift' : 'shifts'}
            </span>
          </div>
          {staffingWorkItems.length === 0 ? (
            <div className="scheduler-suggestion-empty">
              <Sparkles aria-hidden="true" size={24} />
              <p>No open draft slots need suggested staffing right now.</p>
            </div>
          ) : (
            <div className="scheduler-suggestion-list" id="scheduler-openings">
              {(showAllOpenings ? staffingWorkItems : staffingWorkItems.slice(0, 6)).map((item) => (
                <article className="scheduler-suggestion-item" key={item.shift.id}>
                  <div>
                    <div className="schedule-review-item__meta">
                      <span>{dateKeyDisplay(shiftOperationalDate(item.shift))}</span>
                      <span>{shiftTimeRange(item.shift)}</span>
                      {item.shift.requires_armed ? <span>Armed</span> : <span>Unarmed</span>}
                      <span>{item.openSlots} open</span>
                    </div>
                    <h3>{item.title}</h3>
                    <p>Find coverage to see suggested guards and projected hours.</p>
                  </div>
                  <div className="scheduler-suggestion-actions">
                    <button className="primary-action" disabled={addDraftShiftAssignmentMutation.isPending || ensureDraftMutation.isPending}
                      onClick={() => findCoverageFor(item.shift)} type="button">
                      Find coverage
                    </button>
                    <button className="secondary-button" onClick={() => editShift(item.shift)} type="button">
                      Edit manually
                    </button>
                  </div>
                </article>
              ))}
            </div>
          )}
          {staffingWorkItems.length > 6 ? (
            <button type="button" className="secondary-button" aria-controls="scheduler-openings"
              aria-expanded={showAllOpenings} onClick={() => setExpandedDraft(showAllOpenings ? null : scheduleQuery.data!.id)}>
              {showAllOpenings ? 'Show first 6 shifts' : `Show all ${staffingWorkItems.length} shifts`}
            </button>
          ) : null}
        </section>
      ) : null}

      {canEditScheduler && builderOpen ? (
        <ModalDialog
          busy={createOpenShiftMutation.isPending}
          busyLabel="Saving schedule draft..."
          className="modal-dialog--schedule-builder"
          description="Create a permanent site/post shift or a one-time event for the selected schedule week."
          onClose={() => setBuilderOpen(false)}
          title="Add a shift or event"
        >
        <section className="schedule-builder schedule-builder--modal" aria-labelledby="schedule-builder-heading">
          <div className="panel-heading">
            <div>
              <p className="eyebrow">Supervisor action</p>
              <h2 id="schedule-builder-heading">Add a shift or event</h2>
            </div>
            <span className="status-pill">Saves to the working schedule draft</span>
          </div>

          <form className="request-form schedule-builder__form" onSubmit={handleCreateOpenShift}>
            <div className="form-grid">
              <label>
                Shift type
                <select
                  data-dialog-autofocus
                  onChange={(event) => updateOpenShiftForm({
                    mode: event.target.value as OpenShiftFormState['mode'],
                    dispatchMode: 'primary_shift',
                    payrollCategory: 'regular',
                    employeeId: '',
                    credentialOverrideNote: '',
                    credentialOverrideConfirmedKnown: false,
                    credentialOverrideConfirmedResponsibility: false,
                  })}
                  value={openShiftForm.mode}
                >
                  <option value="post">Permanent site/post</option>
                  <option value="event">One-time event</option>
                </select>
              </label>

              <label className={openShiftForm.workType === 'training' ? 'training-time-option is-selected' : 'training-time-option'}>
                <input
                  checked={openShiftForm.workType === 'training'}
                  onChange={(event) => updateOpenShiftForm({ workType: event.target.checked ? 'training' : 'post' })}
                  type="checkbox"
                />
                <span>
                  <strong>Paid training time</strong>
                  <small>Check only for scheduled employee training. Leave unchecked for regular work.</small>
                </span>
              </label>

              {openShiftForm.mode === 'post' ? (
                <label>
                  Site and post
                  <select
                    disabled={builderOptionsQuery.isPending}
                    onChange={(event) => {
                      const post = builderOptionsQuery.data?.posts.find((item) => item.id === event.target.value)
                      const total = Math.max(Number.parseInt(openShiftForm.headcount, 10) || 1, 1)
                      updateOpenShiftForm({
                        postId: event.target.value,
                        dispatchMode: post?.site.supports_dispatch_phone_duty ? openShiftForm.dispatchMode : 'primary_shift',
                        payrollCategory: post?.site.supports_ep_truep_payroll ? openShiftForm.payrollCategory : 'regular',
                        armedHeadcount: post?.requires_armed ? String(total) : '0',
                        assignmentRequirement: post?.requires_armed ? 'armed' : 'unarmed',
                        credentialOverrideNote: '',
                        credentialOverrideConfirmedKnown: false,
                        credentialOverrideConfirmedResponsibility: false,
                      })
                    }}
                    required
                    value={openShiftForm.postId}
                  >
                    <option value="">Choose a site/post</option>
                    {builderOptionsQuery.data?.posts.map((post) => (
                      <option key={post.id} value={post.id}>
                        {post.site.code ? `${post.site.code} - ` : ''}{post.site.name} / {post.name}
                      </option>
                    ))}
                  </select>
                </label>
              ) : (
                <label>
                  Event name
                  <input
                    onChange={(event) => updateOpenShiftForm({ eventName: event.target.value })}
                    placeholder="Example: Concert coverage"
                    required
                    value={openShiftForm.eventName}
                  />
                </label>
              )}

              {openShiftForm.mode === 'event' ? (
                <>
                  <label>
                    Event location
                    <input
                      onChange={(event) => updateOpenShiftForm({ eventLocationName: event.target.value })}
                      placeholder="Venue, building, or address"
                      required={!openShiftForm.eventSiteId}
                      value={openShiftForm.eventLocationName}
                    />
                  </label>
                  <label>
                    Link to site, if applicable
                    <select
                      onChange={(event) => {
                        const site = availableSites.find((item) => item.id === event.target.value)
                        updateOpenShiftForm({
                          eventSiteId: event.target.value,
                          eventTimeZone: site?.time_zone ?? '',
                          payrollCategory: site?.supports_ep_truep_payroll ? openShiftForm.payrollCategory : 'regular',
                        })
                      }}
                      value={openShiftForm.eventSiteId}
                    >
                      <option value="">Standalone event</option>
                      {availableSites.map((site) => (
                        <option key={site.id} value={site.id}>{site.name}</option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Event time zone
                    <select
                      disabled={Boolean(selectedEventSite)}
                      onChange={(event) => updateOpenShiftForm({ eventTimeZone: event.target.value })}
                      required
                      value={selectedEventSite?.time_zone ?? openShiftForm.eventTimeZone}
                    >
                      <option value="">Choose the event time zone</option>
                      {continentalUsTimeZones.map((option) => (
                        <option key={option.value} value={option.value}>{option.label}</option>
                      ))}
                    </select>
                    <small>
                      {selectedEventSite
                        ? `Locked to ${selectedEventSite.name}'s time zone.`
                        : 'Required for a standalone event so the entered clock times are saved correctly.'}
                    </small>
                  </label>
                </>
              ) : null}

              {selectedSiteSupportsPayrollCategories ? (
                <PayrollCategorySelector
                  name="newShiftPayrollCategory"
                  onChange={(payrollCategory) => updateOpenShiftForm({ payrollCategory })}
                  value={openShiftForm.payrollCategory}
                />
              ) : null}

              {openShiftForm.mode === 'post' && selectedPost?.site.supports_dispatch_phone_duty ? (
                <fieldset className="schedule-builder-dispatch-mode">
                  <legend>Dispatch timekeeping</legend>
                  <label className={openShiftForm.dispatchMode === 'primary_shift' ? 'is-selected' : ''}>
                    <input
                      checked={openShiftForm.dispatchMode === 'primary_shift'}
                      name="dispatchMode"
                      onChange={() => updateOpenShiftForm({ dispatchMode: 'primary_shift' })}
                      type="radio"
                    />
                    <span>
                      <strong>Primary paid shift</strong>
                      <small>The employee clocks in. Scheduled hours, missed-punch monitoring, automatic clock-out, overtime, and payroll all apply.</small>
                    </span>
                  </label>
                  <label className={openShiftForm.dispatchMode === 'concurrent_duty' ? 'is-selected' : ''}>
                    <input
                      checked={openShiftForm.dispatchMode === 'concurrent_duty'}
                      name="dispatchMode"
                      onChange={() => updateOpenShiftForm({ dispatchMode: 'concurrent_duty' })}
                      type="radio"
                    />
                    <span>
                      <strong>Concurrent phone duty</strong>
                      <small>Use only when the employee is already working another Site/Post shift. This does not create duplicate paid hours.</small>
                    </span>
                  </label>
                </fieldset>
              ) : null}

              <label>
                Date
                <input
                  max={weekEndKey}
                  min={weekKey}
                  onChange={(event) => updateOpenShiftForm({
                    shiftDate: event.target.value,
                  })}
                  required
                  type="date"
                  value={openShiftForm.shiftDate}
                />
              </label>
              <label>
                Start time
                <input
                  onChange={(event) => updateOpenShiftForm({ startTime: event.target.value })}
                  required
                  type="time"
                  value={openShiftForm.startTime}
                />
              </label>
              <label>
                End time
                <input
                  onChange={(event) => updateOpenShiftForm({ endTime: event.target.value })}
                  required
                  type="time"
                  value={openShiftForm.endTime}
                />
              </label>
              <label>
                Total guards needed
                <input
                  min="1"
                  max="50"
                  onChange={(event) => {
                    const total = Math.max(Number.parseInt(event.target.value, 10) || 1, 1)
                    const armed = Math.min(Number.parseInt(openShiftForm.armedHeadcount, 10) || 0, total)
                    updateOpenShiftForm({ headcount: event.target.value, armedHeadcount: String(armed) })
                  }}
                  required
                  type="number"
                  value={openShiftForm.headcount}
                />
              </label>
              <label>
                Armed positions
                <input
                  min="0"
                  max={openShiftHeadcount}
                  onChange={(event) => updateOpenShiftForm({
                    armedHeadcount: event.target.value,
                    assignmentRequirement: Number.parseInt(event.target.value, 10) >= openShiftHeadcount ? 'armed' : 'unarmed',
                    credentialOverrideNote: '',
                    credentialOverrideConfirmedKnown: false,
                    credentialOverrideConfirmedResponsibility: false,
                  })}
                  required
                  type="number"
                  value={openShiftForm.armedHeadcount}
                />
              </label>
              <label>
                Assign now <small>Optional</small>
                <span className="scheduler-employee-search scheduler-employee-search--inline">
                  <Search aria-hidden="true" size={17} />
                  <input
                    onChange={(event) => setOpenShiftEmployeeSearch(event.target.value)}
                    placeholder="Search guards"
                    type="search"
                    value={openShiftEmployeeSearch}
                  />
                </span>
                <select
                  disabled={builderOptionsQuery.isPending}
                  onChange={(event) => updateOpenShiftForm({
                    employeeId: event.target.value,
                    explicitException: openRoster.showAll && openRoster.byId.get(event.target.value)?.qualified === false,
                    publishAnnouncement: event.target.value ? false : openShiftForm.publishAnnouncement,
                    credentialOverrideNote: '',
                    credentialOverrideConfirmedKnown: false,
                    credentialOverrideConfirmedResponsibility: false,
                    overtimeOverrideNote: '',
                  })}
                  value={openShiftForm.employeeId}
                >
                  <option value="">{needsSelection ? 'Choose an employee' : 'Leave open for requests'}</option>
                  <RosterOptions roster={openRoster} employees={visibleOpenShiftEmployees} selectedId={openShiftForm.employeeId} label={builderEmployeeOptionLabel} />
                </select>
                {visibleOpenShiftEmployees.length === 0 ? (
                  <small>No active employees match that search.</small>
                ) : null}
              </label>
              {openShiftForm.selectionNotice && (
                <div className="roster-line" role="alert">
                  <span className="scheduler-save-error">Selection cleared. {openShiftForm.selectionNotice}</span>
                  <button className="secondary-button secondary-button--small" type="button"
                    onClick={() => updateOpenShiftForm({ employeeId: '' })}>Leave open for requests</button>
                </div>
              )}
              {!openShiftDateKeys.length && <p className="form-note" role="status">Choose a date and any repeat days within the selected week.</p>}
              <RosterStatus roster={openRoster} selectedId={openShiftForm.employeeId} employees={visibleOpenShiftEmployees}
                saving={createOpenShiftMutation.isPending} leaveTarget={employee => {
                  const zone = openShiftHeadcount === 1 ? employee.time_zone : openShiftSiteTimeZone
                  if (!zone) return null
                  try {
                    return { employee, siteId: openRoster.data?.siteId,
                      windows: inspectScheduleWallClockRangesForDates(openShiftDateKeys,
                        openShiftForm.startTime, openShiftForm.endTime, zone) }
                  } catch { return null }
                }} />
              {openShiftForm.employeeId && openShiftArmedHeadcount > 0 && openShiftUnarmedHeadcount > 0 ? (
                <label>
                  Initial guard position
                  <select
                    onChange={(event) => updateOpenShiftForm({
                      assignmentRequirement: event.target.value as OpenShiftFormState['assignmentRequirement'],
                      credentialOverrideNote: '',
                      credentialOverrideConfirmedKnown: false,
                      credentialOverrideConfirmedResponsibility: false,
                    })}
                    value={openShiftForm.assignmentRequirement}
                  >
                    <option value="unarmed">Unarmed position</option>
                    <option value="armed">Armed position</option>
                  </select>
                </label>
              ) : null}
            </div>

            {openShiftTimeBasisZone ? (
              <ScheduleTimeBasisPanel
                basisLabel={scheduleTimeBasisLabel(openShiftTimeBasisSource, openShiftTimeBasisZone)}
                description={openShiftTimeBasisDescription}
                endsAt={openShiftTimePreview.range?.endsAt}
                previewError={openShiftTimePreview.error}
                previewRows={openShiftTimePreviewRows}
                repeatedTimes={openShiftTimePreview.ranges.flatMap((range) => range.repeatedTimes)}
                repeatedTimeConfirmation={openRepeatedTimeKey ? {
                  checked: confirmedOpenRepeatedTimeKey === openRepeatedTimeKey,
                  onChange: (checked) => {
                    setConfirmedOpenRepeatedTimeKey(checked ? openRepeatedTimeKey : null)
                    setBuilderMessage(null)
                  },
                } : undefined}
                startsAt={openShiftTimePreview.range?.startsAt}
              />
            ) : (
              <p className="form-note">Choose a site/post or event location to confirm the shift time basis before saving.</p>
            )}

            {differentZones && <label className="schedule-workflow-confirmation check-field">
              <input type="checkbox" required checked={confirmedOpenZone === openTimeSnapshot}
                onChange={event => setConfirmedOpenZone(event.target.checked ? openTimeSnapshot : null)} />
              <span><strong>Different time zones.</strong> {useEmployeeLocalTime
                ? 'Assigning one employee switches these fields from site time to employee time.'
                : 'Multi-person coverage uses site time, not employee time.'}
                {' '}Confirm the times above in {useEmployeeLocalTime ? 'employee' : 'site'} time ({openShiftTimeBasisZone}).</span>
            </label>}
            {createRisk.warning && <div role="alert" className="schedule-workflow-confirmation">
              <strong>{createRisk.warning}</strong>
              {!createRisk.blocked && <label className="check-field"><input required type="checkbox" checked={!createRiskPending}
                onChange={event => setCreateRiskApproval(event.target.checked ? createRiskKey : '')} />I verified the start dates and durations.</label>}
            </div>}
            {openOvernight && <label className="schedule-workflow-confirmation check-field">
              <input type="checkbox" required checked={confirmedOpenOvernight === openTimeSnapshot}
                onChange={event => setConfirmedOpenOvernight(event.target.checked ? openTimeSnapshot : null)} />
              <span><strong>Confirm overnight shift:</strong> the end time is on the next day for each selected date.</span>
            </label>}
            <section className="schedule-builder-coverage-mix" aria-label="Coverage qualification mix">
              <div>
                <span>Coverage plan</span>
                <strong>{openShiftHeadcount} total position{openShiftHeadcount === 1 ? '' : 's'}</strong>
              </div>
              <div className="schedule-builder-coverage-mix__counts">
                <span>{openShiftArmedHeadcount} armed</span>
                <span>{openShiftUnarmedHeadcount} unarmed</span>
              </div>
              <p>Armed and unarmed positions are tracked separately so each position keeps the correct qualification and staffing count.</p>
            </section>

            <section className="schedule-builder-repeat" aria-label="Multiple-day shift creation">
              <label className="check-field">
                <input
                  checked={openShiftForm.repeatEnabled}
                  onChange={(event) => updateOpenShiftForm({ repeatEnabled: event.target.checked })}
                  type="checkbox"
                />
                Add this same shift to multiple days this week
              </label>
              {openShiftForm.repeatEnabled ? (
                <div className="schedule-builder-repeat__body">
                  <label>
                    Through date
                    <input
                      max={weekEndKey}
                      min={openShiftForm.shiftDate}
                      onChange={(event) => updateOpenShiftForm({ repeatThroughDate: event.target.value })}
                      required
                      type="date"
                      value={openShiftForm.repeatThroughDate}
                    />
                  </label>
                  <fieldset>
                    <legend>Days to create</legend>
                    <div className="schedule-builder-repeat__days">
                      {weekdayOptions.map((option) => {
                        const checked = openShiftForm.repeatWeekdays.includes(option.value)
                        return (
                          <label className={checked ? 'weekday-toggle is-selected' : 'weekday-toggle'} key={option.value}>
                            <input
                              checked={checked}
                              disabled={checked && openShiftForm.repeatWeekdays.length === 1}
                              onChange={(event) => {
                                const nextWeekdays = event.target.checked
                                  ? [...new Set([...openShiftForm.repeatWeekdays, option.value])].sort()
                                  : openShiftForm.repeatWeekdays.filter((weekday) => weekday !== option.value)
                                updateOpenShiftForm({ repeatWeekdays: nextWeekdays })
                              }}
                              type="checkbox"
                            />
                            <span>{option.shortLabel}</span>
                          </label>
                        )
                      })}
                    </div>
                  </fieldset>
                  <p className="form-note">
                    {previewDates.length
                      ? `This will create ${previewDates.length} shift${previewDates.length === 1 ? '' : 's'}: ${previewDates.map(dateKeyDisplay).join(', ')}.`
                      : 'No new shifts to create.'}
                  </p>
                </div>
              ) : null}
              {skippedPreviewDates.length > 0 && (
                <p className="form-note">
                  Skipping {skippedPreviewDates.length} already assigned date{skippedPreviewDates.length === 1 ? '' : 's'}: {skippedPreviewDates.map(dateKeyDisplay).join(', ')}.
                </p>
              )}
            </section>

            {openShiftAvailabilityConflict ? (
              <div className="availability-override-card">
                <AlertCircle aria-hidden="true" size={18} />
                <div>
                  <strong>Availability override required</strong>
                  <p>{availabilityConflictText(openShiftAvailabilityConflict)}</p>
                  <label>
                    Override reason
                    <textarea
                      maxLength={2000}
                      onChange={(event) => updateOpenShiftForm({ availabilityOverrideNote: event.target.value })}
                      placeholder="Example: Employee confirmed this date is available."
                      required
                      rows={2}
                      value={openShiftForm.availabilityOverrideNote}
                    />
                  </label>
                </div>
              </div>
            ) : null}
            {openShiftCredentialOverrideRequired && openShiftEmployee ? (
              <ArmedCredentialOverrideCard
                confirmedKnown={openShiftForm.credentialOverrideConfirmedKnown}
                confirmedResponsibility={openShiftForm.credentialOverrideConfirmedResponsibility}
                employeeName={builderEmployeeName(openShiftEmployee)}
                note={openShiftForm.credentialOverrideNote}
                onConfirmedKnownChange={(value) => updateOpenShiftForm({ credentialOverrideConfirmedKnown: value })}
                onConfirmedResponsibilityChange={(value) => updateOpenShiftForm({ credentialOverrideConfirmedResponsibility: value })}
                onNoteChange={(value) => updateOpenShiftForm({ credentialOverrideNote: value })}
              />
            ) : null}

            {dutyPlan && (
              <label className="check-field">
                <input checked={dutyConfirmed} type="checkbox" required
                  onChange={e => setAcknowledgedPlan(e.target.checked ? dutyPlan : '')} />
                I acknowledge the overlapping Dispatch phone duty for this plan. It does not add a second paid shift.
              </label>
            )}
            {openShiftForm.employeeId && <ShiftHours query={openShiftOvertimePreviewQuery}
              missing={missingCoverage ? 'Choose the post or event, date and valid times to check hours.' :
                !previewDates.length ? 'No dates left to assign. Choose a different time or employee.' : null} />}
            {openShiftOvertimePreviewQuery.data?.requiresOverride && openShiftEmployee ? (
              <div className="availability-override-card availability-override-card--overtime">
                <AlertCircle aria-hidden="true" size={18} />
                <div>
                  <strong>Scheduled overtime approval required</strong>
                  <p>{builderEmployeeName(openShiftEmployee)}</p>
                  <p>Enter the reason for adding overtime to this schedule.</p>
                  {openShiftOvertimePreviewQuery.data.countedShifts.length ? (
                    <details className="overtime-counted-shifts">
                      <summary>View the {openShiftOvertimePreviewQuery.data.countedShifts.length} existing shift{openShiftOvertimePreviewQuery.data.countedShifts.length === 1 ? '' : 's'} counted for the week of {openShiftOvertimePreviewQuery.data.weekStartsOn}</summary>
                      <div>
                        {openShiftOvertimePreviewQuery.data.countedShifts.map((shift) => (
                          <span key={shift.shiftId}>
                            <strong>{shift.location}</strong>
                            <small>{overtimeCountedShiftLabel(shift)}</small>
                          </span>
                        ))}
                      </div>
                    </details>
                  ) : null}
                  <label>
                    Approval note
                    <textarea
                      maxLength={2000}
                      onChange={(event) => updateOpenShiftForm({ overtimeOverrideNote: event.target.value })}
                      placeholder="Example: Matt approved the scheduled overtime for patrol coverage."
                      required
                      rows={2}
                      value={openShiftForm.overtimeOverrideNote}
                    />
                  </label>
                </div>
              </div>
            ) : null}

            <label className="field-stack">
              Notes for supervisors
              <textarea
                onChange={(event) => updateOpenShiftForm({ notes: event.target.value })}
                placeholder="Anything important about coverage, parking, uniform, or arrival instructions."
                value={openShiftForm.notes}
              />
            </label>

            <div className="schedule-builder__checks">
              <label className="check-field">
                <input
                  checked={openShiftForm.isOvertime}
                  onChange={(event) => updateOpenShiftForm({ isOvertime: event.target.checked })}
                  type="checkbox"
                />
                Mark this as overtime (schedule label only)
              </label>
              <label className="check-field">
                <input
                  checked={!openShiftForm.employeeId && openShiftForm.publishAnnouncement}
                  disabled={Boolean(openShiftForm.employeeId)}
                  onChange={(event) => updateOpenShiftForm({ publishAnnouncement: event.target.checked })}
                  type="checkbox"
                />
                Announce this opening to guards when the schedule is published
              </label>
            </div>

            {builderMessage ? (
              <p className={createOpenShiftMutation.isError ? 'form-feedback form-feedback--error' : 'form-feedback form-feedback--success'} role="status">
                {builderMessage}
              </p>
            ) : null}

            <div className="modal-actions">
              <button className="secondary-button" onClick={() => setBuilderOpen(false)} type="button">
                Close
              </button>
              <button
                className="primary-action"
                disabled={createOpenShiftMutation.isPending || builderOptionsQuery.isPending || needsSelection || missingCoverage || openRepeatedTimeNeedsConfirmation || openTimingUnconfirmed || !dutyConfirmed || openRoster.blocksSelection(openShiftForm.employeeId) || openShiftOvertimePreviewPending || openShiftOvertimePreviewFailed || previewDates.length === 0 || Boolean(openShiftAvailabilityConflict && !openShiftForm.availabilityOverrideNote.trim()) || !openShiftCredentialOverrideReady || !openShiftOvertimeOverrideReady}
                type="submit"
              >
                {createOpenShiftMutation.isPending
                  ? 'Saving draft...'
                  : !previewDates.length
                    ? 'No shifts to save'
                    : openShiftForm.employeeId
                      ? `Save ${previewDates.length === 1 ? 'draft shift' : `${previewDates.length} draft shifts`}`
                      : `Save ${previewDates.length === 1 ? 'open draft shift' : `${previewDates.length} open draft shifts`}`}
              </button>
            </div>
          </form>
        </section>
        </ModalDialog>
      ) : null}

      {canEditScheduler && resolvingShift ? (
        <ReviewResolutionDialog
          employees={builderOptionsQuery.data?.employees ?? []}
          mutation={resolveReviewMutation}
          onClose={() => setResolvingShift(null)}
          shift={resolvingShift}
        />
      ) : null}

      {canInitiateVacancyPatrolRecovery && vacancyPatrolShiftId ? (
        <VacancyPatrolRecoveryDialog
          onClose={() => setVacancyPatrolShiftId(null)}
          onCreated={(receipt) => setBuilderMessage(`${receipt.requestNumber} was sent to Patrol for review. The published shift remains open until coverage is resolved.`)}
          shiftId={vacancyPatrolShiftId}
        />
      ) : null}

      {canEditScheduler && shiftEditor?.status === 'ready' && shiftEditor.editableShift ? (
        <EditShiftDialog
          draftServerTime={draftServerTime}
          ownerId={rosterScope} weekKey={weekKey}
          availabilityRecords={availabilityQuery.data?.availability ?? []}
          employees={builderOptionsQuery.data?.employees ?? []}
          focusEmployeeId={focusedEmployeeId}
          key={[
            activeSelectionOwnerId,
            shiftEditor.editableShift.id,
            shiftEditor.editableShift.starts_at,
            shiftEditor.editableShift.ends_at,
            shiftEditor.editableShift.headcount_required,
            shiftEditor.editableShift.is_open,
            shiftEditor.editableShift.is_overtime,
            shiftEditor.editableShift.payrollCategory,
            shiftEditor.editableShift.notes ?? '',
            shiftEditor.editableShift.assignments.map((assignment) => `${assignment.employee.id}:${assignment.status}`).join(','),
          ].join('|')}
          mutation={updateDraftShiftMutation}
          onClose={closeShiftEditor}
          onRequestRemove={requestShiftRemoval}
          posts={builderOptionsQuery.data?.posts ?? []}
          shift={shiftEditor.editableShift}
        />
      ) : null}

      {canEditScheduler && removingShift ? (
        <RemoveShiftDialog
          isDraft={scheduleQuery.data?.status === 'draft'}
          isSaving={removeDraftShiftMutation.isPending || ensureDraftMutation.isPending}
          mutationError={removeDraftShiftMutation.isError ? removeDraftShiftMutation.error : null}
          onClose={() => {
            removeDraftShiftMutation.reset()
            setRemovingShift(null)
          }}
          onConfirm={(note) => removeShiftFromSchedule(removingShift, note)}
          shift={removingShift}
        />
      ) : null}

      {canEditScheduler && shiftEditor && shiftEditor.status !== 'ready' ? (
        <ModalDialog
          busy={shiftEditor.status === 'preparing' || ensureDraftMutation.isPending}
          busyLabel={shiftEditor.status === 'preparing' ? 'Preparing editable schedule block...' : 'Opening draft...'}
          description="SygShift prepares an editable draft before changing published schedule coverage."
          onClose={closeShiftEditor}
          title="Edit shift"
        >
          <section className="shift-editor-prep" aria-live="polite">
            <div className="confirmation-summary">
              <strong>{shiftEditor.originalShift.post?.site.name ?? shiftEditor.originalShift.event?.name ?? 'Selected shift'}</strong>
              <span>{shiftPostLabel(shiftEditor.originalShift)}</span>
              <span>{format(new Date(`${shiftOperationalDate(shiftEditor.originalShift)}T12:00:00`), 'EEEE, MM/dd/yyyy')} · {shiftTimeRange(shiftEditor.originalShift)}</span>
            </div>
            {shiftEditor.status === 'preparing' ? (
              <div className="shift-editor-prep__status">
                <Sparkles aria-hidden="true" size={24} />
                <div>
                  <strong>Preparing editable schedule block</strong>
                  <p>{shiftEditor.message ?? 'Opening a working draft now. This should only take a moment.'}</p>
                </div>
              </div>
            ) : (
              <p className="form-feedback form-feedback--error" role="alert">
                {shiftEditor.message ?? 'The shift editor could not be opened.'}
              </p>
            )}
            <div className="modal-actions">
              <button className="secondary-button" onClick={closeShiftEditor} type="button">
                Close
              </button>
              {shiftEditor.status === 'error' ? (
                <button className="primary-action" disabled={ensureDraftMutation.isPending} onClick={() => editShift(shiftEditor.originalShift)} type="button">
                  {ensureDraftMutation.isPending ? 'Retrying...' : 'Try again'}
                </button>
              ) : null}
            </div>
          </section>
        </ModalDialog>
      ) : null}

      {canEditScheduler && selectedSchedulerDay ? (
        <ModalDialog
          description="Choose the schedule block you want to work. Edits open safely in a draft before anything is published."
          onClose={() => setSelectedSchedulerDayKey(null)}
          title={`${format(selectedSchedulerDay.day, 'EEEE, MM/dd/yyyy')} schedule`}
        >
          <section className="scheduler-day-modal" aria-label="Day schedule actions">
            {selectedSchedulerDay.shifts.length ? (
              <div className="scheduler-day-modal__list">
                {selectedSchedulerDay.shifts.map((shift) => {
                  const openSlots = operationalOpenSlots(shift)
                  const source = parseImportedScheduleNote(shift.notes)
                  const vacancyRecovery = vacancyPatrolRecoveriesByShift.get(shift.id)
                  return (
                    <article className="scheduler-day-modal__shift" key={shift.id}>
                      <div>
                        <strong>{shiftTimeRange(shift)}</strong>
                        <ShiftTimeBasis shift={shift} siteZones={siteZones} />
                        <span>{shift.post?.site.name ?? shift.event?.location_name ?? shift.event?.site?.name ?? 'Location not set'}</span>
                        <small>{shiftPostLabel(shift)}</small>
                      </div>
                      <div className="scheduler-day-modal__meta">
                        {shift.assignments.length
                          ? shift.assignments.map((assignment) => <span key={assignment.id}>{assignmentName(assignment)}</span>)
                          : <span>No one assigned</span>}
                        <div>
                          {dispatchCoverageLabel(shift) ? <span className="shift-tag shift-tag--dispatch">{dispatchCoverageLabel(shift)}</span> : null}
                          {shift.requires_armed ? <span className="shift-tag shift-tag--armed">Armed</span> : <span className="shift-tag">Unarmed</span>}
                          {shift.coverage?.marker === 'call_off' ? <span className="shift-tag shift-tag--call-off">CALL OFF</span> : null}
                          {shift.coverage?.marker === 'coverage' ? <span className="shift-tag shift-tag--coverage">COVERAGE</span> : null}
                          {openSlots ? <span className="shift-tag shift-tag--open">{openSlots} open</span> : <span className="shift-tag shift-tag--covered">Covered</span>}
                          {source.reviewNeeded ? <span className="shift-tag shift-tag--review">Review</span> : null}
                          {vacancyRecovery ? <span className="shift-tag shift-tag--coverage">{vacancyPatrolStageLabel(vacancyRecovery.displayStage)}</span> : null}
                          {vacancyRecovery?.plannedHits ? <span className="shift-tag">Planned {vacancyRecovery.plannedHits} hit{vacancyRecovery.plannedHits === 1 ? '' : 's'}</span> : null}
                        </div>
                      </div>
                      {canInitiateVacancyPatrolRecovery && !isHistoricalSchedulerWeek && vacancyPatrolRecoveryEligible(scheduleQuery.data?.status, shift, scheduleServerTimeQuery.data?.serverTime) && !vacancyRecovery ? (
                        <button className="secondary-button secondary-button--small" onClick={() => openVacancyPatrolRecovery(shift)} type="button">
                          <Route aria-hidden="true" size={17} />Resolve vacancy
                        </button>
                      ) : null}
                      <button className="primary-action primary-action--small" onClick={() => {
                        setSelectedSchedulerDayKey(null)
                        editShift(shift)
                      }} type="button">
                        Edit shift
                      </button>
                    </article>
                  )
                })}
              </div>
            ) : (
              <div className="scheduler-day-modal__empty">
                <strong>No shifts are scheduled for this day.</strong>
                <span>Add a shift if coverage is needed.</span>
              </div>
            )}
            <div className="modal-actions">
              <button className="secondary-button" onClick={() => setSelectedSchedulerDayKey(null)} type="button">
                Close
              </button>
              <button className="secondary-button" onClick={() => {
                setSelectedSchedulerDayKey(null)
                setOpenShiftForm({
                  ...openShiftFormForCurrentFocus(),
                  shiftDate: selectedSchedulerDay.dayKey,
                  repeatWeekdays: [dateKeyToLocalDate(selectedSchedulerDay.dayKey).getDay()],
                })
                setOpenShiftEmployeeSearch('')
                setBuilderOpen(true)
              }} type="button">
                Add shift this day
              </button>
            </div>
          </section>
        </ModalDialog>
      ) : null}

      {canEditScheduler && employeeWeekOpen && selectedEmployeeWeekRow ? (
        <EmployeeWeekDialog
          canEditSchedule={canEditScheduler}
          siteZones={siteZones}
          employeeName={selectedEmployeeWeekRow.name}
          isDraft={scheduleQuery.data?.status === 'draft'}
          isSaving={updateDraftShiftMutation.isPending || ensureDraftMutation.isPending}
          onClose={() => setEmployeeWeekOpen(false)}
          onEdit={(shift) => {
            setEmployeeWeekOpen(false)
            editShift(shift)
          }}
          onOpenBuilder={(shiftDate) => {
            setEmployeeWeekOpen(false)
            setBuilderOpen(true)
            setOpenShiftEmployeeSearch('')
            setOpenShiftForm({
              ...openShiftFormForCurrentFocus(),
              ...(shiftDate ? { shiftDate } : {}),
            })
            setBuilderMessage(null)
          }}
          onResolve={(shift) => {
            setEmployeeWeekOpen(false)
            setBuilderOpen(false)
            setBuilderMessage(null)
            setResolvingShift(shift)
          }}
          row={selectedEmployeeWeekRow}
          weekEnd={weekEnd}
          weekStart={weekStart}
          workDays={days}
        />
      ) : null}

      {canEditScheduler && reviewItems.length > 0 && !workspace.focused ? (
        <section className="panel schedule-review-workbench" aria-labelledby="schedule-review-workbench-title">
          <div className="schedule-review-workbench__heading">
            <div>
              <p className="eyebrow">Supervisor cleanup</p>
              <h2 id="schedule-review-workbench-title">Review needed workbench</h2>
              <p>
                These shifts need an operations decision before the schedule can be trusted. Resolve each one
                after confirming the correct employee.
              </p>
            </div>
            <div className="schedule-review-workbench__metrics" aria-label="Review needed totals">
              <article>
                <span>Total</span>
                <strong>{reviewItems.length}</strong>
              </article>
              <article>
                <span>Armed</span>
                <strong>{armedReviewCount}</strong>
              </article>
              <article>
                <span>Unarmed</span>
                <strong>{reviewItems.length - armedReviewCount}</strong>
              </article>
            </div>
          </div>
          <div className="schedule-review-list" aria-label="Current week review-needed shifts">
            {reviewItems.slice(0, 12).map((item) => (
              <article className="schedule-review-item" key={item.shift.id}>
                <div>
                  <div className="schedule-review-item__meta">
                    <span>{shiftOperationalDate(item.shift)}</span>
                    <span>{shiftTimeRange(item.shift)}</span>
                    {item.shift.requires_armed ? <span>Armed</span> : <span>Unarmed</span>}
                  </div>
                  <h3>{item.row.name}</h3>
                  <p>
                    {item.source.assignee ? `Original assignee: ${item.source.assignee}` : 'Original assignee not named'}
                    {item.source.context ? ` · Schedule context: ${item.source.context}` : ''}
                  </p>
                </div>
                <button
                  className="primary-action"
                  onClick={() => {
                    setReviewOnly(true)
                    setBuilderOpen(false)
                    setBuilderMessage(null)
                    setResolvingShift(item.shift)
                  }}
                  type="button"
                >
                  Resolve
                </button>
              </article>
            ))}
          </div>
          {reviewItems.length > 12 ? (
            <p className="schedule-review-workbench__more">
              Showing the next 12 review items for this week. Use “Show review needed only” below to work through the full board.
            </p>
          ) : null}
        </section>
      ) : null}

      {scheduleQuery.data && canViewTeamSchedule && (!isSchedulerHome || workspace.summary) ? (
        <section className="schedule-admin-summary" aria-label={scheduleQuery.data.status === 'draft' ? 'Draft schedule summary' : 'Published schedule summary'}>
          <article><span>{scheduleQuery.data.status === 'draft' ? 'Draft shifts' : 'Published shifts'}</span><strong>{scheduleSummary.shifts}</strong><small>{scheduleQuery.data.status === 'draft' ? 'Not published' : `Revision ${scheduleQuery.data.revision}`}</small></article>
          <article><span>Assigned slots</span><strong>{scheduleSummary.assigned}</strong><small>{scheduleSummary.employees} employee{scheduleSummary.employees === 1 ? '' : 's'} on schedule</small></article>
          <article className={scheduleSummary.open ? 'import-metric--attention' : ''}>
            <span>{isSchedulerHome ? 'Open slots · full week' : 'Open slots'}</span><strong>{scheduleSummary.open}</strong>
            <small>{isSchedulerHome ? `${scheduleSummary.remaining} today onward · ${scheduleSummary.open - scheduleSummary.remaining} on earlier days` : 'Unfilled positions on the published schedule'}</small>
            {scheduleQuery.data.status === 'draft' ? <small>Draft changes are not live</small> : null}
          </article>
          <article className={scheduleSummary.review ? 'import-metric--attention' : ''}><span>Review needed</span><strong>{scheduleSummary.review}</strong><small>Schedule items needing supervisor cleanup</small></article>
        </section>
      ) : null}

      {canReviewOwnSchedule && !scheduleActions.isError && scheduleActions.data?.filter(item => employeeScheduleWeekKeys.includes(item.weekStartsOn)).map(item => (
        <section className="panel" key={item.id} aria-label="Schedule acknowledgment">
          <strong>Schedule acknowledgment needed · Revision {item.scheduleRevision}</strong>
          <p>Review your assignments for the week of {item.weekStartsOn.replace(/^(\d{4})-(\d{2})-(\d{2}).*$/, '$2/$3/$1')} before acknowledging.</p>
          <Link className="primary-action" to={item.status === 'viewed' ? '/actions?tab=in_progress' : '/actions'}>Review in Actions</Link>
        </section>
      ))}
      {canReviewOwnSchedule && scheduleActions.isError && <p role="alert">Schedule acknowledgments could not load. <Link to="/actions">Check Actions</Link></p>}
      {employeeOnlySchedule && personalScheduleToday && personalScheduleDateReady ? (
        <EmployeePersonalSchedulePanel
          days={employeeScheduleDays}
          errorMessage={employeeScheduleRangeQuery.error instanceof Error ? employeeScheduleRangeQuery.error.message : null}
          loading={employeeScheduleRangeQuery.isPending}
          onJumpToWeek={jumpToWeek}
          range={employeeScheduleRange}
          search={search}
          serverMillis={serverMillis}
          setRange={selectEmployeeScheduleRange}
          setSearch={setSearch}
          shifts={employeePersonalScheduleShifts}
          today={personalScheduleToday}
          timeZone={personalScheduleTimeZone}
          weekStart={weekStart}
        />
      ) : employeeOnlySchedule ? (
        <DataStatePanel
          icon={scheduleServerTimeQuery.isError ? ShieldAlert : CalendarDays}
          title={scheduleServerTimeQuery.isError ? 'Your schedule date could not be verified' : 'Setting your schedule date'}
          tone={scheduleServerTimeQuery.isError ? 'error' : 'empty'}
        >
          <p>{scheduleServerTimeQuery.isError
            ? 'SygShift could not confirm the current server time. Refresh and try again.'
            : 'Using SygShift server time and your profile time zone.'}</p>
        </DataStatePanel>
      ) : null}

      {isSchedulerHome ? (
        <section className="scheduler-planner" aria-labelledby="scheduler-planner-title">
          <div className="scheduler-planner__heading">
            <div>
              <p className="eyebrow">Week planner</p>
              <h2 id="scheduler-planner-title" aria-live="polite" aria-atomic="true">{visibleWeekLabel}</h2>
              <p>Work coverage by site and post, select a shift for a focused editing window, then assign, edit, or resolve review items safely.</p>
              <div className="scheduler-planner__week-nav" aria-label="Planner week controls">
                <button
                  aria-label="Previous week"
                  className="secondary-button secondary-button--small"
                  onClick={() => jumpToWeek(addWeeks(weekStart, -1))}
                  type="button"
                >
                  <ChevronLeft aria-hidden="true" size={17} />
                  Previous
                </button>
                <button
                  className="secondary-button secondary-button--small"
                  onClick={() => jumpToWeek(startOfWeek(today, { weekStartsOn: 0 }))}
                  type="button"
                >
                  This week
                </button>
                <button
                  aria-label="Next week"
                  className="secondary-button secondary-button--small"
                  onClick={() => jumpToWeek(addWeeks(weekStart, 1))}
                  type="button"
                >
                  Next
                  <ChevronRight aria-hidden="true" size={17} />
                </button>
              </div>
              {scheduleQuery.data ? (
                <div className="scheduler-focus-controls" aria-label="Scheduler focus controls">
                  <div className="segmented-control" aria-label="Work schedule by">
                    <button
                      className={scheduleView === 'site' ? 'is-active' : ''}
                      onClick={() => setScheduleView('site')}
                      type="button"
                    >
                      Site coverage
                    </button>
                    <button
                      className={scheduleView === 'employee' ? 'is-active' : ''}
                      onClick={() => setScheduleView('employee')}
                      type="button"
                    >
                      Employee schedule
                    </button>
                  </div>
                  {scheduleView === 'employee' ? (
                    <div className="scheduler-employee-tools">
                      <label className="scheduler-employee-filter">
                        <span>Employee</span>
                        <select
                          aria-label="Work on employee schedule"
                          onChange={(event) => setEmployeeFilter(event.target.value)}
                          value={employeeFilter}
                        >
                          <option value="all">All employees</option>
                          {employeeFilterOptions.map((employee) => (
                            <option key={employee.id} value={employee.id}>{employee.name}{employeeHoursLabel(employee.id)}</option>
                          ))}
                        </select>
                      </label>
                      <button
                        className="secondary-button scheduler-full-week-button"
                        disabled={!canEditScheduler || employeeFilter === 'all' || !selectedEmployeeWeekRow}
                        onClick={() => setEmployeeWeekOpen(true)}
                        title={employeeFilter === 'all' ? 'Choose one employee to open the full-week view' : 'Open full weekly schedule'}
                        type="button"
                      >
                        <Maximize2 aria-hidden="true" size={18} />
                        Open full week
                      </button>
                      {leaveScope && leaveEmployee && <ManageTimeOff target={{ employee: leaveEmployee, weekOnly: true,
                        windows: [{
                          startsAt: scheduleWallClockToInstant(weekKey, '00:00', 'America/Denver'),
                          endsAt: scheduleWallClockToInstant(format(addWeeks(weekStart, 1), 'yyyy-MM-dd'), '00:00', 'America/Denver'),
                        }] }} />}
                      {canEditScheduler && !isHistoricalSchedulerWeek && leaveEmployee && leaveEmployee.id !== activeSelectionOwnerId
                        && staffingNotices.rows && sessionHasAnyPermission(sessionQuery.data, ['requests.manage','scheduler.manage','schedule.manage'])
                        && <StaffingEditor key={rosterScope + ':' + leaveEmployee.id} employee={{ id: leaveEmployee.id, name: scheduleEmployeeName(leaveEmployee) }}
                          current={staffingNotices.rows.find(item => item.employeeId === leaveEmployee.id)} />}
                    </div>
                  ) : null}
                </div>
              ) : null}
            </div>
            <div className="scheduler-planner__totals" aria-label="Planner totals">
              <article><span>{scheduleView === 'employee' && employeeFilter !== 'all' ? 'Person shifts' : 'Visible shifts'}</span><strong>{visibleScheduleSummary.shifts}</strong></article>
              <article><span>Open · today onward</span><strong>{visibleScheduleSummary.open}</strong><small>{visibleScheduleSummary.weekOpen} full week</small></article>
              <article><span>Review · today onward</span><strong>{visibleScheduleSummary.review}</strong></article>
            </div>
          </div>

          {maySeeCoverage && selectionReady && scheduleQuery.data ? (
            <div className="scheduler-readiness">
              {weeklyRoster.isPaused ? <p role="status">Offline. Reconnect to check coverage.</p> : weeklyRoster.isError ? (
                <p role="alert">Coverage review unavailable. <button type="button" className="secondary-button" onClick={() => void weeklyRoster.refetch()}>Retry review</button></p>
              ) : weeklyRoster.data ? (
                <details>
                  <summary>
                    <strong>Week review · all sites</strong>
                    <span>{hourLabel(weeklyOvertime.reduce((sum, row) => sum + row.overtimeMinutes, 0))} OT · {weeklyOvertime.length} employee{weeklyOvertime.length === 1 ? '' : 's'}</span>
                    <span>{weeklyNear.length} approaching or at 40h</span>
                    <span>{openingLabel(scheduleSummary.open, scheduleSummary.remaining)}</span>
                    <span>{blockedAssignments} blocked · {checkAssignments} to check · {weeklyIssues.length - blockedAssignments - checkAssignments} documented only</span>
                  </summary>
                  <div className="scheduler-readiness__list">
                    <p>Sunday–Saturday · Denver time. Scheduled hours, not punches. Review the full week before publishing.</p>
                    <p>Each assignment is counted once. Documented overrides alone do not need another approval.</p>
                    {weeklyIssues.map(({ shiftId, employeeId, blockers, warnings, category }) => {
                      const s = scheduleQuery.data?.shifts.find(item => item.id === shiftId)
                      const employee = builderOptionsQuery.data?.employees.find(item => item.id === employeeId)
                      return <p key={shiftId + employeeId}><strong>{category} · {staffingCandidateNameById(employeeId)}</strong>
                        {s && ' · ' + shiftSiteLabel(s) + ' · ' + dateKeyDisplay(shiftOperationalDate(s)) + ' · ' + shiftTimeRange(s)}
                        {' — '}{[...blockers, ...warnings].join(' · ')}
                        {s && employee && hasLeaveConflict(blockers) && <ManageTimeOff
                          target={{ employee, shift: s, windows: [shiftWindow(s)] }} disabled={weeklyRoster.isFetching} />}</p>
                    })}
                    {[...weeklyOvertime, ...weeklyNear].map(row => <p key={row.employeeId}>
                      <strong>{staffingCandidateNameById(row.employeeId)}</strong>{employeeHoursLabel(row.employeeId)}
                    </p>)}
                    {scheduleQuery.data.shifts.filter(s => operationalOpenSlots(s) > 0).map(s => (
                      <p key={s.id}>{shiftSiteLabel(s)} · {shiftPostLabel(s)} · {dateKeyDisplay(shiftOperationalDate(s))} · {shiftTimeRange(s)} · {operationalOpenSlots(s)} open
                        {shiftOperationalDate(s) < currentOperationalDateKey ? ' · Earlier day' : ''}
                        {canEditScheduler && shiftOperationalDate(s) >= currentOperationalDateKey && (s.post?.site.id || s.event?.site?.id) ? (
                          <button type="button" className="secondary-button secondary-button--small" onClick={() => {
                            setScheduleView('site'); setSiteFilter(s.post?.site.id ?? s.event?.site?.id ?? 'all')
                            setReviewOnly(false); setSearch(''); setFindShift(s.id)
                          }}>Find coverage</button>
                        ) : null}
                      </p>
                    ))}
                  </div>
                </details>
              ) : <p role="status">Checking coverage across all sites…</p>}
            </div>
          ) : null}
          {canEditScheduler && !isHistoricalSchedulerWeek && scheduleView === 'site' && (
            <div className="scheduler-coverage-search">
              <label>Find coverage
                <select aria-label="Coverage site" value={siteFilter} onChange={e => { setFindShift(''); setSiteFilter(e.target.value) }}>
                  <option value="all">All sites</option>
                  {availableSites.map(site => <option key={site.id} value={site.id}>{site.name}</option>)}
                  {rows.filter(row => !availableSites.some(site => site.id === row.id)).map(row => <option key={row.id} value={row.id}>{row.name}</option>)}
                </select>
              </label>
              {rosterSite && <label>Compare guards for
                <select aria-label="Compare guards for opening" value={chosenOpening?.id ?? ''} onChange={e => setFindShift(e.target.value)}>
                  <option value="">Site roster · all posts</option>
                  {openings.map(s => <option key={s.id} value={s.id}>{shiftPostLabel(s)} · {dateKeyDisplay(shiftOperationalDate(s))} · {shiftTimeRange(s)} · {s.requires_armed ? 'Armed' : 'Unarmed'}</option>)}
                </select>
              </label>}
            </div>
          )}
          {showCoverage && rosterSite && (
            <SchedulerRoster key={rosterSite.id} siteName={rosterSite.name}
              roster={{ ...coverageRoster, showAll: guardView.showAll, setShowAll: showAll => setGuardView({ ...guardView, showAll }) }}
              view={guardView} onViewChange={setGuardView}
              opening={chosenOpening}
              employees={builderOptionsQuery.data?.employees ?? []}
              shiftLabel={chosenOpening ? shiftPostLabel(chosenOpening) + ' · ' + shiftTimeRange(chosenOpening) : undefined}
              onAssign={chosenOpening ? employeeId => {
                setRosterChoice({ shiftId: chosenOpening.id, employeeId })
                setSelectedPlannerShiftId(chosenOpening.id)
              } : undefined} />
          )}

          {!isSupabaseConfigured ? (
            <DataStatePanel icon={DatabaseZap} title="Scheduler ready for the secure connection">
              <p>Scheduling tools activate after the protected database connection is configured.</p>
            </DataStatePanel>
          ) : scheduleQuery.isPending ? (
            <DataStatePanel icon={CalendarDays} title="Loading planner">
              <p>Retrieving the schedule revision for this planning week.</p>
            </DataStatePanel>
          ) : scheduleQuery.isError ? (
            <DataStatePanel icon={ShieldAlert} title="Scheduler unavailable" tone="error">
              <p>{scheduleQuery.error.message}</p>
            </DataStatePanel>
          ) : !scheduleQuery.data ? (
            <DataStatePanel icon={CalendarDays} title="No schedule exists for this week">
              <p>Open a working draft or add a shift/event to start building this week.</p>
            </DataStatePanel>
          ) : scheduleView === 'site' ? (
            <div className="scheduler-board-shell">
              <aside className="scheduler-location-rail" aria-label="Scheduler site filter">
                <header>
                  <strong>Sites</strong>
                  <span>{schedulerLocationSummaries.length} active this week</span>
                </header>
                <button
                  className={siteFilter === 'all' ? 'scheduler-location-button is-active' : 'scheduler-location-button'}
                  onClick={() => { setFindShift(''); setSiteFilter('all') }}
                  type="button"
                >
                  <span>All sites</span>
                  <small>{scheduleSummary.shifts} shifts this week</small>
                  <small>{openingLabel(scheduleSummary.open, scheduleSummary.remaining)}</small>
                </button>
                <div className="scheduler-location-list">
                  {schedulerLocationSummaries.map((site) => (
                    <button
                      className={siteFilter === site.id ? 'scheduler-location-button is-active' : 'scheduler-location-button'}
                      key={site.id}
                      onClick={() => { setFindShift(''); setSiteFilter(site.id) }}
                      type="button"
                    >
                      <span>
                        <i className={`scheduler-status-dot scheduler-status-dot--${site.status}`} aria-hidden="true" />
                        {site.name}
                      </span>
                      <small>{site.weekOpenSlots ? openingLabel(site.weekOpenSlots, site.openSlots) : site.reviewCount ? `${site.reviewCount} review` : `${site.shiftCount} shifts`}</small>
                    </button>
                  ))}
                </div>
              </aside>

              <div className="scheduler-coverage-board" aria-label="Weekly site coverage planner">
                <div className="scheduler-coverage-board__scroller">
                  {schedulerCoverageGroups.length ? schedulerCoverageGroups.map((group) => (
                    <article className="scheduler-coverage-location" key={group.id}>
                      <header>
                        <div>
                          <MapPin aria-hidden="true" size={18} />
                          <div>
                            <span>{group.code ?? (group.lanes.some((lane) => lane.label === 'Event') ? 'Event' : 'Site')}</span>
                            <strong>{group.name}</strong>
                          </div>
                        </div>
                        <div className="scheduler-location-badges">
                          {group.weekOpenSlots ? <span className={group.openSlots ? 'status-pill status-pill--attention' : 'status-pill'}>{openingLabel(group.weekOpenSlots, group.openSlots)}</span> : null}
                          {group.reviewCount ? <span className="status-pill status-pill--warning">{group.reviewCount} review</span> : null}
                          {!group.weekOpenSlots && !group.reviewCount ? (
                            <span className="status-pill">{isHistoricalSchedulerWeek ? 'Historical' : 'Covered'}</span>
                          ) : null}
                        </div>
                      </header>

                      <div className="scheduler-coverage-grid" role="table" aria-label={`${group.name} weekly coverage`}>
                        <div className="scheduler-coverage-row scheduler-coverage-row--header" role="row">
                          <div role="columnheader">Post</div>
                          {schedulerWorkDays.map((day) => (
                            <div key={day.toISOString()} role="columnheader">
                              <span>{format(day, 'EEE')}</span>
                              <strong>{format(day, 'MM/dd/yyyy')}</strong>
                            </div>
                          ))}
                        </div>
                        {group.lanes.map((lane) => (
                          <div className="scheduler-coverage-row" key={lane.id} role="row">
                            <div className="scheduler-coverage-post" role="rowheader">
                              <span>{lane.label}</span>
                              <strong>{lane.name}</strong>
                            </div>
                            {schedulerWorkDays.map((day) => {
                              const dayKey = format(day, 'yyyy-MM-dd')
                              const shifts = lane.shifts.filter((shift) => shiftOperationalDate(shift) === dayKey)
                              return (
                                <div className="scheduler-coverage-cell" key={dayKey} role="cell">
                                  {shifts.map((shift) => (
                                    <ShiftCard
                                      siteZones={siteZones}
                                      canEdit={canEditScheduler && !isHistoricalSchedulerWeek}
                                      canResolve={canEditScheduler && !isHistoricalSchedulerWeek}
                                      canResolveVacancy={canInitiateVacancyPatrolRecovery && !isHistoricalSchedulerWeek && vacancyPatrolRecoveryEligible(scheduleQuery.data?.status, shift, scheduleServerTimeQuery.data?.serverTime)}
                                      compact
                                      key={shift.id}
                                      onEdit={(targetShift) => { setRosterChoice(null); setSelectedPlannerShiftId(targetShift.id) }}
                                      onResolve={(targetShift) => {
                                        setBuilderOpen(false)
                                        setBuilderMessage(null)
                                        setResolvingShift(targetShift)
                                      }}
                                      onResolveVacancy={openVacancyPatrolRecovery}
                                      selected={selectedPlannerShiftId === shift.id}
                                      shift={shift}
                                      vacancyRecovery={vacancyPatrolRecoveriesByShift.get(shift.id)}
                                    />
                                  ))}
                                  {shifts.length === 0 ? <span className="scheduler-coverage-empty">—</span> : null}
                                </div>
                              )
                            })}
                          </div>
                        ))}
                      </div>
                    </article>
                  )) : (
                    <div className="scheduler-board-empty">
                      <Search aria-hidden="true" size={28} />
                      <strong>No site coverage matches these filters.</strong>
                      <span>Clear the search or choose all sites to continue working this schedule.</span>
                    </div>
                  )}
                </div>
              </div>

              {canEditScheduler && !isHistoricalSchedulerWeek && selectedPlannerShift ? (
                <SchedulerShiftModal
                  draftServerTime={draftServerTime}
                  ownerId={rosterScope} weekKey={weekKey}
                  suggestedId={rosterChoice?.shiftId === selectedPlannerShift.id ? rosterChoice.employeeId : undefined}
                  availabilityRecords={availabilityQuery.data?.availability ?? []}
                  canResolveVacancy={canInitiateVacancyPatrolRecovery
                    && vacancyPatrolRecoveryEligible(scheduleQuery.data?.status, selectedPlannerShift, scheduleServerTimeQuery.data?.serverTime)
                    && !vacancyPatrolRecoveriesByShift.has(selectedPlannerShift.id)}
                  employees={builderOptionsQuery.data?.employees ?? []}
                  isDraft={scheduleQuery.data.status === 'draft'}
                  isSaving={addDraftShiftAssignmentMutation.isPending || ensureDraftMutation.isPending}
                  onAssignEmployee={(employeeId, availabilityOverrideNote, credentialOverrideNote, overtimeOverrideNote, dispatchOverlapAcknowledged) => assignPlannerEmployee(selectedPlannerShift, employeeId, availabilityOverrideNote, credentialOverrideNote, overtimeOverrideNote, dispatchOverlapAcknowledged)}
                  onClose={() => { setRosterChoice(null); setSelectedPlannerShiftId(null) }}
                  onEdit={() => editShift(selectedPlannerShift)}
                  onRequestRemove={() => { setSelectedPlannerShiftId(null); requestShiftRemoval(selectedPlannerShift) }}
                  onResolve={() => {
                    setBuilderOpen(false)
                    setBuilderMessage(null)
                    setSelectedPlannerShiftId(null)
                    setResolvingShift(selectedPlannerShift)
                  }}
                  onResolveVacancy={() => openVacancyPatrolRecovery(selectedPlannerShift)}
                  saveError={addDraftShiftAssignmentMutation.error instanceof Error ? addDraftShiftAssignmentMutation.error.message : null}
                  shift={selectedPlannerShift}
                />
              ) : null}
            </div>
          ) : (
            <div className="scheduler-day-board">
              {schedulerDayBuckets.map((bucket) => (
                <article
                  className={canEditScheduler && !isHistoricalSchedulerWeek ? 'scheduler-day-column scheduler-day-column--interactive' : 'scheduler-day-column'}
                  key={bucket.dayKey}
                  onClick={(event) => {
                    if (!canEditScheduler || isHistoricalSchedulerWeek) return
                    if ((event.target as HTMLElement).closest('button, .shift-card')) return
                    if (bucket.shifts.length === 1) {
                      editShift(bucket.shifts[0])
                      return
                    }
                    setSelectedSchedulerDayKey(bucket.dayKey)
                  }}
                  title={canEditScheduler && !isHistoricalSchedulerWeek ? (bucket.shifts.length === 1 ? 'Click to edit this day’s shift' : 'Click to open this day’s schedule') : undefined}
                >
                  <header>
                    <div>
                      <span>{format(bucket.day, 'EEE')}</span>
                      <strong>{format(bucket.day, 'MM/dd/yyyy')}</strong>
                    </div>
                    <small>
                      {bucket.shifts.length} shift{bucket.shifts.length === 1 ? '' : 's'}
                      {bucket.openSlots ? ` · ${bucket.openSlots} open` : ''}
                    </small>
                  </header>
                  {bucket.reviewCount ? (
                    <p className="scheduler-day-column__alert">{bucket.reviewCount} review item{bucket.reviewCount === 1 ? '' : 's'}</p>
                  ) : null}
                  <div className="scheduler-day-column__cards">
                    {bucket.shifts.length ? bucket.shifts.map((shift) => (
                      <ShiftCard
                        siteZones={siteZones}
                        canEdit={canEditScheduler && !isHistoricalSchedulerWeek}
                        canResolve={canEditScheduler && !isHistoricalSchedulerWeek}
                        canResolveVacancy={canInitiateVacancyPatrolRecovery && !isHistoricalSchedulerWeek && vacancyPatrolRecoveryEligible(scheduleQuery.data?.status, shift, scheduleServerTimeQuery.data?.serverTime)}
                        compact
                        key={shift.id}
                        onEdit={editShift}
                        onResolve={(targetShift) => {
                          setBuilderOpen(false)
                          setBuilderMessage(null)
                          setResolvingShift(targetShift)
                        }}
                        onResolveVacancy={openVacancyPatrolRecovery}
                        shift={shift}
                        vacancyRecovery={vacancyPatrolRecoveriesByShift.get(shift.id)}
                      />
                    )) : (
                      <div className="scheduler-day-empty">
                        <strong>{scheduleView === 'employee' && employeeFilter !== 'all' ? 'No shifts for this employee' : 'No coverage yet'}</strong>
                        <span>{scheduleView === 'employee' && employeeFilter !== 'all' ? 'Use Add shift or event to assign this person if needed.' : 'Add a shift/event if this day needs staffing.'}</span>
                      </div>
                    )}
                  </div>
                </article>
              ))}
            </div>
          )}
        </section>
      ) : null}

      {!isSchedulerHome && !employeeOnlySchedule ? (
      <section className="schedule-toolbar" aria-label="Schedule controls">
        <div className="week-controls">
          <button
            aria-label="Previous week"
            className="icon-button"
            onClick={() => jumpToWeek(addWeeks(weekStart, -1))}
            type="button"
          >
            <ChevronLeft aria-hidden="true" size={22} />
          </button>
          <button
            className="secondary-button"
            onClick={() => jumpToWeek(startOfWeek(today, { weekStartsOn: 0 }))}
            type="button"
          >
            Today
          </button>
          <button
            aria-label="Next week"
            className="icon-button"
            onClick={() => jumpToWeek(addWeeks(weekStart, 1))}
            type="button"
          >
            <ChevronRight aria-hidden="true" size={22} />
          </button>
          <h2 aria-live="polite" aria-atomic="true"><span key={weekKey}>{visibleWeekLabel}</span></h2>
        </div>

        <div className="schedule-filters">
          {scheduleQuery.data && canViewTeamSchedule ? (
            <div className="segmented-control" aria-label="Schedule view">
              <button
                className={scheduleView === 'site' ? 'is-active' : ''}
                onClick={() => setScheduleView('site')}
                type="button"
              >
                Site coverage
              </button>
              <button
                className={scheduleView === 'employee' ? 'is-active' : ''}
                onClick={() => setScheduleView('employee')}
                type="button"
              >
                Employee view
              </button>
            </div>
          ) : null}
          <label className="search-field">
            <Search aria-hidden="true" size={20} />
            <span className="visually-hidden">Search schedule</span>
            <input
              onChange={(event) => setSearch(event.target.value)}
              placeholder={canViewTeamSchedule ? 'Search sites or people' : 'Search your schedule'}
              type="search"
              value={search}
            />
          </label>
          {canViewTeamSchedule && scheduleView === 'employee' && scheduleQuery.data ? (
            <label>
              <span className="visually-hidden">Filter by employee</span>
              <select
                aria-label="Filter by employee"
                onChange={(event) => setEmployeeFilter(event.target.value)}
                value={employeeFilter}
              >
                <option value="all">All employees</option>
                {employeeFilterOptions.map((employee) => <option value={employee.id} key={employee.id}>{employee.name}</option>)}
              </select>
            </label>
          ) : canViewTeamSchedule ? (
          <label>
            <span className="visually-hidden">Filter by site</span>
            <select
              aria-label="Filter by site"
              onChange={(event) => setSiteFilter(event.target.value)}
              value={siteFilter}
            >
              <option value="all">All sites</option>
              {rows.map((row) => <option value={row.id} key={row.id}>{row.name}</option>)}
            </select>
          </label>
          ) : null}
          {canViewTeamSchedule && reviewNeededCount > 0 ? (
            <label className="check-field schedule-review-filter">
              <input
                checked={reviewOnly}
                onChange={(event) => setReviewOnly(event.target.checked)}
                type="checkbox"
              />
              <span>Show review needed only ({reviewNeededCount})</span>
            </label>
          ) : null}
        </div>
      </section>
      ) : null}

      {!isSchedulerHome && !employeeOnlySchedule ? (
        <p className="schedule-scroll-hint" id="schedule-scroll-instructions">
          <MoveHorizontal aria-hidden="true" size={19} />
          Scroll horizontally to see all seven days
        </p>
      ) : null}

      {!isSchedulerHome && !employeeOnlySchedule ? (
        <div
        aria-label="Horizontal schedule scroll"
        className="schedule-scrollbar"
        onScroll={syncBoardScrollFromTop}
        ref={topScrollRef}
        role="region"
        tabIndex={0}
      >
        <div style={{ width: `${Math.max(boardScrollWidth, 1)}px` }} />
        </div>
      ) : null}

      {!isSchedulerHome && !employeeOnlySchedule ? (
        <section className="schedule-mobile-list" aria-label="Mobile schedule view">
          {scheduleQuery.data ? days.map((day, index) => {
            const dayKey = format(day, 'yyyy-MM-dd')
            const activeRows = scheduleView === 'employee' ? visibleEmployeeRows : visibleRows
            const rowsForDay = activeRows
              .map((row) => ({ ...row, shifts: row.shifts.filter((shift) => shiftOperationalDate(shift) === dayKey) }))
              .filter((row) => row.shifts.length > 0)
            return (
              <article className="mobile-schedule-day" key={dayKey}>
                <header>
                  <span>{format(day, 'EEEE')}</span>
                  <strong>{columnDates[index]}</strong>
                </header>
                {rowsForDay.length ? rowsForDay.map((row) => (
                  <div className="mobile-schedule-location" key={row.id}>
                    <div className="mobile-schedule-location__title">
                      <span>{mobileScheduleRowLabel(row, scheduleView)}</span>
                      <strong>{row.name}</strong>
                    </div>
                    {row.shifts.map((shift) => (
                      <ShiftCard
                        canEdit={canUseScheduler}
                        canResolve={canUseScheduler}
                        publishedView
                        compact
                        key={shift.id}
                        onEdit={editShift}
                        onResolve={(targetShift) => {
                          setBuilderOpen(false)
                          setBuilderMessage(null)
                          setResolvingShift(targetShift)
                        }}
                        shift={shift}
                      />
                    ))}
                  </div>
                )) : (
                  <p className="mobile-schedule-empty">No shifts scheduled.</p>
                )}
              </article>
            )
          }) : scheduleQuery.isPending && isSupabaseConfigured ? (
            <DataStatePanel icon={CalendarDays} title="Loading weekly coverage">
              <p>Checking the published schedule for this week.</p>
            </DataStatePanel>
          ) : scheduleQuery.isError ? (
            <DataStatePanel icon={ShieldAlert} title="Schedule unavailable" tone="error">
              <p>{scheduleQuery.error.message}</p>
            </DataStatePanel>
          ) : (
            <DataStatePanel icon={CalendarDays} title="No published schedule for this week">
              <p>Select another week or check back after publication.</p>
            </DataStatePanel>
          )}
        </section>
      ) : null}

      {!isSchedulerHome && !employeeOnlySchedule ? (
        <section
        aria-describedby="schedule-scroll-instructions"
        aria-labelledby="schedule-board-heading"
        className="schedule-board"
        onScroll={syncTopScrollFromBoard}
        ref={boardScrollRef}
        tabIndex={0}
      >
        <h2 className="visually-hidden" id="schedule-board-heading">
          Weekly coverage
        </h2>
        <div className="schedule-grid" role="table" aria-label="Weekly schedule">
          <div className="schedule-row schedule-row--header" role="row">
            <div className="schedule-site-column" role="columnheader">
              Site / post
            </div>
            {days.map((day, index) => (
              <div className="schedule-day-column" key={day.toISOString()} role="columnheader">
                <span>{format(day, 'EEE')}</span>
                <strong>{columnDates[index]}</strong>
              </div>
            ))}
          </div>
          {!isSupabaseConfigured ? (
            <div className="schedule-empty" role="row">
              <div role="cell">
                <DatabaseZap aria-hidden="true" size={34} />
                <strong>Schedule ready for the secure connection.</strong>
                <p>
                  Coverage remains empty until the secure schedule is published.
                </p>
              </div>
            </div>
          ) : scheduleQuery.isPending ? (
            <div className="schedule-state" role="row">
              <div role="cell">
                <DataStatePanel icon={CalendarDays} title="Loading weekly coverage">
                  <p>Checking the published schedule for this week.</p>
                </DataStatePanel>
              </div>
            </div>
          ) : scheduleQuery.isError ? (
            <div className="schedule-state" role="row">
              <div role="cell">
                <DataStatePanel icon={ShieldAlert} title="Schedule unavailable" tone="error">
                  <p>{scheduleQuery.error.message}</p>
                </DataStatePanel>
              </div>
            </div>
          ) : !scheduleQuery.data ? (
            <div className="schedule-empty" role="row">
              <div role="cell">
                <CalendarDays aria-hidden="true" size={34} />
                <strong>No published schedule exists for this selected week.</strong>
                <p>Select another week or check back after publication.</p>
              </div>
            </div>
          ) : scheduleView === 'employee' && visibleEmployeeRows.length === 0 ? (
            <div className="schedule-empty" role="row">
              <div role="cell">
                <Search aria-hidden="true" size={34} />
                <strong>No employee schedules match these filters.</strong>
                <p>Clear the search or select all employees to see assigned coverage for this week.</p>
              </div>
            </div>
          ) : scheduleView === 'employee' ? visibleEmployeeRows.map((row) => (
            <div className="schedule-row schedule-row--coverage" role="row" key={row.id}>
              <div className="schedule-location" role="rowheader">
                <span>Employee</span>
                <strong>{row.name}</strong>
              </div>
              {days.map((day) => {
                const dayKey = format(day, 'yyyy-MM-dd')
                const shifts = row.shifts.filter((shift) => shiftOperationalDate(shift) === dayKey)
                return (
                  <div className="schedule-day-cell" role="cell" key={dayKey}>
                    {shifts.map((shift) => (
                      <ShiftCard
                        canEdit={canUseScheduler}
                        canResolve={canUseScheduler}
                        publishedView
                        compact
                        key={shift.id}
                        onEdit={editShift}
                        onResolve={(targetShift) => {
                          setBuilderOpen(false)
                          setBuilderMessage(null)
                          setResolvingShift(targetShift)
                        }}
                        shift={shift}
                      />
                    ))}
                    {shifts.length === 0 ? <span className="schedule-day-empty">—</span> : null}
                  </div>
                )
              })}
            </div>
          )) : visibleRows.length === 0 ? (
            <div className="schedule-empty" role="row">
              <div role="cell">
                <Search aria-hidden="true" size={34} />
                <strong>No shifts match these filters.</strong>
                <p>Clear the search or select all sites to see the rest of the week.</p>
              </div>
            </div>
          ) : visibleRows.map((row) => (
            <div className="schedule-row schedule-row--coverage" role="row" key={row.id}>
              <div className="schedule-location" role="rowheader">
                <span>{row.code || (row.type === 'event' ? 'Event' : 'Site')}</span>
                <strong>{row.name}</strong>
              </div>
              {days.map((day) => {
                const dayKey = format(day, 'yyyy-MM-dd')
                const shifts = row.shifts.filter((shift) => shiftOperationalDate(shift) === dayKey)
                return (
                  <div className="schedule-day-cell" role="cell" key={dayKey}>
                    {shifts.map((shift) => (
                      <ShiftCard
                        canEdit={canUseScheduler}
                        canResolve={canUseScheduler}
                        publishedView
                        key={shift.id}
                        onEdit={editShift}
                        onResolve={(targetShift) => {
                          setBuilderOpen(false)
                          setBuilderMessage(null)
                          setResolvingShift(targetShift)
                        }}
                        shift={shift}
                      />
                    ))}
                    {shifts.length === 0 ? <span className="schedule-day-empty">—</span> : null}
                  </div>
                )
              })}
            </div>
          ))}
        </div>
        </section>
      ) : null}
    </div>
    {leave && activeSelectionOwnerId && leave.windows.length > 0 && <SchedulerTimeOffDialog
      viewerId={activeSelectionOwnerId} employeeId={leave.employee.id}
      employeeNumber={leave.employee.employee_number} employeeName={builderEmployeeName(leave.employee)}
      startsAt={leave.windows[0].startsAt} endsAt={leave.windows[0].endsAt} additionalWindows={leave.windows.slice(1)}
      weekOnly={leave.weekOnly} coverageSummary={coverageSummary(leave, scheduleQuery.data?.shifts ?? [])}
      onResolved={refreshAfterLeave} onClose={() => setReview(null)} />}
    </LeaveReviewContext.Provider>
  )
}

export function SchedulerPage() {
  return <SchedulePage mode="scheduler" />
}
