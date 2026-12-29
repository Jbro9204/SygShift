import { SygilantRelatedWork } from '../components/SygilantRelatedWork'
import { useRecoveredSearch } from '../hooks/useScopedRecovery'
import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Bell, Check, CheckCircle2, DatabaseZap, Mail, MailCheck, RefreshCw, Search, Send, ShieldAlert, TriangleAlert, UsersRound, X } from 'lucide-react'
import { useSearchParams } from 'react-router-dom'
import { DataStatePanel } from '../components/DataStatePanel'
import { ModalDialog } from '../components/ModalDialog'
import { acknowledgeMyNotification, clearMyNotifications, dismissMyNotification, getMyNotifications, getNotificationComposerOptions, markMyNotificationRead, sendEmployeeNotification } from '../data/notifications'
import { getNotificationCenter, notificationProcessSummary, processNotificationBatch, retryAllFailedNotifications, retryNotificationJob, type NotificationCenter } from '../data/operations'
import { isSupabaseConfigured } from '../lib/supabase'
import { formatOperationalDateTime } from '../lib/time'
import { NotificationPreferences } from '../components/NotificationPreferences'
import { workforceRoleLabel } from '../lib/workforceRoleAssignment'
import { NotificationActionControl } from '../components/NotificationActionControl'
import { NotificationPushHandoff } from '../components/NotificationPushHandoff'

type DeliveryStatus = 'all' | NotificationCenter['batches'][number]['status']
type InboxFilter = 'all' | 'unread' | 'action'
type NotificationView = 'inbox' | 'send' | 'delivery'
const titleCase = (value: string) => value.replaceAll('_', ' ').replace(/\b\w/g, (letter) => letter.toUpperCase()).replace(/\bsygtasks\b/gi, 'SygTasks')
const statusClass = (status: string) => status === 'delivered' ? 'status-badge status-badge--active' : status === 'failed' ? 'status-badge status-badge--separated' : 'status-badge status-badge--leave'

function JobDetails({ batch, error, onClose, onRetry, retrying }: { batch: NotificationCenter['batches'][number]; error?: string; onClose: () => void; onRetry: () => void; retrying: boolean }) {
  return <ModalDialog className="communications-modal communications-modal--details" onClose={onClose} title="Notification delivery details">
    <div className="communications-detail-grid"><article><span>Subject</span><strong>{batch.subject}</strong></article><article><span>Status</span><strong className={statusClass(batch.status)}>{titleCase(batch.status)}</strong></article><article><span>Recipients</span><strong>{batch.recipientCount}</strong></article><article><span>Attempts</span><strong>{batch.attemptCount}</strong></article><article><span>Queued</span><strong>{formatOperationalDateTime(batch.createdAt, { includeTimeZoneName: true })}</strong></article><article><span>Channel</span><strong>{batch.channels.join(', ')}</strong></article></div>
    {batch.guidance ? <p>{batch.guidance}</p> : null}
    {batch.lastError ? <div className="inline-alert" role={batch.status === 'failed' ? 'alert' : 'status'}><TriangleAlert size={18} />{batch.lastError}</div> : null}
    {error ? <p role="alert">{error}</p> : null}
    <div className="modal-actions"><button className="secondary-button" onClick={onClose} type="button">Close</button>{batch.status === 'failed' ? <button className="primary-action" disabled={retrying} onClick={onRetry} type="button"><RefreshCw size={18} />{retrying ? 'Retrying…' : 'Retry this job'}</button> : null}</div>
  </ModalDialog>
}

