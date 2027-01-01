// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type { ReactNode } from 'react'
import { Link, MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AnnouncementBanner } from '../data/announcements'
import type { RequiredActionCheckpointItem } from '../data/actionCenter'
import { MyTimePage } from '../time/MyTimePage'
import { TimeWorkspace } from '../time/TimeWorkspace'
import { AppShell } from './AppShell'
import { SygilantRelatedWork } from './SygilantRelatedWork'

const employeeId = 'a25a5f5f-45b6-4e43-87a6-79298ed9347f'
const accessToken = 'header.eyJleHAiOjQxMDI0NDQ4MDAsInNlc3Npb25faWQiOiI3YzIxNzAxYS01NmVkLTRjNjQtOGM0Ny1jOWRjNTE2ZTQzOTgifQ.signature'

type OperationalWorkspaceFixture = {
  serverTimestamp: string
  alerts: Array<{
    id: string
    alertType: string
    priority: 'normal' | 'high' | 'urgent'
    title: string
    summary: string
    employeeId: string | null
    shiftId: string | null
    directPath: string | null
    createdAt: string
    acknowledgedAt: string | null
    active?: boolean
    lifecycleStatus?: 'active_operations' | 'payroll_review' | 'resolved'
    liveUntil?: string | null
  }>
}

const shared = vi.hoisted(() => ({
  activeAccessToken: null as string | null,
  activationError: null as Error | null,
  activationFailureKind: 'transient' as 'invalid' | 'terminal' | 'transient',
  authGetSessionPromise: null as Promise<{
    data: { session: { access_token: string } | null }
    error?: Error | null
  }> | null,
  authSourceActive: true,
  authClientGeneration: 0,
  authListener: null as null | ((event: string, session: { access_token: string } | null) => void),
  authListeners: new Set<(event: string, session: { access_token: string } | null) => void>(),
  announcementBannerError: null as Error | null,
  announcementBanners: [] as AnnouncementBanner[],
  browserListener: null as ((action: 'cleared' | 'updated') => void) | null,
  emergencyRegistrationError: null as Error | null,
  emergencyRegistrationFailureKind: 'transient' as 'compatibility' | 'revoked' | 'transient',
  hydrateError: null as Error | null,
  hydrateTransient: true,
  hydrateResult: null as null | { accessToken: string; expiresAt: number; refreshToken: string; scope: 'platform' | 'sygsphere' },
  operationalWorkspace: { alerts: [], serverTimestamp: '2026-10-05T12:00:00.000Z' } as OperationalWorkspaceFixture,
  requiredActionBlocking: false,
  requiredActionError: null as Error | null,
  requiredActionItems: [] as RequiredActionCheckpointItem[],
  mustChangePassword: false,
  scope: null as null | 'platform' | 'sygsphere',
  sessionContextError: null as Error | null,
  trainingWindow: undefined as { until: string; serverTime: string } | undefined,
  testAccessDenied: false,
  sessionContextFailureKind: 'transient' as 'compatibility' | 'revoked' | 'transient',
  guardPermissions: null as string[] | null,
  loadShiftChoices: vi.fn(),
  loadPayrollPeriod: vi.fn(),
  sendCallOff: vi.fn(),
}))

const checkCompanyAccount = vi.hoisted(() => vi.fn(async (_account: string) => false))
const launchCompanyAccount = vi.hoisted(() => vi.fn(() => false))
vi.mock('../lib/workspaceView', async original => ({
  ...await original<typeof import('../lib/workspaceView')>(),
  workspaceMismatch: checkCompanyAccount, returnToVerifiedLaunch: launchCompanyAccount,
}))

vi.mock('../lib/sharedIdentitySession', () => ({
  clearSharedIdentityServerSession: vi.fn(async () => {
    shared.activeAccessToken = null
    shared.scope = null
  }),
  clearSharedIdentitySession: vi.fn(() => {
    shared.activeAccessToken = null
    shared.scope = null
  }),
  getSharedIdentitySessionScope: vi.fn(() => shared.scope),
  hydrateSharedIdentitySession: vi.fn(async () => {
    if (shared.hydrateError) throw shared.hydrateError
    if (shared.hydrateResult) shared.scope = shared.hydrateResult.scope
    return shared.hydrateResult
  }),
  isTransientSharedIdentitySessionRestoreError: vi.fn((error: unknown) => shared.hydrateTransient && error === shared.hydrateError),
  sharedIdentityRecoveryDelayMs: vi.fn(() => 5_000),
  sharedIdentityRefreshDelayMs: vi.fn(() => 60_000),
  sharedIdentitySessionRestoreRetryAfterMs: vi.fn(() => 2_000),
  shouldPreserveSharedIdentitySessionOnRestoreError: vi.fn((error: unknown) => error === shared.hydrateError),
}))

vi.mock('../lib/sharedIdentityBrowserSync', () => ({
  publishSharedIdentityBrowserEvent: vi.fn(),
  subscribeToSharedIdentityBrowserEvents: vi.fn((listener: (action: 'cleared' | 'updated') => void) => {
    shared.browserListener = listener
    return () => { shared.browserListener = null }
  }),
}))

vi.mock('../lib/supabase', () => {
  const createClient = () => ({
    auth: {
      getSession: vi.fn(async () => shared.authGetSessionPromise ?? {
        data: { session: shared.activeAccessToken ? { access_token: shared.activeAccessToken } : null },
        error: null,
      }),
      onAuthStateChange: vi.fn((listener: (event: string, session: { access_token: string } | null) => void) => {
        shared.authListeners.add(listener)
        shared.authListener = (event, session) => [...shared.authListeners].forEach((subscriber) => subscriber(event, session))
        return { data: { subscription: { unsubscribe: vi.fn(() => shared.authListeners.delete(listener)) } } }
      }),
    },
  })
  let generation = -1
  let client: ReturnType<typeof createClient>
  return {
  activateSharedIdentitySupabaseSession: vi.fn(async (token: string) => {
    if (shared.activationError) throw shared.activationError
    shared.activeAccessToken = token
  }),
  deactivateSharedIdentitySupabaseSession: vi.fn(() => {
    shared.activeAccessToken = null
  }),
  getSupabaseClient: vi.fn(() => {
    if (generation !== shared.authClientGeneration) {
      generation = shared.authClientGeneration
      client = createClient()
    }
    return client
  }),
  isConfirmedInvalidSharedIdentitySupabaseSessionError: vi.fn((error: unknown) => (
    error === shared.activationError && shared.activationFailureKind === 'invalid'
  )),
  isActiveSupabaseClient: vi.fn(() => shared.authSourceActive),
  isSupabaseConfigured: true,
  isTransientSharedIdentitySupabaseSessionError: vi.fn((error: unknown) => (
    error === shared.activationError && shared.activationFailureKind === 'transient'
  )),
  }
})

vi.mock('../data/auth', () => ({
  SESSION_CONTEXT_REFRESH_EVENT: 'sygshift:session-context-refresh',
  authSessionIdFromAccessToken: vi.fn(() => '7c21701a-56ed-4c64-8c47-c9dc516e4398'),
  getSessionContext: vi.fn(async () => {
    if (shared.sessionContextError) throw shared.sessionContextError
    return {
      accessGeneration: 1,
      displayName: 'Shared User',
      employeeId,
      hasMfa: false,
      mfaEnrolledAt: null,
      mfaRequired: shared.guardPermissions === null,
      mustChangePassword: shared.mustChangePassword,
      passwordChangedAt: null,
      permissions: shared.guardPermissions ?? ['actions.self.view', 'apps.sygilant.access', 'operations.view', 'time.view'],
      role: 'guard',
      timeZone: 'America/Denver',
      username: 'shareduser',
    }
  }),
  getSessionContextWithSignal: vi.fn(async () => {
    if (shared.sessionContextError) throw shared.sessionContextError
    return {
      accessGeneration: 1,
      trainingWindow: shared.trainingWindow,
      displayName: 'Shared User',
      employeeId,
      hasMfa: false,
      mfaEnrolledAt: null,
      mfaRequired: shared.guardPermissions === null,
      mustChangePassword: shared.mustChangePassword,
      passwordChangedAt: null,
      permissions: shared.guardPermissions ?? ['actions.self.view', 'apps.sygilant.access', 'operations.view', 'time.view'],
      role: 'guard',
      timeZone: 'America/Denver',
      username: 'shareduser',
    }
  }),
  isExplicitSessionContextRevocationError: vi.fn((error: unknown) => (
    error === shared.sessionContextError && shared.sessionContextFailureKind === 'revoked'
  )),
  isSessionContextAccessDenied: vi.fn((error: unknown) => error === shared.sessionContextError && shared.testAccessDenied),
  isTransientSessionContextError: vi.fn((error: unknown) => (
    error === shared.sessionContextError && shared.sessionContextFailureKind === 'transient'
  )),
  notifySessionContextChanged: vi.fn(),
  recordCompletedSignInWithRetry: vi.fn(async () => undefined),
  signOut: vi.fn(async () => undefined),
}))

vi.mock('../data/emergencyAccessSession', () => ({
  isExplicitEmergencyPlatformSessionRevocationError: vi.fn((error: unknown) => (
    error === shared.emergencyRegistrationError && shared.emergencyRegistrationFailureKind === 'revoked'
  )),
  isTransientEmergencyPlatformSessionError: vi.fn((error: unknown) => (
    error === shared.emergencyRegistrationError && shared.emergencyRegistrationFailureKind === 'transient'
  )),
  registerEmergencyPlatformSession: vi.fn(async () => {
    if (shared.emergencyRegistrationError) throw shared.emergencyRegistrationError
    return {
      accessGeneration: 1,
      application: 'sygshift',
      expiresAt: '2026-10-29T23:00:00.000Z',
      id: 'f7658ad9-c43a-45b7-973f-f531649d0f29',
      registered: true,
    }
  }),
}))

