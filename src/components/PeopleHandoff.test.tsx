import { act, render, screen } from '@testing-library/react'
import { createMemoryRouter, RouterProvider } from 'react-router-dom'
import { describe, expect, it } from 'vitest'
import { canAccessRoute } from '../app/accessPolicy'
import { isPeopleHandoff } from '../lib/peopleHandoff'
import { PeopleHandoff } from './PeopleHandoff'

function open(path: string, permissions: string[] = ['hr.reporting.view']) {
  const router = createMemoryRouter([{ path: '*', element: <PeopleHandoff permissions={permissions} /> }], { initialEntries: [path] })
  render(<RouterProvider router={router} />)
  return router
}

describe('retired HR reporting handoff', () => {
  it('keeps the legacy route behind HR reporting access, independent of general Reports or HR access', () => {
    expect(isPeopleHandoff('/hr/reporting')).toBe(true)
    expect(canAccessRoute('/hr/reporting', null)).toBe(false)
    expect(canAccessRoute('/hr/reporting', { permissions: ['hr.people.view', 'reports.view', 'apps.sygilant.access'] })).toBe(false)
    expect(canAccessRoute('/hr/reporting', { permissions: ['hr.reporting.view'] })).toBe(true)
  })

  it('offers a deliberate direct link plus the People & HR fallback without forwarding identifiers or referrer', async () => {
    const router = open('/hr/reporting?employee=private-record&next=https://example.invalid/#private-fragment')
    expect(screen.getByRole('heading', { name: 'HR Reporting has moved to Sygilant' })).toBeVisible()
    const reporting = screen.getByRole('link', { name: 'Open HR Reporting' })
    const people = screen.getByRole('link', { name: 'Open People & HR' })
    expect(reporting).toHaveAttribute('href', 'https://sygilant.us/hr/reporting')
    expect(people).toHaveAttribute('href', 'https://sygilant.us/hr')
    for (const link of [reporting, people]) expect(link).toHaveAttribute('referrerpolicy', 'no-referrer')
    expect(screen.getByRole('link', { name: 'Back to SygShift' })).toHaveAttribute('href', '/')
    expect(router.state.location.pathname).toBe('/hr/reporting')
    await act(() => router.navigate('/hr/documents'))
    expect(screen.queryByRole('link', { name: 'Open HR Reporting' })).not.toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Open People & HR' })).toHaveAttribute('href', 'https://sygilant.us/hr')
  })

  it.each(['/hr', '/hr/onboarding', '/hr/people/private-id', '/hr/unrecognized', '/hr/reporting/other', '/hr/reporting/', '/hr/Reporting', '/hr?next=/hr/reporting'])(
    'keeps the generic handoff for %s', (path) => {
      open(path)
      expect(screen.getByRole('heading', { name: 'People & HR has moved to Sygilant' })).toBeVisible()
      expect(screen.getByText(/Verify your identity in Sygilant if asked/)).toBeVisible()
      expect(screen.getByRole('link', { name: 'Open People & HR' })).toHaveAttribute('href', 'https://sygilant.us/hr')
      expect(screen.queryByRole('link', { name: 'Open HR Reporting' })).not.toBeInTheDocument()
      expect(screen.getAllByRole('link')).toHaveLength(2)
    },
  )

  it.each(['/reports', '/reports/shortNoticeCallOuts', '/hr-other', '/clients'])('does not claim the current path %s', (path) => {
    expect(isPeopleHandoff(path)).toBe(false)
  })
})

describe('HR task destinations', () => {
  const pairs = [
    ['people', 'hr.people.view', 'Employee files'],
    ['people', 'hr.people.manage', 'Employee files'],
    ['documents', 'documents.workspace.view', 'Documents'],
    ['documents/workflows', 'documents.workspace.view', 'Document assignments'],
    ['recruiting', 'hr.recruiting.view', 'Recruiting'],
    ['onboarding', 'hr.onboarding.view', 'Onboarding'],
    ['leave', 'hr.leave.view', 'Leave'],
    ['benefits', 'hr.benefits.view', 'Benefits'],
    ['compensation', 'hr.compensation.view', 'Compensation'],
    ['cases-compliance', 'hr.cases.view', 'Cases, safety & assets'],
    ['cases-compliance', 'hr.assets.view', 'Cases, safety & assets'],
    ['cases-compliance', 'hr.safety.view', 'Cases, safety & assets'],
    ['offboarding', 'hr.offboarding.view', 'Offboarding & rehire'],
    ['self-service', 'hr.self_service.view', 'Employee requests'],
    ['reporting', 'hr.reporting.view', 'HR Reporting'],
    ['identity-readiness', 'hr.people.manage', 'Identity readiness'],
  ]

  it.each(pairs)('opens only the allowlisted %s workspace with %s', (path, permission, label) => {
    open(`/hr/${path}?employeeId=staff-reference&next=https://example.invalid/#record`, [permission])
    const link = screen.getByRole('link', { name: `Open ${label}` })
    expect(link).toHaveAttribute('href', `https://sygilant.us/hr/${path}`)
    expect(link).toHaveAttribute('referrerpolicy', 'no-referrer')
    expect(screen.getByRole('link', { name: 'Open People & HR' })).toHaveAttribute('href', 'https://sygilant.us/hr')
    expect(document.querySelector('form, input')).toBeNull()
    expect(document.body.innerHTML).not.toContain('staff-reference')
  })

  it.each([...new Set(pairs.map(([path]) => path)), 'talent-learning', 'people/private-id'])('exposes no task link for unrelated permissions at %s', path => {
    open(`/hr/${path}`, ['apps.sygilant.access', 'actions.self.view', 'reports.view'])
    expect(screen.getAllByRole('link').map(link => link.getAttribute('href'))).toEqual(['https://sygilant.us/hr', '/'])
  })

  it('takes old employee links to Employee files without revealing the employee or making a selection', () => {
    open('/hr/people/10000000-0000-4000-8000-000000000001?case=private#notes', ['hr.people.manage'])
    expect(screen.getByRole('link', { name: 'Open Employee files' })).toHaveAttribute('href', 'https://sygilant.us/hr/people')
    expect(screen.getByText(/Find the employee again/)).toBeVisible()
    expect(document.body.innerHTML).not.toMatch(/10000000-0000|case=private|#notes/)
  })

  it.each([
    { permissions: ['hr.talent.view'], paths: ['talent-learning'] },
    { permissions: ['hr.learning.view'], paths: ['training'] },
    { permissions: ['hr.learning.view', 'hr.talent.view'], paths: ['talent-learning', 'training'] },
  ])('separates Performance from Training for $permissions', ({ permissions, paths }) => {
    open('/hr/talent-learning?section=talent', permissions)
    expect(screen.getAllByRole('link').map(link => link.getAttribute('href'))).toEqual([
      ...paths.map(path => `https://sygilant.us/hr/${path}`), 'https://sygilant.us/hr', '/',
    ])
  })

  it.each([['automation', 'hr.automation.view'], ['payroll-integration', 'hr.payroll_integration.view']])(
    'does not invent a destination or mount an obsolete editor for %s', (path, permission) => {
      open(`/hr/${path}`, [permission])
      expect(screen.getByText(/no direct replacement/)).toBeVisible()
      expect(screen.getAllByRole('link').map(link => link.getAttribute('href'))).toEqual(['https://sygilant.us/hr', '/'])
      expect(document.querySelector('form, input')).toBeNull()
    },
  )
})
