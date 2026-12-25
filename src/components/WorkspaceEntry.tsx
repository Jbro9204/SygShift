import { useEffect, useRef, useState } from 'react'
import { Navigate, useLocation } from 'react-router-dom'
import { browserSignedOut } from '../lib/browserSignOut'
import { beginWorkspaceEntry } from '../lib/workspaceEntry'

export function WorkspaceEntry() {
  const location = useLocation()
  const entered = useRef(false)
  const [showLogin, setShowLogin] = useState(false)
  useEffect(() => {
    if (entered.current) return
    entered.current = true
    if (!browserSignedOut() && window.location.origin === 'https://app.sygilant.us'
      && beginWorkspaceEntry(location.pathname)) {
      window.location.replace('https://sygilant.us/login?entry=shift')
    } else setShowLogin(true)
  }, [location.pathname])
  if (showLogin) return <Navigate to="/login" replace state={{ from: location }} />
  return <main className="security-page"><section className="security-card">
    <p role="status">Checking your Sygilant sign-in…</p>
    <a href="/login">Sign in to SygShift directly</a>
  </section></main>
}
