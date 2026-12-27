import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router-dom'
import { UserAdminPage } from '../../src/pages/UserAdminPage'
import '../../src/index.css'
import '../../src/App.css'
import '../../src/theme.css'
import '../../src/styles/form-controls.css'

const client = new QueryClient({ defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false } } })
createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <main className="workspace" data-fixture="test-accounts" style={{ padding: 12 }}>
          <UserAdminPage />
        </main>
      </MemoryRouter>
    </QueryClientProvider>
  </StrictMode>,
)
