import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { browserSignedOut } from '../lib/browserSignOut'
import {
  AUTH_EMAIL_DOMAIN,
  authSessionIdFromAccessToken,
  getSessionContext,
  getSessionContextWithSignal,
  isExplicitSessionContextRevocationError,
  isSessionContextAccessDenied,
  isTransientSessionContextError,
  isValidUsername,
  normalizeUsername,
  recordCompletedSignIn,
  recordCompletedSignInWithRetry,
  signInWithUsername,
  signOut,
  usernameToAuthEmail,
  validatePassword,
  verifyPasswordRecoveryToken,
} from './auth'
import {
  clearTrustedDeviceToken,
  getTrustedDeviceToken,
  setTrustedDeviceToken,
} from '../lib/trustedDeviceToken'

const supabaseMock = vi.hoisted(() => ({
  deactivateSharedIdentitySupabaseSession: vi.fn(),
  client: {
    auth: {
      signInWithPassword: vi.fn(),
      signOut: vi.fn(),
      verifyOtp: vi.fn(),
    },
    rpc: vi.fn(),
  },
}))

vi.mock('../lib/supabase', () => ({
  deactivateSharedIdentitySupabaseSession: supabaseMock.deactivateSharedIdentitySupabaseSession,
  getSupabaseClient: () => supabaseMock.client,
}))

describe('auth helpers', () => {
  it('normalizes directory usernames before creating Supabase auth identifiers', () => {
    expect(normalizeUsername(' JBrown ')).toBe('jbrown')
    expect(usernameToAuthEmail(' JBrown ')).toBe(`jbrown@${AUTH_EMAIL_DOMAIN}`)
  })

  it('rejects malformed usernames', () => {
    expect(isValidUsername('jbrown')).toBe(true)
    expect(isValidUsername('1brown')).toBe(false)
    expect(isValidUsername('j.brown')).toBe(false)
    expect(() => usernameToAuthEmail('j brown')).toThrow('valid SygShift username')
  })

  it('requires permanent passwords to be strong and account-specific', () => {
    expect(validatePassword('short', 'jbrown').valid).toBe(false)
    expect(validatePassword('JBrown-Schedule-2026!', 'jbrown').valid).toBe(false)
    expect(validatePassword('Copper!River!4729', 'jbrown').valid).toBe(true)
  })
})

describe('signOut', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    localStorage.removeItem('sygshift:browser-sign-out:v1')
  })

  it('blocks browser restoration on server failure, but permits a subsequent successful manual login', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(null, { status: 503 })))
    supabaseMock.client.auth.signOut.mockResolvedValueOnce({ error: null })
    await expect(signOut()).rejects.toThrow('could not be confirmed')
    expect(supabaseMock.client.auth.signOut).toHaveBeenCalled()
    expect(browserSignedOut()).toBe(true)
    supabaseMock.client.auth.signInWithPassword.mockResolvedValueOnce({ error: true })
    await expect(signInWithUsername('mctester', 'test-input')).rejects.toThrow()
    expect(browserSignedOut()).toBe(true)
    supabaseMock.client.auth.signInWithPassword.mockResolvedValueOnce({ error: null })
    await signInWithUsername('mctester', 'test-input')
    expect(browserSignedOut()).toBe(false)
  })

  it('keeps remembered-device trust available for the next login', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(null, { status: 204 })))
    supabaseMock.deactivateSharedIdentitySupabaseSession.mockClear()
    localStorage.setItem('sygshift:trusted-device-token:v1', 'remembered-device-token')
    sessionStorage.setItem('sygshift:view-date-selections:v1', JSON.stringify({ ownerId: 'employee-a', selections: {} }))
    supabaseMock.client.auth.signOut.mockResolvedValueOnce({ error: null })

    await signOut()

    expect(supabaseMock.deactivateSharedIdentitySupabaseSession).toHaveBeenCalledOnce()
    expect(localStorage.getItem('sygshift:trusted-device-token:v1')).toBe('remembered-device-token')
    expect(sessionStorage.getItem('sygshift:view-date-selections:v1')).toBeNull()
  })
})

