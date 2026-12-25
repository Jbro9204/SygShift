import { useEffect, useState } from 'react'
import type { TimekeepingDashboard } from '../data/timekeeping'
import { currentSegment } from './liveClock'
import './LiveClockDurations.css'

export function BreakPolicyNotice({ id, onBreak }: { id: string; onBreak: boolean }) {
  return <small className="clock-break-policy" id={id}>{onBreak
    ? 'This break is unpaid. End it when you resume work. Worked during the break? In My Time, select Request correction beside the punch or contact your supervisor.'
    : 'Start break records unpaid time only. For an authorized paid break, stay clocked in.'}
  </small>
}

function duration(ms: number) {
  const sec = Math.floor(ms / 1000)
  return [Math.floor(sec / 3600), Math.floor(sec / 60) % 60, sec % 60].map(v => String(v).padStart(2, '0')).join(':')
}

export function LiveClockDurations({ dashboard, receivedAt }: { dashboard: TimekeepingDashboard; receivedAt: number }) {
  const [tick, setTick] = useState(() => Date.now())
  const running = Boolean(dashboard.lastEvent && !dashboard.lastEvent.voided && dashboard.lastEvent.kind !== 'clock_out')
  useEffect(() => {
    if (!running) return
    const refresh = () => { if (!document.hidden) setTick(Date.now()) }
    const timer = window.setInterval(refresh, 1000)
    document.addEventListener('visibilitychange', refresh)
    return () => {
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', refresh)
    }
  }, [running])
  if (!running) return null
  // Use the server snapshot for the clock, not the phone's time. If regular
  // refreshes stop, do not keep showing a running estimate as current.
  const age = Math.max(0, tick - receivedAt)
  const segment = age <= 45_000 && navigator.onLine ? currentSegment(dashboard, age) : null
  if (!segment) return <small className="live-clock-duration">Current segment totals unavailable. Check My Time.</small>
  return <div className="live-clock-duration" role="timer" aria-label="Current segment estimate" aria-live="off">
    <small>Since clock-in · Unpaid breaks</small>
    <div>Elapsed <b>{duration(segment.elapsed)}</b></div>
    <div>Break <b>{duration(segment.breaks)}</b></div>
    <div>Worked <b>{duration(segment.worked)}</b></div>
  </div>
}
