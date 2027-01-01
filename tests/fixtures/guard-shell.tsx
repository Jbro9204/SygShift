// Served only by clock-vite.config.ts, which aliases Supabase to clock-data.ts.
import { createRoot } from 'react-dom/client'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { PeopleHandoff } from '../../src/components/PeopleHandoff'
import { isPeopleHandoff } from '../../src/lib/peopleHandoff'
import { HeaderNotificationButton } from '../../src/components/HeaderNotificationButton'
import { OperationalTimeHeader } from '../../src/components/OperationalTimeHeader'
import { SygSphereMobileLauncher } from '../../src/components/SygSphereLauncher'
import { ActionCenterPage } from '../../src/pages/ActionCenterPage'
import { EventsPage } from '../../src/pages/EventsPage'
import { OverviewPage } from '../../src/pages/OverviewPage'
import { PatrolPage } from '../../src/pages/PatrolPage'
import { SchedulePage } from '../../src/pages/SchedulePage'
import { TimeWorkspace } from '../../src/time/TimeWorkspace'
import '../../src/index.css'
import '../../src/App.css'
import '../../src/theme.css'
import '../../src/styles/platform-launchers.css'
import '../../src/styles/form-controls.css'

const params = new URLSearchParams(location.search)
const path = params.get('path') || '/'
document.documentElement.dataset.theme = params.get('theme') || 'light'
document.documentElement.style.colorScheme = document.documentElement.dataset.theme
const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } })
const employeeId = '10000000-0000-4000-8000-000000000001'
const accessGeneration = 1
client.setQueryData(['session-context'], {
  employeeId, accessGeneration, role: 'guard', displayName: 'Test McTester', timeZone: 'America/New_York',
  permissions: ['time.self.view', 'time.punch', 'actions.self.view', 'schedule.self.view', ...(path === '/time/team' ? ['time.view', 'time.manage', 'accountability.view'] : [])],
})
client.setQueryData(['my-notifications', 'badge'], { unread: 115 })
client.setQueryData(['sygsphere', employeeId, 'inbox'], { conversations: Array(103).fill({ unread: 1 }) })
client.setQueryData(['active-announcement-banners', 'home', employeeId, accessGeneration], [{
  id: 'intro', title: 'Welcome to SygShift', message: 'Visit https://app.sygilant.us/schedule?view=week#today.',
  tone: 'info', active: true, lifecycleStatus: 'active', startsAt: '2026-01-01T00:00:00Z', expiresAt: '2026-12-31T00:00:00Z',
}])
client.setQueryData(['maintenance-status'], { serverTime: '2026-12-24T16:00:00Z', active: [], recentlyCompleted: [], upcoming: [] })
client.setQueryData(['request-center', 'home'], { timeOff: [], shiftRequests: [], callOffs: [] })
client.setQueryData(['open-opportunities'], {
  employeeId, role: 'guard',
  opportunities: [{
    id: 'historical', starts_at: '2025-12-10T15:00:00Z', ends_at: '2025-12-10T23:00:00Z', time_zone: 'America/Denver',
    event: { name: 'Dec December 10', location_name: 'Site T' }, post: null, notes: null, headcount_required: 1,
    requires_armed: false, is_overtime: false, assignments: [], requests: [{ id: 'prior', employee_id: employeeId, status: 'withdrawn' }],
  }],
})
client.setQueryData(['my-document-action-count'], 0)
client.setQueryData(['my-guided-corrective-actions', employeeId], { items: [] })
client.setQueryData(['hr-automation-actions', employeeId], { tasks: [] })
client.setQueryData(['employee-action-center', 'self', employeeId, accessGeneration], {
  summary: { announcementCount: 0, trainingCount: 0, scheduleCount: 1 },
  announcements: [], training: [],
  schedules: [{ id: 'week', status: 'pending', scheduleRevision: 1, weekStartsOn: '2026-12-20', publishedAt: '2026-12-19T20:00:00Z', shifts: [] }],
})
const accountControls = <div className="user-menu">
  <div className="theme-switcher" role="group" aria-label="Appearance">
    <button aria-label="Use light mode" className="theme-switcher__button" type="button"><span>☀</span></button>
    <button aria-label="Use dark mode" className="theme-switcher__button" type="button"><span>☾</span></button>
  </div>
  <span aria-hidden="true" className="user-menu__divider" />
  <HeaderNotificationButton enabled />
  <span aria-hidden="true" className="user-menu__divider" />
  <a className="user-profile-control" aria-label="Open My Account" href="#account">
    <span className="user-menu__avatar"><span aria-hidden="true">TM</span></span>
    <span className="user-profile-control__copy"><strong>Test McTester</strong><span>Guard</span></span>
  </a>
  <button aria-label="Sign Out" className="user-menu__icon-button" type="button"><span>↪</span></button>
</div>

createRoot(document.getElementById('root')!).render(
  <QueryClientProvider client={client}><MemoryRouter initialEntries={[path]}>
    <div className="app-shell app-shell--compact-navigation">
      <button className="mobile-menu-button" aria-label="Open navigation" type="button">☰</button>
      <div className="workspace">
        <OperationalTimeHeader accountControls={accountControls} employeeTimeZone="America/New_York" serverTimestamp="2026-09-06T16:00:00Z" mobileAction={<SygSphereMobileLauncher employeeId={employeeId} />} />
        <main id="main-content">
          {isPeopleHandoff(path) ? <PeopleHandoff /> : path === '/time/my-time' || path === '/time/team' ? <TimeWorkspace /> : path === '/actions' ? <ActionCenterPage />
            : path === '/patrol/my-patrol' ? <Routes><Route path="/patrol/:patrolTab?" element={<PatrolPage />} /></Routes>
            : path === '/schedule' ? <SchedulePage /> : path === '/events' ? <EventsPage /> : <OverviewPage />}
        </main>
      </div>
    </div>
  </MemoryRouter></QueryClientProvider>,
)
