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
  firstName: 'Renée', lastName: 'O’Neil', isTraining: true, role: 'guard',
}
const directory = { serverTimestamp: '2026-12-27T21:00:00Z', currentEmployeeId: actor.id, users: [actor] }
const receipt = { ok: true, account: { employeeId: created.id, employeeNumber: created.employeeNumber, username: created.username, ready: true } }
const permissions = ['admin.users.manage', 'admin.users.invite', 'admin.roles.manage']
const password = 'Isolated#Setup54'
const add = { name: 'Add Test Account' }
const manage = { name: 'Manage test access' }
const testUser = {
  ...created, accountStatus: 'active', account: {
    authUserId: guard, invitedAt: null, activatedAt: directory.serverTimestamp, disabledAt: null, lastSignInAt: null,
    mustChangePassword: false, passwordChangedAt: null, mfaEnrolledAt: null, isBootstrapAdmin: false, status: 'active',
  },
}
const snapshot = { ok: true, revision: 5, serverTime: directory.serverTimestamp, accounts: [
  { employeeId: created.id, state: 'active', guardEligible: true, expiresAt: '2026-12-28T09:00:00+00:00' },
] }

beforeEach(() => {
  vi.stubGlobal('fetch', api.send.mockReset().mockResolvedValue(Response.json(receipt)))
  api.session.mockReset().mockResolvedValue({ employeeId: actor.id, role: 'admin', hasMfa: true, permissions })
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

it('finds onboarding accounts and preserves the employee number and job title in account review', async () => {
  const onboarding = { ...created, isTraining: false, status: 'onboarding', jobTitle: 'Onboarding role' }
  api.rpc.mockResolvedValue({ data: { ...directory, users: [actor, onboarding] } })
  renderDirectory()
  const row = await screen.findByRole('row', { name: /TEST-2/ })
  expect(within(row).getByText('No BFN on file')).toBeVisible()
  const status = screen.getByRole('combobox', { name: 'Employment' })
  fireEvent.change(status, { target: { value: 'active' } })
  expect(screen.queryByRole('row', { name: /TEST-2/ })).toBeNull()
  fireEvent.change(status, { target: { value: 'onboarding' } })
  fireEvent.click(screen.getByRole('button', { name: 'Manage' }))
  const summary = within(screen.getByRole('region', { name: 'Selected employee account summary' }))
  expect(summary.getByText(onboarding.jobTitle)).toBeVisible()
  expect(summary.getByText(onboarding.employeeNumber)).toBeVisible()
  expect(api.send).not.toHaveBeenCalled()
})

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
  expect(dialog.getByRole('spinbutton', { name: 'Access hours' })).toHaveValue(12)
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

async function openAccess() {
  api.rpc.mockResolvedValue({ data: { ...directory, users: [actor, testUser] } })
  api.send.mockImplementation(async () => Response.json(snapshot))
  const client = renderDirectory()
  fireEvent.click(await screen.findByRole('button', manage))
  const dialog = within(screen.getByRole('dialog', manage))
  const extend = await dialog.findByRole('button', { name: 'Extend' })
  await waitFor(() => expect(extend).toBeEnabled())
  return { client, dialog, extend }
}

describe('System Admin test access', () => {
  it.each([
    { ...actor, isTraining: true }, { ...actor, status: 'inactive' }, { ...actor, accountStatus: 'disabled' },
    { ...actor, role: 'supervisor' }, { ...actor, isTraining: undefined },
  ])('requires a positive active non-training admin directory identity %#', async current => {
    api.rpc.mockResolvedValue({ data: { ...directory, users: [current, testUser] } })
    renderDirectory()
    await screen.findByRole('row', { name: /@fixture2/ })
    expect(screen.queryByRole('button', add)).toBeNull()
    expect(screen.queryByRole('button', manage)).toBeNull()
    expect(api.send).not.toHaveBeenCalled()
  })

  it('does not expose controls for self, ordinary, suspended, disabled, unready or inactive accounts', async () => {
    const disabled = { ...testUser, id: hr, username: 'blocked1', accountStatus: 'disabled' }
    const unready = { ...testUser, id: dispatcher, username: 'unready', account: { ...testUser.account, activatedAt: null } }
    const inactive = { ...testUser, id: guard, username: 'inactive', status: 'inactive' }
    api.rpc.mockResolvedValue({ data: { ...directory, users: [actor, testUser, disabled, unready, inactive] } })
    api.send.mockImplementation(async () => Response.json({ ...snapshot, accounts: [
      { employeeId: created.id, state: 'blocked', guardEligible: true, expiresAt: null },
      ...[actor.id, hr, dispatcher, guard].map(employeeId => ({ employeeId, state: 'inactive', guardEligible: true, expiresAt: null })),
    ] }))
    renderDirectory()
    fireEvent.click(await screen.findByRole('button', manage))
    const dialog = within(screen.getByRole('dialog', manage))
    expect(await dialog.findAllByText('Test access blocked')).toHaveLength(4)
    expect(dialog.queryByText(/sample.employee/)).toBeNull()
    expect(dialog.queryByRole('button', { name: /^(Activate|Extend|Deactivate)$/ })).toBeNull()
    expect(dialog.getByRole('button', { name: 'Deactivate all' })).toBeDisabled()
    expect(api.send.mock.calls.every(([, options]) => JSON.parse(options.body).action === 'list')).toBe(true)
  })

  it('keeps legacy non-Guard and mixed-role accounts visible without offering a new window', async () => {
    const prior = { ...testUser, id: dispatcher, role: 'dispatcher', username: 'olddispatcher' }
    const mixed = { ...testUser, id: hr, role: 'guard', username: 'mixed' }
    const stale = { ...testUser, id: guard, role: 'supervisor', username: 'olddirectory' }
    api.rpc.mockResolvedValue({ data: { ...directory, users: [actor, testUser, prior, mixed, stale] } })
    api.send.mockImplementation(async () => Response.json({ ...snapshot, accounts: [
      ...snapshot.accounts,
      { employeeId: prior.id, state: 'blocked', guardEligible: false, expiresAt: null },
      { employeeId: mixed.id, state: 'blocked', guardEligible: false, expiresAt: null },
      { employeeId: stale.id, state: 'inactive', guardEligible: true, expiresAt: null },
    ] }))
    renderDirectory()
    fireEvent.click(await screen.findByRole('button', manage))
    const dialog = within(screen.getByRole('dialog', manage))
    for (const { username } of [prior, mixed, stale]) {
      const row = within(await dialog.findByRole('article', { name: '@' + username }))
      expect(row.getByText('Test access blocked · Guard only')).toBeVisible()
      expect(row.queryByRole('button', { name: /Activate|Extend/ })).toBeNull()
    }
    expect(dialog.getAllByRole('button', { name: 'Extend' })).toHaveLength(1)
    expect(api.send.mock.calls.every(([, options]) => JSON.parse(options.body).action === 'list')).toBe(true)
  })

  it('does not offer access management or setup to an unverified admin', async () => {
    api.session.mockResolvedValue({ employeeId: actor.id, role: 'admin', hasMfa: false, permissions })
    api.rpc.mockResolvedValue({ data: { ...directory, users: [actor, testUser] } })
    renderDirectory()
    await screen.findByRole('row', { name: /@fixture2/ })
    expect(screen.queryByRole('button', manage)).toBeNull()
    expect(screen.queryByRole('button', add)).toBeNull()
    expect(api.send).not.toHaveBeenCalled()
  })

  it.each(['active', 'inactive', 'expired'])('rejects a %s snapshot without Guard eligibility', async state => {
    api.rpc.mockResolvedValue({ data: { ...directory, users: [actor, testUser] } })
    api.send.mockImplementation(async () => Response.json({ ...snapshot, accounts: [{
      employeeId: created.id, state, guardEligible: false, expiresAt: state === 'inactive' ? null : snapshot.accounts[0].expiresAt,
    }] }))
    renderDirectory()
    fireEvent.click(await screen.findByRole('button', manage))
    const dialog = within(screen.getByRole('dialog', manage))
    expect(await dialog.findByRole('alert')).toHaveTextContent('Test access could not be loaded')
    expect(dialog.queryByRole('button', { name: /^(Activate|Extend|Deactivate)$/ })).toBeNull()
    expect(api.send.mock.calls.every(([, options]) => JSON.parse(options.body).action === 'list')).toBe(true)
  })

  it('permits deactivation but not grants without role management', async () => {
    api.session.mockResolvedValue({ employeeId: actor.id, role: 'admin', hasMfa: true, permissions: ['admin.users.manage'] })
    api.rpc.mockResolvedValue({ data: { ...directory, users: [actor, testUser] } })
    api.send.mockImplementation(async () => Response.json(snapshot))
    renderDirectory()
    fireEvent.click(await screen.findByRole('button', manage))
    const dialog = within(screen.getByRole('dialog', manage))
    await waitFor(() => expect(dialog.getByRole('button', { name: 'Deactivate' })).toBeEnabled())
    expect(dialog.getByRole('button', { name: 'Deactivate all' })).toBeEnabled()
    expect(dialog.queryByRole('spinbutton')).toBeNull()
    expect(dialog.queryByRole('button', { name: /^(Activate|Extend)$/ })).toBeNull()
  })

  it('stops an invalid or excessive extension and locks duplicate submissions until the refreshed snapshot', async () => {
    const { dialog, extend } = await openAccess()
    const hours = dialog.getByRole('spinbutton', { name: 'Access hours' })
    for (const value of ['', '0', '1.5', '157', '169']) {
      fireEvent.change(hours, { target: { value } })
      expect(extend).toBeDisabled()
    }
    fireEvent.change(hours, { target: { value: '156' } })
    expect(extend).toBeEnabled()
    let finish!: (response: Response) => void
    const updated = { ...snapshot, revision: 6, accounts: [{ ...snapshot.accounts[0], expiresAt: '2027-01-03T21:00:00Z' }] }
    api.send.mockClear().mockReturnValueOnce(new Promise(resolve => { finish = resolve }))
      .mockImplementation(async () => Response.json(updated))
    act(() => { extend.click(); extend.click() })
    await waitFor(() => expect(api.send).toHaveBeenCalledOnce())
    expect(dialog.getByRole('button', { name: 'Close dialog' })).toBeDisabled()
    expect(dialog.getByRole('button', { name: 'Deactivate all' })).toBeDisabled()
    expect(JSON.parse(api.send.mock.calls[0][1].body)).toEqual({
      employeeId: created.id, activationHours: 156, action: 'extend', revision: 5, requestId: expect.stringMatching(/^[a-f0-9-]{36}$/),
    })
    await act(async () => finish(Response.json(updated)))
    expect(await dialog.findByText(/Extension limit reached/)).toBeVisible()
    expect(await dialog.findByText(/@fixture2 · Active until 01\/03\/2027.*MST/)).toBeVisible()
    expect(api.send.mock.calls.map(([, options]) => JSON.parse(options.body).action)).toEqual(['extend', 'list'])
  })

  it.each([400, 403, 409, 503, 200])('refreshes and never retries a failed or ambiguous %s write', async status => {
    const { dialog, extend } = await openAccess()
    api.send.mockClear().mockResolvedValueOnce(Response.json({ ...snapshot, detail: 'private diagnostic' }, { status }))
    fireEvent.click(extend)
    expect(await dialog.findByRole('alert')).not.toHaveTextContent('private diagnostic')
    await waitFor(() => expect(extend).toBeEnabled())
    expect(api.send.mock.calls.map(([, options]) => JSON.parse(options.body).action)).toEqual(['extend', 'list'])
  })

  it('dismisses the access manager on identity change without showing the prior admin’s results', async () => {
    const { client, dialog } = await openAccess()
    fireEvent.click(dialog.getByRole('button', { name: 'Deactivate all' }))
    expect(dialog.getByRole('button', { name: 'Confirm deactivate all' })).toBeVisible()
    api.session.mockResolvedValue({ employeeId: hr, role: 'admin', hasMfa: true, permissions })
    await act(async () => { await client.invalidateQueries({ queryKey: ['session-context'] }) })
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(screen.queryByText(/Active until/)).toBeNull()
    expect(api.send.mock.calls.every(([, options]) => JSON.parse(options.body).action === 'list')).toBe(true)
  })
})

describe('User Accounts test account setup', () => {
  it.each(['supervisor', 'dispatcher', 'guard'])('denies a delegated %s with the same grants', async role => {
    api.session.mockResolvedValue({ employeeId: actor.id, role, hasMfa: true, permissions })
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
    expect(ordinaryDialog.queryByRole('button', { name: 'Email login instructions' })).toBeNull()
    expect(api.send).not.toHaveBeenCalled()
  })

  it('keeps Guard-only creation independent of the employee role catalog', async () => {
    api.roles.mockRejectedValueOnce(new Error('Unavailable'))
    renderDirectory()
    const refresh = await screen.findByRole('button', { name: 'Refresh roles' })
    expect(refresh).toBeEnabled()
    fireEvent.click(screen.getByRole('button', add))
    const dialog = within(screen.getByRole('dialog', add))
    expect(dialog.queryByRole('button', { name: 'Manage roles' })).toBeNull()
    expect(dialog.getByRole('button', { name: 'Create Test Account' })).toBeEnabled()
    fireEvent.click(dialog.getByRole('button', { name: 'Cancel' }))
    fireEvent.click(refresh)
    await waitFor(() => expect(refresh).not.toBeInTheDocument())
    expect(api.send).not.toHaveBeenCalled()
  })

  it('requires a whole 1–168 hour window and sends the selected number on setup', async () => {
    const { dialog, submit } = await openSetup()
    const hours = dialog.getByRole('spinbutton', { name: 'Access hours' }) as HTMLInputElement
    for (const value of ['', '0', '1.5', '169']) {
      fireEvent.change(hours, { target: { value } })
      fireEvent.submit(hours.form!)
      expect(dialog.getByRole('alert')).toHaveTextContent('1–168 whole hours')
    }
    expect(api.send).not.toHaveBeenCalled()
    fireEvent.change(hours, { target: { value: '168' } })
    submit()
    await screen.findByText(/ready to sign in/)
    expect(JSON.parse(api.send.mock.calls[0][1].body).activationHours).toBe(168)
  })

  it('retains the successful receipt if directory refresh fails and does not replay a write', async () => {
    const { submit } = await openSetup()
    api.rpc.mockResolvedValueOnce({ error: { code: 'unavailable' } })
    submit()
    expect(await screen.findByText('Users unavailable')).toBeVisible()
    expect(screen.getByText(/@fixture2 .* ready to sign in/)).toBeVisible()
    expect(api.send).toHaveBeenCalledOnce()
  })

  it('sends only one Guard-only request, hides role assignments and refreshes the registered account', async () => {
    let finish!: (reply: Response) => void
    api.send.mockReturnValueOnce(new Promise(resolve => { finish = resolve }))
    const { dialog, client, submit } = await openSetup()
    expect(api.rpc).toHaveBeenCalledWith('sygilant_admin_user_directory')
    expect(dialog.getByText(/Guard only in SygShift and Sygilant/)).toBeVisible()
    expect(dialog.queryByRole('button', { name: 'Manage roles' })).toBeNull()
    expect(dialog.queryByRole('checkbox')).toBeNull()
    expect(dialog.queryByText(/Dispatcher|Human Resources Employee|Protected|Inactive/)).toBeNull()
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
      username: created.username, role: 'guard', accessRoleIds: [], timeZone: 'America/Phoenix', employmentType: 'flex', activationHours: 12, password,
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
    expect(screen.queryByRole('button', { name: 'Manage roles' })).toBeNull()
    expect(screen.getByText(/Test accounts are Guard only. Role assignments are read-only/)).toBeVisible()
    fireEvent.click(screen.getByRole('button', { name: 'Login & Security' }))
    expect(screen.getByText(/resume it in Add Test Account/)).toBeVisible()
    expect(screen.queryByRole('button', { name: /Open onboarding|Send password reset|login instructions/ })).toBeNull()
  })

  it('validates both apps’ password policies and limits setup to Guard without role management', async () => {
    api.session.mockResolvedValue({ employeeId: actor.id, role: 'admin', hasMfa: true, permissions: ['admin.users.manage'] })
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
    expect(dialog.getByRole('spinbutton', { name: 'Access hours' })).toBeDisabled()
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
