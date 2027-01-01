import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { z } from 'zod'
import { formatPatrolDateTime, openPatrolEvidence, type PatrolAssignment } from '../data/patrol'
import { getSupabaseClient } from '../lib/supabase'
import { recordedSiteTime } from './recordedSiteTime'

const labels = {
  early: 'Before suggested visit time',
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
  fewer_than_two_photos: 'Fewer than two photos',
}
const rows = z.array(z.object({
  assignmentId: z.string().uuid(),
  hitId: z.string().uuid(),
  creditDecision: z.object({
    selected: z.string().uuid().nullable(), choices: z.array(z.string().uuid()).min(2), canDecide: z.boolean(),
  }).nullish(),
  issues: z.array(z.enum(Object.keys(labels) as [keyof typeof labels, ...(keyof typeof labels)[]])),
  timing: z.object({
    startedAt: z.string().datetime({ offset: true }).nullable(), endedAt: z.string().datetime({ offset: true }).nullable(),
    durationSeconds: z.number().int().nonnegative().nullable(),
    scheduleRelation: z.enum(['early', 'late', 'on_time', 'unknown', 'unscheduled']),
  }).nullish(),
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
  const cache = useQueryClient()
  const [choice, setChoice] = useState('')
  const [reason, setReason] = useState('')
  const [scope, setScope] = useState<'production' | 'training' | null>(null)
  const preview = useMutation({
    networkMode: 'always',
    mutationFn: (id: string) => openPatrolEvidence(id, 'preview'),
  })
  const ids = assignments.map(item => item.id)
  const review = useQuery({
    queryKey: ['checkpoint-review', viewer, scope, ids],
    queryFn: async () => {
      const result: z.infer<typeof rows> = []
      for (let i = 0; i < ids.length; i += 50) {
        const { data, error } = await getSupabaseClient().rpc('patrol_checkpoint_review_v1', {
          target_assignment_ids: ids.slice(i, i + 50), training_scope: scope === 'training',
        })
        if (error) throw new Error('Checkpoint review unavailable. Check your access and try again.')
        result.push(...rows.parse(data))
      }
      return result
    },
    enabled: !!scope && ids.length > 0,
    gcTime: 0, retry: false, refetchOnWindowFocus: true,
  })
  const decide = useMutation({
    networkMode: 'always', retry: false,
    mutationFn: async (claims: string[]) => {
      const { data, error } = await getSupabaseClient().rpc('resolve_patrol_shared_credit_v1', {
        target_hit_id: choice, expected_claim_ids: claims, training_scope: scope === 'training', target_reason: reason.trim(),
      })
      if (error || !data) throw new Error('Credit could not be confirmed. Refresh the signed visits before trying again.')
    },
    onSuccess: async () => {
      setChoice('')
      setReason('')
      await cache.invalidateQueries({ predicate: query => /patrol|checkpoint-review/.test(String(query.queryKey[0])) })
    },
  })
  const stops = new Map<string, NonNullable<z.infer<typeof rows>[number]['timing']>[]>()
  for (const row of review.data ?? []) {
    const assignment = assignments.find(item => item.id === row.assignmentId)
    const hit = assignment?.hits.find(item => item.id === row.hitId)
    if (!row.timing || !hit?.stopId || hit.status !== 'submitted' || assignment?.employeeId === viewer) continue
    const key = row.assignmentId + ':' + hit.stopId
    const intervals = stops.get(key) ?? []
    intervals.push(row.timing)
    stops.set(key, intervals)
  }
  const totals = new Map([...stops].map(([key,intervals]) => [key, recordedSiteTime(intervals)]))
  const visible = review.data?.flatMap(row => {
    const assignment = assignments.find(item => item.id === row.assignmentId)
    const hit = assignment?.hits.find(item => item.id === row.hitId)
    if (!assignment || !hit || assignment.employeeId === viewer) return []
    const siteSeconds = totals.get(row.assignmentId + ':' + hit.stopId)
    const date = (value: string | null) => value ? formatPatrolDateTime(value, assignment.timeZone) : 'Unknown'
    return [<li key={row.hitId}><strong>{assignment.employeeName} · {hit.locationLabel}</strong>
      <p>{assignment.routeName} · {hit.status === 'draft' ? 'Draft — not completed' : 'Filed'} · #{hit.id.slice(0, 8)}</p>
      {row.timing && <p>Visit started {date(row.timing.startedAt)} · Finished {date(row.timing.endedAt)}
        {' · '}Time recording visit: {row.timing.durationSeconds === null ? 'Unknown' :
          Math.floor(row.timing.durationSeconds / 60) + ' min ' + row.timing.durationSeconds % 60 + ' sec'}
        {' · '}Schedule: {row.timing.scheduleRelation.replaceAll('_', ' ')}</p>}
      {row.timing && <p>Recorded time on site at this stop: {siteSeconds == null ? 'Unknown' :
        Math.floor(siteSeconds / 60) + ' min ' + siteSeconds % 60 + ' sec'} · Active visit entries only, not proof of presence.</p>}
      {row.report && <>
        <p><strong>{row.report.reportNumber}</strong> · {row.report.status.replaceAll('_', ' ')} · Submitted {date(row.report.submittedAt)}</p>
        <p>Signed by {row.report.signedName} · {date(row.report.signedAt)}</p>
        <p>{hit.outcome?.replaceAll('_', ' ')} · {hit.note || 'No observation note'}</p>
        {hit.extraReason && <p>Reason: {hit.extraReason}</p>}
      </>}
      {row.evidence.map(item => {
        const file = hit.evidence.find(e => e.id === item.evidenceId && e.status === 'stored')
        return file ? <p key={file.id}>{file.filename} · Uploaded {date(item.uploadedAt)}
          {' · '}Reported capture time: {date(item.capturedAt)} · Source: {item.mediaSource === 'unknown' ? 'Unknown' : item.mediaSource}
          {' '}<button type="button" className="text-button" disabled={preview.isPending}
            aria-label={'View ' + file.filename} onClick={() => preview.mutate(file.id)}>
            {preview.isPending && preview.variables === file.id ? 'Opening…' : 'View'}
          </button>
          {preview.isError && preview.variables === file.id && <span role="alert"> Could not open protected evidence. Retry or check access.</span>}
        </p> : null
      })}
      {row.issues.map(issue => labels[issue]).join(' · ')}
      {row.creditDecision && (row.creditDecision.selected
        ? <p>{row.creditDecision.selected === row.hitId ? 'Shared visit credited here.' : 'Shared visit credited to the other filing.'}</p>
        : <div>
          <strong>Competing visit claims · Awaiting independent Operations review</strong>
          <p>Compare {row.creditDecision.choices.map(id => '#' + id.slice(0, 8)).join(' and ')}. Both records stay on file.</p>
          {row.creditDecision.canDecide && row.report && row.creditDecision.choices.includes(row.hitId)
            && row.creditDecision.choices.every(id => review.data?.some(item => item.hitId === id && item.report))
            && (choice !== row.hitId
              ? <button type="button" className="secondary-button" disabled={decide.isPending}
                onClick={() => { setChoice(row.hitId); setReason(''); decide.reset() }}>Select this filing for credit</button>
              : <div>
                <label>Decision reason<input value={reason} maxLength={500} disabled={decide.isPending} onChange={e => setReason(e.target.value)} /></label>
                <button type="button" className="primary-button" disabled={reason.trim().length < 10 || decide.isPending}
                  onClick={() => decide.mutate(row.creditDecision!.choices)}>{decide.isPending ? 'Saving decision…' : 'Confirm one visit credit'}</button>
                <button type="button" className="secondary-button" disabled={decide.isPending} onClick={() => setChoice('')}>Cancel</button>
              </div>)}
        </div>)}
    </li>]
  }) ?? []
  if (!ids.length) return null
  return <section className="operations-panel" aria-label="Checkpoint review">
    <h2>Checkpoint review</h2>
    <p>Check reports, flags and evidence. Only a confirmed Operations decision settles competing claims. No notifications are sent.</p>
    {decide.isError && <p role="alert">{decide.error.message}</p>}
    {decide.isSuccess && <p role="status">Decision saved. Both signed visits are preserved.</p>}
    <div className="modal-actions">
      {(['production', 'training'] as const).map(item =>
        <button key={item} type="button" aria-pressed={scope === item} className="secondary-button"
          disabled={decide.isPending}
          onClick={() => { setChoice(''); setReason(''); decide.reset(); if (scope === item) void review.refetch(); else setScope(item) }}>
          {item === 'training' ? 'Training only' : 'Production'}{scope === item ? ' · Refresh' : ''}
        </button>)}
    </div>
    {scope && (review.isError ? <p role="alert">Checkpoint review unavailable. Check your access and try again.</p>
      : review.isFetching || review.isPending ? <p role="status">Checking saved visits…</p>
      : visible.length ? <ul>{visible}</ul> : <p role="status">No visible {scope} reports or flags on this page.</p>)}
  </section>
}
