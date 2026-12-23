import { useSearchParams } from 'react-router-dom'
import { validViewDateKey } from '../lib/sessionViewDateSelection'

type ReviewPeriod = { fromDate: string; throughDate: string }

export function reviewPath(path: string, period: ReviewPeriod, employeeId?: string | null): string {
  const [pathname, search] = path.split('?')
  const params = new URLSearchParams(search)
  params.set('from', period.fromDate)
  params.set('through', period.throughDate)
  if (employeeId) params.set('employee', employeeId)
  return `${pathname}?${params}`
}

// A link, browser history and the date pickers must always describe the same query.
export function useReviewScope(defaultPeriod: ReviewPeriod, maxDays: number) {
  const [params, setParams] = useSearchParams()
  const fromDate = params.get('from') ?? defaultPeriod.fromDate
  const throughDate = params.get('through') ?? defaultPeriod.throughDate
  const focusedEmployeeId = params.get('employee') || null
  const validPeriod = validViewDateKey(fromDate) && validViewDateKey(throughDate)
    && fromDate <= throughDate && Date.parse(throughDate) - Date.parse(fromDate) <= maxDays * 86_400_000

  function updateScope(changes: Record<string, string | null>) {
    const next = new URLSearchParams(params)
    for (const [key, value] of Object.entries(changes)) {
      if (value === null) next.delete(key)
      else next.set(key, value)
    }
    setParams(next, { replace: true })
  }
  function setPeriod(period: ReviewPeriod) {
    updateScope({ from: period.fromDate, through: period.throughDate })
  }
  return { fromDate, throughDate, focusedEmployeeId, validPeriod, params, setPeriod, updateScope }
}
