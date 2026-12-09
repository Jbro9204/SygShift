import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import type { PropsWithChildren } from 'react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { HrisDocumentWorkflowsPage } from './HrisDocumentWorkflowsPage'

const mocks = vi.hoisted(() => ({ inventory: vi.fn(), workflows: vi.fn(), assign: vi.fn(), request: vi.fn() }))
vi.mock('../components/ModalDialog', () => ({ ModalDialog: ({ children, title }: PropsWithChildren<{ title: string }>) => <div role="dialog" aria-label={title}>{children}</div> }))
vi.mock('../data/hrDocuments', () => ({ getHrDocumentWorkspace: mocks.inventory }))
vi.mock('../data/hrDocumentWorkflows', () => ({
  getHrDocumentWorkflowWorkspace: mocks.workflows, createHrDocumentAssignment: mocks.assign,
  createHrDocumentRequest: mocks.request, cancelHrDocumentAssignment: vi.fn(), reviewHrDocumentRequest: vi.fn(),
}))

afterEach(() => { cleanup(); vi.resetAllMocks() })

describe('SygShift document workflow choices', () => {
  it('keeps ordinary records and never offers a Separation vault or file for a request or assignment', async () => {
    mocks.inventory.mockResolvedValue({
      employees: [{ id: 'employee', legalName: 'Fixture Employee' }],
      documents: [
        { id: 'ordinary', title: 'Ordinary policy', vaultCode: 'hr-general', version: { scanState: 'clean' } },
        { id: 'private', title: 'Restricted fixture title', vaultCode: 'hr-separation', version: { scanState: 'clean' } },
      ],
      vaults: [
        { code: 'hr-general', name: 'General HR', canManage: true },
        { code: 'hr-separation', name: 'Separation', canManage: true },
      ],
    })
    mocks.workflows.mockResolvedValue({ requests: [], assignments: [], pagination: { requestTotal: 0, assignmentTotal: 0 } })
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    render(<QueryClientProvider client={client}><MemoryRouter><HrisDocumentWorkflowsPage /></MemoryRouter></QueryClientProvider>)
    fireEvent.click(screen.getByRole('button', { name: 'Request document' }))
    const request = screen.getByRole('dialog', { name: 'Request an employee document' })
    expect(await within(request).findByRole('option', { name: 'General HR' })).toBeVisible()
    expect(within(request).queryByRole('option', { name: 'Separation' })).not.toBeInTheDocument()
    fireEvent.click(within(request).getByRole('button', { name: 'Cancel' }))
    fireEvent.click(screen.getByRole('button', { name: 'Assign document' }))
    const assign = screen.getByRole('dialog', { name: 'Assign a document action' })
    expect(await within(assign).findByRole('option', { name: 'Ordinary policy' })).toBeVisible()
    expect(within(assign).queryByRole('option', { name: 'Restricted fixture title' })).not.toBeInTheDocument()
    expect(mocks.assign).not.toHaveBeenCalled()
    expect(mocks.request).not.toHaveBeenCalled()
    client.clear()
  })
})
