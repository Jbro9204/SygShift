import { useMutation } from '@tanstack/react-query'
import { useState } from 'react'
import { ModalDialog } from '../components/ModalDialog'
import { revisePatrolVisit, uploadPatrolEvidence, type PatrolHit } from '../data/patrol'
import { useVisitUpload } from '../lib/useVisitUpload'

export function PatrolVisitEdit({ hit, onClose, onSaved, refresh, allowPhotos, allowVideos }: {
  hit: PatrolHit
  refresh: () => Promise<void>
  allowPhotos: boolean
  allowVideos: boolean
  onClose: () => void
  onSaved: () => Promise<void>
}) {
  const [note, setNote] = useState(hit.note ?? '')
  const [reason, setReason] = useState(hit.extraReason ?? '')
  const [outcome, setOutcome] = useState(hit.outcome)
  const [key, setKey] = useState(() => crypto.randomUUID())
  const upload = useVisitUpload((file, progress) => uploadPatrolEvidence(hit.id, file, progress), refresh)
  const accept = [allowPhotos ? 'image/jpeg,image/png,image/webp' : '', allowVideos ? 'video/mp4,video/webm,video/quicktime' : ''].filter(Boolean).join(',')
  const changed = (hit.note ?? '') !== note.trim() || (hit.extraReason ?? '') !== reason.trim() || hit.outcome !== outcome
  const edit = useMutation({
    networkMode: 'always',
    mutationFn: () => revisePatrolVisit(hit, { note: note.trim() || null, extraReason: reason.trim() || null, outcome }, key),
    onSuccess: onSaved,
  })
  return <ModalDialog title={'Edit hit · ' + hit.locationLabel} onClose={onClose} busy={edit.isPending || upload.busy}
    busyLabel={upload.busy ? upload.message : 'Saving visit changes…'} description="The original time, location and evidence stay on this visit. Sign it again after saving.">
    <form className="patrol-form" onChange={() => { setKey(crypto.randomUUID()); edit.reset() }}
      onSubmit={event => { event.preventDefault(); if (changed && outcome && !edit.isPending && !upload.pending) edit.mutate() }}>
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
      {accept && <section className="patrol-form--wide patrol-visit-files" aria-label="Add evidence">
        <strong>Add evidence</strong>
        <small>Files attach immediately and clear the signature, even if you cancel text changes.</small>
        <div className="patrol-visit-slots">
          <label className="patrol-upload-box"><span>Choose from library</span>
            <input type="file" accept={accept} multiple disabled={edit.isPending || upload.pending}
              onChange={event => { upload.choose(Array.from(event.target.files ?? [])); event.target.value = '' }} /></label>
          {allowPhotos && <label className="patrol-upload-box"><span>Take photo</span>
            <input type="file" accept="image/jpeg,image/png,image/webp" capture="environment" disabled={edit.isPending || upload.pending}
              onChange={event => { upload.choose(Array.from(event.target.files ?? [])); event.target.value = '' }} /></label>}
        </div>
        {upload.message && <p role={upload.failed ? 'alert' : 'status'}>{upload.message}</p>}
        {upload.failed && <button type="button" className="secondary-button" onClick={upload.retry}>Retry upload</button>}
        {upload.pending && !upload.busy && <button type="button" className="text-button" onClick={upload.discard}>Stop pending upload</button>}
      </section>}
      <div className="modal-actions">
        <button className="primary-action" type="submit" disabled={edit.isPending || upload.pending || !changed || !outcome}>Save changes</button>
        <button className="secondary-button" type="button" disabled={edit.isPending || upload.busy} onClick={onClose}>Cancel</button>
      </div>
    </form>
  </ModalDialog>
}
