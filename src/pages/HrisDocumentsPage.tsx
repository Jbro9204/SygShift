import { type FormEvent, useEffect, useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  AlertTriangle,
  Archive,
  ArrowLeft,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Download,
  Eye,
  FilePenLine,
  FileImage,
  FileSpreadsheet,
  FileText,
  Files,
  RotateCcw,
  Search,
  ShieldCheck,
  UploadCloud,
} from 'lucide-react'
import { Link, useSearchParams } from 'react-router-dom'
import { DataStatePanel } from '../components/DataStatePanel'
import { DocumentStudioDashboard } from '../components/DocumentStudioDashboard'
import { DocumentWorkbench } from '../components/DocumentWorkbench'
import { isOrdinaryDocumentRecord, isOrdinaryDocumentVault } from '../components/documentWorkspaceVisibility'
import { ModalDialog } from '../components/ModalDialog'
import { SecurePdfViewer } from '../components/SecurePdfViewer'
import {
  getHrDocumentBlob,
  getHrDocumentWorkspace,
  setHrDocumentArchived,
  type HrDocumentRecord,
  type HrDocumentWorkspaceFilters,
} from '../data/hrDocuments'
import { presentDocumentRecord } from '../lib/documentPresentation'
import { formatOperationalDateTime } from '../lib/time'

type PageSize = 5 | 10 | 20
type AccessAction = 'preview' | 'download'
type WorkbenchRequest = { employeeOnly?: boolean; employeeId?: string; file?: File; title?: string }

const classificationLabels = {
  confidential: 'Confidential',
  highly_restricted: 'Highly restricted',
  restricted: 'Restricted',
} as const

function formatDate(value: string | null): string {
  if (!value) return 'Not recorded'
  const [year, month, day] = value.split('-')
  return `${month}/${day}/${year}`
}

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

function FileTypeIcon({ mimeType }: { mimeType: string | null }) {
  if (mimeType?.startsWith('image/')) return <FileImage aria-hidden="true" />
  if (mimeType?.includes('spreadsheet') || mimeType?.includes('excel')) return <FileSpreadsheet aria-hidden="true" />
  return <FileText aria-hidden="true" />
}

function validEmployeeId(value: string | null): string | undefined {
  return value && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value) ? value : undefined
}

