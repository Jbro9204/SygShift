import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { CheckCircle2, ChevronLeft, ChevronRight, LifeBuoy, ShieldAlert } from 'lucide-react'
import { Link, useLocation } from 'react-router-dom'
import { submitSupportTicket } from '../data/support'
import { useScopedRecovery } from '../hooks/useScopedRecovery'
import { canRecoverSupportText, categories, newTicketDraft, recoverTicketDraft, referenceTypes,
  ticketDraftKey, ticketDraftSchema, type TicketDraft, type TicketEntry } from '../lib/supportTicketRecovery'
import { ModalDialog } from './ModalDialog'
import { SupportProgress } from './SupportProgress'

export function SupportTicketForm({ onClose: dismiss, recovered, entry = 'sidebar' }: {
  onClose: () => void
  recovered?: TicketDraft
  entry?: TicketEntry
}) {
  const location = useLocation()
  const queryClient = useQueryClient()
  const recovery = useScopedRecovery()
  const [draft, setDraft] = useState(() => recovered ?? newTicketDraft())
  const [restricted, setRestricted] = useState(false)
  const [unavailable, setUnavailable] = useState(false)
  const { requestId, step, category, subcategory, subject, description, occurredOn, stillHappening,
    unableToWork, upcomingShiftAffected, payAffected, immediateSafety, deadline, affectedPeople,
    referenceType, reference, confidential } = draft
  function update(changes: Partial<TicketDraft>) {
    const next = { ...draft, ...changes }
    setDraft(next)
    if (next.category && !canRecoverSupportText(next)) setRestricted(true)
    if (!restricted && canRecoverSupportText(next) && ticketDraftSchema.safeParse(next).success) {
      recovery.write(ticketDraftKey, { entry, draft: next })
    } else {
      recovery.remove(ticketDraftKey)
    }
    setUnavailable(!recoverTicketDraft(recovery.read(ticketDraftKey), entry))
  }
  function clearOwnDraft() {
    // A delayed response can arrive after the employee started another ticket.
    if (recoverTicketDraft(recovery.read(ticketDraftKey), entry)?.requestId === requestId) {
      recovery.remove(ticketDraftKey)
    }
  }
  function onClose() {
    clearOwnDraft()
    dismiss()
  }
  const progressRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const dialog = progressRef.current?.closest('dialog')
    if (dialog) dialog.scrollTop = 0
  }, [step])
  const selectedCategory = categories.find((item) => item.code === category) ?? null
  const formValid = Boolean(category && subcategory && subject.trim().length >= 5 && description.trim().length >= 20)
  const mutation = useMutation({
    mutationFn: submitSupportTicket,
    onSuccess: async () => {
      clearOwnDraft()
      await Promise.all([queryClient.invalidateQueries({ queryKey: ['support'] }), queryClient.invalidateQueries({ queryKey: ['my-notifications'] })])
    },
  })
  const routingLabel = useMemo(() => {
    if (confidential || category === 'human_resources') return 'authorized Human Resources personnel and Administrators'
    return `${selectedCategory?.label ?? 'Support'} personnel and Administrators`
  }, [category, confidential, selectedCategory])

  function submit(event: FormEvent) {
    event.preventDefault()
    if (step !== 4 || !category || !formValid || mutation.isPending) return
    mutation.mutate({
      requestId, category, subcategory, subject: subject.trim(), description: description.trim(),
      occurredOn: occurredOn || null, stillHappening, confidential,
      impact: { unableToWork, upcomingShiftAffected, payAffected, immediateSafety, deadline: deadline || null, affectedPeople: Number(affectedPeople) || 1 },
      relatedContext: { type: referenceType || null, reference: reference.trim() || null },
      sourcePath: `${location.pathname}${location.search}`,
      technicalContext: { userAgent: navigator.userAgent.slice(0, 500), viewport: `${window.innerWidth}x${window.innerHeight}`, capturedAt: new Date().toISOString() },
    })
  }

  if (mutation.isSuccess) return <ModalDialog className="modal-dialog--support" onClose={onClose} title="Support ticket submitted">
    <div className="support-confirmation">
    <section className="support-success" role="status"><CheckCircle2 aria-hidden="true" size={42} /><div><h3>{mutation.data.ticketNumber}</h3><p>Your request was routed successfully. SygShift will email you throughout the ticket lifecycle.</p></div></section>
    <dl className="support-review-grid"><div><dt>Status</dt><dd>New</dd></div><div><dt>Priority</dt><dd>{mutation.data.priority.charAt(0).toUpperCase() + mutation.data.priority.slice(1)}</dd></div><div><dt>Routed to</dt><dd>{routingLabel}</dd></div><div><dt>Updates</dt><dd>In SygShift and by email</dd></div></dl>
    <div className="modal-actions"><Link className="secondary-button" onClick={onClose} to={`/support?ticket=${mutation.data.id}`}>View ticket</Link><button className="primary-action" onClick={onClose} type="button">Done</button></div>
    </div>
  </ModalDialog>

  return <ModalDialog busy={mutation.isPending} busyLabel="Submitting your support ticket…" className="modal-dialog--support" description="Answer the questions below so your request reaches the correct authorized role with the information needed to help." eyebrow={`Step ${step} of 4`} headingIcon={<LifeBuoy size={22} />} onClose={onClose} title="How can we help?">
    <form className="support-form" inert={mutation.isPending} onSubmit={submit}>
      {category && unavailable ? <p className="form-note" role="status">{restricted ? 'For privacy, this draft won’t be saved in this tab.' : 'This draft could not be kept in this tab.'} Refreshing will clear it.</p> : null}
      <div ref={progressRef}><SupportProgress label="Request progress" labels={['Topic', 'Details', 'Impact', 'Review']} current={step - 1} /><p className="visually-hidden" role="status">Step {step} of 4: {['Topic', 'Details', 'Impact', 'Review'][step - 1]}</p></div>
      {step === 1 ? <section><div className="support-section-heading"><h3>What do you need help with?</h3><p>Choose the closest match. Your answer controls routing and follow-up questions.</p></div><div className="support-category-grid">{categories.map((item) => <label className={category === item.code ? 'support-category selected' : 'support-category'} key={item.code}><input checked={category === item.code} name="category" onChange={() => update({ category: item.code, subcategory: '', confidential: item.code === 'human_resources' })} type="radio" /><span><strong>{item.label}</strong><small>{item.description}</small></span></label>)}</div></section> : null}
      {step === 2 ? <section className="support-form-section"><div className="support-section-heading"><h3>Tell us what happened</h3><p>Include enough detail that the receiving team can begin without asking you to repeat the basics.</p></div><div className="support-field-grid"><label><span>Specific issue</span><select onChange={(e) => update({ subcategory: e.target.value })} required value={subcategory}><option value="">Choose an issue</option>{selectedCategory?.subcategories.map((item) => <option key={item}>{item}</option>)}</select></label><label><span>When did this happen? <small>Optional</small></span><input onChange={(e) => update({ occurredOn: e.target.value })} type="date" value={occurredOn} /></label></div><label className="field-stack"><span>Subject</span><input maxLength={160} onChange={(e) => update({ subject: e.target.value })} placeholder="Briefly describe the problem" required value={subject} /></label><label className="field-stack"><span>Complete description</span><textarea maxLength={5000} minLength={20} onChange={(e) => update({ description: e.target.value })} placeholder="What were you trying to do? What happened instead? Include any error message and what you have already tried." required rows={7} value={description} /></label><label className="support-check"><input checked={stillHappening} onChange={(e) => update({ stillHappening: e.target.checked })} type="checkbox" /><span>This is still happening</span></label><div className="support-field-grid"><label><span>Related record <small>Optional</small></span><select onChange={(e) => update({ referenceType: e.target.value as TicketDraft['referenceType'] })} value={referenceType}><option value="">No related record</option>{referenceTypes.map((type) => <option key={type}>{type}</option>)}</select></label><label><span>Record, date, or identifying detail <small>Optional</small></span><input maxLength={250} onChange={(e) => update({ reference: e.target.value })} placeholder="Example: 09/11/2026 evening shift" value={reference} /></label></div><p className="form-note">SygShift will also attach the page you were viewing and safe browser diagnostics. Never enter a password, MFA code, full Social Security number, or complete bank information.</p></section> : null}
      {step === 3 ? <section className="support-form-section"><div className="support-section-heading"><h3>Impact, urgency, and privacy</h3><p>Describe the impact. SygShift determines the initial priority from these facts.</p></div>{immediateSafety ? <aside className="support-emergency" role="alert"><ShieldAlert size={22} /><div><strong>Do not wait for a support ticket during an active emergency.</strong><p>Call 911 and contact Dispatch immediately. You may still submit this ticket afterward to preserve the record.</p></div></aside> : null}<div className="support-impact-list"><label><input checked={unableToWork} onChange={(e) => update({ unableToWork: e.target.checked })} type="checkbox" /><span><strong>I am currently unable to work</strong><small>The issue prevents me from performing my job.</small></span></label><label><input checked={upcomingShiftAffected} onChange={(e) => update({ upcomingShiftAffected: e.target.checked })} type="checkbox" /><span><strong>An upcoming shift may be affected</strong><small>This could prevent or delay reporting for a scheduled shift.</small></span></label><label><input checked={payAffected} onChange={(e) => update({ payAffected: e.target.checked })} type="checkbox" /><span><strong>My pay may be affected</strong><small>This involves missing or potentially incorrect pay.</small></span></label><label><input checked={immediateSafety} onChange={(e) => update({ immediateSafety: e.target.checked })} type="checkbox" /><span><strong>Someone’s immediate safety may be affected</strong><small>This does not replace calling emergency services or Dispatch.</small></span></label></div><div className="support-field-grid"><label><span>Number of people affected</span><input min="1" max="999" onChange={(e) => update({ affectedPeople: e.target.value })} type="number" value={affectedPeople} /></label><label><span>Deadline or important date <small>Optional</small></span><input onChange={(e) => update({ deadline: e.target.value })} type="date" value={deadline} /></label></div><label className="support-check support-private"><input checked={confidential} onChange={(e) => update({ confidential: e.target.checked })} type="checkbox" /><span><strong>This is a private HR or workplace concern</strong><small>Route this directly to authorized Human Resources personnel and Administrators, bypassing ordinary supervisory routing.</small></span></label></section> : null}
      {step === 4 ? <section className="support-form-section"><div className="support-section-heading"><h3>Review your request</h3><p>Confirm the information and routing before submitting.</p></div><dl className="support-review-grid"><div><dt>Category</dt><dd>{selectedCategory?.label}</dd></div><div><dt>Specific issue</dt><dd>{subcategory || 'Not selected'}</dd></div><div><dt>Subject</dt><dd>{subject || 'Not entered'}</dd></div><div><dt>Routed to</dt><dd>{routingLabel}</dd></div><div><dt>Related record</dt><dd>{referenceType ? `${referenceType}${reference ? ` · ${reference}` : ''}` : 'Current SygShift page'}</dd></div><div><dt>Updates</dt><dd>In-app and lifecycle email</dd></div></dl><div className="support-review-description"><strong>Description</strong><p>{description || 'No description entered.'}</p></div><p className="form-note">Submitting creates a permanent ticket number and audit record. Public replies and lifecycle changes are emailed automatically. Internal staff notes are never emailed to you.</p>{mutation.isError ? <div className="inline-alert" role="alert">{mutation.error.message}</div> : null}</section> : null}
      <div className="modal-actions support-form-actions">{step > 1 ? <button className="secondary-button" onClick={() => update({ step: step - 1 })} type="button"><ChevronLeft size={18} />Back</button> : <button className="secondary-button" onClick={onClose} type="button">Cancel</button>}<span />{step < 4 ? <button className="primary-action" disabled={(step === 1 && !category) || (step === 2 && (!subcategory || subject.trim().length < 5 || description.trim().length < 20))} onClick={(event) => { event.preventDefault(); update({ step: step + 1 }) }} type="button">Continue<ChevronRight size={18} /></button> : <button className="primary-action" disabled={!formValid || mutation.isPending} key="submit-request" type="submit">{mutation.isPending ? 'Submitting…' : 'Submit Support Ticket'}</button>}</div>
    </form>
  </ModalDialog>
}