describe('password recovery verification', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('establishes a recovery session from a valid one-time token hash', async () => {
    const tokenHash = 'a'.repeat(64)
    supabaseMock.client.auth.verifyOtp.mockResolvedValueOnce({
      data: { session: { access_token: 'recovery-session' } },
      error: null,
    })

    await verifyPasswordRecoveryToken(tokenHash)

    expect(supabaseMock.client.auth.verifyOtp).toHaveBeenCalledWith({
      token_hash: tokenHash,
      type: 'recovery',
    })
  })

  it('rejects malformed recovery tokens without calling Supabase', async () => {
    await expect(verifyPasswordRecoveryToken('not a token')).rejects.toThrow('invalid or has expired')
    expect(supabaseMock.client.auth.verifyOtp).not.toHaveBeenCalled()
  })
})

describe('session context verification', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('uses the authoritative test window without altering role verification or clock data', async () => {
    const timed = {
      accessGeneration: 3, active: true, authSessionActive: true, display_name: 'Test Officer',
      employee_id: 'a25a5f5f-45b6-4e43-87a6-79298ed9347f', emergencyAccessEnforced: true, emergencyAccessState: 'active',
      has_mfa: false, mfa_enrolled_at: null, mfa_required: false, must_change_password: false, password_changed_at: null,
      role: 'guard', username: 'testofficer', is_training: true, training_guard_eligible: true,
      training_access_until: '2026-12-28T05:00:00.123456+00:00', training_server_time: '2026-12-27T23:00:00+00:00',
    }
    const read = (data: unknown) => {
      supabaseMock.client.rpc.mockResolvedValueOnce({ data, error: null, status: 200 })
      return getSessionContext()
    }
    await expect(read(timed)).resolves.toMatchObject({
      trainingWindow: { until: timed.training_access_until, serverTime: timed.training_server_time },
      hasMfa: false, mfaRequired: false, role: 'guard',
    })
    await expect(read({ ...timed, mfa_required: true })).rejects.toThrow()
    await expect(read({ ...timed, training_access_until: '2027-01-03T23:00:00Z' })).resolves.toMatchObject({ role: 'guard' })
    await expect(read({ ...timed, training_access_until: '2027-01-03T23:00:00.001Z' })).rejects.toThrow()
    for (const is_training of [false, undefined]) {
      for (const remainingField of [
        { training_server_time: timed.training_server_time },
        { training_guard_eligible: true },
        { training_access_until: timed.training_access_until },
      ]) {
        await expect(read({ ...timed, is_training, training_guard_eligible: undefined,
          training_access_until: null, training_server_time: null, ...remainingField })).rejects.toThrow()
      }
    }
    for (const role of ['dispatcher', 'scheduler', 'recruiting_licensing', 'supervisor', 'admin']) {
      await expect(read({ ...timed, role })).rejects.toThrow()
      const staff = await read({ ...timed, role, is_training: false, training_guard_eligible: undefined,
        training_access_until: null, training_server_time: null, mfa_required: true })
      expect(staff).not.toHaveProperty('trainingWindow')
      expect(staff).toMatchObject({ role, mfaRequired: true, hasMfa: false })
    }
    for (const training_guard_eligible of [false, null, undefined, 1, 'true']) {
      await expect(read({ ...timed, training_guard_eligible })).rejects.toThrow()
    }
    await expect(read({ ...timed, training_access_until: timed.training_server_time })).rejects.toThrow()
    await expect(read({ ...timed, training_access_until: 'no end' })).rejects.toThrow()
    await expect(read({ ...timed, training_server_time: null })).rejects.toThrow()
  })

  it('distinguishes an authority denial from revocation, network failures and other service errors', async () => {
    for (const [status, code, denied] of [[403, '42501', true], [403, 'other', false], [503, '42501', false]]) {
      supabaseMock.client.rpc.mockResolvedValueOnce({ data: null, error: { code, message: 'Permission denied' }, status })
      const failure = await getSessionContext().catch((error: unknown) => error)
      expect(isSessionContextAccessDenied(failure)).toBe(denied)
      expect(isExplicitSessionContextRevocationError(failure)).toBe(false)
    }
  })

  it('classifies connection-pool and network failures as transient', async () => {
    supabaseMock.client.rpc.mockResolvedValueOnce({
      data: null,
      error: { code: 'PGRST003', details: 'Timed out acquiring connection from connection pool.', message: 'Database unavailable' },
      status: 503,
    })

    const poolFailure = await getSessionContext().catch((error: unknown) => error)
    expect(isTransientSessionContextError(poolFailure)).toBe(true)

    supabaseMock.client.rpc.mockRejectedValueOnce(new TypeError('Failed to fetch'))
    const networkFailure = await getSessionContext().catch((error: unknown) => error)
    expect(isTransientSessionContextError(networkFailure)).toBe(true)
  })

  it('passes the secure-access abort signal to the session-context RPC', async () => {
    const controller = new AbortController()
    const abortSignal = vi.fn().mockResolvedValueOnce({
      data: {
        accessGeneration: 4,
        active: true,
        authSessionActive: true,
        display_name: 'Jordan Brown',
        employee_id: 'a25a5f5f-45b6-4e43-87a6-79298ed9347f',
        emergencyAccessEnforced: true,
        emergencyAccessState: 'active',
        has_mfa: true,
        mfa_enrolled_at: '2026-01-01T00:00:00.000Z',
        mfa_required: true,
        must_change_password: false,
        password_changed_at: '2026-01-01T00:00:00.000Z',
        permissions: ['operations.view'],
        role: 'admin',
        time_zone: 'America/New_York',
        username: 'jbrown',
      },
      error: null,
      status: 200,
    })
    supabaseMock.client.rpc.mockReturnValueOnce({ abortSignal })

    await expect(getSessionContextWithSignal(controller.signal)).resolves.toMatchObject({
      employeeId: 'a25a5f5f-45b6-4e43-87a6-79298ed9347f',
      username: 'jbrown',
    })

    expect(supabaseMock.client.rpc).toHaveBeenCalledWith('get_session_context_emergency')
    expect(abortSignal).toHaveBeenCalledWith(controller.signal)
  })

  it('rejects a stale Auth session even when the legacy employee context is present', async () => {
    supabaseMock.client.rpc.mockResolvedValueOnce({
      data: {
        accessGeneration: 5,
        active: false,
        authSessionActive: false,
        display_name: 'Jordan Brown',
        employee_id: 'a25a5f5f-45b6-4e43-87a6-79298ed9347f',
        emergencyAccessEnforced: true,
        emergencyAccessState: 'suspended',
        has_mfa: true,
        mfa_enrolled_at: '2026-01-01T00:00:00.000Z',
        mfa_required: true,
        must_change_password: false,
        password_changed_at: '2026-01-01T00:00:00.000Z',
        permissions: ['operations.view'],
        role: 'admin',
        time_zone: 'America/New_York',
        username: 'jbrown',
      },
      error: null,
      status: 200,
    })

    const rejection = await getSessionContext().catch((error: unknown) => error)
    expect(isTransientSessionContextError(rejection)).toBe(false)
    expect(isExplicitSessionContextRevocationError(rejection)).toBe(true)
  })

  it('does not mistake a compatibility rejection for explicit suspension', async () => {
    supabaseMock.client.rpc.mockResolvedValueOnce({
      data: null,
      error: { code: '42501', details: null, message: 'permission denied' },
      status: 403,
    })

    const rejection = await getSessionContext().catch((error: unknown) => error)
    expect(isTransientSessionContextError(rejection)).toBe(false)
    expect(isExplicitSessionContextRevocationError(rejection)).toBe(false)
  })

  it('preserves an unfamiliar active context as a recoverable compatibility failure', async () => {
    supabaseMock.client.rpc.mockResolvedValueOnce({
      data: {
        active: true,
        authSessionActive: true,
        display_name: 'Jordan Brown',
        employee_id: 'a25a5f5f-45b6-4e43-87a6-79298ed9347f',
        emergencyAccessEnforced: true,
        emergencyAccessState: 'active',
        username: 'jbrown',
      },
      error: null,
      status: 200,
    })

    const rejection = await getSessionContext().catch((error: unknown) => error)
    expect(isTransientSessionContextError(rejection)).toBe(false)
    expect(isExplicitSessionContextRevocationError(rejection)).toBe(false)
  })

  it('recognizes an explicit suspended-access error even without a context payload', async () => {
    supabaseMock.client.rpc.mockResolvedValueOnce({
      data: null,
      error: { code: '42501', details: null, message: 'Emergency access suspended for this account.' },
      status: 403,
    })

    const rejection = await getSessionContext().catch((error: unknown) => error)
    expect(isExplicitSessionContextRevocationError(rejection)).toBe(true)
  })
})

