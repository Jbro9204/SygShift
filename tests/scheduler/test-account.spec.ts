import { randomUUID } from 'node:crypto'
import { expect, test, type Page } from '@playwright/test'
import { employeeRoleTestUser, roleFixture } from '../../src/test/employeeRoleFixtures'

const origin = 'http://127.0.0.1:4298'
const endpoint = '/api/v1/admin/users/test-accounts'
const roles = [
  roleFixture(randomUUID(), 'Admin', 'admin'),
  roleFixture(randomUUID(), 'Guard', 'guard'),
  roleFixture(randomUUID(), 'Supervisor', 'supervisor'),
  roleFixture(randomUUID(), 'Operations Manager', null),
]

// The mandatory Chromium projects already provide a loopback-only Vite server.
// Override the fixture's client only in this browser context. Keep the actual
// page, session/directory/roles parsers, form, password rules and POST client.
async function openDirectory(page: Page, role: 'admin' | 'supervisor', existing = false) {
  const adminId = randomUUID()
  const now = '2026-12-20T12:00:00Z'
  const account = { authUserId: randomUUID(), invitedAt: now, activatedAt: now, disabledAt: null,
    lastSignInAt: null, mustChangePassword: false, passwordChangedAt: null, mfaEnrolledAt: null,
    isBootstrapAdmin: false, status: 'active' }
  const actor = { ...employeeRoleTestUser, id: adminId, role, isTraining: false, account, accountStatus: 'active' }
  const created = { ...employeeRoleTestUser, id: randomUUID(), employeeNumber: 'TEST-002', username: 'aleeqatest',
    firstName: 'Avery', lastName: 'Lee', role: 'guard', employmentType: 'hourly', jobTitle: null,
    isTraining: true, accountStatus: 'active', account: { ...account, authUserId: randomUUID() } }
  const retired = { ...created, id: randomUUID(), employeeNumber: 'TEST-003', username: 'priorqa',
    firstName: 'Prior', lastName: 'Tester', role: 'scheduler', account: { ...account, authUserId: randomUUID() } }
  const mixed = { ...created, id: randomUUID(), employeeNumber: 'TEST-004', username: 'mixedqa',
    firstName: 'Mixed', lastName: 'Tester', account: { ...account, authUserId: randomUUID() } }
  const permissions = ['admin.users.manage', 'admin.roles.manage', 'admin.users.invite']
  const unexpected: string[] = []
  const submissions: Record<string, unknown>[] = []
  const release = Promise.withResolvers<void>()
  let complete = existing
  let revision = 7
  let state = 'expired'
  let end: string | null = now
  const changes: Record<string, unknown>[] = []
  page.on('pageerror', error => unexpected.push(error.message))
  await page.context().route('**/*', async route => {
    const request = route.request()
    const url = new URL(request.url())
    if (url.origin === origin && request.method() === 'GET') {
      if (url.pathname === '/tests/fixtures/scheduler-qa-data.ts' && !url.searchParams.has('baseline')) {
        return route.fulfill({ contentType: 'text/javascript', body: `
          export * from './scheduler-qa-data.ts?baseline'
          export const getSupabaseClient = () => ({
            auth: { getSession: async () => ({ data: { session: { access_token: 'fixture-only' } } }) },
            rpc: async name => ({ data: await fetch('/fixture/' + name).then(r => r.json()), error: null, status: 200 }),
          })
        ` })
      }
      switch (url.pathname) {
        case '/fixture/get_session_context_emergency':
          return route.fulfill({ json: { employee_id: adminId, username: 'fixture', display_name: 'Sample Employee',
            permissions, role, active: true, accessGeneration: 1, authSessionActive: true, emergencyAccessEnforced: true,
            emergencyAccessState: 'active', has_mfa: true, mfa_required: true, mfa_enrolled_at: now,
            must_change_password: false, password_changed_at: null } })
        case '/fixture/sygilant_admin_user_directory':
          return route.fulfill({ json: { serverTimestamp: now, currentEmployeeId: adminId,
            users: complete ? [actor, created, retired, mixed] : [actor] } })
        case '/fixture/get_platform_presence_directory':
          return route.fulfill({ json: { serverTimestamp: now, currentEmployeeId: adminId, people: [] } })
        case '/fixture/get_access_control_center':
          return route.fulfill({ json: { generatedAt: now, permissions: [], roles, users: [] } })
      }
      if (!url.pathname.startsWith('/api/') && !url.pathname.startsWith('/fixture/')) return route.continue()
    }
    if (request.method() === 'POST' && url.href === origin + endpoint) {
      const { password, ...setup } = request.postDataJSON()
      submissions.push({ ...setup, hasPassword: typeof password === 'string' && password.length > 12 })
      await release.promise
      complete = true
      state = 'active'
      end = new Date(Date.parse(now) + setup.activationHours * 3_600_000).toISOString()
      return route.fulfill({ json: { ok: true, account: { ready: true, username: created.username,
        employeeNumber: created.employeeNumber, employeeId: created.id } } })
    }
    if (request.method() === 'POST' && url.href === origin + endpoint + '/access') {
      const body = request.postDataJSON()
      if (body.action !== 'list') {
        changes.push(body)
        if (body.revision !== revision) return route.fulfill({ status: 409, json: {} })
        revision++
        if (body.action === 'activate' || body.action === 'extend') {
          state = 'active'
          end = new Date(Date.parse(body.action === 'extend' ? end! : now) + body.activationHours * 3_600_000).toISOString()
        } else {
          state = 'inactive'
          end = null
        }
      }
      return route.fulfill({ json: { ok: true, revision, serverTime: now,
        accounts: complete ? [{ employeeId: created.id, state, guardEligible: true, expiresAt: end },
          ...[retired, mixed].map(user => ({ employeeId: user.id, guardEligible: false, state: 'blocked', expiresAt: null }))] : [] } })
    }
    unexpected.push(request.method() + ' ' + url.pathname)
    return route.abort()
  })
  await page.goto('/tests/fixtures/test-account-ui.html')
  await expect(page.locator('[data-fixture="test-accounts"]')).toBeVisible()
  await expect(page.getByRole('row').filter({ hasText: 'Sample Employee' })).toBeVisible()
  return { submissions, unexpected, release, changes, employeeId: created.id }
}

