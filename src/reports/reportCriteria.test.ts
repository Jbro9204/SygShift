import { describe, expect, it } from 'vitest'
import { defaultReportRange, reportTimestamp, validReportDate, validReportRange } from './reportCriteria'

describe('report criteria and display boundaries', () => {
  it.each(['', 'not a date', '0000-02-01', '2026-02-29', '2026-11-31', '2026-2-02', '2026-12-01T00:00:00Z'])('rejects malformed calendar dates: %s', (date) => {
    expect(validReportDate(date)).toBe(false)
  })

  it('counts both endpoints, including a leap day and single-day reports', () => {
    expect(validReportRange('2024-02-29', '2024-02-29')).toBe(true)
    expect(validReportRange('2024-01-01', '2024-12-31')).toBe(true)
    expect(validReportRange('2024-01-01', '2025-01-01')).toBe(false)
    expect(validReportRange('2026-02-01', '2026-03-18', 46)).toBe(true)
    expect(validReportRange('2026-02-01', '2026-03-19', 46)).toBe(false)
    expect(validReportRange('2026-03-02', '2026-03-01')).toBe(false)
  })

  it('uses 14 operational days across daylight saving transitions, not UTC date or browser time', () => {
    expect(defaultReportRange(new Date('2026-03-09T05:59:00Z'))).toEqual({ from: '2026-02-23', through: '2026-03-08' })
    expect(defaultReportRange(new Date('2026-11-02T06:59:00Z'))).toEqual({ from: '2026-10-19', through: '2026-11-01' })
  })

  it('distinguishes the repeated hour and never invents a zone or instant', () => {
    expect(reportTimestamp('2026-11-01T07:30:00Z')).toContain('1:30 AM MDT')
    expect(reportTimestamp('2026-11-01T08:30:00Z')).toContain('1:30 AM MST')
    expect(reportTimestamp('2026-11-01T08:30:00Z', 'America/New_York')).toContain('3:30 AM EST')
    expect(reportTimestamp('2026-11-01T08:30:00Z', 'Invalid/Zone')).toContain('8:30 AM UTC')
    expect(reportTimestamp('2026-11-01T01:30:00')).toBe('Time unavailable')
    expect(reportTimestamp('unavailable')).toBe('Time unavailable')
    expect(reportTimestamp(null)).toBe('Not recorded')
  })
})
