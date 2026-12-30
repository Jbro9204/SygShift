import { useEffect, useMemo, useState } from 'react'
import type { FormEvent } from 'react'
import { Navigate, useLocation, useNavigate } from 'react-router-dom'
import { ArrowLeft, Eye, EyeOff, KeyRound, LockKeyhole, MailCheck, ShieldCheck } from 'lucide-react'
import { BuildLabel } from '../components/BuildLabel'
import {
  getSessionContext,
  isTransientSessionContextError,
  requestPasswordReset,
  requestUsernameReminder,
  signInWithUsername,
  signOut,
} from '../data/auth'
import { getSupabaseClient, isSupabaseConfigured } from '../lib/supabase'
import { beginLoginSound, cancelLoginSound } from '../lib/notificationSounds'
import { browserSignedOut, signOutStamp, watchBrowserSignOut } from '../lib/browserSignOut'
import { clearWorkspaceEntry, finishWorkspaceEntry } from '../lib/workspaceEntry'

type LoginLocationState = {
  from?: {
    pathname?: string
    search?: string
    hash?: string
  }
  message?: string
}

function signedInDestination(localReturn: string | null) {
  // Cross-origin sign-in cannot preserve router state. Only restore a known
  // workspace after authentication; a newer local navigation takes priority.
  const pending = finishWorkspaceEntry('/')
  return localReturn ?? pending
}