vi.mock('../data/announcements', async (loadOriginal) => ({
  ...await loadOriginal<typeof import('../data/announcements')>(),
  getActiveAnnouncementBanners: vi.fn(async () => {
    if (shared.announcementBannerError) throw shared.announcementBannerError
    return shared.announcementBanners
  }),
}))
vi.mock('../data/timeOperations', async (loadOriginal) => ({
  ...await loadOriginal<typeof import('../data/timeOperations')>(),
  getTimekeepingOperationsWorkspace: vi.fn(async () => shared.operationalWorkspace),
}))
vi.mock('../data/timekeeping', async (loadOriginal) => ({
  ...await loadOriginal<typeof import('../data/timekeeping')>(),
  getTimekeepingDashboard: shared.loadShiftChoices,
  getPayrollPeriodContext: shared.loadPayrollPeriod,
  reportAttendanceIssue: shared.sendCallOff,
}))
vi.mock('../data/actionCenter', () => ({
  getRequiredActionCheckpoint: vi.fn(async () => {
    if (shared.requiredActionError) throw shared.requiredActionError
    return {
      blocking: shared.requiredActionBlocking,
      items: shared.requiredActionItems,
      rollout: { enabled: true, enrolled: shared.requiredActionBlocking, mode: 'canary' },
      serverTimestamp: '2026-09-11T12:00:00Z',
      summary: { announcements: 0, critical: 0, documents: 0, hrTasks: 0, overdue: 0, schedules: 0, signatures: 0, training: 0 },
      total: shared.requiredActionItems.length,
      urgentAccess: [],
    }
  }),
}))
vi.mock('../data/maintenance', () => ({
  getMaintenanceStatus: vi.fn(async () => ({ serverTime: '2026-10-27T14:00:00Z', active: [], recentlyCompleted: [], upcoming: [] })),
  maintenanceFeatureForPath: vi.fn(() => null),
}))
vi.mock('../data/systemStatus', () => ({
  deriveSystemServiceStatus: vi.fn(() => ({ label: 'Operational', tone: 'operational' })),
  getSystemReadiness: vi.fn(async () => ({ checks: [] })),
}))
vi.mock('../data/myAccount', () => ({
  getMyAccount: vi.fn(async () => { throw new Error('Optional account summary unavailable') }),
  getMyAccountPhoto: vi.fn(),
}))
vi.mock('../data/pushNotifications', () => ({ clearPushSession: vi.fn(async () => undefined) }))
vi.mock('../lib/payrollReminder', () => ({ shouldShowPayrollExportReminder: vi.fn(() => false) }))
vi.mock('../lib/time', async (loadOriginal) => ({
  ...await loadOriginal<typeof import('../lib/time')>(),
  lastCompletedPayrollWeek: vi.fn(() => ({ fromLabel: '09/01/2026', throughLabel: '09/07/2026' })),
}))
vi.mock('../lib/theme', () => ({
  applyTheme: vi.fn(),
  getCurrentTheme: vi.fn(() => 'light'),
}))
vi.mock('./MaintenanceNotice', () => ({
  MaintenanceNotice: () => null,
  MaintenanceUnavailablePanel: () => <div>Maintenance unavailable</div>,
}))
vi.mock('./SystemStatusIndicator', () => ({ SystemStatusIndicator: () => null }))
vi.mock('./SupportHelpButton', () => ({ SupportHelpButton: () => null }))
vi.mock('./SygSphereLauncher', () => ({ SygSphereLauncher: () => null, SygSphereMobileLauncher: () => null }))
vi.mock('./SygilantLauncher', () => ({ SygilantLauncher: () => null }))
vi.mock('./SygTasksLauncher', () => ({ SygTasksLauncher: () => null }))
vi.mock('./SygTasksAlarmHost', () => ({ SygTasksAlarmHost: () => null }))
vi.mock('./OperationalTimeHeader', () => ({ OperationalTimeHeader: ({ accountControls }: { accountControls: ReactNode }) => <header>{accountControls}</header> }))
vi.mock('./HeaderNotificationButton', () => ({ HeaderNotificationButton: () => null }))
vi.mock('./LiveNotifications', () => ({ LiveNotifications: () => null }))

beforeEach(() => {
  checkCompanyAccount.mockResolvedValue(false)
  shared.mustChangePassword = false
  shared.activeAccessToken = null
  shared.activationError = null
  shared.activationFailureKind = 'transient'
  shared.authGetSessionPromise = null
  shared.authListener = null
  shared.authListeners.clear()
  shared.authClientGeneration += 1
  shared.authSourceActive = true
  shared.announcementBannerError = null
  shared.announcementBanners = []
  shared.browserListener = null
  shared.emergencyRegistrationError = null
  shared.emergencyRegistrationFailureKind = 'transient'
  shared.hydrateError = null
  shared.hydrateTransient = true
  shared.hydrateResult = null
  shared.operationalWorkspace = { alerts: [], serverTimestamp: '2026-10-05T12:00:00.000Z' }
  shared.requiredActionBlocking = false
  shared.requiredActionError = null
  shared.requiredActionItems = []
  shared.guardPermissions = null
  shared.loadShiftChoices.mockReset()
  shared.loadPayrollPeriod.mockReset()
  shared.sendCallOff.mockReset()
  shared.scope = null
  shared.sessionContextError = null
  shared.trainingWindow = undefined
  shared.testAccessDenied = false
  shared.sessionContextFailureKind = 'transient'
  localStorage.clear()
  sessionStorage.clear()
  Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'visible' })
  window.scrollTo = vi.fn()
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.clearAllMocks()
  vi.unstubAllGlobals()
})

function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((done) => { resolve = done })
  return { promise, resolve }
}

function nativeSession(userId = employeeId, sessionId = '7c21701a-56ed-4c64-8c47-c9dc516e4398') {
  const claims = btoa(JSON.stringify({ sub: userId, session_id: sessionId }))
  return { access_token: `header.${claims}.signature`, user: { id: userId } }
}

function prepareNativeSession() {
  const session = nativeSession()
  shared.guardPermissions = ['actions.self.view', 'time.view']
  shared.authGetSessionPromise = Promise.resolve({ data: { session } })
  return session
}

describe('time-limited test access', () => {
  const start = '2026-12-27T21:00:00Z'
  async function tick(ms: number) {
    await act(async () => { await vi.advanceTimersByTimeAsync(ms) })
  }
  async function open(until?: string, sharedSession = false) {
    vi.useFakeTimers()
    // Deliberately set the device clock three days ahead of the authority.
    vi.setSystemTime(new Date('2026-12-30T21:00:00Z'))
    if (sharedSession) prepareSharedSession('platform')
    else prepareNativeSession()
    if (until) shared.trainingWindow = { until, serverTime: start }
    const view = renderShell('/')
    await tick(0)
    await tick(100)
    expect(screen.getByText('Platform home')).toBeInTheDocument()
    return view
  }

  it('does not poll or label ordinary employee sessions', async () => {
    const auth = await import('../data/auth')
    await open()
    vi.mocked(auth.getSessionContextWithSignal).mockClear()
    await tick(32_000)
    expect(auth.getSessionContextWithSignal).not.toHaveBeenCalled()
    expect(screen.queryByText(/Test account · Access ends/)).toBeNull()
  })

  it.each([false, true])('closes an active test workspace on authority denial without a global sign-out (shared: %s)', async sharedSession => {
    const { queryClient } = await open('2026-12-27T23:00:00Z', sharedSession)
    expect(screen.getByText(/Test account · Access ends 12\/27\/2026.*4:00 PM.*MST/)).toBeVisible()
    shared.sessionContextError = new Error('Permission denied')
    shared.testAccessDenied = true
    await tick(15_000)
    expect(screen.queryByText('Platform home')).toBeNull()
    expect(queryClient.getQueryData(['session-context'])).toBeUndefined()
    expect((await import('../data/auth')).signOut).not.toHaveBeenCalled()
    expect(screen.getByText('Native login')).toBeVisible()
  })

  it('closes at the exact server-relative cutoff even while the next verification is stalled', async () => {
    const { queryClient } = await open('2026-12-27T21:00:04Z')
    shared.authGetSessionPromise = new Promise(() => undefined)
    await tick(3899)
    expect(screen.getByText('Platform home')).toBeVisible()
    await tick(1)
    expect(screen.queryByText('Platform home')).toBeNull()
    expect(screen.getByText('Checking secure access…')).toBeVisible()
    expect(queryClient.getQueryData(['session-context'])).toBeUndefined()
  })

  it('refreshes an extended window without expiring the session at the original end', async () => {
    await open('2026-12-27T21:00:18Z')
    shared.trainingWindow = { until: '2026-12-28T00:00:00Z', serverTime: '2026-12-27T21:00:15Z' }
    await tick(18_000)
    expect(screen.getByText('Platform home')).toBeVisible()
    expect(screen.getByText(/Test account · Access ends 12\/27\/2026.*5:00 PM.*MST/)).toBeVisible()
  })

  it('cannot close a replacement session with a retired test deadline', async () => {
    await open('2026-12-27T21:00:05Z')
    const next = nativeSession(employeeId, '7c21701a-56ed-4c64-8c47-c9dc516e4399')
    shared.authGetSessionPromise = Promise.resolve({ data: { session: next } })
    shared.trainingWindow = undefined
    await act(async () => { shared.authListener?.('SIGNED_IN', next) })
    await tick(100)
    const auth = await import('../data/auth')
    vi.mocked(auth.getSessionContextWithSignal).mockClear()
    await tick(16_000)
    expect(screen.getByText('Platform home')).toBeVisible()
    expect(screen.queryByText(/Test account · Access ends/)).toBeNull()
    expect(auth.signOut).not.toHaveBeenCalled()
    expect(auth.getSessionContextWithSignal).not.toHaveBeenCalled()
  })
})