function DeliveryOperations() {
  const queryClient = useQueryClient()
  const [status, setStatus] = useState<DeliveryStatus>('all')
  const [search, setSearch] = useRecoveredSearch('NotificationsPage-1')
  const [dateFrom, setDateFrom] = useState('')
  const [dateThrough, setDateThrough] = useState('')
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState<5 | 10 | 20>(10)
  const [selected, setSelected] = useState<NotificationCenter['batches'][number] | null>(null)
  const input = useMemo(() => ({ dateFrom: dateFrom || null, dateThrough: dateThrough || null, page, pageSize, search, status }), [dateFrom, dateThrough, page, pageSize, search, status])
  const query = useQuery({ queryKey: ['notification-center', input], queryFn: () => getNotificationCenter(input), enabled: isSupabaseConfigured })
  const refresh = async () => queryClient.invalidateQueries({ queryKey: ['notification-center'] })
  const process = useMutation({ mutationFn: processNotificationBatch, onSuccess: refresh })
  const retry = useMutation({ mutationFn: retryNotificationJob, onSuccess: async () => { setSelected(null); await refresh() } })
  const [confirmRetryAll, setConfirmRetryAll] = useState(false)
  const retryAll = useMutation({ mutationFn: retryAllFailedNotifications, onSuccess: async () => { setConfirmRetryAll(false); await refresh() } })
  const updateFilter = (callback: () => void) => { callback(); setPage(1) }
  if (query.isPending) return <DataStatePanel icon={Bell} title="Loading delivery operations"><p>Checking grouped delivery jobs.</p></DataStatePanel>
  if (query.isError) return <DataStatePanel icon={ShieldAlert} title="Delivery operations unavailable" tone="error"><p>{query.error.message}</p></DataStatePanel>
  const data = query.data
  if (!data) return null
  return <div className="notification-delivery-workspace"><section className="communications-summary" aria-label="Notification job totals"><article className={data.summary.pending ? 'communications-summary--attention' : ''}><span>Queued</span><strong>{data.summary.pending}</strong><small>Jobs ready to process</small></article><article><span>Delivered</span><strong>{data.summary.delivered}</strong><small>Completed deliveries</small></article><article className={data.summary.failed ? 'communications-summary--danger' : ''}><span>Failed</span><strong>{data.summary.failed}</strong><small>Review errors before retrying</small></article></section>
    {data.summary.held !== undefined ? <p className="inline-alert" role="status">
      Held for review: {data.summary.held} · Suppressed: {data.summary.suppressed ?? 0} · No recipients: {data.summary.noRecipients ?? 0}. These are separate from failed jobs and cannot be retried here.
    </p> : null}
    {confirmRetryAll ? <ModalDialog className="communications-modal" onClose={() => setConfirmRetryAll(false)} busy={retryAll.isPending} title="Retry all failed jobs?">
      <p>This queues all eligible failures, including jobs outside the current filters. Delivered, held and suppressed messages will not be resent.</p>
      {retryAll.isError ? <p role="alert">{retryAll.error.message}</p> : null}
      <div className="modal-actions"><button type="button" className="secondary-button" onClick={() => setConfirmRetryAll(false)}>Cancel</button>
      <button type="button" className="primary-action" disabled={retryAll.isPending} onClick={() => retryAll.mutate()}>Retry all failed jobs</button></div>
    </ModalDialog> : null}
    <section className="operations-panel communications-panel"><div className="section-heading"><div><p className="eyebrow">Delivery Operations</p><h2>Email delivery history</h2><p>Administrative delivery records are separate from employees’ personal inboxes.</p></div><div className="section-heading__actions">{data.summary.failed > 0 ? <button className="secondary-button" disabled={retryAll.isPending} onClick={() => { retryAll.reset(); setConfirmRetryAll(true) }} type="button"><RefreshCw size={18} />Retry failed</button> : null}<button className="primary-action" disabled={process.isPending || !data.summary.pending} onClick={() => process.mutate()} type="button"><MailCheck size={19} />Process queued</button></div></div>
      {process.isSuccess ? <p className="inline-alert" role="status">{notificationProcessSummary(process.data)}</p> : null}
      {process.isError ? <p className="inline-alert" role="alert">{process.error.message}</p> : null}
      {retry.isError && !selected ? <p role="alert">{retry.error.message}</p> : null}
      {retry.isSuccess || retryAll.isSuccess ? <p role="status">Retry requests are queued only for eligible failures. Refresh to check delivery status.</p> : null}
      <button type="button" className="secondary-button" disabled={query.isFetching} onClick={() => void refresh()}>Refresh delivery status</button>
      <div className="communications-filters"><label className="communications-search"><span>Search</span><div><Search size={18} /><input onChange={(event) => updateFilter(() => setSearch(event.target.value))} placeholder="Subject or message type" value={search} /></div></label><label><span>Status</span><select onChange={(event) => updateFilter(() => setStatus(event.target.value as DeliveryStatus))} value={status}><option value="all">All statuses</option><option value="queued">Queued</option><option value="delivered">Delivered</option><option value="failed">Failed</option><option value="held">Held for review</option><option value="suppressed">Suppressed</option><option value="no_recipients">No recipients</option></select></label><label><span>From</span><input onChange={(event) => updateFilter(() => setDateFrom(event.target.value))} type="date" value={dateFrom} /></label><label><span>Through</span><input onChange={(event) => updateFilter(() => setDateThrough(event.target.value))} type="date" value={dateThrough} /></label></div>
      {data.batches.length === 0 ? <DataStatePanel icon={Bell} title="No delivery jobs match"><p>Change the filters or send a new notification.</p></DataStatePanel> : <div className="communications-list">{data.batches.map((batch) => <article className="communications-list__row" key={batch.id}><div><strong>{batch.subject}</strong><span>{titleCase(batch.messageType)} · {formatOperationalDateTime(batch.createdAt, { includeTimeZoneName: true })}</span></div><div><span>Recipients</span><strong>{batch.recipientCount}</strong></div><div><span>Channel</span><strong>{batch.channels.join(', ')}</strong></div><span className={statusClass(batch.status)}>{titleCase(batch.status)}</span><button className="secondary-button" onClick={() => { retry.reset(); setSelected(batch) }} type="button">View details</button></article>)}</div>}
      <CompactPagination noun="jobs" page={page} pageSize={pageSize} total={data.page.total} totalPages={data.page.totalPages} setPage={setPage} setPageSize={setPageSize} />
    </section>{selected ? <JobDetails batch={selected} onClose={() => setSelected(null)} onRetry={() => retry.mutate(selected.id)} retrying={retry.isPending} error={retry.error?.message} /> : null}</div>
}

