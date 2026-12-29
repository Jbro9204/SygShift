import { SygilantRelatedWork } from '../components/SygilantRelatedWork'
import '@fontsource/alex-brush/400.css'
import '@fontsource/allura/400.css'
import '@fontsource/dancing-script/600.css'
import '@fontsource/great-vibes/400.css'
import { type FormEvent, type PointerEvent as ReactPointerEvent, useEffect, useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { AlertTriangle, CheckCircle2, Download, Eye, FileCheck2, Files, PenLine, ShieldCheck, Upload } from 'lucide-react'
import { DataStatePanel } from '../components/DataStatePanel'
import { ModalDialog } from '../components/ModalDialog'
import { SecurePdfViewer } from '../components/SecurePdfViewer'
import { completeMyHrDocumentAssignment, getMyAssignedDocumentBlob, getMyHrDocumentWorkspace, type HrDocumentAssignment } from '../data/hrDocumentWorkflows'
import { completeSignatureAction, downloadSignatureCertificate, getMySignatureWorkspace, getSavedSignatureAppearance, getSignatureDocumentBlob, type MySignatureWorkspace, type SignatureRecipient } from '../data/documentStudio'
import { getSessionContext, notifySessionContextChanged } from '../data/auth'
import { ProtectedApiError } from '../data/hrDocuments'

const dateLabel = (value: string | null) => value ? `${value.slice(5, 7)}/${value.slice(8, 10)}/${value.slice(0, 4)}` : 'No due date'
const signatureActions = ['sign', 'initial', 'countersign', 'witness']

export function MyDocumentsPage() {
  const session = useQuery({ queryKey: ['session-context'], queryFn: getSessionContext })
  if (session.isError) return <DataStatePanel icon={AlertTriangle} title="Document access unavailable" tone="error">
    <button className="secondary-button" type="button" onClick={() => void session.refetch()}>Check access again</button>
  </DataStatePanel>
  if (!session.data) return <DataStatePanel icon={Files} title="Loading your documents"><p>Checking your account.</p></DataStatePanel>
  const scope = session.data.employeeId + ':' + session.data.accessGeneration
  return <PersonalDocuments key={scope} scope={scope} employeeId={session.data.employeeId} />
}

function PersonalDocuments({ scope, employeeId }: { scope: string; employeeId: string }) {
  const client = useQueryClient()
  const [completionTarget, setCompletionTarget] = useState<HrDocumentAssignment | null>(null)
  const [signatureTarget, setSignatureTarget] = useState<SignatureRecipient | null>(null)
  const [busyId, setBusyId] = useState<string | null>(null)
  const [error, setError] = useState('')
  const legacyQuery = useQuery({ queryFn: getMyHrDocumentWorkspace, queryKey: ['my-hr-documents', scope], refetchOnReconnect: 'always', refetchOnWindowFocus: 'always' })
  const signatureQuery = useQuery({
    queryFn: getMySignatureWorkspace, queryKey: ['my-signature-documents', scope],
    refetchOnReconnect: 'always', refetchOnWindowFocus: 'always',
    refetchInterval: query => query.state.data?.recipients.some(item => item.envelopeStatus === 'finalizing') ? 15_000 : false,
  })

  // A dropped reply may follow a commit. Read back the exact employee's queue
  // and checkpoint even on failure, without ever replaying a write.
  async function refresh(queue: 'my-hr-documents' | 'my-signature-documents') {
    await Promise.all([
      client.invalidateQueries({ queryKey: [queue, scope] }),
      client.invalidateQueries({ queryKey: ['required-action-checkpoint', employeeId] }),
    ])
    notifySessionContextChanged()
  }

  const currentAssignment = legacyQuery.data?.assignments.find(row => row.id === completionTarget?.id
    && row.versionId === completionTarget.versionId && row.status === 'pending')
  const currentRecipient = signatureQuery.data?.recipients.find(row => row.id === signatureTarget?.id
    && row.envelopeId === signatureTarget.envelopeId && row.documentVersionId === signatureTarget.documentVersionId
    && row.consentVersion === signatureTarget.consentVersion && row.canAct)

  async function openDocument(item: HrDocumentAssignment, action: 'preview' | 'download') {
    setBusyId(item.id); setError('')
    try {
      const file = await getMyAssignedDocumentBlob(item.id, action, `Employee ${action} of assigned document.`)
      const url = URL.createObjectURL(file.blob)
      if (action === 'preview') window.open(url, '_blank', 'noopener,noreferrer')
      else { const link = document.createElement('a'); link.href = url; link.download = file.filename; link.click() }
      window.setTimeout(() => URL.revokeObjectURL(url), 60_000)
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'The assigned document could not be opened.') }
    finally { setBusyId(null) }
  }

  const signatures = signatureQuery.data?.recipients ?? []
  const pendingSignatures = signatures.filter((item) => item.canAct)
  const pendingLegacy = legacyQuery.data?.assignments.filter((item) => item.status === 'pending').length ?? 0
  return (
    <main className="my-documents-page">
      <header className="my-documents-hero"><div><p className="eyebrow">My Records</p><h1>My Documents</h1><p>Review documents assigned specifically to you, complete required fields, and sign or acknowledge through one protected workspace.</p><SygilantRelatedWork workflow="documents" /></div><FileCheck2 aria-hidden="true" size={34}/></header>
      <section className="my-documents-security"><ShieldCheck size={21}/><div><strong>Protected document actions</strong><span>Identity verification appears automatically when a protected preview, download, or completion requires it.</span></div><strong>{pendingSignatures.length + pendingLegacy} pending</strong></section>
        {error ? <DataStatePanel icon={AlertTriangle} tone="error" title="Document action unavailable"><p>{error}</p></DataStatePanel> : null}
        {signatureQuery.isPending || legacyQuery.isPending ? <DataStatePanel icon={Files} title="Loading your documents"><p>Checking your secure assignments.</p></DataStatePanel> : null}
        {signatureQuery.isError ? <DataStatePanel icon={AlertTriangle} tone="error" title="Signature actions unavailable"><p>{signatureQuery.error instanceof Error ? signatureQuery.error.message : 'Signature actions could not be loaded.'}</p><button className="secondary-button" type="button" disabled={signatureQuery.isFetching} onClick={() => void signatureQuery.refetch()}>Check signatures again</button></DataStatePanel> : null}
        {signatureQuery.isSuccess && signatureQuery.data.releaseState === 'released' ? <section className="my-documents-panel my-documents-panel--wide"><header><div><p className="eyebrow">Assigned records</p><h2>Signature and approval actions</h2></div><p>{pendingSignatures.length} ready now</p></header>{signatures.length ? signatures.map((item)=><SignatureRecipientRow item={item} key={item.id} onOpen={()=>setSignatureTarget(item)}/>):<p className="my-documents-empty">You do not have any signature or approval actions.</p>}</section> : null}
        {legacyQuery.isError ? <DataStatePanel icon={AlertTriangle} tone="error" title="Document requests unavailable"><p>{legacyQuery.error instanceof Error ? legacyQuery.error.message : 'Your document requests could not be loaded.'}</p><button className="secondary-button" type="button" disabled={legacyQuery.isFetching} onClick={() => void legacyQuery.refetch()}>Check assignments again</button></DataStatePanel> : null}
        {legacyQuery.isSuccess ? <div className="my-documents-grid"><section className="my-documents-panel"><header><h2>Assigned acknowledgments</h2><p>{pendingLegacy} pending</p></header>{legacyQuery.data.assignments.length ? legacyQuery.data.assignments.map((item) => <article className="my-document-row" key={item.id}><div><strong>{item.documentTitle}</strong><span>{item.requirementType === 'electronic_signature' ? 'Electronic signature' : 'Acknowledgment'} · Due {dateLabel(item.dueDate)}</span><p>{item.statement}</p></div><span className={`hr-workflow-status hr-workflow-status--${item.status}`}>{item.status}</span><div className="my-document-row__actions"><button className="secondary-button" disabled={busyId === item.id} onClick={() => void openDocument(item, 'preview')} type="button"><Eye size={16}/>Preview</button><button className="secondary-button" disabled={busyId === item.id} onClick={() => void openDocument(item, 'download')} type="button"><Download size={16}/>Download</button>{item.status === 'pending' ? <button className="primary-action" onClick={() => setCompletionTarget(item)} type="button">{item.requirementType === 'electronic_signature' ? 'Review and sign' : 'Review and acknowledge'}</button> : item.status === 'completed' ? <span className="my-document-complete"><CheckCircle2 size={17}/>Completed</span> : null}</div></article>) : <p className="my-documents-empty">You do not have any legacy document assignments.</p>}</section><section className="my-documents-panel"><header><h2>Documents requested from me</h2><p>{legacyQuery.data.requests.length} records</p></header>{legacyQuery.data.requests.length ? legacyQuery.data.requests.map((item) => <article className="my-document-request" key={item.id}><div><strong>{item.title}</strong><span>{item.category} · Due {dateLabel(item.dueDate)}</span><p>{item.instructions}</p></div><span className={`hr-workflow-status hr-workflow-status--${item.status}`}>{item.status}</span></article>) : <p className="my-documents-empty">HR has not requested any documents from you.</p>}</section></div> : null}
      {currentAssignment && legacyQuery.isSuccess ? <CompletionModal key={currentAssignment.id} item={currentAssignment}
        onClose={() => setCompletionTarget(null)} refresh={() => refresh('my-hr-documents')} /> : null}
      {currentRecipient && signatureQuery.isSuccess ? <SignatureModal key={currentRecipient.id} adoption={signatureQuery.data.adoption} item={currentRecipient}
        onClose={() => setSignatureTarget(null)} refresh={() => refresh('my-signature-documents')} /> : null}
    </main>
  )
}

