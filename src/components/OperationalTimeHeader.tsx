import { type ReactNode, useEffect, useRef, useState } from 'react'
import { CalendarDays } from 'lucide-react'
import { formatOperationalDate, formatTimeZoneClock } from '../lib/time'
import { browserSystemTimeZone } from '../lib/systemTimeZone'
import { isContinentalUsTimeZone } from '../lib/usTimeZones'

type ClockAnchor = {
  clientTime: number
  serverTime: number
}

function clockAnchor(serverTimestamp?: string | null): ClockAnchor {
  const clientTime = Date.now()
  const parsedServerTime = serverTimestamp ? Date.parse(serverTimestamp) : Number.NaN
  return {
    clientTime,
    serverTime: Number.isFinite(parsedServerTime) ? parsedServerTime : clientTime,
  }
}

function timeFromAnchor(anchor: ClockAnchor): Date {
  return new Date(anchor.serverTime + (Date.now() - anchor.clientTime))
}

export function OperationalTimeHeader({
  accountControls,
  mobileAction,
  employeeTimeZone,
  serverTimestamp,
}: {
  accountControls: ReactNode
  mobileAction?: ReactNode
  employeeTimeZone?: string | null
  serverTimestamp?: string | null
}) {
  const anchorRef = useRef(clockAnchor(serverTimestamp))
  const [now, setNow] = useState(() => timeFromAnchor(anchorRef.current))
  const [deviceTimeZone, setDeviceTimeZone] = useState(() => browserSystemTimeZone())
  const hasEmployeeZone = isContinentalUsTimeZone(employeeTimeZone)
  const displayTimeZone = hasEmployeeZone ? employeeTimeZone : deviceTimeZone
  const display = formatTimeZoneClock(now, displayTimeZone)

  useEffect(() => {
    anchorRef.current = clockAnchor(serverTimestamp)
    setNow(timeFromAnchor(anchorRef.current))
  }, [serverTimestamp])

  useEffect(() => {
    const updateClock = () => setNow(timeFromAnchor(anchorRef.current))
    const interval = window.setInterval(updateClock, 1_000)
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        setDeviceTimeZone(browserSystemTimeZone())
        updateClock()
      }
    }
    document.addEventListener('visibilitychange', handleVisibilityChange)

    return () => {
      window.clearInterval(interval)
      document.removeEventListener('visibilitychange', handleVisibilityChange)
    }
  }, [])

  return (
    <header className="topbar">
      <div className="topbar-date">
        <CalendarDays aria-hidden="true" size={20} strokeWidth={1.9} />
        <span>{formatOperationalDate(now, displayTimeZone)}</span>
      </div>
      <section
        aria-label={`${hasEmployeeZone ? 'Current employee time' : 'Current device time'}: ${display.civilianTime} ${display.abbreviation}, ${display.accessibleDate}`}
        className="user-system-time"
      >
        <strong className="user-system-time__time">{display.civilianTime} {display.abbreviation}</strong>
        {mobileAction}
      </section>
      {accountControls}
    </header>
  )
}