describe('AppShell native session continuity', () => {
  it('checks the saved employee before rendering a different workspace and offers a verified launch', async () => {
    const session = prepareNativeSession()
    checkCompanyAccount.mockResolvedValue(true)
    const { queryClient } = renderShell('/')
    expect(await screen.findByRole('link', { name: 'Continue through Sygilant' })).toHaveAttribute('href', 'https://sygilant.us/apps/sygshift')
    expect(checkCompanyAccount).toHaveBeenCalledWith(session.user.id)
    expect(launchCompanyAccount).toHaveBeenCalled()
    expect(screen.getByRole('button', { name: 'Sign out of both systems' })).toBeEnabled()
    expect(screen.queryByText('Platform home')).not.toBeInTheDocument()
    expect(queryClient.getQueryData(['session-context'])).toBeUndefined()
  })

  it('drops an old workspace on page restore after a sign-out and new login in another tab', async () => {
    prepareNativeSession()
    const { queryClient } = renderShell('/')
    expect(await screen.findByText('Platform home')).toBeInTheDocument()
    localStorage.setItem('sygshift:browser-sign-out:v1', 'in:peer')
    act(() => { window.dispatchEvent(new Event('pageshow')) })
    expect(await screen.findByText('Native login')).toBeInTheDocument()
    expect(queryClient.getQueryData(['session-context'])).toBeUndefined()
    expect(localStorage.getItem('sygshift:browser-sign-out:v1')).toBe('in:peer')
  })

  it('one peer sign-out closes the native workspace and ignores delayed sign-in and shared events', async () => {
    const session = prepareNativeSession()
    const { queryClient } = renderShell('/')
    expect(await screen.findByText('Platform home')).toBeInTheDocument()
    const replay = shared.authListener
    const sharedUpdate = shared.browserListener
    localStorage.setItem('sygshift:browser-sign-out:v1', 'out:peer')
    act(() => { window.dispatchEvent(new StorageEvent('storage', { key: 'sygshift:browser-sign-out:v1' })) })
    expect(await screen.findByText('Native login')).toBeInTheDocument()
    act(() => { replay?.('SIGNED_IN', session); sharedUpdate?.('updated') })
    expect(screen.queryByText('Platform home')).not.toBeInTheDocument()
    expect(queryClient.getQueryData(['session-context'])).toBeUndefined()
  })

  it('retains an unsaved field and session data during repeated SIGNED_IN events while rechecking access and mandatory actions', async () => {
    const session = prepareNativeSession()
    const { getSessionContextWithSignal } = await import('../data/auth')
    const { registerEmergencyPlatformSession } = await import('../data/emergencyAccessSession')
    const { getRequiredActionCheckpoint } = await import('../data/actionCenter')
    const { queryClient } = renderShell('/support')
    const input = await screen.findByLabelText('Unsaved note')
    fireEvent.change(input, { target: { value: 'Keep this note' } })
    const key = ['support', 'private-ticket']
    queryClient.setQueryData(key, { draft: 'in progress' })
    const context = queryClient.getQueryData<Awaited<ReturnType<typeof getSessionContextWithSignal>>>(['session-context'])!
    for (let i = 0; i < 3; i++) {
      const check = deferred<typeof context>()
      vi.mocked(getSessionContextWithSignal).mockReturnValueOnce(check.promise)
      act(() => shared.authListener?.('SIGNED_IN', session))
      await waitFor(() => expect(getSessionContextWithSignal).toHaveBeenCalledTimes(i + 2))
      act(() => shared.authListener?.('SIGNED_IN', session))
      expect(screen.queryByText('Checking secure access…')).not.toBeInTheDocument()
      expect(screen.getByLabelText('Unsaved note')).toBe(input)
      expect(queryClient.getQueryData(key)).toEqual({ draft: 'in progress' })
      await act(async () => { check.resolve({ ...context }) })
      await waitFor(() => expect(getRequiredActionCheckpoint).toHaveBeenCalledTimes(i + 2))
      expect(registerEmergencyPlatformSession).toHaveBeenCalledTimes(i + 2)
      expect(screen.getByLabelText('Unsaved note')).toBe(input)
      expect(input).toHaveValue('Keep this note')
      expect(queryClient.getQueryData(key)).toEqual({ draft: 'in progress' })
    }
    shared.requiredActionBlocking = true
    act(() => shared.authListener?.('SIGNED_IN', session))
    expect(await screen.findByText('Action Center workspace')).toBeVisible()
    expect(screen.queryByLabelText('Unsaved note')).not.toBeInTheDocument()
  })

  it.each([
    ['new account', nativeSession('50b799bc-44d2-47f0-bf7e-050cf724da00')],
    ['new session for the same account', nativeSession(employeeId, '46fd3017-393d-439b-9058-0caf94412184')],
    ['unidentifiable session', { access_token: 'incomplete', user: { id: employeeId } }],
    ['conflicting subject', { ...nativeSession(), user: { id: '50b799bc-44d2-47f0-bf7e-050cf724da00' } }],
  ] as const)('clears private data and blocks the previous workspace on a %s', async (_, replacement) => {
    prepareNativeSession()
    const { queryClient } = renderShell('/support')
    const original = await screen.findByLabelText('Unsaved note')
    const key = ['support', 'private-ticket']
    queryClient.setQueryData(key, 'old account')
    const pending = deferred<{ data: { session: typeof replacement } }>()
    shared.authGetSessionPromise = pending.promise
    act(() => shared.authListener?.('SIGNED_IN', replacement))
    expect(screen.getByText('Checking secure access…')).toBeVisible()
    expect(original).not.toBeInTheDocument()
    expect(queryClient.getQueryData(key)).toBeUndefined()
    await act(async () => { pending.resolve({ data: { session: replacement } }) })
    expect(await screen.findByLabelText('Unsaved note')).not.toBe(original)
  })

  it('closes the route and clears protected data when the server removes access on tab return', async () => {
    const session = prepareNativeSession()
    const { queryClient } = renderShell('/time')
    expect(await screen.findByText('Time route')).toBeVisible()
    queryClient.setQueryData(['support', 'private-ticket'], 'old authority')
    shared.guardPermissions = ['actions.self.view']
    act(() => shared.authListener?.('SIGNED_IN', session))
    expect(await screen.findByText('Platform home')).toBeVisible()
    expect(queryClient.getQueryData(['support', 'private-ticket'])).toBeUndefined()
    expect(screen.queryByText('Time route')).not.toBeInTheDocument()
  })

  it('discards the draft if the active session changes between SIGNED_IN and the session read', async () => {
    const session = prepareNativeSession()
    const { queryClient } = renderShell('/support')
    const input = await screen.findByLabelText('Unsaved note')
    queryClient.setQueryData(['support', 'private-ticket'], 'previous session')
    const auth = await import('../data/auth')
    const check = deferred<Awaited<ReturnType<typeof auth.getSessionContextWithSignal>>>()
    vi.mocked(auth.getSessionContextWithSignal).mockReturnValueOnce(check.promise)
    const next = nativeSession(employeeId, '46fd3017-393d-439b-9058-0caf94412184')
    shared.authGetSessionPromise = Promise.resolve({ data: { session: next } })
    act(() => shared.authListener?.('SIGNED_IN', session))
    expect(await screen.findByText('Checking secure access…')).toBeVisible()
    expect(input).not.toBeInTheDocument()
    expect(queryClient.getQueryData(['support', 'private-ticket'])).toBeUndefined()
    await act(async () => { check.resolve(await auth.getSessionContext()) })
    expect(await screen.findByLabelText('Unsaved note')).not.toBe(input)
  })

  it('closes the workspace if central registration fails on a same-session return', async () => {
    const session = prepareNativeSession()
    const { queryClient } = renderShell('/support')
    const input = await screen.findByLabelText('Unsaved note')
    shared.emergencyRegistrationError = new Error('Registration unavailable')
    act(() => shared.authListener?.('SIGNED_IN', session))
    expect(await screen.findByText('Secure access is temporarily unavailable')).toBeVisible()
    expect(input).not.toBeInTheDocument()
    expect(queryClient.getQueryData(['session-context'])).toBeUndefined()
  })

  it('honors a newly required MFA checkpoint on same-session revalidation', async () => {
    const session = prepareNativeSession()
    renderShell('/support')
    await screen.findByLabelText('Unsaved note')
    shared.guardPermissions = null
    act(() => shared.authListener?.('SIGNED_IN', session))
    expect(await screen.findByText('Account security')).toBeVisible()
    expect(screen.queryByLabelText('Unsaved note')).not.toBeInTheDocument()
  })

  it('retains the current avatar during refresh and revokes URLs after replacement and sign-out', async () => {
    prepareNativeSession()
    const accountApi = await import('../data/myAccount')
    const account = {
      profile: { employeeId, hasPhoto: true },
      employment: { legalName: 'Fixture Employee', primaryRole: 'guard' },
    } as Awaited<ReturnType<typeof accountApi.getMyAccount>>
    const create = vi.fn().mockReturnValueOnce('blob:initial').mockReturnValueOnce('blob:replacement')
    const revoke = vi.fn()
    vi.stubGlobal('URL', class extends URL {
      static createObjectURL = create
      static revokeObjectURL = revoke
    })
    const photo = deferred<Blob>()
    vi.mocked(accountApi.getMyAccount).mockResolvedValueOnce(account).mockResolvedValueOnce(account)
    vi.mocked(accountApi.getMyAccountPhoto).mockResolvedValueOnce(new Blob()).mockReturnValueOnce(photo.promise)
    renderShell('/')
    const avatar = await screen.findByAltText('Profile photo for Fixture Employee')
    expect(avatar).toHaveAttribute('src', 'blob:initial')
    window.dispatchEvent(new Event('sygshift:session-context-refresh'))
    await waitFor(() => expect(accountApi.getMyAccountPhoto).toHaveBeenCalledTimes(2))
    expect(avatar).toBeVisible()
    expect(avatar).toHaveAttribute('src', 'blob:initial')
    expect(revoke).not.toHaveBeenCalled()
    await act(async () => { photo.resolve(new Blob()) })
    expect(avatar).toHaveAttribute('src', 'blob:replacement')
    expect(revoke).toHaveBeenCalledWith('blob:initial')
    await act(async () => { shared.authListener?.('SIGNED_OUT', null) })
    expect(avatar).not.toBeInTheDocument()
    expect(revoke).toHaveBeenCalledWith('blob:replacement')
  })
})

