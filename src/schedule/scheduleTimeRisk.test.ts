import { describe, expect, it } from 'vitest'
import { scheduleTimeRisk } from './scheduleTimeRisk'

describe('McTester scheduling mistakes', () => {
  const day = { startsAt: '2026-12-25T05:00:00-07:00', endsAt: '2026-12-25T06:45:00-07:00' }
  const server = Date.parse('2026-12-25T05:25:00-07:00')
  it('stops accidental full-day entries even with an overnight selection', () => {
    expect(scheduleTimeRisk([{ ...day, endsAt: '2026-12-26T05:00:00-07:00' }], '05:00', '05:00', server).blocked).toBe(true)
  })
  it('requires a past-start warning on all dates, not earlier unchanged shifts', () => {
    expect(scheduleTimeRisk([day], '05:00','06:45', server).warning).toContain('past')
    expect(scheduleTimeRisk([day], '05:00','06:45',server, { starts_at:day.startsAt, ends_at:day.endsAt }).warning).toBe('')
  })
  it('compares elapsed hours including offsets and checks every date', () => {
    const extra = { startsAt: '2026-11-01T00:30:00-06:00', endsAt: '2026-11-01T15:30:00-07:00' }
    expect(scheduleTimeRisk([day, extra], '00:30','15:30',0).warning).toContain('16 hours')
    expect(scheduleTimeRisk([{...extra,endsAt:'2026-11-01T15:29:00-07:00'}], '00:30','15:29',0).warning).toBe('')
  })
})
