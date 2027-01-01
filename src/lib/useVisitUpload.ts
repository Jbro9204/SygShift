import { useEffect, useRef, useState } from 'react'
import { draftRetryDelays, transientDraftError } from './patrolDraftRetry'

type Transfer = (file: File, progress: (percentage: number) => void) => Promise<unknown>

// Filed visits only. The parent is keyed to one officer/session and hit.
// File bytes live in this dialog; reauthorization and reconciliation happen
// in the normal upload path on every retry, never through a saved URL.
export function useVisitUpload(transfer: Transfer, refresh: () => Promise<unknown>) {
  const [files, setFiles] = useState<File[]>([])
  const [progress, setProgress] = useState(0)
  const [attempt, setAttempt] = useState(0)
  const [failed, setFailed] = useState(false)
  const [stored, setStored] = useState<string[]>([])
  const [busy, setBusy] = useState(false)
  const active = useRef(false)
  const mounted = useRef(false)
  useEffect(() => {
    mounted.current = true
    return () => { mounted.current = false }
  }, [])
  const file = files[0]
  const run = async () => {
    if (!file || active.current) return
    active.current = true
    setBusy(true)
    setProgress(0)
    setFailed(false)
    try {
      await transfer(file, setProgress)
      if (!mounted.current) return
      await refresh()
      setStored(current => [...current, file.name])
      setFiles(current => current.slice(1))
      setAttempt(0)
    } catch (error) {
      if (transientDraftError(error) && attempt < draftRetryDelays.length) setAttempt(attempt + 1)
      else setFailed(true)
    } finally {
      active.current = false
      setBusy(false)
    }
  }
  const latest = useRef(run)
  useEffect(() => { latest.current = run })
  useEffect(() => {
    if (!file || busy || failed) return
    const start = () => {
      if (document.visibilityState === 'visible' && navigator.onLine !== false) void latest.current()
    }
    const timer = window.setTimeout(start, attempt ? draftRetryDelays[attempt - 1] : 0)
    window.addEventListener('online', start)
    document.addEventListener('visibilitychange', start)
    return () => {
      window.clearTimeout(timer)
      window.removeEventListener('online', start)
      document.removeEventListener('visibilitychange', start)
    }
  }, [file, busy, failed, attempt])

  return {
    busy, pending: !!file, failed,
    choose: (selection: File[]) => { if (selection.length && !file) setFiles(selection) },
    retry: () => { setFailed(false); setAttempt(0) },
    discard: () => { if (!busy) { setFiles([]); setAttempt(0); setFailed(false) } },
    message: file ? file.name + (failed ? ': Upload not confirmed. Check access and retry.'
      : busy ? ': Uploading ' + progress + '%' : !attempt && navigator.onLine ? ': Preparing upload…'
        : ': Queued. Keep this screen open to retry automatically.')
      : stored.length ? 'Evidence saved: ' + stored.join(', ') + '. Review and sign the visit again.' : '',
  }
}