function useDocumentAction(record: () => Promise<void>, refresh: () => Promise<void>, close: () => void) {
  const submitting = useRef(false)
  const mutation = useMutation({
    mutationFn: record,
    retry: false,
    networkMode: 'always',
    onSettled: async (_, error) => {
      await refresh()
      if (error) submitting.current = false
      else close()
    },
  })
  function submit(event: FormEvent, ready: boolean) {
    event.preventDefault()
    if (!ready || submitting.current) return
    submitting.current = true
    mutation.mutate()
  }
  const message = mutation.error instanceof ProtectedApiError ? mutation.error.message
    : 'The document receipt was not confirmed. Check the current status before trying again.'
  return { isPending: mutation.isPending, error: mutation.isError ? message : null, submit }
}

function SignatureRecipientRow({item,onOpen}:{item:SignatureRecipient;onOpen:()=>void}){
  const [certificateBusy,setCertificateBusy]=useState(false)
  const [documentBusy,setDocumentBusy]=useState<'preview'|'download'|null>(null)
  const [error,setError]=useState('')
  async function finalDocument(action:'preview'|'download'){
    setDocumentBusy(action);setError('')
    try{
      const file=await getSignatureDocumentBlob(item.id,action,`Employee ${action} of completed signed document.`)
      const url=URL.createObjectURL(file.blob)
      if(action==='preview')window.open(url,'_blank','noopener,noreferrer')
      else{const link=document.createElement('a');link.href=url;link.download=file.filename;link.click()}
      window.setTimeout(()=>URL.revokeObjectURL(url),60_000)
    }catch(cause){setError(cause instanceof Error?cause.message:'The completed signed document could not be opened.')}
    finally{setDocumentBusy(null)}
  }
  async function certificate() {
    setCertificateBusy(true)
    setError('')
    try {
      const blob = await downloadSignatureCertificate(item.envelopeId, 'Employee download of completed signature audit certificate.')
      const url = URL.createObjectURL(blob)
      const link = document.createElement('a')
      link.href = url
      link.download = item.documentTitle + '-audit-certificate.pdf'
      link.click()
      window.setTimeout(() => URL.revokeObjectURL(url), 60_000)
    } catch (cause) {
      setError(cause instanceof ProtectedApiError ? cause.message : 'The audit certificate could not be downloaded. Please try again.')
    } finally {
      setCertificateBusy(false)
    }
  }
  return <article className="my-document-row my-signature-row"><div><strong>{item.envelopeTitle}</strong><span>{item.documentTitle} · {item.requiredAction.replaceAll('_',' ')} · {item.authenticationTier} verification</span><p>{item.envelopeStatus === 'finalizing' ? 'Your action is recorded. The signed PDF and audit certificate are being prepared.' : item.completedAt?`Completed ${dateLabel(item.completedAt.slice(0,10))}`:item.expiresAt?`Due before ${new Date(item.expiresAt).toLocaleString()}`:'No expiration'}</p>{error?<small className="form-error" role="alert">{error}</small>:null}</div><span className={`hr-workflow-status hr-workflow-status--${item.status}`}>{item.status.replaceAll('_',' ')}</span><div className="my-document-row__actions">{item.canAct?<button className="primary-action" onClick={onOpen} type="button">Review &amp; {item.requiredAction}</button>:null}{item.envelopeStatus==='completed'?<><button className="secondary-button" disabled={documentBusy!==null} onClick={()=>void finalDocument('preview')} type="button"><Eye size={16}/>Preview signed PDF</button><button className="secondary-button" disabled={documentBusy!==null} onClick={()=>void finalDocument('download')} type="button"><Download size={16}/>Download signed PDF</button><button className="secondary-button" disabled={certificateBusy} onClick={()=>void certificate()} type="button"><Download size={16}/>Audit certificate</button></>:null}</div></article>
}