describe('completed sign-in activity', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    supabaseMock.client.rpc.mockResolvedValue({ data: null, error: null })
  })

  it('records native, platform, and SygSphere sessions through separate guarded RPCs', async () => {
    await recordCompletedSignIn()
    await recordCompletedSignIn('platform')
    await recordCompletedSignIn('sygsphere')

    expect(supabaseMock.client.rpc).toHaveBeenNthCalledWith(1, 'record_completed_sign_in')
    expect(supabaseMock.client.rpc).toHaveBeenNthCalledWith(2, 'platform_record_completed_sign_in')
    expect(supabaseMock.client.rpc).toHaveBeenNthCalledWith(3, 'sygsphere_record_completed_sign_in')
  })

  it('does not silently accept a failed activity record', async () => {
    supabaseMock.client.rpc.mockResolvedValueOnce({
      data: null,
      error: { code: '42501', message: 'checkpoint incomplete' },
      status: 403,
    })

    await expect(recordCompletedSignIn()).rejects.toThrow('could not be recorded')
  })

  it('retries a temporary activity-recording failure without creating another sign-in', async () => {
    supabaseMock.client.rpc
      .mockResolvedValueOnce({ data: null, error: { code: 'PGRST202', message: 'schema cache refreshing' }, status: 404 })
      .mockResolvedValueOnce({ data: null, error: null, status: 200 })

    await recordCompletedSignInWithRetry('native', { retryDelaysMs: [0, 0] })

    expect(supabaseMock.client.rpc).toHaveBeenCalledTimes(2)
    expect(supabaseMock.client.rpc).toHaveBeenNthCalledWith(1, 'record_completed_sign_in')
    expect(supabaseMock.client.rpc).toHaveBeenNthCalledWith(2, 'record_completed_sign_in')
  })

  it('does not retry a rejected or incomplete security checkpoint', async () => {
    supabaseMock.client.rpc.mockResolvedValue({
      data: null,
      error: { code: '42501', message: 'required MFA incomplete' },
      status: 403,
    })

    await expect(recordCompletedSignInWithRetry('native', {
      maxAttempts: 4,
      retryDelaysMs: [0],
    })).rejects.toThrow('could not be recorded')

    expect(supabaseMock.client.rpc).toHaveBeenCalledOnce()
  })

  it('bounds persistent transient retries at the configured release backoff', async () => {
    vi.useFakeTimers()
    supabaseMock.client.rpc.mockResolvedValue({
      data: null,
      error: { code: 'PGRST202', message: 'schema cache refreshing' },
      status: 404,
    })

    try {
      const rejection = expect(recordCompletedSignInWithRetry()).rejects.toThrow('could not be recorded')
      await vi.runAllTimersAsync()
      await rejection
      expect(supabaseMock.client.rpc).toHaveBeenCalledTimes(5)
    } finally {
      vi.useRealTimers()
    }
  })

  it('extracts the auth session identity used to trigger one record per login session', () => {
    const sessionId = '7c21701a-56ed-4c64-8c47-c9dc516e4398'
    const payload = globalThis.btoa(JSON.stringify({ session_id: sessionId }))
      .replaceAll('+', '-')
      .replaceAll('/', '_')
      .replace(/=+$/, '')

    expect(authSessionIdFromAccessToken(`header.${payload}.signature`)).toBe(sessionId)
    expect(authSessionIdFromAccessToken('not-a-jwt')).toBeNull()
  })
})

describe('trusted device token storage', () => {
  it('keeps a secure cookie backup when remembering MFA on this browser', () => {
    clearTrustedDeviceToken()

    setTrustedDeviceToken('remembered-device-token')

    expect(getTrustedDeviceToken()).toBe('remembered-device-token')
    expect(document.cookie).toContain('sygshift_trusted_device=remembered-device-token')

    localStorage.removeItem('sygshift:trusted-device-token:v1')
    expect(getTrustedDeviceToken()).toBe('remembered-device-token')

    clearTrustedDeviceToken()
    expect(getTrustedDeviceToken()).toBeNull()
  })
})
