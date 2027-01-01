import { useMutation } from '@tanstack/react-query'
import { useState } from 'react'
import { ModalDialog } from '../components/ModalDialog'
import { revisePatrolVisit, type PatrolHit } from '../data/patrol'

export function PatrolVisitEdit({ hit, onClose, onSaved }: {
  hit: PatrolHit
  onClose: () => void
  onSaved: () => Promise<void>
}) {
  const [note, setNote] = useState(hit.note ?? '')
  const [reason, setReason] = useState(hit.extraReason ?? '')
  const [outcome, setOutcome] = useState(hit.outcome)
  const [key, setKey] = useState(() => crypto.randomUUID())
  const changed = (hit.note ?? '') !== note.trim() || (hit.extraReason ?? '') !== reason.trim() || hit.outcome !== outcome
  const edit = useMutation({
    networkMode: 'always',
    mutationFn: () => revisePatrolVisit(hit, { note: note.trim() || null, extraReason: reason.trim() || null, outcome }, key),
    onSuccess: onSaved,
  })
  return <ModalDialog title={'Edit hit · ' + hit.locationLabel} onClose={onClose} busy={edit.isPending}
    busyLabel="Saving visit changes…" description="The original time, location and evidence stay on this visit. Sign it again after saving.">
    <form className="patrol-form" onChange={() => { setKey(crypto.randomUUID()); edit.reset() }}
      onSubmit={event => { event.preventDefault(); if (changed && outcome && !edit.isPending) edit.mutate() }}>
      <label><span>Outcome</span><select required value={outcome ?? ''} disabled={edit.isPending}
        onChange={event => setOutcome(event.target.value as PatrolHit['outcome'])}>
        <option value="">Choose an outcome</option>
        <option value="secure">Secure / no issue</option>
        <option value="attention_needed">Attention needed</option>
        <option value="incident">Incident</option>
        <option value="unable_to_access">Unable to access</option>
        <option value="other">Other</option>
      </select></label>
      {hit.classification === 'extra' && <label><span>Reason for extra hit</span>
        <input value={reason} disabled={edit.isPending} onChange={event => setReason(event.target.value)} /></label>}
      <label className="patrol-form--wide"><span>Patrol note</span>
        <textarea rows={4} value={note} disabled={edit.isPending} onChange={event => setNote(event.target.value)} /></label>
      {edit.isError && <p className="inline-alert" role="alert">{edit.error.message}</p>}
      <div className="modal-actions">
        <button className="primary-action" type="submit" disabled={edit.isPending || !changed || !outcome}>Save changes</button>
        <button className="secondary-button" type="button" disabled={edit.isPending} onClick={onClose}>Cancel</button>
      </div>
    </form>
  </ModalDialog>
}
