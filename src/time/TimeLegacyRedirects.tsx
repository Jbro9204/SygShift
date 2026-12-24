import { Navigate, useLocation, useOutletContext } from 'react-router-dom'
import type { SessionContext } from '../data/auth'
import { timeToolsDestination } from './timePermissions'

function LegacyTimeRedirect({ destination }: { destination: string }) {
  const location = useLocation()
  return <Navigate replace to={`${destination}${location.search}${location.hash}`} />
}

export function LegacyTimeToolsRedirect() {
  const session = useOutletContext<SessionContext | null | undefined>()
  if (!session) return <p role="status">Checking time access…</p>
  const destination = timeToolsDestination(session)
  return destination ? <LegacyTimeRedirect destination={destination} /> : <Navigate replace to="/time" />
}

export function LegacyTimecardsRedirect() {
  return <LegacyTimeRedirect destination="/time/team" />
}

export function LegacyTimeExceptionsRedirect() {
  return <LegacyTimeRedirect destination="/time/review" />
}
