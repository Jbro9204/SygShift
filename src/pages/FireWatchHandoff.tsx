import { canAccessRoute } from '../app/accessPolicy'
import { getSessionContext } from '../data/auth'
import { useEffect, useRef, useState } from 'react'
import { isOfficialSygShiftOrigin, launchSygilantPlatform, submitSygilantPlatformLaunch } from '../data/platformLaunch'
import { getSupabaseClient, isSupabaseConfigured } from '../lib/supabase'

const register = 'https://sygilant.us/fire-watch'

// Never take a destination or report identifier from the URL. Sygilant still
// checks the employee's current access when it opens the protected register.
export function FireWatchHandoff() {
  const [failed, setFailed] = useState(false)
  const attempt = useRef<Promise<void> | null>(null)
  useEffect(() => {
    let active = true
    const timeout = window.setTimeout(() => { active = false; setFailed(true) }, 15000)
    const stop = () => { active = false; window.clearTimeout(timeout) }
    const start = async () => {
      if (!isSupabaseConfigured || !isOfficialSygShiftOrigin()) throw new Error('Unavailable')
      const { data, error } = await getSupabaseClient().auth.getSession()
      if (!active) return
      if (error) throw error
      if (!data.session) {
        window.location.replace(register)
        return
      }
      const employee = await getSessionContext()
      if (!active) return
      if (!canAccessRoute('/open/fire-watch', employee)) throw new Error('Unavailable')
      const launch = await launchSygilantPlatform('/fire-watch')
      if (active) submitSygilantPlatformLaunch(launch)
    }
    // Defer until the mount is committed, so strict-mode remounts never issue twice.
    void Promise.resolve().then(() => {
      if (!active || attempt.current) return
      attempt.current = start().catch(() => {
        if (active) setFailed(true)
        stop()
      })
    })
    return stop
  }, [])
  return <main className="page">
    <h1>Fire Watch</h1>
    {failed ? <div className="inline-alert" role="alert">
      We couldn’t open Fire Watch through your current session.{' '}
      Clock in to the assigned shift first if Fire Watch says the duty changed, then try again.{' '}
      <a href={register}>Continue in Sygilant</a> or <a href="/">return to SygShift</a>.
    </div> : <p role="status">Opening Fire Watch in Sygilant…</p>}
  </main>
}
