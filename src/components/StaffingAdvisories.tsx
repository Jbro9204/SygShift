import { useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { onlineManager, useMutation, useQueryClient } from '@tanstack/react-query'
import type { Advisory, useStaffingAdvisories } from '../data/staffingAdvisories'
import { schedulerCheck } from '../lib/schedulerCheck'
import { getSupabaseClient } from '../lib/supabase'
import { formatOperationalDateTime } from '../lib/time'
import { ModalDialog } from './ModalDialog'

type Target = { id: string; name: string }
function display(value: string) {
  return formatOperationalDateTime(value, { timeZone: 'America/Denver', includeTimeZoneName: true })
}

export function StaffingAdvisories({ status }: { status: ReturnType<typeof useStaffingAdvisories> }) {
  if (status.failed) return <p className="form-note" role="status">Staffing notices unavailable. <button type="button"
    className="secondary-button secondary-button--small" onClick={() => void status.retry()}>Retry notices</button></p>
  if (!status.rows?.length) return null
  return (
    <details className="operations-panel">
      <summary><strong>Temporarily unavailable · {status.rows.length}</strong> · Staffing notices</summary>
      <p className="form-note">For coverage planning only. Confirm availability before assigning.</p>
      <ul>{status.rows.map(row => <li key={row.id}><strong>{row.name}</strong> · Unavailable until {display(row.until)}</li>)}</ul>
    </details>
  )
}

export function StaffingEditor({ employee, current }: { employee: Target; current?: Advisory }) {
  const [open, setOpen] = useState<{ original?: Advisory } | null>(null)
  return <>
    <button type="button" className="secondary-button secondary-button--small" onClick={() => setOpen({ original: current })}>
      {current ? 'Unavailable until ' + display(current.until) : 'Set unavailable until'}
    </button>
    {open && createPortal(<StaffingDialog employee={employee} original={open.original}
      stale={current?.id !== open.original?.id} onClose={() => setOpen(null)} />, document.body)}
  </>
}

function StaffingDialog({ employee, original, stale, onClose }: {
  employee: Target; original?: Advisory; stale: boolean; onClose: () => void
}) {
  const [clear, setClear] = useState(false)
  const [date, setDate] = useState('')
  const [time, setTime] = useState('')
  const [note, setNote] = useState('')
  const [refreshFailed, setRefreshFailed] = useState(false)
  const busy = useRef(false)
  const client = useQueryClient()
  const ready = !stale && Boolean(note.trim() && (clear ? original : date && time))
  const mutation = useMutation({
    retry: false, gcTime: 0, networkMode: 'always',
    mutationFn: async () => {
      if (!ready || !onlineManager.isOnline()) throw new Error('Reconnect before setting a notice.')
      const { data, error } = await schedulerCheck(new AbortController().signal, async signal =>
        getSupabaseClient().rpc('set_staffing_advisory_v1', {
          target_employee_id: employee.id, expected_id: original?.id ?? null,
          until_date: clear ? null : date, until_time: clear ? null : time, target_reason: note.trim(),
        }).abortSignal(signal))
      if (error?.code === '23514') throw new Error('Check the current notice and choose a valid future Denver date and time.')
      if (error || data !== true) throw new Error('The notice could not be confirmed. Review the current status before retrying.')
    },
    onSettled: async () => {
      const results = await Promise.allSettled(['staffing-advisories', 'scheduler-roster', 'call-off-coverage']
        .map(key => client.invalidateQueries({ queryKey: [key] }, { throwOnError: true })))
      setRefreshFailed(!onlineManager.isOnline() || results.some(result => result.status === 'rejected'))
      busy.current = false
    },
  })
  return (
    <ModalDialog title="Temporary unavailability" description={employee.name}
      busy={mutation.isPending} busyLabel="Updating the staffing notice…" onClose={onClose}>
      <div className="time-off-review-form">
        {mutation.isSuccess ? <p role="status">{clear ? 'Notice cleared.' : 'Staffing notice saved.'}
          {refreshFailed ? ' Refresh before making coverage decisions.' : ' Leave, schedules and pay are unchanged.'}</p> : <>
          <p className="form-note">Warn the team now until the time below. This notice expires automatically. It does not block assignments, change existing shifts, approve time off or affect pay.</p>
          {original && <label className="field-stack"><span>Current notice ends {display(original.until)}</span>
            <select value={clear ? 'clear' : 'change'} disabled={mutation.isPending} onChange={event => setClear(event.target.value === 'clear')}>
              <option value="change">Change the end time</option><option value="clear">Clear the notice now</option>
            </select></label>}
          {!clear && <>
            <label className="field-stack"><span>Until date (Denver)</span><input required type="date" value={date}
              onChange={event => setDate(event.target.value)} disabled={mutation.isPending} /></label>
            <label className="field-stack"><span>Until time (Denver)</span><input required type="time" value={time}
              onChange={event => setTime(event.target.value)} disabled={mutation.isPending} /></label>
          </>}
          <label className="field-stack"><span>Reason for the audit record</span>
            <textarea rows={2} maxLength={500} required disabled={mutation.isPending} value={note} onChange={event => setNote(event.target.value)} />
            <small>Keep personal details out. The coverage team sees only the name and end time.</small>
          </label>
          {stale && !mutation.isPending && <p role="alert">This notice changed or expired. Close and review before continuing.</p>}
          {mutation.isError && <p role="alert">{mutation.error.message}</p>}
        </>}
        <div className="modal-actions">
          <button type="button" className="secondary-button" disabled={mutation.isPending} onClick={onClose}>{mutation.isSuccess ? 'Done' : 'Cancel'}</button>
          {!mutation.isSuccess && <button type="button" className="primary-action" disabled={!ready || mutation.isPending}
            onClick={() => { if (ready && !busy.current) { busy.current = true; mutation.mutate() } }}>
            {clear ? 'Clear notice' : 'Save staffing notice'}
          </button>}
        </div>
      </div>
    </ModalDialog>
  )
}