function CompactPagination({ noun, page, pageSize, total, totalPages, setPage, setPageSize }: { noun: string; page: number; pageSize: 5 | 10 | 20; total: number; totalPages: number; setPage: (value: number | ((current: number) => number)) => void; setPageSize: (value: 5 | 10 | 20) => void }) {
  return <div className="communications-pagination communications-pagination--compact"><span>Page {page} of {totalPages} · {total} {noun}</span><label><span>Rows</span><select onChange={(event) => { setPageSize(Number(event.target.value) as 5 | 10 | 20); setPage(1) }} value={pageSize}><option value={5}>5</option><option value={10}>10</option><option value={20}>20</option></select></label><button className="secondary-button" disabled={page <= 1} onClick={() => setPage((value) => value - 1)} type="button">Previous</button><button className="secondary-button" disabled={page >= totalPages} onClick={() => setPage((value) => value + 1)} type="button">Next</button></div>
}

function NotificationComposer({ onSent }: { onSent: () => Promise<void> }) {
  const [search, setSearch] = useRecoveredSearch('NotificationsPage-2')
  const [employeeIds, setEmployeeIds] = useState<string[]>([])
  const [roles, setRoles] = useState<string[]>([])
  const [everyone, setEveryone] = useState(false)
  const [title, setTitle] = useState('')
  const [body, setBody] = useState('')
  const [priority, setPriority] = useState<'routine' | 'important' | 'urgent'>('routine')
  const [requiresAcknowledgement, setRequiresAcknowledgement] = useState(false)
  const [emailEnabled, setEmailEnabled] = useState(true)
  const [actionPath, setActionPath] = useState('')
  const [actionLabel, setActionLabel] = useState('')
  const [reviewing, setReviewing] = useState(false)
  const optionsQuery = useQuery({ queryFn: () => getNotificationComposerOptions(search), queryKey: ['notification-composer-options', search], enabled: isSupabaseConfigured })
  const sending = useRef(false)
  const mutation = useMutation({
    mutationFn: sendEmployeeNotification, retry: false, networkMode: 'always', onSuccess: onSent,
    onError: () => { sending.current = false; setReviewing(false) },
  })
  const options = optionsQuery.data
  const selectedCount = everyone ? options?.employees.length ?? 0 : new Set([...(options?.employees.filter((employee) => roles.includes(employee.role)).map((employee) => employee.id) ?? []), ...employeeIds]).size
  const valid = title.trim().length >= 5 && body.trim().length >= 10 && (everyone || employeeIds.length > 0 || roles.length > 0)
  function submit(event: FormEvent) {
    event.preventDefault()
    if (!valid || sending.current || !optionsQuery.isSuccess) return
    if (!reviewing) { setReviewing(true); return }
    sending.current = true
    mutation.mutate({ title: title.trim(), body: body.trim(), priority, requiresAcknowledgement, emailEnabled, everyone, employeeIds, roles, actionPath: actionPath.trim() || null, actionLabel: actionLabel.trim() || null })
  }
  if (mutation.isSuccess) return <section className="operations-panel notification-compose-success"><CheckCircle2 size={38} /><div><p className="eyebrow">Notification sent</p><h2>Delivered to {mutation.data.recipientCount} SygShift inbox{mutation.data.recipientCount === 1 ? '' : 'es'}</h2><p>{mutation.data.emailEnabled ? 'Email delivery has also been queued through the protected delivery service.' : 'This notification was sent in SygShift only.'}</p><button className="primary-action" onClick={() => { sending.current = false; mutation.reset(); setTitle(''); setBody(''); setEmployeeIds([]); setRoles([]); setEveryone(false); setReviewing(false) }} type="button">Send another</button></div></section>
  return <form className="operations-panel notification-composer" onSubmit={submit}><div className="section-heading"><div><p className="eyebrow">Authorized Communication</p><h2>{reviewing ? 'Review before sending' : 'Send a notification'}</h2><p>{reviewing ? 'Confirm the audience, message, delivery method, and acknowledgment requirement.' : 'Send a clear, auditable SygShift message to selected employees or roles.'}</p></div>{reviewing ? <button className="secondary-button" disabled={mutation.isPending} onClick={() => setReviewing(false)} type="button">Edit notification</button> : null}</div>
    {optionsQuery.isPending ? <DataStatePanel icon={UsersRound} title="Loading authorized recipients"><p>Checking active employees and role groups.</p></DataStatePanel> : optionsQuery.isError ? <DataStatePanel icon={ShieldAlert} title="Recipient access unavailable" tone="error"><p>{optionsQuery.error.message}</p></DataStatePanel> : reviewing ? <div className="notification-review"><dl><div><dt>Recipients</dt><dd>{everyone ? 'Every active employee' : `${selectedCount} selected employee${selectedCount === 1 ? '' : 's'}`}</dd></div><div><dt>Priority</dt><dd>{titleCase(priority)}</dd></div><div><dt>Delivery</dt><dd>In SygShift{emailEnabled ? ' and by email' : ' only'}</dd></div><div><dt>Acknowledgment</dt><dd>{requiresAcknowledgement ? 'Required' : 'Not required'}</dd></div></dl><article><strong>{title}</strong><p>{body}</p>{actionPath ? <small>Action: {actionLabel || 'Open related item'} · {actionPath}</small> : null}</article></div> : options ? <><fieldset className="notification-audience"><legend>Who should receive this?</legend>{options.canSendEveryone ? <label className="notification-audience__everyone"><input checked={everyone} onChange={(event) => { setEveryone(event.target.checked); if (event.target.checked) { setEmployeeIds([]); setRoles([]) } }} type="checkbox" /><span><strong>Every active employee</strong><small>Administrator-only company-wide delivery</small></span></label> : null}<div className="notification-role-grid">{options.roles.map((role) => <label key={role.code}><input checked={roles.includes(role.code)} disabled={everyone} onChange={(event) => setRoles((current) => event.target.checked ? [...current, role.code] : current.filter((item) => item !== role.code))} type="checkbox" /><span><strong>{role.label}</strong><small>{role.count} active</small></span></label>)}</div><label className="notification-recipient-search"><span>Find individual employees</span><div><Search size={18} /><input disabled={everyone} onChange={(event) => setSearch(event.target.value)} placeholder="Name, username, or employee number" value={search} /></div></label><div className="notification-employee-picker">{options.employees.map((employee) => <label key={employee.id}><input checked={employeeIds.includes(employee.id)} disabled={everyone} onChange={(event) => setEmployeeIds((current) => event.target.checked ? [...current, employee.id] : current.filter((item) => item !== employee.id))} type="checkbox" /><span><strong>{employee.name}</strong><small>{employee.title || workforceRoleLabel(employee.role)}</small></span></label>)}</div><p className="form-note">Role and individual selections are deduplicated. Only active employees are included.</p></fieldset><div className="notification-compose-fields"><label><span>Title</span><input maxLength={160} onChange={(event) => setTitle(event.target.value)} placeholder="Clear notification title" required value={title} /></label><label><span>Message</span><textarea maxLength={5000} minLength={10} onChange={(event) => setBody(event.target.value)} placeholder="Write the complete message employees need to receive." required rows={7} value={body} /></label><div className="notification-compose-grid"><label><span>Priority</span><select onChange={(event) => setPriority(event.target.value as typeof priority)} value={priority}><option value="routine">Routine</option><option value="important">Important</option><option value="urgent">Urgent</option></select></label><label><span>Related SygShift path <small>Optional</small></span><input onChange={(event) => setActionPath(event.target.value)} pattern="/.*" placeholder="/support or /schedule" value={actionPath} /></label><label><span>Action-button label <small>Optional</small></span><input maxLength={80} onChange={(event) => setActionLabel(event.target.value)} placeholder="Open related item" value={actionLabel} /></label></div><div className="notification-delivery-options"><label><input checked={emailEnabled} onChange={(event) => setEmailEnabled(event.target.checked)} type="checkbox" /><span><strong>Also send by email</strong><small>Email is transactional and follows employee delivery safeguards.</small></span></label><label><input checked={requiresAcknowledgement} onChange={(event) => setRequiresAcknowledgement(event.target.checked)} type="checkbox" /><span><strong>Require acknowledgment</strong><small>The item remains actionable until the employee confirms it.</small></span></label></div></div></> : null}
    {mutation.isError ? <div className="inline-alert" role="alert">Delivery was not confirmed. Check whether the message arrived before sending again.</div> : null}<div className="notification-compose-actions"><span>{selectedCount} selected recipient{selectedCount === 1 ? '' : 's'}</span><button className="primary-action" disabled={!valid || mutation.isPending || optionsQuery.isPending} type="submit"><Send size={18} />{mutation.isPending ? 'Sending…' : reviewing ? 'Confirm and send' : 'Review notification'}</button></div></form>
}

