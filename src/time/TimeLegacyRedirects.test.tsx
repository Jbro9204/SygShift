import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { describe, expect, it, vi } from 'vitest'
import { canAccessRoute } from '../app/accessPolicy'
import { LegacyTimeToolsRedirect } from './TimeLegacyRedirects'
import { TimeWorkspace } from './TimeWorkspace'
import { timeToolsDestination } from './timePermissions'

const access = vi.hoisted(() => ({ permissions: [] as string[] }))
vi.mock('../lib/supabase', () => ({ isSupabaseConfigured: true }))
vi.mock('../data/auth', () => ({ getSessionContext: async () => ({ ...access }) }))
vi.mock('../data/timekeeping', async (original) => ({
  ...await original<typeof import('../data/timekeeping')>(),
  getTimekeepingDashboard: async () => null,
}))

function Target() {
  const { pathname, search, hash } = useLocation()
  return <output data-testid="destination">{pathname + search + hash}</output>
}

describe('Time Tools destinations', () => {
  it.each([
    { permissions: ['time.self.view', 'time.manage', 'time.export_payroll'], path: '/time/team' },
    { permissions: ['time.manage'], path: '/time/team' },
    { permissions: ['time.view'], path: '/time/team' },
    { permissions: ['time.punch', 'time.self.view'], path: '/time/my-time' },
    { permissions: ['time.self.view', 'time.export_payroll'], path: '/time/my-time' },
  ])('keeps the period and fragment when opening saved links for $permissions', async ({ permissions, path }) => {
    access.permissions = permissions
    expect(canAccessRoute('/time/tools', access)).toBe(true)
    expect(canAccessRoute(path, access)).toBe(true)
    const suffix = '?from=2026-12-13&through=2026-12-26#details'
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } })
    render(
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={['/time/tools' + suffix]}>
          <Routes>
            <Route path="/time" element={<TimeWorkspace />}>
              <Route path="tools" element={<LegacyTimeToolsRedirect />} />
              <Route path="team" element={<Target />} />
              <Route path="my-time" element={<Target />} />
            </Route>
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    )
    expect(await screen.findByTestId('destination')).toHaveTextContent(path + suffix)
    expect(screen.getByText(path === '/time/team' ? /Time Tools now opens Team Attendance/ : /Time Tools now opens My Time/)).toBeVisible()
    expect(Boolean(screen.queryByRole('link', { name: 'Team' }))).toBe(path === '/time/team')
  })

  it('does not give export-only or exception-only staff access to team timecards', () => {
    for (const permissions of [[], ['time.export_payroll'], ['time.resolve_exceptions']]) {
      expect(canAccessRoute('/time/tools', { permissions })).toBe(false)
      expect(timeToolsDestination({ permissions })).toBeNull()
    }
  })
})
