import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { DocumentSignatureWizard } from './DocumentSignatureWizard'
import type { DocumentStudioPolicy } from '../data/documentStudio'
import type { HrDocumentWorkspace } from '../data/hrDocuments'

const mocks = vi.hoisted(() => ({
  createEnvelope: vi.fn(),
  sendEnvelope: vi.fn(),
  uploadDocument: vi.fn(),
}))

vi.mock('../data/documentStudio', async (load) => ({
  ...(await load<typeof import('../data/documentStudio')>()),
  createSignatureEnvelope: mocks.createEnvelope,
  sendSignatureEnvelope: mocks.sendEnvelope,
}))
vi.mock('../data/hrDocuments', async (load) => ({
  ...(await load<typeof import('../data/hrDocuments')>()),
  uploadHrDocument: mocks.uploadDocument,
}))

const employeeId = '11111111-1111-4111-8111-111111111111'
const documentId = '22222222-2222-4222-8222-222222222222'
const policyId = '33333333-3333-4333-8333-333333333333'
const envelopeId = '44444444-4444-4444-8444-444444444444'

const workspace = {
  actor: { canManageAny: true },
  documents: [],
  employees: [{ employeeNumber: 'SYG-1001', id: employeeId, legalName: 'Jordan Employee', status: 'active' }],
  pagination: { page: 1, pageSize: 10, totalCount: 0, totalPages: 0 },
  releaseState: 'released',
  vaults: [{ allowedMimeTypes: ['application/pdf'], canManage: true, canView: true, classification: 'confidential', code: 'hr-general', description: 'General records', maximumFileSizeBytes: 25_000_000, name: 'General personnel records' }],
} satisfies HrDocumentWorkspace

const policy = {
  active: true, authenticationTier: 'standard', category: 'Employment document', code: 'STANDARD_EMPLOYEE_ELECTRONIC_SIGNATURE', executionMethod: 'electronic', id: policyId, jurisdiction: 'US', name: 'Standard employee electronic signature', publishedAt: '2026-09-01T00:00:00Z', regulated: false, routingMode: 'sequential', versionNumber: 1,
} satisfies DocumentStudioPolicy

function renderWizard(inventory: HrDocumentWorkspace = workspace) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  return render(<QueryClientProvider client={client}><DocumentSignatureWizard onClose={vi.fn()} onCompleted={vi.fn().mockResolvedValue(undefined)} policies={[policy]} workspace={inventory}/></QueryClientProvider>)
}

describe('Document signature wizard', () => {
  beforeEach(() => {
    HTMLDialogElement.prototype.showModal = vi.fn(function (this: HTMLDialogElement) { this.setAttribute('open', '') })
    HTMLDialogElement.prototype.close = vi.fn(function (this: HTMLDialogElement) { this.removeAttribute('open') })
    mocks.createEnvelope.mockReset().mockResolvedValue({ id: envelopeId })
    mocks.sendEnvelope.mockReset().mockResolvedValue({ status: 'sent' })
    mocks.uploadDocument.mockReset().mockImplementation(async (_input, onProgress: (value: number) => void) => { onProgress(100); return { documentId, operationId: crypto.randomUUID(), requestId: 'request-1', scanState: 'clean', versionId: crypto.randomUUID() } })
  })

  it('uploads and sends an outside document without asking for a policy or template', async () => {
    const user = userEvent.setup()
    const view = renderWizard()
    const fileInput = view.container.querySelector<HTMLInputElement>('input[type="file"]')
    expect(fileInput).not.toBeNull()
    await user.upload(fileInput!, new File(['proposal'], 'proposal.pdf', { type: 'application/pdf' }))
    await user.clear(screen.getByLabelText('Document title'))
    await user.type(screen.getByLabelText('Document title'), 'Service proposal')
    await user.click(screen.getByRole('button', { name: /Choose recipients/ }))
    await user.click(screen.getByRole('checkbox', { name: /Jordan Employee/ }))
    await user.click(screen.getByRole('button', { name: /Review request/ }))
    expect(screen.queryByLabelText('Policy')).not.toBeInTheDocument()
    expect(screen.queryByLabelText('Template')).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: /Upload and send/ }))
    expect(await screen.findByRole('heading', { name: 'Document sent' })).toBeInTheDocument()
    expect(mocks.uploadDocument).toHaveBeenCalledWith(expect.objectContaining({ title: 'Service proposal', vaultCode: 'hr-general' }), expect.any(Function))
    expect(mocks.createEnvelope).toHaveBeenCalledWith(expect.objectContaining({ documentId, policyId, templateVersionId: null, recipients: [expect.objectContaining({ employeeId, routingOrder: 1 })] }))
    await waitFor(() => expect(mocks.sendEnvelope).toHaveBeenCalledWith(envelopeId))
  })

  it('never offers Separation as a recipient workflow choice or automatic PDF fallback', async () => {
    const user = userEvent.setup({ applyAccept: false })
    const ordinaryVault = workspace.vaults[0]
    const restricted = { ...ordinaryVault, code: 'hr-separation', name: 'Separation', classification: 'highly_restricted' } as const
    const choice = renderWizard({ ...workspace, vaults: [restricted, ordinaryVault] })
    await user.click(screen.getByText('Optional filing details'))
    const selector = screen.getByRole('combobox', { name: 'Protected document area' })
    expect(selector).toHaveValue('hr-general')
    expect(within(selector).queryByRole('option', { name: 'Separation' })).not.toBeInTheDocument()
    choice.unmount()
    const restrictedOnly = renderWizard({ ...workspace, vaults: [restricted] })
    const fileInput = restrictedOnly.container.querySelector<HTMLInputElement>('input[type="file"]')!
    expect(fileInput).toHaveAttribute('accept', '')
    await user.upload(fileInput, new File(['%PDF-test'], 'fixture.pdf', { type: 'application/pdf' }))
    await user.click(screen.getByRole('button', { name: /Choose recipients/ }))
    expect(screen.getByRole('alert')).toHaveTextContent('cannot be stored in an authorized document area')
    expect(mocks.uploadDocument).not.toHaveBeenCalled()
    expect(mocks.createEnvelope).not.toHaveBeenCalled()
  })
})