test('user managers without the primary Admin role cannot start test setup', async ({ page }) => {
  const { submissions, unexpected } = await openDirectory(page, 'supervisor', true)
  await expect(page.getByRole('button', { name: 'Add employee' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Add Test Account' })).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Manage test access' })).toHaveCount(0)
  expect({ submissions, unexpected }).toEqual({ submissions: [], unexpected: [] })
})

test('a System Admin creates one email-free Guard test account with no role picker', async ({ page }) => {
  const { submissions, unexpected, release } = await openDirectory(page, 'admin')
  await page.getByRole('button', { name: 'Add Test Account' }).click()
  const dialog = page.getByRole('dialog', { name: 'Add Test Account' })
  await expect(dialog).toContainText('excluded from payroll')
  await expect(dialog).toContainText('No email is sent')
  await expect(dialog.locator('input[type=email], input[name*="email" i]')).toHaveCount(0)
  await dialog.getByLabel('First name').fill('Avery')
  await dialog.getByLabel('Last name').fill('Lee')
  await expect(dialog.getByLabel('Username')).toHaveValue('alee')
  await dialog.getByLabel('Username').fill('aleeqatest')
  await expect(dialog.getByRole('combobox', { name: 'Employment', exact: true })).toHaveValue('hourly')
  await dialog.getByRole('combobox', { name: 'Employee time zone' }).selectOption('America/Denver')
  const hours = dialog.getByRole('spinbutton', { name: 'Access hours' })
  await expect(hours).toHaveValue('12')
  await hours.fill('2')
  await expect(dialog).toContainText('Guard only in SygShift and Sygilant')
  await expect(dialog.getByRole('button', { name: 'Manage roles' })).toHaveCount(0)
  await expect(dialog.getByRole('checkbox')).toHaveCount(0)
  await expect(dialog.locator('input[name=role],input[name=accessRoleId],select[name=role]')).toHaveCount(0)
  for (const selector of ['html', 'dialog', 'dialog form', 'dialog .form-grid:first-child', 'dialog input[name="username"]', '.modal-actions']) {
    expect(await page.locator(selector).evaluate(el => el.scrollWidth - el.clientWidth), selector).toBeLessThanOrEqual(1)
  }
  const value = 'Qa4!' + randomUUID()
  const password = dialog.getByLabel('Set password')
  const confirmation = dialog.getByLabel('Confirm password')
  await password.fill(value)
  await confirmation.fill(value)
  const submit = dialog.getByRole('button', { name: 'Create Test Account' })
  try {
    await submit.dblclick()
    await expect(dialog.getByRole('status')).toContainText('Creating test account')
    await expect(submit).toBeDisabled()
    await expect(password).toHaveValue('')
    await expect(confirmation).toHaveValue('')
    await expect.poll(() => submissions.length).toBe(1)
    expect(submissions[0]).toEqual({
      requestId: expect.stringMatching(/^[a-f0-9-]{36}$/), firstName: 'Avery', lastName: 'Lee', username: 'aleeqatest',
      role: 'guard', accessRoleIds: [], employmentType: 'hourly', timeZone: 'America/Denver', activationHours: 2, hasPassword: true,
    })
  } finally { release.resolve() }
  await expect(dialog).toHaveCount(0)
  await expect(page.getByText('Test account @aleeqatest (TEST-002) is ready to sign in. No email was sent.')).toBeVisible()
  const row = page.getByRole('row').filter({ hasText: 'Avery Lee' })
  await expect(row).toContainText('Test account')
  await expect(row).toContainText('Guard')
  await expect(row).toContainText('Never signed in')
  await expect(row).toContainText(/Active until 12\/20\/2026.*7:00 AM.*MST/)
  expect(submissions).toHaveLength(1)
  expect(unexpected).toEqual([])
})

