import { SygilantRelatedWork } from '../components/SygilantRelatedWork'
import { useRecoveredSearch } from '../hooks/useScopedRecovery'
import { type FormEvent, useEffect, useMemo, useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { addDays, format } from 'date-fns'
import { BadgeCheck, CalendarCheck2, DatabaseZap, MessageSquareText, Pencil, Search, ShieldAlert, Trash2, UsersRound } from 'lucide-react'
import { Link } from 'react-router-dom'
import { DataStatePanel } from '../components/DataStatePanel'
import { DirectoryOnboardingMatches } from '../components/DirectoryOnboardingMatches'
import { onboardingViewer } from '../data/adminUsers'
import { ModalDialog } from '../components/ModalDialog'
import {
  AvailabilityConflict,
  cancelAvailability,
  getAvailabilityWorkspace,
  submitAvailability,
  type AvailabilityRecord,
} from '../data/availability'
import { getSessionContext, type SessionContext } from '../data/auth'
import {
  employeeDisplayName,
  getEmployeeDirectory,
  type DirectoryEntry,
} from '../data/workforce'
import {
  getSupervisionWorkspace,
  recordSupervisionExceptionAccess,
  type SupervisorAssignment,
} from '../data/supervision'
import { isSupabaseConfigured } from '../lib/supabase'
import { operationalToday } from '../lib/time'
import { workforceRoleLabels } from '../lib/workforceRoleAssignment'

const roleLabels: Record<DirectoryEntry['role'], string> = workforceRoleLabels
const statusLabels: Record<DirectoryEntry['status'], string> = {
  active: 'Active',
  onboarding: 'Onboarding',
  leave: 'On leave',
  inactive: 'Inactive',
  separated: 'Separated',
}
const employmentLabels: Record<DirectoryEntry['employment_type'], string> = {
  flex: 'Flex',
  hourly: 'Hourly',
  salary: 'Salary',
}
const dayNames = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
const dayNamesShort = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
type WorkforceScope = 'mine' | 'all' | 'unassigned' | 'supervisor'

function sessionHasPermission(session: SessionContext | null | undefined, permission: string): boolean {
  return Boolean(session?.permissions.includes(permission))
}

function canManageDirectoryProfile(session: SessionContext | null | undefined): boolean {
  return sessionHasPermission(session, 'directory.edit_basic')
    || sessionHasPermission(session, 'availability.manage')
}

function formatDateOnly(date: string): string {
  return new Intl.DateTimeFormat('en-US', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).format(new Date(`${date}T12:00:00`))
}

function formatAvailabilityTime(value: string | null): string {
  if (!value) return 'All day'
  const [hoursText, minutesText] = value.split(':')
  const hours = Number(hoursText)
  const suffix = hours >= 12 ? 'PM' : 'AM'
  return `${hours % 12 || 12}:${minutesText} ${suffix}`
}

function availabilityRange(record: Pick<AvailabilityRecord, 'startsOn' | 'endsOn'>): string {
  const start = formatDateOnly(record.startsOn)
  const end = formatDateOnly(record.endsOn)
  return start === end ? start : `${start} - ${end}`
}

function availabilitySummary(record: AvailabilityRecord): string {
  const type = record.availabilityStatus === 'available' ? 'Available' : 'Unavailable'
  const day = record.dayOfWeek === null ? '' : ` · ${dayNames[record.dayOfWeek]}`
  const time = record.startTime || record.endTime
    ? ` · ${formatAvailabilityTime(record.startTime)} - ${formatAvailabilityTime(record.endTime)}`
    : ' · All day'
  return `${type} · ${availabilityRange(record)}${day}${time}`
}

function activeAvailability(records: AvailabilityRecord[], employeeId: string): AvailabilityRecord[] {
  return records
    .filter((record) => record.employeeId === employeeId && ['approved', 'pending'].includes(record.approvalStatus))
    .sort((left, right) => left.startsOn.localeCompare(right.startsOn) || left.createdAt.localeCompare(right.createdAt))
}

function weeklyAvailability(records: AvailabilityRecord[], employeeId: string) {
  return dayNamesShort.map((label, dayOfWeek) => {
    const rules = activeAvailability(records, employeeId).filter((record) =>
      record.approvalStatus === 'approved'
      && record.availabilityStatus === 'unavailable'
      && (record.dayOfWeek === null || record.dayOfWeek === dayOfWeek),
    )
    return {
      dayOfWeek,
      label,
      rule: rules[0] ?? null,
    }
  })
}

function EmployeeIdentity({ employee }: { employee: DirectoryEntry }) {
  const licenses = employee.credentials.filter(item => item.kind === 'guard_license')
    .map(item => item.credential_number?.trim()).filter(Boolean)
  return (
    <div className="employee-identity">
      <span className={`employee-role-rail employee-role-rail--${employee.role}`} aria-hidden="true" />
      <div>
        <strong>{employeeDisplayName(employee)}</strong>
        <span>
          {employee.employee_number ?? 'ID pending'} · @{employee.username}
        </span>
        {employee.job_title ? <small>{employee.job_title}</small> : null}
        <small>{licenses.length ? 'BFN ' + licenses.join(', ') : 'No BFN on file'}</small>
      </div>
    </div>
  )
}

function ContactSummary({ employee }: { employee: DirectoryEntry }) {
  const email = employee.company_email || employee.personal_email
  return (
    <div className="contact-summary">
      <span>{email || 'No email on file'}</span>
      <small>{employee.mobile_phone || 'No phone on file'}</small>
    </div>
  )
}

function DirectoryProfileSnapshot({ employee, supervisorName }: { employee: DirectoryEntry; supervisorName: string | null }) {
  const profile = employee.operational_profile

  return (
    <section className="directory-profile-snapshot" aria-label="Employee profile snapshot">
      <article>
        <span>Role</span>
        <strong>{roleLabels[employee.role]}</strong>
      </article>
      <article>
        <span>Employment</span>
        <strong>{employmentLabels[employee.employment_type]}</strong>
      </article>
      <article>
        <span>Status</span>
        <strong>{statusLabels[employee.status]}</strong>
      </article>
      <article>
        <span>Title</span>
        <strong>{employee.job_title || 'Not set'}</strong>
      </article>
      <article>
        <span>Assigned supervisor</span>
        <strong>{supervisorName || 'Unassigned'}</strong>
      </article>
      <article>
        <span>Email</span>
        <strong>{employee.company_email || employee.personal_email || 'No email on file'}</strong>
      </article>
      <article>
        <span>Phone</span>
        <strong>{employee.mobile_phone || 'No phone on file'}</strong>
      </article>
      {profile?.locationText ? (
        <article>
          <span>Primary location</span>
          <strong>{profile.locationText}</strong>
        </article>
      ) : null}
      {profile?.expectedHoursText ? (
        <article>
          <span>Expected hours</span>
          <strong>{profile.expectedHoursText}</strong>
        </article>
      ) : null}
    </section>
  )
}

function DirectoryAvailabilityManager({
  employee,
  onPendingChange,
  records,
  pending,
}: {
  employee: DirectoryEntry
  onPendingChange?: (pending: boolean) => void
  records: AvailabilityRecord[]
  pending: boolean
}) {
  const queryClient = useQueryClient()
  const employeeRecords = activeAvailability(records, employee.id)
  const week = weeklyAvailability(records, employee.id)
  const todayKey = format(operationalToday(), 'yyyy-MM-dd')
  const [message, setMessage] = useState<string | null>(null)

  const submitting = useRef(false)
  const submitMutation = useMutation({
    mutationFn: submitAvailability,
    retry: false,
    onError: async (error) => {
      if (error instanceof AvailabilityConflict) await queryClient.invalidateQueries({ queryKey: ['availability-workspace'] })
    },
    onSettled: () => { submitting.current = false },
    onSuccess: async () => {
      setMessage('Availability saved for scheduling.')
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['availability-workspace'] }),
        queryClient.invalidateQueries({ queryKey: ['scheduler-roster'] }),
      ])
    },
  })
  const cancelMutation = useMutation({
    mutationFn: (input: { id: string; note: string | null }) => cancelAvailability(input.id, input.note),
    onSuccess: async () => {
      setMessage('Availability rule removed.')
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['availability-workspace'] }),
        queryClient.invalidateQueries({ queryKey: ['scheduler-roster'] }),
      ])
    },
  })
  const localPending = submitMutation.isPending || cancelMutation.isPending
  useEffect(() => {
    onPendingChange?.(localPending)
  }, [localPending, onPendingChange])

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (pending || localPending || submitting.current) return
    submitting.current = true
    setMessage(null)
    const formElement = event.currentTarget
    const form = new FormData(formElement)
    submitMutation.mutate({
      availabilityStatus: String(form.get('availabilityStatus')) === 'available' ? 'available' : 'unavailable',
      dayOfWeek: String(form.get('dayOfWeek') || '') === '' ? null : Number(form.get('dayOfWeek')),
      employeeId: employee.id,
      endTime: String(form.get('endTime') || '') || null,
      endsOn: String(form.get('endsOn')),
      note: String(form.get('note') || '').trim() || null,
      startTime: String(form.get('startTime') || '') || null,
      startsOn: String(form.get('startsOn')),
    }, {
      onSuccess: () => formElement.reset(),
    })
  }

  return (
    <section className="directory-availability-panel" aria-labelledby="directory-availability-title">
      <div className="directory-availability-panel__heading">
        <div>
          <h3 id="directory-availability-title">Scheduling availability</h3>
          <p>
            Mark normal unavailable windows here. Schedulers can still override a rule from the schedule,
            but the system will require a written reason.
          </p>
        </div>
        <CalendarCheck2 aria-hidden="true" size={24} />
      </div>

      <div className="availability-week-strip" aria-label="Weekly availability snapshot">
        {week.map((day) => (
          <div className={day.rule ? 'availability-day-chip availability-day-chip--blocked' : 'availability-day-chip'} key={day.dayOfWeek}>
            <span>{day.label}</span>
            <strong>{day.rule ? 'Unavailable' : 'Open'}</strong>
            {day.rule?.startTime || day.rule?.endTime ? (
              <small>{formatAvailabilityTime(day.rule.startTime)} - {formatAvailabilityTime(day.rule.endTime)}</small>
            ) : null}
          </div>
        ))}
      </div>

      <form className="request-form directory-availability-form" onSubmit={submit}>
        <div className="form-grid form-grid--three">
          <label>
            <span>Start date</span>
            <input min={todayKey} name="startsOn" required type="date" />
          </label>
          <label>
            <span>End date</span>
            <input min={todayKey} name="endsOn" required type="date" />
          </label>
          <label>
            <span>Type</span>
            <select name="availabilityStatus" required>
              <option value="unavailable">Unavailable</option>
              <option value="available">Available</option>
            </select>
          </label>
        </div>
        <div className="form-grid form-grid--three">
          <label>
            <span>Repeats on <small>Optional</small></span>
            <select name="dayOfWeek">
              <option value="">All selected dates</option>
              {dayNames.map((day, index) => <option key={day} value={index}>{day}</option>)}
            </select>
          </label>
          <label>
            <span>Start time <small>Optional</small></span>
            <input name="startTime" type="time" />
          </label>
          <label>
            <span>End time <small>Optional</small></span>
            <input name="endTime" type="time" />
          </label>
        </div>
        <label className="field-stack">
          <span>Note <small>Optional</small></span>
          <textarea maxLength={2000} name="note" placeholder="Example: Flex employee cannot work Thursdays." rows={2} />
        </label>
        <div className="directory-availability-form__actions">
          <button className="primary-action" disabled={pending || localPending} type="submit">
            {submitMutation.isPending ? 'Saving...' : 'Save availability'}
          </button>
        </div>
      </form>

      <div className="directory-availability-list" aria-label="Saved availability rules">
        {employeeRecords.length ? employeeRecords.map((record) => (
          <article className="directory-availability-rule" key={record.id}>
            <div>
              <span className={`status-badge status-badge--${record.approvalStatus}`}>{record.approvalStatus}</span>
              <strong>{availabilitySummary(record)}</strong>
              {record.note ? <small>{record.note}</small> : null}
            </div>
            <button
              aria-label={`Remove availability rule for ${employeeDisplayName(employee)}`}
              className="secondary-button secondary-button--small"
              disabled={localPending}
              onClick={() => cancelMutation.mutate({ id: record.id, note: 'Removed from Directory.' })}
              type="button"
            >
              <Trash2 aria-hidden="true" size={15} />
              Remove
            </button>
          </article>
        )) : (
          <p className="empty-note">No active availability rules are on file for this employee.</p>
        )}
      </div>

      {message ? <div className="form-feedback form-feedback--success" role="status">{message}</div> : null}
      {submitMutation.isError ? <div className="inline-alert" role="alert">{submitMutation.error.message}</div> : null}
      {cancelMutation.isError ? <div className="inline-alert" role="alert">{cancelMutation.error.message}</div> : null}
    </section>
  )
}

