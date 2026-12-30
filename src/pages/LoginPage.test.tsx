import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { beginWorkspaceEntry, finishWorkspaceEntry } from '../lib/workspaceEntry'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { LoginPage } from './LoginPage'

const loginMocks = vi.hoisted(() => ({
  getSession: vi.fn(),
  getSessionContext: vi.fn(),
  signIn: vi.fn(),
  signOut: vi.fn(),
  transientError: new Error('connection pool timeout'),
}))

vi.mock('../data/auth', async () => {
  const actual = await vi.importActual<typeof import('../data/auth')>('../data/auth')
  return {
    ...actual,
    getSessionContext: loginMocks.getSessionContext,
    isTransientSessionContextError: vi.fn((error: unknown) => error === loginMocks.transientError),
    signOut: loginMocks.signOut,
    signInWithUsername: loginMocks.signIn,
  }
})

vi.mock('../lib/supabase', () => ({
  getSupabaseClient: () => ({ auth: { getSession: loginMocks.getSession } }),
  isSupabaseConfigured: true,
}))

describe('LoginPage', () => {
  it('identifies only the build loaded with the page, never URL-supplied values', async () => {
    const build = document.createElement('meta')
    build.name = 'sygshift-build'
    build.content = 'abcd1234ef56'
    document.head.append(build)
    try {
      const ui = <MemoryRouter initialEntries={['/login?build=998877665544']}><LoginPage /></MemoryRouter>
      const { unmount } = render(ui)
      expect(screen.getByText('SygShift build abcd1234ef56')).toBeVisible()
      expect(screen.queryByText(/998877665544/)).toBeNull()
      unmount()
      build.content = 'invalid'
      render(ui)
      expect(screen.queryByText(/SygShift build/)).toBeNull()
      await waitFor(() => expect(screen.getByLabelText('Username')).toBeEnabled())
    } finally {
      build.remove()
    }
  })

  it('does not auto-enter with a retained provider session after explicit sign-out', () => {
    localStorage.setItem('sygshift:browser-sign-out:v1', 'out:manual')
    try {
      loginMocks.getSession.mockResolvedValue({ data: { session: { access_token: 'stale' } } })
      render(<MemoryRouter><LoginPage /></MemoryRouter>)
      expect(screen.getByLabelText('Username')).toBeEnabled()
      expect(loginMocks.getSession).not.toHaveBeenCalled()
    } finally {
      localStorage.removeItem('sygshift:browser-sign-out:v1')
    }
  })

  beforeEach(() => {
    vi.clearAllMocks()
    sessionStorage.clear()
    loginMocks.signIn.mockResolvedValue(undefined)
    loginMocks.getSession.mockResolvedValue({ data: { session: null } })
    loginMocks.getSessionContext.mockResolvedValue({})
    loginMocks.signOut.mockResolvedValue(undefined)
  })

  it('restores Team once after a direct login fallback, not during a failed attempt', async () => {
    expect(beginWorkspaceEntry('/time/team')).toBe(true)
    loginMocks.signIn.mockRejectedValueOnce(new Error('Sign-in failed.'))
    render(<MemoryRouter initialEntries={['/login']}><Routes>
      <Route path="/login" element={<LoginPage />} />
      <Route path="/time/team" element={<p>Authorized team route</p>} />
    </Routes></MemoryRouter>)
    const submit = screen.getByRole('button', {name: 'Sign in'})
    await waitFor(() => expect(submit).toBeEnabled())
    fireEvent.change(screen.getByLabelText('Username'), {target: {value: 'McTester'}})
    fireEvent.change(screen.getByLabelText('Password'), {target: {value: 'test-only'}})
    fireEvent.click(submit)
    expect(await screen.findByText('Sign-in failed.')).toBeVisible()
    expect(screen.queryByText('Authorized team route')).toBeNull()
    fireEvent.click(submit)
    expect(await screen.findByText('Authorized team route')).toBeVisible()
    expect(finishWorkspaceEntry('/')).toBe('/')
  })

  it('uses a newer local path over a pending handoff after confirming the existing session', async () => {
    expect(beginWorkspaceEntry('/time/team')).toBe(true)
    loginMocks.getSession.mockResolvedValue({ data: { session: { access_token: 'active-session' } } })
    render(<MemoryRouter initialEntries={[{ pathname: '/login', state: { from: {pathname: '/actions'} } }]}><Routes>
      <Route path="/login" element={<LoginPage />} />
      <Route path="/actions" element={<p>Authorized actions route</p>} />
    </Routes></MemoryRouter>)
    expect(await screen.findByText('Authorized actions route')).toBeVisible()
    expect(loginMocks.getSessionContext).toHaveBeenCalledOnce()
    expect(finishWorkspaceEntry('/')).toBe('/')
  })

  it('reserves the natural logo ratio before the sign-in image loads', () => {
    render(<MemoryRouter><LoginPage /></MemoryRouter>)
    const logo = screen.getByRole('img', { name: 'SygShift' })
    expect(logo).toHaveAttribute('width', '1448')
    expect(logo).toHaveAttribute('height', '1086')
  })

  it('uses a generic username placeholder', () => {
    render(
      <MemoryRouter>
        <LoginPage />
      </MemoryRouter>,
    )

    expect(screen.getByLabelText('Username')).toHaveAttribute('placeholder', 'Username')
    expect(screen.getByLabelText('Username')).not.toHaveAttribute('placeholder', 'jbrown')
  })

  it('allows the login password to be shown and hidden', () => {
    render(
      <MemoryRouter>
        <LoginPage />
      </MemoryRouter>,
    )

    const password = screen.getByLabelText('Password')
    expect(password).toHaveAttribute('type', 'password')

    fireEvent.click(screen.getByRole('button', { name: 'Show password' }))
    expect(password).toHaveAttribute('type', 'text')

    fireEvent.click(screen.getByRole('button', { name: 'Hide password' }))
    expect(password).toHaveAttribute('type', 'password')
  })

  it('opens a username-based password recovery form and returns to sign in', () => {
    render(
      <MemoryRouter>
        <LoginPage />
      </MemoryRouter>,
    )

    fireEvent.click(screen.getByRole('button', { name: 'Forgot password?' }))

    expect(screen.getByRole('heading', { name: 'Reset your password' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Send reset link' })).toBeInTheDocument()
    expect(screen.queryByLabelText('Password')).not.toBeInTheDocument()
    expect(screen.getByText(/approved personal email on file/i)).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Back to sign in' }))
    expect(screen.getByLabelText('Password')).toBeInTheDocument()
  })

  it('opens an enumeration-safe username reminder form without asking for a username', () => {
    render(
      <MemoryRouter>
        <LoginPage />
      </MemoryRouter>,
    )

    fireEvent.click(screen.getByRole('button', { name: 'Forgot username?' }))

    expect(screen.getByRole('heading', { name: 'Find your username' })).toBeInTheDocument()
    expect(screen.getByLabelText('Email on your employee record')).toHaveAttribute('type', 'email')
    expect(screen.getByRole('button', { name: 'Send username reminder' })).toBeInTheDocument()
    expect(screen.queryByLabelText('Username')).not.toBeInTheDocument()
  })

  it('confirms a completed password reset without exposing recovery details', () => {
    render(
      <MemoryRouter initialEntries={[{
        pathname: '/login',
        state: { message: 'Password reset complete. Sign in with your new password.' },
      }]}>
        <LoginPage />
      </MemoryRouter>,
    )

    expect(screen.getByText('Password reset complete. Sign in with your new password.')).toBeInTheDocument()
  })

  it('keeps the authenticated session and offers retry when account verification is temporarily unavailable', async () => {
    loginMocks.getSession.mockResolvedValue({ data: { session: { access_token: 'active-session' } } })
    loginMocks.getSessionContext
      .mockRejectedValueOnce(loginMocks.transientError)
      .mockResolvedValueOnce({})

    render(
      <MemoryRouter>
        <LoginPage />
      </MemoryRouter>,
    )

    const retry = await screen.findByRole('button', { name: 'Retry secure session check' })
    expect(screen.getByText(/Your sign-in was kept/i)).toBeInTheDocument()
    expect(loginMocks.signOut).not.toHaveBeenCalled()

    fireEvent.click(retry)

    await waitFor(() => expect(loginMocks.getSessionContext).toHaveBeenCalledTimes(2))
    expect(loginMocks.signOut).not.toHaveBeenCalled()
  })
})