export function HrisDocumentsPage() {
  const queryClient = useQueryClient()
  const [searchParams, setSearchParams] = useSearchParams()
  const routeEmployeeId = validEmployeeId(searchParams.get('employeeId'))
  const routeEmployeeName = searchParams.get('employeeName')?.trim().slice(0, 160) || null
  const [searchInput, setSearchInput] = useState('')
  const [filters, setFilters] = useState<HrDocumentWorkspaceFilters>({
    employeeId: routeEmployeeId,
    includeArchived: false,
    page: 1,
    pageSize: 10,
    search: '',
  })
  const [expandedDocumentId, setExpandedDocumentId] = useState<string | null>(null)
  const [workbench, setWorkbench] = useState<WorkbenchRequest | null>(null)
  const [accessTarget, setAccessTarget] = useState<{ action: AccessAction; document: HrDocumentRecord } | null>(null)
  const [lifecycleTarget, setLifecycleTarget] = useState<HrDocumentRecord | null>(null)
  const [lifecycleMessage, setLifecycleMessage] = useState<string | null>(null)
  const workspaceQuery = useQuery({
    queryFn: () => getHrDocumentWorkspace(filters),
    queryKey: ['hr-documents', filters],
  })
  const workspace = workspaceQuery.isError ? undefined : workspaceQuery.data
  const ordinaryRecords = workspace?.documents.filter(isOrdinaryDocumentRecord) ?? []
  const focusedEmployee = workspace?.employees.find((employee) => employee.id === filters.employeeId)
  const focusedEmployeeName = focusedEmployee?.legalName
    ?? ordinaryRecords.find((document) => document.employeeId === filters.employeeId)?.employeeLegalName
    ?? routeEmployeeName
    ?? 'Selected employee'
  const openForWork = useMutation({
    mutationFn: async (document: HrDocumentRecord) => {
      if (!isOrdinaryDocumentRecord(document)) throw new Error('The protected document is not available in this workbench.')
      const result = await getHrDocumentBlob(document.id, 'download', 'Create an editable working copy.')
      return { file: new File([result.blob], result.filename || `${document.title}.pdf`, { type: result.blob.type || 'application/pdf' }), title: document.title }
    },
    onSuccess: (source) => setWorkbench(source),
  })
  const lifecycleMutation = useMutation({
    mutationFn: (document: HrDocumentRecord) => setHrDocumentArchived(document.id, !document.archivedAt),
    onSuccess: async (result) => {
      const restored = result.status === 'active'
      setLifecycleMessage(restored ? 'Document restored to the active file.' : 'Document removed from the active file. It can be restored from Include archived.')
      setLifecycleTarget(null)
      setExpandedDocumentId(null)
      await queryClient.invalidateQueries({ queryKey: ['hr-documents'] })
    },
  })

  useEffect(() => {
    if (workspace && (filters.page ?? 1) > Math.max(workspace.pagination.totalPages, 1)) {
      setFilters((current) => ({ ...current, page: Math.max(workspace.pagination.totalPages, 1) }))
    }
  }, [filters.page, workspace])

  useEffect(() => {
    setExpandedDocumentId(null)
    setFilters((current) => current.employeeId === routeEmployeeId
      ? current
      : { ...current, employeeId: routeEmployeeId, page: 1 })
  }, [routeEmployeeId])

  function submitSearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setFilters((current) => ({ ...current, page: 1, search: searchInput.trim() }))
  }

  function updateFilter(key: keyof HrDocumentWorkspaceFilters, value: string | number | boolean | undefined) {
    if (key === 'vaultCode' && typeof value === 'string' && !isOrdinaryDocumentVault({ code: value })) return
    setExpandedDocumentId(null)
    setFilters((current) => ({ ...current, [key]: value, page: 1 }))
  }

  function updateEmployeeFilter(employeeId: string | undefined) {
    const nextParams = new URLSearchParams(searchParams)
    if (employeeId) {
      const employeeName = workspace?.employees.find((employee) => employee.id === employeeId)?.legalName
      nextParams.set('employeeId', employeeId)
      if (employeeName) nextParams.set('employeeName', employeeName)
      else nextParams.delete('employeeName')
    } else {
      nextParams.delete('employeeId')
      nextParams.delete('employeeName')
    }
    setSearchParams(nextParams, { replace: true })
    updateFilter('employeeId', employeeId)
  }

  return (
    <main className="hr-documents-page">
      <header className="hr-documents-hero">
        <div>
          <p className="eyebrow">HR &amp; Finance</p>
          <h1>Document Center</h1>
          <p>Open a PDF, complete it, and then download, send, or add it directly to an employee file.</p>
        </div>
        <div className="hr-documents-hero__security">
          <ShieldCheck aria-hidden="true" size={24} />
          <div><strong>One document workspace</strong><span>Files go to the right record and activity is recorded automatically</span></div>
        </div>
      </header>

      <nav aria-label="People and HR sections" className="hr-people-tabs">
        <Link to="/hr">Overview</Link>
        <Link to="/hr/people">People</Link>
        <Link className="active" to="/hr/documents">Document Center</Link>
        <Link to="/hr/documents/workflows">Requests &amp; assignments</Link>
      </nav>

      {filters.employeeId ? (
        <section className="hr-documents-employee-focus" aria-label={`Documents for ${focusedEmployeeName}`}>
          <span className="hr-documents-employee-focus__icon"><Files aria-hidden="true" /></span>
          <div>
            <p className="eyebrow">Employee file</p>
            <h2>{focusedEmployeeName}</h2>
            <p>This view contains only documents filed to this employee. New uploads appear here as soon as they are saved.</p>
          </div>
          <span className="hr-documents-employee-focus__count"><strong>{workspace?.pagination.totalCount ?? '—'}</strong><small>{workspace?.pagination.totalCount === 1 ? 'document' : 'documents'}</small></span>
          <div className="hr-documents-employee-focus__actions">
            <Link className="secondary-button" to={`/hr/people/${encodeURIComponent(filters.employeeId)}`}><ArrowLeft aria-hidden="true" size={17} />Employee File</Link>
            {workspace?.actor.canManageAny ? <button className="primary-action" onClick={() => setWorkbench({ employeeId: filters.employeeId, employeeOnly: true })} type="button"><UploadCloud aria-hidden="true" size={17} />Add document</button> : null}
            <button className="secondary-button" onClick={() => updateEmployeeFilter(undefined)} type="button">View all documents</button>
          </div>
        </section>
      ) : (
        <DocumentStudioDashboard
          documents={workspace}
          onFileEmployeeDocument={() => setWorkbench({ employeeOnly: true })}
          onUploadDocument={() => setWorkbench({})}
          onUseDocument={(file, title) => setWorkbench({ file, title })}
        />
      )}

      {workspaceQuery.isPending ? (
        <DataStatePanel icon={Files} title="Loading documents">
          <p>Opening your document workspace.</p>
        </DataStatePanel>
      ) : null}
      {workspaceQuery.isError ? (
        <DataStatePanel icon={AlertTriangle} tone="error" title="Document inventory unavailable">
          <p>{workspaceQuery.error instanceof Error ? workspaceQuery.error.message : 'The document workspace could not be loaded.'}</p>
          <button className="secondary-button" type="button" onClick={() => {
            void workspaceQuery.refetch()
            if (!filters.employeeId) void queryClient.refetchQueries({ queryKey: ['document-studio'], type: 'active' })
          }}>Retry document access</button>
        </DataStatePanel>
      ) : null}

      {workspace ? (
        <>
          <section className="hr-documents-toolbar">
            <div className="hr-documents-toolbar__heading">
              <div><p className="eyebrow">Permanent files</p><h2>{filters.employeeId ? `Files for ${focusedEmployeeName}` : 'Saved document records'}</h2><p>{filters.employeeId ? 'Every current file assigned to this employee is shown below.' : 'Completed employee and company records stay here. Reusable controlled sources are clearly labeled and remain available from the libraries above.'}</p></div>
              {workspace.actor.canManageAny && !filters.employeeId ? <button className="primary-action" onClick={() => setWorkbench({})} type="button"><UploadCloud aria-hidden="true" size={18} />File a finished PDF</button> : null}
            </div>
            <div className="hr-documents-filters">
              <form onSubmit={submitSearch}>
                <label htmlFor="hr-document-search">Search</label>
                <div><Search aria-hidden="true" size={18} /><input id="hr-document-search" onChange={(event) => setSearchInput(event.target.value)} placeholder="Title, category, employee, or file" value={searchInput} /></div>
                <button className="secondary-button" type="submit">Search</button>
              </form>
              {!filters.employeeId ? <label>Record owner<select onChange={(event) => updateEmployeeFilter(event.target.value || undefined)} value={filters.employeeId ?? ''}><option value="">Company and authorized employees</option>{workspace.employees.map((employee) => <option key={employee.id} value={employee.id}>{employee.legalName}{employee.employeeNumber ? ` · ${employee.employeeNumber}` : ''}</option>)}</select></label> : null}
              <label>Vault<select onChange={(event) => updateFilter('vaultCode', event.target.value || undefined)} value={filters.vaultCode ?? ''}><option value="">All authorized vaults</option>{workspace.vaults.filter((vault) => isOrdinaryDocumentVault(vault) && vault.canView).map((vault) => <option key={vault.code} value={vault.code}>{vault.name}</option>)}</select></label>
              <label>Rows<select onChange={(event) => updateFilter('pageSize', Number(event.target.value) as PageSize)} value={filters.pageSize ?? 10}><option value={5}>5</option><option value={10}>10</option><option value={20}>20</option></select></label>
              <label className="hr-documents-archive-filter"><input checked={Boolean(filters.includeArchived)} onChange={(event) => updateFilter('includeArchived', event.target.checked)} type="checkbox" /><Archive aria-hidden="true" size={17} />Include archived</label>
            </div>
          </section>

          <section className="hr-documents-inventory">
            <div className="hr-documents-inventory__summary"><span><strong>{workspace.pagination.totalCount}</strong> matching records</span><span>Page {workspace.pagination.totalCount === 0 ? 0 : workspace.pagination.page} of {workspace.pagination.totalPages}</span></div>
            {ordinaryRecords.length === 0 ? (
              <DataStatePanel icon={Search} title={filters.employeeId ? `No documents filed to ${focusedEmployeeName}` : 'No saved records match these filters'}><p>{filters.employeeId ? 'Use Add document to place the first file on this employee record.' : 'Clear the search or choose another record owner or filing area.'}</p></DataStatePanel>
            ) : (
              <div className="hr-documents-list">
                {ordinaryRecords.map((document) => {
                  const isExpanded = expandedDocumentId === document.id
                  const detailsId = `hr-document-details-${document.id}`
                  // Employee-file records cannot be reusable company sources.
                  // For company records, preserve the v3 distinction between
                  // explicit null (ordinary record) and an absent rollout field
                  // (classification unavailable, so mutable actions fail closed).
                  const source = document.employeeId ? null : document.sourceMetadata
                  const presentation = presentDocumentRecord(document, source)
                  return (
                    <article className={`hr-document-row hr-document-row--${presentation.kind}`} key={document.id}>
                      <button aria-controls={detailsId} aria-expanded={isExpanded} className="hr-document-row__summary" onClick={() => setExpandedDocumentId(isExpanded ? null : document.id)} type="button">
                        <span className="hr-document-row__icon"><FileTypeIcon mimeType={document.version?.mimeType ?? null} /></span>
                        <span className="hr-document-row__identity"><strong>{document.title}</strong><span className={`hr-document-record-badge hr-document-record-badge--${presentation.kind}`}>{presentation.label}</span><small>{document.employeeLegalName ?? (source ? `${source.code} · Company library source` : source === undefined ? 'Company record · classification pending' : 'Company record')}{document.employeeNumber ? ` · ${document.employeeNumber}` : ''}</small></span>
                        <span className="hr-document-row__classification"><small>Category</small><strong>{document.category}</strong><em>{source?.recordClass ?? document.vaultCode}</em></span>
                        <span><small>Access &amp; file</small><strong>{classificationLabels[document.accessClassification]}</strong><em className={`hr-document-availability hr-document-availability--${document.canPreview || document.canDownload ? 'available' : 'unavailable'}`}>{document.version ? document.canPreview || document.canDownload ? 'Available' : 'Unavailable' : 'No file'}</em></span>
                        <span><small>Saved version</small><strong>{document.version ? `Version ${document.version.versionNumber}` : 'No file'}</strong><em>{document.version ? formatOperationalDateTime(document.version.uploadedAt) : 'No upload recorded'}</em></span>
                        <ChevronDown aria-hidden="true" className={isExpanded ? 'rotated' : ''} />
                      </button>
                      {isExpanded ? (
                        <div className="hr-document-row__details" id={detailsId}>
                          <dl>
                            <div><dt>Record type</dt><dd><strong>{presentation.label}</strong><span>{presentation.description}</span></dd></div>
                            <div><dt>Description</dt><dd>{document.description || 'No description recorded'}</dd></div>
                            <div><dt>Record owner</dt><dd>{document.employeeLegalName ? `${document.employeeLegalName}${document.employeeNumber ? ` · ${document.employeeNumber}` : ''}` : 'Company record'}</dd></div>
                            <div><dt>Category &amp; filing area</dt><dd>{document.category}<span>{document.vaultCode}</span></dd></div>
                            {source ? <div><dt>Source library metadata</dt><dd>{source.code} · {source.recordClass}<span>{source.section} · {source.sourceFilename}</span></dd></div> : null}
                            <div><dt>Effective / expiration</dt><dd>{formatDate(document.effectiveDate)}<span>Expires {formatDate(document.expirationDate)}</span></dd></div>
                            <div><dt>File</dt><dd>{document.version ? `${document.version.filename} · ${formatFileSize(document.version.sizeBytes)}` : 'No uploaded file'}</dd></div>
                          </dl>
                          <div aria-label={`Actions for ${document.title}`} className="hr-document-row__actions" role="group">
                            {document.canDownload && document.version?.mimeType === 'application/pdf' && presentation.workingCopyAllowed ? <button className="primary-action" disabled={openForWork.isPending} onClick={() => openForWork.mutate(document)} type="button"><FilePenLine aria-hidden="true" size={17} />{presentation.actionLabel}</button> : null}
                            {document.canPreview ? <button className={presentation.workingCopyAllowed ? 'secondary-button' : 'primary-action'} onClick={() => setAccessTarget({ action: 'preview', document })} type="button"><Eye aria-hidden="true" size={17} />{presentation.workingCopyAllowed ? 'Preview saved PDF' : presentation.actionLabel}</button> : null}
                            {document.canDownload ? <button className="secondary-button" onClick={() => setAccessTarget({ action: 'download', document })} type="button"><Download aria-hidden="true" size={17} />Download original file</button> : null}
                            {document.canManage && source === null ? <button className={document.archivedAt ? 'secondary-button' : 'danger-button'} onClick={() => { lifecycleMutation.reset(); setLifecycleTarget(document) }} type="button">{document.archivedAt ? <><RotateCcw aria-hidden="true" size={17} />Restore</> : <><Archive aria-hidden="true" size={17} />{document.employeeId ? 'Remove from employee file' : 'Archive'}</>}</button> : null}
                            {!document.canPreview && !document.canDownload ? <span>This file is not available for viewing or download. Contact an authorized HR administrator if it needs attention.</span> : null}
                          </div>
                        </div>
                      ) : null}
                    </article>
                  )
                })}
              </div>
            )}
            <div className="hr-documents-pagination">
              <button className="secondary-button" disabled={workspace.pagination.page <= 1} onClick={() => setFilters((current) => ({ ...current, page: Math.max(1, (current.page ?? 1) - 1) }))} type="button"><ChevronLeft aria-hidden="true" size={17} />Previous</button>
              <span>{workspace.pagination.totalCount === 0 ? 'No pages' : `${workspace.pagination.page} of ${workspace.pagination.totalPages}`}</span>
              <button className="secondary-button" disabled={workspace.pagination.page >= workspace.pagination.totalPages} onClick={() => setFilters((current) => ({ ...current, page: (current.page ?? 1) + 1 }))} type="button">Next<ChevronRight aria-hidden="true" size={17} /></button>
            </div>
          </section>

          {workbench ? <DocumentWorkbench employeeOnly={workbench.employeeOnly} initialEmployeeId={workbench.employeeId} initialFile={workbench.file} initialTitle={workbench.title} onClose={() => setWorkbench(null)} onSaved={() => void queryClient.invalidateQueries({ queryKey: ['hr-documents'] })} workspace={workspace} /> : null}
          {accessTarget ? <DocumentAccessModal action={accessTarget.action} document={accessTarget.document} onClose={() => setAccessTarget(null)} /> : null}
          {lifecycleTarget ? <DocumentLifecycleModal document={lifecycleTarget} error={lifecycleMutation.error} busy={lifecycleMutation.isPending} onClose={() => setLifecycleTarget(null)} onConfirm={() => lifecycleMutation.mutate(lifecycleTarget)} /> : null}
          {openForWork.isError ? <div className="toast toast--error" role="alert">{openForWork.error instanceof Error ? openForWork.error.message : 'The working copy could not be opened.'}</div> : null}
          {lifecycleMessage ? <div className="toast toast--success" role="status"><span>{lifecycleMessage}</span><button aria-label="Dismiss document update" onClick={() => setLifecycleMessage(null)} type="button">×</button></div> : null}
        </>
      ) : null}
    </main>
  )
}

