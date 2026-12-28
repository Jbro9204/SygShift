import { describe, expect, it, vi } from 'vitest'
import { manageTrainingAccess, provisionTrainingAccount } from '../worker/trainingAccount'
import { validTrainingSession } from '../worker/trainingSession'

const fields = {
  requestId: '10000000-0000-4000-8000-000000000001', role: 'guard', firstName: 'Test', lastName: 'McTester',
  username: 'tmctester', employmentType: 'hourly', accessRoleIds: [] as string[], timeZone: 'America/Denver',
  password: 'LocalFixture-2026!',
}
const actorId = '20000000-0000-4000-8000-000000000001'
const employeeId = '30000000-0000-4000-8000-000000000001'
const loginId = '40000000-0000-4000-8000-000000000001'
const receipt = { requestId: fields.requestId, username: fields.username, employeeNumber: 'SYG-TEST', employeeId,
  authEmail: fields.username + '@accounts.sygshift.invalid', ready: false }

function setup() {
  const prepare = vi.fn(async (_data: Record<string, unknown>) => ({ ...receipt }))
  const finish = vi.fn(async (data: Record<string, unknown>) => ({ ...receipt, ready: data.target_auth_user_id === loginId }))
  const create = vi.fn(async (_data: Record<string, unknown>) => ({ id: loginId, email: receipt.authEmail }))
  return { actorId, validPassword: () => true, prepare, finish, create }
}

describe('Worker test session admission', () => {
  it('requires an unexpired Guard window at both the database and Worker clocks, capped at 168 hours', () => {
    const now = Date.now()
    const time = (ms: number) => new Date(now + ms).toISOString()
    const max = 168 * 3_600_000
    const valid = { is_training: true, role: 'guard', training_guard_eligible: true, mfa_required: false,
      training_server_time: time(0), training_access_until: time(max) }
    expect(validTrainingSession(valid)).toBe(true)
    for (const [start, end] of [[0, 0], [0, max + 1], [-60000, -1], [3600000, max + 3600000]]) {
      expect(validTrainingSession({ ...valid, training_server_time: time(start), training_access_until: time(end) })).toBe(false)
    }
    for (const is_training of [false, undefined]) {
      expect(validTrainingSession({ role: 'supervisor', is_training, mfa_required: true })).toBe(true)
      for (const remainingField of [
        { training_server_time: time(0) }, { training_guard_eligible: false }, { training_access_until: time(max) },
      ]) {
        expect(validTrainingSession({ role: 'guard', is_training, ...remainingField })).toBe(false)
      }
    }
  })
})

