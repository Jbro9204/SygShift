// The password goes only to the create-only identity API, never to an RPC, log or response.
// A retry reconciles the original operation before it can attempt a new identity.
type Fields = Record<string, unknown>
type Provisioner = {
  actorId: string
  canAssignRoles: boolean
  validPassword: (password: string, username: string) => boolean
  prepare: (fields: Fields) => Promise<unknown>
  finish: (fields: Fields) => Promise<unknown>
  create: (fields: Fields) => Promise<unknown>
}
type Receipt = {
  employeeId: string
  employeeNumber: string
  username: string
  authEmail: string
  requestId: string
  ready: boolean
}

const keys = new Set(['requestId', 'firstName', 'lastName', 'username', 'role', 'employmentType', 'accessRoleIds', 'timeZone', 'password', 'activationHours'])
const roles = new Set(['guard', 'supervisor', 'scheduler', 'dispatcher', 'recruiting_licensing'])
const zones = new Set(['America/Denver', 'America/New_York', 'America/Los_Angeles', 'America/Chicago', 'America/Phoenix'])
const validId = (x: unknown): x is string =>
  typeof x === 'string' && /^[a-f0-9]{8}-[a-f0-9]{4}-[1-5][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(x)
const name = (x: unknown) => typeof x === 'string' && x.length <= 80 && !Array.from(x).some(c => c.charCodeAt(0) < 32 || c.charCodeAt(0) === 127) ? x.trim() : ''
const failure = (status: number, error: string) => ({ status, body: { ok: false as const, error } })
const pending = () => failure(503, 'training_setup_unconfirmed')
const success = ({ employeeId, employeeNumber, username }: Receipt) => ({
  status: 200, body: { ok: true as const, account: { employeeId, employeeNumber, username, ready: true as const } },
})

function receipt(value: unknown, username: string, expected?: Receipt): Receipt {
  const row = value as Partial<Receipt> | null
  if (!row || !validId(row.employeeId) || !validId(row.requestId) || typeof row.ready !== 'boolean'
    || row.username !== username || row.authEmail !== username + '@accounts.sygshift.invalid'
    || typeof row.employeeNumber !== 'string' || !row.employeeNumber.trim() || row.employeeNumber.length > 40
    || (expected && (row.employeeId !== expected.employeeId || row.requestId !== expected.requestId
      || row.employeeNumber !== expected.employeeNumber))) throw new Error('Unconfirmed training account')
  return row as Receipt
}

export async function provisionTrainingAccount(body: Fields, services: Provisioner) {
  const { activationHours = 12 } = body
  if (!validHours(activationHours)) return failure(400, 'invalid_training_account')
  const { requestId, role, employmentType, accessRoleIds, timeZone, password } = body
  const username = typeof body.username === 'string' ? body.username.trim().toLowerCase() : ''
  const first = name(body.firstName)
  const last = name(body.lastName)
  if (Object.keys(body).some(k => !keys.has(k)) || !validId(requestId) || !first || !last
    || !/^[a-z][a-z0-9]{1,62}$/.test(username) || typeof role !== 'string' || !roles.has(role)
    || typeof timeZone !== 'string' || !zones.has(timeZone)
    || typeof employmentType !== 'string' || !['hourly', 'salary', 'flex'].includes(employmentType)
    || !Array.isArray(accessRoleIds) || accessRoleIds.length > 30 || !accessRoleIds.every(validId)
    || new Set(accessRoleIds).size !== accessRoleIds.length) return failure(400, 'invalid_training_account')
  if ((role !== 'guard' || accessRoleIds.length) && !services.canAssignRoles) return failure(403, 'training_admin_required')
  if (typeof password !== 'string' || password.includes('\0') || new TextEncoder().encode(password).length > 72
    || !services.validPassword(password, username)) return failure(422, 'invalid_training_password')

  let prepared: Receipt
  try {
    prepared = receipt(await services.prepare({
      target_request_id: requestId, target_first_name: first, target_last_name: last,
      target_username: username, target_role: role, target_employment_type: employmentType,
      target_access_role_ids: accessRoleIds, target_time_zone: timeZone,
      target_activation_hours: activationHours,
    }), username)
  } catch (error) {
    const code = (error as { code?: string } | null)?.code
    if (code === '23505' || code === 'PT409') return failure(409, 'training_account_conflict')
    if (code === '42501') return failure(403, 'training_admin_required')
    if (code === '23514' || code === '22023' || code === '22P02') return failure(400, 'invalid_training_account')
    return pending()
  }
  if (prepared.ready) return success(prepared)
  const finish = async (id: string | null) => receipt(await services.finish({
    target_request_id: prepared.requestId, target_employee_id: prepared.employeeId,
    target_actor_id: services.actorId, target_auth_user_id: id,
  }), username, prepared)

  try {
    // A lost provider response is recoverable only from the verified, server-owned metadata.
    const prior = await finish(null)
    if (prior.ready) return success(prior)
    const user = await services.create({
      email: prepared.authEmail, email_confirm: true, password,
      app_metadata: {
        employeeId: prepared.employeeId, role, source: 'sygshift-admin', username,
        training_employee_id: prepared.employeeId, training_request_id: prepared.requestId,
      },
      user_metadata: {
        displayName: first + ' ' + last, employeeId: prepared.employeeId,
        employeeNumber: prepared.employeeNumber, username,
      },
    }) as { id?: string; email?: string } | null
    if (!user || !validId(user.id) || user.email !== prepared.authEmail) return pending()
    const linked = await finish(user.id)
    return linked.ready ? success(linked) : pending()
  } catch (error) {
    if ((error as { code?: string } | null)?.code === 'weak_password') return failure(422, 'training_password_rejected')
    return pending()
  }
}

const validHours = (hours: unknown) => typeof hours === 'number' && Number.isInteger(hours) && hours >= 1 && hours <= 168
const instant = (value: unknown) => typeof value === 'string' && Number.isFinite(Date.parse(value))

export async function manageTrainingAccess(body: Fields, rpc: (payload: Fields) => Promise<unknown>) {
  const { action, employeeId, activationHours, revision, requestId } = body
  const listing = action === 'list'
  const timed = action === 'activate' || action === 'extend'
  if (listing ? Object.keys(body).length !== 1 :
    (!timed && action !== 'deactivate' && action !== 'deactivate_all')
    || Object.keys(body).length !== 5 || !validId(requestId)
    || typeof revision !== 'number' || !Number.isSafeInteger(revision) || revision < 0
    || (timed ? !validHours(activationHours) : activationHours !== null)
    || (action === 'deactivate_all' ? employeeId !== null : !validId(employeeId))) {
    return failure(400, 'invalid_training_access')
  }
  try {
    const receipt = await rpc({
      target_action: action, target_employee_id: employeeId ?? null, target_hours: activationHours ?? null,
      target_revision: revision ?? null, target_request_id: requestId ?? null,
    }) as Fields
    if (receipt?.ok !== true || !Array.isArray(receipt.accounts) || !instant(receipt.serverTime)
      || typeof receipt.revision !== 'number' || !Number.isSafeInteger(receipt.revision) || receipt.revision < 0
      || (!listing && receipt.revision <= Number(revision))) throw new Error('Invalid snapshot')
    const seen = new Set<string>()
    const accounts = receipt.accounts.map(({ employeeId, state, expiresAt }: Fields) => {
      if (!validId(employeeId) || seen.has(employeeId)
        || (state === 'active' || state === 'expired' ? !instant(expiresAt)
          : (state !== 'inactive' && state !== 'blocked') || expiresAt !== null)) throw new Error('Invalid account state')
      seen.add(employeeId)
      return { employeeId, state, expiresAt }
    })
    return { status: 200, body: { ok: true, revision: receipt.revision, serverTime: receipt.serverTime, accounts } }
  } catch (error) {
    const code = (error as { code?: string })?.code
    if (code === '42501') return failure(403, 'training_admin_required')
    if (code === 'PT409' || code === '23505') return failure(409, 'training_access_conflict')
    if (code === '23514' || code === '22023') return failure(400, 'invalid_training_access')
    return failure(503, 'training_access_unconfirmed')
  }
}