function DocumentAccessModal({ action, document, onClose }: { action: AccessAction; document: HrDocumentRecord; onClose: () => void }) {
  const started = useRef(false)
  const [preview, setPreview] = useState<{ bytes?: Uint8Array; mimeType: string; text?: string; url?: string } | null>(null)
  const accessMutation = useMutation({
    mutationFn: () => getHrDocumentBlob(document.id, action),
    onSuccess: async ({ blob, filename }) => {
      if (action === 'download') {
        const url = URL.createObjectURL(blob)
        const anchor = window.document.createElement('a')
        anchor.href = url
        anchor.download = filename
        anchor.click()
        URL.revokeObjectURL(url)
        onClose()
        return
      }
      if (blob.type === 'application/pdf') {
        setPreview({ bytes: new Uint8Array(await blob.arrayBuffer()), mimeType: blob.type })
      } else if (blob.type.startsWith('text/')) {
        setPreview({ mimeType: blob.type, text: await blob.text() })
      } else {
        setPreview({ mimeType: blob.type, url: URL.createObjectURL(blob) })
      }
    },
  })

  useEffect(() => {
    if (started.current) return
    started.current = true
    accessMutation.mutate()
  }, [accessMutation])

  useEffect(() => () => { if (preview?.url) URL.revokeObjectURL(preview.url) }, [preview?.url])

  return (
    <ModalDialog busy={accessMutation.isPending} busyLabel={action === 'preview' ? 'Opening document…' : 'Preparing download…'} className="hr-document-modal hr-document-access-modal" description={`${document.employeeLegalName ?? 'Company record'} · ${document.category}`} onClose={onClose} title={`${action === 'preview' ? 'Preview' : 'Download'} ${document.title}`}>
      {preview ? (
        <div className="hr-document-preview">
          {preview.mimeType === 'application/pdf' && preview.bytes ? <SecurePdfViewer bytes={preview.bytes} title={document.title} /> : null}
          {preview.mimeType.startsWith('image/') && preview.url ? <img alt={`Preview of ${document.title}`} src={preview.url} /> : null}
          {preview.text !== undefined ? <pre>{preview.text}</pre> : null}
          <div className="modal-actions"><button className="secondary-button" onClick={onClose} type="button">Close preview</button></div>
        </div>
      ) : (
        <div className="document-access-progress">
          <div className="hr-document-access-summary"><FileTypeIcon mimeType={document.version?.mimeType ?? null} /><div><strong>{document.version?.filename ?? document.title}</strong><span>{classificationLabels[document.accessClassification]} · Access is recorded in the audit history.</span></div></div>
          {accessMutation.isError ? <p className="form-error" role="alert">{accessMutation.error instanceof Error ? accessMutation.error.message : 'Document access could not be completed.'}</p> : null}
          <div className="modal-actions"><button className="secondary-button" onClick={onClose} type="button">Close</button>{accessMutation.isError ? <button className="primary-action" disabled={accessMutation.isPending} onClick={() => accessMutation.mutate()} type="button">Try again</button> : null}</div>
        </div>
      )}
    </ModalDialog>
  )
}