function SignatureModal({adoption,item,onClose,refresh}:{adoption:MySignatureWorkspace['adoption'];item:SignatureRecipient;onClose:()=>void;refresh:()=>Promise<void>}){
  const [documentBytes,setDocumentBytes]=useState<Uint8Array|null>(null)
  const [documentError,setDocumentError]=useState('')
  const [consentShownAt,setConsentShownAt]=useState(()=>new Date().toISOString())
  const [previewReady, setPreviewReady] = useState(false)
  const [consented,setConsented]=useState(false)
  const [fieldValues,setFieldValues]=useState<Record<string,string|boolean>>({})
  const [method,setMethod]=useState<'typed'|'drawn'|'uploaded'|'saved'>('typed')
  const [style,setStyle]=useState<'executive'|'modern'|'classic'|'simple'>('executive')
  const [displayName,setDisplayName]=useState('')
  const [appearance,setAppearance]=useState('')
  const [saveAdoption,setSaveAdoption]=useState(true)
  const [alternate,setAlternate]=useState<'decline'|'request_correction'|null>(null)
  const [reason,setReason]=useState('')
  const needsSignature=signatureActions.includes(item.requiredAction)
  const mutation=useDocumentAction(() => completeSignatureAction(item.id, item.envelopeId, alternate?{action:alternate,reason}:{action:item.requiredAction,fieldValues,consentVersion:item.consentVersion,consentShownAt,signatureMethod:needsSignature?method:null,signatureStyle:needsSignature?style:null,displayName:needsSignature?displayName:null,appearanceDataUrl:needsSignature?appearance:null,saveAdoption:needsSignature&&saveAdoption}), refresh, onClose)

  useEffect(()=>{let cancelled=false;setDocumentBytes(null);setDocumentError('');void getSignatureDocumentBlob(item.id,'preview','Employee review of assigned signature document.').then(async file=>{const bytes=new Uint8Array(await file.blob.arrayBuffer());if(!cancelled){setDocumentBytes(bytes);setConsentShownAt(new Date().toISOString())}}).catch(error=>{if(!cancelled)setDocumentError(error instanceof Error?error.message:'The document could not be opened.')});return()=>{cancelled=true}},[item.id])
  const regularFields=item.fields.filter(field=>!['signature','initials','signer_date','system_value'].includes(field.fieldType)&&!field.readOnly)
  const fieldsComplete=regularFields.every(field=>!field.required||(typeof fieldValues[field.fieldKey] === 'boolean' ? fieldValues[field.fieldKey] === true : String(fieldValues[field.fieldKey]??'').trim()))
  const ready=alternate?reason.trim().length>=8:previewReady&&consented&&fieldsComplete&&(!needsSignature||Boolean(appearance&&displayName.trim()))
  return <ModalDialog busy={mutation.isPending} busyLabel="Recording immutable signature evidence…" className="signature-execution-dialog" description={`${item.documentTitle} · Version ${item.versionNumber} · ${item.recipientRole}`} onClose={onClose} title={item.envelopeTitle}><form className="signature-execution" onSubmit={event => mutation.submit(event, ready)} inert={mutation.isPending}><div className="signature-execution__document">{documentBytes?<SecurePdfViewer onPreviewReady={setPreviewReady} bytes={documentBytes} title={item.documentTitle}/>:<DataStatePanel icon={documentError?AlertTriangle:Files} tone={documentError?'error':undefined} title={documentError?'Document unavailable':'Opening protected document'}><p>{documentError||'Identity verification may be requested before the document opens.'}</p></DataStatePanel>}</div><aside className="signature-execution__panel">{mutation.error ? <p className="form-error" role="alert">{mutation.error}</p> : null}{alternate?<><div className="signature-execution__section"><p className="eyebrow">Return document</p><h3>{alternate==='decline'?'Decline this request':'Request a correction'}</h3><p>Explain the issue. The sender receives the reason and the workflow is preserved.</p><label>Required explanation<textarea autoFocus minLength={8} onChange={event=>setReason(event.target.value)} required rows={5} value={reason}/></label></div><div className="modal-actions"><button className="secondary-button" onClick={()=>{setAlternate(null);setReason('')}} type="button">Back</button><button className="primary-action danger" disabled={!ready||mutation.isPending} type="submit">Submit</button></div></>:<><div className="signature-execution__section"><p className="eyebrow">Required fields</p><h3>Complete your information</h3>{regularFields.length?regularFields.map(field=><SignatureField field={field} key={field.id} onChange={value=>setFieldValues(current=>({...current,[field.fieldKey]:value}))} value={fieldValues[field.fieldKey]??''}/>):<p>No additional fields are assigned to you.</p>}</div>{needsSignature?<SignatureAppearance adoption={adoption} method={method} onAppearance={setAppearance} onDisplayName={setDisplayName} onMethod={setMethod} onStyle={setStyle} saveAdoption={saveAdoption} setSaveAdoption={setSaveAdoption} style={style}/>:null}<div className="signature-execution__consent"><label><input disabled={!previewReady} checked={consented} onChange={event=>setConsented(event.target.checked)} type="checkbox"/><span><strong>I agree and intend to {item.requiredAction} electronically.</strong>{item.consentText}</span></label><small>Consent version {item.consentVersion} · Source checksum {item.sourceChecksum.slice(0,12)}…</small></div><div className="signature-execution__alternate">{item.allowsCorrectionRequest?<button className="secondary-button" onClick={()=>setAlternate('request_correction')} type="button">Request correction</button>:null}{item.allowsDecline?<button className="secondary-button danger" onClick={()=>setAlternate('decline')} type="button">Decline</button>:null}</div><div className="modal-actions"><button className="secondary-button" onClick={onClose} type="button">Not now</button><button className="primary-action" disabled={!ready||mutation.isPending} type="submit">Adopt &amp; {item.requiredAction}</button></div></>}</aside></form></ModalDialog>
}

