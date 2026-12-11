import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it, vi } from 'vitest'
import { getDocumentStudioWorkspace, type DocumentStudioWorkspace } from '../data/documentStudio'
import { DocumentStudioDashboard } from './DocumentStudioDashboard'

vi.mock('../data/documentStudio', async (importOriginal) => ({
  ...await importOriginal<typeof import('../data/documentStudio')>(),
  getDocumentStudioWorkspace: vi.fn(),
}))

vi.mock('./HrDocumentLibrary', () => ({
  HrDocumentLibrary: ({ collection }: { collection?: string }) => <div>{collection} catalog</div>,
}))

const studio: DocumentStudioWorkspace = {
  releaseState: {
    documentPipeline: true,
    workspace: true,
    processing: true,
    signatures: true,
    advancedEditing: true,
    regulatedDocuments: false,
    externalSigners: false,
    organizationalSeal: false,
  },
  permissions: {
    canUpload: true,
    canCreate: true,
    canManageTemplates: true,
    canRequestSignatures: true,
    canManageSignatures: true,
    canViewAudit: true,
    canManagePolicies: true,
    canManageRetention: true,
    canManageLegalHold: true,
  },
  summary: {
    documents: 1,
    templates: 1,
    awaitingAction: 0,
    completed: 1,
    exceptions: 0,
    legalHolds: 0,
  },
  templates: [],
  envelopes: [{
    id: '00000000-0000-4000-8000-000000000001',
    title: 'Completed test acknowledgment',
    status: 'completed',
    routingMode: 'sequential',
    createdAt: '2026-12-01T12:00:00Z',
    sentAt: '2026-12-01T12:00:00Z',
    completedAt: '2026-12-01T13:00:00Z',
    expiresAt: null,
    documentId: '00000000-0000-4000-8000-000000000002',
    documentTitle: 'Filed test acknowledgment',
    policyName: 'Test document policy',
    recipientCount: 1,
    completedRecipientCount: 1,
  }],
  policies: [],
  processing: [],
  pagination: { offset: 0, pageSize: 10 },
}

describe('SygShift Document Center while new HR forms are off', () => {
  it('removes the built-in form launch without breaking filing, outside PDFs, references or signature history', async () => {
    vi.mocked(getDocumentStudioWorkspace).mockResolvedValue(studio)
    const onFileEmployeeDocument = vi.fn()
    const onUploadDocument = vi.fn()
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })

    render(
      <MemoryRouter>
        <QueryClientProvider client={queryClient}>
          <DocumentStudioDashboard
            onFileEmployeeDocument={onFileEmployeeDocument}
            onUploadDocument={onUploadDocument}
            onUseDocument={vi.fn()}
          />
        </QueryClientProvider>
      </MemoryRouter>,
    )

    expect(await screen.findByRole('tab', { name: 'Start' })).toBeVisible()
    expect(screen.queryByRole('tab', { name: 'Forms & source catalog' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /start a guided form/i })).not.toBeInTheDocument()
    expect(screen.queryByText(/^forms catalog$/i)).not.toBeInTheDocument()
    expect(screen.getByText(/new hr forms are not available in sygshift/i)).toBeVisible()

    fireEvent.click(screen.getByRole('button', { name: /file a finished employee record/i }))
    expect(onFileEmployeeDocument).toHaveBeenCalledTimes(1)
    fireEvent.click(screen.getByRole('button', { name: /use an outside pdf/i }))
    expect(onUploadDocument).toHaveBeenCalledTimes(1)

    fireEvent.click(screen.getByRole('button', { name: /open a guide, policy, or training item/i }))
    expect(screen.getByText('learning catalog')).toBeVisible()
    expect(screen.queryByText(/^forms catalog$/i)).not.toBeInTheDocument()

    fireEvent.click(screen.getByRole('tab', { name: 'Signature requests' }))
    expect(screen.getByText('Completed test acknowledgment')).toBeVisible()
    fireEvent.click(screen.getByRole('button', { name: 'Send new document' }))
    expect(onUploadDocument).toHaveBeenCalledTimes(2)
    expect(screen.queryByText(/^forms catalog$/i)).not.toBeInTheDocument()
  })
})
