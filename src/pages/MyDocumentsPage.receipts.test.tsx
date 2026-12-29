import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MyDocumentsPage } from './MyDocumentsPage'
import { completeSignatureAction } from '../data/documentStudio'

const mock = vi.hoisted(() => ({ api: vi.fn(), notify: vi.fn() }))
vi.mock('../data/auth', () => ({
  getSessionContext: async () => ({ employeeId: 'guard-A', accessGeneration: 1 }),
  notifySessionContextChanged: mock.notify,
}))
vi.mock('../data/hrDocuments', async load => ({
  ...await load<typeof import('../data/hrDocuments')>(), documentApiRequest: mock.api,
}))
vi.mock('../components/SecurePdfViewer', () => ({
  SecurePdfViewer: ({ onPreviewReady }: { onPreviewReady: (ready: boolean) => void }) =>
    <button type="button" onClick={() => onPreviewReady(true)}>Finish rendering synthetic PDF</button>,
}))

const id = (n: number) => '10000000-0000-4000-8000-' + String(n).padStart(12, '0')
const now = '2026-12-29T12:00:00Z'
const recipient = {
  id: id(1), envelopeId: id(2), documentId: id(3), documentVersionId: id(4), versionNumber: 1,
  documentTitle: 'Synthetic document', envelopeTitle: 'Synthetic envelope', requiredAction: 'acknowledge',
  status: 'pending', envelopeStatus: 'waiting', recipientRole: 'employee', authenticationTier: 'standard',
  routingOrder: 1, expiresAt: null, sentAt: now, completedAt: null, sourceChecksum: 'abc',
  consentText: 'Fixture only', consentVersion: '1', allowsDecline: true, allowsCorrectionRequest: true,
  remainingRecipients: 1, canAct: true, fields: [],
}
const assignment = {
  id: id(5), documentId: id(6), versionId: id(7), documentTitle: 'Synthetic assignment',
  requirementType: 'electronic_signature', statement: 'Fixture only', createdAt: now, dueDate: null,
  status: 'pending', completedAt: null,
}
const receipt = { recipientId: id(1), envelopeId: id(2), status: 'finalizing', eventId: id(8),
  finalizationRequired: true, finalization: { id: id(2), status: 'completed', finalVersionId: id(9) } }

function mount() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: 2 } } })
  client.setQueryData(['required-action-checkpoint', 'guard-A'], { blocking: true })
  client.setQueryData(['required-action-checkpoint', 'guard-B'], { blocking: true })
  render(<QueryClientProvider client={client}><MyDocumentsPage /></QueryClientProvider>)
  return client
}