function SignatureField({field,value,onChange}:{field:SignatureRecipient['fields'][number];value:string|boolean;onChange:(value:string|boolean)=>void}){
  if(field.fieldType==='checkbox'||field.fieldType==='acknowledgment')return <label className="signature-field signature-field--check"><input checked={value===true} onChange={event=>onChange(event.target.checked)} required={field.required} type="checkbox"/><span>{field.label}{field.required?' *':''}</span></label>
  const type=field.fieldType==='date'?'date':field.fieldType==='email'?'email':field.fieldType==='number'||field.fieldType==='currency'?'number':'text'
  return <label className="signature-field">{field.label}{field.required?' *':''}<input onChange={event=>onChange(event.target.value)} required={field.required} type={type} value={String(value)}/>{field.description?<small>{field.description}</small>:null}</label>
}

function SignatureAppearance({adoption,method,onAppearance,onDisplayName,onMethod,onStyle,saveAdoption,setSaveAdoption,style}:{adoption:MySignatureWorkspace['adoption'];method:'typed'|'drawn'|'uploaded'|'saved';onAppearance:(value:string)=>void;onDisplayName:(value:string)=>void;onMethod:(value:'typed'|'drawn'|'uploaded'|'saved')=>void;onStyle:(value:'executive'|'modern'|'classic'|'simple')=>void;saveAdoption:boolean;setSaveAdoption:(value:boolean)=>void;style:'executive'|'modern'|'classic'|'simple'}){
  const [name,setName]=useState('')
  const [savedError,setSavedError]=useState('')
  const canvasRef=useRef<HTMLCanvasElement>(null)
  const drawing=useRef(false)
  const fontMap={executive:'"Great Vibes"',modern:'"Dancing Script"',classic:'Allura',simple:'"Alex Brush"'}
  async function typed(nextName=name,nextStyle=style){onDisplayName(nextName);await document.fonts.ready;const canvas=document.createElement('canvas');canvas.width=900;canvas.height=240;const context=canvas.getContext('2d');if(!context)return;context.clearRect(0,0,900,240);context.fillStyle='#17130d';context.textAlign='center';context.textBaseline='middle';context.font=`110px ${fontMap[nextStyle]}`;context.fillText(nextName,450,120,820);onAppearance(canvas.toDataURL('image/png'))}
  async function applySavedSignature(){if(!adoption)return;setSavedError('');setName(adoption.displayName);onDisplayName(adoption.displayName);onMethod('saved');try{if(adoption.method==='typed'){const savedStyle=(['executive','modern','classic','simple'] as const).find(value=>value===adoption.styleCode)??'simple';onStyle(savedStyle);await typed(adoption.displayName,savedStyle);return}const blob=await getSavedSignatureAppearance();const reader=new FileReader();reader.onload=()=>{if(typeof reader.result==='string')onAppearance(reader.result)};reader.onerror=()=>setSavedError('The saved signature appearance could not be read.');reader.readAsDataURL(blob)}catch(error){onAppearance('');setSavedError(error instanceof Error?error.message:'The saved signature appearance could not be loaded.')}}
  function position(event:ReactPointerEvent<HTMLCanvasElement>){const canvas=event.currentTarget;const box=canvas.getBoundingClientRect();return{x:(event.clientX-box.left)*(canvas.width/box.width),y:(event.clientY-box.top)*(canvas.height/box.height)}}
  function start(event:ReactPointerEvent<HTMLCanvasElement>){drawing.current=true;event.currentTarget.setPointerCapture(event.pointerId);const point=position(event);const context=event.currentTarget.getContext('2d');context?.beginPath();context?.moveTo(point.x,point.y)}
  function move(event:ReactPointerEvent<HTMLCanvasElement>){if(!drawing.current)return;const context=event.currentTarget.getContext('2d');if(!context)return;const point=position(event);context.strokeStyle='#17130d';context.lineWidth=4;context.lineCap='round';context.lineJoin='round';context.lineTo(point.x,point.y);context.stroke()}
  function end(event:ReactPointerEvent<HTMLCanvasElement>){drawing.current=false;onAppearance(event.currentTarget.toDataURL('image/png'))}
  function upload(file:File|null){if(!file||file.size>1024*1024)return;const reader=new FileReader();reader.onload=()=>{if(typeof reader.result==='string'){onAppearance(reader.result);onDisplayName(name)}};reader.readAsDataURL(file)}
  return <div className="signature-execution__section signature-appearance"><p className="eyebrow">Signature appearance</p><h3>Adopt your signature</h3><div className="signature-appearance__methods">{adoption?<button className={method==='saved'?'active':''} onClick={()=>void applySavedSignature()} type="button"><FileCheck2 size={15}/>saved</button>:null}{(['typed','drawn','uploaded'] as const).map(value=><button className={method===value?'active':''} key={value} onClick={()=>{setSavedError('');onMethod(value);onAppearance('')}} type="button">{value==='typed'?<PenLine size={15}/>:value==='uploaded'?<Upload size={15}/>:null}{value}</button>)}</div><label>Legal display name<input autoComplete="name" onChange={event=>{setName(event.target.value);onDisplayName(event.target.value);if(method==='typed')void typed(event.target.value,style)}} readOnly={method==='saved'} required value={name}/></label>{method==='saved'?<p className="signature-saved-note">Using the saved signature appearance adopted on {adoption?.createdAt?new Date(adoption.createdAt).toLocaleDateString():''}.</p>:null}{savedError?<p className="form-error">{savedError}</p>:null}{method==='typed'?<div className="signature-style-grid">{(Object.keys(fontMap) as Array<keyof typeof fontMap>).map(value=><button className={`signature-style--${value}`} key={value} onClick={()=>{onStyle(value);void typed(name,value)}} style={{fontFamily:fontMap[value]}} type="button">{name||'Your Name'}</button>)}</div>:null}{method==='drawn'?<div><canvas aria-label="Draw signature" height={220} onPointerDown={start} onPointerMove={move} onPointerUp={end} ref={canvasRef} width={760}/><button className="secondary-button secondary-button--small" onClick={()=>{const canvas=canvasRef.current;canvas?.getContext('2d')?.clearRect(0,0,canvas.width,canvas.height);onAppearance('')}} type="button">Clear drawing</button></div>:null}{method==='uploaded'?<label className="signature-upload"><Upload size={22}/><span>Upload a PNG or JPEG signature image (maximum 1 MB)</span><input accept="image/png,image/jpeg" onChange={event=>upload(event.target.files?.item(0)??null)} type="file"/></label>:null}<label className="signature-save"><input checked={saveAdoption} onChange={event=>setSaveAdoption(event.target.checked)} type="checkbox"/>Save this signature appearance for future assigned documents</label></div>
}

