import { type FormEvent, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { AlertTriangle, CheckCircle2, FileCheck2, FileCog, FilePenLine, FileSignature, FileStack, FolderInput, GraduationCap, Plus, Search, Send, Settings, ShieldAlert, ShieldCheck, UploadCloud, Users, Workflow, XCircle } from 'lucide-react'
import { Link } from 'react-router-dom'
import { ModalDialog } from './ModalDialog'
import { isOrdinaryDocumentRecord } from './documentWorkspaceVisibility'
import { DataStatePanel } from './DataStatePanel'
import { HrDocumentLibrary } from './HrDocumentLibrary'
import {
  addDocumentTemplateField,
  createDocumentPolicy,
  createDocumentTemplate,
  createSignatureEnvelope,
  getDocumentStudioWorkspace,
  publishDocumentTemplate,
  sendSignatureEnvelope,
  voidSignatureEnvelope,
  type DocumentStudioEnvelope,
  type DocumentStudioTemplate,
} from '../data/documentStudio'
import type { HrDocumentWorkspace } from '../data/hrDocuments'
import { formatOperationalDateTime } from '../lib/time'

type StudioTab = 'forms' | 'learning' | 'management' | 'overview' | 'signatures'
type ManagementView = 'policies' | 'processing' | 'templates'

function statusLabel(value: string) { return value.replaceAll('_', ' ') }

export function DocumentStudioDashboard({ documents, onFileEmployeeDocument, onUploadDocument, onUseDocument }: { documents?: HrDocumentWorkspace; onFileEmployeeDocument?: () => void; onUploadDocument?: () => void; onUseDocument?: (file: File, title: string) => void }) {
  const client = useQueryClient()
  const [tab, setTab] = useState<StudioTab>('overview')
  const [requestedManagementView, setManagementView] = useState<ManagementView>('templates')
  const [modal, setModal] = useState<'policy' | 'template' | 'envelope' | null>(null)
  const [fieldTarget, setFieldTarget] = useState<DocumentStudioTemplate | null>(null)
  const query = useQuery({ queryFn: () => getDocumentStudioWorkspace(), queryKey: ['document-studio'] })
  const refresh = () => client.invalidateQueries({ queryKey: ['document-studio'] })
  if (query.isPending) return <DataStatePanel icon={FileStack} title="Loading Document Center"><p>Opening document tools and recent activity.</p></DataStatePanel>
  if (query.isError) return <DataStatePanel icon={AlertTriangle} tone="error" title="Document Center unavailable">
    <p>{query.error instanceof Error ? query.error.message : 'The workspace could not be loaded.'}</p>
    <button className="secondary-button" type="button" onClick={() => {
      void query.refetch()
      void client.refetchQueries({ queryKey: ['hr-documents'], type: 'active' })
    }}>Retry Document Center</button>
  </DataStatePanel>
  const data = query.data
  const managementView: ManagementView = (
    (requestedManagementView === 'templates' && data.permissions.canManageTemplates)
    || (requestedManagementView === 'policies' && data.permissions.canManagePolicies)
    || (requestedManagementView === 'processing' && data.permissions.canManageSignatures)
  ) ? requestedManagementView : data.permissions.canManageTemplates ? 'templates' : data.permissions.canManagePolicies ? 'policies' : 'processing'
  const availableDocumentCount = documents?.documents.filter((item) => isOrdinaryDocumentRecord(item) && item.version?.scanState === 'clean').length ?? 0
  const activePolicyCount = data.policies.filter((item) => item.active).length
  return (
    <section className="document-studio">
      {(!data.releaseState.documentPipeline || !data.releaseState.workspace || (tab === 'management' && managementView === 'processing')) ? <div className={`document-studio__release ${data.releaseState.documentPipeline && data.releaseState.workspace ? 'ready' : 'held'}`}>
        {data.releaseState.documentPipeline && data.releaseState.workspace ? <ShieldCheck size={22}/> : <ShieldAlert size={22}/>}<div><strong>{data.releaseState.documentPipeline && data.releaseState.workspace ? 'Document services ready' : 'Document services unavailable'}</strong><span>{data.releaseState.documentPipeline && data.releaseState.workspace ? 'Upload, preview, delivery, signing, and recovery are available.' : 'Document uploads are temporarily unavailable. Please try again shortly.'}</span></div>
      </div> : null}
      {tab==='signatures' || tab==='management' ? <div className="document-studio__metrics">
        <article><FileStack/><span>Documents</span><strong>{data.summary.documents}</strong></article>
        <article><FileCog/><span>Templates</span><strong>{data.summary.templates}</strong></article>
        <article><Workflow/><span>Awaiting action</span><strong>{data.summary.awaitingAction}</strong></article>
        <article><CheckCircle2/><span>Completed</span><strong>{data.summary.completed}</strong></article>
        <article className={data.summary.exceptions ? 'attention' : ''}><AlertTriangle/><span>Exceptions</span><strong>{data.summary.exceptions}</strong></article>
      </div> : null}
      <div className="document-studio__tabs" role="tablist" aria-label="Document Studio sections">
        {([
          ['overview', 'Start'],
          ['forms', 'Forms & source catalog'],
          ['learning', 'Guides, policies & training'],
          ['signatures', 'Signature requests'],
          ...(data.permissions.canManageTemplates || data.permissions.canManagePolicies || data.permissions.canManageSignatures ? [['management', 'Manage system']] : []),
        ] as Array<[StudioTab, string]>).map(([item, label]) => <button aria-selected={tab===item} className={tab===item?'active':''} key={item} onClick={()=>setTab(item)} role="tab" type="button">{label}</button>)}
      </div>
      {tab==='overview' ? <>
        <div className="document-studio__quick-actions" aria-label="Document Center quick start">
          <span aria-hidden="true" className="document-studio__quick-actions-icon"><FileCheck2 size={26}/></span>
          <div className="document-studio__quick-actions-copy">
            <p className="eyebrow">Simple document work</p>
            <h2>What would you like to do?</h2>
            <span>Choose a starting point below. We’ll guide you through completing, reviewing, and saving or sending the document.</span>
          </div>
          <ol aria-label="Document work steps" className="document-studio__quick-actions-steps">
            <li><span>1</span><strong>Choose</strong></li>
            <li><span>2</span><strong>Answer</strong></li>
            <li><span>3</span><strong>Review &amp; finish</strong></li>
          </ol>
        </div>
        <div className="document-studio__launch-grid">{data.permissions.canUpload&&onUploadDocument?<button onClick={onUploadDocument} type="button"><span><FilePenLine/></span><strong>Use an outside PDF</strong><small>Upload a proposal or other document and work on it now. No policy, template, filing section, or setup wizard is required.</small></button>:null}<button onClick={()=>setTab('forms')} type="button"><span><Search/></span><strong>Start a guided form</strong><small>Choose a form, answer clear questions, and review the completed PDF</small></button>{data.permissions.canUpload&&onFileEmployeeDocument?<button onClick={onFileEmployeeDocument} type="button"><span><FolderInput/></span><strong>File a finished employee record</strong><small>Complete a PDF and save it with the right person</small></button>:null}<button onClick={()=>setTab('learning')} type="button"><span><GraduationCap/></span><strong>Open a guide, policy, or training item</strong><small>Reference material stays separate from finished records</small></button></div><p className="document-studio__simple-note">Available forms open immediately. References remain preview-only, and finished records stay separate.</p><div className="document-studio__overview"><article><FilePenLine/><div><h3>Answer clear questions</h3><p>Choose an available form and complete its labeled questions. A separate approval is not required before routine use.</p></div></article><article><FileSignature/><div><h3>Review before finishing</h3><p>Preview the exact completed PDF, then download it, send it, or add it to an employee record.</p></div></article><article><Users/><div><h3>Find finished work easily</h3><p>Finished employee and company records stay in Saved document records; sent documents and responses stay in <Link to="/my-documents">My Documents</Link>.</p></div></article></div>
      </> : null}
      {tab==='forms' ? <HrDocumentLibrary collection="forms" mode="studio" onUseDocument={onUseDocument}/> : null}
      {tab==='learning' ? <HrDocumentLibrary collection="learning" mode="studio" onUseDocument={onUseDocument}/> : null}
      {tab==='signatures' ? <StudioEnvelopes activePolicyCount={activePolicyCount} canManagePolicies={data.permissions.canManagePolicies} availableDocumentCount={availableDocumentCount} data={data.envelopes} onCreate={onUploadDocument??(()=>setTab('forms'))} onCreatePolicy={()=>setModal('policy')} onRefresh={refresh} onUpload={onUploadDocument??(()=>setTab('forms'))} onUseExisting={()=>setModal('envelope')} permitted={data.permissions.canRequestSignatures} released={data.releaseState.signatures} /> : null}
      {tab==='management' ? <div className="document-studio__management"><div className="document-studio__management-tabs" role="tablist" aria-label="Document system administration">{data.permissions.canManageTemplates?<button aria-selected={managementView==='templates'} className={managementView==='templates'?'active':''} onClick={()=>setManagementView('templates')} role="tab" type="button"><FileCog size={17}/>Templates</button>:null}{data.permissions.canManagePolicies?<button aria-selected={managementView==='policies'} className={managementView==='policies'?'active':''} onClick={()=>setManagementView('policies')} role="tab" type="button"><ShieldCheck size={17}/>Policies</button>:null}{data.permissions.canManageSignatures?<button aria-selected={managementView==='processing'} className={managementView==='processing'?'active':''} onClick={()=>setManagementView('processing')} role="tab" type="button"><Settings size={17}/>Processing</button>:null}</div>{managementView==='templates'?<StudioTemplates data={data.templates} onAddField={setFieldTarget} onCreate={()=>setModal('template')} onRefresh={refresh} permitted={data.permissions.canManageTemplates && Boolean(documents)} />:null}{managementView==='policies'?<StudioPolicies data={data.policies} onCreate={()=>setModal('policy')} permitted={data.permissions.canManagePolicies}/>:null}{managementView==='processing'?<div className="document-studio__section"><div className="document-studio__heading"><div><h2>Document processing</h2><p>System status for administrators. Routine HR work does not require this screen.</p></div></div><div className="document-studio__list">{data.processing.length ? data.processing.map((job)=><article key={job.id}><div><strong>{job.documentTitle}</strong><span>{statusLabel(job.jobType)} · attempt {job.attemptCount}</span></div><span className={`document-studio__status is-${job.status}`}>{statusLabel(job.status)}</span>{job.lastErrorCode?<small>{job.lastErrorCode}</small>:null}</article>):<div className="document-studio__empty"><CheckCircle2/><strong>No processing exceptions</strong><span>Background document work is clear.</span></div>}</div></div>:null}</div> : null}
      {modal==='policy' ? <PolicyModal onClose={()=>setModal(null)} onSaved={async()=>{setModal(null);await refresh()}} />:null}
      {modal==='template' && documents ? <TemplateModal documents={documents} policies={data.policies} onClose={()=>setModal(null)} onSaved={async()=>{setModal(null);await refresh()}} />:null}
      {modal==='envelope' && documents ? <EnvelopeModal documents={documents} policies={data.policies} templates={data.templates} onClose={()=>setModal(null)} onSaved={async()=>{setModal(null);await refresh()}} />:null}
      {fieldTarget ? <TemplateFieldModal template={fieldTarget} onClose={()=>setFieldTarget(null)} onSaved={async()=>{setFieldTarget(null);await refresh()}} />:null}
    </section>
  )
}

function StudioTemplates({data,onAddField,onCreate,onRefresh,permitted}:{data:DocumentStudioTemplate[];onAddField:(value:DocumentStudioTemplate)=>void;onCreate:()=>void;onRefresh:()=>Promise<unknown>;permitted:boolean}){
  const publish=useMutation({mutationFn:publishDocumentTemplate,onSuccess:()=>onRefresh()})
  return <div className="document-studio__section"><div className="document-studio__heading"><div><h2>Templates &amp; fields</h2><p>Versioned PDF sources with normalized field coordinates and signer-role mapping.</p></div>{permitted?<button className="primary-action" onClick={onCreate} type="button"><Plus size={17}/>New template</button>:null}</div><div className="document-studio__list">{data.length?data.map((template)=><article key={template.id}><div><strong>{template.name}</strong><span>{template.code} · {template.category} · {template.fieldCount} fields</span><small>{template.sourceDocumentTitle??'Source pending'} · {template.policyName??'Policy pending'}</small></div><span className={`document-studio__status is-${template.status}`}>{statusLabel(template.status)}</span>{permitted&&template.status==='draft'?<div className="document-studio__row-actions"><button className="secondary-button secondary-button--small" onClick={()=>onAddField(template)} type="button">Add field</button><button className="primary-action primary-action--small" disabled={publish.isPending||template.fieldCount<1} onClick={()=>publish.mutate(template.id)} type="button">Publish</button></div>:null}</article>):<div className="document-studio__empty"><FileCog/><strong>No templates yet</strong><span>Create one from an available PDF after document services are ready.</span></div>}</div>{publish.isError?<p className="form-error">{publish.error instanceof Error?publish.error.message:'The template could not be published.'}</p>:null}</div>
}

function StudioEnvelopes({activePolicyCount,availableDocumentCount,canManagePolicies,data,onCreate,onCreatePolicy,onRefresh,onUpload,onUseExisting,permitted,released}:{activePolicyCount:number;availableDocumentCount:number;canManagePolicies:boolean;data:DocumentStudioEnvelope[];onCreate:()=>void;onCreatePolicy:()=>void;onRefresh:()=>Promise<unknown>;onUpload:()=>void;onUseExisting:()=>void;permitted:boolean;released:boolean}){
  const [voiding,setVoiding]=useState<DocumentStudioEnvelope|null>(null)
  const send=useMutation({mutationFn:sendSignatureEnvelope,onSuccess:()=>onRefresh()})
  const readyToCreate = released && availableDocumentCount > 0 && activePolicyCount > 0
  return <div className="document-studio__section"><div className="document-studio__heading"><div><h2>Signature requests</h2><p>Send new outside documents or track requests that are already in progress.</p></div>{permitted?<div className="document-studio__row-actions"><button className="secondary-button" disabled={!readyToCreate} onClick={onUseExisting} title={readyToCreate?'Use a document already in SygShift':'Upload an available document and make an active policy available first'} type="button">Use existing document</button><button className="primary-action" disabled={!released} onClick={onCreate} type="button"><Plus size={17}/>Send new document</button></div>:null}</div>{!released?<p className="document-studio__notice">Signature execution remains closed until document services are ready.</p>:null}{released&&permitted&&availableDocumentCount===0?<div className="document-studio__guided-notice"><UploadCloud size={21}/><div><strong>No existing document is available yet</strong><span>You can use Send new document to upload, save, and deliver a file in one guided process.</span></div><button className="secondary-button secondary-button--small" onClick={onUpload} type="button">Upload for records only</button></div>:null}{released&&permitted&&activePolicyCount===0?<div className="document-studio__guided-notice"><ShieldCheck size={21}/><div><strong>An approved signing policy is required</strong><span>A Document Studio administrator must restore the standard protected policy. Employees should not have to choose it for ordinary requests.</span></div>{canManagePolicies?<button className="secondary-button secondary-button--small" onClick={onCreatePolicy} type="button">Open policy setup</button>:null}</div>:null}<div className="document-studio__list">{data.length?data.map((envelope)=><article key={envelope.id}><div><strong>{envelope.title}</strong><span>{envelope.documentTitle} · {envelope.policyName}</span><small>{envelope.completedRecipientCount}/{envelope.recipientCount} complete · Created {formatOperationalDateTime(envelope.createdAt)}</small></div><span className={`document-studio__status is-${envelope.status}`}>{statusLabel(envelope.status)}</span>{permitted?<div className="document-studio__row-actions">{envelope.status==='draft'?<button className="primary-action primary-action--small" disabled={send.isPending} onClick={()=>send.mutate(envelope.id)} type="button"><Send size={15}/>Send</button>:null}{!['completed','voided','archived'].includes(envelope.status)?<button className="secondary-button secondary-button--small danger" onClick={()=>setVoiding(envelope)} type="button"><XCircle size={15}/>Void</button>:null}</div>:null}</article>):<div className="document-studio__empty"><FileSignature/><strong>No signature requests</strong><span>New and completed document requests will appear here.</span></div>}</div>{send.isError?<p className="form-error">{send.error instanceof Error?send.error.message:'The envelope could not be sent.'}</p>:null}{voiding?<VoidEnvelopeModal envelope={voiding} onClose={()=>setVoiding(null)} onSaved={async()=>{setVoiding(null);await onRefresh()}}/>:null}</div>
}

function StudioPolicies({data,onCreate,permitted}:{data:Array<{id:string;name:string;code:string;versionNumber:number;category:string;jurisdiction:string;executionMethod:string;authenticationTier:string;routingMode:string;regulated:boolean;active:boolean}>;onCreate:()=>void;permitted:boolean}){
  return <div className="document-studio__section"><div className="document-studio__heading"><div><h2>Document policies</h2><p>Versioned consent, authentication, routing, jurisdiction, retention, and completion rules.</p></div>{permitted?<button className="primary-action" onClick={onCreate} type="button"><Plus size={17}/>New policy version</button>:null}</div><div className="document-studio__list">{data.length?data.map((policy)=><article key={policy.id}><div><strong>{policy.name}</strong><span>{policy.code} · version {policy.versionNumber} · {policy.category}</span><small>{policy.jurisdiction} · {statusLabel(policy.executionMethod)} · {policy.authenticationTier} authentication · {policy.routingMode}</small></div><span className={`document-studio__status ${policy.active?'is-published':'is-superseded'}`}>{policy.active?'active':'superseded'}</span></article>):<div className="document-studio__empty"><ShieldCheck/><strong>No policies yet</strong><span>Create the approved execution policy before building a signature template.</span></div>}</div></div>
}

function PolicyModal({onClose,onSaved}:{onClose:()=>void;onSaved:()=>void}){
  const [form,setForm]=useState({policyCode:'EMPLOYEE_ACK',name:'Employee acknowledgment',documentCategory:'Employment document',jurisdiction:'US',executionMethod:'electronic',authenticationTier:'standard',routingMode:'sequential',consentText:'I have reviewed this document and agree to use an electronic signature or acknowledgment. I understand this electronic action is legally binding to the extent permitted by the applicable policy and law.',consentVersion:'1.0',expirationDays:'14',retentionPolicyCode:'MANUAL_REVIEW'})
  const mutation=useMutation({mutationFn:createDocumentPolicy,onSuccess:onSaved})
  const submit=(event:FormEvent)=>{event.preventDefault();mutation.mutate({...form,expirationDays:Number(form.expirationDays),electronicSignaturePermitted:true,signerRoles:['employee'],reminderSchedule:[3,7],allowsDecline:true,allowsCorrectionRequest:true,completedPdfRequired:true,auditCertificateRequired:true})}
  return <ModalDialog busy={mutation.isPending} busyLabel="Creating protected policy…" className="document-studio-modal" description="Publishing creates a new immutable policy version and retires the prior active version with the same code." onClose={onClose} title="New document policy version"><form className="document-studio-form" onSubmit={submit}><div className="form-grid"><label>Policy code<input maxLength={80} onChange={e=>setForm({...form,policyCode:e.target.value.toUpperCase().replace(/[^A-Z0-9_-]/g,'')})} required value={form.policyCode}/></label><label>Name<input maxLength={160} onChange={e=>setForm({...form,name:e.target.value})} required value={form.name}/></label><label>Category<input maxLength={100} onChange={e=>setForm({...form,documentCategory:e.target.value})} required value={form.documentCategory}/></label><label>Jurisdiction<input maxLength={80} onChange={e=>setForm({...form,jurisdiction:e.target.value})} required value={form.jurisdiction}/></label><label>Authentication<select onChange={e=>setForm({...form,authenticationTier:e.target.value})} value={form.authenticationTier}><option value="standard">Standard verified session</option><option value="elevated">Fresh MFA (10 minutes)</option><option value="specialized">Specialized external process</option></select></label><label>Routing<select onChange={e=>setForm({...form,routingMode:e.target.value})} value={form.routingMode}><option value="sequential">Sequential</option><option value="parallel">Parallel</option></select></label><label>Expires after (days)<input min={1} max={3650} onChange={e=>setForm({...form,expirationDays:e.target.value})} type="number" value={form.expirationDays}/></label><label className="wide">Consent statement<textarea maxLength={4000} onChange={e=>setForm({...form,consentText:e.target.value})} required rows={5} value={form.consentText}/></label></div>{mutation.isError?<p className="form-error">{mutation.error instanceof Error?mutation.error.message:'The policy could not be created.'}</p>:null}<div className="modal-actions"><button className="secondary-button" onClick={onClose} type="button">Cancel</button><button className="primary-action" type="submit">Publish policy version</button></div></form></ModalDialog>
}

function TemplateModal({documents,policies,onClose,onSaved}:{documents:HrDocumentWorkspace;policies:Array<{id:string;name:string;active:boolean}>;onClose:()=>void;onSaved:()=>void}){
  const availablePdfs=documents.documents.filter(item=>isOrdinaryDocumentRecord(item)&&item.version?.scanState==='clean'&&item.version.mimeType==='application/pdf')
  const [form,setForm]=useState({documentId:'',policyId:policies.find(item=>item.active)?.id??'',templateCode:'',name:'',description:'',category:'Employment document',changeReason:'Initial controlled template version.'})
  const mutation=useMutation({mutationFn:createDocumentTemplate,onSuccess:onSaved})
  return <ModalDialog busy={mutation.isPending} busyLabel="Creating template…" className="document-studio-modal" description="The source PDF and policy are pinned to this immutable template version." onClose={onClose} title="Create document template">
    <form className="document-studio-form" onSubmit={e=>{e.preventDefault();mutation.mutate(form)}}>
      <div className="form-grid">
        <label className="wide">Available PDF source<select onChange={e=>setForm({...form,documentId:e.target.value})} required value={form.documentId}><option value="">Choose a source document</option>{availablePdfs.map(item=><option key={item.id} value={item.id}>{item.title} · version {item.version?.versionNumber}</option>)}</select></label>
        <label>Template code<input onChange={e=>setForm({...form,templateCode:e.target.value.toUpperCase().replace(/[^A-Z0-9_-]/g,'')})} required value={form.templateCode}/></label>
        <label>Template name<input onChange={e=>setForm({...form,name:e.target.value})} required value={form.name}/></label>
        <label>Policy<select onChange={e=>setForm({...form,policyId:e.target.value})} required value={form.policyId}><option value="">Choose a policy</option>{policies.filter(item=>item.active).map(item=><option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
        <label>Category<input onChange={e=>setForm({...form,category:e.target.value})} required value={form.category}/></label>
        <label className="wide">Description<textarea onChange={e=>setForm({...form,description:e.target.value})} rows={2} value={form.description}/></label>
        <label className="wide">Version reason<textarea onChange={e=>setForm({...form,changeReason:e.target.value})} required rows={2} value={form.changeReason}/></label>
      </div>
      {!availablePdfs.length?<p className="document-studio__notice">An available PDF is required before a template can be created.</p>:null}
      {mutation.isError?<p className="form-error">{mutation.error instanceof Error?mutation.error.message:'The template could not be created.'}</p>:null}
      <div className="modal-actions"><button className="secondary-button" onClick={onClose} type="button">Cancel</button><button className="primary-action" disabled={!availablePdfs.length} type="submit">Create draft template</button></div>
    </form>
  </ModalDialog>
}

function TemplateFieldModal({template,onClose,onSaved}:{template:DocumentStudioTemplate;onClose:()=>void;onSaved:()=>void}){
  const [form,setForm]=useState({fieldKey:'',fieldType:'text',label:'',description:'',pageNumber:1,xRatio:.1,yRatio:.1,widthRatio:.3,heightRatio:.05,tabOrder:template.fieldCount+1,required:true,readOnly:false,signerRoleCode:'employee',semanticMapping:'',authoritative:false,sensitive:false,downloadable:true})
  const mutation=useMutation({mutationFn:(body:Record<string,unknown>)=>addDocumentTemplateField(template.currentVersionId!,body),onSuccess:onSaved})
  return <ModalDialog busy={mutation.isPending} busyLabel="Adding template field…" className="document-studio-modal" description="Coordinates are percentages of the PDF page, so field placement remains stable at every display size." onClose={onClose} title={`Add field to ${template.name}`}><form className="document-studio-form" onSubmit={e=>{e.preventDefault();mutation.mutate({...form,validationRules:{},options:[],conditionalRules:{}})}}><div className="form-grid"><label>Field key<input onChange={e=>setForm({...form,fieldKey:e.target.value.toLowerCase().replace(/[^a-z0-9_.-]/g,'')})} required value={form.fieldKey}/></label><label>Label<input onChange={e=>setForm({...form,label:e.target.value})} required value={form.label}/></label><label>Type<select onChange={e=>setForm({...form,fieldType:e.target.value})} value={form.fieldType}><option value="text">Text</option><option value="date">Date</option><option value="checkbox">Checkbox</option><option value="initials">Initials</option><option value="signature">Signature</option><option value="signer_date">Signer date</option><option value="acknowledgment">Acknowledgment</option></select></label><label>Signer role<input onChange={e=>setForm({...form,signerRoleCode:e.target.value})} value={form.signerRoleCode}/></label><label>Page<input min={1} onChange={e=>setForm({...form,pageNumber:Number(e.target.value)})} type="number" value={form.pageNumber}/></label><label>Tab order<input min={1} onChange={e=>setForm({...form,tabOrder:Number(e.target.value)})} type="number" value={form.tabOrder}/></label>{(['xRatio','yRatio','widthRatio','heightRatio'] as const).map(key=><label key={key}>{key.replace('Ratio',' %')}<input max={100} min={0} onChange={e=>setForm({...form,[key]:Number(e.target.value)/100})} step={1} type="number" value={Math.round(form[key]*100)}/></label>)}<label className="checkbox-row"><input checked={form.required} onChange={e=>setForm({...form,required:e.target.checked})} type="checkbox"/>Required</label><label className="checkbox-row"><input checked={form.sensitive} onChange={e=>setForm({...form,sensitive:e.target.checked})} type="checkbox"/>Sensitive field</label></div>{mutation.isError?<p className="form-error">{mutation.error instanceof Error?mutation.error.message:'The field could not be added.'}</p>:null}<div className="modal-actions"><button className="secondary-button" onClick={onClose} type="button">Cancel</button><button className="primary-action" type="submit">Add field</button></div></form></ModalDialog>
}

function EnvelopeModal({documents,policies,templates,onClose,onSaved}:{documents:HrDocumentWorkspace;policies:Array<{id:string;name:string;active:boolean}>;templates:DocumentStudioTemplate[];onClose:()=>void;onSaved:()=>void}){
  const availableDocuments=documents.documents.filter(item=>isOrdinaryDocumentRecord(item)&&item.version?.scanState==='clean')
  const activePolicies=policies.filter(item=>item.active)
  const [form,setForm]=useState({documentId:'',templateVersionId:'',policyId:policies.find(item=>item.active)?.id??'',title:'',message:'Please review and complete this protected document.',expiresAt:'',employeeId:'',recipientRole:'employee',requiredAction:'sign'})
  const mutation=useMutation({mutationFn:createSignatureEnvelope,onSuccess:onSaved})
  const submit=(event:FormEvent)=>{event.preventDefault();mutation.mutate({documentId:form.documentId,templateVersionId:form.templateVersionId||null,policyId:form.policyId,title:form.title,message:form.message,expiresAt:form.expiresAt?new Date(form.expiresAt).toISOString():null,idempotencyKey:crypto.randomUUID(),recipients:[{employeeId:form.employeeId,recipientRole:form.recipientRole,requiredAction:form.requiredAction,routingOrder:1,authenticationTier:'standard'}]})}
  return <ModalDialog busy={mutation.isPending} busyLabel="Preparing signature envelope…" className="document-studio-modal" description="This creates a draft pinned to the current available document version. A reusable template is optional." onClose={onClose} title="New signature envelope">
    <form className="document-studio-form" onSubmit={submit}>
      <div className="form-grid">
        <label className="wide">Document<select onChange={e=>setForm({...form,documentId:e.target.value})} required value={form.documentId}><option value="">Choose an available document</option>{availableDocuments.map(item=><option key={item.id} value={item.id}>{item.title}</option>)}</select></label>
        <label>Policy<select onChange={e=>setForm({...form,policyId:e.target.value})} required value={form.policyId}><option value="">Choose a policy</option>{activePolicies.map(item=><option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
        <label>Template <small>Optional</small><select onChange={e=>setForm({...form,templateVersionId:e.target.value})} value={form.templateVersionId}><option value="">Send document without placed fields</option>{templates.filter(item=>item.status==='published'&&item.currentVersionId).map(item=><option key={item.id} value={item.currentVersionId!}>{item.name}</option>)}</select></label>
        <label className="wide">Envelope title<input onChange={e=>setForm({...form,title:e.target.value})} required value={form.title}/></label>
        <label>Recipient<select onChange={e=>setForm({...form,employeeId:e.target.value})} required value={form.employeeId}><option value="">Choose an employee</option>{documents.employees.map(item=><option key={item.id} value={item.id}>{item.legalName}</option>)}</select></label>
        <label>Required action<select onChange={e=>setForm({...form,requiredAction:e.target.value})} value={form.requiredAction}><option value="sign">Sign</option><option value="acknowledge">Acknowledge</option><option value="approve">Approve</option><option value="certify">Certify</option><option value="review">Review</option></select></label>
        <label>Recipient role<input onChange={e=>setForm({...form,recipientRole:e.target.value})} required value={form.recipientRole}/></label>
        <label>Expires<input onChange={e=>setForm({...form,expiresAt:e.target.value})} type="datetime-local" value={form.expiresAt}/></label>
        <label className="wide">Message<textarea onChange={e=>setForm({...form,message:e.target.value})} rows={3} value={form.message}/></label>
      </div>
      {!availableDocuments.length?<p className="document-studio__notice">Upload a document to make it available before creating this request.</p>:null}
      {!activePolicies.length?<p className="document-studio__notice">No active electronic-signature policy is available to your account.</p>:null}
      {mutation.isError?<p className="form-error">{mutation.error instanceof Error?mutation.error.message:'The envelope could not be created.'}</p>:null}
      <div className="modal-actions"><button className="secondary-button" onClick={onClose} type="button">Cancel</button><button className="primary-action" disabled={!availableDocuments.length||!activePolicies.length} type="submit">Create draft envelope</button></div>
    </form>
  </ModalDialog>
}

function VoidEnvelopeModal({envelope,onClose,onSaved}:{envelope:DocumentStudioEnvelope;onClose:()=>void;onSaved:()=>void}){
  const [reason,setReason]=useState('')
  const mutation=useMutation({mutationFn:()=>voidSignatureEnvelope(envelope.id,reason),onSuccess:onSaved})
  return <ModalDialog busy={mutation.isPending} busyLabel="Voiding envelope…" className="document-studio-modal" description="The envelope and all remaining recipient actions will close. Existing audit evidence is preserved." onClose={onClose} title={`Void ${envelope.title}`}><form className="document-studio-form" onSubmit={e=>{e.preventDefault();mutation.mutate()}}><label>Required reason<textarea autoFocus minLength={8} onChange={e=>setReason(e.target.value)} required rows={4} value={reason}/></label>{mutation.isError?<p className="form-error">{mutation.error instanceof Error?mutation.error.message:'The envelope could not be voided.'}</p>:null}<div className="modal-actions"><button className="secondary-button" onClick={onClose} type="button">Keep envelope</button><button className="primary-action danger" disabled={reason.trim().length<8} type="submit">Void envelope</button></div></form></ModalDialog>
}
