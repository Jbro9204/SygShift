import { SygilantRelatedWork } from '../components/SygilantRelatedWork'
import { useRecoveredSearch } from '../hooks/useScopedRecovery'
import { useMemo, useRef, useState, type FormEvent } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  AlertTriangle,
  Archive,
  BookOpenCheck,
  CalendarCheck2,
  ChevronLeft,
  ChevronRight,
  CheckCircle2,
  Download,
  Eye,
  ExternalLink,
  FileCheck2,
  History as HistoryIcon,
  Megaphone,
  Plus,
  Search,
  ShieldAlert,
  Workflow,
} from 'lucide-react'
import { getSessionContext, notifySessionContextChanged } from '../data/auth'
import {
  completeEmployeeAction,
  getEmployeeActionCenter,
  getEmployeeActionComplianceReport,
  getEmployeeActionHistory,
  getRequiredActionCheckpointReport,
  getTrainingCatalog,
  markEmployeeActionViewed,
  publishTrainingVersion,
  actionCalendarDate,
  trainingComplianceCsv,
  type EmployeeActionCenter,
  type EmployeeActionHistoryItem,
  type EmployeeActionHistoryStatus,
  type EmployeeActionHistoryType,
  type TrainingAction,
} from '../data/actionCenter'
import { getScheduleBuilderOptions, scheduleEmployeeName } from '../data/schedule'
import { getSites } from '../data/workforce'
import {
  completeHrAutomationTask,
  getMyHrAutomationTasks,
  markHrAutomationTaskViewed,
  type HrAutomationTask,
} from '../data/hrAutomation'
import { DataStatePanel } from '../components/DataStatePanel'
import { ModalDialog } from '../components/ModalDialog'
import { alignPostNameWithShiftRequirement, formatPersonalShiftRange, shiftRequirementLabel } from '../lib/shiftDisplay'
import { isSupabaseConfigured } from '../lib/supabase'
import { getAssignedTrainingDocument } from '../data/hrSystemImport'
import { ProtectedApiError } from '../data/hrDocuments'
import { requestIdentityVerification } from '../lib/identityVerificationCoordinator'
import {
  getMyGuidedCorrectiveActions,
  respondToMyGuidedCorrectiveAction,
  type CorrectiveActionResponseType,
  type EmployeeCorrectiveAction,
} from '../data/correctiveActions'
import { workforceRoleOptions } from '../lib/workforceRoleAssignment'
import { announcementDisplayText } from '../lib/announcementDisplay'

function formatDate(value: string | null | undefined): string {
  if (!value) return 'No due date'
  return new Intl.DateTimeFormat('en-US', { month: '2-digit', day: '2-digit', year: 'numeric' }).format(new Date(value))
}

function formatDateTime(value: string | null | undefined, timeZone: string): string {
  if (!value) return 'Not yet'
  return new Intl.DateTimeFormat('en-US', {
    month: '2-digit', day: '2-digit', year: 'numeric', hour: 'numeric', minute: '2-digit', timeZone, timeZoneName: 'short',
  }).format(new Date(value))
}

function downloadText(content: string, name: string) {
  const url = URL.createObjectURL(new Blob([content], { type: 'text/csv;charset=utf-8' }))
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = name
  anchor.click()
  URL.revokeObjectURL(url)
}

function ActionStatus({ status }: { status: string }) {
  return <span className={`action-status action-status--${status}`}>{status.replaceAll('_', ' ')}</span>
}

type ActionWorkspaceTab = 'attention' | 'in_progress' | 'history'

function filteredEmployeeActions(data: EmployeeActionCenter, tab: Exclude<ActionWorkspaceTab, 'history'>): EmployeeActionCenter {
  const announcements = data.announcements.filter((item) => tab === 'attention' ? item.status === 'pending' : item.status === 'viewed')
  const training = data.training.filter((item) => tab === 'attention' ? ['assigned', 'overdue'].includes(item.status) : item.status === 'in_progress')
  const schedules = data.schedules.filter((item) => tab === 'attention' ? item.status === 'pending' : item.status === 'viewed')
  return {
    ...data,
    announcements,
    training,
    schedules,
    summary: {
      announcementCount: announcements.length,
      trainingCount: training.length,
      scheduleCount: schedules.length,
    },
  }
}

function HrAutomationActions({
  busyId,
  onOpen,
  tasks,
}: {
  busyId: string | null
  onOpen: (task: HrAutomationTask) => void
  tasks: HrAutomationTask[]
}) {
  if (!tasks.length) return null
  return (
    <section className="panel action-section hr-action-section">
      <div className="section-heading"><div><p className="eyebrow">HR actions</p><h2>Items requiring your response</h2><p>Open an item to review its instructions and record completion.</p></div></div>
      <div className="hr-action-list">
        {tasks.map((task) => (
          <button className="hr-action-item" disabled={busyId === task.id} key={task.id} onClick={() => onOpen(task)} type="button">
            <span className="action-item__icon"><Workflow aria-hidden="true" size={21} /></span>
            <span className="hr-action-item__copy"><strong>{task.title}</strong><small>{task.instructions ?? 'Open this action to review the required next step.'}</small></span>
            <span className={`action-status action-status--${task.status}`}>{task.status}</span>
            <span className="hr-action-item__due">Due {formatDate(task.dueAt)}</span>
          </button>
        ))}
      </div>
    </section>
  )
}

