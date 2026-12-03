import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { UserAdminPage } from './UserAdminPage'
import { EmployeeRecordRestoreError, type AdminUserDirectory, type RecentlyDeletedRecord, type RestoreRemovedEmployeeResult } from '../data/adminUsers'
import { employeeRoleTestUser } from '../test/employeeRoleFixtures'

const api = vi.hoisted(() => ({ directory: vi.fn(), recentlyDeleted: vi.fn(), restore: vi.fn(), session: vi.fn() }))
vi.mock('../data/adminUsers', async (original) => ({
  ...await original<typeof import('../data/adminUsers')>(),
  getAdminUserDirectory: api.directory,
  getRecentlyDeletedEmployees: api.recentlyDeleted,
  restoreRemovedEmployee: api.restore,
}))
vi.mock('../data/auth', () => ({ getSessionContext: api.session }))
vi.mock('../data/platformPresence', async (original) => ({
  ...await original<typeof import('../data/platformPresence')>(),
  getPlatformPresenceDirectory: async () => ({ people: [] }),
}))

const actorId = '20000000-0000-4000-8000-000000000003'
const deleted: RecentlyDeletedRecord = {
  id: '20000000-0000-4000-8000-000000000001', recordId: employeeRoleTestUser.id,
  recordType: 'employee', displayName: employeeRoleTestUser.displayName, metadata: {}, deletedBy: null,
  deletedAt: '2026-12-01T18:00:00Z', expiresAt: '2026-12-15T18:00:00Z', canRestoreRecord: true,
}
const receipt: RestoreRemovedEmployeeResult = {
  deletedId: deleted.id, employeeId: deleted.recordId, displayName: deleted.displayName,
  status: 'separated', accountAccess: 'unchanged', restorationMode: 'record_only', alreadyRestored: false,
}
const emptyDirectory: AdminUserDirectory = { currentEmployeeId: actorId, serverTimestamp: '2026-12-02T18:00:00Z', users: [] }
const filledDirectory: AdminUserDirectory = {
  ...emptyDirectory,
  users: [{ ...employeeRoleTestUser, status: 'separated', accountStatus: 'disabled' }],
}
const reasonText = 'Accidental removal.'
const restoreAction = () => screen.findByRole('button', { name: `Restore record for ${deleted.displayName}` })
const dialogName = `Restore ${deleted.displayName}?`

function renderDirectory() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity }, mutations: { retry: 3, retryDelay: 1 } } })
  render(<MemoryRouter><QueryClientProvider client={queryClient}><UserAdminPage /></QueryClientProvider></MemoryRouter>)
  return userEvent.setup()
}

async function openRestore() {
  const user = renderDirectory()
  await user.click(await restoreAction())
  const dialog = await screen.findByRole('dialog', { name: dialogName })
  return { user, dialog, confirm: within(dialog).getByRole('button', { name: 'Restore record' }) }
}

beforeEach(() => {
  api.directory.mockReset().mockResolvedValue(emptyDirectory)
  api.recentlyDeleted.mockReset().mockResolvedValue([deleted])
  api.restore.mockReset().mockResolvedValue(receipt)
  api.session.mockReset().mockResolvedValue({ employeeId: actorId, role: 'admin', permissions: ['admin.users.delete'] })
  HTMLDialogElement.prototype.showModal = vi.fn(function (this: HTMLDialogElement) { this.open = true })
  HTMLDialogElement.prototype.close = vi.fn(function (this: HTMLDialogElement) { this.open = false })
})

