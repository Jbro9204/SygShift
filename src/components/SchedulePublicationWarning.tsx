import { useQuery } from '@tanstack/react-query'
import { useEffect, useRef } from 'react'
import { checkSchedulePublication } from '../data/schedulePublication'
import { formatOperationalDateTime } from '../lib/time'

interface Props {
  employeeId: string
  refreshedAt: number
}

export function SchedulePublicationWarning({ employeeId, refreshedAt }: Props) {
  const { data, isError, refetch } = useQuery({
    queryKey: ['schedule-publication-warnings', employeeId],
    queryFn: checkSchedulePublication,
    gcTime: 0,
    staleTime: 0,
    retry: false,
    refetchInterval: 60_000,
    refetchOnWindowFocus: true,
  })
  const previous = useRef(refreshedAt)
  useEffect(() => {
    if (previous.current !== refreshedAt) {
      previous.current = refreshedAt
      void refetch()
    }
  }, [refreshedAt, refetch])
  if (isError) return <p className="form-feedback form-feedback--error" role="status">
    Couldn’t check for draft-only assignments. Compare upcoming shifts with the published schedule.
  </p>
  if (!data?.total) return null
  return <aside className="confirmation-summary" aria-label="Unpublished assignments">
    <details>
      <summary>
        <strong>{data.total} {data.total === 1 ? 'assignment is' : 'assignments are'} still draft-only</strong>
        {' · '}In progress or starting within 24 hours
      </summary>
      <p>These exact shifts aren’t published. Clock-in may be unavailable. Review the listed week and publish only confirmed changes.</p>
      <ul>{data.warnings.map(row => {
        const [year, month, day] = row.weekStart.split('-')
        const options = { timeZone: row.timeZone, includeTimeZoneName: true }
        return <li key={row.assignmentId}>
          <strong>{row.employeeName}</strong> · {row.location}
          <br />
          <span>{formatOperationalDateTime(row.startsAt, options)} – {formatOperationalDateTime(row.endsAt, options)} · Week of {month}/{day}/{year}</span>
        </li>
      })}</ul>
      {data.total > data.warnings.length && <p>Showing the first {data.warnings.length} of {data.total} by start time.</p>}
    </details>
  </aside>
}
