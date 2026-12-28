import { useRef, useState } from 'react'
import { useMutation, useQueryClient, type UseQueryResult } from '@tanstack/react-query'
import {
  requestTestAccess, testAccessHours, type AdminUser, type TestAccessChange, type TestAccessSnapshot,
} from '../data/adminUsers'
import { eligible, testAccessLabel } from '../lib/testAccountAccess'
import { workforceRoleLabels } from '../lib/workforceRoleAssignment'
import { ModalDialog } from './ModalDialog'
import { TestAccessHours } from './TestAccessHours'

export function TestAccessDialog({ actor, users, access, canManageRoles, onClose }: {
  actor: string
  users: AdminUser[]
  access: UseQueryResult<TestAccessSnapshot>
  canManageRoles: boolean
  onClose: () => void
}) {
  const client = useQueryClient()
  const [hours, setHours] = useState('12')
  const [confirmRevision, setConfirmRevision] = useState<number | null>(null)
  const pending = useRef(false)
  const snapshot = access.isSuccess ? access.data : undefined
  const accounts = users.filter(user => user.isTraining && user.id !== actor)
  const active = snapshot?.accounts.filter(entry => entry.state === 'active') ?? []
  const allIdentified = active.every(entry => accounts.some(user => user.id === entry.employeeId && eligible(user)))
  const validHours = testAccessHours.safeParse(Number(hours)).success

  const change = useMutation({
    retry: false,
    mutationFn: async (request: TestAccessChange) => {
      const result = await requestTestAccess(request)
      if (request.action === 'deactivate_all') return 'All test access deactivated.'
      const user = accounts.find(account => account.id === request.employeeId)!
      if (request.action === 'deactivate') return `Test access deactivated for @${user.username}.`
      return `@${user.username} · ${testAccessLabel(user, result)}`
    },
    onSettled: async () => {
      setConfirmRevision(null)
      // A failed response could still mean a committed change. Re-read before another decision.
      await client.invalidateQueries({ queryKey: ['test-account-access', actor] })
      pending.current = false
    },
  })
  const busy = change.isPending
  const locked = busy || access.isFetching || !snapshot
  const confirming = snapshot && confirmRevision === snapshot.revision && active.length > 0 && allIdentified
  function submit(action: TestAccessChange['action'], user?: AdminUser) {
    if (!snapshot || locked || pending.current) return
    const base = { requestId: crypto.randomUUID(), revision: snapshot.revision }
    let request: TestAccessChange
    if (action === 'deactivate_all') {
      if (!confirming) return
      request = { ...base, action, employeeId: null, activationHours: null }
    } else {
      if (!user || user.id === actor || !eligible(user) || confirming) return
      const entry = snapshot.accounts.find(account => account.employeeId === user.id)
      if (!entry || entry.state === 'blocked' || (action === 'activate') === (entry.state === 'active')) return
      if (action !== 'deactivate' && (!canManageRoles || !validHours || user.role !== 'guard' || !entry.guardEligible)) return
      request = action === 'deactivate'
        ? { ...base, action, employeeId: user.id, activationHours: null }
        : { ...base, action, employeeId: user.id, activationHours: Number(hours) }
    }
    pending.current = true
    change.mutate(request)
  }
  return <ModalDialog title="Manage test access" eyebrow="System Admin" busy={busy}
    busyLabel="Updating test access…" onClose={onClose}
    description="Only Guard test accounts without additional roles can be activated. Other test accounts are kept for history.">
    <div className="request-form user-admin-form">
      {change.isSuccess && <div className="user-admin-success" role="status">{change.data}</div>}
      {change.isError && <div role="alert" className="inline-alert">{change.error.message}</div>}
      {access.isError && <div className="inline-alert" role="alert">{access.error.message}</div>}
      {!busy && access.isFetching && <p className="form-note" role="status">Checking test access…</p>}
      {confirming ? <div className="mfa-reset-confirmation">
        <strong>Deactivate all test access?</strong>
        <p>This ends access in both apps for {active.length} active test {active.length === 1 ? 'account' : 'accounts'}, including those outside the directory filters. No accounts will be deleted.</p>
        <div className="mfa-reset-confirmation__actions">
          <button className="secondary-button" type="button" disabled={busy} onClick={() => setConfirmRevision(null)}>Cancel</button>
          <button className="danger-primary" type="button" disabled={locked} onClick={() => submit('deactivate_all')}>Confirm deactivate all</button>
        </div>
      </div> : snapshot && <>
        {canManageRoles ? <>
          <TestAccessHours value={hours} onChange={setHours} disabled={busy} />
          <p className="form-note">Activate starts now. Extend adds hours to the current end time, up to 168 hours from now.</p>
          {!validHours && <div className="inline-alert" role="alert">Enter 1–168 whole hours.</div>}
        </> : <p className="form-note">You can deactivate test access. Activating or extending access requires permission to manage roles.</p>}
        {!allIdentified && <div className="inline-alert" role="alert">An active account is missing from this directory. Refresh the directory before deactivating all.</div>}
        <div className="recently-deleted-list">
          {accounts.map(user => {
            const entry = snapshot.accounts.find(item => item.employeeId === user.id)
            const isActive = entry?.state === 'active'
            const canGrant = canManageRoles && user.role === 'guard' && entry?.guardEligible
            const available = isActive && entry.expiresAt
              ? Math.floor(168 - (Date.parse(entry.expiresAt) - Date.parse(snapshot.serverTime)) / 3_600_000) : 168
            return <article key={user.id} aria-label={'@' + user.username}>
              <div>
                <strong>@{user.username} · {workforceRoleLabels[user.role]}</strong>
                <small>{testAccessLabel(user, snapshot)}</small>
                {canGrant && isActive && available < Number(hours) && <small>{available > 0
                  ? `Extend by up to ${available} ${available === 1 ? 'hour' : 'hours'}.` : 'Extension limit reached.'}</small>}
              </div>
              {entry && entry.state !== 'blocked' && eligible(user) && <div className="recently-deleted-user-actions">
                {canGrant && <button className="secondary-button" type="button" disabled={locked || !validHours || available < Number(hours)}
                  onClick={() => submit(isActive ? 'extend' : 'activate', user)}>{isActive ? 'Extend' : 'Activate'}</button>}
                {isActive && <button className="secondary-button" type="button" disabled={locked}
                  onClick={() => submit('deactivate', user)}>Deactivate</button>}
              </div>}
            </article>
          })}
        </div>
      </>}
      {!confirming && <div className="modal-actions">
        <button className="secondary-button" type="button" disabled={busy || access.isFetching} onClick={() => {
          change.reset()
          void access.refetch()
        }}>Refresh access</button>
        <button className="danger-button" type="button" disabled={locked || active.length === 0 || !allIdentified} onClick={() => {
          change.reset()
          setConfirmRevision(snapshot!.revision)
        }}>Deactivate all</button>
      </div>}
    </div>
  </ModalDialog>
}