describe('recently deleted employee restore', () => {
  it('displays audit rows but no restore control for legacy or ineligible records', async () => {
    api.recentlyDeleted.mockResolvedValue([
      { ...deleted, canRestoreRecord: undefined },
      { ...deleted, id: '20000000-0000-4000-8000-000000000002', displayName: 'Audit Only Example', canRestoreRecord: false },
    ])
    renderDirectory()
    expect(await screen.findByText(deleted.displayName)).toBeVisible()
    expect(screen.getByText('Audit Only Example')).toBeVisible()
    expect(screen.queryByRole('button', { name: /Restore record for/ })).not.toBeInTheDocument()
  })

  it('does not fetch recently deleted rows for an administrator without the removal permission', async () => {
    api.session.mockResolvedValue({ employeeId: actorId, role: 'admin', permissions: ['admin.users.basic'] })
    renderDirectory()
    expect(await screen.findByRole('button', { name: 'Add employee' })).toBeVisible()
    expect(api.recentlyDeleted).not.toHaveBeenCalled()
    expect(screen.queryByRole('heading', { name: 'Recently deleted users' })).not.toBeInTheDocument()
  })

  it('requires an explicit written confirmation and cancel never restores the record', async () => {
    const { user, dialog, confirm } = await openRestore()
    expect(within(dialog).getByText(/Login access stays disabled/)).toBeVisible()
    expect(confirm).toBeDisabled()
    await user.type(within(dialog).getByRole('textbox', { name: 'Restore reason' }), 'too few')
    expect(confirm).toBeDisabled()
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }))
    expect(screen.queryByRole('dialog', { name: dialogName })).not.toBeInTheDocument()
    expect(api.restore).not.toHaveBeenCalled()
    expect(await restoreAction()).toBeVisible()
  })

  it('serializes duplicate taps and shows the confirmed record in the Separated list after refreshing', async () => {
    let ack!: (result: RestoreRemovedEmployeeResult) => void
    api.restore.mockReturnValue(new Promise<RestoreRemovedEmployeeResult>((done) => { ack = done }))
    api.directory.mockResolvedValueOnce(emptyDirectory).mockResolvedValue(filledDirectory)
    api.recentlyDeleted.mockResolvedValueOnce([deleted]).mockResolvedValue([])
    const { user, dialog, confirm } = await openRestore()
    await user.type(within(dialog).getByRole('textbox', { name: 'Restore reason' }), reasonText)
    act(() => { confirm.click(); confirm.click() })
    await waitFor(() => expect(api.restore).toHaveBeenCalledExactlyOnceWith(deleted.id, deleted.recordId, reasonText))
    expect(within(dialog).getByRole('button', { name: 'Close dialog' })).toBeDisabled()
    await act(async () => ack(receipt))
    expect(await screen.findByText(/restored to the Separated list. Login access was not enabled/)).toBeVisible()
    expect(screen.getByRole('combobox', { name: 'Employment' })).toHaveValue('separated')
    expect(screen.getByRole('table')).toHaveTextContent(deleted.displayName)
    expect(screen.getByText('No recently deleted users')).toBeVisible()
    expect(screen.queryByRole('dialog', { name: dialogName })).not.toBeInTheDocument()
    expect(api.restore).toHaveBeenCalledTimes(1)
  })

  it('does not retry a verification refusal or claim the record was restored', async () => {
    const error = new EmployeeRecordRestoreError('Admin verification is required. No change was made.', 'unchanged')
    api.restore.mockRejectedValue(error)
    const { user, dialog, confirm } = await openRestore()
    await user.type(within(dialog).getByRole('textbox', { name: 'Restore reason' }), reasonText)
    await user.click(confirm)
    expect(await within(dialog).findByRole('alert')).toHaveTextContent(error.message)
    expect(screen.queryByText(/was restored to the Separated list/)).not.toBeInTheDocument()
    expect(api.restore).toHaveBeenCalledTimes(1)
  })

  it('does not offer resubmission when the first restore outcome is unknown', async () => {
    const error = new EmployeeRecordRestoreError('Restore could not be confirmed. Refresh the directory.', 'unconfirmed')
    api.restore.mockRejectedValue(error)
    const { user, dialog, confirm } = await openRestore()
    await user.type(within(dialog).getByRole('textbox', { name: 'Restore reason' }), reasonText)
    await user.click(confirm)
    expect(await within(dialog).findByRole('alert')).toHaveTextContent(error.message)
    expect(confirm).toBeDisabled()
    expect(within(dialog).getByRole('button', { name: /^Close$/ })).toBeEnabled()
    expect(api.restore).toHaveBeenCalledTimes(1)
  })

  it('reports a confirmed restore even if directory refresh fails and offers a read-only retry', async () => {
    api.directory.mockResolvedValueOnce(emptyDirectory).mockRejectedValueOnce(new Error('Directory unavailable')).mockResolvedValue(filledDirectory)
    api.recentlyDeleted.mockResolvedValueOnce([deleted]).mockResolvedValue([])
    const { user, dialog, confirm } = await openRestore()
    await user.type(within(dialog).getByRole('textbox', { name: 'Restore reason' }), reasonText)
    await user.click(confirm)
    expect(await screen.findByText(/restored to the Separated list/)).toBeVisible()
    await user.click(await screen.findByRole('button', { name: 'Refresh lists' }))
    expect(await screen.findByRole('table')).toHaveTextContent(deleted.displayName)
    expect(screen.queryByText(/could not refresh/)).not.toBeInTheDocument()
    expect(api.restore).toHaveBeenCalledTimes(1)
  })
})
