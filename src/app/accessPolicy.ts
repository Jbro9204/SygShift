import type { SessionContext } from '../data/auth'

export type PermissionCode = string

export interface RouteAccessPolicy {
  anyOf: readonly PermissionCode[]
}

export const documentStudioAccessPermission = 'documents.workspace.view' as const
export const operationsHomePermission = 'home.operations.view' as const
export const sygilantPlatformAccessPermission = 'apps.sygilant.access' as const

export const scheduleTeamViewPermissions = [
  'schedule.view',
  'scheduler.view',
  'scheduler.manage',
  'schedule.manage',
  'schedule.publish',
  'schedule.delete_shift',
  'schedule.override_warnings',
] as const

export const scheduleRoutePermissions = [
  'schedule.self.view',
  ...scheduleTeamViewPermissions,
] as const

export const patrolActivityReportPermissions = ['patrol.reports.view', 'patrol.manage'] as const

export const reportRoutePermissions = [
  'reports.view',
  'time.reports.view',
  'licensing.view',
  ...patrolActivityReportPermissions,
  'patrol.recovery.finance.view',
  'clients.activity.view',
  'clients.manage',
  'hr.reporting.view',
  'reports.account_activity.view',
] as const

export const routeAccessPolicies: Readonly<Record<string, RouteAccessPolicy>> = {
  '/': { anyOf: [] },
  '/home': { anyOf: [] },
  '/fire-watch': { anyOf: [sygilantPlatformAccessPermission] },
  '/open/fire-watch': { anyOf: [sygilantPlatformAccessPermission] },
  '/dashboard': { anyOf: [] },
  '/account': { anyOf: [] },
  '/account-security': { anyOf: [] },
  '/actions': { anyOf: ['actions.self.view'] },
  '/schedule': { anyOf: scheduleRoutePermissions },
  '/shift-confirmations': { anyOf: ['schedule.salary_shifts.manage'] },
  '/scheduler': { anyOf: ['scheduler.view', 'scheduler.manage', 'schedule.manage'] },
  '/events': { anyOf: ['events.view', 'events.manage', 'shift_pool.view', 'shift_pool.manage'] },
  '/time': { anyOf: ['time.self.view', 'time.punch', 'time.view', 'time.manage', 'time.export_payroll'] },
  '/time/tools': { anyOf: ['time.self.view', 'time.punch', 'time.view', 'time.manage'] },
  '/time/my-time': { anyOf: ['time.self.view', 'time.punch', 'time.manage'] },
  '/time/team': { anyOf: ['time.view', 'time.manage'] },
  '/time/on-duty': { anyOf: ['time.view', 'time.manage'] },
  '/time/review': { anyOf: ['time.view', 'time.manage', 'time.resolve_exceptions', 'time.export_payroll'] },
  '/time/exceptions': { anyOf: ['time.view', 'time.manage', 'time.resolve_exceptions', 'time.export_payroll'] },
  '/time/operations': { anyOf: ['time.view', 'time.manage', 'time.adjustments.review', 'accountability.view', 'accountability.manage'] },
  '/time/daily-review': { anyOf: ['time.view', 'time.manage', 'accountability.view', 'accountability.manage'] },
  '/time/accountability': { anyOf: ['accountability.view', 'accountability.manage'] },
  '/time/timecards': { anyOf: ['time.view', 'time.manage'] },
  '/time/payroll': { anyOf: ['time.view', 'time.manage', 'time.export_payroll'] },
  '/time/rules': { anyOf: ['time.manage', 'time.export_payroll'] },
  '/payroll': { anyOf: ['time.view', 'time.manage', 'time.export_payroll'] },
  '/payroll/review': { anyOf: ['time.view', 'time.manage', 'time.export_payroll'] },
  '/payroll/employees': { anyOf: ['time.view', 'time.manage', 'time.export_payroll'] },
  '/payroll/export': { anyOf: ['time.export_payroll'] },
  '/payroll/rules': { anyOf: ['time.manage', 'time.export_payroll'] },
  '/hr': { anyOf: ['hr.people.view', 'hr.people.manage'] },
  '/hr/people': { anyOf: ['hr.people.view', 'hr.people.manage'] },
  '/hr/people/:employeeId': { anyOf: ['hr.people.view', 'hr.people.manage'] },
  '/hr/documents': { anyOf: [documentStudioAccessPermission] },
  '/hr/documents/workflows': { anyOf: [documentStudioAccessPermission] },
  '/hr/automation': { anyOf: ['hr.automation.view'] },
  '/hr/recruiting': { anyOf: ['hr.recruiting.view'] },
  '/hr/onboarding': { anyOf: ['hr.onboarding.view'] },
  '/hr/leave': { anyOf: ['hr.leave.view'] },
  '/hr/benefits': { anyOf: ['hr.benefits.view'] },
  '/hr/compensation': { anyOf: ['hr.compensation.view'] },
  '/hr/talent-learning': { anyOf: ['hr.talent.view', 'hr.learning.view'] },
  '/hr/cases-compliance': { anyOf: ['hr.cases.view', 'hr.safety.view', 'hr.assets.view'] },
  '/hr/offboarding': { anyOf: ['hr.offboarding.view'] },
  '/hr/self-service': { anyOf: ['hr.self_service.view'] },
  '/hr/reporting': { anyOf: ['hr.reporting.view'] },
  '/hr/payroll-integration': { anyOf: ['hr.payroll_integration.view'] },
  '/my-documents': { anyOf: [] },
  '/hr/identity-readiness': { anyOf: ['hr.people.manage'] },
  '/people': { anyOf: ['directory.view', 'directory.edit_basic', 'availability.manage'] },
  '/employee-conversations': { anyOf: ['hr.conversations.view'] },
  '/licensing': { anyOf: [] },
  '/availability': { anyOf: ['availability.view', 'availability.manage'] },
  '/sites': { anyOf: ['sites.view', 'sites.manage'] },
  '/clients': { anyOf: ['clients.view', 'clients.manage'] },
  '/clients/:clientId': { anyOf: ['clients.view', 'clients.manage'] },
  '/patrol': { anyOf: ['patrol.self.view', 'patrol.view', 'patrol.manage', 'patrol.operations.view', 'patrol.routes.manage', 'patrol.assignments.manage'] },
  '/patrol/:patrolTab': { anyOf: ['patrol.self.view', 'patrol.view', 'patrol.manage', 'patrol.operations.view', 'patrol.routes.manage', 'patrol.assignments.manage'] },
  '/time-off': { anyOf: [] },
  '/requests': { anyOf: [] },
  '/announcements': { anyOf: ['announcements.send', 'announcements.banner.manage'] },
  '/notifications': { anyOf: [] },
  '/reports': { anyOf: reportRoutePermissions },
  '/reports/:reportKey': { anyOf: reportRoutePermissions },
  '/users': { anyOf: ['admin.users.view', 'admin.users.basic', 'admin.users.manage', 'admin.users.invite', 'admin.users.password_reset', 'admin.users.separate', 'admin.users.delete'] },
  '/access-control': { anyOf: ['admin.roles.view', 'admin.roles.manage'] },
  '/administration/access': { anyOf: ['admin.users.view', 'admin.users.basic', 'admin.users.manage', 'admin.users.invite', 'admin.users.password_reset', 'admin.users.separate', 'admin.users.delete', 'admin.roles.view', 'admin.roles.manage'] },
  '/system-operations': { anyOf: ['admin.maintenance.manage'] },
  '/support': { anyOf: [] },
  '/sygsphere': { anyOf: [] },
  '/tasks': { anyOf: [] },
}