function CorrectiveActionItems({ items, onOpen }: { items: EmployeeCorrectiveAction[]; onOpen: (item: EmployeeCorrectiveAction) => void }) {
  if (!items.length) return null
  return (
    <section className="panel action-section corrective-employee-section">
      <div className="section-heading"><div><p className="eyebrow">Private employment records</p><h2>Corrective actions</h2><p>Review the complete record. You may acknowledge receipt, add a response, dispute it, or decline acknowledgment.</p></div></div>
      <div className="hr-action-list">{items.map((item) => <button className="hr-action-item" key={item.id} onClick={() => onOpen(item)} type="button"><span className="action-item__icon"><ShieldAlert aria-hidden="true" size={21} /></span><span className="hr-action-item__copy"><strong>{item.title}</strong><small>Case #{item.caseNumber} · {item.actionLevel.replaceAll('_', ' ')}</small></span><span className={`action-status action-status--${item.status}`}>{item.status.replaceAll('_', ' ')}</span><span className="hr-action-item__due">Due {formatDate(item.responseDueAt)}</span></button>)}</div>
    </section>
  )
}

function opensInMyLearning(item: TrainingAction) {
  return Boolean(item.cycleOn || item.interactive)
}

function TrainingMaterial({ item }: { item: TrainingAction }) {
  if (!item.contentUrl) return null
  const protectedMatch = item.contentUrl.match(/^\/api\/v1\/training\/documents\/([0-9a-f-]{36})$/i)
  if (protectedMatch) return <ProtectedTrainingMaterial documentId={protectedMatch[1]} />
  return (
    <a className="secondary-button secondary-button--small" href={item.contentUrl} rel="noreferrer" target="_blank">
      <ExternalLink aria-hidden="true" size={16} />
      Open {item.contentType.replace('_', ' ')}
    </a>
  )
}

function ProtectedTrainingMaterial({documentId}:{documentId:string}){
  const [error,setError]=useState('')
  const mutation=useMutation({mutationFn:()=>getAssignedTrainingDocument(documentId),onSuccess:(blob)=>{const url=URL.createObjectURL(blob);window.open(url,'_blank','noopener,noreferrer');setTimeout(()=>URL.revokeObjectURL(url),60_000)},onError:(reason)=>setError(reason instanceof Error?reason.message:'The training PDF could not be opened.')})
  return <div className="training-material-action"><button className="secondary-button secondary-button--small" disabled={mutation.isPending} onClick={()=>{setError('');mutation.mutate()}} type="button"><ExternalLink aria-hidden="true" size={16}/>{mutation.isPending?'Opening PDF…':'Open training PDF'}</button>{error?<small className="form-error">{error}</small>:null}</div>
}

function EmployeeActions({ data, employeeTimeZone, busyId, emptyCopy, onOpen, onComplete, showEmpty = true }: {
  data: EmployeeActionCenter
  employeeTimeZone: string
  busyId: string | null
  emptyCopy: { title: string; body: string }
  onOpen: (type: 'announcement' | 'training' | 'schedule', id: string) => void
  onComplete: (type: 'announcement' | 'training' | 'schedule', id: string, attestation?: string) => void
  showEmpty?: boolean
}) {
  const empty = data.summary.announcementCount + data.summary.trainingCount + data.summary.scheduleCount === 0
  if (empty) {
    if (!showEmpty) return null
    return (
      <section className="panel action-center-empty">
        <CheckCircle2 aria-hidden="true" size={34} />
        <h2>{emptyCopy.title}</h2>
        <p>{emptyCopy.body}</p>
      </section>
    )
  }

  return (
    <div className="action-center-sections">
      {data.announcements.length ? (
        <section className="panel action-section">
          <div className="section-heading"><div><p className="eyebrow">Announcements</p><h2>Required reading</h2></div></div>
          <div className="action-item-list">
            {data.announcements.map((item) => (
              <article className="action-item" key={item.id} onClick={() => onOpen('announcement', item.id)}>
                <div className="action-item__icon"><Megaphone aria-hidden="true" size={22} /></div>
                <div className="action-item__body">
                  <div className="action-item__title"><h3>{announcementDisplayText(item.title)}</h3><ActionStatus status={item.status} /></div>
                  <p>{announcementDisplayText(item.body)}</p>
                  <small>Version {item.version} · Due {formatDate(item.dueAt)} · Viewed {formatDateTime(item.viewedAt, employeeTimeZone)}</small>
                </div>
                <button className="primary-action" disabled={busyId === item.id} onClick={(event) => {
                  event.stopPropagation()
                  onComplete('announcement', item.id)
                }} type="button">
                  {busyId === item.id ? 'Saving…' : 'I acknowledge that I have received and reviewed this announcement.'}
                </button>
              </article>
            ))}
          </div>
        </section>
      ) : null}

      {data.training.length ? (
        <section className="panel action-section">
          <div className="section-heading"><div><p className="eyebrow">Training</p><h2>Assigned training</h2></div></div>
          <div className="action-item-list">
            {data.training.map((item) => {
              const inLearning = opensInMyLearning(item)
              return (
                <article className="action-item action-item--training" key={item.id} onClick={inLearning ? undefined : () => onOpen('training', item.id)}>
                  <div className="action-item__icon"><BookOpenCheck aria-hidden="true" size={22} /></div>
                  <div className="action-item__body">
                    <div className="action-item__title"><h3>{item.title}</h3><ActionStatus status={item.status} /></div>
                    {item.description ? <p>{item.description}</p> : null}
                    {inLearning ? <p>Open My Learning and select this course to continue.</p>
                      : item.instructions ? <div className="action-instructions">{item.instructions}</div> : null}
                    <small>
                      Version {item.version} · {item.cycleOn ? 'Cycle ' + actionCalendarDate(item.cycleOn) : 'Effective ' + actionCalendarDate(item.effectiveOn)}
                      {' · '}{item.dueAt ? 'Due ' + formatDate(item.dueAt) : 'No due date'}
                    </small>
                    {!inLearning ? <TrainingMaterial item={item} /> : null}
                  </div>
                  {inLearning ? (
                    <a className="primary-action" href="https://sygilant.us/hr/learning" target="_blank" rel="noopener noreferrer" aria-label={`Open in Sygilant: ${item.title} (new tab)`}>
                      Open in Sygilant <ExternalLink aria-hidden="true" size={16} />
                    </a>
                  ) : <button className="primary-action" disabled={busyId === item.id} onClick={(event) => {
                    event.stopPropagation()
                    onComplete('training', item.id, 'I completed and reviewed this training.')
                  }} type="button">
                    {busyId === item.id ? 'Saving…' : 'I completed and reviewed this training.'}
                  </button>}
                </article>
              )
            })}
          </div>
        </section>
      ) : null}

      {data.schedules.length ? (
        <section className="panel action-section">
          <div className="section-heading"><div><p className="eyebrow">Schedules</p><h2>Published schedules to review</h2></div></div>
          <div className="action-item-list">
            {data.schedules.map((item) => (
              <article className="action-item" key={item.id} onClick={() => onOpen('schedule', item.id)}>
                <div className="action-item__icon"><CalendarCheck2 aria-hidden="true" size={22} /></div>
                <div className="action-item__body">
                  <div className="action-item__title"><h3>Week of {actionCalendarDate(item.weekStartsOn)}</h3><ActionStatus status={item.status} /></div>
                  <p>Published revision {item.scheduleRevision} on {formatDateTime(item.publishedAt, employeeTimeZone)}.</p>
                  <div className="schedule-ack-shifts">
                    {item.shifts.map((shift) => (
                      <div key={shift.shiftId}>
                        <strong>{formatPersonalShiftRange(shift.startsAt, shift.endsAt, shift.timeZone, employeeTimeZone)}</strong>
                        <span>{shift.siteName ?? shift.eventName ?? 'Assigned location'}{shift.postName ? ` · ${alignPostNameWithShiftRequirement(shift.postName, shift.requiresArmed)}` : ''} · {shiftRequirementLabel(shift.requiresArmed)}</span>
                      </div>
                    ))}
                  </div>
                </div>
                <button className="primary-action" disabled={busyId === item.id} onClick={(event) => {
                  event.stopPropagation()
                  onComplete('schedule', item.id)
                }} type="button">
                  {busyId === item.id ? 'Saving…' : 'Acknowledge Schedule'}
                </button>
              </article>
            ))}
          </div>
        </section>
      ) : null}
    </div>
  )
}

function historyTypeLabel(type: EmployeeActionHistoryType): string {
  if (type === 'hr_task') return 'HR task'
  return type[0].toUpperCase() + type.slice(1)
}

function historyResolutionLabel(item: EmployeeActionHistoryItem): string {
  if (item.resolutionSource === 'system') return 'Resolved automatically by SygShift'
  if (item.resolutionSource === 'manager') return 'Resolved by an authorized manager'
  return 'Resolved by the employee'
}

function scheduleHistoryLocations(item: EmployeeActionHistoryItem): string[] {
  if (item.actionType !== 'schedule' || !Array.isArray(item.metadata.shifts)) return []
  const locations = item.metadata.shifts.flatMap((shift) => {
    if (!shift || typeof shift !== 'object') return []
    const record = shift as Record<string, unknown>
    const site = typeof record.siteName === 'string' ? record.siteName : typeof record.eventName === 'string' ? record.eventName : 'Assigned location'
    const post = typeof record.postName === 'string' ? record.postName : null
    const requiresArmed = typeof record.requiresArmed === 'boolean' ? record.requiresArmed : null
    const displayPost = post && requiresArmed !== null ? alignPostNameWithShiftRequirement(post, requiresArmed) : post
    return [displayPost ? `${site} · ${displayPost}` : site]
  })
  return [...new Set(locations)]
}

function ActionHistoryDetails({ item, onClose, employeeTimeZone }: { employeeTimeZone: string; item: EmployeeActionHistoryItem; onClose: () => void }) {
  const locations = scheduleHistoryLocations(item)
  return (
    <ModalDialog className="modal-dialog--action-history" description="This is a read-only audit record. Corrections create a new linked action instead of changing this outcome." onClose={onClose} title={item.actionType === 'announcement' ? announcementDisplayText(item.title) : item.title}>
      <div className="action-history-detail">
        <div className="action-history-detail__status"><ActionStatus status={item.status} /><span>{historyResolutionLabel(item)}</span></div>
        <dl>
          <div><dt>Employee</dt><dd>{item.employeeName}</dd></div>
          <div><dt>Action type</dt><dd>{historyTypeLabel(item.actionType)}</dd></div>
          <div><dt>Assigned</dt><dd>{formatDateTime(item.assignedAt, employeeTimeZone)}</dd></div>
          <div><dt>Viewed</dt><dd>{formatDateTime(item.viewedAt, employeeTimeZone)}</dd></div>
          <div><dt>Resolved</dt><dd>{formatDateTime(item.resolvedAt, employeeTimeZone)}</dd></div>
          <div><dt>Resolved by</dt><dd>{item.resolvedByName ?? 'SygShift automation'}</dd></div>
          {item.dueAt ? <div><dt>Due</dt><dd>{formatDateTime(item.dueAt, employeeTimeZone)}</dd></div> : null}
          {item.contextLabel ? <div><dt>Record context</dt><dd>{item.contextLabel}</dd></div> : null}
        </dl>
        {item.description ? <section><p className="eyebrow">Original details</p><p>{item.actionType === 'announcement' ? announcementDisplayText(item.description) : item.description}</p></section> : null}
        {locations.length ? <section><p className="eyebrow">Site / post</p><ul>{locations.map((location) => <li key={location}>{location}</li>)}</ul></section> : null}
        <section><p className="eyebrow">Resolution record</p><p>{item.resolutionNote ?? historyResolutionLabel(item)}</p></section>
      </div>
    </ModalDialog>
  )
}

function ActionHistoryWorkspace({ canViewTeam, employeeTimeZone }: { employeeTimeZone: string; canViewTeam: boolean }) {
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState<5 | 10 | 20>(10)
  const [search, setSearch] = useRecoveredSearch('ActionCenterPage-1')
  const [actionType, setActionType] = useState<'all' | EmployeeActionHistoryType>('all')
  const [status, setStatus] = useState<'all' | EmployeeActionHistoryStatus>('all')
  const [fromDate, setFromDate] = useState('')
  const [throughDate, setThroughDate] = useState('')
  const [scope, setScope] = useState<'self' | 'team'>('self')
  const [selected, setSelected] = useState<EmployeeActionHistoryItem | null>(null)
  const historyQuery = useQuery({
    queryKey: ['employee-action-history', page, pageSize, search, actionType, status, fromDate, throughDate, scope],
    refetchOnMount: 'always',
    queryFn: () => getEmployeeActionHistory({ page, pageSize, search, actionType, status, fromDate, throughDate, scope }),
  })
  const updateFilter = (callback: () => void) => { callback(); setPage(1) }
  const totalPages = historyQuery.data?.page.totalPages ?? 0

  return (
    <>
      <section className="panel action-history-workspace">
        <div className="section-heading"><div><p className="eyebrow">Audit history</p><h2>Completed Action Center records</h2><p>Completed work leaves the active queue but remains permanently traceable here.</p></div></div>
        <div className="action-history-filters">
          <label className="action-history-search"><span>Search history</span><div><Search aria-hidden="true" size={18} /><input onChange={(event) => updateFilter(() => setSearch(event.target.value))} placeholder="Employee, action, note, or context" value={search} /></div></label>
          {canViewTeam ? <label><span>Records</span><select onChange={(event) => updateFilter(() => setScope(event.target.value as 'self' | 'team'))} value={scope}><option value="self">My history</option><option value="team">Authorized team history</option></select></label> : null}
          <label><span>Action type</span><select onChange={(event) => updateFilter(() => setActionType(event.target.value as 'all' | EmployeeActionHistoryType))} value={actionType}><option value="all">All actions</option><option value="announcement">Announcements</option><option value="training">Training</option><option value="schedule">Schedules</option><option value="hr_task">HR tasks</option></select></label>
          <label><span>Outcome</span><select onChange={(event) => updateFilter(() => setStatus(event.target.value as 'all' | EmployeeActionHistoryStatus))} value={status}><option value="all">All outcomes</option><option value="acknowledged">Acknowledged</option><option value="completed">Completed</option><option value="superseded">Superseded</option><option value="cancelled">Cancelled</option><option value="expired">Expired</option></select></label>
          <label><span>Resolved from</span><input onChange={(event) => updateFilter(() => setFromDate(event.target.value))} type="date" value={fromDate} /></label>
          <label><span>Resolved through</span><input onChange={(event) => updateFilter(() => setThroughDate(event.target.value))} type="date" value={throughDate} /></label>
        </div>
        {historyQuery.isPending ? <DataStatePanel icon={HistoryIcon} title="Loading Action Center history"><p>Retrieving completed records from the protected audit sources.</p></DataStatePanel> : null}
        {historyQuery.isError ? <div className="inline-alert" role="alert">{historyQuery.error.message}</div> : null}
        {historyQuery.data && !historyQuery.data.items.length ? <div className="action-history-empty"><Archive aria-hidden="true" size={28} /><div><strong>No completed actions match these filters.</strong><span>Change the filters or return after an assigned action is resolved.</span></div></div> : null}
        {historyQuery.data?.items.length ? <div className="action-history-list">{historyQuery.data.items.map((item) => (
          <article key={`${item.actionType}-${item.id}`}>
            <div className="action-history-list__main"><span className="action-history-type">{historyTypeLabel(item.actionType)}</span><strong>{item.actionType === 'announcement' ? announcementDisplayText(item.title) : item.title}</strong><small>{item.employeeName} · {item.contextLabel ?? 'Action Center record'}</small></div>
            <div><span>Outcome</span><ActionStatus status={item.status} /></div>
            <div><span>Resolved</span><strong>{formatDateTime(item.resolvedAt, employeeTimeZone)}</strong><small>{item.resolvedByName ?? 'SygShift automation'}</small></div>
            <button className="secondary-button" onClick={() => setSelected(item)} type="button"><Eye aria-hidden="true" size={16} />View details</button>
          </article>
        ))}</div> : null}
        <div className="compact-pagination action-history-pagination">
          <span>Page {totalPages === 0 ? 0 : historyQuery.data?.page.number ?? page} of {totalPages} · {historyQuery.data?.page.total ?? 0} records</span>
          <label className="compact-page-size"><span>Rows</span><select onChange={(event) => { setPageSize(Number(event.target.value) as 5 | 10 | 20); setPage(1) }} value={pageSize}><option value="5">5</option><option value="10">10</option><option value="20">20</option></select></label>
          <button className="secondary-button" disabled={page <= 1 || historyQuery.isFetching} onClick={() => setPage((value) => value - 1)} type="button"><ChevronLeft aria-hidden="true" size={16} />Previous</button>
          <button className="secondary-button" disabled={page >= totalPages || historyQuery.isFetching} onClick={() => setPage((value) => value + 1)} type="button">Next<ChevronRight aria-hidden="true" size={16} /></button>
        </div>
      </section>
      {selected ? <ActionHistoryDetails employeeTimeZone={employeeTimeZone} item={selected} onClose={() => setSelected(null)} /> : null}
    </>
  )
}

function RequiredActionsTeamQueue() {
  const [search, setSearch] = useRecoveredSearch('ActionCenterPage-2')
  const reportQuery = useQuery({
    queryFn: () => getRequiredActionCheckpointReport({ page: 1, pageSize: 10, search }),
    queryKey: ['required-action-checkpoint-report', search],
  })

  return (
    <section className="panel required-actions-team-report">
      <div className="section-heading"><div><p className="eyebrow">Required-action checkpoint</p><h2>Outstanding employee actions</h2><p>Only employees and action details within your authorized management scope are shown.</p></div><button className="secondary-button" disabled={reportQuery.isFetching} onClick={() => void reportQuery.refetch()} type="button">Refresh</button></div>
      <label className="required-actions-team-report__search"><Search aria-hidden="true" size={17} /><span className="sr-only">Search outstanding actions</span><input onChange={(event) => setSearch(event.target.value)} placeholder="Search employee, number, action, or type" value={search} /></label>
      {reportQuery.isPending ? <p>Loading outstanding required actions…</p> : null}
      {reportQuery.isError ? <div className="inline-alert" role="alert">{reportQuery.error.message}</div> : null}
      {reportQuery.data ? <>
        <div className="action-report-grid"><article><span>Pending</span><strong>{reportQuery.data.summary.pending}</strong></article><article><span>Overdue</span><strong>{reportQuery.data.summary.overdue}</strong></article><article><span>Critical</span><strong>{reportQuery.data.summary.critical}</strong></article><article><span>Unreachable</span><strong>{reportQuery.data.summary.unreachable}</strong></article></div>
        {reportQuery.data.items.length ? <div className="required-actions-team-report__list">{reportQuery.data.items.map((item) => <article key={`${item.actionType}-${item.id}`}><div><strong>{item.employeeName}</strong><span>{item.employeeNumber ?? 'No employee number'} · {item.contactState}</span></div><div><strong>{item.title}</strong><span>{item.actionType.replaceAll('_', ' ')} · {item.authoritativeVersion}</span></div><div><strong>{item.status}</strong><span>{item.priority} priority · {formatDate(item.dueAt)}</span></div></article>)}</div> : <p className="my-documents-empty">No outstanding required actions match this search.</p>}
        <small>Showing {reportQuery.data.items.length} of {reportQuery.data.page.total} active requirements.</small>
      </> : null}
    </section>
  )
}

function TrainingEditor({ onClose, onPublished }: { onClose: () => void; onPublished: () => void }) {
  const [error, setError] = useState<string | null>(null)
  const catalogQuery = useQuery({ queryKey: ['training-catalog'], queryFn: getTrainingCatalog })
  const optionsQuery = useQuery({ queryKey: ['schedule-builder-options'], queryFn: getScheduleBuilderOptions })
  const sitesQuery = useQuery({ queryKey: ['sites'], queryFn: getSites })
  const mutation = useMutation({
    mutationFn: publishTrainingVersion,
    onSuccess: onPublished,
    onError: (nextError: Error) => setError(nextError.message),
  })

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const selected = String(form.get('courseId') ?? '')
    mutation.mutate({
      courseId: selected || null,
      code: String(form.get('code') ?? ''),
      title: String(form.get('title') ?? ''),
      description: String(form.get('description') ?? ''),
      contentType: String(form.get('contentType') ?? 'written') as TrainingAction['contentType'],
      contentUrl: String(form.get('contentUrl') ?? ''),
      instructions: String(form.get('instructions') ?? ''),
      effectiveOn: String(form.get('effectiveOn') ?? ''),
      dueAt: String(form.get('dueAt') ?? '') || null,
      employeeIds: form.getAll('employeeIds').map(String),
      roles: form.getAll('roles').map(String) as never,
      siteIds: form.getAll('siteIds').map(String),
      states: String(form.get('states') ?? '').split(',').map((value) => value.trim().toUpperCase()).filter(Boolean),
    })
  }

  return (
    <ModalDialog busy={mutation.isPending} busyLabel="Publishing training…" className="modal-dialog--training" description="Create a new course or publish a new immutable version of an existing course." onClose={onClose} title="Publish training">
      <form className="training-editor" onSubmit={submit}>
        <label className="form-field form-field--wide"><span>Training record</span><select name="courseId"><option value="">New training item</option>{catalogQuery.data?.map((item) => <option key={item.courseId} value={item.courseId}>{item.title} · version {item.currentVersion}</option>)}</select></label>
        <label className="form-field"><span>Code</span><input name="code" placeholder="Example: CA-BATON-01" required /></label>
        <label className="form-field"><span>Title</span><input name="title" required /></label>
        <label className="form-field"><span>Material type</span><select name="contentType"><option value="written">Written instructions</option><option value="document">Document</option><option value="video">Video</option><option value="external_link">External link</option></select></label>
        <label className="form-field"><span>Material link</span><input name="contentUrl" placeholder="https://…" type="url" /></label>
        <label className="form-field"><span>Effective date</span><input name="effectiveOn" required type="date" /></label>
        <label className="form-field"><span>Due date and time</span><input name="dueAt" type="datetime-local" /></label>
        <label className="form-field form-field--wide"><span>Description</span><textarea name="description" rows={3} /></label>
        <label className="form-field form-field--wide"><span>Completion instructions</span><textarea name="instructions" required rows={4} /></label>
        <fieldset className="training-audience"><legend>Assign by role</legend>{workforceRoleOptions.map((role) => <label className="check-field" key={role.value}><input name="roles" type="checkbox" value={role.value} />{role.label}</label>)}</fieldset>
        <label className="form-field"><span>Assign specific employees</span><select multiple name="employeeIds" size={6}>{optionsQuery.data?.employees.map((employee) => <option key={employee.id} value={employee.id}>{scheduleEmployeeName(employee)}{employee.employee_number ? ` · ${employee.employee_number}` : ''}</option>)}</select></label>
        <label className="form-field"><span>Assign scheduled sites</span><select multiple name="siteIds" size={6}>{sitesQuery.data?.filter((site) => site.active).map((site) => <option key={site.id} value={site.id}>{site.code ? `${site.code} · ` : ''}{site.name}</option>)}</select></label>
        <label className="form-field form-field--wide"><span>Assign employee states</span><input name="states" placeholder="CA, CO" /></label>
        <p className="form-help form-field--wide">At least one employee, role, site, or state audience is required. Publishing an existing training item creates a new version and supersedes incomplete prior assignments.</p>
        {error ? <div className="inline-alert form-field--wide" role="alert">{error}</div> : null}
        <div className="modal-actions form-field--wide"><button className="secondary-button" onClick={onClose} type="button">Cancel</button><button className="primary-action" type="submit"><Plus aria-hidden="true" size={17} />Publish training</button></div>
      </form>
    </ModalDialog>
  )
}

export function ActionCenterPage() {
  const queryClient = useQueryClient()
  const [tab, setTab] = useState<ActionWorkspaceTab>(() =>
    new URLSearchParams(window.location.search).get('tab') === 'in_progress' ? 'in_progress' : 'attention')
  const [trainingOpen, setTrainingOpen] = useState(false)
  const [selectedHrTask, setSelectedHrTask] = useState<HrAutomationTask | null>(null)
  const [selectedCorrectiveAction, setSelectedCorrectiveAction] = useState<EmployeeCorrectiveAction | null>(null)
  const [correctiveResponseType, setCorrectiveResponseType] = useState<CorrectiveActionResponseType>('acknowledged_receipt')
  const [correctiveStatement, setCorrectiveStatement] = useState('')
  const [correctiveError, setCorrectiveError] = useState<string | null>(null)
  const [hrCompletionNote, setHrCompletionNote] = useState('')
  const [hrTaskError, setHrTaskError] = useState<string | null>(null)
  const sessionQuery = useQuery({ queryKey: ['session-context'], queryFn: getSessionContext, enabled: isSupabaseConfigured })
  const actionKey = ['employee-action-center', 'self', sessionQuery.data?.employeeId, sessionQuery.data?.accessGeneration]
  const actionQuery = useQuery({
    queryKey: actionKey, queryFn: getEmployeeActionCenter, enabled: isSupabaseConfigured && sessionQuery.isSuccess,
    // A second tab may have completed a course even inside our normal 30-second cache window.
    refetchOnWindowFocus: query => query.state.data?.training.some(opensInMyLearning) ? 'always' : false,
  })
  const hrTasksQuery = useQuery({
    queryKey: ['hr-automation-actions', sessionQuery.data?.employeeId],
    queryFn: ({ signal }) => getMyHrAutomationTasks(signal),
    enabled: isSupabaseConfigured && sessionQuery.isSuccess,
    retry: false,
    refetchOnWindowFocus: 'always',
  })
  const needsHrVerification = hrTasksQuery.error instanceof ProtectedApiError && hrTasksQuery.error.code === 'recent_hr_mfa_required'
  const hrVerificationWindowFailed = hrTasksQuery.error instanceof ProtectedApiError && hrTasksQuery.error.code === 'hr_mfa_window_failed'
  const verification = useMutation({
    mutationFn: () => requestIdentityVerification('hr'),
    onSuccess: async () => { await hrTasksQuery.refetch() },
    retry: false,
  })
  const correctiveQuery = useQuery({ queryKey: ['my-guided-corrective-actions', sessionQuery.data?.employeeId], queryFn: getMyGuidedCorrectiveActions, enabled: isSupabaseConfigured && sessionQuery.isSuccess, retry: false })
  const allSourcesReady = hrTasksQuery.isSuccess && correctiveQuery.isSuccess
  const canManage = Boolean(sessionQuery.data?.permissions.includes('training.manage'))
  const canReport = Boolean(sessionQuery.data?.permissions.some((permission) => ['training.export', 'schedule.acknowledgments.manage', 'announcements.acknowledgments.manage'].includes(permission)))
  const canViewTeamHistory = Boolean(sessionQuery.data?.hasMfa && sessionQuery.data.permissions.some((permission) => ['announcements.acknowledgments.manage', 'training.manage', 'schedule.acknowledgments.manage', 'hr.automation.manage'].includes(permission)))
  const reportQuery = useQuery({
    queryKey: ['employee-action-report'], queryFn: getEmployeeActionComplianceReport, enabled: isSupabaseConfigured && canReport,
    refetchOnWindowFocus: actionQuery.data?.training.some(opensInMyLearning) ? 'always' : false,
  })
  const [busyId, setBusyId] = useState<string | null>(null)
  const pendingNotices = useRef(new Set<string>())

  const mutation = useMutation({
    retry: false,
    networkMode: 'always',
    mutationFn: async ({ type, id, attestation, viewed }: { type: 'announcement' | 'training' | 'schedule'; id: string; attestation?: string; viewed?: boolean }) => {
      if (viewed) return markEmployeeActionViewed(type, id)
      const result = await completeEmployeeAction(type, id, attestation)
      if (type === 'announcement' && result.announcements.some(item => item.id === id)) {
        throw new Error('The acknowledgment was not confirmed. Check your current notices before trying again.')
      }
      return result
    },
    onMutate: ({ id }) => setBusyId(id),
    onSuccess: async (data, variables) => {
      // Concurrent acknowledgments can return snapshots in reverse order.
      // Apply only this notice's receipt; never restore a different notice.
      queryClient.setQueryData<EmployeeActionCenter>(actionKey, current => {
        if (!current) return undefined
        if (variables.type !== 'announcement') return data
        const updated = data.announcements.find(row => row.id === variables.id)
        const announcements = current.announcements.flatMap(row =>
          row.id !== variables.id ? [row] : updated ? [updated] : [])
        return { ...current, announcements, summary: { ...current.summary, announcementCount: announcements.length } }
      })
      await Promise.all([
        ...(variables.type === 'schedule' ? [queryClient.invalidateQueries({ queryKey: ['employee-action-center', 'schedule'] })] : []),
        queryClient.invalidateQueries({ queryKey: ['required-action-checkpoint'] }),
        queryClient.invalidateQueries({ queryKey: ['employee-action-history'] }),
        queryClient.invalidateQueries({ queryKey: ['employee-action-report'] }),
      ])
      if (!variables.viewed) notifySessionContextChanged()
    },
    onError: async (_, variables) => {
      if (variables.type === 'announcement' && !variables.viewed) {
        await Promise.all([
          queryClient.invalidateQueries({ queryKey: actionKey, exact: true }),
          queryClient.invalidateQueries({ queryKey: ['required-action-checkpoint', sessionQuery.data?.employeeId] }),
          queryClient.invalidateQueries({ queryKey: ['employee-action-history'] }),
          queryClient.invalidateQueries({ queryKey: ['employee-action-report'] }),
        ])
      }
    },
    onSettled: (_, _error, variables) => {
      if (variables.type === 'announcement' && !variables.viewed) pendingNotices.current.delete(variables.id)
      setBusyId(null)
    },
  })

  function completeAction(type: 'announcement' | 'training' | 'schedule', id: string, attestation?: string) {
    // React Query updates busyId asynchronously. Guard same-turn confirmation
    // taps across both action tabs without blocking a different notice.
    if (type === 'announcement') {
      if (pendingNotices.current.has(id)) return
      pendingNotices.current.add(id)
    }
    mutation.mutate({ type, id, attestation })
  }

  function openAction(type: 'announcement' | 'training' | 'schedule', id: string) {
    if (type !== 'announcement' || !pendingNotices.current.has(id)) mutation.mutate({ type, id, viewed: true })
  }

  const hrTaskMutation = useMutation({
    mutationFn: ({ taskId, note }: { taskId: string; note: string }) => completeHrAutomationTask(taskId, note),
    onMutate: ({ taskId }) => {
      setBusyId(taskId)
      setHrTaskError(null)
    },
    onSuccess: async () => {
      setSelectedHrTask(null)
      setHrCompletionNote('')
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['required-action-checkpoint'] }),
        queryClient.invalidateQueries({ queryKey: ['hr-automation-actions'] }),
        queryClient.invalidateQueries({ queryKey: ['employee-action-history'] }),
      ])
      notifySessionContextChanged()
    },
    onError: (error: Error) => setHrTaskError(error.message),
    onSettled: () => setBusyId(null),
  })

  const correctiveMutation = useMutation({
    mutationFn: ({ id, responseType, statement }: { id: string; responseType: CorrectiveActionResponseType; statement: string | null }) => respondToMyGuidedCorrectiveAction(id, responseType, statement),
    onMutate: ({ id }) => { setBusyId(id); setCorrectiveError(null) },
    onSuccess: async () => {
      setSelectedCorrectiveAction(null)
      setCorrectiveResponseType('acknowledged_receipt')
      setCorrectiveStatement('')
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['required-action-checkpoint'] }),
        queryClient.invalidateQueries({ queryKey: ['my-guided-corrective-actions'] }),
        queryClient.invalidateQueries({ queryKey: ['guided-corrective-actions'] }),
      ])
      notifySessionContextChanged()
    },
    onError: (nextError: Error) => setCorrectiveError(nextError.message),
    onSettled: () => setBusyId(null),
  })

  async function openHrTask(task: HrAutomationTask) {
    setSelectedHrTask(task)
    setHrCompletionNote('')
    setHrTaskError(null)
    if (task.status === 'open') {
      try {
        await markHrAutomationTaskViewed(task.id)
        await queryClient.invalidateQueries({ queryKey: ['hr-automation-actions'] })
      } catch (error) {
        setHrTaskError(error instanceof Error ? error.message : 'The HR action could not be opened.')
      }
    }
  }

  const summary = useMemo(() => actionQuery.data?.summary, [actionQuery.data])
  const attentionActions = useMemo(() => actionQuery.data ? filteredEmployeeActions(actionQuery.data, 'attention') : null, [actionQuery.data])
  const inProgressActions = useMemo(() => actionQuery.data ? filteredEmployeeActions(actionQuery.data, 'in_progress') : null, [actionQuery.data])
  const hrTasks = hrTasksQuery.isSuccess ? hrTasksQuery.data.tasks : []
  const correctiveActions = correctiveQuery.isSuccess ? correctiveQuery.data.items : []
  const attentionHrTasks = hrTasks.filter((task) => task.status === 'open')
  const inProgressHrTasks = hrTasks.filter((task) => task.status === 'viewed')
  const attentionCorrectiveActions = correctiveActions.filter((item) => item.status === 'delivered')
  const inProgressCorrectiveActions = correctiveActions.filter((item) => item.status === 'employee_responded')
  const attentionCount = (attentionActions?.summary.announcementCount ?? 0) + (attentionActions?.summary.trainingCount ?? 0) + (attentionActions?.summary.scheduleCount ?? 0) + attentionHrTasks.length + attentionCorrectiveActions.length
  const inProgressCount = (inProgressActions?.summary.announcementCount ?? 0) + (inProgressActions?.summary.trainingCount ?? 0) + (inProgressActions?.summary.scheduleCount ?? 0) + inProgressHrTasks.length + inProgressCorrectiveActions.length

  if (!isSupabaseConfigured) return <DataStatePanel icon={AlertTriangle} title="Action Center needs the secure connection" tone="setup"><p>Connect Supabase to load employee actions.</p></DataStatePanel>
  if (sessionQuery.isError || actionQuery.isError) return <DataStatePanel icon={AlertTriangle} title="Action Center unavailable" tone="error"><p>{sessionQuery.error?.message ?? actionQuery.error?.message}</p><button type="button" className="secondary-button" onClick={() => void (sessionQuery.isError ? sessionQuery.refetch() : actionQuery.refetch())}>Try again</button></DataStatePanel>
  if (sessionQuery.isPending || actionQuery.isPending) return <DataStatePanel icon={FileCheck2} title="Loading Action Center"><p>Checking required employee actions.</p></DataStatePanel>

  return (
    <div className="page page--action-center">
      <section className="page-intro workforce-intro"><div><p className="eyebrow">Employee actions</p><h1>Action Center</h1><p className="page-summary">Review required announcements, assigned training, and published schedule updates in one clear workspace.</p><SygilantRelatedWork workflow="actions" /></div>{canManage ? <button className="primary-action" onClick={() => setTrainingOpen(true)} type="button"><Plus aria-hidden="true" size={18} />Publish training</button> : null}</section>
      <section className="action-summary" aria-label="Pending actions"><article><Megaphone aria-hidden="true" size={20} /><span>Announcements</span><strong>{summary?.announcementCount ?? 0}</strong></article><article><BookOpenCheck aria-hidden="true" size={20} /><span>Training</span><strong>{summary?.trainingCount ?? 0}</strong></article><article><CalendarCheck2 aria-hidden="true" size={20} /><span>Schedules</span><strong>{summary?.scheduleCount ?? 0}</strong></article></section>
      <nav className="action-center-tabs" aria-label="Action Center views">
        <button aria-current={tab === 'attention' ? 'page' : undefined} className={tab === 'attention' ? 'is-active' : ''} onClick={() => setTab('attention')} type="button">Needs Attention<span>{attentionCount}</span></button>
        <button aria-current={tab === 'in_progress' ? 'page' : undefined} className={tab === 'in_progress' ? 'is-active' : ''} onClick={() => setTab('in_progress')} type="button">In Progress<span>{inProgressCount}</span></button>
        <button aria-current={tab === 'history' ? 'page' : undefined} className={tab === 'history' ? 'is-active' : ''} onClick={() => setTab('history')} type="button"><HistoryIcon aria-hidden="true" size={17} />History</button>
      </nav>
      {tab !== 'history' && mutation.isError ? <div className="inline-alert" role="alert">{mutation.error.message}</div> : null}
      {tab !== 'history' && !allSourcesReady ? (
        <section className="panel" aria-label="Additional actions">
          <p role="status">Counts include loaded actions only. You can continue reviewing the items below.</p>
          {hrTasksQuery.isPending ? <p>Checking HR actions…</p> : null}
          {hrTasksQuery.isError ? <div className="inline-alert">
            {needsHrVerification ? 'Verify your identity to see private HR actions.'
              : hrVerificationWindowFailed ? 'HR verification could not be checked. Required announcements, schedules, and training remain available. Retry HR actions.'
              : 'HR actions could not be loaded.'}
            <button className="secondary-button" type="button" disabled={verification.isPending || hrTasksQuery.isFetching}
              onClick={() => needsHrVerification ? verification.mutate() : void hrTasksQuery.refetch()}>
              {verification.isPending || hrTasksQuery.isFetching ? 'Checking…' : needsHrVerification ? 'Verify for HR actions' : 'Retry HR actions'}
            </button>
          </div> : null}
          {correctiveQuery.isPending ? <p>Checking private employment records…</p> : null}
          {correctiveQuery.isError ? <div className="inline-alert">Private employment records could not be loaded.
            <button className="secondary-button" type="button" disabled={correctiveQuery.isFetching} onClick={() => void correctiveQuery.refetch()}>{correctiveQuery.isFetching ? 'Checking…' : 'Retry private records'}</button>
          </div> : null}
        </section>
      ) : null}
      {tab === 'attention' && attentionActions ? <><CorrectiveActionItems items={attentionCorrectiveActions} onOpen={(item) => { setSelectedCorrectiveAction(item); setCorrectiveError(null) }} /><HrAutomationActions busyId={busyId} onOpen={openHrTask} tasks={attentionHrTasks} /><EmployeeActions employeeTimeZone={sessionQuery.data.timeZone} data={attentionActions} busyId={busyId} emptyCopy={{ title: 'Nothing needs your attention', body: 'New required announcements, training, schedules, HR actions, and private employment records will appear here.' }} onOpen={openAction} onComplete={completeAction} showEmpty={allSourcesReady && !attentionHrTasks.length && !attentionCorrectiveActions.length} /></> : null}
      {tab === 'in_progress' && inProgressActions ? <><CorrectiveActionItems items={inProgressCorrectiveActions} onOpen={(item) => { setSelectedCorrectiveAction(item); setCorrectiveError(null) }} /><HrAutomationActions busyId={busyId} onOpen={openHrTask} tasks={inProgressHrTasks} /><EmployeeActions employeeTimeZone={sessionQuery.data.timeZone} data={inProgressActions} busyId={busyId} emptyCopy={{ title: 'Nothing is in progress', body: 'Opening an assigned action moves it here until it is completed.' }} onOpen={openAction} onComplete={completeAction} showEmpty={allSourcesReady && !inProgressHrTasks.length && !inProgressCorrectiveActions.length} /></> : null}
      {tab === 'history' ? <ActionHistoryWorkspace employeeTimeZone={sessionQuery.data.timeZone} canViewTeam={canViewTeamHistory} /> : null}
      {tab === 'history' && canViewTeamHistory ? <RequiredActionsTeamQueue /> : null}
      {tab === 'history' && canReport ? <section className="panel action-report"><div className="section-heading"><div><p className="eyebrow">Compliance</p><h2>Completion reporting</h2></div><button className="secondary-button" disabled={!reportQuery.data} onClick={() => reportQuery.data && downloadText(trainingComplianceCsv(reportQuery.data), `sygshift-training-completion-${new Date().toISOString().slice(0, 10)}.csv`)} type="button"><Download aria-hidden="true" size={17} />Export training</button></div><div className="action-report-grid"><article><span>Announcement records</span><strong>{reportQuery.data?.announcements.length ?? 0}</strong></article><article><span>Training records</span><strong>{reportQuery.data?.training.length ?? 0}</strong></article><article><span>Schedule records</span><strong>{reportQuery.data?.schedules.length ?? 0}</strong></article></div></section> : null}
      {trainingOpen ? <TrainingEditor onClose={() => setTrainingOpen(false)} onPublished={async () => { setTrainingOpen(false); await Promise.all([queryClient.invalidateQueries({ queryKey: ['training-catalog'] }), queryClient.invalidateQueries({ queryKey: ['employee-action-center'] }), queryClient.invalidateQueries({ queryKey: ['employee-action-report'] })]) }} /> : null}
      {selectedHrTask && hrTasksQuery.isSuccess ? (
        <ModalDialog busy={hrTaskMutation.isPending} busyLabel="Completing HR action…" className="modal-dialog--hr-action" description="Review the instructions and record a clear completion note. The original workflow and audit history are preserved." onClose={() => { setSelectedHrTask(null); setHrCompletionNote(''); setHrTaskError(null) }} title={selectedHrTask.title}>
          <form className="hr-action-completion" onSubmit={(event) => {
            event.preventDefault()
            const note = hrCompletionNote.trim()
            if (!note) {
              setHrTaskError('A completion note is required.')
              return
            }
            hrTaskMutation.mutate({ taskId: selectedHrTask.id, note })
          }}>
            <section className="hr-action-instructions"><p className="eyebrow">Required action</p><p>{selectedHrTask.instructions ?? 'Complete the requested HR action, then document what was completed.'}</p><small>Due {formatDateTime(selectedHrTask.dueAt, sessionQuery.data.timeZone)} · Status {selectedHrTask.status}</small></section>
            <label className="form-field"><span>Completion note</span><textarea autoFocus onChange={(event) => setHrCompletionNote(event.target.value)} placeholder="Describe what was completed and include any relevant follow-up." required rows={5} value={hrCompletionNote} /></label>
            {hrTaskError ? <div className="inline-alert" role="alert">{hrTaskError}</div> : null}
            <div className="modal-actions"><button className="secondary-button" onClick={() => { setSelectedHrTask(null); setHrCompletionNote(''); setHrTaskError(null) }} type="button">Cancel</button><button className="primary-action" type="submit"><CheckCircle2 aria-hidden="true" size={17} />Complete action</button></div>
          </form>
        </ModalDialog>
      ) : null}
      {selectedCorrectiveAction && correctiveQuery.isSuccess ? (
        <ModalDialog busy={correctiveMutation.isPending} busyLabel="Saving your protected response…" className="modal-dialog--corrective-response" description="Read the complete record, then choose the response that accurately reflects your position." onClose={() => { setSelectedCorrectiveAction(null); setCorrectiveError(null) }} title={selectedCorrectiveAction.title}>
          <form className="corrective-response" onSubmit={(event) => {
            event.preventDefault()
            const statement = correctiveStatement.trim()
            if (correctiveResponseType !== 'acknowledged_receipt' && statement.length < 8) {
              setCorrectiveError('Enter your response in at least 8 characters.')
              return
            }
            correctiveMutation.mutate({ id: selectedCorrectiveAction.id, responseType: correctiveResponseType, statement: correctiveResponseType === 'acknowledged_receipt' ? null : statement })
          }}>
            <div className="corrective-response__meta"><span>Case #{selectedCorrectiveAction.caseNumber}</span><span>{selectedCorrectiveAction.actionLevel.replaceAll('_', ' ')}</span><span>Occurred {formatDate(selectedCorrectiveAction.occurredOn)}</span></div>
            <section><h3>Observed facts</h3><p>{selectedCorrectiveAction.factualSummary}</p></section>
            <section><h3>Policy or expectation</h3><p>{selectedCorrectiveAction.policyExpectation}</p></section>
            <section><h3>Improvement needed</h3><p>{selectedCorrectiveAction.improvementExpectation}</p></section>
            {selectedCorrectiveAction.response ? <section className="corrective-response__saved"><h3>Your saved response</h3><p><strong>{selectedCorrectiveAction.response.type.replaceAll('_', ' ')}</strong>{selectedCorrectiveAction.response.statement ? ` — ${selectedCorrectiveAction.response.statement}` : ''}</p></section> : <>
              <fieldset><legend>How would you like to respond?</legend><label><input checked={correctiveResponseType === 'acknowledged_receipt'} name="responseType" onChange={() => setCorrectiveResponseType('acknowledged_receipt')} type="radio" />Acknowledge receipt only</label><label><input checked={correctiveResponseType === 'employee_response'} name="responseType" onChange={() => setCorrectiveResponseType('employee_response')} type="radio" />Add my response</label><label><input checked={correctiveResponseType === 'dispute'} name="responseType" onChange={() => setCorrectiveResponseType('dispute')} type="radio" />Dispute this record</label><label><input checked={correctiveResponseType === 'declined_acknowledgment'} name="responseType" onChange={() => setCorrectiveResponseType('declined_acknowledgment')} type="radio" />Decline acknowledgment</label></fieldset>
              <div className="corrective-response__receipt"><ShieldAlert aria-hidden="true" size={19} /><p>{selectedCorrectiveAction.receiptWording}</p></div>
              {correctiveResponseType !== 'acknowledged_receipt' ? <label className="form-field"><span>Your statement</span><textarea autoFocus maxLength={10000} onChange={(event) => setCorrectiveStatement(event.target.value)} placeholder="Explain your response in your own words." rows={6} value={correctiveStatement} /><small>{correctiveStatement.length.toLocaleString()} / 10,000</small></label> : null}
              {correctiveError ? <div className="inline-alert" role="alert">{correctiveError}</div> : null}
              <div className="modal-actions"><button className="secondary-button" onClick={() => setSelectedCorrectiveAction(null)} type="button">Review later</button><button className="primary-action" type="submit">Save my response</button></div>
            </>}
          </form>
        </ModalDialog>
      ) : null}
    </div>
  )
}
