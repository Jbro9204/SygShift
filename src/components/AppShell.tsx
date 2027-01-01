import { PeopleHandoff } from './PeopleHandoff'
import { RelatedWorkPermissions } from './relatedWorkPermissions'
import { isPeopleHandoff } from '../lib/peopleHandoff'
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { type QueryClient, useIsMutating, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, Navigate, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom'
import { ArrowLeft, BellRing, ChevronDown, ChevronsLeft, ChevronsRight, FileClock, Home, LogOut, Megaphone, Menu, Moon, ShieldAlert, ShieldCheck, Sun, X } from 'lucide-react'
import { homeNavigationItem, navigationGroups } from '../app/navigation'
import { isUrgentCallOffLocation } from '../app/urgentCallOff'
import {
  INTERNAL_NAVIGATION_STORAGE_KEY,
  internalHref,
  parseInternalHistory,
  previousInternalLocation,
  recordInternalLocation,
  type InternalNavigationEntry,
} from '../app/internalNavigation'
import { canAccessRoute, canLaunchSygilantPlatform, hasAnyEffectivePermission, resolveAuthorizedLandingRoute } from '../app/accessPolicy'
import { getActiveAnnouncementBanners, isCurrentBanner, type AnnouncementBanner } from '../data/announcements'
import { useAlertClock } from '../lib/useAlertClock'
import { getTimekeepingOperationsWorkspace, isOperationalAlertLive } from '../data/timeOperations'
import { getRequiredActionCheckpoint } from '../data/actionCenter'
import {
  isExplicitEmergencyPlatformSessionRevocationError,
  registerEmergencyPlatformSession,
} from '../data/emergencyAccessSession'
import {
  authSessionIdFromAccessToken,
  getSessionContextWithSignal,
  isExplicitSessionContextRevocationError,
  isSessionContextAccessDenied,
  isTransientSessionContextError,
  recordCompletedSignInWithRetry,
  SESSION_CONTEXT_REFRESH_EVENT,
  signOut,
  type SessionContext,
} from '../data/auth'
import { shouldShowPayrollExportReminder } from '../lib/payrollReminder'
import {
  activateSharedIdentitySupabaseSession,
  deactivateSharedIdentitySupabaseSession,
  getSupabaseClient,
  isActiveSupabaseClient,
  isConfirmedInvalidSharedIdentitySupabaseSessionError,
  isSupabaseConfigured,
  isTransientSharedIdentitySupabaseSessionError,
} from '../lib/supabase'
import { formatOperationalDateTime, lastCompletedPayrollWeek } from '../lib/time'
import { bindViewDateSelectionOwner, clearViewDateSelections } from '../lib/sessionViewDateSelection'
import { RecoveryContext, useRecoveryBinding } from '../hooks/useScopedRecovery'
import { clearScopedRecovery } from '../lib/scopedRecovery'
import { MaintenanceNotice, MaintenanceUnavailablePanel } from './MaintenanceNotice'
import { getMaintenanceStatus, maintenanceFeatureForPath } from '../data/maintenance'
import { deriveSystemServiceStatus, getSystemReadiness } from '../data/systemStatus'
import { getMyAccount, getMyAccountPhoto, type MyAccount } from '../data/myAccount'
import { applyTheme, getCurrentTheme, type SygShiftTheme } from '../lib/theme'
import { returnToVerifiedLaunch, workspaceMismatch, workspaceTheme } from '../lib/workspaceView'
import { SystemStatusIndicator } from './SystemStatusIndicator'
import { SupportHelpButton } from './SupportHelpButton'
import { SygSphereLauncher, SygSphereMobileLauncher } from './SygSphereLauncher'
import { SygilantLauncher } from './SygilantLauncher'
import { EndOfShiftLauncher } from './EndOfShiftLauncher'
import { SygTasksLauncher } from './SygTasksLauncher'
import { SygTasksAlarmHost } from './SygTasksAlarmHost'
import { OperationalTimeHeader } from './OperationalTimeHeader'
import { WorkspaceEntry } from './WorkspaceEntry'
import { HeaderNotificationButton } from './HeaderNotificationButton'
import { LiveNotifications } from './LiveNotifications'
import { PlatformPresenceReporter } from './PlatformPresenceReporter'
import { EmergencyAccessRevocationListener } from './EmergencyAccessRevocationListener'
import { RequiredActionsCheckpointNotice } from './RequiredActionsCheckpointNotice'
import { SygSphereCommunicationsRuntimeProvider } from './communications/SygSphereCommunicationsRuntime'
import { clearPushSession } from '../data/pushNotifications'
import { browserSignedOut, watchBrowserSignOut } from '../lib/browserSignOut'
import { clearSecurityKeySession } from '../lib/securityKeySession'
import { completedSignInRecordKind, isSygSpherePath, requiresSecurityCheckpoint, sharedIdentityScopeAllowsPath } from '../lib/securityCheckpoint'
import {
  publishSharedIdentityBrowserEvent,
  subscribeToSharedIdentityBrowserEvents,
} from '../lib/sharedIdentityBrowserSync'
import {
  clearSharedIdentitySession,
  clearSharedIdentityServerSession,
  getSharedIdentitySessionScope,
  hydrateSharedIdentitySession,
  isTransientSharedIdentitySessionRestoreError,
  sharedIdentityRecoveryDelayMs,
  sharedIdentityRefreshDelayMs,
  sharedIdentitySessionRestoreRetryAfterMs,
  shouldPreserveSharedIdentitySessionOnRestoreError,
} from '../lib/sharedIdentitySession'
import { workforceRoleLabel } from '../lib/workforceRoleAssignment'
import { captureIdentityVerificationActor, sessionScope, setIdentityVerificationAccessGeneration, setIdentityVerificationSurface } from '../lib/identityVerificationCoordinator'

const INACTIVITY_WARNING_MS = 55 * 60 * 1000
const INACTIVITY_LOGOUT_MS = 60 * 60 * 1000
const SESSION_ACTIVITY_STORAGE_PREFIX = 'sygshift.session.activity.v1'
const SESSION_ACTIVITY_THROTTLE_MS = 5_000
const SECURE_ACCESS_REQUEST_TIMEOUT_MS = 12_000
const TEST_ACCESS_REFRESH_MS = 15_000
const REQUIRED_ACTION_CHECKPOINT_TIMEOUT_MS = 8_000
const SIDEBAR_COLLAPSED_STORAGE_KEY = 'sygshift.sidebar.collapsed'
const SIDEBAR_GROUP_STORAGE_KEY = 'sygshift.sidebar.open-group'

class SecureAccessRequestTimeoutError extends Error {
  constructor() {
    super('The secure-access request timed out.')
    this.name = 'SecureAccessRequestTimeoutError'
  }
}

class SecureAccessRequestCancelledError extends Error {
  constructor() {
    super('The secure-access request was cancelled.')
    this.name = 'SecureAccessRequestCancelledError'
  }
}

class RequiredActionCheckpointTimeoutError extends Error {
  constructor() {
    super('The required-action check timed out.')
    this.name = 'RequiredActionCheckpointTimeoutError'
  }
}
const COMPACT_NAVIGATION_QUERY = '(max-width: 1280px), (max-width: 1366px) and (max-height: 800px)'
const SESSION_SCOPED_QUERY_ROOTS = [
  'time-off-request-page',
  'urgent-call-off-shifts',
  'support',
  'my-notifications',
  'open-opportunities',
  'notification-device-session',
  'notification-device-push',
  'required-action-checkpoint',
  'sygsphere',
  'client-communications',
  'work-email-delivery-pilot',
  'session-context',
  'test-account-access',
  'patrol-workspace',
  'patrol-release-readiness',
  'patrol-visit-receipts',
  'checkpoint-review',
] as const

function clearSessionScopedQueryCaches(queryClient: QueryClient) {
  for (const key of SESSION_SCOPED_QUERY_ROOTS) queryClient.removeQueries({ queryKey: [key] })
}

function sameWorkspaceAccess(previous: SessionContext, current: SessionContext): boolean {
  return previous.employeeId === current.employeeId
    && previous.accessGeneration === current.accessGeneration
    && previous.role === current.role
    && previous.mustChangePassword === current.mustChangePassword
    && previous.passwordChangedAt === current.passwordChangedAt
    && previous.mfaRequired === current.mfaRequired
    && previous.hasMfa === current.hasMfa
    && previous.mfaEnrolledAt === current.mfaEnrolledAt
    && previous.permissions.length === current.permissions.length
    && previous.permissions.every((permission) => current.permissions.includes(permission))
}

function compactNavigationMatches(): boolean {
  return typeof window.matchMedia === 'function' && window.matchMedia(COMPACT_NAVIGATION_QUERY).matches
}

function accountInitials(name: string): string {
  return name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part.charAt(0).toUpperCase())
    .join('') || 'SY'
}

type WorkspaceAlertEntry = {
  id: string
  title: string
  message: string
  tone: AnnouncementBanner['tone']
  icon: 'announcement' | 'payroll' | 'attendance'
  ctaHref: string | null
  ctaLabel: string | null
}

function canOpenNavigationItem(
  item: (typeof navigationGroups)[number]['items'][number],
  sessionContext: SessionContext | null,
): boolean {
  if (!isSupabaseConfigured) return true
  if (!sessionContext) return false
  return canAccessRoute(routePathFromHref(item.path), sessionContext)
}

