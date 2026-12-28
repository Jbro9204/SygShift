import { useEffect, useRef, useState, type FormEvent } from 'react'
import { createTestAccount, testAccessHours, TestAccountSetupError, type TestAccountSetup } from '../data/adminUsers'
import { isValidUsername, normalizeUsername, validatePassword } from '../data/auth'
import { continentalUsTimeZones, isContinentalUsTimeZone } from '../lib/usTimeZones'
import { ModalDialog } from './ModalDialog'
import { TestAccessHours } from './TestAccessHours'

function suggestedUsername(first: string, last: string) {
  const letters = (name: string) => name.normalize('NFKD').toLowerCase().replace(/[^a-z]/g, '')
  return (letters(first).slice(0, 1) + letters(last)).slice(0, 63)
}

export function TestAccountDialog({ onClose, onCreated }: {
  onClose: () => void
  onCreated: (account: Awaited<ReturnType<typeof createTestAccount>>) => void
}) {
  const [firstName, setFirstName] = useState('')
  const [lastName, setLastName] = useState('')
  const [hours, setHours] = useState('12')
  const [editedUsername, setEditedUsername] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [interrupted, setInterrupted] = useState<TestAccountSetup | null>(null)
  const [busy, setBusy] = useState(false)
  const live = useRef(false)
  const pending = useRef(false)
  useEffect(() => { live.current = true; return () => { live.current = false } }, [])
  const locked = busy || Boolean(interrupted)
  const username = editedUsername ?? suggestedUsername(firstName, lastName)

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (pending.current || !live.current) return
    const form = event.currentTarget
    const fields = new FormData(form)
    const name = normalizeUsername(username)
    if (!firstName.trim() || !lastName.trim()) return setError('Enter a first and last name.')
    if (!isValidUsername(name)) return setError('Use 2–63 letters and numbers for the username, starting with a letter.')
    const timeZone = interrupted?.timeZone ?? String(fields.get('timeZone') ?? '')
    if (!isContinentalUsTimeZone(timeZone)) return setError('Select an employee time zone.')
    const activationHours = interrupted?.activationHours ?? Number(hours)
    if (!testAccessHours.safeParse(activationHours).success) return setError('Enter 1–168 whole hours for test access.')
    const password = String(fields.get('password') ?? '')
    const policy = validatePassword(password, name)
    if (!policy.valid) return setError(policy.failures[0])
    if (new TextEncoder().encode(password).length > 72) return setError('Use no more than 72 UTF-8 bytes.')
    if (!/[\x21-\x2f\x3a-\x40\x5b-\x60\x7b-\x7e]/.test(password)) return setError('Add a punctuation symbol.')
    if (password !== fields.get('confirmation')) return setError('The passwords do not match.')

    const setup: TestAccountSetup = interrupted ?? {
      requestId: crypto.randomUUID(), firstName: firstName.trim(), lastName: lastName.trim(), username: name,
      role: 'guard', accessRoleIds: [], timeZone, activationHours,
      employmentType: fields.get('employmentType') as TestAccountSetup['employmentType'],
    }
    pending.current = true
    setBusy(true)
    setError(null)
    form.querySelectorAll<HTMLInputElement>('input[type="password"]').forEach(input => { input.value = '' })
    try {
      const account = await createTestAccount(setup, password)
      if (live.current) onCreated(account)
    } catch (failure) {
      if (!live.current) return
      if (!(failure instanceof TestAccountSetupError) || failure.resume) setInterrupted(setup)
      setError(failure instanceof TestAccountSetupError ? failure.message : 'Setup could not be confirmed. Enter the same password again to resume this request.')
    } finally {
      pending.current = false
      if (live.current) setBusy(false)
    }
  }

  return <ModalDialog title="Add Test Account" eyebrow="System Admin" busy={busy} busyLabel="Creating test account…" onClose={onClose}
    description="Guard only in SygShift and Sygilant. This account is excluded from payroll. No email is sent. Use designated test records only.">
    <form className="request-form user-admin-form" autoComplete="off" onSubmit={submit}>
      <div className="form-grid form-grid--three">
        <label><span>First name</span><input data-dialog-autofocus name="firstName" maxLength={80} disabled={locked} required
          value={firstName} onChange={event => setFirstName(event.target.value)} /></label>
        <label><span>Last name</span><input name="lastName" maxLength={80} disabled={locked} required
          value={lastName} onChange={event => setLastName(event.target.value)} /></label>
        <label><span>Username</span><input name="username" autoCapitalize="none" spellCheck={false} maxLength={63} disabled={locked} required
          value={username} onChange={event => setEditedUsername(event.target.value)} /></label>
      </div>
      <div className="form-grid form-grid--two">
        <label><span>Employment</span><select name="employmentType" defaultValue="hourly" disabled={locked}>
          <option value="hourly">Hourly</option><option value="salary">Salary</option><option value="flex">Flex</option>
        </select></label>
        <label><span>Employee time zone</span><select name="timeZone" defaultValue="" disabled={locked} required>
          <option disabled value="">Select a time zone</option>
          {continentalUsTimeZones.map(zone => <option key={zone.value} value={zone.value}>{zone.label}</option>)}
        </select></label>
      </div>
      <TestAccessHours disabled={locked} value={hours} onChange={setHours} />
      <div className="form-grid form-grid--two">
        <label><span>Set password</span><input autoComplete="new-password" name="password" type="password" disabled={busy} required /></label>
        <label><span>Confirm password</span><input autoComplete="new-password" name="confirmation" type="password" disabled={busy} required /></label>
      </div>
      <p className="form-note">Use at least 12 characters with upper and lowercase letters, a number and a symbol. Avoid the username and common words.</p>
      {error ? <div className="inline-alert" role="alert">{error}</div> : null}
      <div className="modal-actions">
        <button className="secondary-button" disabled={busy} type="button" onClick={onClose}>{interrupted ? 'Close' : 'Cancel'}</button>
        <button className="primary-action" disabled={busy} type="submit">
          {interrupted ? 'Resume setup' : 'Create Test Account'}
        </button>
      </div>
    </form>
  </ModalDialog>
}
