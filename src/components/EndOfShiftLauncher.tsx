import { useEffect, useRef, useState } from 'react'
import { ClipboardCheck, LoaderCircle } from 'lucide-react'
import { isOfficialSygShiftOrigin, launchSygilantPlatform, submitSygilantPlatformLaunch } from '../data/platformLaunch'

export function EndOfShiftLauncher() {
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  const active = useRef(false)
  // A changed account or checkpoint removes this control. Never submit its
  // pending handoff under the next employee's session.
  useEffect(() => () => { active.current = false }, [])

  async function open() {
    if (active.current) return
    if (!isOfficialSygShiftOrigin()) {
      setError('Open the official SygShift site to continue to End of Shift.')
      return
    }
    active.current = true
    setPending(true)
    setError('')
    try {
      const handoff = await launchSygilantPlatform('/dashboard')
      if (active.current) submitSygilantPlatformLaunch(handoff, 'end-of-shift')
    } catch {
      if (!active.current) return
      active.current = false
      setPending(false)
      setError('End of Shift could not open securely. Please try again.')
    }
  }

  const Icon = pending ? LoaderCircle : ClipboardCheck
  const label = pending ? 'Opening End of Shift…' : 'End of Shift'
  return <>
    <button className="navigation-link navigation-link--button" type="button" aria-label={label}
      title="End of Shift in Sygilant" disabled={pending} onClick={() => void open()}>
      <Icon aria-hidden="true" size={20} strokeWidth={1.8} />
      <span>{label}</span>
    </button>
    {error && <p className="platform-launcher__error" role="alert">{error}</p>}
  </>
}
