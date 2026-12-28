import { useEffect, useReducer } from 'react'

// Advance each server sample independently of the next successful fetch.
// Recheck locally at the next time boundary, including after a suspended tab.
// This hook never acknowledges work, changes deliveries or issues a request.
export function useAlertClock(
  boundaries: readonly (string | null | undefined)[],
  sampledTime: string | undefined,
  sampledAt: number,
) {
  const [iteration, refresh] = useReducer((current: number) => current + 1, 0)
  const sample = Date.parse(sampledTime ?? '')
  const local = Date.now()
  const known = Number.isFinite(sample) && sampledAt > 0
  const now = known ? sample + Math.max(0, local - sampledAt) : local
  let deadline = Infinity
  for (const boundary of boundaries) {
    const instant = Date.parse(boundary ?? '')
    if (instant > now) deadline = Math.min(deadline, local + instant - now)
  }
  useEffect(() => {
    if (!Number.isFinite(deadline)) return
    const timer = window.setTimeout(refresh, Math.min(2_147_483_647, Math.max(0, deadline - Date.now())))
    document.addEventListener('visibilitychange', refresh)
    window.addEventListener('pageshow', refresh)
    window.addEventListener('online', refresh)
    window.addEventListener('focus', refresh)
    return () => {
      window.clearTimeout(timer)
      document.removeEventListener('visibilitychange', refresh)
      window.removeEventListener('pageshow', refresh)
      window.removeEventListener('online', refresh)
      window.removeEventListener('focus', refresh)
    }
  }, [deadline, iteration])
  return known ? new Date(now).toISOString() : undefined
}
