// A brief signal dip need not change navigator.onLine. Bound retries even
// when the network flaps, and never retry an authorization or policy error.
export const draftRetryDelays = [1500, 3500, 8000, 15000, 30000]

export function transientDraftError(error: unknown) {
  if (!error || typeof error !== 'object') return false
  const status = 'status' in error ? error.status : null
  const kind = 'failureKind' in error ? error.failureKind : null
  const message = 'message' in error && typeof error.message === 'string' ? error.message : ''
  const code = 'code' in error ? error.code : null
  if (kind === 'permission' || kind === 'session' || kind === 'authorization'
    || /permission|forbidden|denied|unauthorized|not authorized|not available to you|sign in|access could not|does not allow|no longer|does not match/i.test(message)) return false
  if (typeof status === 'number' && status >= 400) return [408, 429, 500, 502, 503, 504].includes(status)
  // A dropped XMLHttpRequest can give tus only a ProgressEvent and no
  // response. The resulting DetailedError does not say "network".
  if (/^tus: .*response code: (?:n\/a|0),/i.test(message)) return true
  return kind === 'network' || status === 0 || code === 'evidence_transfer_stalled' || code === 'evidence_transfer_timeout'
    || (error instanceof Error && error.name === 'TimeoutError')
    || /network|offline|failed to fetch|load failed|connection (?:was )?(?:interrupted|lost|reset|closed|timed out)|(?:upload|transfer|verification) was interrupted|upload stopped responding|timeout|timed out|bad gateway|service (?:temporarily )?unavailable/i.test(message)
}