describe('AppShell shared-session lifecycle', () => {
  it('opens password setup without fetching the protected workspace first', async () => {
    shared.mustChangePassword = true
    shared.activeAccessToken = accessToken
    const { getActiveAnnouncementBanners } = await import('../data/announcements')
    const { getMaintenanceStatus } = await import('../data/maintenance')
    const { getSystemReadiness } = await import('../data/systemStatus')
    const { getRequiredActionCheckpoint } = await import('../data/actionCenter')
    const { getMyAccount } = await import('../data/myAccount')
    const { getTimekeepingOperationsWorkspace } = await import('../data/timeOperations')
    renderShell('/')
    expect(await screen.findByText('Account security')).toBeInTheDocument()
    expect(getActiveAnnouncementBanners).not.toHaveBeenCalled()
    expect(getMaintenanceStatus).not.toHaveBeenCalled()
    expect(getSystemReadiness).not.toHaveBeenCalled()
    expect(getRequiredActionCheckpoint).not.toHaveBeenCalled()
    expect(getMyAccount).not.toHaveBeenCalled()
    expect(getTimekeepingOperationsWorkspace).not.toHaveBeenCalled()
  })

  it('clears a SygSphere-scoped session opened on the platform home and falls back to login', async () => {
    prepareSharedSession('sygsphere')
    renderShell('/')

    expect(await screen.findByText('Native login')).toBeInTheDocument()
    expect(screen.queryByText('Platform home')).not.toBeInTheDocument()
    const { clearSharedIdentityServerSession } = await import('../lib/sharedIdentitySession')
    expect(clearSharedIdentityServerSession).toHaveBeenCalledWith(accessToken)
  })

  it('opens an inherited SygSphere session only in the exact SygSphere workspace', async () => {
    prepareSharedSession('sygsphere')
    renderShell('/sygsphere')

    expect(await screen.findByText('SygSphere workspace')).toBeInTheDocument()
    expect(screen.queryByText('Account security')).not.toBeInTheDocument()
  })

  it('returns a SygSphere-scoped user to SygSphere when internal navigation targets another route', async () => {
    const user = userEvent.setup()
    prepareSharedSession('sygsphere')
    renderShell('/sygsphere')
    await screen.findByText('SygSphere workspace')

    await user.click(screen.getByRole('link', { name: 'Attempt time route' }))
    expect(await screen.findByText('SygSphere workspace')).toBeInTheDocument()
    expect(screen.queryByText('Time route')).not.toBeInTheDocument()
  })

  it('allows a platform-scoped session to open the normal SygShift home', async () => {
    prepareSharedSession('platform')
    renderShell('/')

    expect(await screen.findByText('Platform home')).toBeInTheDocument()
    expect(screen.queryByText('Account security')).not.toBeInTheDocument()
  })

  it('keeps the verified workspace open when required-action details are temporarily unavailable', async () => {
    const user = userEvent.setup()
    shared.requiredActionError = new Error('connection pool timeout')
    prepareSharedSession('platform')
    renderShell('/')

    expect(await screen.findByText('Platform home')).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Required actions could not be verified' })).not.toBeInTheDocument()
    expect(screen.getByText(/Required actions could not be refreshed/)).toBeInTheDocument()

    shared.requiredActionError = null
    await user.click(screen.getByRole('button', { name: 'Retry check' }))

    await waitFor(() => {
      expect(screen.queryByText(/Required actions could not be refreshed/)).not.toBeInTheDocument()
    })
    expect(screen.getByText('Platform home')).toBeInTheDocument()
  })

  it('keeps an authorized legacy HR bookmark out of the old editor and strips employee details', async () => {
    shared.guardPermissions = ['hr.people.view', 'apps.sygilant.access']
    prepareSharedSession('platform')
    renderShell('/hr/people/synthetic-record?private=example#fragment')
    expect(await screen.findByRole('link', { name: 'Open Employee files' })).toHaveAttribute('href', 'https://sygilant.us/hr/people')
    expect(screen.queryByText('Legacy employee editor')).not.toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Back to SygShift' })).toHaveAttribute('href', '/')
  })

  it('denies the legacy HR bookmark before rendering a handoff when the employee lacks People access', async () => {
    prepareSharedSession('platform')
    renderShell('/hr/people/synthetic-record')
    expect(await screen.findByText('Platform home')).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Open Employee files' })).not.toBeInTheDocument()
    expect(screen.queryByText('Legacy employee editor')).not.toBeInTheDocument()
  })

  it('offers related work only after the authoritative checkpoint is verified', async () => {
    shared.requiredActionError = new Error('Checkpoint unavailable')
    shared.guardPermissions = ['actions.self.view', 'apps.sygilant.access', 'reports.submit']
    prepareSharedSession('platform')
    renderShell('/actions')
    await screen.findByText('Action Center workspace')
    expect(screen.queryByRole('link', { name: /My Actions in Sygilant/ })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'End of Shift' })).not.toBeInTheDocument()
    shared.requiredActionError = null
    await userEvent.setup().click(screen.getByRole('button', { name: 'Retry check' }))
    expect(await screen.findByRole('link', { name: /My Actions in Sygilant/ })).toHaveAttribute('href', 'https://sygilant.us/my-actions')
    expect(screen.getByRole('button', { name: 'End of Shift' })).toBeEnabled()
  })

  it.each(['apps.sygilant.access', 'reports.submit'])('hides the End of Shift shortcut without %s', async missing => {
    shared.guardPermissions = ['actions.self.view', 'apps.sygilant.access', 'reports.submit'].filter(item => item !== missing)
    prepareSharedSession('platform')
    renderShell('/actions')
    await screen.findByText('Action Center workspace')
    expect(screen.queryByRole('button', { name: 'End of Shift' })).not.toBeInTheDocument()
  })

  it('redirects an authenticated employee when the authoritative checkpoint is blocking', async () => {
    shared.requiredActionBlocking = true
    prepareSharedSession('platform')
    renderShell('/time')

    expect(await screen.findByText('Action Center workspace')).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: /My Actions in Sygilant/ })).not.toBeInTheDocument()
    expect(screen.queryByText('Time route')).not.toBeInTheDocument()
    expect(document.querySelector('.app-shell--required-actions')).not.toBeNull()
  })

  it('opens and submits the real Guard call-off from a blocking checkpoint without opening payroll or clock tools', async () => {
    const user = userEvent.setup()
    const { shiftId } = prepareGuardCallOffTest()
    shared.loadPayrollPeriod.mockRejectedValue(new Error('Payroll period metadata unavailable'))
    shared.sendCallOff.mockResolvedValue({ dispatchNotified: true })
    renderShell('/actions')

    await user.click(await screen.findByRole('link', { name: 'Report sick / call-off' }))
    const dialog = await screen.findByRole('dialog', { name: 'Report sick or call-off' })
    expect(document.querySelector('.app-shell--required-actions')).not.toBeNull()
    expect(screen.queryByRole('navigation', { name: 'Time and Attendance sections' })).not.toBeInTheDocument()
    expect(screen.queryByRole('combobox', { name: 'Pay period' })).not.toBeInTheDocument()
    expect(shared.loadPayrollPeriod).not.toHaveBeenCalled()
    expect(shared.sendCallOff).not.toHaveBeenCalled()
    const shiftOption = await within(dialog).findByRole('option', { name: /Fixture site/ })
    const dateInput = within(dialog).getByLabelText('Date')
    expect(shiftOption).toHaveTextContent(/11\/27\/2026.*Site Time.*11\/28\/2026/)
    expect(dateInput).toBeEnabled()
    expect(dateInput).toHaveValue('2026-11-25')
    await user.selectOptions(within(dialog).getByRole('combobox', { name: 'Shift' }), shiftId)
    expect(dateInput).toBeDisabled()
    expect(dateInput).toHaveValue('2026-11-28')
    await user.click(within(dialog).getByRole('radio', { name: /Call-off \/ cannot work/ }))
    await user.type(within(dialog).getByRole('textbox', { name: /^Short note/ }), 'Cannot safely reach the assigned post.')
    await user.dblClick(within(dialog).getByRole('button', { name: 'Send to Dispatch' }))

    expect(await screen.findByText('Dispatch was notified automatically.')).toBeVisible()
    expect(screen.queryByRole('dialog', { name: 'Report sick or call-off' })).not.toBeInTheDocument()
    expect(shared.sendCallOff).toHaveBeenCalledExactlyOnceWith({
      eventType: 'call_off', note: 'Cannot safely reach the assigned post.', operationalDate: null, shiftId,
    })
    await user.click(screen.getByRole('link', { name: 'Return to Home' }))
    expect(await screen.findByText('Platform home')).toBeInTheDocument()
    expect(document.querySelector('.app-shell--required-actions')).not.toBeNull()
  })

  it('restores the manually entered date when the Guard clears a selected shift', async () => {
    const user = userEvent.setup()
    const { shiftId } = prepareGuardCallOffTest()
    shared.sendCallOff.mockResolvedValue({ dispatchNotified: true })
    renderShell('/time/my-time?report=call-off')

    const dialog = await screen.findByRole('dialog', { name: 'Report sick or call-off' })
    await within(dialog).findByRole('option', { name: /Fixture site/ })
    const dateInput = within(dialog).getByLabelText('Date')
    const shiftSelect = within(dialog).getByRole('combobox', { name: 'Shift' })
    fireEvent.change(dateInput, { target: { value: '2026-11-29' } })
    await user.selectOptions(shiftSelect, shiftId)
    expect(dateInput).toHaveValue('2026-11-28')
    await user.selectOptions(shiftSelect, '')
    expect(dateInput).toBeEnabled()
    expect(dateInput).toHaveValue('2026-11-29')
    await user.type(within(dialog).getByRole('textbox', { name: /^Short note/ }), 'Date-only fixture.')
    await user.click(within(dialog).getByRole('button', { name: 'Send to Dispatch' }))

    expect(await screen.findByText('Dispatch was notified automatically.')).toBeVisible()
    expect(shared.sendCallOff).toHaveBeenCalledExactlyOnceWith({
      eventType: 'called_in_sick', note: 'Date-only fixture.', operationalDate: '2026-11-29', shiftId: null,
    })
  })

  it('keeps a date-only call-off usable if shift lookup fails and keeps the note after a failed save', async () => {
    const user = userEvent.setup()
    prepareGuardCallOffTest()
    shared.loadShiftChoices.mockRejectedValue(new Error('Shift choices unavailable'))
    shared.sendCallOff
      .mockRejectedValueOnce(new Error('Call-off could not be sent'))
      .mockResolvedValueOnce({ dispatchNotified: false })
    renderShell('/time/my-time?report=call-off')

    const dialog = await screen.findByRole('dialog', { name: 'Report sick or call-off' })
    expect(await within(dialog).findByText(/Assigned shifts could not be loaded/)).toBeVisible()
    const send = within(dialog).getByRole('button', { name: 'Send to Dispatch' })
    expect(send).toBeDisabled()
    const note = within(dialog).getByRole('textbox', { name: /^Short note/ })
    await user.type(note, 'Synthetic call-off fixture.')
    expect(send).toBeDisabled()
    fireEvent.change(within(dialog).getByLabelText('Date'), { target: { value: '2026-11-25' } })
    await user.click(send)

    expect(await within(dialog).findByRole('alert')).toHaveTextContent('Your entries are still here.')
    expect(note).toHaveValue('Synthetic call-off fixture.')
    expect(within(dialog).getByLabelText('Date')).toHaveValue('2026-11-25')
    expect(shared.sendCallOff).toHaveBeenCalledTimes(1)
    expect(shared.loadPayrollPeriod).not.toHaveBeenCalled()

    await user.click(send)
    expect(await screen.findByText(/report was saved, but Dispatch email needs follow-up/)).toBeVisible()
    expect(shared.sendCallOff).toHaveBeenCalledTimes(2)
    expect(shared.sendCallOff).toHaveBeenLastCalledWith({
      eventType: 'called_in_sick', note: 'Synthetic call-off fixture.', operationalDate: '2026-11-25', shiftId: null,
    })
  })

  it('returns from cancel to the allowed home and opens a clean form without a save', async () => {
    const user = userEvent.setup()
    prepareGuardCallOffTest()
    renderShell('/time/my-time?report=call-off')

    const dialog = await screen.findByRole('dialog', { name: 'Report sick or call-off' })
    await user.type(within(dialog).getByRole('textbox', { name: /^Short note/ }), 'Do not save this.')
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }))
    expect(await screen.findByText('Platform home')).toBeInTheDocument()
    await user.click(screen.getByRole('link', { name: 'Report sick / call-off' }))
    expect(within(await screen.findByRole('dialog', { name: 'Report sick or call-off' })).getByRole('textbox', { name: /^Short note/ })).toHaveValue('')
    expect(shared.sendCallOff).not.toHaveBeenCalled()
  })

  it.each(['/time/my-time', '/time/my-time?report=other', '/time/team?report=call-off'])(
    'does not extend checkpoint access to %s',
    async (path) => {
      prepareGuardCallOffTest()
      renderShell(path)

      expect(await screen.findByText('Action Center workspace')).toBeInTheDocument()
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
      expect(shared.loadShiftChoices).not.toHaveBeenCalled()
      expect(shared.sendCallOff).not.toHaveBeenCalled()
    },
  )

  it('does not let an authorized urgent URL override login, password setup, or missing time permissions', async () => {
    const initialEntry = '/time/my-time?report=call-off'
    const signedOut = renderShell(initialEntry)
    expect(await screen.findByText('Native login')).toBeInTheDocument()
    signedOut.unmount()

    prepareGuardCallOffTest()
    shared.mustChangePassword = true
    const passwordGated = renderShell(initialEntry)
    expect(await screen.findByText('Account security')).toBeInTheDocument()
    passwordGated.unmount()

    prepareGuardCallOffTest()
    shared.guardPermissions = ['actions.self.view']
    shared.mustChangePassword = false
    renderShell(initialEntry)
    expect(await screen.findByText('Platform home')).toBeInTheDocument()
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(shared.loadShiftChoices).not.toHaveBeenCalled()
    expect(shared.sendCallOff).not.toHaveBeenCalled()
  })

  it('keeps cached blocking checkpoint data authoritative when its background refresh fails', async () => {
    const user = userEvent.setup()
    shared.requiredActionBlocking = true
    prepareSharedSession('platform')
    const { queryClient } = renderShell('/actions')
    expect(await screen.findByText('Action Center workspace')).toBeInTheDocument()

    shared.requiredActionError = new Error('temporary checkpoint refresh failure')
    await act(async () => {
      await queryClient.refetchQueries({ queryKey: ['required-action-checkpoint', employeeId] })
    })

    expect(document.querySelector('.app-shell--required-actions')).not.toBeNull()

    await user.click(screen.getByRole('link', { name: 'Attempt time route' }))
    expect(await screen.findByText('Action Center workspace')).toBeInTheDocument()
    expect(screen.queryByText('Time route')).not.toBeInTheDocument()
  })

  it('bounds a stalled required-action request and opens the verified workspace in degraded mode', async () => {
    vi.useFakeTimers()
    const checkpointData = await import('../data/actionCenter')
    const getCheckpoint = vi.mocked(checkpointData.getRequiredActionCheckpoint)
    let requestSignal: AbortSignal | undefined
    getCheckpoint.mockImplementationOnce((signal?: AbortSignal) => new Promise<never>((_resolve, reject) => {
      requestSignal = signal
      signal?.addEventListener('abort', () => reject(new Error('required-action request timed out')), { once: true })
    }))
    prepareSharedSession('platform')
    const view = renderShell('/')

    await act(async () => {
      await vi.advanceTimersByTimeAsync(100)
    })
    expect(screen.getByText('Checking required actions…')).toBeInTheDocument()

    await act(async () => {
      await vi.advanceTimersByTimeAsync(12_100)
    })

    expect(requestSignal).toHaveProperty('aborted', true)
    expect(screen.getByText('Platform home')).toBeInTheDocument()
    expect(screen.getByText(/Required actions could not be refreshed/)).toBeInTheDocument()
    view.unmount()
  })

  it('replaces a bounded cold-start check with a fail-closed recovery card and keeps retries single-flight', async () => {
    vi.useFakeTimers()
    const timeoutError = new Error('secure access request timed out')
    shared.hydrateError = timeoutError
    const sharedSession = await import('../lib/sharedIdentitySession')
    const hydrate = vi.mocked(sharedSession.hydrateSharedIdentitySession)
    const waitForAbort = (signal?: AbortSignal) => new Promise<never>((_resolve, reject) => {
      if (!signal) {
        reject(timeoutError)
        return
      }
      signal.addEventListener('abort', () => reject(timeoutError), { once: true })
    })
    hydrate
      .mockImplementationOnce(waitForAbort)
      .mockImplementationOnce(waitForAbort)
      .mockImplementationOnce(waitForAbort)

    const view = renderShell('/')
    expect(screen.getByText('Checking secure access…')).toBeInTheDocument()

    await act(async () => {
      await vi.advanceTimersByTimeAsync(11_999)
    })
    expect(screen.getByText('Checking secure access…')).toBeInTheDocument()

    await act(async () => {
      await vi.advanceTimersByTimeAsync(1)
    })
    expect(screen.getByRole('heading', { name: 'Secure access is temporarily unavailable' })).toBeInTheDocument()
    expect(screen.queryByText('Native login')).not.toBeInTheDocument()
    expect(screen.queryByText('Platform home')).not.toBeInTheDocument()
    expect(hydrate).toHaveBeenCalledTimes(1)

    await act(async () => {
      await vi.advanceTimersByTimeAsync(5_000)
    })
    expect(hydrate).toHaveBeenCalledTimes(2)

    fireEvent.click(screen.getByRole('button', { name: 'Retry secure access' }))
    await act(async () => {
      document.dispatchEvent(new Event('visibilitychange'))
      await Promise.resolve()
    })

    expect(hydrate).toHaveBeenCalledTimes(3)
    expect(screen.getByRole('button', { name: 'Retrying secure access…' })).toBeDisabled()
    view.unmount()
  })

  it('advances beyond secure access when a background cold-start retry completes verification', async () => {
    vi.useFakeTimers()
    const timeoutError = new Error('secure access request timed out')
    shared.hydrateError = timeoutError
    const sharedSession = await import('../lib/sharedIdentitySession')
    const hydrate = vi.mocked(sharedSession.hydrateSharedIdentitySession)
    hydrate.mockImplementationOnce((signal?: AbortSignal) => new Promise<never>((_resolve, reject) => {
      signal?.addEventListener('abort', () => reject(timeoutError), { once: true })
    }))

    const view = renderShell('/')
    await act(async () => {
      await vi.advanceTimersByTimeAsync(12_000)
    })
    expect(screen.getByRole('heading', { name: 'Secure access is temporarily unavailable' })).toBeInTheDocument()

    shared.hydrateError = null
    prepareSharedSession('platform')
    await act(async () => {
      await vi.advanceTimersByTimeAsync(5_000)
      await vi.advanceTimersByTimeAsync(100)
    })

    expect(screen.getByText('Checking required actions…')).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Secure access is temporarily unavailable' })).not.toBeInTheDocument()
    view.unmount()
  })

  it('bounds a stalled session-context check and keeps the cold-start workspace closed', async () => {
    vi.useFakeTimers()
    const timeoutError = new Error('session context timed out')
    shared.sessionContextError = timeoutError
    prepareSharedSession('platform')
    const auth = await import('../data/auth')
    const getContext = vi.mocked(auth.getSessionContextWithSignal)
    getContext.mockImplementationOnce((signal: AbortSignal) => new Promise<never>((_resolve, reject) => {
      signal.addEventListener('abort', () => reject(timeoutError), { once: true })
    }))

    const view = renderShell('/')
    expect(screen.getByText('Checking secure access…')).toBeInTheDocument()

    await act(async () => {
      await vi.advanceTimersByTimeAsync(12_000)
    })

    expect(screen.getByRole('heading', { name: 'Secure access is temporarily unavailable' })).toBeInTheDocument()
    expect(screen.queryByText('Platform home')).not.toBeInTheDocument()
    expect(screen.queryByText('Native login')).not.toBeInTheDocument()
    expect(getContext).toHaveBeenCalledTimes(1)
    expect(getContext.mock.calls[0]?.[0]).toHaveProperty('aborted', true)
    view.unmount()
  })

  it('preserves the shared session and retries when Supabase activation fails transiently', async () => {
    shared.activationError = new TypeError('network unavailable')
    shared.activationFailureKind = 'transient'
    prepareSharedSession('platform')
    renderShell('/')

    expect(await screen.findByRole('heading', { name: 'Secure access is temporarily unavailable' })).toBeInTheDocument()
    expect(shared.scope).toBe('platform')
    const sharedSession = await import('../lib/sharedIdentitySession')
    expect(sharedSession.clearSharedIdentityServerSession).not.toHaveBeenCalled()
    expect(sharedSession.clearSharedIdentitySession).not.toHaveBeenCalled()
  })

  it('bounds stalled Supabase activation without clearing a valid shared session', async () => {
    vi.useFakeTimers()
    prepareSharedSession('platform')
    const supabase = await import('../lib/supabase')
    const activate = vi.mocked(supabase.activateSharedIdentitySupabaseSession)
    let activationSignal: AbortSignal | undefined
    activate.mockImplementationOnce((_token, _refreshToken, signal) => {
      activationSignal = signal
      return new Promise<never>(() => undefined)
    })

    const view = renderShell('/')
    await act(async () => {
      await vi.advanceTimersByTimeAsync(12_000)
    })

    expect(screen.getByRole('heading', { name: 'Secure access is temporarily unavailable' })).toBeInTheDocument()
    expect(activationSignal).toHaveProperty('aborted', true)
    expect(shared.scope).toBe('platform')
    const sharedSession = await import('../lib/sharedIdentitySession')
    expect(sharedSession.clearSharedIdentityServerSession).not.toHaveBeenCalled()
    expect(sharedSession.clearSharedIdentitySession).not.toHaveBeenCalled()
    view.unmount()
  })

  it('bounds stalled Supabase session acquisition and releases the cold-start check', async () => {
    vi.useFakeTimers()
    prepareSharedSession('platform')
    shared.authGetSessionPromise = new Promise(() => undefined)

    const view = renderShell('/')
    await act(async () => {
      await vi.advanceTimersByTimeAsync(12_000)
    })

    expect(screen.getByRole('heading', { name: 'Secure access is temporarily unavailable' })).toBeInTheDocument()
    expect(screen.queryByText('Platform home')).not.toBeInTheDocument()
    expect(shared.scope).toBe('platform')
    view.unmount()
  })

  it('does not commit delayed session context after another tab clears the shared session', async () => {
    prepareSharedSession('platform')
    const auth = await import('../data/auth')
    const getContext = vi.mocked(auth.getSessionContextWithSignal)
    let resolveContext: ((context: Awaited<ReturnType<typeof auth.getSessionContextWithSignal>>) => void) | undefined
    getContext.mockImplementationOnce(() => new Promise((resolve) => {
      resolveContext = resolve
    }))

    const { queryClient } = renderShell('/')
    await waitFor(() => expect(getContext).toHaveBeenCalledTimes(1))
    act(() => shared.browserListener?.('cleared'))
    expect(await screen.findByText('Native login')).toBeInTheDocument()

    await act(async () => {
      resolveContext?.({
        accessGeneration: 1,
        displayName: 'Stale Shared User',
        employeeId,
        hasMfa: false,
        mfaEnrolledAt: null,
        mfaRequired: true,
        mustChangePassword: false,
        passwordChangedAt: null,
        permissions: ['operations.view'],
        role: 'guard',
        timeZone: 'America/Denver',
        username: 'stale-shared-user',
      })
      await Promise.resolve()
    })

    expect(screen.getByText('Native login')).toBeInTheDocument()
    expect(screen.queryByText('Platform home')).not.toBeInTheDocument()
    expect(queryClient.getQueryData(['session-context'])).toBeUndefined()
  })

  it('does not recommit delayed session context after Supabase signs out', async () => {
    prepareSharedSession('platform')
    const { queryClient } = renderShell('/')
    expect(await screen.findByText('Platform home')).toBeInTheDocument()

    const auth = await import('../data/auth')
    const getContext = vi.mocked(auth.getSessionContextWithSignal)
    let resolveContext: ((context: Awaited<ReturnType<typeof auth.getSessionContextWithSignal>>) => void) | undefined
    getContext.mockImplementationOnce(() => new Promise((resolve) => {
      resolveContext = resolve
    }))
    window.dispatchEvent(new Event('sygshift:session-context-refresh'))
    await waitFor(() => expect(getContext).toHaveBeenCalledTimes(2))

    act(() => shared.authListener?.('SIGNED_OUT', null))
    expect(await screen.findByText('Native login')).toBeInTheDocument()
    await act(async () => {
      resolveContext?.({
        accessGeneration: 1,
        displayName: 'Stale Signed-out User',
        employeeId,
        hasMfa: false,
        mfaEnrolledAt: null,
        mfaRequired: true,
        mustChangePassword: false,
        passwordChangedAt: null,
        permissions: ['operations.view'],
        role: 'guard',
        timeZone: 'America/Denver',
        username: 'stale-signed-out-user',
      })
      await Promise.resolve()
    })

    expect(screen.getByText('Native login')).toBeInTheDocument()
    expect(screen.queryByText('Platform home')).not.toBeInTheDocument()
    expect(queryClient.getQueryData(['session-context'])).toBeUndefined()
  })

  it('ignores SIGNED_OUT emitted by the retired native client after a shared handoff', async () => {
    prepareSharedSession('platform')
    renderShell('/')
    expect(await screen.findByText('Platform home')).toBeInTheDocument()
    await waitFor(() => expect(shared.authListener).not.toBeNull())
    const { deactivateSharedIdentitySupabaseSession } = await import('../lib/supabase')
    vi.mocked(deactivateSharedIdentitySupabaseSession).mockClear()

    shared.authSourceActive = false
    act(() => shared.authListener?.('SIGNED_OUT', null))

    expect(screen.getByText('Platform home')).toBeInTheDocument()
    expect(screen.queryByText('Native login')).not.toBeInTheDocument()
    expect(shared.activeAccessToken).toBe(accessToken)
    expect(shared.scope).toBe('platform')
    expect(deactivateSharedIdentitySupabaseSession).not.toHaveBeenCalled()
  })

  it('runs a queued shared restore when it collides with a weaker context refresh', async () => {
    prepareSharedSession('platform')
    renderShell('/')
    expect(await screen.findByText('Platform home')).toBeInTheDocument()
    const auth = await import('../data/auth')
    const sharedSession = await import('../lib/sharedIdentitySession')
    const browserSync = await import('../lib/sharedIdentityBrowserSync')
    const getContext = vi.mocked(auth.getSessionContextWithSignal)
    const hydrate = vi.mocked(sharedSession.hydrateSharedIdentitySession)
    const publish = vi.mocked(browserSync.publishSharedIdentityBrowserEvent)
    hydrate.mockClear()
    publish.mockClear()
    let resolveContext: ((context: Awaited<ReturnType<typeof auth.getSessionContextWithSignal>>) => void) | undefined
    getContext.mockImplementationOnce(() => new Promise((resolve) => {
      resolveContext = resolve
    }))

    window.dispatchEvent(new Event('sygshift:session-context-refresh'))
    await waitFor(() => expect(resolveContext).toBeTypeOf('function'))
    document.dispatchEvent(new Event('visibilitychange'))
    expect(hydrate).not.toHaveBeenCalled()

    await act(async () => {
      resolveContext?.({
        accessGeneration: 1,
        displayName: 'Shared User',
        employeeId,
        hasMfa: false,
        mfaEnrolledAt: null,
        mfaRequired: true,
        mustChangePassword: false,
        passwordChangedAt: null,
        permissions: ['apps.sygilant.access', 'operations.view', 'time.view'],
        role: 'guard',
        timeZone: 'America/Denver',
        username: 'shareduser',
      })
      await Promise.resolve()
    })

    await waitFor(() => expect(hydrate).toHaveBeenCalledOnce())
    await waitFor(() => expect(publish).toHaveBeenCalledWith('updated'))
    expect(screen.getByText('Platform home')).toBeInTheDocument()
  })

  it('does not republish a shared-session update received from the browser channel', async () => {
    prepareSharedSession('platform')
    renderShell('/')
    expect(await screen.findByText('Platform home')).toBeInTheDocument()

    const sharedSession = await import('../lib/sharedIdentitySession')
    const browserSync = await import('../lib/sharedIdentityBrowserSync')
    const hydrate = vi.mocked(sharedSession.hydrateSharedIdentitySession)
    const publish = vi.mocked(browserSync.publishSharedIdentityBrowserEvent)
    hydrate.mockClear()
    publish.mockClear()

    act(() => shared.browserListener?.('updated'))

    await waitFor(() => expect(hydrate).toHaveBeenCalledOnce())
    expect(publish).not.toHaveBeenCalled()
    expect(screen.getByText('Platform home')).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Secure access is temporarily unavailable' })).not.toBeInTheDocument()
  })

  it('keeps a verified workspace mounted while background access revalidation is pending', async () => {
    prepareSharedSession('platform')
    renderShell('/')
    expect(await screen.findByText('Platform home')).toBeInTheDocument()

    const auth = await import('../data/auth')
    const getContext = vi.mocked(auth.getSessionContextWithSignal)
    let resolveContext: ((context: Awaited<ReturnType<typeof auth.getSessionContextWithSignal>>) => void) | undefined
    getContext.mockImplementationOnce(() => new Promise((resolve) => {
      resolveContext = resolve
    }))

    window.dispatchEvent(new Event('sygshift:session-context-refresh'))
    await waitFor(() => expect(resolveContext).toBeTypeOf('function'))

    expect(screen.getByText('Platform home')).toBeInTheDocument()
    expect(screen.queryByText('Checking secure access…')).not.toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Secure access is temporarily unavailable' })).not.toBeInTheDocument()

    await act(async () => {
      resolveContext?.({
        accessGeneration: 1,
        displayName: 'Shared User',
        employeeId,
        hasMfa: false,
        mfaEnrolledAt: null,
        mfaRequired: true,
        mustChangePassword: false,
        passwordChangedAt: null,
        permissions: ['apps.sygilant.access', 'operations.view', 'time.view'],
        role: 'guard',
        timeZone: 'America/Denver',
        username: 'shareduser',
      })
      await Promise.resolve()
    })

    expect(screen.getByText('Platform home')).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Secure access is temporarily unavailable' })).not.toBeInTheDocument()
  })

  it('keeps a verified workspace mounted when a redundant refresh arrives during platform registration', async () => {
    prepareSharedSession('platform')
    renderShell('/')
    expect(await screen.findByText('Platform home')).toBeInTheDocument()

    const emergencyAccess = await import('../data/emergencyAccessSession')
    const register = vi.mocked(emergencyAccess.registerEmergencyPlatformSession)
    register.mockClear()
    let resolveRegistration: ((value: {
      accessGeneration: number
      application: 'sygshift'
      expiresAt: string
      id: string
      registered: true
    }) => void) | undefined
    register.mockImplementationOnce(() => new Promise((resolve) => {
      resolveRegistration = resolve
    }))

    window.dispatchEvent(new Event('sygshift:session-context-refresh'))
    await waitFor(() => expect(resolveRegistration).toBeTypeOf('function'))
    window.dispatchEvent(new Event('sygshift:session-context-refresh'))

    expect(register).toHaveBeenCalledOnce()
    expect(screen.getByText('Platform home')).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Secure access is temporarily unavailable' })).not.toBeInTheDocument()

    await act(async () => {
      resolveRegistration?.({
        accessGeneration: 1,
        application: 'sygshift',
        expiresAt: '2026-10-29T23:00:00.000Z',
        id: 'f7658ad9-c43a-45b7-973f-f531649d0f29',
        registered: true,
      })
      await Promise.resolve()
    })

    expect(register).toHaveBeenCalledOnce()
    expect(screen.getByText('Platform home')).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Secure access is temporarily unavailable' })).not.toBeInTheDocument()
  })

  it('closes a verified workspace after background Auth session acquisition fails transiently', async () => {
    prepareSharedSession('platform')
    renderShell('/')
    expect(await screen.findByText('Platform home')).toBeInTheDocument()

    shared.activationError = new Error('temporary auth session failure')
    shared.activationFailureKind = 'transient'
    shared.authGetSessionPromise = Promise.resolve({
      data: { session: null },
      error: shared.activationError,
    })
    window.dispatchEvent(new Event('sygshift:session-context-refresh'))

    expect(await screen.findByRole('heading', { name: 'Secure access is temporarily unavailable' })).toBeInTheDocument()
    expect(screen.queryByText('Platform home')).not.toBeInTheDocument()
  })

  it('closes a verified native workspace after terminal Auth session acquisition failure', async () => {
    shared.activeAccessToken = accessToken
    const auth = await import('../data/auth')
    vi.mocked(auth.getSessionContextWithSignal).mockResolvedValueOnce({
      accessGeneration: 1,
      displayName: 'Native User',
      employeeId,
      hasMfa: true,
      mfaEnrolledAt: '2026-10-01T12:00:00.000Z',
      mfaRequired: true,
      mustChangePassword: false,
      passwordChangedAt: '2026-10-01T12:00:00.000Z',
      permissions: ['actions.self.view', 'apps.sygilant.access', 'operations.view', 'time.view'],
      role: 'guard',
      timeZone: 'America/Denver',
      username: 'nativeuser',
    })
    renderShell('/')
    expect(await screen.findByText('Platform home')).toBeInTheDocument()

    shared.activationError = new Error('terminal auth session failure')
    shared.activationFailureKind = 'terminal'
    shared.authGetSessionPromise = Promise.resolve({
      data: { session: null },
      error: shared.activationError,
    })
    window.dispatchEvent(new Event('sygshift:session-context-refresh'))

    expect(await screen.findByText('Native login')).toBeInTheDocument()
    expect(screen.queryByText('Platform home')).not.toBeInTheDocument()
  })

  it('clears a stale recovery card when a retry reaches a terminal restore response', async () => {
    vi.useFakeTimers()
    shared.scope = 'platform'
    shared.hydrateError = new Error('temporary restore failure')
    const view = renderShell('/')

    await act(async () => {
      await vi.advanceTimersByTimeAsync(0)
    })
    expect(screen.getByRole('heading', { name: 'Secure access is temporarily unavailable' })).toBeInTheDocument()

    shared.hydrateError = new Error('deterministic restore failure')
    shared.hydrateTransient = false
    await act(async () => {
      await vi.advanceTimersByTimeAsync(5_000)
    })

    expect(screen.queryByRole('heading', { name: 'Secure access is temporarily unavailable' })).not.toBeInTheDocument()
    expect(screen.getByText('Native login')).toBeInTheDocument()
    expect(shared.scope).toBe('platform')
    const sharedSession = await import('../lib/sharedIdentitySession')
    expect(sharedSession.clearSharedIdentityServerSession).not.toHaveBeenCalled()
    expect(sharedSession.clearSharedIdentitySession).not.toHaveBeenCalled()
    view.unmount()
  })

  it('keeps the shell alert count limited to current operational alerts', async () => {
    shared.operationalWorkspace = {
      serverTimestamp: '2026-10-05T12:00:00.000Z',
      alerts: [
        operationalAlert('Current urgent alert', { liveUntil: '2026-10-05T13:00:00.000Z' }),
        operationalAlert('Current high alert', { id: '10000000-0000-4000-8000-000000000002', priority: 'high', liveUntil: '2026-10-05T13:00:00.000Z' }),
        operationalAlert('Expired alert', { id: '10000000-0000-4000-8000-000000000003', liveUntil: '2026-10-05T12:00:00.000Z' }),
        operationalAlert('Inactive alert', { id: '10000000-0000-4000-8000-000000000004', active: false }),
        operationalAlert('Resolved alert', { id: '10000000-0000-4000-8000-000000000005', lifecycleStatus: 'resolved' }),
        operationalAlert('Acknowledged alert', { id: '10000000-0000-4000-8000-000000000006', liveUntil: '2026-10-05T13:00:00Z', acknowledgedAt: '2026-10-05T11:58:00Z' }),
      ],
    }
    prepareSharedSession('platform')
    renderShell('/')

    expect(await screen.findByText('Current urgent alert')).toBeVisible()
    expect(screen.getByLabelText('Alert 1 of 2. Show next alert')).toBeVisible()
    expect(screen.queryByText('Acknowledged alert')).not.toBeInTheDocument()
    expect(screen.queryByText('Expired alert')).not.toBeInTheDocument()
    expect(screen.queryByText('Inactive alert')).not.toBeInTheDocument()
    expect(screen.queryByText('Resolved alert')).not.toBeInTheDocument()
  })

  it('renders an urgent employee-facing banner in the global workspace strip', async () => {
    shared.announcementBanners = [announcementBanner('System maintenance')]
    prepareSharedSession('platform')
    renderShell('/')

    expect(await screen.findByText('System maintenance')).toBeVisible()
    expect(screen.getByText('Maintenance is in progress.')).toBeVisible()
  })

  it('keeps exactly one urgent notice steady until the employee asks to see the next one', async () => {
    shared.announcementBanners = [
      announcementBanner('Short notice'),
      { ...announcementBanner('A longer notice with another line of text'), id: '30000000-0000-4000-8000-000000000002' },
    ]
    prepareSharedSession('platform')
    renderShell('/')
    const first = await screen.findByText('Short notice')
    const stack = screen.getByRole('region', { name: 'Workspace alerts' })
    const lane = first.closest('.workspace-alert-strip')
    expect(stack.querySelectorAll('.workspace-alert-strip')).toHaveLength(1)
    expect(stack).not.toHaveTextContent('A longer notice')
    expect(lane).not.toHaveAttribute('inert')
    vi.useFakeTimers()
    fireEvent.focus(stack)
    await act(async () => { await vi.advanceTimersByTimeAsync(18_000) })
    expect(lane).not.toHaveAttribute('inert')
    fireEvent.blur(stack)
    await act(async () => { await vi.advanceTimersByTimeAsync(9_000) })
    expect(lane).toHaveTextContent('Short notice')
    fireEvent.click(screen.getByRole('button', { name: 'Alert 1 of 2. Show next alert' }))
    expect(stack).toHaveTextContent('A longer notice')
    expect(stack).not.toHaveTextContent('Short notice')
    expect(screen.getByRole('region', { name: 'Workspace alerts' })).toBe(stack)
  })

  it('clears expired content after a failed refresh and tab resume, without completing an action', async () => {
    shared.announcementBanners = [{ ...announcementBanner('Short-lived alert'), expiresAt: '2026-10-27T14:00:05Z' }]
    prepareSharedSession('platform')
    const { queryClient } = renderShell('/')
    expect(await screen.findByText('Short-lived alert')).toBeVisible()
    shared.announcementBannerError = new Error('Offline')
    await act(async () => { await queryClient.invalidateQueries({ queryKey: ['active-announcement-banners'] }) })
    expect(screen.getByText('Short-lived alert')).toBeVisible()
    vi.useFakeTimers()
    vi.setSystemTime(Date.now() + 6_000)
    act(() => { window.dispatchEvent(new Event('pageshow')) })
    expect(screen.queryByText('Short-lived alert')).not.toBeInTheDocument()
    expect(queryClient.getMutationCache().getAll()).toHaveLength(0)
  })

  it('shows a plain-language global warning when banner alerts cannot be verified', async () => {
    shared.announcementBannerError = new Error('Unexpected validation details')
    prepareSharedSession('platform')
    renderShell('/')

    expect(await screen.findByText('Banner alerts unavailable')).toBeVisible()
    expect(screen.getByText('Current banner alerts could not be verified. Refresh the page or try again shortly.')).toBeVisible()
    expect(screen.queryByText('Unexpected validation details')).not.toBeInTheDocument()
  })

  it('switches scaled laptop viewports to the full-width navigation drawer without losing the saved desktop preference', async () => {
    const removeEventListener = vi.fn()
    vi.stubGlobal('matchMedia', vi.fn(() => ({
      addEventListener: vi.fn(),
      matches: true,
      media: '(max-width: 1280px)',
      onchange: null,
      removeEventListener,
    })))
    localStorage.setItem('sygshift.sidebar.collapsed', 'true')
    prepareSharedSession('platform')
    const view = renderShell('/')

    expect(await screen.findByText('Platform home')).toBeInTheDocument()
    expect(view.container.querySelector('.app-shell')).toHaveClass('app-shell--compact-navigation')
    expect(view.container.querySelector('.app-shell')).not.toHaveClass('app-shell--sidebar-collapsed')
    expect(view.container.querySelector('.sidebar')).not.toHaveClass('sidebar--collapsed')
    expect(localStorage.getItem('sygshift.sidebar.collapsed')).toBe('true')
    view.unmount()
    expect(removeEventListener).toHaveBeenCalledWith('change', expect.any(Function))
  })

  it('deactivates the browser client and returns to login when Worker restoration reports revocation', async () => {
    prepareSharedSession('sygsphere')
    renderShell('/sygsphere')
    await screen.findByText('SygSphere workspace')
    shared.hydrateResult = null

    await act(async () => {
      document.dispatchEvent(new Event('visibilitychange'))
    })

    await waitFor(() => expect(screen.getByText('Native login')).toBeInTheDocument())
    expect(shared.activeAccessToken).toBeNull()
    const { deactivateSharedIdentitySupabaseSession } = await import('../lib/supabase')
    expect(deactivateSharedIdentitySupabaseSession).toHaveBeenCalled()
  })

  it('keeps an active shared session when Worker restoration is temporarily unavailable', async () => {
    prepareSharedSession('sygsphere')
    renderShell('/sygsphere')
    await screen.findByText('SygSphere workspace')
    vi.clearAllMocks()
    shared.hydrateError = new Error('temporary restore failure')

    await act(async () => {
      document.dispatchEvent(new Event('visibilitychange'))
    })

    expect(screen.getByText('SygSphere workspace')).toBeInTheDocument()
    expect(shared.activeAccessToken).toBe(accessToken)
    const { clearSharedIdentityServerSession, clearSharedIdentitySession } = await import('../lib/sharedIdentitySession')
    const { deactivateSharedIdentitySupabaseSession } = await import('../lib/supabase')
    expect(clearSharedIdentityServerSession).not.toHaveBeenCalled()
    expect(clearSharedIdentitySession).not.toHaveBeenCalled()
    expect(deactivateSharedIdentitySupabaseSession).not.toHaveBeenCalled()
  })

  it('keeps the shared restore retry scheduled after context succeeds and resets backoff after recovery', async () => {
    vi.useFakeTimers()
    prepareSharedSession('sygsphere')
    const view = renderShell('/sygsphere')

    await act(async () => {
      await vi.advanceTimersByTimeAsync(100)
    })
    expect(shared.activeAccessToken).toBe(accessToken)

    const sharedSession = await import('../lib/sharedIdentitySession')
    const hydrate = vi.mocked(sharedSession.hydrateSharedIdentitySession)
    const recoveryDelay = vi.mocked(sharedSession.sharedIdentityRecoveryDelayMs)
    hydrate.mockClear()
    recoveryDelay.mockClear()
    shared.hydrateError = new Error('temporary restore failure')

    await act(async () => {
      document.dispatchEvent(new Event('visibilitychange'))
    })

    expect(hydrate).toHaveBeenCalledTimes(1)
    expect(recoveryDelay).toHaveBeenLastCalledWith(0, 2_000)

    shared.hydrateError = null
    await act(async () => {
      await vi.advanceTimersByTimeAsync(4_999)
    })
    expect(hydrate).toHaveBeenCalledTimes(1)

    await act(async () => {
      await vi.advanceTimersByTimeAsync(1)
    })
    expect(hydrate).toHaveBeenCalledTimes(2)

    shared.hydrateError = new Error('second temporary restore failure')
    await act(async () => {
      await vi.advanceTimersByTimeAsync(59_999)
    })
    expect(hydrate).toHaveBeenCalledTimes(2)

    await act(async () => {
      await vi.advanceTimersByTimeAsync(1)
    })
    expect(hydrate).toHaveBeenCalledTimes(3)
    expect(recoveryDelay).toHaveBeenLastCalledWith(0, 2_000)

    view.unmount()
  })

  it('advances recovery backoff when restore succeeds but session context remains transiently unavailable', async () => {
    vi.useFakeTimers()
    prepareSharedSession('sygsphere')
    const view = renderShell('/sygsphere')

    await act(async () => {
      await vi.advanceTimersByTimeAsync(100)
    })
    expect(shared.activeAccessToken).toBe(accessToken)

    const sharedSession = await import('../lib/sharedIdentitySession')
    const hydrate = vi.mocked(sharedSession.hydrateSharedIdentitySession)
    const recoveryDelay = vi.mocked(sharedSession.sharedIdentityRecoveryDelayMs)
    hydrate.mockClear()
    recoveryDelay.mockClear()
    shared.sessionContextError = new Error('connection pool timeout')

    await act(async () => {
      document.dispatchEvent(new Event('visibilitychange'))
    })
    expect(hydrate).toHaveBeenCalledTimes(1)
    expect(recoveryDelay).toHaveBeenLastCalledWith(0, null)

    await act(async () => {
      await vi.advanceTimersByTimeAsync(5_000)
    })
    expect(hydrate).toHaveBeenCalledTimes(2)
    expect(recoveryDelay).toHaveBeenLastCalledWith(1, null)

    await act(async () => {
      await vi.advanceTimersByTimeAsync(5_000)
    })
    expect(hydrate).toHaveBeenCalledTimes(3)
    expect(recoveryDelay).toHaveBeenLastCalledWith(2, null)

    view.unmount()
  })

  it('keeps Patrol editable without an open dialog and revalidates on reconnection', async () => {
    prepareNativeSession()
    shared.guardPermissions = ['patrol.self.view', 'actions.self.view']
    renderShell('/patrol/route')
    const draft = await screen.findByLabelText('Visit note')
    fireEvent.change(draft, { target: { value: 'First visit' } })
    shared.sessionContextError = new TypeError('Failed to fetch')
    await act(async () => { window.dispatchEvent(new Event('sygshift:session-context-refresh')) })
    expect(await screen.findByText(/workspace stays open while SygShift reconnects/)).toBeVisible()
    shared.sessionContextError = null
    await act(async () => { window.dispatchEvent(new Event('online')) })
    await waitFor(() => expect(screen.queryByText(/workspace stays open/)).toBeNull())
    expect(screen.getByLabelText('Visit note')).toBe(draft)
    expect(draft).toHaveValue('First visit')
  })

  it.each(['account switch', 'registration', 'invalid response'] as const)('locks Patrol after %s even with a verified session', async reason => {
    prepareNativeSession()
    shared.guardPermissions = ['patrol.self.view', 'actions.self.view']
    const { queryClient } = renderShell('/patrol')
    await screen.findByText('Open checkpoint')
    queryClient.setQueryData(['checkpoint-review', 'reviewer', 'training', ['prior']], ['prior'])
    queryClient.setQueryData(['patrol-visit-receipts', 'officer', 'prior', []], ['receipt'])
    if (reason === 'registration') shared.emergencyRegistrationError = new TypeError('Failed to fetch')
    else {
      shared.sessionContextError = new Error('Could not verify')
      if (reason === 'invalid response') shared.sessionContextFailureKind = 'compatibility'
      else shared.authGetSessionPromise = Promise.resolve({ data: { session: nativeSession('10000000-0000-4000-8000-000000000082') } })
    }
    await act(async () => { window.dispatchEvent(new Event('sygshift:session-context-refresh')) })
    expect(screen.queryByText('Open checkpoint')).toBeNull()
    expect(queryClient.getQueryData(['checkpoint-review', 'reviewer', 'training', ['prior']])).toBeUndefined()
    expect(queryClient.getQueryData(['patrol-visit-receipts', 'officer', 'prior', []])).toBeUndefined()
  })

  it('preserves the current checkpoint on a brief offline interruption, then closes on denial', async () => {
    prepareNativeSession()
    shared.guardPermissions = ['patrol.self.view', 'actions.self.view']
    renderShell('/patrol')
    await screen.findByText('Open checkpoint')
    const online = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false)
    try {
      shared.sessionContextError = new TypeError('Failed to fetch')
      await act(async () => { window.dispatchEvent(new Event('sygshift:session-context-refresh')) })
      expect(await screen.findByText(/workspace stays open while SygShift reconnects/)).toBeVisible()
      expect(screen.getByText('Open checkpoint')).toBeVisible()
      await act(async () => { window.dispatchEvent(new Event('sygshift:session-context-refresh')) })
      expect(screen.getByText('Open checkpoint')).toBeVisible()
      shared.testAccessDenied = true
      await act(async () => { window.dispatchEvent(new Event('sygshift:session-context-refresh')) })
      expect(await screen.findByRole('heading', { name: 'Secure access is temporarily unavailable' })).toBeVisible()
      expect(screen.queryByText('Open checkpoint')).toBeNull()
    } finally {
      online.mockRestore()
    }
  })

  it('keeps a shared patrol through a background restore outage but never past its token expiry', async () => {
    prepareSharedSession('platform')
    shared.guardPermissions = ['patrol.self.view', 'actions.self.view']
    const start = Date.now()
    const session = { ...nativeSession(), expires_at: Math.floor(start / 1000) + 300 }
    shared.authGetSessionPromise = Promise.resolve({ data: { session } })
    renderShell('/patrol')
    await screen.findByText('Open checkpoint')
    const now = vi.spyOn(Date, 'now').mockReturnValue(start)
    try {
      shared.hydrateError = new TypeError('Failed to fetch')
      shared.hydrateTransient = true
      shared.sessionContextError = new TypeError('Failed to fetch')
      for (const elapsed of [0, 185_000, 301_000]) {
        now.mockReturnValue(start + elapsed)
        await act(async () => { document.dispatchEvent(new Event('visibilitychange')) })
        if (elapsed < 300_000) expect(screen.getByText('Open checkpoint')).toBeVisible()
      }
      expect(screen.queryByText('Open checkpoint')).toBeNull()
      expect(await screen.findByRole('heading', { name: 'Secure access is temporarily unavailable' })).toBeVisible()
    } finally { now.mockRestore() }
  })

  it('cannot continually renew the offline checkpoint grace period with retries', async () => {
    prepareNativeSession()
    shared.guardPermissions = ['patrol.self.view', 'actions.self.view']
    renderShell('/patrol')
    await screen.findByText('Open checkpoint')
    const online = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false)
    const start = Date.now()
    const now = vi.spyOn(Date, 'now').mockReturnValue(start)
    try {
      shared.sessionContextError = new TypeError('Failed to fetch')
      for (const elapsed of [0, 51_000, 60_001, 180_000, 899_000, 900_001]) {
        now.mockReturnValue(start + elapsed)
        await act(async () => { window.dispatchEvent(new Event('sygshift:session-context-refresh')) })
        if (elapsed < 900_000) expect(screen.getByText('Open checkpoint')).toBeVisible()
      }
      expect(screen.queryByText('Open checkpoint')).toBeNull()
      expect(await screen.findByRole('heading', { name: 'Secure access is temporarily unavailable' })).toBeVisible()
    } finally {
      now.mockRestore()
      online.mockRestore()
    }
  })

  it('closes the workspace but preserves sign-in when centralized revalidation is transiently unavailable', async () => {
    prepareSharedSession('platform')
    renderShell('/')
    await screen.findByText('Platform home')
    vi.clearAllMocks()
    shared.sessionContextError = new Error('connection pool timeout')

    await act(async () => {
      window.dispatchEvent(new Event('sygshift:session-context-refresh'))
    })

    expect(await screen.findByRole('heading', { name: 'Secure access is temporarily unavailable' })).toBeInTheDocument()
    expect(screen.queryByText('Platform home')).not.toBeInTheDocument()
    expect(shared.activeAccessToken).toBe(accessToken)
    const { signOut } = await import('../data/auth')
    const { clearSharedIdentityServerSession } = await import('../lib/sharedIdentitySession')
    const { deactivateSharedIdentitySupabaseSession } = await import('../lib/supabase')
    expect(signOut).not.toHaveBeenCalled()
    expect(clearSharedIdentityServerSession).not.toHaveBeenCalled()
    expect(deactivateSharedIdentitySupabaseSession).not.toHaveBeenCalled()
  })

  it('cancels an older recovery timer when manual verification succeeds', async () => {
    prepareSharedSession('platform')
    const view = renderShell('/')
    expect(await screen.findByText('Platform home')).toBeInTheDocument()

    const sharedSession = await import('../lib/sharedIdentitySession')
    vi.mocked(sharedSession.sharedIdentityRecoveryDelayMs).mockReturnValueOnce(25)
    shared.sessionContextError = new Error('temporary central verification failure')
    await act(async () => {
      window.dispatchEvent(new Event('sygshift:session-context-refresh'))
    })
    expect(await screen.findByRole('heading', { name: 'Secure access is temporarily unavailable' })).toBeInTheDocument()

    const auth = await import('../data/auth')
    const getContext = vi.mocked(auth.getSessionContextWithSignal)
    shared.sessionContextError = null
    fireEvent.click(screen.getByRole('button', { name: 'Retry secure access' }))
    expect(await screen.findByText('Platform home')).toBeInTheDocument()
    const callsAfterRecovery = getContext.mock.calls.length

    await new Promise((resolve) => window.setTimeout(resolve, 50))
    expect(getContext).toHaveBeenCalledTimes(callsAfterRecovery)
    expect(screen.getByText('Platform home')).toBeInTheDocument()
    view.unmount()
  })

  it('does not open a verified workspace until the platform session registry accepts it', async () => {
    shared.emergencyRegistrationError = new Error('registry unavailable')
    prepareSharedSession('platform')
    renderShell('/')

    expect(await screen.findByRole('heading', { name: 'Secure access is temporarily unavailable' })).toBeInTheDocument()
    expect(screen.queryByText('Platform home')).not.toBeInTheDocument()
    expect(shared.activeAccessToken).toBe(accessToken)
    const { signOut } = await import('../data/auth')
    expect(signOut).not.toHaveBeenCalled()
  })

  it('preserves a native Auth session across a central context compatibility failure', async () => {
    shared.activeAccessToken = accessToken
    shared.sessionContextError = new Error('central context contract changed')
    shared.sessionContextFailureKind = 'compatibility'
    renderShell('/')

    expect(await screen.findByRole('heading', { name: 'Secure access is temporarily unavailable' })).toBeInTheDocument()
    expect(screen.queryByText('Platform home')).not.toBeInTheDocument()
    expect(shared.activeAccessToken).toBe(accessToken)
    const { signOut } = await import('../data/auth')
    expect(signOut).not.toHaveBeenCalled()
  })

  it('recovers a preserved login after a platform registry compatibility failure', async () => {
    shared.emergencyRegistrationError = new Error('registry response is from another compatible release')
    shared.emergencyRegistrationFailureKind = 'compatibility'
    prepareSharedSession('platform')
    renderShell('/')

    expect(await screen.findByRole('heading', { name: 'Secure access is temporarily unavailable' })).toBeInTheDocument()
    expect(shared.activeAccessToken).toBe(accessToken)

    shared.emergencyRegistrationError = null
    fireEvent.click(screen.getByRole('button', { name: 'Retry secure access' }))

    expect(await screen.findByText('Platform home')).toBeInTheDocument()
    const { signOut } = await import('../data/auth')
    expect(signOut).not.toHaveBeenCalled()
  })

  it('still destroys a native session when central context explicitly reports suspension', async () => {
    shared.activeAccessToken = accessToken
    shared.sessionContextError = new Error('access suspended')
    shared.sessionContextFailureKind = 'revoked'
    renderShell('/')

    expect(await screen.findByText('Native login')).toBeInTheDocument()
    const { signOut } = await import('../data/auth')
    expect(signOut).toHaveBeenCalledOnce()
    expect(screen.queryByRole('heading', { name: 'Secure access is temporarily unavailable' })).not.toBeInTheDocument()
  })

  it('still clears a shared session when the central registry explicitly reports revocation', async () => {
    shared.emergencyRegistrationError = new Error('access revoked')
    shared.emergencyRegistrationFailureKind = 'revoked'
    prepareSharedSession('platform')
    renderShell('/')

    expect(await screen.findByText('Native login')).toBeInTheDocument()
    const { clearSharedIdentityServerSession } = await import('../lib/sharedIdentitySession')
    expect(clearSharedIdentityServerSession).toHaveBeenCalledWith(accessToken)
    expect(shared.activeAccessToken).toBeNull()
  })

  it('purges private communication, time-off list and exact-row caches when the authenticated session ends', async () => {
    prepareSharedSession('platform')
    const { queryClient } = renderShell('/')
    await waitFor(() => expect(shared.authListeners.size).toBe(2))
    expect(await screen.findByText('Platform home')).toBeInTheDocument()

    const communicationsKey = ['client-communications', employeeId, 'workspace', 'all', '', 1, 20]
    const requiredActionKey = ['required-action-checkpoint', employeeId]
    const timeOffPageKey = ['time-off-request-page', employeeId, 1, '', 'all', 'history', 0, null]
    const timeOffExactKey = ['time-off-request-page', employeeId, 1, 'exact-action', 'selected-request']
    const callOffShiftsKey = ['urgent-call-off-shifts', employeeId]
    queryClient.setQueryData(communicationsKey, { privatePreview: 'Employee A message' })
    queryClient.setQueryData(requiredActionKey, { blocking: true, items: [{ title: 'Private employee action' }] })
    queryClient.setQueryData(timeOffPageKey, { items: [{ reason: 'Private leave reason' }] })
    queryClient.setQueryData(timeOffExactKey, { items: [{ reason: 'Private selected leave' }] })
    queryClient.setQueryData(callOffShiftsKey, { eligibleShifts: [{ siteName: 'Private assignment' }] })
    queryClient.setQueryData(['session-context'], { employeeId })
    queryClient.setQueryData(['unrelated-cache'], { retained: true })

    await act(async () => shared.authListener?.('SIGNED_OUT', null))

    expect(queryClient.getQueryData(communicationsKey)).toBeUndefined()
    expect(queryClient.getQueryData(requiredActionKey)).toBeUndefined()
    expect(queryClient.getQueryData(timeOffPageKey)).toBeUndefined()
    expect(queryClient.getQueryData(timeOffExactKey)).toBeUndefined()
    expect(queryClient.getQueryData(callOffShiftsKey)).toBeUndefined()
    expect(queryClient.getQueryData(['session-context'])).toBeUndefined()
    expect(queryClient.getQueryData(['unrelated-cache'])).toEqual({ retained: true })
  })
})