const authenticatedLandingRouteCandidates = [
  '/',
  '/schedule',
  '/shift-confirmations',
  '/time',
  '/actions',
  '/patrol',
  '/hr',
  '/people',
  '/employee-conversations',
  '/licensing',
  '/availability',
  '/sites',
  '/clients',
  '/reports',
  '/administration/access',
  '/tasks',
  '/my-documents',
  '/account',
] as const

export function hasEffectivePermission(
  session: Pick<SessionContext, 'permissions'> | null | undefined,
  permission: PermissionCode,
): boolean {
  return Boolean(session?.permissions.includes(permission))
}

export function hasAnyEffectivePermission(
  session: Pick<SessionContext, 'permissions'> | null | undefined,
  permissions: readonly PermissionCode[],
): boolean {
  return permissions.some((permission) => hasEffectivePermission(session, permission))
}

export function canLaunchSygilantPlatform(
  session: Pick<SessionContext, 'permissions'> | null | undefined,
): boolean {
  return hasEffectivePermission(session, sygilantPlatformAccessPermission)
}

export function canAccessRoute(
  pathname: string,
  session: Pick<SessionContext, 'permissions'> | null | undefined,
): boolean {
  if (pathname === '/reports/shortNoticeCallOuts') {
    return hasEffectivePermission(session, 'hr.reporting.view')
  }
  if (pathname === '/reports/userAccountActivity') {
    return hasEffectivePermission(session, 'reports.account_activity.view')
  }
  const policyKey = pathname.startsWith('/patrol/')
    ? '/patrol/:patrolTab'
    : pathname.startsWith('/reports/')
    ? '/reports/:reportKey'
    : pathname.startsWith('/clients/')
      ? '/clients/:clientId'
    : pathname.startsWith('/hr/people/')
      ? '/hr/people/:employeeId'
      : pathname
  const policy = routeAccessPolicies[policyKey]
  if (!policy || !session) return false
  return policy.anyOf.length === 0 || hasAnyEffectivePermission(session, policy.anyOf)
}

export function resolveAuthorizedLandingRoute(
  session: Pick<SessionContext, 'permissions'> | null | undefined,
): string {
  // Home is intentionally available to every signed-in employee. A narrowly
  // scoped additive role still needs a useful landing page when it can manage
  // salaried shifts but has no separate Schedule permission.
  if (
    canAccessRoute('/shift-confirmations', session)
    && !canAccessRoute('/schedule', session)
  ) return '/shift-confirmations'
  return authenticatedLandingRouteCandidates.find((pathname) => canAccessRoute(pathname, session)) ?? '/account'
}