function DirectoryProfileModal({
  employee,
  availabilityRecords,
  availabilityPending,
  onClose,
  supervisorName,
}: {
  employee: DirectoryEntry
  availabilityRecords: AvailabilityRecord[]
  availabilityPending: boolean
  onClose: () => void
  supervisorName: string | null
}) {
  const [availabilitySaving, setAvailabilitySaving] = useState(false)

  return (
    <ModalDialog
      busy={availabilitySaving}
      busyLabel="Updating availability..."
      className="modal-dialog--directory-profile"
      description={`${employee.employee_number ?? 'ID pending'} · @${employee.username}`}
      onClose={onClose}
      title={`Directory profile for ${employeeDisplayName(employee)}`}
    >
      <p className="directory-profile-summary">
        Employment: {employmentLabels[employee.employment_type]} · Role: {roleLabels[employee.role]}
      </p>
      <DirectoryProfileSnapshot employee={employee} supervisorName={supervisorName} />
      <DirectoryAvailabilityManager
        employee={employee}
        onPendingChange={setAvailabilitySaving}
        pending={availabilityPending}
        records={availabilityRecords}
      />
    </ModalDialog>
  )
}

export function PeoplePage() {
  const [search, setSearch] = useRecoveredSearch('PeoplePage')
  const [status, setStatus] = useState<'all' | 'active' | 'leave' | 'onboarding'>('active')
  const [scope, setScope] = useState<WorkforceScope | null>(null)
  const [supervisorId, setSupervisorId] = useState('')
  const [pageSize, setPageSize] = useState(10)
  const [page, setPage] = useState(1)
  const [selectedEmployeeId, setSelectedEmployeeId] = useState<string | null>(null)
  const directoryQuery = useQuery({
    queryKey: ['employee-directory'],
    queryFn: getEmployeeDirectory,
    enabled: isSupabaseConfigured,
  })
  const sessionQuery = useQuery({
    queryKey: ['session-context', 'directory'],
    queryFn: getSessionContext,
    enabled: isSupabaseConfigured,
  })
  const canManageProfile = canManageDirectoryProfile(sessionQuery.data)
  const canOpenConversations = sessionHasPermission(sessionQuery.data, 'hr.conversations.view')
  const canReviewAllConversations = sessionHasPermission(sessionQuery.data, 'hr.conversations.review')
  const supervisionQuery = useQuery({
    queryKey: ['supervision-workspace'],
    queryFn: getSupervisionWorkspace,
    enabled: isSupabaseConfigured && sessionQuery.isSuccess,
  })
  const todayKey = format(operationalToday(), 'yyyy-MM-dd')
  const throughKey = format(addDays(operationalToday(), 42), 'yyyy-MM-dd')
  const availabilityQuery = useQuery({
    queryKey: ['availability-workspace', todayKey, throughKey],
    queryFn: () => getAvailabilityWorkspace(todayKey, throughKey),
    enabled: isSupabaseConfigured && canManageProfile,
  })

  const effectiveScope = scope ?? supervisionQuery.data?.defaultScope ?? 'all'
  const onboardingActor = effectiveScope === 'all' && supervisionQuery.isSuccess && sessionQuery.isSuccess
    ? onboardingViewer(sessionQuery.data) : null
  const onboardingOnly = Boolean(onboardingActor && status === 'onboarding')
  const showOnboarding = onboardingOnly || (status !== 'leave' && Boolean(search.trim()))
  const assignmentsByEmployee = useMemo(
    () => new Map((supervisionQuery.data?.assignments ?? []).map((assignment) => [assignment.employeeId, assignment])),
    [supervisionQuery.data?.assignments],
  )
  const filteredEmployees = useMemo(() => {
    const term = search.trim().toLocaleLowerCase()
    return (directoryQuery.data ?? []).filter((employee) => {
      const matchesStatus = employee.status !== 'onboarding' && (status === 'all' || employee.status === status)
      const assignment = assignmentsByEmployee.get(employee.id)
      const matchesScope = effectiveScope === 'all'
        || (effectiveScope === 'mine' && assignment?.supervisorEmployeeId === supervisionQuery.data?.viewerEmployeeId)
        || (effectiveScope === 'unassigned' && !assignment)
        || (effectiveScope === 'supervisor' && assignment?.supervisorEmployeeId === supervisorId)
      const searchable = [
        employeeDisplayName(employee),
        employee.username,
        employee.employee_number,
        employee.job_title,
        ...employee.credentials.filter(item => item.kind === 'guard_license').map(item => item.credential_number),
        roleLabels[employee.role],
      ]
        .filter(Boolean)
        .join(' ')
        .toLocaleLowerCase()
      return matchesStatus && matchesScope && (!term || searchable.includes(term))
    })
  }, [assignmentsByEmployee, directoryQuery.data, effectiveScope, search, status, supervisionQuery.data?.viewerEmployeeId, supervisorId])
  const pageCount = Math.max(1, Math.ceil(filteredEmployees.length / pageSize))
  const safePage = Math.min(page, pageCount)
  const visibleEmployees = filteredEmployees.slice((safePage - 1) * pageSize, safePage * pageSize)

  useEffect(() => {
    setPage(1)
  }, [effectiveScope, pageSize, search, status, supervisorId])
  const selectedEmployee = selectedEmployeeId
    ? directoryQuery.data?.find((employee) => employee.id === selectedEmployeeId) ?? null
    : null
  const selectedAssignment: SupervisorAssignment | null = selectedEmployee
    ? assignmentsByEmployee.get(selectedEmployee.id) ?? null
    : null

  function openEmployee(employeeId: string) {
    setSelectedEmployeeId(employeeId)
    void recordSupervisionExceptionAccess(employeeId, 'directory_profile').catch(() => undefined)
  }

  return (
    <div className="page page--workforce">
      <section className="page-intro workforce-intro">
        <div>
          <p className="eyebrow">Workforce</p>
          <h1>Directory</h1>
          <SygilantRelatedWork workflow="directory" />
          <p className="page-summary">
            One dependable record for identity, login name, employment status, contact details,
            and scheduling availability.
          </p>
        </div>
        <div className="access-note">
          <ShieldAlert aria-hidden="true" size={19} />
          Credential records now live in Licensing Center. Directory updates require authorized access with MFA.
        </div>
      </section>

      {!isSupabaseConfigured ? (
        <DataStatePanel icon={DatabaseZap} title="Directory ready for the secure connection" tone="setup">
          <p>
            Employee information stays hidden until Supabase authentication and the reviewed workbook
            import are connected. The application will not substitute sample people for real records.
          </p>
          <ul>
            <li>System-assigned, permanent usernames</li>
            <li>Scheduling availability controls</li>
            <li>Protected contact and employment information</li>
          </ul>
        </DataStatePanel>
      ) : directoryQuery.isPending ? (
        <DataStatePanel icon={UsersRound} title="Loading the protected directory">
          <p>Checking your role and retrieving the employee records you are permitted to see.</p>
        </DataStatePanel>
      ) : directoryQuery.isError ? (
        <DataStatePanel icon={ShieldAlert} title="Directory unavailable" tone="error">
          <p>{directoryQuery.error.message}</p>
          <p>Sign in with an authorized operations account using MFA.</p>
        </DataStatePanel>
      ) : (
        <>
          <section className="workforce-toolbar" aria-label="Directory controls">
            <label className="search-field search-field--wide">
              <Search aria-hidden="true" size={20} />
              <span className="visually-hidden">Search employees</span>
              <input
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Search name, username, employee number, or BFN"
                type="search"
                value={search}
              />
            </label>
            <label className="select-field">
              <span>Status</span>
              <select
                onChange={(event) => setStatus(event.target.value as typeof status)}
                value={status}
              >
                <option value="active">{onboardingActor ? 'Active + onboarding in search' : 'Active'}</option>
                {onboardingActor && <option value="onboarding">Onboarding</option>}
                <option value="leave">On leave</option>
                <option value="all">Active + on leave</option>
              </select>
            </label>
            <label className="select-field">
              <span>Workforce view</span>
              <select onChange={(event) => {
                if (status === 'onboarding') setStatus('active')
                setScope(event.target.value as WorkforceScope)
              }} value={effectiveScope}>
                <option value="mine">My Employees</option>
                <option value="all">All Employees</option>
                <option value="unassigned">Unassigned</option>
                <option value="supervisor">By Supervisor</option>
              </select>
            </label>
            {effectiveScope === 'supervisor' ? (
              <label className="select-field">
                <span>Supervisor</span>
                <select onChange={(event) => setSupervisorId(event.target.value)} value={supervisorId}>
                  <option value="">Choose supervisor</option>
                  {(supervisionQuery.data?.supervisors ?? []).map((supervisor) => <option key={supervisor.employeeId} value={supervisor.employeeId}>{supervisor.name}</option>)}
                </select>
              </label>
            ) : null}
          </section>

          {onboardingActor && showOnboarding && <DirectoryOnboardingMatches actor={onboardingActor} search={search} />}
          {onboardingOnly ? null : filteredEmployees.length === 0 ? (
            <DataStatePanel icon={UsersRound} title="No active or on-leave employees match these filters">
              <p>Change the search or status filter to see other active workforce records.</p>
            </DataStatePanel>
          ) : (
            <section className="directory-panel" aria-label="Employee directory results">
              <div className="directory-table" role="table" aria-label="Employees">
                <div className="directory-row directory-row--header" role="row">
                  <span role="columnheader">Employee</span>
                  <span role="columnheader">Role</span>
                  <span role="columnheader">Employment</span>
                  <span role="columnheader">Supervisor</span>
                  <span role="columnheader">Contact</span>
                  <span role="columnheader">Status</span>
                  <span role="columnheader">Action</span>
                </div>
                {visibleEmployees.map((employee) => (
                  <div className="directory-row" role="row" key={employee.id}>
                    <div role="cell"><EmployeeIdentity employee={employee} /></div>
                    <div role="cell"><span className="plain-value">{roleLabels[employee.role]}</span></div>
                    <div role="cell"><span className="plain-value">{employmentLabels[employee.employment_type]}</span></div>
                    <div role="cell"><span className="plain-value">{assignmentsByEmployee.get(employee.id)?.supervisorName ?? 'Unassigned'}</span></div>
                    <div role="cell"><ContactSummary employee={employee} /></div>
                    <div role="cell">
                      <span className={`status-badge status-badge--${employee.status}`}>
                        {statusLabels[employee.status]}
                      </span>
                    </div>
                    <div role="cell">
                      <div className="directory-actions">
                        {canOpenConversations && (canReviewAllConversations || assignmentsByEmployee.get(employee.id)?.supervisorEmployeeId === supervisionQuery.data?.viewerEmployeeId) ? (
                          <Link className="secondary-button secondary-button--small" to={`/employee-conversations?employeeId=${encodeURIComponent(employee.id)}`}>
                            <MessageSquareText aria-hidden="true" size={16} />
                            Conversations
                          </Link>
                        ) : null}
                        {canManageProfile ? (
                          <button className="secondary-button secondary-button--small" onClick={() => openEmployee(employee.id)} type="button">
                            <Pencil aria-hidden="true" size={16} />
                            Manage Profile
                          </button>
                        ) : !canManageProfile ? <span className="plain-value">Read only</span> : null}
                      </div>
                    </div>
                  </div>
                ))}
              </div>

              <div className="directory-cards">
                {visibleEmployees.map((employee) => (
                  <article className="employee-card" key={employee.id}>
                    <div className="employee-card__heading">
                      <EmployeeIdentity employee={employee} />
                      <span className={`status-badge status-badge--${employee.status}`}>
                        {statusLabels[employee.status]}
                      </span>
                    </div>
                    <dl>
                      <div><dt>Role</dt><dd>{roleLabels[employee.role]}</dd></div>
                      <div><dt>Employment</dt><dd>{employmentLabels[employee.employment_type]}</dd></div>
                      <div><dt>Supervisor</dt><dd>{assignmentsByEmployee.get(employee.id)?.supervisorName ?? 'Unassigned'}</dd></div>
                      <div><dt>Contact</dt><dd><ContactSummary employee={employee} /></dd></div>
                    </dl>
                    <div className="directory-actions">
                      {canOpenConversations && (canReviewAllConversations || assignmentsByEmployee.get(employee.id)?.supervisorEmployeeId === supervisionQuery.data?.viewerEmployeeId) ? (
                        <Link className="secondary-button secondary-button--small" to={`/employee-conversations?employeeId=${encodeURIComponent(employee.id)}`}>
                          <MessageSquareText aria-hidden="true" size={16} />
                          Conversations
                        </Link>
                      ) : null}
                      {canManageProfile ? (
                        <button className="secondary-button secondary-button--small" onClick={() => openEmployee(employee.id)} type="button">
                          <Pencil aria-hidden="true" size={16} />
                          Manage Profile
                        </button>
                      ) : null}
                    </div>
                  </article>
                ))}
              </div>
            </section>
          )}

          {!onboardingOnly && <p className="results-note">
            <BadgeCheck aria-hidden="true" size={18} />
            Showing {filteredEmployees.length === 0 ? 0 : (safePage - 1) * pageSize + 1}-{Math.min(safePage * pageSize, filteredEmployees.length)} of {filteredEmployees.length} matching active or on-leave records
          </p>}
          {filteredEmployees.length > 0 ? (
            <div className="directory-pagination" aria-label="Employee directory pages">
              <label className="select-field"><span>Rows</span><select onChange={(event) => setPageSize(Number(event.target.value))} value={pageSize}><option value={5}>5</option><option value={10}>10</option><option value={20}>20</option></select></label>
              <span>Page {safePage} of {pageCount}</span>
              <div><button className="secondary-button secondary-button--small" disabled={safePage === 1} onClick={() => setPage((current) => Math.max(1, current - 1))} type="button">Previous</button><button className="secondary-button secondary-button--small" disabled={safePage === pageCount} onClick={() => setPage((current) => Math.min(pageCount, current + 1))} type="button">Next</button></div>
            </div>
          ) : null}
          {selectedEmployee ? (
            <DirectoryProfileModal
              availabilityPending={availabilityQuery.isPending}
              availabilityRecords={availabilityQuery.data?.availability ?? []}
              employee={selectedEmployee}
              onClose={() => setSelectedEmployeeId(null)}
              supervisorName={selectedAssignment?.supervisorName ?? null}
            />
          ) : null}
        </>
      )}
    </div>
  )
}
