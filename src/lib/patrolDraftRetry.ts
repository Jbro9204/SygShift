// A brief signal dip need not change navigator.onLine. Bound retries even
// when the network flaps, and never retry an authorization or policy error.
export const draftRetryDelays = [1500, 3500, 8000, 15000, 30000]

export function transientDraftError(error: unknown) {
  if (!error || typeof error !== 'object') return false
  const status = 'status' in error ? error.status : null
  const kind = 'failureKind' in error ? error.failureKind : null
  const message = error instanceof Error ? error.message : ''
  if (kind === 'permission' || kind === 'session' || kind === 'authorization'
    || /permission|forbidden|denied|unauthorized|not authorized|not available to you|sign in|access could not|does not allow|no longer|does not match/i.test(message)) return false
  if (typeof status === 'number' && status >= 400) return [408, 502, 503, 504].includes(status)
  return kind === 'network' || (error instanceof Error && error.name === 'TimeoutError')
    || /network|offline|failed to fetch|load failed|connection (?:was )?(?:interrupted|lost|reset|closed|timed out)|transfer was interrupted|verification was interrupted|timeout|timed out|bad gateway|service (?:temporarily )?unavailable/i.test(message)
}
