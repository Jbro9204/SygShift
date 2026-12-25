import { Link } from 'react-router-dom'
import { clockInWindowOpensAt, type selfClockInPlan } from '../data/timekeeping'
import { formatOperationalDateTime } from '../lib/time'
import { shiftDisplayTitle } from '../lib/shiftDisplay'

export function ClockInAvailability({ plan, timeZone, refused = false }: {
  plan: ReturnType<typeof selfClockInPlan>
  timeZone: string
  refused?: boolean
}) {
  const { missing, upcoming, previousSegment } = plan
  if (!missing && !refused) return null
  const time = (stamp: string) => formatOperationalDateTime(stamp, { timeZone, includeTimeZoneName: true })
  return (
    <span className="clock-in-availability">
      {missing ? (
        <>
          <span>No published shift is open for clock-in right now.</span>
          {upcoming ? (
            <span>
              Next: {upcoming.siteName || upcoming.locationName || shiftDisplayTitle(upcoming)} · {time(upcoming.startsAt)}.
              {' '}Clock-in opens {time(clockInWindowOpensAt(upcoming))}.
            </span>
          ) : null}
          {previousSegment ? (
            <span>Resume work only to continue your previous shift at {previousSegment.siteName || previousSegment.locationName || shiftDisplayTitle(previousSegment)}, ended {time(previousSegment.endsAt)}.</span>
          ) : null}
        </>
      ) : null}
      <span>Due to work but not on the schedule?</span>
      <a className="secondary-button" href="https://sygilant.us/report-missing-shift" target="_blank" rel="noopener noreferrer">Report missing assignment</a>
      <span>Already worked? <Link to="/time/my-time?request=missing-time">Request missing time</Link>.</span>
    </span>
  )
}