test('test access can be activated, extended, stopped, and stopped in bulk only after confirmation', async ({ page }) => {
  const { changes, employeeId, unexpected } = await openDirectory(page, 'admin', true)
  await page.getByRole('button', { name: 'Manage test access' }).click()
  const dialog = page.getByRole('dialog', { name: 'Manage test access' })
  const user = dialog.getByRole('article', { name: '@aleeqatest' })
  await expect(user).toContainText(/Expired 12\/20\/2026/)
  for (const name of ['@priorqa', '@mixedqa']) {
    const blocked = dialog.getByRole('article', { name })
    await expect(blocked).toContainText('Test access blocked · Guard only')
    await expect(blocked.getByRole('button')).toHaveCount(0)
  }
  const hours = dialog.getByRole('spinbutton', { name: 'Access hours' })
  await expect(hours).toHaveValue('12')
  await hours.fill('0')
  await expect(user.getByRole('button', { name: 'Activate' })).toBeDisabled()
  await hours.fill('1')
  await user.getByRole('button', { name: 'Activate' }).click()
  await expect(user).toContainText(/Active until 12\/20\/2026.*6:00 AM.*MST/)
  await hours.fill('2')
  await user.getByRole('button', { name: 'Extend' }).click()
  await expect(user).toContainText(/Active until 12\/20\/2026.*8:00 AM.*MST/)
  for (const selector of ['html', 'dialog', 'dialog .request-form', 'dialog article', 'dialog .modal-actions']) {
    const elements = page.locator(selector)
    await expect(elements).toHaveCount(selector === 'dialog article' ? 3 : 1)
    for (const element of await elements.all()) {
      expect(await element.evaluate(el => el.scrollWidth - el.clientWidth), selector).toBeLessThanOrEqual(1)
    }
  }
  await user.getByRole('button', { name: 'Deactivate', exact: true }).click()
  await expect(user).toContainText('Test access inactive')
  await expect(dialog.getByRole('button', { name: 'Deactivate all' })).toBeDisabled()
  await user.getByRole('button', { name: 'Activate' }).click()
  const stopAll = dialog.getByRole('button', { name: 'Deactivate all', exact: true })
  await stopAll.click()
  await expect(dialog).toContainText('1 active test account')
  await dialog.getByRole('button', { name: 'Cancel' }).click()
  await expect(user).toContainText(/Active until/)
  expect(changes).toHaveLength(4)
  await stopAll.click()
  await dialog.getByRole('button', { name: 'Confirm deactivate all' }).click()
  await expect(dialog).toContainText('All test access deactivated.')
  await expect(user).toContainText('Test access inactive')
  await dialog.getByRole('button', { name: 'Close dialog' }).click()
  await expect(page.getByRole('row').filter({ hasText: 'Avery Lee' })).toContainText('Test access inactive')
  const requestId = expect.stringMatching(/^[a-f0-9-]{36}$/)
  expect(changes).toEqual([
    { action: 'activate', employeeId, activationHours: 1, revision: 7, requestId },
    { action: 'extend', employeeId, activationHours: 2, revision: 8, requestId },
    { action: 'deactivate', employeeId, activationHours: null, revision: 9, requestId },
    { action: 'activate', employeeId, activationHours: 2, revision: 10, requestId },
    { action: 'deactivate_all', employeeId: null, activationHours: null, revision: 11, requestId },
  ])
  expect(new Set(changes.map(change => change.requestId)).size).toBe(5)
  expect(unexpected).toEqual([])
})
