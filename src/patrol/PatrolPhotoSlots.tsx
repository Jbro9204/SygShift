import { UploadCloud } from 'lucide-react'
import { useState } from 'react'

interface Props {
  accept: string
  allowedPhotos: boolean
  allowedVideos: boolean
  disabled: boolean
  required?: boolean
  files: File[]
  onFiles: (files: File[]) => void
  stopId: string
}

export function PatrolPhotoSlots(props: Props) {
  return <VisitFiles key={props.stopId} {...props} />
}

function VisitFiles({ accept, allowedPhotos, allowedVideos, required, disabled, files, onFiles }: Props) {
  const [slots, setSlots] = useState(allowedPhotos ? 2 : 1)
  const [placement, setPlacement] = useState<(File | null)[]>([])
  // Only use placements the parent accepted. An invalid batch or a cancelled
  // system picker must not discard an earlier selection or shift slot 2 to 1.
  const present = placement.filter((f): f is File => f !== null)
  const arranged = present.length === files.length && present.every((file, i) => file === files[i])
    ? placement : files
  const count = Math.max(slots, arranged.length)
  const choose = (index: number, selection: File[]) => {
    if (!selection.length) return
    const next = Array.from({ length: count }, (_, i) => arranged[i] ?? null)
    next[index] = selection[0]
    for (const file of selection.slice(1)) {
      const free = next.indexOf(null)
      if (free === -1) next.push(file)
      else next[free] = file
    }
    setPlacement(next)
    onFiles(next.filter((f): f is File => f !== null))
  }
  const kind = allowedPhotos ? 'Photo' : 'Video'
  return <section className="patrol-form--wide patrol-visit-files" aria-label="Visit media">
    <strong>{required ? 'Add required evidence' : 'Add optional evidence'}</strong>
    <small>Choose a saved file or use your camera. {[
      allowedPhotos ? 'JPEG, PNG or WebP up to 25 MiB' : '',
      allowedVideos ? 'MP4, MOV or WebM up to 500 MiB' : '',
    ].filter(Boolean).join(' · ')}</small>
    <div className="patrol-visit-slots">
      {Array.from({ length: count }, (_, i) => {
        const label = `${kind} ${i + 1}${allowedVideos && allowedPhotos ? ' or video' : ''}`
        return <label className="patrol-upload-box" key={i}>
          <UploadCloud aria-hidden="true" size={22} />
          <span>{label}</span>
          <small>{arranged[i]?.name ?? 'Choose from library'}</small>
          <input aria-label={label} name={i === 0 ? 'proof' : `proof-${i + 1}`} accept={accept}
            disabled={disabled} multiple={i === 0} type="file" onChange={event => {
              choose(i, Array.from(event.currentTarget.files ?? []))
              event.currentTarget.value = ''
            }} />
        </label>
      })}
      {allowedPhotos && <label className="patrol-upload-box">
        <UploadCloud aria-hidden="true" size={22} />
        <span>Take photo</span>
        <input type="file" accept="image/jpeg,image/png,image/webp" capture="environment" disabled={disabled}
          onChange={event => {
            const empty = Array.from({ length: count }, (_, i) => i).find(i => !arranged[i])
            choose(empty ?? count, Array.from(event.currentTarget.files ?? []))
            event.currentTarget.value = ''
          }} />
      </label>}
    </div>
    <button type="button" className="secondary-button" disabled={disabled} onClick={() => setSlots(count + 1)}>
      {allowedPhotos ? 'Add another photo' : 'Add another video'}
    </button>
  </section>
}