function CompletionModal({ item, onClose, refresh }: { item: HrDocumentAssignment; onClose: () => void; refresh: () => Promise<void> }) {
  const [legalName, setLegalName] = useState(''); const [confirmed, setConfirmed] = useState(false)
  const action = item.requirementType === 'electronic_signature' ? 'sign' : 'acknowledge'
  const mutation = useDocumentAction(() => completeMyHrDocumentAssignment(item.id, { action, confirmed, legalName }), refresh, onClose)
  const ready = confirmed && legalName.trim().length > 0
  return <ModalDialog busy={mutation.isPending} busyLabel="Recording protected document evidence…" className="hr-workflow-dialog" description="Complete only after reviewing the exact assigned document version." onClose={onClose} title={item.documentTitle}><form className="hr-workflow-modal" onSubmit={event => mutation.submit(event, ready)} inert={mutation.isPending}><div className="hr-workflow-request-copy"><strong>{item.requirementType === 'electronic_signature' ? 'Signature statement' : 'Acknowledgment statement'}</strong><p>{item.statement}</p></div><label>Complete legal name<input autoComplete="name" onChange={(event) => setLegalName(event.target.value)} required value={legalName}/></label><label className="hr-workflow-confirm"><input checked={confirmed} onChange={(event) => setConfirmed(event.target.checked)} required type="checkbox"/><span>I reviewed the assigned document and intentionally {action === 'sign' ? 'sign it electronically' : 'acknowledge it'}.</span></label><p className="hr-workflow-evidence-note">Your legal name, document version, confirmation, account, MFA method, and completion time will be recorded as protected evidence.</p>{mutation.error ? <p className="form-error" role="alert">{mutation.error}</p> : null}<footer><button className="secondary-button" onClick={onClose} type="button">Not now</button><button className="primary-action" disabled={!ready || mutation.isPending} type="submit">{mutation.isPending ? 'Recording…' : action === 'sign' ? 'Sign document' : 'Acknowledge document'}</button></footer></form></ModalDialog>
}
