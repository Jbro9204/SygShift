import { useRef, useState, type FormEvent } from 'react'
import { useMutation } from '@tanstack/react-query'
import { ModalDialog } from '../components/ModalDialog'
import type { TimeMaintenanceEvent } from '../data/timekeeping'
import { resolveZonedFormDateTime, saveMissingPunches, type ShiftRepair } from '../data/timeOperations'
import { continentalUsTimeZoneLabel } from '../lib/usTimeZones'
import { assignmentWindow, duration, missingKinds, previewMissingPunches, type Assignment } from './assignmentRepair'
import { TimeButton } from './TimeKit'
import { ZonedDateTimeField } from './ZonedDateTimeField'
import { formatUsDateKey } from './timeRules'

export function AssignmentRepairDialog({ shift, snapshot, group, groups, employeeName, zone, changed, onClose, onSaved, refresh }: {
  shift: Assignment
  snapshot: ShiftRepair
  group: TimeMaintenanceEvent[]
  groups: TimeMaintenanceEvent[][]
  employeeName: string
  zone: string
  changed: boolean
  onClose: () => void
  onSaved: (message: string) => void
  refresh: () => Promise<void>
}) {
  const kinds = missingKinds(group)
  const pair = kinds.length === 2
  const [confirmed, setConfirmed] = useState(false)
  const [warningConfirmed, setWarningConfirmed] = useState(false)
  const [fields, setFields] = useState<FormData>()
  const saving = useRef(false)
  const mutation = useMutation({
    mutationFn: saveMissingPunches,
    retry: false,
    onSuccess: async () => {
      await refresh()
      onClose()
      onSaved(pair ? 'Both missing punches saved. Review the updated workday and any remaining exceptions.'
        : 'Missing punch saved. Review the updated timecard.')
    },
    // Even a lost response may mean the server committed the time. Force
    // a fresh review instead of resubmitting the uncertain write.
    onError: refresh,
  })

  function preview(data?: FormData) {
    if (!data || !kinds.length || kinds.some(kind => !data.get(kind))) return null
    try {
      const punches = kinds.map(kind => ({ kind, effectiveAt: resolveZonedFormDateTime(data, kind, zone) }))
      return { punches, ...previewMissingPunches(shift, group, groups, punches) }
    } catch (error) {
      return { error: error instanceof Error ? error.message : 'Check the dates and times.' }
    }
  }
  const draft = preview(fields)
  const reason = String(fields?.get('reason') ?? '').trim()
  const warn = draft && 'minutes' in draft && (draft.outside || draft.long)
  const valid = draft && 'punches' in draft && !draft.error && confirmed && (!warn || warningConfirmed)
    && reason.length >= 12 && reason.length <= 700 && reason.replace(/\s/g, '').length >= 4
    && !changed && mutation.isIdle

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!valid || !draft || !('punches' in draft) || saving.current) return
    saving.current = true
    mutation.mutate({ shift: snapshot, punches: draft.punches, reason, confirmed })
  }

  return <ModalDialog busy={mutation.isPending} className="modal-dialog--time-workflow"
    title={pair ? 'Add missing shift' : 'Add missing punch'}
    description={employeeName + ' · ' + shift.location + ' · Workday ' + formatUsDateKey(snapshot.operationalDate)}
    onClose={onClose}>
    <form className="time-workflow-form" inert={mutation.isPending} onSubmit={submit}
      onChange={event => {
        if (event.target instanceof HTMLInputElement && event.target.type === 'checkbox') return
        const data = new FormData(event.currentTarget)
        if (event.target instanceof HTMLInputElement) data.delete(event.target.name + 'Occurrence')
        setFields(data)
        setConfirmed(false)
        setWarningConfirmed(false)
      }}>
      <div className="time-request-summary">
        <strong>Scheduled · {assignmentWindow(shift)}</strong>
        {snapshot.events.some(punch => punch.voided) &&
          <small>Voided history exists. Verify these hours are still missing. Do not restore the same time after adding a replacement.</small>}
        <span>Enter actual punches in the employee’s {continentalUsTimeZoneLabel(zone)}. Check both calendar dates.</span>
        {pair ? <small>For uninterrupted work only. If an unpaid break is missing, ask Payroll to review the full sequence.</small> : null}
      </div>
      <div className="time-workflow-form__two">
        {kinds.map(kind => <ZonedDateTimeField key={kind} label={kind === 'clock_in' ? 'Actual clock-in' : 'Actual clock-out'}
          name={kind} required showError={false} timeZone={zone} sitePreviewTimeZone={shift.timeZone} />)}
      </div>
      {draft && 'minutes' in draft && draft.minutes !== undefined
        ? <strong>Worked time: {duration(draft.minutes)}</strong> : null}
      <label><span>Verified reason (12–700 characters)</span><textarea name="reason" required minLength={12} maxLength={700} rows={2} /></label>
      <label className="time-workflow-confirm"><input type="checkbox" checked={confirmed} onChange={event => setConfirmed(event.target.checked)} />
        <span>{pair ? 'I verified with Dispatch that both punches are missing, these times were worked on this assignment and there was no unpaid break.'
          : 'I verified the assignment and this missing punch with Dispatch.'}</span>
      </label>
      {warn ? <label className="time-workflow-confirm"><input type="checkbox" checked={warningConfirmed}
        onChange={event => setWarningConfirmed(event.target.checked)} />
        <span>I confirmed {draft.outside ? 'work outside the scheduled interval' : ''}{draft.outside && draft.long ? ' and ' : ''}
          {draft.long ? 'a shift longer than 14 hours' : ''} with Dispatch.</span></label> : null}
      {mutation.isError ? <p role="alert">{mutation.error.message} Close and check the refreshed punches before trying again.</p>
        : changed && !mutation.isPending ? <p role="alert">The assignment or punches changed. Close and review the updated workday.</p>
        : draft?.error ? <p role="alert">{draft.error}</p> : null}
      <div className="time-workflow-form__actions">
        <TimeButton onClick={onClose}>Cancel</TimeButton>
        <TimeButton variant="primary" type="submit" disabled={!valid} loading={mutation.isPending}>
          {pair ? 'Save missing shift' : 'Save missing punch'}
        </TimeButton>
      </div>
    </form>
  </ModalDialog>
}
