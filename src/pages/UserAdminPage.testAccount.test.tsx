import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { UserAdminPage } from './UserAdminPage'
import { employeeRoleTestUser, roleFixture } from '../test/employeeRoleFixtures'

const api = vi.hoisted(() => ({ session: vi.fn(), roles: vi.fn(), rpc: vi.fn(), send: vi.fn() }))
vi.mock('../lib/supabase', () => ({ getSupabaseClient: () => ({
  rpc: api.rpc,
  auth: { getSession: async () => ({ data: { session: { access_token: 'synthetic-test' } }, error: null }) },
}) }))
vi.mock('../data/auth', async (original) => ({
  ...await original<typeof import('../data/auth')>(), getSessionContext: api.session,
}))
vi.mock('../data/accessControl', async (original) => ({
  ...await original<typeof import('../data/accessControl')>(), getAccessControlCenter: api.roles,
}))
vi.mock('../data/platformPresence', async (original) => ({
  ...await original<typeof import('../data/platformPresence')>(), getPlatformPresenceDirectory: async () => ({ people: [] }),
}))

const actor = { ...employeeRoleTestUser, role: 'admin', isTraining: false }
const guard = '20000000-0000-4000-8000-000000000001'
const hr = '20000000-0000-4000-8000-000000000002'
const dispatcher = '20000000-0000-4000-8000-000000000003'
const created = {
  ...employeeRoleTestUser, id: '20000000-0000-4000-8000-000000000004', employeeNumber: 'TEST-2', username: 'fixture2',
  firstName: 'Renée', lastName: 'O’Neil', isTraining: true, role: 'dispatcher',
}
const directory = { serverTimestamp: '2026-12-27T21:00:00Z', currentEmployeeId: actor.id, users: [actor] }
const receipt = { ok: true, account: { employeeId: created.id, employeeNumber: created.employeeNumber, username: created.username, ready: true } }
const permissions = ['admin.users.manage', 'admin.users.invite', 'admin.roles.manage']
const password = 'Isolated#Setup54'
const add = { name: 'Add Test Account' }

beforeEach(() => {
  vi.stubGlobal('fetch', api.send.mockReset().mockResolvedValue(Response.json(receipt)))
  api.session.mockReset().mockResolvedValue({ employeeId: actor.id, role: 'admin', permissions })
  api.rpc.mockReset().mockResolvedValue({ data: directory })
  api.roles.mockReset().mockResolvedValue({
    roles: [roleFixture(guard, 'Guard', 'guard'), roleFixture(dispatcher, 'Dispatcher', 'dispatcher'),
      roleFixture(hr, 'Human Resources Employee', null), roleFixture('system_admin', 'Protected', null),
      roleFixture('admin', 'Admin', 'admin'), { ...roleFixture('old', 'Inactive', null), active: false }],
    users: [],
  })
  HTMLDialogElement.prototype.showModal = vi.fn(function (this: HTMLDialogElement) { this.open = true })
  HTMLDialogElement.prototype.close = vi.fn(function (this: HTMLDialogElement) { this.open = false })
})
afterEach(() => { vi.unstubAllGlobals() })

function renderDirectory() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity }, mutations: { retry: 3, retryDelay: 1 } } })
  render(<MemoryRouter><QueryClientProvider client={client}><UserAdminPage /></QueryClientProvider></MemoryRouter>)
  return client
}

async function openSetup() {
  const client = renderDirectory()
  const button = await screen.findByRole('button', add)
  await waitFor(() => expect(button).toBeEnabled())
  fireEvent.click(button)
  const dialog = within(screen.getByRole('dialog', add))
  const fill = (label: string, value: string) => fireEvent.change(dialog.getByLabelText(label), { target: { value } })
  fill('First name', created.firstName)
  fill('Last name', created.lastName)
  expect(dialog.getByLabelText('Username')).toHaveValue('roneil')
  fill('Username', 'Fixture2')
  expect(dialog.queryByLabelText(/email/i)).toBeNull()
  expect(dialog.queryByText(/temporary|activation|onboarding/i)).toBeNull()
  expect(dialog.getByText(/excluded from payroll/)).toBeVisible()
  const zone = dialog.getByRole('combobox', { name: 'Employee time zone' })
  expect(zone).toBeRequired()
  expect(zone).toHaveValue('')
  fireEvent.change(zone, { target: { value: 'America/Phoenix' } })
  const fillPassword = (secret = password, confirm = secret) => {
    fill('Set password', secret)
    fill('Confirm password', confirm)
  }
  fillPassword()
  const submit = () => fireEvent.click(dialog.getByRole('button', { name: /Create Test Account|Resume setup/ }))
  return { dialog, client, fillPassword, submit }
}