function routePathFromHref(href: string): string {
  return href.split(/[?#]/, 1)[0] || '/'
}

function checkpointAllowsLocation(pathname: string, search: string): boolean {
  if (pathname === '/' || pathname === '/actions' || pathname === '/my-documents' || pathname === '/account-security') return true
  return isUrgentCallOffLocation(pathname, search)
}

async function getRequiredActionCheckpointWithinDeadline(signal: AbortSignal) {
  const controller = new AbortController()
  const interrupted = new Promise<never>((_resolve, reject) => {
    controller.signal.addEventListener('abort', () => {
      reject(controller.signal.reason instanceof Error
        ? controller.signal.reason
        : new RequiredActionCheckpointTimeoutError())
    }, { once: true })
  })
  const forwardCancellation = () => controller.abort(signal.reason)
  if (signal.aborted) forwardCancellation()
  else signal.addEventListener('abort', forwardCancellation, { once: true })

  const timeout = window.setTimeout(() => {
    controller.abort(new RequiredActionCheckpointTimeoutError())
  }, REQUIRED_ACTION_CHECKPOINT_TIMEOUT_MS)

  try {
    return await Promise.race([
      getRequiredActionCheckpoint(controller.signal),
      interrupted,
    ])
  } finally {
    window.clearTimeout(timeout)
    signal.removeEventListener('abort', forwardCancellation)
  }
}

function WorkspaceAlertStrip({ entries }: { entries: WorkspaceAlertEntry[] }) {
  const [selectedId, setSelectedId] = useState<string>()
  // Stay on the same notice through background refreshes and reordering. A
  // removed or expired notice immediately yields to the first remaining one.
  const index = Math.max(0, entries.findIndex((entry) => entry.id === selectedId))
  const current = entries[index]
  useEffect(() => { setSelectedId(current?.id) }, [current?.id])
  if (!current) return null
  const Icon = current.icon === 'payroll' ? FileClock : current.icon === 'attendance' ? BellRing : Megaphone
  return (
    <section aria-label="Workspace alerts" aria-live="polite" className="workspace-alert-stack">
      <div className={`workspace-alert-strip workspace-alert-strip--${current.tone}`}>
        <div className="workspace-alert-strip__icon"><Icon aria-hidden="true" size={24} /></div>
        <div className="workspace-alert-strip__copy">
          <strong>{current.title}</strong>
          <div className="workspace-alert-strip__ticker"><span>{current.message}</span></div>
        </div>
        {entries.length > 1 && (
          <button type="button" className="workspace-alert-strip__position"
            aria-label={`Alert ${index + 1} of ${entries.length}. Show next alert`}
            onClick={() => setSelectedId(entries[(index + 1) % entries.length].id)}>
            {index + 1}/{entries.length} →
          </button>
        )}
        {current.ctaHref && current.ctaLabel && (
          <Link className="workspace-alert-strip__action" to={current.ctaHref}>{current.ctaLabel}</Link>
        )}
      </div>
    </section>
  )
}

function HeaderAccount({ refreshVersion, sessionContext }: { refreshVersion: number; sessionContext: SessionContext }) {
  const [accountSummary, setAccountSummary] = useState<MyAccount | null>(null)
  const [accountPhotoUrl, setAccountPhotoUrl] = useState<string | null>(null)

  // This component is keyed to the employee and verified session. Keep their
  // existing avatar mounted until a refresh provides a replacement or removal.
  useEffect(() => {
    if (sessionContext.mustChangePassword) return
    let active = true
    void (async () => {
      try {
        const account = await getMyAccount()
        if (!active) return
        if (account.profile.employeeId !== sessionContext.employeeId) {
          setAccountSummary(null)
          setAccountPhotoUrl(null)
          return
        }
        setAccountSummary(account)
        const photo = account.profile.hasPhoto ? await getMyAccountPhoto() : null
        if (active) setAccountPhotoUrl(photo ? URL.createObjectURL(photo) : null)
      } catch {
        // Optional account details do not gate access. Retain this session's
        // last verified display if the refresh is temporarily unavailable.
      }
    })()
    return () => { active = false }
  }, [refreshVersion, sessionContext.employeeId, sessionContext.mustChangePassword])

  useEffect(() => () => {
    if (accountPhotoUrl) URL.revokeObjectURL(accountPhotoUrl)
  }, [accountPhotoUrl])

  return (
    <Link
      aria-label={`Open My Account for ${accountSummary?.employment.legalName ?? sessionContext.displayName}`}
      className="user-profile-control"
      to="/account"
    >
      <span className="user-menu__avatar">
        {accountPhotoUrl ? (
          <img
            alt={`Profile photo for ${accountSummary?.employment.legalName ?? sessionContext.displayName}`}
            src={accountPhotoUrl}
          />
        ) : (
          <span aria-hidden="true">{accountInitials(accountSummary?.employment.legalName ?? sessionContext.displayName)}</span>
        )}
      </span>
      <span className="user-profile-control__copy">
        <strong>{accountSummary?.employment.legalName ?? sessionContext.displayName}</strong>
        <span>{workforceRoleLabel(accountSummary?.employment.primaryRole) || 'Employee'} · @{sessionContext.username}</span>
      </span>
    </Link>
  )
}

export function AppShell() {
  const queryClient = useQueryClient()
  const [navigationOpen, setNavigationOpen] = useState(false)
  const [sidebarCollapsed, setSidebarCollapsed] = useState(() => window.localStorage.getItem(SIDEBAR_COLLAPSED_STORAGE_KEY) === 'true')
  const [compactNavigation, setCompactNavigation] = useState(compactNavigationMatches)
  const [openNavigationGroup, setOpenNavigationGroup] = useState(() => window.localStorage.getItem(SIDEBAR_GROUP_STORAGE_KEY) ?? 'Operations')
  const [sessionContext, setSessionContext] = useState<SessionContext | null>(null)
  const [authSessionId, setAuthSessionId] = useState<string | null>(null)
  const [authLoading, setAuthLoading] = useState(isSupabaseConfigured)
  const [differentWorkspace, setDifferentWorkspace] = useState(false)
  const [authMessage, setAuthMessage] = useState<string | null>(null)
  const [authRecoveryRequired, setAuthRecoveryRequired] = useState(false)
  const [authRecoveryRetrying, setAuthRecoveryRetrying] = useState(false)
  const [logoutWarningRemaining, setLogoutWarningRemaining] = useState<number | null>(null)
  const [accountRefreshVersion, setAccountRefreshVersion] = useState(0)
  const [theme, setTheme] = useState<SygShiftTheme>(getCurrentTheme)
  const activeMutationCount = useIsMutating()
  const location = useLocation()
  const verificationEmployeeId = sessionContext?.employeeId
  const verificationAccessGeneration = sessionContext?.accessGeneration
  useLayoutEffect(() => {
    setIdentityVerificationSurface(location.pathname, location.search)
  }, [location.pathname, location.search])
  useLayoutEffect(() => {
    if (!verificationEmployeeId || sessionContext?.mustChangePassword) return
    if (verificationEmployeeId && verificationAccessGeneration !== undefined) setIdentityVerificationAccessGeneration(verificationEmployeeId, verificationAccessGeneration)
    void captureIdentityVerificationActor().catch(() => undefined)
  }, [authSessionId, verificationEmployeeId, verificationAccessGeneration, sessionContext?.mustChangePassword])
  const internalHistoryRef = useRef<InternalNavigationEntry[]>(parseInternalHistory(window.sessionStorage.getItem(INTERNAL_NAVIGATION_STORAGE_KEY)))
  const authRecoveryRetryRef = useRef<(() => Promise<void>) | null>(null)
  const authSessionInvalidationRef = useRef<(() => void) | null>(null)
  const previousScrollRef = useRef(0)
  const navigate = useNavigate()
  const payrollReminderWeek = lastCompletedPayrollWeek()
  const showPayrollReminder = shouldShowPayrollExportReminder(sessionContext)
  const workspaceDataAllowed = Boolean(sessionContext && !sessionContext.mustChangePassword)
  const canViewOperationalAlerts = workspaceDataAllowed && canAccessRoute('/time/operations', sessionContext)
  const activeBannerQuery = useQuery({
    enabled: isSupabaseConfigured && workspaceDataAllowed,
    queryFn: getActiveAnnouncementBanners,
    queryKey: ['active-announcement-banners', verificationEmployeeId, verificationAccessGeneration],
    refetchInterval: 60_000,
  })
  const operationalAlertQuery = useQuery({
    enabled: isSupabaseConfigured && canViewOperationalAlerts,
    queryFn: () => {
      const today = new Date().toISOString().slice(0, 10)
      return getTimekeepingOperationsWorkspace(today, today)
    },
    queryKey: ['time-operations-shell-alerts', verificationEmployeeId, verificationAccessGeneration],
    refetchInterval: 30_000,
  })
  const maintenanceStatusQuery = useQuery({
    enabled: isSupabaseConfigured && workspaceDataAllowed,
    queryFn: getMaintenanceStatus,
    queryKey: ['maintenance-status'],
    refetchInterval: 30_000,
  })
  const readinessQuery = useQuery({
    enabled: isSupabaseConfigured && workspaceDataAllowed,
    queryFn: getSystemReadiness,
    queryKey: ['system-readiness'],
    refetchInterval: 30_000,
  })
  const requiredActionQuery = useQuery({
    enabled: isSupabaseConfigured && workspaceDataAllowed,
    queryFn: ({ signal }) => getRequiredActionCheckpointWithinDeadline(signal),
    queryKey: ['required-action-checkpoint', sessionContext?.employeeId],
    refetchInterval: 10_000,
    refetchOnWindowFocus: true,
    retry: false,
  })
  const requiredActionCheckpoint = requiredActionQuery.data ?? null
  const requiredActionCheckpointActive = Boolean(requiredActionCheckpoint?.blocking)
  const bannerNow = useAlertClock((activeBannerQuery.data ?? []).flatMap(item => [item.startsAt, item.expiresAt]),
    maintenanceStatusQuery.data?.serverTime, maintenanceStatusQuery.dataUpdatedAt) ?? new Date().toISOString()
  const operationalNow = useAlertClock((operationalAlertQuery.data?.alerts ?? []).map(item => item.liveUntil),
    operationalAlertQuery.data?.serverTimestamp, operationalAlertQuery.dataUpdatedAt)
  const workspaceAlerts = useMemo<WorkspaceAlertEntry[]>(() => {
    if (!workspaceDataAllowed) return []
    const announcementAlerts = (activeBannerQuery.data ?? [])
      .filter((banner) => banner.tone === 'urgent')
      .filter(banner => isCurrentBanner(banner, bannerNow))
      .map((banner) => {
        const ctaAllowed = Boolean(
          banner.ctaHref
          && sessionContext
          && canAccessRoute(routePathFromHref(banner.ctaHref), sessionContext),
        )
        return {
          id: banner.id,
          title: banner.title,
          message: banner.message,
          tone: banner.tone,
          icon: 'announcement' as const,
          ctaHref: ctaAllowed ? banner.ctaHref : null,
          ctaLabel: ctaAllowed ? banner.ctaLabel : null,
        }
      })

    const announcementLoadAlerts: WorkspaceAlertEntry[] = activeBannerQuery.isError
      && activeBannerQuery.data === undefined
      ? [{
          id: 'announcement-banner-load-failed',
          title: 'Banner alerts unavailable',
          message: 'Current banner alerts could not be verified. Refresh the page or try again shortly.',
          tone: 'urgent',
          icon: 'announcement',
          ctaHref: null,
          ctaLabel: null,
        }]
      : []

    const attendanceAlerts = (canViewOperationalAlerts ? operationalAlertQuery.data?.alerts ?? [] : [])
      .filter((alert) => (
        isOperationalAlertLive(alert, operationalNow)
        && !alert.acknowledgedAt
        && (alert.priority === 'urgent' || alert.priority === 'high')
      ))
      .flatMap((alert) => {
        const directPath = alert.directPath ?? '/time/operations'
        if (!sessionContext || !canAccessRoute(routePathFromHref(directPath), sessionContext)) return []
        return [{
          id: `attendance-${alert.id}`,
          title: alert.title,
          message: alert.summary,
          tone: 'urgent' as const,
          icon: 'attendance' as const,
          ctaHref: directPath,
          ctaLabel: 'Review alert',
        }]
      })
    const liveAlerts = [...attendanceAlerts, ...announcementAlerts, ...announcementLoadAlerts]

    if (!showPayrollReminder) return liveAlerts

    return [
      ...liveAlerts,
      {
        id: `payroll-export-reminder-${payrollReminderWeek.fromLabel}-${payrollReminderWeek.throughLabel}`,
        title: 'Payroll export reminder',
        message: `Review, lock, and export time for ${payrollReminderWeek.fromLabel} through ${payrollReminderWeek.throughLabel} so it can be sent to HR/Finance.`,
        tone: 'warning',
        icon: 'payroll',
        ctaHref: '/time',
        ctaLabel: 'Open Time & Attendance',
      },
    ]
  }, [activeBannerQuery.data, activeBannerQuery.isError, bannerNow, canViewOperationalAlerts, operationalAlertQuery.data?.alerts, operationalNow, payrollReminderWeek.fromLabel, payrollReminderWeek.throughLabel, sessionContext, showPayrollReminder, workspaceDataAllowed])

  const visibleNavigationGroups = navigationGroups
    .map((group) => ({
      ...group,
      items: group.items.filter((item) => {
        if (isPeopleHandoff(routePathFromHref(item.path)) || !canOpenNavigationItem(item, sessionContext)) return false
        if (!requiredActionCheckpointActive) return true
        return ['/actions', '/my-documents'].includes(routePathFromHref(item.path))
      }),
    }))
    .filter((group) => group.items.length > 0)
  const homeVisible = canOpenNavigationItem(homeNavigationItem, sessionContext)
  const activeNavigationGroup = visibleNavigationGroups.find((group) => group.items.some((item) => (
    routePathFromHref(item.path) === '/'
      ? location.pathname === '/'
      : location.pathname === routePathFromHref(item.path) || location.pathname.startsWith(`${routePathFromHref(item.path)}/`)
  )))?.label ?? null

  const activeMaintenance = maintenanceStatusQuery.data?.active[0] ?? null
  const upcomingMaintenance = maintenanceStatusQuery.data?.upcoming[0] ?? null
  const completedMaintenance = maintenanceStatusQuery.data?.recentlyCompleted[0] ?? null
  const systemServiceStatus = deriveSystemServiceStatus({
    configured: isSupabaseConfigured,
    maintenanceAccessModes: (maintenanceStatusQuery.data?.active ?? []).map((window) => window.accessMode),
    maintenanceError: maintenanceStatusQuery.isError,
    maintenancePending: maintenanceStatusQuery.isPending,
    readiness: readinessQuery.data,
    readinessError: readinessQuery.isError,
    readinessPending: readinessQuery.isPending,
  })
  const canOpenSystemOperations = Boolean(
    sessionContext && hasAnyEffectivePermission(sessionContext, ['admin.maintenance.manage']),
  )
  const canOpenSygilant = canLaunchSygilantPlatform(sessionContext)
  const routeMaintenanceFeature = maintenanceFeatureForPath(location.pathname)
  const unavailableRouteWindow = (maintenanceStatusQuery.data?.active ?? []).find((window) => {
    if (window.accessMode !== 'unavailable') return false
    if (location.pathname === '/time') return window.featureCodes.includes('time_clock')
    return routeMaintenanceFeature ? window.featureCodes.includes(routeMaintenanceFeature) : false
  }) ?? null

  const sharedIdentityScope = getSharedIdentitySessionScope()
  const sharedIdentityScopePermitsRoute = sharedIdentityScopeAllowsPath(location.pathname, sharedIdentityScope)
  const needsSecurityCheckpoint = requiresSecurityCheckpoint(
    sessionContext,
    location.pathname,
    sharedIdentityScope,
  )
  const isAccountSecurityRoute = location.pathname === '/account-security'
  const lacksRouteAccess = Boolean(
    sessionContext
      && !canAccessRoute(location.pathname, sessionContext),
  )
  const passwordRecoverySession = location.pathname === '/account-security'
    && new URLSearchParams(location.search).get('mode') === 'password-recovery'
  const completedSignInKind = passwordRecoverySession
    ? null
    : completedSignInRecordKind(sessionContext, location.pathname, sharedIdentityScope)
  const recoveryOwner = sessionContext && authSessionId && !authLoading && !needsSecurityCheckpoint
    && !passwordRecoverySession && !requiredActionCheckpointActive && !lacksRouteAccess
    && !isAccountSecurityRoute && sharedIdentityScopePermitsRoute && !requiredActionQuery.isPending
    ? JSON.stringify([sessionContext.employeeId, authSessionId, sessionContext.accessGeneration,
      sharedIdentityScope, sessionContext.role, [...sessionContext.permissions].sort()]) : ''
  const recovery = useRecoveryBinding(recoveryOwner, location.pathname)
  const relatedWorkPermissions = sessionContext && authSessionId && workspaceDataAllowed && !authLoading
    && canOpenSygilant && sharedIdentityScopePermitsRoute && !lacksRouteAccess && !isAccountSecurityRoute
    && !needsSecurityCheckpoint && requiredActionQuery.isSuccess && !requiredActionCheckpointActive
    ? sessionContext.permissions : []
  // Required actions deliberately keep the application UI and every outbound
  // communications control unavailable. The global runtime remains connected,
  // however, so an already-authorized employee can still receive a direct call
  // or listen to an authorized PTT channel while completing that checkpoint.
  const communicationsRuntimeEnabled = Boolean(
    sessionContext?.permissions.includes('sygsphere.comms.use')
    && !needsSecurityCheckpoint,
  )
  const withCommunicationsRuntime = (content: ReactNode) => (
    <SygSphereCommunicationsRuntimeProvider
      employeeId={sessionContext?.employeeId ?? null}
      enabled={communicationsRuntimeEnabled}
      permissions={sessionContext?.permissions ?? []}
    >
      <RecoveryContext.Provider value={recovery}>{content}</RecoveryContext.Provider>
    </SygSphereCommunicationsRuntimeProvider>
  )

  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return
    const mediaQuery = window.matchMedia(COMPACT_NAVIGATION_QUERY)
    const handleChange = (event: MediaQueryListEvent) => {
      setCompactNavigation(event.matches)
      if (!event.matches) setNavigationOpen(false)
    }
    setCompactNavigation(mediaQuery.matches)
    mediaQuery.addEventListener('change', handleChange)
    return () => mediaQuery.removeEventListener('change', handleChange)
  }, [])

  useEffect(() => {
    if (!isSupabaseConfigured || !completedSignInKind || !authSessionId) return
    const abortController = new AbortController()
    void recordCompletedSignInWithRetry(completedSignInKind, {
      signal: abortController.signal,
    }).catch((error: unknown) => {
      if (!abortController.signal.aborted) {
        console.error('Completed sign-in activity could not be recorded after retry.', error)
      }
    })
    return () => abortController.abort()
  }, [authSessionId, completedSignInKind, sessionContext?.employeeId])

  useEffect(() => {
    setNavigationOpen(false)
  }, [location.pathname])

  useEffect(() => {
    if (!activeNavigationGroup) return
    setOpenNavigationGroup(activeNavigationGroup)
    window.localStorage.setItem(SIDEBAR_GROUP_STORAGE_KEY, activeNavigationGroup)
  }, [activeNavigationGroup])

  useEffect(() => {
    const href = internalHref(location.pathname, location.search, location.hash)
    internalHistoryRef.current = recordInternalLocation(internalHistoryRef.current, href, previousScrollRef.current)
    window.sessionStorage.setItem(INTERNAL_NAVIGATION_STORAGE_KEY, JSON.stringify(internalHistoryRef.current))
    previousScrollRef.current = window.scrollY
  }, [location.hash, location.pathname, location.search])

  useEffect(() => {
    const captureScroll = () => { previousScrollRef.current = window.scrollY }
    window.addEventListener('scroll', captureScroll, { passive: true })
    return () => window.removeEventListener('scroll', captureScroll)
  }, [])

  useEffect(() => {
    applyTheme(theme, false)
  }, [theme])

  useEffect(() => {
    const follow = () => {
      const value = workspaceTheme()
      if (value) setTheme(value)
    }
    window.addEventListener('focus', follow)
    return () => window.removeEventListener('focus', follow)
  }, [])

  function handleInternalBack() {
    const currentHref = internalHref(location.pathname, location.search, location.hash)
    const result = previousInternalLocation(internalHistoryRef.current, currentHref)
    internalHistoryRef.current = result.entries
    window.sessionStorage.setItem(INTERNAL_NAVIGATION_STORAGE_KEY, JSON.stringify(result.entries))
    if (!result.target) {
      navigate('/')
      return
    }

    navigate(result.target.href)
    window.setTimeout(() => window.scrollTo({ top: result.target?.scrollY ?? 0 }), 0)
  }

  function toggleSidebarCollapsed() {
    setSidebarCollapsed((current) => {
      const next = !current
      window.localStorage.setItem(SIDEBAR_COLLAPSED_STORAGE_KEY, String(next))
      return next
    })
  }

  function toggleNavigationGroup(label: string) {
    setOpenNavigationGroup((current) => {
      const next = current === label ? '' : label
      window.localStorage.setItem(SIDEBAR_GROUP_STORAGE_KEY, next)
      return next
    })
  }

  function retrySecureAccess() {
    if (authRecoveryRetrying) return
    void authRecoveryRetryRef.current?.()
  }

  useEffect(() => {
    document.documentElement.toggleAttribute('data-sygshift-busy', activeMutationCount > 0)

    return () => {
      document.documentElement.removeAttribute('data-sygshift-busy')
    }
  }, [activeMutationCount])

  useEffect(() => {
    if (sessionContext) document.documentElement.setAttribute('data-sygshift-cursors', 'active')
    else document.documentElement.removeAttribute('data-sygshift-cursors')

    return () => {
      document.documentElement.removeAttribute('data-sygshift-cursors')
    }
  }, [sessionContext])

  useEffect(() => {
    type SessionLoadIntent = {
      notifyOtherTabs: boolean
      refreshAccountState: boolean
      restoreSharedSession: boolean
      showLoading: boolean
    }
    type SessionLoadFlightState = {
      currentIntent: SessionLoadIntent
      pendingIntent: SessionLoadIntent | null
    }

    let active = true
    let authSubscription: { unsubscribe: () => void } | null = null
    let activeSecureRequestController: AbortController | null = null
    let verifiedNativeSession: { scope: string; context: SessionContext; refreshCheckpoint: boolean } | null = null
    let sharedIdentityRefreshTimer: number | undefined
    let testWindow: { sessionId: string; stop: () => void } | null = null
    let sessionGeneration = 0
    let verifiedPatrolScope: string | null = null
    let checkpointGraceUntil: number | null = null
    let patrolExpiryTimer: number | undefined
    let sessionLoadInFlight: {
      generation: number
      promise: Promise<void>
      state: SessionLoadFlightState
    } | null = null
    let sessionContextRecoveryAttempt = 0
    let accountMismatch = false
    let sessionContextRecoveryTimer: number | undefined
    let sharedIdentityRecoveryAttempt = 0
    let sharedIdentityRecoveryTimer: number | undefined
    let unsubscribeSharedBrowserEvents: () => void = () => undefined

    if (!isSupabaseConfigured || browserSignedOut()) {
      setAuthLoading(false)
      setAuthRecoveryRequired(false)
      setSessionContext(null)
      return () => {
        active = false
      }
    }

    function clearSharedIdentityRefreshTimer() {
      if (sharedIdentityRefreshTimer) window.clearTimeout(sharedIdentityRefreshTimer)
      sharedIdentityRefreshTimer = undefined
    }

    function clearSessionContextRecoveryTimer(resetAttempt = false) {
      if (sessionContextRecoveryTimer) window.clearTimeout(sessionContextRecoveryTimer)
      sessionContextRecoveryTimer = undefined
      if (resetAttempt) sessionContextRecoveryAttempt = 0
    }

    function clearSharedIdentityRecoveryTimer(resetAttempt = false) {
      if (sharedIdentityRecoveryTimer) window.clearTimeout(sharedIdentityRecoveryTimer)
      sharedIdentityRecoveryTimer = undefined
      if (resetAttempt) sharedIdentityRecoveryAttempt = 0
    }

    function isCurrentSessionGeneration(generation: number): boolean {
      return active && generation === sessionGeneration && !browserSignedOut()
    }

    function clearPatrolGrace() {
      window.clearTimeout(patrolExpiryTimer)
      patrolExpiryTimer = undefined
      verifiedPatrolScope = null
      checkpointGraceUntil = null
    }

    function invalidateSessionLoads() {
      clearPatrolGrace()
      testWindow?.stop()
      testWindow = null
      verifiedNativeSession = null
      sessionGeneration += 1
      activeSecureRequestController?.abort(new SecureAccessRequestCancelledError())
      activeSecureRequestController = null
      sessionLoadInFlight = null
      clearSharedIdentityRefreshTimer()
      clearSessionContextRecoveryTimer(true)
      clearSharedIdentityRecoveryTimer(true)
      setAuthRecoveryRetrying(false)
    }

    authSessionInvalidationRef.current = invalidateSessionLoads

    // Only a server-confirmed test window has this timer. At cutoff hide the
    // workspace before waiting for a read: the administrator may have extended
    // access, and a delayed timer must never sign out a replacement account.
    function monitorTestWindow(context: SessionContext, sessionId: string | null, generation: number, started: number) {
      const limits = context.trainingWindow
      if (!limits) {
        if (testWindow && testWindow.sessionId === sessionId) throw new Error('Test access could not be verified.')
        testWindow?.stop()
        testWindow = null
        return
      }
      const duration = Date.parse(limits.until) - Date.parse(limits.serverTime)
      const deadline = started + duration
      const remaining = deadline - Date.now()
      if (!sessionId || !Number.isFinite(remaining) || remaining <= 0) throw new Error('Test access could not be verified.')
      testWindow?.stop()
      const current = () => testWindow === monitor && isCurrentSessionGeneration(generation)
      const closeAtDeadline = () => {
        if (!current()) return
        monitor.stop()
        clearSessionScopedQueryCaches(queryClient)
        setSessionContext(null)
        setAuthLoading(true)
        void loadSessionContext(true)
      }
      const checkOnResume = () => {
        if (!current() || document.visibilityState !== 'visible') return
        if (Date.now() >= deadline) closeAtDeadline()
        else void loadSessionContext(false)
      }
      const cutoff = window.setTimeout(closeAtDeadline, remaining)
      const refresh = remaining > TEST_ACCESS_REFRESH_MS
        ? window.setTimeout(() => { if (current()) void loadSessionContext(false) }, TEST_ACCESS_REFRESH_MS)
        : undefined
      const monitor = {
        sessionId,
        stop() {
          window.clearTimeout(cutoff)
          window.clearTimeout(refresh)
          document.removeEventListener('visibilitychange', checkOnResume)
          window.removeEventListener('pageshow', checkOnResume)
        },
      }
      testWindow = monitor
      document.addEventListener('visibilitychange', checkOnResume)
      window.addEventListener('pageshow', checkOnResume)
    }

    async function runSecureAccessRequest<T>(request: (signal: AbortSignal) => Promise<T>): Promise<T> {
      const controller = new AbortController()
      activeSecureRequestController = controller
      const timeout = window.setTimeout(() => {
        controller.abort(new SecureAccessRequestTimeoutError())
      }, SECURE_ACCESS_REQUEST_TIMEOUT_MS)
      const interrupted = new Promise<never>((_resolve, reject) => {
        controller.signal.addEventListener('abort', () => {
          reject(controller.signal.reason instanceof Error
            ? controller.signal.reason
            : new SecureAccessRequestCancelledError())
        }, { once: true })
      })
      try {
        return await Promise.race([request(controller.signal), interrupted])
      } finally {
        window.clearTimeout(timeout)
        if (activeSecureRequestController === controller) activeSecureRequestController = null
      }
    }

    function tearDownSharedIdentitySession(message: string | null, notifyOtherTabs: boolean) {
      invalidateSessionLoads()
      clearSharedIdentityRefreshTimer()
      clearSessionContextRecoveryTimer(true)
      clearSharedIdentityRecoveryTimer(true)
      clearSessionScopedQueryCaches(queryClient)
      deactivateSharedIdentitySupabaseSession()
      clearSharedIdentitySession()
      clearViewDateSelections()
      setAuthSessionId(null)
      clearScopedRecovery()
      setSessionContext(null)
      setAuthMessage(message)
      setAuthLoading(false)
      setAuthRecoveryRequired(false)
      if (notifyOtherTabs) publishSharedIdentityBrowserEvent('cleared')
    }

    function scheduleSharedIdentityRestore(accessToken: string) {
      if (!active) return
      clearSharedIdentityRefreshTimer()
      sharedIdentityRefreshTimer = window.setTimeout(() => {
        void loadSessionContext(false, true, true)
      }, sharedIdentityRefreshDelayMs(accessToken))
    }

    function scheduleSessionContextRecovery(restoreSharedSession: boolean) {
      if (!active) return
      if (sessionContextRecoveryTimer !== undefined) return
      const delayMs = sharedIdentityRecoveryDelayMs(sessionContextRecoveryAttempt, null)
      sessionContextRecoveryAttempt += 1
      sessionContextRecoveryTimer = window.setTimeout(() => {
        sessionContextRecoveryTimer = undefined
        void loadSessionContext(false, restoreSharedSession, restoreSharedSession)
      }, delayMs)
    }

    function scheduleSharedIdentityRecovery(retryAfterMs: number | null = null) {
      if (!active) return
      if (sharedIdentityRecoveryTimer !== undefined) return
      const delayMs = sharedIdentityRecoveryDelayMs(sharedIdentityRecoveryAttempt, retryAfterMs)
      sharedIdentityRecoveryAttempt += 1
      sharedIdentityRecoveryTimer = window.setTimeout(() => {
        sharedIdentityRecoveryTimer = undefined
        void loadSessionContext(false, true, true)
      }, delayMs)
    }

    function showTransientSecureAccessRecovery(message: string, verifyingExistingSession = false) {
      // A transient shared-session refresh is followed by getSession and
      // the normal scope/expiry checks. Don't erase the last verified scope
      // before those checks, or reset the original outage deadline.
      if (!verifyingExistingSession) clearPatrolGrace()
      setAuthMessage(message)
      setAuthRecoveryRequired(true)
      setAuthLoading(false)
    }

    function showTerminalSecureAccessFailure(message: string) {
      clearPatrolGrace()
      clearSessionContextRecoveryTimer(true)
      clearSharedIdentityRecoveryTimer(true)
      setAuthMessage(message)
      setAuthRecoveryRequired(false)
      setAuthLoading(false)
    }

    async function restoreSharedIdentitySession(
      notifyOtherTabs: boolean,
      generation: number,
    ): Promise<'missing' | 'preserved' | 'restored' | 'retrying' | 'stale'> {
      const previouslyShared = getSharedIdentitySessionScope() !== null
      let restored
      try {
        restored = await runSecureAccessRequest((signal) => hydrateSharedIdentitySession(signal))
      } catch (error) {
        if (!isCurrentSessionGeneration(generation)) return 'stale'
        const retryable = error instanceof SecureAccessRequestTimeoutError
          || (shouldPreserveSharedIdentitySessionOnRestoreError(error)
            && isTransientSharedIdentitySessionRestoreError(error))
        if (retryable) {
          scheduleSharedIdentityRecovery(sharedIdentitySessionRestoreRetryAfterMs(error))
          showTransientSecureAccessRecovery(
            'SygShift is reconnecting to your secure session. Your sign-in has been preserved.',
            previouslyShared,
          )
          return 'retrying'
        }
        showTerminalSecureAccessFailure(
          'The shared-session service returned an unexpected response. Your current sign-in has not been cleared.',
        )
        return 'preserved'
      }
      if (!isCurrentSessionGeneration(generation)) return 'stale'
      if (!restored) {
        if (previouslyShared) tearDownSharedIdentitySession(null, notifyOtherTabs)
        return 'missing'
      }
      if (restored.scope === 'sygsphere' && !isSygSpherePath(window.location.pathname)) {
        void clearSharedIdentityServerSession(restored.accessToken)
        tearDownSharedIdentitySession(null, notifyOtherTabs)
        return 'missing'
      }
      try {
        await runSecureAccessRequest((signal) => activateSharedIdentitySupabaseSession(
          restored.accessToken,
          restored.refreshToken,
          signal,
        ))
      } catch (error) {
        if (!isCurrentSessionGeneration(generation)) return 'stale'
        if (
          error instanceof SecureAccessRequestTimeoutError
          || isTransientSharedIdentitySupabaseSessionError(error)
        ) {
          scheduleSharedIdentityRecovery()
          showTransientSecureAccessRecovery(
            'SygShift is reconnecting to secure authentication services. Your sign-in has been preserved.',
            previouslyShared,
          )
          return 'retrying'
        }
        if (isConfirmedInvalidSharedIdentitySupabaseSessionError(error)) {
          void clearSharedIdentityServerSession(restored.accessToken)
          tearDownSharedIdentitySession(
            'Your secure shared session is no longer valid. Open SygShift from Sygilant again or sign in directly.',
            notifyOtherTabs,
          )
          return 'missing'
        }
        showTerminalSecureAccessFailure(
          'Secure authentication returned an unexpected response. Your current sign-in has not been cleared.',
        )
        return 'preserved'
      }
      if (!isCurrentSessionGeneration(generation)) return 'stale'
      clearSharedIdentityRecoveryTimer(true)
      scheduleSharedIdentityRestore(restored.accessToken)
      if (notifyOtherTabs) publishSharedIdentityBrowserEvent('updated')
      return 'restored'
    }

    async function performSessionContextLoad(
      generation: number,
      showLoading = true,
      restoreSharedSession = false,
      notifyOtherTabs = false,
      refreshAccountState = false,
    ) {
      if (!isCurrentSessionGeneration(generation)) return
      if (showLoading) setAuthLoading(true)
      setAuthMessage(null)

      let sharedRestoreOutcome: 'missing' | 'preserved' | 'restored' | 'retrying' | 'stale' = 'missing'
      if (restoreSharedSession) {
        sharedRestoreOutcome = await restoreSharedIdentitySession(notifyOtherTabs, generation)
      }
      if (!isCurrentSessionGeneration(generation) || sharedRestoreOutcome === 'stale') return

      let data
      try {
        const result = await runSecureAccessRequest(() => getSupabaseClient().auth.getSession())
        if (result.error) throw result.error
        data = result.data
      } catch (error) {
        if (!isCurrentSessionGeneration(generation)) return
        const sharedSessionExpected = getSharedIdentitySessionScope() !== null
          || sharedRestoreOutcome === 'preserved'
          || sharedRestoreOutcome === 'restored'
          || sharedRestoreOutcome === 'retrying'
        if (sharedSessionExpected && isConfirmedInvalidSharedIdentitySupabaseSessionError(error)) {
          void clearSharedIdentityServerSession()
          tearDownSharedIdentitySession(
            'Your secure shared session is no longer valid. Open SygShift from Sygilant again or sign in directly.',
            notifyOtherTabs,
          )
          return
        }
        verifiedNativeSession = null
        // A verified workspace may remain mounted only while revalidation is
        // pending. Once session acquisition has actually failed, protected
        // content closes before recovery or terminal handling is shown.
        clearSessionScopedQueryCaches(queryClient)
        setSessionContext(null)
        if (
          error instanceof SecureAccessRequestTimeoutError
          || isTransientSharedIdentitySupabaseSessionError(error)
        ) {
          scheduleSessionContextRecovery(sharedSessionExpected)
          showTransientSecureAccessRecovery(
            'SygShift is reconnecting to secure authentication services. Your sign-in has been preserved.',
          )
          return
        }
        showTerminalSecureAccessFailure(
          'Secure authentication returned an unexpected response. Your current sign-in has not been cleared.',
        )
        return
      }
      if (!isCurrentSessionGeneration(generation)) return
      const loadedSessionId = data.session ? authSessionIdFromAccessToken(data.session.access_token) : null
      setAuthSessionId(loadedSessionId)
      if (testWindow && testWindow.sessionId !== loadedSessionId) {
        testWindow.stop()
        testWindow = null
        clearSessionScopedQueryCaches(queryClient)
        setSessionContext(null)
      }

      if (!data.session) {
        verifiedNativeSession = null
        if (sharedRestoreOutcome === 'retrying') return
        if (sharedRestoreOutcome === 'preserved') {
          setAuthLoading(false)
          return
        }
        clearSessionScopedQueryCaches(queryClient)
        deactivateSharedIdentitySupabaseSession()
        clearSharedIdentitySession()
        clearViewDateSelections()
        clearScopedRecovery()
        setSessionContext(null)
        setAuthRecoveryRequired(false)
        setAuthLoading(false)
        return
      }

      const nativeScope = getSharedIdentitySessionScope() ? null : sessionScope(data.session, 'native')
      const currentScope = sessionScope(data.session, getSharedIdentitySessionScope() ?? 'native')
      // Check cold restores before rendering a cached employee. Never interrupt a running shift or form.
      if ((accountMismatch || (restoreSharedSession && showLoading)) && getSharedIdentitySessionScope() !== 'sygsphere') {
        const mismatch = await workspaceMismatch(data.session.user?.id ?? '')
        if (!isCurrentSessionGeneration(generation)) return
        accountMismatch = mismatch
        setDifferentWorkspace(mismatch)
        if (mismatch) {
          verifiedNativeSession = null
          clearSessionScopedQueryCaches(queryClient)
          setSessionContext(null)
          if (returnToVerifiedLaunch()) return
          setAuthLoading(false)
          return
        }
      }
      if (verifiedNativeSession && verifiedNativeSession.scope !== nativeScope) {
        // The active session can change between the browser event and getSession.
        verifiedNativeSession = null
        clearSessionScopedQueryCaches(queryClient)
        setAuthLoading(true)
        setSessionContext(null)
      }

      let registering = false
      try {
        const started = Date.now()
        const context = await runSecureAccessRequest(async (signal) => {
          const verifiedContext = await getSessionContextWithSignal(signal)
          registering = true
          await registerEmergencyPlatformSession(
            verifiedContext.accessGeneration,
            data.session.access_token,
            signal,
          )
          return verifiedContext
        })
        if (!isCurrentSessionGeneration(generation)) return
        monitorTestWindow(context, loadedSessionId, generation, started)
        clearSessionContextRecoveryTimer(true)
        if (verifiedNativeSession && !sameWorkspaceAccess(verifiedNativeSession.context, context)) {
          clearSessionScopedQueryCaches(queryClient)
        } else if (verifiedNativeSession?.refreshCheckpoint) {
          // Keep the last checkpoint visible while fetching the authoritative one.
          void queryClient.invalidateQueries(
            { queryKey: ['required-action-checkpoint', context.employeeId] },
            { cancelRefetch: false },
          )
        }
        verifiedNativeSession = nativeScope && !requiresSecurityCheckpoint(context, window.location.pathname, null)
          ? { scope: nativeScope, context, refreshCheckpoint: false }
          : null
        if (refreshAccountState) {
          setAccountRefreshVersion((current) => current + 1)
        }
        queryClient.setQueryData(['session-context'], context)
        bindViewDateSelectionOwner(context.employeeId)
        setSessionContext(context)
        clearPatrolGrace()
        verifiedPatrolScope = !requiresSecurityCheckpoint(context, window.location.pathname, null) ? currentScope : null
        setAuthMessage(null)
        setAuthRecoveryRequired(false)
      } catch (error) {
        if (!isCurrentSessionGeneration(generation)) return
        const wasShared = getSharedIdentitySessionScope() !== null
        const explicitlyRevoked = isExplicitSessionContextRevocationError(error)
          || isExplicitEmergencyPlatformSessionRevocationError(error)
        if (testWindow && testWindow.sessionId === loadedSessionId && isSessionContextAccessDenied(error)) {
          // An access denial closes this workspace. It is not a global logout
          // instruction and must not invalidate a newer sign-in in another tab.
          tearDownSharedIdentitySession('Test access has ended. Ask a System Admin to activate the account.', false)
          return
        }
        if (explicitlyRevoked) {
          if (wasShared) {
            void clearSharedIdentityServerSession(data.session.access_token)
            tearDownSharedIdentitySession(
              'Your access has been suspended. Contact an authorized administrator if access should be restored.',
              true,
            )
          } else {
            await signOut().catch(() => undefined)
            if (active && sessionGeneration === generation) {
              tearDownSharedIdentitySession('Your access has been suspended. Contact an authorized administrator if access should be restored.', false)
            }
            return
          }
          if (isCurrentSessionGeneration(generation)) {
            setSessionContext(null)
            setAuthRecoveryRequired(false)
            setAuthMessage('Your access has been suspended. Contact an authorized administrator if access should be restored.')
          }
          return
        }

        // Keep the mounted patrol (not a cached profile) during an extended
        // same-session network loss. Never grant grace for registry failures.
        const now = Date.now()
        const deadline = Math.min(checkpointGraceUntil ?? now + 15 * 60_000, (data.session.expires_at ?? Infinity) * 1000)
        const keepPatrol = !registering && !showLoading && currentScope !== null && now < deadline
          && currentScope === verifiedPatrolScope && !isSessionContextAccessDenied(error)
          && (isTransientSessionContextError(error) || error instanceof SecureAccessRequestTimeoutError
            || (error instanceof TypeError && (navigator.onLine === false || /failed to fetch|networkerror|load failed/i.test(error.message))))
          && /^\/patrol(?:\/|$)/.test(window.location.pathname)
        if (keepPatrol) {
          checkpointGraceUntil = deadline
          window.clearTimeout(patrolExpiryTimer)
          patrolExpiryTimer = window.setTimeout(() => {
            if (!active || checkpointGraceUntil !== deadline || currentScope !== verifiedPatrolScope) return
            verifiedNativeSession = null
            clearSessionScopedQueryCaches(queryClient)
            setSessionContext(null)
            showTransientSecureAccessRecovery('Reconnect to verify your session and continue your patrol.')
            scheduleSessionContextRecovery(wasShared)
          }, deadline - now)
          scheduleSessionContextRecovery(wasShared)
          setAuthMessage('Connection interrupted. The workspace stays open while SygShift reconnects.')
          return
        }
        verifiedNativeSession = null
        clearPatrolGrace()
        clearSessionScopedQueryCaches(queryClient)
        setSessionContext(null)
        scheduleSessionContextRecovery(wasShared)
        showTransientSecureAccessRecovery(
          'SygShift is reconnecting to centralized access services. Your sign-in is preserved, but the workspace remains closed until verification succeeds.',
        )
      } finally {
        if (isCurrentSessionGeneration(generation)) setAuthLoading(false)
      }
    }

    async function loadSessionContext(
      showLoading = true,
      restoreSharedSession = false,
      notifyOtherTabs = false,
      refreshAccountState = false,
    ): Promise<void> {
      const generation = sessionGeneration
      const requestedIntent = { notifyOtherTabs, refreshAccountState, restoreSharedSession, showLoading }
      if (sessionLoadInFlight?.generation === generation) {
        const state = sessionLoadInFlight.state
        const strongestIntent = state.pendingIntent
          ? mergeSessionLoadIntents(state.currentIntent, state.pendingIntent)
          : state.currentIntent
        if (!sessionLoadIntentCovers(strongestIntent, requestedIntent)) {
          state.pendingIntent = mergeSessionLoadIntents(strongestIntent, requestedIntent)
        }
        return sessionLoadInFlight.promise
      }
      const state: SessionLoadFlightState = {
        currentIntent: requestedIntent,
        pendingIntent: null,
      }
      const request = runSessionLoadFlight(generation, state)
      const inFlight = { generation, promise: request, state }
      sessionLoadInFlight = inFlight
      try {
        await request
      } finally {
        if (sessionLoadInFlight === inFlight) sessionLoadInFlight = null
      }
    }

    async function runSessionLoadFlight(
      generation: number,
      state: SessionLoadFlightState,
    ): Promise<void> {
      let intent = state.currentIntent
      while (isCurrentSessionGeneration(generation)) {
        state.currentIntent = intent
        await performSessionContextLoad(
          generation,
          intent.showLoading,
          intent.restoreSharedSession,
          intent.notifyOtherTabs,
          intent.refreshAccountState,
        )
        if (!isCurrentSessionGeneration(generation)) return
        const nextIntent = state.pendingIntent
        state.pendingIntent = null
        if (!nextIntent) return
        intent = nextIntent
      }
    }

    function mergeSessionLoadIntents(
      left: SessionLoadIntent,
      right: SessionLoadIntent,
    ): SessionLoadIntent {
      return {
        notifyOtherTabs: left.notifyOtherTabs || right.notifyOtherTabs,
        refreshAccountState: left.refreshAccountState || right.refreshAccountState,
        restoreSharedSession: left.restoreSharedSession || right.restoreSharedSession,
        showLoading: left.showLoading || right.showLoading,
      }
    }

    function sessionLoadIntentCovers(
      available: SessionLoadIntent,
      requested: SessionLoadIntent,
    ): boolean {
      return (!requested.notifyOtherTabs || available.notifyOtherTabs)
        && (!requested.refreshAccountState || available.refreshAccountState)
        && (!requested.restoreSharedSession || available.restoreSharedSession)
        && (!requested.showLoading || available.showLoading)
    }

    authRecoveryRetryRef.current = async () => {
      if (!active) return
      invalidateSessionLoads()
      setAuthRecoveryRetrying(true)
      try {
        await loadSessionContext(false, true, true)
      } finally {
        if (active) setAuthRecoveryRetrying(false)
      }
    }

    const unsubscribeSignOut = watchBrowserSignOut(() => {
      clearSecurityKeySession()
      tearDownSharedIdentitySession(null, false)
    })

    void (async () => {
      await loadSessionContext(true, true)
      if (!active || browserSignedOut()) return
      const authClient = getSupabaseClient()
      const { data: { subscription } } = authClient.auth.onAuthStateChange((_event, session) => {
        if (!isActiveSupabaseClient(authClient) || browserSignedOut()) return
        if (!session) {
          invalidateSessionLoads()
          clearSessionScopedQueryCaches(queryClient)
          void clearPushSession()
          if (!getSharedIdentitySessionScope()) clearSharedIdentitySession()
          deactivateSharedIdentitySupabaseSession()
          clearViewDateSelections()
          clearScopedRecovery()
          setAuthSessionId(null)
          setSessionContext(null)
          setAuthRecoveryRequired(false)
          setAuthLoading(false)
          return
        }

        if (getSharedIdentitySessionScope()) return
        setAuthSessionId(authSessionIdFromAccessToken(session.access_token))

        if (_event === 'SIGNED_IN') {
          // Returning to a tab can replay SIGNED_IN. The scope only selects the
          // loading UI: still verify access, platform registration and actions.
          if (verifiedNativeSession && sessionScope(session, 'native') === verifiedNativeSession.scope) {
            verifiedNativeSession.refreshCheckpoint = true
            void loadSessionContext(false)
            return
          }
          invalidateSessionLoads()
          clearSessionScopedQueryCaches(queryClient)
          setSessionContext(null)
          void loadSessionContext(true)
          return
        }

        // Token refreshes commonly occur when a user returns to a background tab.
        // Refresh permissions without replacing and unmounting the active workspace.
        void loadSessionContext(false)
      })
      authSubscription = subscription
    })()

    unsubscribeSharedBrowserEvents = subscribeToSharedIdentityBrowserEvents((action) => {
      if (browserSignedOut()) return
      if (action === 'cleared') {
        if (getSharedIdentitySessionScope()) {
          tearDownSharedIdentitySession(null, false)
        } else {
          invalidateSessionLoads()
          clearSharedIdentityRefreshTimer()
          clearSessionContextRecoveryTimer(true)
          clearSharedIdentityRecoveryTimer(true)
          clearSessionScopedQueryCaches(queryClient)
          setAuthRecoveryRequired(false)
          void loadSessionContext(true)
        }
        return
      }
      // Publishers use a short-lived BroadcastChannel, so this document can
      // receive its own update. Revalidate through the existing single-flight
      // queue without aborting a successful registration or republishing it.
      void loadSessionContext(false, true, false)
    })

    const restoreVisibleSharedSession = () => {
      if (document.visibilityState === 'visible' && getSharedIdentitySessionScope()) {
        void loadSessionContext(false, true, true)
      }
    }
    document.addEventListener('visibilitychange', restoreVisibleSharedSession)

    const refreshSecurityContext = () => {
      // Keep the currently verified workspace mounted while a background
      // authority refresh is pending. A completed failed verification still
      // closes the workspace in performSessionContextLoad.
      void loadSessionContext(false, false, false, true)
    }
    window.addEventListener(SESSION_CONTEXT_REFRESH_EVENT, refreshSecurityContext)
    const resumePatrol = () => {
      if (checkpointGraceUntil !== null) refreshSecurityContext()
    }
    window.addEventListener('online', resumePatrol)

    return () => {
      active = false
      window.removeEventListener('online', resumePatrol)
      clearPatrolGrace()
      testWindow?.stop()
      activeSecureRequestController?.abort(new SecureAccessRequestCancelledError())
      authRecoveryRetryRef.current = null
      authSessionInvalidationRef.current = null
      clearSharedIdentityRefreshTimer()
      clearSessionContextRecoveryTimer()
      clearSharedIdentityRecoveryTimer()
      authSubscription?.unsubscribe()
      unsubscribeSignOut()
      unsubscribeSharedBrowserEvents()
      document.removeEventListener('visibilitychange', restoreVisibleSharedSession)
      window.removeEventListener(SESSION_CONTEXT_REFRESH_EVENT, refreshSecurityContext)
    }
  }, [queryClient])

  async function handleSignOut() {
    authSessionInvalidationRef.current?.()
    setAuthMessage(null)
    setAuthLoading(true)
    try {
      await signOut()
      navigate('/login', { replace: true })
    } catch {
      navigate('/login', { replace: true, state: { message: 'Signed out on this browser. Server sign-out could not be confirmed.' } })
    } finally {
      clearSessionScopedQueryCaches(queryClient)
      setSessionContext(null)
      setAuthLoading(false)
    }
  }

  function handleEmergencyAccessRevoking() {
    authSessionInvalidationRef.current?.()
    clearSessionScopedQueryCaches(queryClient)
    setSessionContext(null)
    setAuthRecoveryRequired(false)
    setAuthLoading(false)
    setAuthMessage('Your access has been suspended. Contact an authorized administrator if access should be restored.')
    navigate('/login', { replace: true })
  }

  async function handleEmergencyAccessRevoked() {
    try {
      await signOut()
    } catch {
      // Local session state is cleared in signOut even when the remote session is already gone.
    }
    setAuthMessage('Your access has been suspended. Contact an authorized administrator if access should be restored.')
    navigate('/login', { replace: true })
  }

  // Automatic test verification is not user activity.
  const activityScope = sessionContext?.trainingWindow ? authSessionId : sessionContext
  useEffect(() => {
    if (!isSupabaseConfigured || !sessionContext?.employeeId) {
      setLogoutWarningRemaining(null)
      return
    }

    let warningTimer: number | undefined
    let logoutTimer: number | undefined
    let countdownTimer: number | undefined
    let logoutAt = Date.now() + INACTIVITY_LOGOUT_MS
    let lastLocalActivityAt = 0
    let lastSharedActivityWriteAt = 0
    const sharedActivityKey = `${SESSION_ACTIVITY_STORAGE_PREFIX}:${sessionContext.employeeId}`

    const clearTimers = () => {
      if (warningTimer) window.clearTimeout(warningTimer)
      if (logoutTimer) window.clearTimeout(logoutTimer)
      if (countdownTimer) window.clearInterval(countdownTimer)
    }

    const autoSignOut = async () => {
      clearTimers()
      setLogoutWarningRemaining(null)
      authSessionInvalidationRef.current?.()
      try {
        await signOut()
      } catch {
        // Explicit local sign-out remains in force while the server is unavailable.
      } finally {
        clearSessionScopedQueryCaches(queryClient)
        setSessionContext(null)
        navigate('/login', { replace: true, state: { reason: 'inactive' } })
      }
    }

    const startTimers = (activityAt: number) => {
      clearTimers()
      setLogoutWarningRemaining(null)
      const now = Date.now()
      logoutAt = activityAt + INACTIVITY_LOGOUT_MS
      const warningDelay = Math.max(0, activityAt + INACTIVITY_WARNING_MS - now)
      const logoutDelay = Math.max(0, logoutAt - now)
      const showWarning = () => {
        setLogoutWarningRemaining(Math.max(0, Math.ceil((logoutAt - Date.now()) / 1000)))
        countdownTimer = window.setInterval(() => {
          setLogoutWarningRemaining(Math.max(0, Math.ceil((logoutAt - Date.now()) / 1000)))
        }, 1000)
      }
      if (warningDelay === 0) showWarning()
      else warningTimer = window.setTimeout(showWarning, warningDelay)
      logoutTimer = window.setTimeout(() => {
        void autoSignOut()
      }, logoutDelay)
    }

    const handleActivity = () => {
      if (document.visibilityState === 'hidden') return
      const now = Date.now()
      if (now - lastLocalActivityAt < 1_000) return
      lastLocalActivityAt = now
      startTimers(now)
      if (now - lastSharedActivityWriteAt < SESSION_ACTIVITY_THROTTLE_MS) return
      lastSharedActivityWriteAt = now
      try { window.localStorage.setItem(sharedActivityKey, String(now)) } catch { /* This tab still retains its own timer. */ }
    }

    const handleSharedActivity = (event: StorageEvent) => {
      if (event.key !== sharedActivityKey || !event.newValue) return
      const activityAt = Number(event.newValue)
      const now = Date.now()
      if (!Number.isFinite(activityAt) || activityAt <= 0 || activityAt > now + 5_000) return
      startTimers(Math.min(activityAt, now))
    }

    const events: Array<keyof WindowEventMap> = ['keydown', 'mousedown', 'mousemove', 'scroll', 'touchstart', 'wheel']
    for (const event of events) window.addEventListener(event, handleActivity, { passive: true })
    document.addEventListener('visibilitychange', handleActivity)
    window.addEventListener('storage', handleSharedActivity)
    handleActivity()

    return () => {
      clearTimers()
      for (const event of events) window.removeEventListener(event, handleActivity)
      document.removeEventListener('visibilitychange', handleActivity)
      window.removeEventListener('storage', handleSharedActivity)
    }
  }, [navigate, queryClient, sessionContext?.employeeId, activityScope])

  if (authLoading) {
    return (
      <main className="security-page">
        <section className="security-card security-card--compact" role="status">
          <ShieldCheck aria-hidden="true" size={36} />
          <h1>Checking secure access…</h1>
          <p>SygShift is verifying your session before opening the workspace.</p>
        </section>
      </main>
    )
  }

  if (isSupabaseConfigured && authRecoveryRequired && !sessionContext) {
    return (
      <main className="security-page">
        <section className="security-card" role="alert">
          <ShieldAlert aria-hidden="true" size={36} />
          <h1>Secure access is temporarily unavailable</h1>
          <p>{authMessage ?? 'Your sign-in is still protected, but SygShift could not verify your account services. The workspace remains closed until that verification succeeds.'}</p>
          <p>SygShift will keep retrying safely in the background. You can also retry now without signing in again.</p>
          <div className="security-card__actions">
            <button className="primary-action" disabled={authRecoveryRetrying} onClick={retrySecureAccess} type="button">
              {authRecoveryRetrying ? 'Retrying secure access…' : 'Retry secure access'}
            </button>
          </div>
        </section>
      </main>
    )
  }

  if (isSupabaseConfigured && differentWorkspace && !sessionContext) {
    return <main className="security-page"><section className="security-card security-card--compact" role="alert">
      <h1>Open the right account</h1>
      <p>The saved account differs from the one in Sygilant. Confirm your account before opening employee records.</p>
      <a className="primary-action" href="https://sygilant.us/apps/sygshift">Continue through Sygilant</a>
      <button type="button" className="secondary-button" onClick={() => void handleSignOut()}>Sign out of both systems</button>
    </section></main>
  }

  if (isSupabaseConfigured && !sessionContext) {
    return <WorkspaceEntry />
  }

  if (isSupabaseConfigured && !sharedIdentityScopePermitsRoute) {
    return <Navigate to="/sygsphere" replace />
  }

  if (isSupabaseConfigured && needsSecurityCheckpoint && !isAccountSecurityRoute) {
    return <Navigate to="/account-security" replace state={{ from: location }} />
  }

  if (isSupabaseConfigured && sessionContext && !needsSecurityCheckpoint && requiredActionQuery.isPending) {
    return withCommunicationsRuntime(
      <main className="security-page">
        <section className="security-card security-card--compact" role="status">
          <ShieldCheck aria-hidden="true" size={36} />
          <h1>Checking required actions…</h1>
          <p>SygShift is checking your current schedules, notices, training, and documents before opening the workspace.</p>
        </section>
      </main>
    )
  }

  if (isSupabaseConfigured && requiredActionCheckpointActive && !checkpointAllowsLocation(location.pathname, location.search)) {
    return withCommunicationsRuntime(<Navigate to="/actions?checkpoint=required" replace state={{ from: location }} />)
  }

  if (isSupabaseConfigured && lacksRouteAccess) {
    return withCommunicationsRuntime(<Navigate to={resolveAuthorizedLandingRoute(sessionContext)} replace />)
  }

  return withCommunicationsRuntime(
      <div className={`app-shell${sidebarCollapsed && !compactNavigation ? ' app-shell--sidebar-collapsed' : ''}${compactNavigation ? ' app-shell--compact-navigation' : ''}${isSygSpherePath(location.pathname) ? ' app-shell--sygsphere' : ''}${requiredActionCheckpointActive ? ' app-shell--required-actions' : ''}`}>
      <a className="skip-link" href="#main-content">
        Skip to main content
      </a>

      <button
        aria-controls="primary-navigation"
        aria-expanded={navigationOpen}
        aria-label="Open navigation"
        className="mobile-menu-button"
        onClick={() => setNavigationOpen(true)}
        type="button"
      >
        <Menu aria-hidden="true" size={24} />
      </button>

      <div
        aria-hidden="true"
        className={navigationOpen ? 'navigation-scrim navigation-scrim--visible' : 'navigation-scrim'}
        onClick={() => setNavigationOpen(false)}
      />

      <aside
        className={`${navigationOpen ? 'sidebar sidebar--open' : 'sidebar'}${sidebarCollapsed && !compactNavigation ? ' sidebar--collapsed' : ''}`}
        id="primary-navigation"
      >
        <div className="sidebar-brand">
          <img src="/brand/sygshift-logo.png" alt="SygShift" />
          <button
            aria-label="Close navigation"
            className="sidebar-close"
            onClick={() => setNavigationOpen(false)}
            type="button"
          >
            <X aria-hidden="true" size={24} />
          </button>
          <button
            aria-label={sidebarCollapsed ? 'Expand navigation' : 'Collapse navigation'}
            className="sidebar-collapse"
            onClick={toggleSidebarCollapsed}
            title={sidebarCollapsed ? 'Expand navigation' : 'Collapse navigation'}
            type="button"
          >
            {sidebarCollapsed ? <ChevronsRight aria-hidden="true" size={18} /> : <ChevronsLeft aria-hidden="true" size={18} />}
          </button>
        </div>

        <nav aria-label="Primary navigation" className="sidebar-navigation">
          <div className="sidebar-primary-actions">
            <button className="navigation-link navigation-link--button" onClick={handleInternalBack} title="Back" type="button">
              <ArrowLeft aria-hidden="true" size={20} strokeWidth={1.8} />
              <span>Back</span>
            </button>
            {homeVisible ? (
              <NavLink
                className={({ isActive }) => isActive ? 'navigation-link navigation-link--active' : 'navigation-link'}
                end
                title="Home"
                to="/"
              >
                <Home aria-hidden="true" size={20} strokeWidth={1.8} />
                <span>Home</span>
              </NavLink>
            ) : null}
            {sessionContext?.role === 'guard' && sharedIdentityScope !== 'sygsphere' && relatedWorkPermissions.includes('reports.submit')
              ? <EndOfShiftLauncher key={recoveryOwner} /> : null}
          </div>
          {visibleNavigationGroups.map((group) => (
            <div className="navigation-group" key={group.label}>
              <button
                aria-expanded={openNavigationGroup === group.label}
                className="navigation-group__toggle"
                onClick={() => toggleNavigationGroup(group.label)}
                title={group.label}
                type="button"
              >
                <span>{group.label}</span>
                <ChevronDown aria-hidden="true" size={17} />
              </button>
              <div className={openNavigationGroup === group.label ? 'navigation-group__items navigation-group__items--open' : 'navigation-group__items'}>
              {group.items.map((item) => {
                const Icon = item.icon
                return (
                  <NavLink
                    className={({ isActive }) => {
                      const queryMatches = item.path.includes('?')
                        ? location.pathname === routePathFromHref(item.path) && location.search === `?${item.path.split('?')[1]}`
                        : isActive
                      return queryMatches ? 'navigation-link navigation-link--active' : 'navigation-link'
                    }}
                    end={item.path === '/'}
                    key={item.path}
                    title={item.label}
                    to={item.path}
                  >
                    <Icon aria-hidden="true" size={20} strokeWidth={1.8} />
                    <span>{item.label}</span>
                  </NavLink>
                )
              })}
              </div>
            </div>
          ))}
        </nav>

        <div className="sidebar-utilities">
          {sessionContext && !needsSecurityCheckpoint && !requiredActionCheckpointActive && sharedIdentityScopeAllowsPath('/tasks', sharedIdentityScope) ? <SygTasksLauncher /> : null}
          {sessionContext && !needsSecurityCheckpoint && !requiredActionCheckpointActive && canOpenSygilant ? <SygilantLauncher /> : null}
          {sessionContext && !needsSecurityCheckpoint && !requiredActionCheckpointActive ? <SygSphereLauncher employeeId={sessionContext.employeeId} /> : null}
          {sessionContext && !needsSecurityCheckpoint && !requiredActionCheckpointActive ? <PlatformPresenceReporter /> : null}
          <SupportHelpButton />
          <SystemStatusIndicator canOpenOperations={canOpenSystemOperations} status={systemServiceStatus} />
        </div>
      </aside>

      <div className="workspace">
        <OperationalTimeHeader
          mobileAction={sessionContext && !needsSecurityCheckpoint && !requiredActionCheckpointActive && !isSygSpherePath(location.pathname)
            ? <SygSphereMobileLauncher employeeId={sessionContext.employeeId} /> : null}
          accountControls={sessionContext ? (
            <div className="user-menu">
              <div aria-label="Appearance" className="theme-switcher" role="group">
                <button
                  aria-label="Use light mode"
                  aria-pressed={theme === 'light'}
                  className="theme-switcher__button"
                  onClick={() => {
                    applyTheme('light')
                    setTheme('light')
                  }}
                  title="Light mode"
                  type="button"
                >
                  <span><Sun aria-hidden="true" size={17} /></span>
                </button>
                <button
                  aria-label="Use dark mode"
                  aria-pressed={theme === 'dark'}
                  className="theme-switcher__button"
                  onClick={() => {
                    applyTheme('dark')
                    setTheme('dark')
                  }}
                  title="Dark mode"
                  type="button"
                >
                  <span><Moon aria-hidden="true" size={17} /></span>
                </button>
              </div>
              <span aria-hidden="true" className="user-menu__divider" />
              <HeaderNotificationButton enabled={workspaceDataAllowed} />
              <span aria-hidden="true" className="user-menu__divider" />
              <HeaderAccount
                key={`${sessionContext.employeeId}:${authSessionId}:${sessionContext.accessGeneration}:${sharedIdentityScope}:${sessionContext.role}:${needsSecurityCheckpoint}`}
                refreshVersion={accountRefreshVersion}
                sessionContext={sessionContext}
              />
              <button
                aria-label="Sign Out"
                className="user-menu__icon-button"
                onClick={handleSignOut}
                title="Sign Out"
                type="button"
              >
                <span><LogOut aria-hidden="true" size={17} /></span>
              </button>
            </div>
          ) : null}
          employeeTimeZone={sessionContext?.timeZone}
          serverTimestamp={maintenanceStatusQuery.data?.serverTime}
        />

        {sessionContext?.trainingWindow && (
          <div className="shell-alert shell-alert--warning" role="status">
            Test account · Access ends {formatOperationalDateTime(sessionContext.trainingWindow.until, {
              includeTimeZoneName: true, timeZone: sessionContext.timeZone,
            })}
          </div>
        )}
        {authMessage ? (
          <div className="shell-alert" role="alert">
            {authMessage}
          </div>
        ) : null}

        {requiredActionQuery.isError ? (
          <div className="shell-alert shell-alert--warning" role="alert">
            Required actions could not be refreshed. Your verified workspace remains available, protected access is unchanged, and SygShift will retry automatically.
            <button className="secondary-button secondary-button--small" onClick={() => void requiredActionQuery.refetch()} type="button">Retry check</button>
          </div>
        ) : null}

        {logoutWarningRemaining !== null ? (
          <div className="shell-alert shell-alert--warning" role="alert">
            You will be signed out for inactivity in {Math.ceil(logoutWarningRemaining / 60)} minute
            {Math.ceil(logoutWarningRemaining / 60) === 1 ? '' : 's'}. Move, tap, or type to stay signed in.
          </div>
        ) : null}

        <MaintenanceNotice active={activeMaintenance} completed={completedMaintenance} upcoming={upcomingMaintenance} />

        <WorkspaceAlertStrip entries={workspaceAlerts} />
        <div id="sygsphere-voice-notice" />
        {sessionContext ? (
          <EmergencyAccessRevocationListener
            onRevoked={handleEmergencyAccessRevoked}
            onRevoking={handleEmergencyAccessRevoking}
          />
        ) : null}
        {sessionContext && !needsSecurityCheckpoint && !requiredActionCheckpointActive ? <LiveNotifications key={sessionContext.employeeId} employeeId={sessionContext.employeeId} username={sessionContext.username} /> : null}
        {sessionContext && !needsSecurityCheckpoint && !requiredActionCheckpointActive && sharedIdentityScopeAllowsPath('/tasks', sharedIdentityScope) ? <SygTasksAlarmHost employeeId={sessionContext.employeeId} /> : null}

        <main id="main-content" tabIndex={-1}>
          {requiredActionCheckpoint ? <RequiredActionsCheckpointNotice checkpoint={requiredActionCheckpoint} /> : null}
          {unavailableRouteWindow ? <MaintenanceUnavailablePanel window={unavailableRouteWindow} />
            : isPeopleHandoff(location.pathname) ? <PeopleHandoff permissions={sessionContext?.permissions} />
              : <RelatedWorkPermissions.Provider value={relatedWorkPermissions}>
                <Outlet />
              </RelatedWorkPermissions.Provider>}
        </main>
      </div>
      </div>
  )
}