describe('test registration and login continuity', () => {
  it('binds the default and custom windows to setup, never to the password provider', async () => {
    for (const hours of [undefined, 1, 12, 168]) {
      const service = setup()
      expect((await provisionTrainingAccount({ ...fields, activationHours: hours }, service)).status).toBe(200)
      expect(service.prepare).toHaveBeenCalledWith(expect.objectContaining({ target_activation_hours: hours ?? 12 }))
      expect(service.create.mock.calls[0][0]).not.toHaveProperty('activationHours')
    }
    for (const hours of [0, '12', 169, 2.5, -1, null, true]) {
      const service = setup()
      expect((await provisionTrainingAccount({ ...fields, activationHours: hours }, service)).status).toBe(400)
      expect(service.prepare).not.toHaveBeenCalled()
    }
  })
  it('uses a server-owned fleet revision, denies malformed edits, and returns only public fields', async () => {
    const request = { action: 'activate', employeeId, activationHours: 12, revision: 2, requestId: fields.requestId }
    const serverTime = new Date().toISOString()
    const account = { employeeId, guardEligible: true, state: 'active', expiresAt: new Date(Date.now() + 43200000).toISOString() }
    const run = vi.fn(async () => ({ ok: true, revision: 3, serverTime, accounts: [{ ...account, loginId }] }))
    for (const bad of [{ action: 'deactivate_all' }, { employeeId: null }, { revision: -1 }, { admin: true },
      { activationHours: null }, { activationHours: 169 }, { action: 'list' }, { requestId: 'x' }]) {
      expect((await manageTrainingAccess({ ...request, ...bad }, run)).status).toBe(400)
    }
    expect(run).not.toHaveBeenCalled()
    expect((await manageTrainingAccess(request, run)).body).toEqual({ ok: true, revision: 3, serverTime, accounts: [account] })
    const legacy = { employeeId, state: 'blocked', expiresAt: null, guardEligible: false }
    const list = async (entry: unknown) => manageTrainingAccess({ action: 'list' },
      async () => ({ ok: true, serverTime, revision: 3, accounts: [entry] }))
    expect((await list(legacy)).body).toMatchObject({ accounts: [legacy] })
    for (const state of ['active', 'inactive', 'expired']) {
      expect((await list({ ...legacy, state, expiresAt: state === 'inactive' ? null : account.expiresAt })).status).toBe(503)
    }
    for (const guardEligible of [undefined, null, 1, 'true']) {
      expect((await list({ ...account, guardEligible })).status).toBe(503)
    }
    expect((await manageTrainingAccess({ ...request, revision: 3 }, run)).status).toBe(503)
    for (const [code, status] of [['PT409', 409], ['42501', 403], ['23514', 400], ['57014', 503]]) {
      expect((await manageTrainingAccess(request, async () => { throw { code } })).status).toBe(status)
    }
  })
  it('supports every employment type and time zone for Guards without extra roles', async () => {
    const service = setup()
    for (const employmentType of ['hourly', 'salary', 'flex']) {
      for (const timeZone of ['America/Denver', 'America/New_York', 'America/Chicago', 'America/Phoenix', 'America/Los_Angeles']) {
        const result = await provisionTrainingAccount({ ...fields, employmentType, timeZone }, service)
        expect(result.status).toBe(200)
        expect(service.prepare).toHaveBeenLastCalledWith(expect.objectContaining({
          target_role: 'guard', target_employment_type: employmentType, target_time_zone: timeZone,
          target_access_role_ids: [],
        }))
        expect(service.create).toHaveBeenLastCalledWith(expect.objectContaining({ app_metadata: expect.objectContaining({ role: 'guard' }) }))
      }
    }
    expect(service.prepare).toHaveBeenCalledTimes(15)
    expect(JSON.stringify([service.prepare.mock.calls, service.finish.mock.calls])).not.toContain(fields.password)
  })

  it.each(['dispatcher', 'scheduler', 'recruiting_licensing', 'supervisor', 'admin', 'custom_chief',
    'human_resources', 'human_resources_employee', 'salesperson', 'operations_manager', 'Guard', null, undefined])(
    'rejects non-Guard role %s even without any additional role', async role => {
      const service = setup()
      expect((await provisionTrainingAccount({ ...fields, role }, service)).status).toBe(400)
      expect(service.prepare).not.toHaveBeenCalled()
      expect(service.create).not.toHaveBeenCalled()
    })

  it('never prepares or resumes a Guard with any extra role or missing role list', async () => {
    const service = setup()
    for (const accessRoleIds of [[employeeId], [actorId, employeeId], ['salesperson'], null, undefined, '']) {
      expect((await provisionTrainingAccount({ ...fields, accessRoleIds }, service)).status).toBe(400)
    }
    expect(service.prepare).not.toHaveBeenCalled()
    expect(service.create).not.toHaveBeenCalled()
    expect(service.finish).not.toHaveBeenCalled()
  })

  it('can retry after an interrupted setup without modifying the password or adding another employee', async () => {
    const service = setup()
    const lost = new Error('Uncertain response')
    service.create.mockRejectedValueOnce(lost)
    expect((await provisionTrainingAccount(fields, service)).status).toBe(503)
    service.finish.mockResolvedValueOnce({ ...receipt, ready: true })
    const response = await provisionTrainingAccount({ ...fields, requestId: crypto.randomUUID() }, service)
    expect(response.status).toBe(200)
    expect(service.finish).toHaveBeenLastCalledWith(expect.objectContaining({ target_request_id: receipt.requestId, target_auth_user_id: null }))
    expect(service.create).toHaveBeenCalledTimes(1)
    service.prepare.mockResolvedValue({ ...receipt, ready: true })
    const repeated = await Promise.all(Array.from({ length: 128 }, () => provisionTrainingAccount(fields, service)))
    expect(repeated.every(value => value.status === 200)).toBe(true)
    expect(service.create).toHaveBeenCalledTimes(1)
    expect(service.finish).toHaveBeenCalledTimes(2)
  })

  it('completes only the single confirmed provider create under repeated concurrent attempts', async () => {
    const service = setup()
    let created = false
    service.create.mockImplementation(async () => {
      if (created) throw new Error('Already created')
      created = true
      return { id: loginId, email: receipt.authEmail }
    })
    const attempts = await Promise.all(Array.from({ length: 50 }, () => provisionTrainingAccount(fields, service)))
    expect(attempts.filter(item => item.status === 200)).toHaveLength(1)
    expect(attempts.filter(item => item.status === 503)).toHaveLength(49)
    expect(service.finish.mock.calls.filter(([args]) => args.target_auth_user_id !== null)).toHaveLength(1)
  })

  it.each([['23505',409],['42501',403],['23514',400],['57014',503]])('handles failed enrollment %s', async (code, status) => {
    const service = setup()
    service.prepare.mockRejectedValueOnce({ code, message: fields.password })
    const reply = await provisionTrainingAccount(fields, service)
    expect(reply.status).toBe(status)
    expect(JSON.stringify(reply)).not.toContain(fields.password)
    expect(service.create).not.toHaveBeenCalled()
    expect(service.finish).not.toHaveBeenCalled()
  })

  it.each([{ employeeId: 'missing' }, { authEmail: 'staff@example.invalid' }, { requestId: '' }, { username: 'other' }])(
    'rejects mismatched prepared targets before contacting the provider %#', async patch => {
      const service = setup()
      service.prepare.mockResolvedValueOnce({ ...receipt, ...patch })
      expect((await provisionTrainingAccount(fields, service)).status).toBe(503)
      expect(service.create).not.toHaveBeenCalled()
    })

  it.each(['preflight', 'password', 'identity', 'link', 'stale', 'unconfirmed'])('does not falsely report a successful %s step', async problem => {
    const service = setup()
    if (problem === 'preflight') service.finish.mockRejectedValueOnce(new Error('Read failed'))
    if (problem === 'password') service.create.mockRejectedValueOnce({ code: 'weak_password' })
    if (problem === 'identity') service.create.mockResolvedValueOnce({ id: loginId, email: 'wrong@example.invalid' })
    if (problem === 'link') service.finish.mockResolvedValueOnce(receipt).mockRejectedValueOnce(new Error('Unknown'))
    if (problem === 'stale') service.finish.mockResolvedValueOnce(receipt).mockResolvedValueOnce({ ...receipt, ready: true, employeeId: actorId })
    if (problem === 'unconfirmed') service.finish.mockResolvedValue(receipt)
    const result = await provisionTrainingAccount(fields, service)
    expect(result.status).toBe(problem === 'password' ? 422 : 503)
    expect(JSON.stringify(result)).not.toContain(fields.password)
    expect(service.create).toHaveBeenCalledTimes(problem === 'preflight' ? 0 : 1)
  })
})
