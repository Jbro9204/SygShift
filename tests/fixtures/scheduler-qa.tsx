import { createRoot } from 'react-dom/client'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { BrowserRouter } from 'react-router-dom'
import { SchedulePage, SchedulerPage } from '../../src/pages/SchedulePage'
import { RecoveryContext } from '../../src/hooks/useScopedRecovery'
import { bindRecoveryOwner, createScopedRecovery } from '../../src/lib/scopedRecovery'
import '../../src/index.css'
import '../../src/App.css'
import '../../src/theme.css'
import '../../src/styles/form-controls.css'

document.documentElement.dataset.theme = new URLSearchParams(location.search).get('theme') ?? 'light'
const client = new QueryClient({ defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false }, mutations: { retry: false } } })
const owner = sessionStorage.getItem('fixture-access') ?? 'test-scheduler'
bindRecoveryOwner(owner)
const published = location.pathname === '/schedule'
const recovery = createScopedRecovery(owner, published ? '/schedule' : '/scheduler')
createRoot(document.getElementById('root')!).render(<QueryClientProvider client={client}><BrowserRouter>
  <div className="app-shell">
    <main className="workspace" style={{ padding: 12 }}>
      <header className="topbar">Test scheduler</header>
      <RecoveryContext.Provider value={recovery}>{published ? <SchedulePage /> : <SchedulerPage />}</RecoveryContext.Provider>
    </main>
  </div>
</BrowserRouter></QueryClientProvider>)
