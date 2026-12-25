import { describe, expect, it } from 'vitest'
import {
  isStatementTimeoutError,
  selectedReviewDates,
  shouldRetryTimekeepingReview,
  timekeepingReviewErrorMessage,
  validTimeReviewPeriod,
} from './timekeepingReviewRetry'

describe('timekeeping review retry policy', () => {
  it('distinguishes a default link from bad inputs without changing requested dates', () => {
    expect(selectedReviewDates(new URLSearchParams('q=McTester'))).toBeNull()
    expect(selectedReviewDates(new URLSearchParams('from=2026-02-29&through=2026-03-01'))).toEqual({fromDate:'',throughDate:'2026-03-01'})
    expect(selectedReviewDates(new URLSearchParams('from=2026-02-28&through='))).toEqual({fromDate:'2026-02-28',throughDate:''})
  })
  it('accepts an inclusive 46-day window across DST but rejects invalid dates and larger or reversed ranges', () => {
    expect(validTimeReviewPeriod('2026-10-01', '2026-11-15')).toBe(true)
    expect(validTimeReviewPeriod('2026-10-01', '2026-11-16')).toBe(false)
    expect(validTimeReviewPeriod('2026-02-29', '2026-03-01')).toBe(false)
    expect(validTimeReviewPeriod('2026-12-24', '2026-12-23')).toBe(false)
    expect(validTimeReviewPeriod('', '2026-12-23')).toBe(false)
  })

  it.each([408, 500, 502, 503, 504])('tries a temporary HTTP %i failure only once more', (status) => {
    expect(shouldRetryTimekeepingReview(0, { status })).toBe(true)
    expect(shouldRetryTimekeepingReview(1, { status })).toBe(false)
  })

  it.each([400, 401, 403, 404, 409, 429])('never retries an access, input, or throttling response (%i)', (status) => {
    expect(shouldRetryTimekeepingReview(0, { status })).toBe(false)
  })

  it('keeps database details out of the UI and never repeats cancellations, access or data errors', () => {
    for (const code of ['57014', '42501', '23514', '22007']) {
      const error = Object.assign(new Error('internal SQL detail'), { code, status: 500 })
      expect(shouldRetryTimekeepingReview(0, error)).toBe(false)
      expect(timekeepingReviewErrorMessage(error)).not.toContain('internal SQL detail')
    }
    expect(shouldRetryTimekeepingReview(0, new Error('Unexpected review shape'))).toBe(false)
  })

  it('does not retry PostgreSQL statement cancellations identified by SQLSTATE', () => {
    const error = Object.assign(new Error('query canceled'), { code: '57014' })

    expect(isStatementTimeoutError(error)).toBe(true)
    expect(shouldRetryTimekeepingReview(0, error)).toBe(false)
  })

  it('does not retry the provider statement-timeout message when a code is absent', () => {
    const error = new Error('canceling statement due to statement timeout')

    expect(isStatementTimeoutError(error)).toBe(true)
    expect(shouldRetryTimekeepingReview(0, error)).toBe(false)
  })

  it('retains one retry for a non-timeout transient failure', () => {
    const error = new Error('Network request failed')

    expect(shouldRetryTimekeepingReview(0, error)).toBe(true)
    expect(shouldRetryTimekeepingReview(1, error)).toBe(false)
  })

  it('explains that a timed-out review did not change payroll', () => {
    const error = Object.assign(new Error('query canceled'), { code: '57014' })

    expect(timekeepingReviewErrorMessage(error)).toContain('No payroll exception was approved or changed')
  })
})