function prepareSharedSession(scope: 'platform' | 'sygsphere') {
  shared.scope = scope
  shared.hydrateResult = {
    accessToken,
    expiresAt: Math.floor(Date.now() / 1000) + 3600,
    refreshToken: 'refresh-token',
    scope,
  }
}

function prepareGuardCallOffTest() {
  const shiftId = '20000000-0000-4000-8000-000000000001'
  shared.activeAccessToken = accessToken
  shared.guardPermissions = ['actions.self.view', 'time.self.view', 'time.punch', 'accountability.report_call_off']
  shared.requiredActionBlocking = true
  shared.requiredActionItems = [{
    actionLabel: 'Review schedule',
    actionType: 'schedule',
    assignedAt: '2026-11-24T11:00:00Z',
    authoritativeVersion: 'schedule-v1',
    description: 'Please acknowledge your newly published schedule.',
    dueAt: null,
    id: '10000000-0000-4000-8000-000000000001',
    metadata: {},
    position: 1,
    priority: 'normal',
    responseKind: 'acknowledgment',
    route: '/my-documents',
    status: 'pending',
    title: 'Review published schedule',
    viewedAt: null,
  }]
  shared.loadShiftChoices.mockResolvedValue({
    employee: { timeZone: 'America/Los_Angeles' },
    operationalDate: '2026-11-25',
    eligibleShifts: [{
      assignmentId: '10000000-0000-4000-8000-000000000001',
      shiftId,
      startsAt: '2026-11-28T07:30:00Z',
      endsAt: '2026-11-28T15:30:00Z',
      timeZone: 'America/Denver',
      postName: 'Fixture patrol',
      siteName: 'Fixture site',
      requiresArmed: false,
    }],
  })
  HTMLDialogElement.prototype.showModal = vi.fn(function showModal(this: HTMLDialogElement) { this.open = true })
  HTMLDialogElement.prototype.close = vi.fn(function close(this: HTMLDialogElement) { this.open = false })
  return { shiftId }
}

