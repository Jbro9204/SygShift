import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { z } from 'zod'
import { formatPatrolDateTime, type PatrolAssignment } from '../data/patrol'
import { getSupabaseClient } from '../lib/supabase'

const labels = {
  early: 'Before the visit window',
  late: 'After the visit window',
  missing_time: 'Observation time missing',
  location: 'Outside the configured area',
  location_unverified: 'Location could not be confirmed',
  missing_media: 'Required evidence missing',
  pending_upload: 'Upload pending',
  video_length: 'Supporting video only — length unavailable',
  checkpoint_not_open_yet: 'Submitted before opening',
  checkpoint_early_observation: 'Original visit time missing or early',
  checkpoint_future_observation: 'Visit time ahead of server',
  checkpoint_spacing: 'Minimum spacing not met',
  checkpoint_sequence: 'Visit out of sequence',
  patrol_schedule_reconciliation: 'Schedule connection needs review',
  required_media_missing: 'No verified proof at submission',
  short_observation_note: 'Observation note is shorter than the usual review length',
  location_not_configured: 'Location verification is not configured',
  short_extra_reason: 'Extra-visit reason is shorter than the usual review length',
}
const rows = z.array(z.object({
  assignmentId: z.string().uuid(),
  hitId: z.string().uuid(),
  issues: z.array(z.enum(Object.keys(labels) as [keyof typeof labels, ...(keyof typeof labels)[]])),
  report: z.object({
    reportNumber: z.string().min(1), revision: z.number().int().positive(), submittedAt: z.string().datetime({ offset: true }),
    signedName: z.string(), signedAt: z.string().datetime({ offset: true }), status: z.enum(['in_review','approved','returned']),
  }).nullish(),
  evidence: z.array(z.object({
    evidenceId: z.string().uuid(), capturedAt: z.string().datetime({ offset: true }).nullable(),
    uploadedAt: z.string().datetime({ offset: true }).nullable(), mediaSource: z.string(),
  })).default([]),
}))

export function CheckpointReview({ viewer, assignments }: { viewer: string; assignments: PatrolAssignment[] }) {
  const [scope, setScope] = useState<'production' | 'training' | null>(null)
  const ids = assignments.map(item => item.id)
  const review = useQuery({
    queryKey: ['checkpoint-review', viewer, scope, ids],
    queryFn: async () => {
      const { data, error } = await getSupabaseClient().rpc('patrol_checkpoint_review_v1', {
        target_assignment_ids: ids, training_scope: scope === 'training',
      })
      if (error) throw new Error('Checkpoint review unavailable. Check your access and try again.')
      return rows.parse(data)
    },
    enabled: !!scope && ids.length > 0,
    gcTime: 0, retry: false, refetchOnWindowFocus: true,
  })
  const visible = review.data?.flatMap(row => {
    const assignment = assignments.find(item => item.id === row.assignmentId)
    const hit = assignment?.hits.find(item => item.id === row.hitId)
    if (!assignment || !hit || assignment.employeeId === viewer) return []
    const date = (value: string | null) => value ? formatPatrolDateTime(value, assignment.timeZone) : 'Unknown'
    return [<li key={row.hitId}><strong>{assignment.employeeName} · {hit.locationLabel}</strong>
      <p>{assignment.routeName} · {hit.status === 'draft' ? 'Draft — not completed' : 'Filed'} · #{hit.id.slice(0, 8)}</p>
      {row.report && <>
        <p><strong>{row.report.reportNumber}</strong> · {row.report.status.replaceAll('_', ' ')} · Submitted {date(row.report.submittedAt)}</p>
        <p>Signed by {row.report.signedName} · {date(row.report.signedAt)}</p>
        <p>{hit.outcome?.replaceAll('_', ' ')} · {hit.note || 'No observation note'}</p>
        {hit.extraReason && <p>Reason: {hit.extraReason}</p>}
      </>}
      {row.evidence.map(item => {
        const file = hit.evidence.find(e => e.id === item.evidenceId && e.status === 'stored')
        return file ? <p key={file.id}>{file.filename} · Uploaded {date(item.uploadedAt)}
          {' · '}Reported capture time: {date(item.capturedAt)} · Source: {item.mediaSource === 'unknown' ? 'Unknown' : item.mediaSource}</p> : null
      })}
      {row.issues.map(issue => labels[issue]).join(' · ')}</li>]
  }) ?? []
  if (!ids.length) return null
  return <section className="operations-panel" aria-label="Checkpoint review">
    <h2>Checkpoint review</h2>
    <p>Check submitted patrol reports, visit flags and verified evidence on this page. Review does not grant credit or send notifications.</p>
    <div className="modal-actions">
      {(['production', 'training'] as const).map(item =>
        <button key={item} type="button" aria-pressed={scope === item} className="secondary-button"
          onClick={() => scope === item ? void review.refetch() : setScope(item)}>
          {item === 'training' ? 'Training only' : 'Production'}{scope === item ? ' · Refresh' : ''}
        </button>)}
    </div>
    {scope && (review.isError ? <p role="alert">Checkpoint review unavailable. Check your access and try again.</p>
      : review.isFetching || review.isPending ? <p role="status">Checking saved visits…</p>
      : visible.length ? <ul>{visible}</ul> : <p role="status">No visible {scope} reports or flags on this page.</p>)}
  </section>
}