describe('assigned actions and exact receipt recovery', () => {
  const write = vi.fn()
  let recipients: object[]
  let assignments: object[]
  beforeEach(() => {
    HTMLDialogElement.prototype.showModal = function () { this.open = true }
    HTMLDialogElement.prototype.close = function () { this.open = false }
    mock.notify.mockReset()
    write.mockReset()
    recipients = [recipient]
    assignments = [assignment]
    mock.api.mockReset().mockImplementation(async (path: string, init?: RequestInit) => {
      if (path.endsWith('/signatures/mine')) return Response.json({ releaseState: 'released', recipients, adoption: null })
      if (path.endsWith('/documents/mine')) return Response.json({ releaseState: 'released', assignments, requests: [] })
      if (path.endsWith('/access')) return Response.json({ accessPath: '/api/v1/hr/documents/access/test', expiresAt: now, requestId: 'test' })
      if (path.endsWith('/access/test')) return new Response('%PDF-1.7 synthetic')
      return write(path, JSON.parse(String(init?.body)))
    })
  })
  afterEach(() => vi.restoreAllMocks())

  it('requires a rendered preview, then recovers a lost commit from the matching assignment and checkpoint without replay', async () => {
    const client = mount()
    fireEvent.click(await screen.findByRole('button', { name: 'Review & acknowledge' }))
    const consent = await screen.findByRole('checkbox')
    expect(consent).toBeDisabled()
    fireEvent.click(await screen.findByText('Finish rendering synthetic PDF'))
    fireEvent.click(consent)
    write.mockImplementation(() => {
      recipients = [{ ...recipient, status: 'completed', canAct: false, completedAt: now, envelopeStatus: 'finalizing' }]
      throw new Error('offline')
    })
    const button = screen.getByRole('button', { name: 'Adopt & acknowledge' })
    await act(async () => { for (let i = 0; i < 30; i++) button.click() })
    expect(await screen.findByText(/certificate are being prepared/)).toBeVisible()
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(screen.queryByRole('button', { name: 'Audit certificate' })).toBeNull()
    expect(write).toHaveBeenCalledTimes(1)
    expect(write).toHaveBeenCalledWith('/api/v1/hr/documents/signatures/' + id(1) + '/actions', expect.objectContaining({ action: 'acknowledge' }))
    expect(client.getQueryState(['required-action-checkpoint', 'guard-A'])?.isInvalidated).toBe(true)
    expect(client.getQueryState(['required-action-checkpoint', 'guard-B'])?.isInvalidated).toBe(false)
    expect(mock.notify).toHaveBeenCalledTimes(1)
  })

  it('retains the form on a wrong receipt and accepts an explicit retry for that exact assignment', async () => {
    write.mockResolvedValueOnce(Response.json({ id: id(1), status: 'completed', evidenceId: id(10), completedAt: now }))
    mount()
    fireEvent.click(await screen.findByText('Review and sign'))
    fireEvent.change(screen.getByLabelText('Complete legal name'), { target: { value: 'Synthetic Guard' } })
    fireEvent.click(screen.getByRole('checkbox'))
    const sign = screen.getByRole('button', { name: 'Sign document' })
    await act(async () => { for (let i = 0; i < 30; i++) sign.click() })
    expect(await screen.findByRole('alert')).toHaveTextContent(/receipt was not confirmed/i)
    expect(screen.getByLabelText('Complete legal name')).toHaveValue('Synthetic Guard')
    expect(write).toHaveBeenCalledTimes(1)
    write.mockImplementationOnce(() => {
      assignments = [{ ...assignment, status: 'completed', completedAt: now }]
      return Response.json({ id: assignment.id, status: 'completed', evidenceId: id(10), completedAt: now })
    })
    fireEvent.click(sign)
    expect(await screen.findByText('Completed')).toBeVisible()
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(write).toHaveBeenCalledTimes(2)
  })

  it('hides stale forms and records on account change, without labeling cancellations as completions', async () => {
    assignments = [{ ...assignment, status: 'cancelled' }]
    const client = mount()
    fireEvent.click(await screen.findByRole('button', { name: 'Review & acknowledge' }))
    expect(await screen.findByRole('dialog')).toBeVisible()
    expect(screen.queryByText('Completed')).toBeNull()
    recipients = []
    assignments = []
    act(() => { client.setQueryData(['session-context'], { employeeId: 'guard-B', accessGeneration: 1 }) })
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(screen.queryByText('Synthetic envelope')).toBeNull()
    expect(screen.queryByText('Synthetic assignment')).toBeNull()
    expect(write).not.toHaveBeenCalled()
  })

  it('shows an interrupted certificate download and allows a read-only retry', async () => {
    recipients = [{ ...recipient, status: 'completed', canAct: false, completedAt: now, envelopeStatus: 'completed' }]
    const download = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined)
    write.mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce(new Response('%PDF-1.7 test'))
    mount()
    const certificate = await screen.findByRole('button', { name: 'Audit certificate' })
    fireEvent.click(certificate)
    expect(await screen.findByRole('alert')).toHaveTextContent('could not be downloaded')
    expect(download).not.toHaveBeenCalled()
    fireEvent.click(certificate)
    await waitFor(() => expect(download).toHaveBeenCalledOnce())
    expect(write.mock.calls.map(([path]) => path)).toEqual(Array(2).fill('/api/v1/hr/documents/signatures/' + id(2) + '/certificate'))
  })

  it.each([{ recipientId: id(21) }, { envelopeId: id(22) }, { eventId: null }, { finalization: null },
    { finalization: { ...receipt.finalization, id: id(23) } }, { finalizationRequired: false },
  ])('rejects incomplete or unrelated signing evidence %j', async override => {
    write.mockResolvedValueOnce(Response.json({ ...receipt, ...override }))
    await expect(completeSignatureAction(id(1), id(2), { action: 'sign' })).rejects.toThrow('receipt')
  })
  it.each([['decline', 'declined'], ['request_correction', 'correction_requested']])('validates the exact %s outcome', async (action, status) => {
    write.mockResolvedValueOnce(Response.json({ ...receipt, status, finalizationRequired: false, finalization: null }))
    await expect(completeSignatureAction(id(1), id(2), { action })).resolves.toBeUndefined()
    write.mockResolvedValueOnce(Response.json(receipt))
    await expect(completeSignatureAction(id(1), id(2), { action })).rejects.toThrow('receipt')
  })
  it.each([receipt, { ...receipt, status: 'waiting', finalizationRequired: false, finalization: null },
    { ...receipt, idempotent: true, eventId: undefined, finalization: { status: 'completed', envelopeId: id(2), finalVersionId: id(9) } },
    { ...receipt, idempotent: true, eventId: undefined, status: 'completed', finalizationRequired: false, finalization: null },
  ])('accepts exact final, waiting and replay receipts %j', async result => {
    write.mockResolvedValueOnce(Response.json(result))
    await expect(completeSignatureAction(id(1), id(2), { action: 'sign' })).resolves.toBeUndefined()
  })
})
