import { useRef } from 'react'
import { useQuery } from '@tanstack/react-query'
import { format } from 'date-fns'
import { getPublicationImpact, type PublicationScope } from '../data/schedule'
import { ModalDialog } from './ModalDialog'

interface Props {
  scope: PublicationScope
  busy: boolean
  error: Error | null
  onClose: () => void
  onPublish: (token: string) => void
}

export function SchedulePublicationReview({ scope, busy, error, onClose, onPublish }: Props) {
  const submitted = useRef(false)
  const review = useQuery({
    queryKey: ['schedule-publish-review',scope],
    queryFn: () => getPublicationImpact(scope),
    retry: false,
    gcTime: 0,
    staleTime: Infinity,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  })
  const impact = review.data
  const personal = scope.employeeId !== null
  const label = personal ? `Publish ${scope.employeeName} only` : 'Publish full week'
  return (
    <ModalDialog
      busy={busy}
      busyLabel="Publishing reviewed changes..."
      title="Review schedule changes"
      eyebrow={personal ? 'One employee' : 'Entire week'}
      description={`Week of ${format(new Date(scope.week + 'T12:00:00'), 'MM/dd/yyyy')} · Draft revision ${scope.revision}`}
      onClose={onClose}
    >
      {review.isPending ? <p role="status">Comparing the draft with the live schedule...</p> : null}
      {review.isError ? <p role="alert" className="form-feedback form-feedback--error">{review.error.message}</p> : null}
      {impact ? (
        <>
          <div className="confirmation-summary">
            <strong>{personal ? `Only ${scope.employeeName}’s assignments will go live.` : 'All changes to this week will go live, including open shifts.'}</strong>
            <span>Employees: {impact.affected} affected · {impact.unchanged} unchanged</span>
            <span>Assignments: {impact.added} added · {impact.changed} changed · {impact.removed} removed</span>
            <span>New acknowledgments required: {impact.reviews}</span>
            {impact.prepared > 0 ? <span>{impact.prepared} prepared notices will be checked. Eligible notices can go live with this week.</span> : null}
          </div>
          {impact.people.length > 0 ? (
            <details>
              <summary>Review affected employees ({impact.people.length})</summary>
              <ul>
                {impact.people.map((person,index) => (
                  <li key={index}>{person.name} · {person.before} → {person.after} assignments{person.review ? ' · Review required' : ''}</li>
                ))}
              </ul>
            </details>
          ) : null}
          <p className="form-note">
            {personal ? 'Other draft changes stay in the draft. Moving or removing a guard can leave the original shift open. ' : ''}
            Schedule notifications are sent separately.
          </p>
        </>
      ) : null}
      {error ? <p role="alert" className="form-feedback form-feedback--error">{error.message}</p> : null}
      <div className="modal-actions">
        <button type="button" className="secondary-button" onClick={onClose} disabled={busy} data-dialog-autofocus>
          {error ? 'Back to schedule' : 'Keep working'}
        </button>
        {review.isError ? (
          <button type="button" className="primary-action" onClick={() => void review.refetch()}>Reload review</button>
        ) : error ? null : (
          <button
            type="button" className="primary-action" disabled={!impact || busy || review.isFetching}
            onClick={() => {
              if (!impact || submitted.current) return
              submitted.current = true
              onPublish(impact.token)
            }}
          >
            Confirm: {label}
          </button>
        )}
      </div>
    </ModalDialog>
  )
}
