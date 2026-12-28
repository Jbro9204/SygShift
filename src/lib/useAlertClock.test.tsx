import { renderHook, act } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { useAlertClock } from './useAlertClock'

describe('alert expiry independent of network and device time zone', () => {
  afterEach(() => vi.useRealTimers())

  it('ticks at the next server boundary, even when the device clock is days ahead, and cleans up', () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2027-01-12T12:00:00Z'))
    const sampledAt = Date.now()
    const { result, unmount } = renderHook(() => useAlertClock(
      ['2026-12-28T12:00:01Z', null, '2026-12-28T12:00:04Z'], '2026-12-28T12:00:00Z', sampledAt))
    act(() => vi.advanceTimersByTime(1_000))
    expect(result.current).toBe('2026-12-28T12:00:01.000Z')
    act(() => vi.advanceTimersByTime(3_000))
    expect(result.current).toBe('2026-12-28T12:00:04.000Z')
    unmount()
    expect(vi.getTimerCount()).toBe(0)
  })

  it.each(['online', 'pageshow', 'focus', 'visibilitychange'])('immediately checks overdue entries on %s', event => {
    vi.useFakeTimers()
    const sampledAt = Date.now()
    const { result, unmount } = renderHook(() => useAlertClock(
      ['2026-12-28T12:00:03Z'], '2026-12-28T12:00:00Z', sampledAt))
    vi.setSystemTime(sampledAt + 10_000)
    act(() => { (event === 'visibilitychange' ? document : window).dispatchEvent(new Event(event)) })
    expect(result.current).toBe('2026-12-28T12:00:10.000Z')
    unmount()
    expect(vi.getTimerCount()).toBe(0)
  })
})