export function NotificationsPage() {
  const queryClient = useQueryClient()
  const [params, setParams] = useSearchParams()
  const requestedView = params.get('view')
  const pushDestination = params.get('sygilant')
  const pushNotificationId = params.get('notification')
  const view: NotificationView = requestedView === 'send' || requestedView === 'delivery' ? requestedView : 'inbox'
  const [filter, setFilter] = useState<InboxFilter>('all')
  const [category, setCategory] = useState('all')
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState<5 | 10 | 20>(10)
  const input = useMemo(() => ({ filter, category, page, pageSize }), [category, filter, page, pageSize])
  const inboxQuery = useQuery({ enabled: isSupabaseConfigured, queryFn: () => getMyNotifications(input), queryKey: ['my-notifications', 'inbox', input], refetchInterval: 30_000 })
  const refresh = async () => { await Promise.all([queryClient.invalidateQueries({ queryKey: ['my-notifications', 'inbox'] }), queryClient.invalidateQueries({ queryKey: ['my-notifications', 'badge'] })]) }
  const read = useMutation({ mutationFn: markMyNotificationRead, onSuccess: refresh })
  const confirming = useRef(false)
  const acknowledge = useMutation({
    mutationFn: acknowledgeMyNotification, retry: false, networkMode: 'always',
    // The RPC returns void. Only the refreshed inbox may show a receipt.
    onSettled: async () => { await refresh(); confirming.current = false },
  })
  function confirmNotification(id: string) {
    if (confirming.current) return
    confirming.current = true
    acknowledge.mutate(id)
  }
  const dismiss = useMutation({ mutationFn: dismissMyNotification, onSuccess: refresh })
  const clear = useMutation({ mutationFn: clearMyNotifications, onSuccess: refresh })
  const inbox = inboxQuery.data
  useEffect(() => {
    if (!inbox || inboxQuery.isError || inboxQuery.isPlaceholderData) return
    const badgeKey = ['my-notifications', 'badge']
    if ((queryClient.getQueryState(badgeKey)?.dataUpdatedAt ?? 0) <= inboxQuery.dataUpdatedAt) {
      queryClient.setQueryData(badgeKey, inbox.summary, { updatedAt: inboxQuery.dataUpdatedAt })
    }
    if (page > inbox.page.totalPages) setPage(Math.max(1, inbox.page.totalPages))
  }, [inbox, inboxQuery.dataUpdatedAt, inboxQuery.isError, inboxQuery.isPlaceholderData, page, queryClient])
  const canManageNotifications = inbox?.permissions.canSend ?? false
  const views: Array<{ id: NotificationView; label: string; icon: typeof Bell }> = [{ id: 'inbox', label: 'My Notifications', icon: Bell }]
  if (canManageNotifications) views.push({ id: 'send', label: 'Send Notification', icon: Send })
  if (inbox?.permissions.canManageDelivery) views.push({ id: 'delivery', label: 'Delivery Operations', icon: MailCheck })
  return <div className="page page--notifications communications-workspace notification-center"><section className="page-intro communications-hero"><div><p className="eyebrow">Communication Center</p><h1>Notifications</h1><p className="page-summary">{view === 'inbox'
    ? 'The bell counts unread notifications in your SygShift inbox. Sygilant counts alerts and required notices separately.'
    : 'Read important updates, acknowledge required messages, and open the related SygShift work directly.'}</p>{view === 'inbox' ? <SygilantRelatedWork workflow="inbox" /> : null}</div>{view === 'inbox' ? <div className="communications-hero__actions"><button className="secondary-button" disabled={clear.isPending || !inbox?.page.total} onClick={() => clear.mutate()} title="Dismiss ordinary and acknowledged notifications; required items remain until acknowledged" type="button"><CheckCircle2 size={18} />{clear.isPending ? 'Clearing…' : 'Clear all'}</button><button className="secondary-button" onClick={() => void inboxQuery.refetch()} type="button"><RefreshCw size={18} />Refresh</button></div> : null}</section>
    {pushDestination ? <NotificationPushHandoff destinationValue={pushDestination} notificationId={pushNotificationId} /> : null}
    {!isSupabaseConfigured ? <DataStatePanel icon={DatabaseZap} title="Notifications need the secure connection" tone="setup"><p>Connect the protected data service before reviewing notifications.</p></DataStatePanel> : inboxQuery.isPending ? <DataStatePanel icon={Bell} title="Loading your notifications"><p>Checking unread and actionable updates.</p></DataStatePanel> : inboxQuery.isError ? <DataStatePanel icon={ShieldAlert} title="Notifications unavailable" tone="error"><p>{inboxQuery.error.message}</p></DataStatePanel> : inbox ? <><nav aria-label="Notification workspace" className="communications-tabs">{views.map((item) => { const Icon = item.icon; return <button className={view === item.id ? 'is-active' : ''} key={item.id} onClick={() => setParams(item.id === 'inbox' ? {} : { view: item.id })} type="button"><Icon size={18} />{item.label}</button> })}</nav>{view === 'send' && inbox.permissions.canSend ? <NotificationComposer onSent={refresh} /> : view === 'delivery' && inbox.permissions.canManageDelivery ? <DeliveryOperations /> : <><section className="notification-summary" aria-label="My notification totals"><article><span>Unread</span><strong>{inbox.summary.unread}</strong></article><article className={inbox.summary.requiresAction ? 'is-attention' : ''}><span>Requires action</span><strong>{inbox.summary.requiresAction}</strong></article><article className={inbox.summary.urgent ? 'is-urgent' : ''}><span>Urgent unread</span><strong>{inbox.summary.urgent}</strong></article></section><section className="operations-panel notification-inbox"><div className="notification-inbox-toolbar"><div className="notification-filter-group" role="group" aria-label="Notification status">{(['all', 'unread', 'action'] as const).map((item) => <button aria-pressed={filter === item} className={filter === item ? 'is-active' : ''} key={item} onClick={() => { setFilter(item); setPage(1) }} type="button">{item === 'action' ? 'Requires Action' : titleCase(item)}</button>)}</div><label><span>Type</span><select onChange={(event) => { setCategory(event.target.value); setPage(1) }} value={category}><option value="all">All notifications</option><option value="direct">Direct messages</option><option value="sygsphere_file">SygSphere files</option><option value="support_ticket">Support tickets</option><option value="availability_request">Availability requests</option><option value="time_off_request">Time-off requests</option><option value="shift_request">Shift requests</option><option value="call_off_request">Call-offs</option><option value="time_correction_request">Time corrections</option><option value="time_adjustment_request">Time adjustments</option><option value="hr_document_request">HR documents</option><option value="hr_service_request">HR requests</option><option value="hr_lifecycle_request">HR lifecycle</option><option value="hr_candidate_conversion_request">Candidate conversions</option><option value="hr_compensation_request">Compensation approvals</option><option value="hr_payroll_request">Payroll approvals</option><option value="document_signature">Document signatures</option></select></label></div>
      <p className="form-note">{inbox.notifications.filter(item => !item.readAt).length} unread on this page · {inbox.summary.unread} unread across all pages and types. Marking read does not complete required actions.</p>
      {inbox.summary.unread > 0 && (filter !== 'unread' || category !== 'all') && <button className="secondary-button" type="button" onClick={() => { setCategory('all'); setFilter('unread'); setPage(1) }}>Show all unread</button>}
      {inbox.notifications.length === 0 ? <DataStatePanel icon={Mail} title="No notifications match"><p>There are no items in this view.</p></DataStatePanel> : <div className="notification-list">{inbox.notifications.map((notification) => { const openWorkflowAction = notification.actionRequired && !notification.resolvedAt; return <article className={`notification-item notification-item--${notification.priority}${notification.readAt ? '' : ' notification-item--unread'}`} key={notification.id}><span className="notification-item__marker" /><div className="notification-item__content"><header><div><span>{titleCase(notification.sourceType)} · {notification.senderName}</span><h2>{notification.title}</h2></div><time>{formatOperationalDateTime(notification.createdAt, { includeTimeZoneName: true })}</time></header><p>{notification.body}</p><footer><div><span className={`support-priority support-priority--${notification.priority}`}>{titleCase(notification.priority)}</span>{openWorkflowAction ? <span className="notification-action-required">Action required</span> : notification.actionRequired && notification.resolvedAt ? <span className="notification-acknowledged"><Check size={14} />Completed</span> : notification.requiresAcknowledgement && !notification.acknowledgedAt ? <span className="notification-action-required">Acknowledgment required</span> : notification.acknowledgedAt ? <span className="notification-acknowledged"><Check size={14} />Acknowledged</span> : null}</div><div className="notification-item__actions">{!notification.readAt ? <button className="secondary-button" disabled={read.isPending} onClick={() => read.mutate(notification.id)} type="button"><MailCheck size={16} />Mark read</button> : null}{notification.requiresAcknowledgement && !notification.acknowledgedAt ? <button className="primary-action" disabled={acknowledge.isPending} onClick={() => confirmNotification(notification.id)} type="button"><CheckCircle2 size={16} />Acknowledge</button> : null}{notification.actionPath ? <NotificationActionControl actionPath={notification.actionPath} className="primary-action" disabled={read.isPending} onBeforeLaunch={() => notification.readAt ? undefined : read.mutateAsync(notification.id)} sourceId={notification.sourceId} sourceType={notification.sourceType}>{notification.actionLabel || 'Open item'}</NotificationActionControl> : null}{(!notification.requiresAcknowledgement || notification.acknowledgedAt) && !openWorkflowAction ? <button aria-label={`Dismiss ${notification.title}`} className="notification-dismiss" disabled={dismiss.isPending} onClick={() => dismiss.mutate(notification.id)} title="Dismiss" type="button"><X size={17} /></button> : null}</div></footer></div></article> })}</div>}
      {clear.isSuccess ? <div className="inline-alert" role="status">Cleared {clear.data.dismissed} notification{clear.data.dismissed === 1 ? '' : 's'}.{clear.data.remainingRequired ? ` ${clear.data.remainingRequired} required item${clear.data.remainingRequired === 1 ? '' : 's'} remain until acknowledged.` : ''}</div> : null}{(read.isError || acknowledge.isError || dismiss.isError || clear.isError) ? <div className="inline-alert" role="alert">{read.error?.message || (acknowledge.error && 'Check the refreshed inbox for your acknowledgment before trying again.') || dismiss.error?.message || clear.error?.message}</div> : null}<CompactPagination noun="notifications" page={page} pageSize={pageSize} total={inbox.page.total} totalPages={inbox.page.totalPages} setPage={setPage} setPageSize={setPageSize} /></section></>}</> : null}
    {isSupabaseConfigured ? <NotificationPreferences /> : null}
  </div>
}
