import { createRoot } from 'react-dom/client'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import type { ClientFile } from '../../src/data/clients'
import { ClientFilesPage } from '../../src/pages/ClientFilesPage'
import '../../src/index.css'
import '../../src/App.css'
import '../../src/theme.css'
import '../../src/styles/form-controls.css'

const file: ClientFile = {
  actor: {
    canManageDocuments: true, canViewDocuments: true, canExport: false, canManage: false,
    canManageActivity: false, canManageImports: false, canPublishPortal: false,
    canViewActivity: false, canViewContracts: false,
  },
  client: {
    id: '10000000-0000-4000-8000-000000000001', clientNumber: 'TEST-1', displayName: 'Fixture Client',
    legalName: 'Fixture Client LLC', status: 'active', timeZone: 'America/Denver',
    serviceTier: null, industry: null, accountOwnerEmployeeId: null, billingEmail: null, billingPhone: null,
    website: null, dbaName: null, addressLine1: null, addressLine2: null, city: null, region: null, postalCode: null,
    serviceStartedOn: null, serviceEndedOn: null, renewalOn: null, internalNotes: null,
  },
  contacts: [], sites: [], unassignedSites: [], activity: [], activityPagination: { page: 1, pageSize: 10 },
  documents: [], documentPagination: { page: 1, pageSize: 10, totalCount: 0 },
}
Object.assign(window, { uploadFixtureFile: file })
const client = new QueryClient({ defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false } } })
createRoot(document.getElementById('root')!).render(
  <QueryClientProvider client={client}>
    <MemoryRouter initialEntries={['/clients/' + file.client.id]}>
      <main className="workspace">
        <Routes><Route path="/clients/:clientId" element={<ClientFilesPage />} /></Routes>
      </main>
    </MemoryRouter>
  </QueryClientProvider>,
)