function operationalAlert(
  title: string,
  overrides: Partial<OperationalWorkspaceFixture['alerts'][number]> = {},
): OperationalWorkspaceFixture['alerts'][number] {
  return {
    id: '10000000-0000-4000-8000-000000000001',
    alertType: 'employee_call_off',
    priority: 'urgent',
    title,
    summary: `${title} summary`,
    employeeId,
    shiftId: '20000000-0000-4000-8000-000000000001',
    directPath: '/time/operations',
    createdAt: '2026-10-05T10:00:00.000Z',
    acknowledgedAt: null,
    active: true,
    lifecycleStatus: 'active_operations',
    ...overrides,
  }
}

function announcementBanner(title: string): AnnouncementBanner {
  return {
    id: '30000000-0000-4000-8000-000000000001',
    title,
    message: 'Maintenance is in progress.',
    tone: 'urgent',
    ctaLabel: null,
    ctaHref: null,
    audience: 'all',
    audienceRoles: [],
    active: true,
    lifecycleStatus: 'active',
    startsAt: '2026-10-27T13:00:00.000Z',
    expiresAt: '2026-10-28T13:00:00.000Z',
    canceledAt: null,
    createdAt: '2026-10-27T13:00:00.000Z',
    updatedAt: '2026-10-27T13:00:00.000Z',
  }
}

