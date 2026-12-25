import { act, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import type { TimekeepingDashboard, TimekeepingEvent, TimekeepingShift } from '../data/timekeeping'
import { LiveClockDurations } from './LiveClockDurations'
import { compactShiftOption, currentSegment } from './liveClock'

function punch(kind: TimekeepingEvent['kind'], minute: number): TimekeepingEvent {
  return { id: 'event-' + minute, kind, recordedAt: new Date(Date.UTC(2026, 11, 25, 12, minute)).toISOString(),
    source: 'web', shiftId: 'shift', workType: 'post' }
}

const serverTimestamp = '2026-12-25T13:00:00Z'
const recentEvents = [punch('clock_in', 0), punch('break_start', 15), punch('break_end', 25)]
describe('McTester current segment', () => {
  it('freezes worked time on break, hides stale estimates and stops the timer at clock-out or logout', () => {
    vi.useFakeTimers()
    try {
      const receivedAt = Date.now()
      const dashboard: TimekeepingDashboard = {
        serverTimestamp, recentEvents, lastEvent: punch('break_start', 45),
        pendingCorrectionCount: 0, eligibleShifts: [], operationalDate: '2026-12-25', operationalTimeZone: 'America/Denver',
        employee: { id: 'employee', displayName: 'Test McTester', username: 'mctester', employmentType: 'hourly', role: 'guard', timeZone: 'America/Denver' },
      }
      const timers = vi.getTimerCount()
      const { rerender, unmount } = render(<LiveClockDurations dashboard={dashboard} receivedAt={receivedAt} />)
      act(() => vi.advanceTimersByTime(3000))
      expect(screen.getByRole('timer')).toHaveTextContent('Elapsed 01:00:03')
      expect(screen.getByRole('timer')).toHaveTextContent('Break 00:25:03')
      expect(screen.getByRole('timer')).toHaveTextContent('Worked 00:35:00')
      act(() => vi.advanceTimersByTime(43000))
      expect(screen.queryByRole('timer')).toBeNull()
      expect(screen.getByText(/totals unavailable/)).toBeVisible()
      rerender(<LiveClockDurations dashboard={{ ...dashboard, lastEvent: punch('clock_out', 60) }} receivedAt={Date.now()} />)
      expect(screen.queryByRole('timer')).toBeNull()
      expect(vi.getTimerCount()).toBe(timers)
      rerender(<LiveClockDurations dashboard={{ ...dashboard, lastEvent: punch('clock_in', 60) }} receivedAt={Date.now()} />)
      expect(screen.getByRole('timer')).toHaveTextContent('Worked 00:00:00')
      expect(vi.getTimerCount()).toBe(timers + 1)
      unmount()
      expect(vi.getTimerCount()).toBe(timers)
    } finally {
      vi.useRealTimers()
    }
  })
  it('holds worked time during an open break and excludes previous clock-outs and voids', () => {
    const lastEvent = punch('break_start', 45)
    const snapshot = { serverTimestamp, lastEvent, recentEvents: [
      ...recentEvents, punch('clock_out', -10), lastEvent, { ...punch('clock_out', 50), voided: true },
    ] }
    expect(currentSegment(snapshot, 1000)).toEqual({ elapsed: 3601000, breaks: 1501000, worked: 2100000 })
  })
  it('honors corrected start time, refresh delay and break end', () => {
    expect(currentSegment({ serverTimestamp, lastEvent: recentEvents[2], recentEvents: [
      ...recentEvents.slice(1), { ...recentEvents[0], effectiveAt: '2026-12-25T12:01:00Z' },
    ] }, 2000)).toEqual({ elapsed: 3542000, breaks: 600000, worked: 2942000 })
  })
  it('never fabricates counters from truncated or contradictory data', () => {
    for (const events of [[], [punch('clock_in', 5)], [punch('clock_out', 10), ...recentEvents]]) {
      expect(currentSegment({ serverTimestamp, lastEvent: recentEvents[2], recentEvents: events }, 0)).toBeNull()
    }
  })
  it('shows one compact role and employee time while disambiguating fall-back hours', () => {
    const shift = { siteName: 'Site T', postName: 'Unarmed', requiresArmed: false,
      startsAt: '2026-12-25T12:00:00Z', endsAt: '2026-12-25T13:45:00Z' } as TimekeepingShift
    expect(compactShiftOption(shift, 'America/Denver')).toBe('Site T · Unarmed · 5:00–6:45 AM MST')
    expect(compactShiftOption({ ...shift, startsAt: '2026-11-01T07:30:00Z', endsAt: '2026-11-01T08:30:00Z' }, 'America/Denver'))
      .toContain('1:30 AM MDT–1:30 AM MST')
  })
})
