import { canAccessRoute } from '../app/accessPolicy'

export function isPeopleHandoff(path: string) {
  return /^\/hr(?:\/|$)/i.test(path)
}

// Each target is mounted under Sygilant's own HR permission boundary. Never append
// the incoming path, search parameters, record IDs, or fragment to the destination.
const employeeFiles = { label: 'Employee files', href: 'https://sygilant.us/hr/people' }
const paired = new Map([
  ['/hr/people', employeeFiles],
  ['/hr/documents', { label: 'Documents', href: 'https://sygilant.us/hr/documents' }],
  ['/hr/documents/workflows', { label: 'Document assignments', href: 'https://sygilant.us/hr/documents/workflows' }],
  ['/hr/recruiting', { label: 'Recruiting', href: 'https://sygilant.us/hr/recruiting' }],
  ['/hr/onboarding', { label: 'Onboarding', href: 'https://sygilant.us/hr/onboarding' }],
  ['/hr/leave', { label: 'Leave', href: 'https://sygilant.us/hr/leave' }],
  ['/hr/benefits', { label: 'Benefits', href: 'https://sygilant.us/hr/benefits' }],
  ['/hr/compensation', { label: 'Compensation', href: 'https://sygilant.us/hr/compensation' }],
  ['/hr/cases-compliance', { label: 'Cases, safety & assets', href: 'https://sygilant.us/hr/cases-compliance' }],
  ['/hr/offboarding', { label: 'Offboarding & rehire', href: 'https://sygilant.us/hr/offboarding' }],
  ['/hr/self-service', { label: 'Employee requests', href: 'https://sygilant.us/hr/self-service' }],
  ['/hr/reporting', { label: 'HR Reporting', href: 'https://sygilant.us/hr/reporting' }],
  ['/hr/identity-readiness', { label: 'Identity readiness', href: 'https://sygilant.us/hr/identity-readiness' }],
])

export function peopleHandoffTargets(pathname: string, permissions: string[]) {
  if (!canAccessRoute(pathname, { permissions })) return []
  if (pathname === '/hr/talent-learning') {
    // These used to share one route. Access to training does not imply access to performance.
    return [
      ...(permissions.includes('hr.talent.view') ? [{ label: 'Performance', href: 'https://sygilant.us/hr/talent-learning' }] : []),
      ...(permissions.includes('hr.learning.view') ? [{ label: 'Training', href: 'https://sygilant.us/hr/training' }] : []),
    ]
  }
  if (/^\/hr\/people\/[a-z0-9-]+$/i.test(pathname)) return [employeeFiles]
  const target = paired.get(pathname)
  return target ? [target] : []
}
