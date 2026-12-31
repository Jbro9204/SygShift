import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { z } from 'zod'
import type { PatrolAssignment } from '../data/patrol'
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
}
const rows = z.array(z.object({
  assignmentId: z.string().uuid(),
  hitId: z.string().uuid(),
  issues: z.array(z.enum(Object.keys(labels) as [keyof typeof labels, ...(keyof typeof labels)[]])),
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
    return [<li key={row.hitId}><strong>{assignment.employeeName} · {hit.locationLabel}</strong>
      <p>{assignment.routeName} · {hit.status === 'draft' ? 'Draft — not completed' : 'Filed'} · #{hit.id.slice(0, 8)}</p>
      {row.issues.map(issue => labels[issue]).join(' · ')}</li>]
  }) ?? []
  if (!ids.length) return null
  return <section className="operations-panel" aria-label="Checkpoint review">
    <h2>Checkpoint review</h2>
    <p>Check saved patrols on this page. A review flag does not complete a visit or send a notification.</p>
    <div className="modal-actions">
      {(['production', 'training'] as const).map(item =>
        <button key={item} type="button" aria-pressed={scope === item} className="secondary-button"
          onClick={() => scope === item ? void review.refetch() : setScope(item)}>
          {item === 'training' ? 'Training only' : 'Production'}{scope === item ? ' · Refresh' : ''}
        </button>)}
    </div>
    {scope && (review.isError ? <p role="alert">Checkpoint review unavailable. Check your access and try again.</p>
      : review.isFetching || review.isPending ? <p role="status">Checking saved visits…</p>
      : visible.length ? <ul>{visible}</ul> : <p role="status">No visible {scope} exceptions on this page.</p>)}
  </section>
}