function DocumentLifecycleModal({ busy, document, error, onClose, onConfirm }: { busy: boolean; document: HrDocumentRecord; error: unknown; onClose: () => void; onConfirm: () => void }) {
  const restoring = Boolean(document.archivedAt)
  const destination = document.employeeLegalName ? `${document.employeeLegalName}'s employee file` : 'company documents'
  return <ModalDialog busy={busy} busyLabel={restoring ? 'Restoring document…' : 'Removing document…'} className="hr-document-lifecycle-modal" description={`${document.title} · ${destination}`} dialogRole="alertdialog" dismissible={!busy} onClose={onClose} title={restoring ? 'Restore this document?' : 'Remove this document from the active file?'}>
      <div className="hr-document-lifecycle-confirm">
        {restoring ? <RotateCcw aria-hidden="true" size={34} /> : <Archive aria-hidden="true" size={34} />}
        <p>{restoring ? `This returns the document to ${destination}.` : 'The file and its audit history will be preserved. Authorized HR users can restore it from Include archived.'}</p>
        {error ? <p className="form-error" role="alert">{error instanceof Error ? error.message : 'The document could not be updated.'}</p> : null}
        <div className="modal-actions"><button className="secondary-button" disabled={busy} onClick={onClose} type="button">Cancel</button><button className={restoring ? 'primary-action' : 'danger-button'} disabled={busy} onClick={onConfirm} type="button">{restoring ? 'Restore document' : 'Remove document'}</button></div>
      </div>
    </ModalDialog>
}
