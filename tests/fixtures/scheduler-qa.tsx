import { createRoot } from 'react-dom/client'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { BrowserRouter } from 'react-router-dom'
import { SchedulerPage } from '../../src/pages/SchedulePage'
import '../../src/index.css'
import '../../src/App.css'
import '../../src/theme.css'
import '../../src/styles/form-controls.css'

document.documentElement.dataset.theme = new URLSearchParams(location.search).get('theme') ?? 'light'
const client = new QueryClient({ defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false }, mutations: { retry: false } } })
createRoot(document.getElementById('root')!).render(<QueryClientProvider client={client}><BrowserRouter>
  <div className="app-shell">
    <main className="workspace" style={{ padding: 12 }}>
      <header className="topbar">Test scheduler</header>
      <SchedulerPage />
    </main>
  </div>
</BrowserRouter></QueryClientProvider>)
