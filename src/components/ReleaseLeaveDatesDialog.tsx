import { useEffect, useRef, useState } from 'react'
import { onlineManager, useMutation, useQueryClient } from '@tanstack/react-query'
import { getTimeOffRequestPage, releaseApprovedLeaveDates } from '../data/requests'
import { leavePeriods, releasePreview, type DateRelease } from '../schedule/leaveDates'
import { schedulerCheck } from '../lib/schedulerCheck'
import { ModalDialog } from './ModalDialog'

export function ReleaseLeaveDatesDialog({ target, viewerId, onClose, onResolved }: {
  target: DateRelease; viewerId: string; onClose: () => void; onResolved?: () => Promise<void>
}) {
  const { id, employeeId, context, name } = target
  const [from, setFrom] = useState('')
  const [through, setThrough] = useState('')
  const [reason, setReason] = useState('')
  const [refreshFailed, setRefreshFailed] = useState(false)
  const controller = useRef<AbortController | null>(null)
  useEffect(() => () => controller.current?.abort(), [])
  const client = useQueryClient()
  const preview = releasePreview(context, from, through)
  const ready = Boolean(preview?.length && reason.trim() && employeeId !== viewerId)
  const mutation = useMutation({
    retry: false, gcTime: 0, networkMode: 'always',
    mutationFn: async () => {
      const signal = controller.current?.signal
      if (!signal || !onlineManager.isOnline() || !ready) throw new Error('Release not verified.')
      const page = await schedulerCheck(signal, requestSignal =>
        getTimeOffRequestPage({ employeeId: viewerId, requestId: id, signal: requestSignal }))
      const row = page.items[0]
      const current = row?.cancellationContext
      if (signal.aborted || !onlineManager.isOnline() || page.employeeId !== viewerId || !page.permissions.canManage ||
        page.items.length !== 1 || row.id !== id || row.employee_id !== employeeId || row.status !== 'approved' ||
        row.earlyReturn || row.cancellation || row.cancellationContextUnavailable || !current?.canReleaseDates ||
        current.revision == null || current.revision !== context.revision || current.timeZone !== context.timeZone ||
        JSON.stringify(releasePreview(current, from, through)) !== JSON.stringify(preview)) throw new Error('Leave changed.')
      await releaseApprovedLeaveDates({ requestId: id, employeeId, revision: current.revision, from, through, reason })
    },
    onSettled: async () => {
      const results = await Promise.allSettled([
        ...['scheduler-time-off', 'request-center', 'time-off-request-page', 'time-off-request-context',
          'open-opportunities', 'attendance-report', 'accountability-workspace', 'daily-attendance-review',
          'personal-schedule-range', 'time-command-attendance-summary', 'scheduler-roster', 'availability-workspace',
          'weekly-schedule', 'call-off-coverage'].map(key => client.invalidateQueries({ queryKey: [key] }, { throwOnError: true })),
        Promise.resolve().then(onResolved),
      ])
      setRefreshFailed(!onlineManager.isOnline() || results.some(result => result.status === 'rejected'))
      controller.current = null
    },
  })
  const max = context.remaining?.at(-1)?.through
  return (
    <ModalDialog title="Release selected dates" description={name + ' · ' + context.timeZone}
      busy={mutation.isPending} busyLabel="Rechecking leave and saving…" onClose={onClose}>
      <div className="time-off-review-form">
        {mutation.isSuccess ? (
          <div role="status">
            <strong>Released: {leavePeriods([{ from, through }])}</strong>
            <p>Still approved: {leavePeriods(preview ?? [])}</p>
            <p>{refreshFailed ? 'Refresh the schedule before assigning.' : 'Recheck availability, then assign and publish separately.'}</p>
          </div>
        ) : (
          <>
            <p>Approved: {leavePeriods(context.remaining ?? [])}</p>
            <p className="form-note">Choose one future day or a continuous range to release. Leave on other dates stays approved. No shifts, pay or leave balances change.</p>
            <label className="field-stack"><span>First date to release</span>
              <input type="date" data-dialog-autofocus required min={context.firstReleasableOn} max={max} value={from}
                disabled={mutation.isPending} onChange={event => { setFrom(event.target.value); setThrough(event.target.value) }} />
            </label>
            <label className="field-stack"><span>Last date to release (inclusive)</span>
              <input type="date" required min={from || context.firstReleasableOn} max={max} value={through}
                disabled={mutation.isPending} onChange={event => setThrough(event.target.value)} />
            </label>
            {from && through && <div role="status">{!preview
              ? 'Choose future dates within one approved period.'
              : !preview.length ? 'This removes the entire request. Go back to cancel approved time off instead.'
                : <><strong>Release: {leavePeriods([{ from, through }])}</strong><p>Keep approved: {leavePeriods(preview)}</p></>}</div>}
            <label className="field-stack"><span>Reason for releasing these dates</span>
              <textarea required rows={3} maxLength={2000} disabled={mutation.isPending} value={reason}
                onChange={event => setReason(event.target.value)} />
            </label>
            {mutation.isError && <div className="inline-alert" role="alert">The release could not be confirmed. Go back, refresh and review the latest dates before retrying.</div>}
          </>
        )}
        <div className="modal-actions">
          <button type="button" className="secondary-button" disabled={mutation.isPending} onClick={onClose}>
            {mutation.isSuccess ? 'Done' : 'Back to requests'}
          </button>
          {!mutation.isSuccess && <button type="button" className="primary-action" disabled={!ready || mutation.isPending || mutation.isError}
            onClick={() => {
              if (!ready || controller.current) return
              controller.current = new AbortController()
              mutation.mutate()
            }}>Confirm date release</button>}
        </div>
      </div>
    </ModalDialog>
  )
}
