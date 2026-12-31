import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'
import { beforeEach, expect, it, vi } from 'vitest'
import { DirectoryOnboardingMatches } from './DirectoryOnboardingMatches'
import { onboardingViewer } from '../data/adminUsers'

const reader = vi.hoisted(() => vi.fn())
vi.mock('../data/adminUsers', async original => ({
  ...await original<typeof import('../data/adminUsers')>(), getAdminUserDirectory: reader,
}))
const user = {
  id: 'one', status: 'onboarding', displayName: 'Fixture One', username: 'user-one', isTraining: false,
  employeeNumber: 'QA-111', jobTitle: 'Guard', credentials: [], mobilePhone: 'private-phone',
}
const directory = { currentEmployeeId: 'viewer', users: [
  user, { ...user, id: 'active', status: 'active' }, { ...user, id: 'test', isTraining: true },
  { ...user, id: 'unknown', isTraining: undefined }, { ...user, id: 'inactive', status: 'inactive' },
  { ...user, id: 'two', displayName: 'Fixture Two', credentials: [
    { kind: 'guard_license', credentialNumber: 'QA-BFN-03', notes: 'private-notes' },
    { kind: 'driver_license', credentialNumber: 'private-number' },
  ] },
] }
beforeEach(() => reader.mockReset().mockResolvedValue(directory))

it('requires independent account permission and MFA', () => {
  const session = { employeeId: 'viewer', permissions: ['admin.users.view'], hasMfa: true }
  expect(onboardingViewer(session)).toBe('viewer')
  expect(onboardingViewer(undefined)).toBeNull()
  expect(onboardingViewer({ ...session, hasMfa: false })).toBeNull()
  expect(onboardingViewer({ ...session, permissions: ['directory.view', 'scheduler.manage'] })).toBeNull()
})

it('limits onboarding search to identified non-training records and discards contact and private credentials', async () => {
  const client = new QueryClient()
  const view = (search: string) => <QueryClientProvider client={client}>
    <DirectoryOnboardingMatches actor="viewer" search={search} />
  </QueryClientProvider>
  const { rerender } = render(view('Fixture'))
  expect(await screen.findByText('Onboarding · 2')).toBeVisible()
  expect(screen.getByText('No BFN on file')).toBeVisible()
  expect(screen.getByText('BFN QA-BFN-03')).toBeVisible()
  expect(screen.queryByRole('button')).toBeNull()
  expect(JSON.stringify(client.getQueriesData({ queryKey: ['admin-user-directory'] }))).not.toContain('private-')
  rerender(view('qa-bfn'))
  expect(screen.queryByText('Fixture One')).toBeNull()
  expect(screen.getByText('Fixture Two')).toBeVisible()
  expect(reader).toHaveBeenCalledExactlyOnceWith(true)
})

it('withholds results after an actor mismatch', async () => {
  render(<QueryClientProvider client={new QueryClient()}>
    <DirectoryOnboardingMatches actor="other" search="fixture" />
  </QueryClientProvider>)
  expect(await screen.findByRole('alert')).toHaveTextContent('could not be verified')
  expect(screen.queryByText('Fixture One')).toBeNull()
})
