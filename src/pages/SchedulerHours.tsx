import type { UseQueryResult } from '@tanstack/react-query'
import type { ScheduledOvertimePreview } from '../data/schedule'
import { scheduledOvertimeLines } from '../lib/scheduledOvertime'

type Preview = Omit<ScheduledOvertimePreview, 'shiftId'>

export function ShiftHours({ query, missing, editing = false }: {
  query: Pick<UseQueryResult<Preview>, 'data' | 'isFetching' | 'isError' | 'isPaused' | 'refetch'>
  missing?: string | null
  editing?: boolean
}) {
  if (missing) return <p className="form-note" role="status">{missing}</p>
  if (query.isFetching) return <p className="form-note" role="status">Checking scheduled hours across all sites…</p>
  if (query.isError || !query.data || query.isPaused) return (
    <div className="form-feedback form-feedback--error" role="alert">
      {query.isPaused ? 'Offline. Reconnect to verify hours.' : 'Could not verify hours. Your entries are still here.'}
      <button className="secondary-button" type="button" onClick={() => void query.refetch()}>Retry hours</button>
    </div>
  )
  const preview = query.data
  const weeks = preview.affectedWeeks?.length ? preview.affectedWeeks : [preview]
  const overtime = weeks.some(w => w.overtimeMinutes > 0)
  return (
    <div className="scheduler-hours" data-tone={overtime ? 'ot' : weeks.some(w => w.resultingMinutes >= 2400) ? 'limit' : 'clear'} role="status">
      <strong>{overtime ? 'Projected overtime' : weeks.some(w => w.resultingMinutes === 2400) ? 'At 40 hours · no overtime' : 'Scheduled hours'} · All sites</strong>
      {editing && <small>Other scheduled hours + replacement shift. The original shift is not counted twice.</small>}
      {scheduledOvertimeLines(preview).map(line => <p key={line}>{line}</p>)}
    </div>
  )
}