export function LoginPage() {
  const navigate = useNavigate()
  const location = useLocation()
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [loading, setLoading] = useState(false)
  const [checkingSession, setCheckingSession] = useState(isSupabaseConfigured)
  const [signedInPath, setSignedInPath] = useState<string | null>(null)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)
  const [sessionCheckVersion, setSessionCheckVersion] = useState(0)
  const [sessionRetryAvailable, setSessionRetryAvailable] = useState(false)
  const [showPassword, setShowPassword] = useState(false)
  const [recoveryMode, setRecoveryMode] = useState<'password' | 'username' | null>(null)
  const [recoveryEmail, setRecoveryEmail] = useState('')
  const [recoveryMessage, setRecoveryMessage] = useState<string | null>(null)

  const returnPath = useMemo(() => {
    const state = location.state as LoginLocationState | null
    if (!state) return null
    const from = state?.from
    return `${from?.pathname ?? '/'}${from?.search ?? ''}${from?.hash ?? ''}`
  }, [location.state])
  const completionMessage = (location.state as LoginLocationState | null)?.message ?? null

  useEffect(() => {
    let active = true
    const stamp = signOutStamp()
    const unsubscribe = watchBrowserSignOut(() => {
      setSignedInPath(null)
      setSessionRetryAvailable(false)
      setCheckingSession(false)
    })

    async function checkSession() {
      if (!isSupabaseConfigured || browserSignedOut()) {
        clearWorkspaceEntry()
        setCheckingSession(false)
        return
      }

      const { data } = await getSupabaseClient().auth.getSession()
      if (!active || stamp !== signOutStamp()) return

      if (!data.session) {
        setSessionRetryAvailable(false)
        setCheckingSession(false)
        return
      }

      try {
        await getSessionContext()
        if (active && stamp === signOutStamp()) {
          setSessionRetryAvailable(false)
          setSignedInPath(signedInDestination(returnPath))
        }
      } catch (error) {
        if (!active || stamp !== signOutStamp()) return
        if (isTransientSessionContextError(error)) {
          if (active) {
            setErrorMessage('SygShift could not verify your secure session yet. Your sign-in was kept; retry the check when the connection recovers.')
            setSessionRetryAvailable(true)
          }
          return
        }
        await signOut().catch(() => {
          if (active) setErrorMessage('Signed out on this browser. Server sign-out could not be confirmed.')
        })
      } finally {
        if (active) setCheckingSession(false)
      }
    }

    void checkSession()

    return () => {
      active = false
      unsubscribe()
    }
  }, [returnPath, sessionCheckVersion])

  function retrySessionCheck() {
    setErrorMessage(null)
    setSessionRetryAvailable(false)
    setCheckingSession(true)
    setSessionCheckVersion((current) => current + 1)
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    beginLoginSound(username)
    setErrorMessage(null)
    setLoading(true)

    try {
      await signInWithUsername(username, password)
      navigate(signedInDestination(returnPath), { replace: true })
    } catch (error) {
      cancelLoginSound()
      setErrorMessage(error instanceof Error ? error.message : 'The sign-in request failed.')
    } finally {
      setLoading(false)
    }
  }

  async function handlePasswordReset(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setErrorMessage(null)
    setRecoveryMessage(null)
    setLoading(true)

    try {
      setRecoveryMessage(await requestPasswordReset(username))
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : 'Password recovery is temporarily unavailable.')
    } finally {
      setLoading(false)
    }
  }

  async function handleUsernameReminder(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setErrorMessage(null)
    setRecoveryMessage(null)
    setLoading(true)

    try {
      setRecoveryMessage(await requestUsernameReminder(recoveryEmail))
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : 'Username recovery is temporarily unavailable.')
    } finally {
      setLoading(false)
    }
  }

  function openPasswordRecovery() {
    setErrorMessage(null)
    setRecoveryMessage(null)
    setRecoveryMode('password')
  }

  function openUsernameRecovery() {
    setErrorMessage(null)
    setRecoveryMessage(null)
    setRecoveryEmail('')
    setRecoveryMode('username')
  }

  function closePasswordRecovery() {
    setErrorMessage(null)
    setRecoveryMessage(null)
    setRecoveryMode(null)
  }

  if (signedInPath) {
    return <Navigate to={signedInPath} replace />
  }

  return (
    <main className="login-page">
      <section className="login-card" aria-labelledby="login-title">
        <div className="login-card__brand">
          <img src="/brand/sygshift-logo.png" alt="SygShift" width={1448} height={1086} />
          <span>Secure workforce access</span>
        </div>

        <div className="login-card__heading">
          <p className="eyebrow">SygShift</p>
          <h1 id="login-title">Sign in to your schedule workspace.</h1>
          <p>
            Use the username assigned in the employee directory. Administrators and supervisors
            can verify with a security key or an authenticator code before protected tools open.
          </p>
        </div>

        {!isSupabaseConfigured ? (
          <div className="auth-notice auth-notice--warning" role="status">
            <ShieldCheck aria-hidden="true" size={22} />
            <div>
              <strong>Supabase is not configured on this workstation yet.</strong>
              <span>Add the browser-safe Supabase URL and publishable key to activate login.</span>
            </div>
          </div>
        ) : null}

        <form className="login-form" onSubmit={recoveryMode === 'password' ? handlePasswordReset : recoveryMode === 'username' ? handleUsernameReminder : handleSubmit}>
          {recoveryMode === 'password' ? (
            <div className="login-recovery__intro">
              <p className="eyebrow">Password recovery</p>
              <h2>Reset your password</h2>
              <p>
                Enter your SygShift username. If the account is active, we’ll send a secure,
                single-use reset link to the approved personal email on file.
              </p>
            </div>
          ) : null}

          {recoveryMode === 'username' ? (
            <div className="login-recovery__intro">
              <p className="eyebrow">Username recovery</p>
              <h2>Find your username</h2>
              <p>
                Enter the approved email on your employee record. If it matches an active account,
                we’ll send the username without changing your password or security settings.
              </p>
            </div>
          ) : null}

          {completionMessage && !recoveryMode ? (
            <div className="auth-notice auth-notice--success" role="status">
              <MailCheck aria-hidden="true" size={21} />
              <span>{completionMessage}</span>
            </div>
          ) : null}

          {recoveryMode === 'username' ? (
            <label className="field-label">
              <span>Email on your employee record</span>
              <input
                autoCapitalize="none"
                autoComplete="email"
                disabled={!isSupabaseConfigured || checkingSession || loading || sessionRetryAvailable}
                inputMode="email"
                maxLength={254}
                onChange={(event) => setRecoveryEmail(event.target.value)}
                placeholder="you@example.com"
                required
                type="email"
                value={recoveryEmail}
              />
            </label>
          ) : (
            <label className="field-label">
              <span>Username</span>
              <input
                autoCapitalize="none"
                autoComplete="username"
                disabled={!isSupabaseConfigured || checkingSession || loading || sessionRetryAvailable}
                inputMode="text"
                onChange={(event) => setUsername(event.target.value)}
                placeholder="Username"
                required
                type="text"
                value={username}
              />
            </label>
          )}

          {!recoveryMode ? (
            <div className="field-label">
              <label htmlFor="login-password">Password</label>
              <span className="password-input">
                <input
                  autoComplete="current-password"
                  disabled={!isSupabaseConfigured || checkingSession || loading || sessionRetryAvailable}
                  id="login-password"
                  onChange={(event) => setPassword(event.target.value)}
                  required
                  type={showPassword ? 'text' : 'password'}
                  value={password}
                />
                <button
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  className="password-input__toggle"
                  onClick={() => setShowPassword((current) => !current)}
                  type="button"
                >
                  {showPassword ? <EyeOff aria-hidden="true" size={19} /> : <Eye aria-hidden="true" size={19} />}
                </button>
              </span>
              <button className="login-recovery__link" onClick={openPasswordRecovery} type="button">
                Forgot password?
              </button>
              <button className="login-recovery__link" onClick={openUsernameRecovery} type="button">
                Forgot username?
              </button>
            </div>
          ) : null}

          {errorMessage ? (
            <div className="auth-notice auth-notice--error" role="alert">
              <LockKeyhole aria-hidden="true" size={21} />
              <div>
                <span>{errorMessage}</span>
                {sessionRetryAvailable ? (
                  <button className="login-recovery__link" onClick={retrySessionCheck} type="button">
                    Retry secure session check
                  </button>
                ) : null}
              </div>
            </div>
          ) : null}

          {recoveryMessage ? (
            <div className="auth-notice auth-notice--success" role="status">
              <MailCheck aria-hidden="true" size={21} />
              <span>{recoveryMessage}</span>
            </div>
          ) : null}

          <button
            className="primary-action login-submit"
            disabled={!isSupabaseConfigured || checkingSession || loading || sessionRetryAvailable}
            type="submit"
          >
            {recoveryMode ? <MailCheck aria-hidden="true" size={20} /> : <KeyRound aria-hidden="true" size={20} />}
            {loading
              ? (recoveryMode === 'password' ? 'Sending secure link…' : recoveryMode === 'username' ? 'Sending reminder…' : 'Checking access…')
              : (recoveryMode === 'password' ? 'Send reset link' : recoveryMode === 'username' ? 'Send username reminder' : 'Sign in')}
          </button>

          {recoveryMode ? (
            <>
              <button className="login-recovery__back" onClick={closePasswordRecovery} type="button">
                <ArrowLeft aria-hidden="true" size={18} />
                Back to sign in
              </button>
              <p className="login-recovery__help">
                If no email arrives, ask an administrator to confirm the personal email on your employee record.
              </p>
            </>
          ) : null}
        </form>
        <BuildLabel />
      </section>
    </main>
  )
}