function renderShell(initialEntry: string) {
  window.history.replaceState({}, '', initialEntry)
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const view = render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[initialEntry]}>
        <Routes>
          <Route element={<AppShell />}>
            <Route path="/" element={<div>Platform home</div>} />
            <Route path="/patrol" element={<dialog className="patrol-hit-dialog" open>Open checkpoint</dialog>} />
            <Route path="/patrol/route" element={<label>Visit note<input /></label>} />
            <Route path="/support" element={<label>Unsaved note<input /></label>} />
            <Route path="/actions" element={<div>Action Center workspace <Link to="/time">Attempt time route</Link><SygilantRelatedWork workflow="actions" /></div>} />
            <Route path="/hr/people/:employeeId" element={<div>Legacy employee editor</div>} />
            <Route path="/my-documents" element={<div>My Documents workspace</div>} />
            <Route path="/sygsphere" element={<div>SygSphere workspace <Link to="/time">Attempt time route</Link></div>} />
            <Route path="/time" element={<div>Time route</div>} />
            <Route element={<TimeWorkspace />}>
              <Route path="/time/my-time" element={<MyTimePage />} />
              <Route path="/time/team" element={<div>Team review workspace</div>} />
            </Route>
          </Route>
          <Route path="/account-security" element={<div>Account security</div>} />
          <Route path="/login" element={<div>Native login</div>} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  )
  return { ...view, queryClient }
}