describe('User Accounts test account setup', () => {
  it.each(['supervisor', 'dispatcher', 'guard'])('denies a delegated %s with the same grants', async role => {
    api.session.mockResolvedValue({ employeeId: actor.id, role, permissions })
    renderDirectory()
    expect(await screen.findByRole('button', { name: 'Add employee' })).toBeEnabled()
    expect(screen.queryByRole('button', add)).toBeNull()
    expect(api.send).not.toHaveBeenCalled()
  })

  it('keeps invite-only users on the original directory without granting setup', async () => {
    api.session.mockResolvedValue({ employeeId: actor.id, role: 'admin', permissions: ['admin.users.invite'] })
    renderDirectory()
    await screen.findByRole('button', { name: 'Manage' })
    expect(api.rpc).toHaveBeenCalledWith('get_admin_user_directory')
    expect(screen.queryByRole('button', add)).toBeNull()
  })

  it('labels test accounts and limits invite-only onboarding to ordinary employees on the original directory', async () => {
    api.session.mockResolvedValue({ employeeId: actor.id, role: 'supervisor', permissions: ['admin.users.invite'] })
    const ordinary = {
      ...employeeRoleTestUser, id: '20000000-0000-4000-8000-000000000005', isTraining: false,
      personalEmail: 'employee@example.invalid',
    }
    api.rpc.mockResolvedValue({ data: { ...directory, users: [created, ordinary] } })
    renderDirectory()
    const testRow = within(await screen.findByRole('row', { name: /@fixture2/ }))
    expect(api.rpc).toHaveBeenCalledWith('get_admin_user_directory')
    expect(testRow.getByText('Test account')).toBeVisible()
    fireEvent.click(testRow.getByRole('button', { name: 'Manage' }))
    const testDialog = within(screen.getByRole('dialog'))
    expect(testDialog.queryByRole('button', { name: 'Onboarding' })).toBeNull()
    fireEvent.click(testDialog.getByRole('button', { name: 'Login & Security' }))
    expect(testDialog.queryByRole('button', { name: /onboarding|send welcome email|login instructions|send invite/i })).toBeNull()
    fireEvent.click(testDialog.getByRole('button', { name: 'Close dialog' }))

    const ordinaryRow = within(screen.getByRole('row', { name: /@sample\.employee/ }))
    expect(ordinaryRow.queryByText('Test account')).toBeNull()
    fireEvent.click(ordinaryRow.getByRole('button', { name: 'Manage' }))
    const ordinaryDialog = within(screen.getByRole('dialog'))
    fireEvent.click(ordinaryDialog.getByRole('button', { name: 'Onboarding' }))
    expect(ordinaryDialog.getByRole('button', { name: 'Send welcome email' })).toBeEnabled()
    expect(ordinaryDialog.getByRole('button', { name: 'Email login instructions' })).toBeEnabled()
    expect(api.send).not.toHaveBeenCalled()
  })

  it('waits for a verified role list before allowing role assignment', async () => {
    api.roles.mockRejectedValueOnce(new Error('Unavailable'))
    renderDirectory()
    fireEvent.click(await screen.findByRole('button', { name: 'Refresh roles' }))
    await waitFor(() => expect(screen.getByRole('button', add)).toBeEnabled())
    expect(api.send).not.toHaveBeenCalled()
  })

  it('retains the successful receipt if directory refresh fails and does not replay a write', async () => {
    const { submit } = await openSetup()
    api.rpc.mockResolvedValueOnce({ error: { code: 'unavailable' } })
    submit()
    expect(await screen.findByText('Users unavailable')).toBeVisible()
    expect(screen.getByText(/@fixture2 .* ready to sign in/)).toBeVisible()
    expect(api.send).toHaveBeenCalledOnce()
  })

  it('sends only one authorized request, excludes admin roles, and refreshes the registered account', async () => {
    let finish!: (reply: Response) => void
    api.send.mockReturnValueOnce(new Promise(resolve => { finish = resolve }))
    const { dialog, client, submit } = await openSetup()
    expect(api.rpc).toHaveBeenCalledWith('sygilant_admin_user_directory')
    fireEvent.click(dialog.getByRole('button', { name: 'Manage roles' }))
    expect(dialog.queryByRole('checkbox', { name: /Admin|Protected|Inactive/ })).toBeNull()
    fireEvent.click(dialog.getByRole('button', { name: 'Make Dispatcher the primary workforce role' }))
    fireEvent.click(dialog.getByRole('checkbox', { name: 'Human Resources Employee' }))
    fireEvent.change(dialog.getByRole('combobox', { name: 'Employment' }), { target: { value: 'flex' } })
    const input = dialog.getByLabelText('Set password') as HTMLInputElement
    submit()
    for (let i = 0; i < 25; i++) fireEvent.submit(input.form!)
    expect(input).toHaveValue('')
    expect(input).toBeDisabled()
    expect(dialog.getByRole('button', { name: 'Close dialog' })).toBeDisabled()
    await waitFor(() => expect(api.send).toHaveBeenCalledOnce())
    const [path, request] = api.send.mock.calls[0]
    expect(path).toBe('/api/v1/admin/users/test-accounts')
    expect(request.method).toBe('POST')
    expect(request.redirect).toBe('error')
    expect(request.headers.get('authorization')).toBe('Bearer synthetic-test')
    expect(JSON.parse(request.body)).toEqual({
      requestId: expect.stringMatching(/^[a-f0-9-]{36}$/), firstName: created.firstName, lastName: created.lastName,
      username: created.username, role: 'dispatcher', accessRoleIds: [hr], timeZone: 'America/Phoenix', employmentType: 'flex', password,
    })
    api.rpc.mockResolvedValue({ data: { ...directory, users: [created] } })
    await act(async () => finish(Response.json(receipt)))
    expect(await screen.findByText(/@fixture2 .* ready to sign in/)).toBeVisible()
    expect(await screen.findByText('Test account')).toBeVisible()
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(api.roles).toHaveBeenCalledTimes(2)
    expect(api.send).toHaveBeenCalledOnce()
    expect(client.getMutationCache().getAll()).toHaveLength(0)
    expect(JSON.stringify(client.getQueryCache().getAll().map(q => q.state))).not.toContain(password)
    fireEvent.click(screen.getByRole('button', { name: 'Manage' }))
    expect(screen.queryByRole('button', { name: 'Onboarding' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Login & Security' }))
    expect(screen.getByText(/resume it in Add Test Account/)).toBeVisible()
    expect(screen.queryByRole('button', { name: /Open onboarding|Send password reset|login instructions/ })).toBeNull()
  })

  it('validates both apps’ password policies and limits setup to Guard without role management', async () => {
    api.session.mockResolvedValue({ employeeId: actor.id, role: 'admin', permissions: ['admin.users.manage'] })
    const { dialog, fillPassword, submit } = await openSetup()
    expect(dialog.queryByRole('button', { name: 'Manage roles' })).toBeNull()
    for (const [value, failure] of [['Short1!', '12 characters'], ['HelloFixture2!7', 'username'], ['WelCome#Example4', 'common'],
      ['Ab!2' + 'Ω'.repeat(35), '72 UTF-8 bytes'], ['UpperLower123Ω', 'punctuation']]) {
      fillPassword(value)
      submit()
      expect(dialog.getByRole('alert')).toHaveTextContent(failure)
    }
    fillPassword(password, 'unmatched')
    submit()
    expect(dialog.getByRole('alert')).toHaveTextContent(/do not match/)
    expect(api.send).not.toHaveBeenCalled()
    fillPassword()
    submit()
    await screen.findByText(/ready to sign in/)
    expect(JSON.parse(api.send.mock.calls[0][1].body)).toMatchObject({ role: 'guard', accessRoleIds: [] })
  })

  it.each(['network', 'provider', 'wrong-receipt', 'unconfirmed'])('resumes %s with the same identity only on demand', async failure => {
    if (failure === 'network') api.send.mockRejectedValueOnce(new Error(password))
    if (failure === 'wrong-receipt') api.send.mockResolvedValueOnce(Response.json({ ...receipt, account: { ...receipt.account, username: 'another' } }))
    if (failure === 'provider') api.send.mockResolvedValueOnce(Response.json({ error: 'training_password_rejected', detail: password }, { status: 422 }))
    if (failure === 'unconfirmed') api.send.mockResolvedValueOnce(Response.json({ error: 'training_setup_unconfirmed', detail: password }, { status: 503 }))
    const { dialog, fillPassword, submit } = await openSetup()
    submit()
    expect(await dialog.findByRole('alert')).not.toHaveTextContent(password)
    expect(dialog.getByLabelText('Username')).toBeDisabled()
    expect(dialog.getByLabelText('Set password')).toHaveValue('')
    expect(dialog.getByLabelText('Confirm password')).toHaveValue('')
    expect(api.send).toHaveBeenCalledOnce()
    fillPassword(failure === 'provider' ? 'New#Fixture458' : password)
    submit()
    expect(await screen.findByText(/ready to sign in/)).toBeVisible()
    expect(api.send).toHaveBeenCalledTimes(2)
    const requests = api.send.mock.calls.map(([, options]) => ({ ...JSON.parse(options.body), password: undefined }))
    expect(requests[1]).toEqual(requests[0])
  })
})
