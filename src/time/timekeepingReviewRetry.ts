import { validViewDateKey } from '../lib/sessionViewDateSelection'

// A partially entered or malformed range must never silently turn into a
// different pay period. An explicit pair stays in the URL until corrected.
export function selectedReviewDates(params: URLSearchParams) {
  if (!params.has('from') && !params.has('through')) return null
  const read = (key: string) => {
    const values = params.getAll(key)
    return values.length === 1 && validViewDateKey(values[0]) ? values[0] : ''
  }
  return { fromDate: read('from'), throughDate: read('through') }
}

type DatabaseErrorLike = {
  code?: unknown
  message?: unknown
  status?: unknown
}

// Match the inclusive limit enforced by the review RPC, independent of DST.
export function validTimeReviewPeriod(from: string, through: string): boolean {
  return validViewDateKey(from) && validViewDateKey(through)
    && from >= '0001-01-01' && from <= through
    && Date.parse(through) - Date.parse(from) <= 45 * 86_400_000
}

export function isStatementTimeoutError(error: unknown): boolean {
  const candidate = error as DatabaseErrorLike | null | undefined
  return candidate?.code === '57014'
    || (typeof candidate?.message === 'string'
      && /canceling statement due to statement timeout/i.test(candidate.message))
}

export function shouldRetryTimekeepingReview(failureCount: number, error: unknown): boolean {
  if (failureCount >= 1 || isStatementTimeoutError(error)) return false
  const { code, status, message } = (error ?? {}) as DatabaseErrorLike
  if (typeof code === 'string' && /^(22|23|28|42|P0|PGRST3)/.test(code)) return false
  if (status === 408 || status === 500 || status === 502 || status === 503 || status === 504) return true
  return (status === undefined || status === 0) && typeof message === 'string'
    && /failed to fetch|network request failed|networkerror|load failed|connection reset/i.test(message)
}

export function timekeepingReviewErrorMessage(error: unknown): string {
  if (isStatementTimeoutError(error)) {
    return 'The exception review took too long to load and was safely canceled. No payroll exception was approved or changed. Try again after other database work has finished.'
  }
  const { code, status } = (error ?? {}) as DatabaseErrorLike
  if (status === 401 || status === 403 || code === '42501') {
    return 'Time review access could not be verified. Check your sign-in and review permissions before trying again.'
  }
  if (status === 429) return 'Too many review requests. Wait a moment, then retry.'
  if (status === 0) return 'The review service could not be reached. Check your connection and retry.'
  if (typeof status === 'number' && status >= 500) {
    return 'The review service could not complete this request. Retry to load verified totals. No time or payroll records were changed by this review.'
  }
  return 'The review could not be verified. Check the selected dates and retry.'
}
