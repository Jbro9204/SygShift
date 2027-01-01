import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import type { PatrolAssignment } from '../data/patrol'
import { CheckpointReview } from './CheckpointReview'
import { recordedSiteTime } from './recordedSiteTime'

const rpc = vi.hoisted(() => vi.fn())
const preview = vi.hoisted(() => vi.fn())
vi.mock('../data/patrol', async original => ({
  ...await original<typeof import('../data/patrol')>(), openPatrolEvidence: preview,
}))
vi.mock('../lib/supabase', () => ({ getSupabaseClient: () => ({ rpc }) }))
afterEach(() => { cleanup(); rpc.mockReset() })

it('counts only distinct recorded intervals without gaps or interrupted work', () => {
  const span = (start: number, end: number, durationSeconds: number | null = end - start) => ({
    startedAt: new Date(start * 1000).toISOString(), endedAt: new Date(end * 1000).toISOString(), durationSeconds,
  })
  expect(recordedSiteTime([span(120,150), span(0,45), span(30,60), span(30,60), span(60,120,null)])).toBe(90)
  expect(recordedSiteTime([span(0,1,null),span(10,5,0)])).toBeNull()
  expect(recordedSiteTime([span(10,10)])).toBe(0)
})

it('shows scoped signatures, submissions and reported capture information only for the matching stored file', async () => {
  const assignmentId = crypto.randomUUID()
  const hitId = crypto.randomUUID()
  const evidenceId = crypto.randomUUID()
  const assignment = { id: assignmentId, employeeId: crypto.randomUUID(), employeeName: 'Sample Officer', routeName: 'Gate',
    timeZone: 'America/Denver', hits: [{ id: hitId, locationLabel: 'Entrance', status: 'submitted', note: 'OK',
      evidence: [{ id: evidenceId, filename: 'gate.jpg', status: 'stored' }] }] } as PatrolAssignment
  const now = '2026-12-31T10:05:00.000Z'
  rpc.mockResolvedValueOnce({ data: [{ assignmentId, hitId, issues: ['short_observation_note', 'location_not_configured', 'fewer_than_two_photos'],
    timing: { startedAt: '2026-12-31T10:03:30.000Z', endedAt: now, durationSeconds: 90, scheduleRelation: 'early' },
    report: { reportNumber: 'PAT-20261231-1', revision: 1, status: 'in_review', signedName: 'Signed Officer',
      signedAt: now, submittedAt: now },
    evidence: [{ evidenceId, capturedAt: null, uploadedAt: now, mediaSource: 'unknown' },
      { evidenceId: crypto.randomUUID(), capturedAt: now, uploadedAt: now, mediaSource: 'library' }],
  }] }).mockResolvedValueOnce({ data: [] })
  render(<QueryClientProvider client={new QueryClient()}><CheckpointReview viewer={crypto.randomUUID()} assignments={[assignment]} /></QueryClientProvider>)
  expect(rpc).not.toHaveBeenCalled()
  fireEvent.click(screen.getByText('Production'))
  expect(await screen.findByText('PAT-20261231-1')).toBeVisible()
  expect(screen.getByText(/Signed by Signed Officer/)).toBeVisible()
  expect(screen.getByText(/Time recording visit/)).toHaveTextContent('1 min 30 sec · Schedule: early')
  expect(screen.getByText(/Fewer than two photos/)).toBeVisible()
  expect(screen.getByText(/gate.jpg/)).toHaveTextContent('Reported capture time: Unknown · Source: Unknown')
  expect(screen.queryByText(/Source: library/)).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'View gate.jpg' }))
  await waitFor(() => expect(preview).toHaveBeenCalledExactlyOnceWith(evidenceId, 'preview'))
  expect(screen.getByText(/Location verification is not configured/)).toHaveTextContent('Observation note is shorter')
  fireEvent.click(screen.getByText('Training only'))
  await screen.findByText(/No visible training/)
  expect(screen.queryByText(/Signed by|PAT-20261231|gate.jpg/)).toBeNull()
  expect(screen.queryByText(/Time recording visit/)).toBeNull()
})

it('keeps review opt-in and discards real results when inspecting training or a denied scope', async () => {
  const assignmentId = crypto.randomUUID()
  const hitId = crypto.randomUUID()
  const assignment = { id: assignmentId, employeeId: crypto.randomUUID(), employeeName: 'Test person', routeName: 'Sample',
    hits: [{ id: hitId, locationLabel: 'Entrance', status: 'draft' }] } as PatrolAssignment
  rpc.mockResolvedValueOnce({ data: [{ assignmentId, hitId, issues: ['early', 'pending_upload', 'location_unverified', 'video_length',
    'checkpoint_spacing', 'checkpoint_sequence', 'patrol_schedule_reconciliation', 'required_media_missing'] }] })
    .mockResolvedValueOnce({ data: [] }).mockResolvedValueOnce({ error: {} })
  render(<QueryClientProvider client={new QueryClient()}><CheckpointReview viewer={crypto.randomUUID()} assignments={[assignment]} /></QueryClientProvider>)
  expect(rpc).not.toHaveBeenCalled()
  fireEvent.click(screen.getByText('Production'))
  expect(await screen.findByText(/Before suggested visit time/)).toHaveTextContent('Upload pending')
  expect(screen.getByText(/Location could not be confirmed/)).toHaveTextContent('length unavailable')
  expect(screen.getByText(/Minimum spacing not met/)).toHaveTextContent('Schedule connection needs review')
  expect(screen.getByText(/Visit out of sequence/)).toHaveTextContent('No verified proof at submission')
  expect(rpc).toHaveBeenCalledWith('patrol_checkpoint_review_v1', { target_assignment_ids: [assignmentId], training_scope: false })
  fireEvent.click(screen.getByText('Training only'))
  expect(await screen.findByRole('status')).toHaveTextContent(/Checking|training/)
  await screen.findByText(/No visible training/)
  expect(screen.queryByText(/Test person/)).toBeNull()
  fireEvent.click(screen.getByText('Production'))
  expect(await screen.findByRole('alert')).toHaveTextContent(/unavailable/)
  expect(screen.queryByText(/Test person/)).toBeNull()
})

it('compares signed claims and requires a reason before a single training credit is chosen', async () => {
  const choices = [crypto.randomUUID(), crypto.randomUUID()].sort()
  const routeId = crypto.randomUUID(), routeVersionId = crypto.randomUUID(), shiftId = crypto.randomUUID(), stopId = crypto.randomUUID()
  const assignments: PatrolAssignment[] = choices.map(id => ({
    id: crypto.randomUUID(), employeeId: crypto.randomUUID(), employeeName: 'Synthetic guard',
    routeName: 'Synthetic route', timeZone: 'America/New_York',
    routeId, routeVersionId, shiftId, requiresArmed: false, status: 'active', obligations: [], makeupObligations: [],
    serviceDate: '2027-01-01', startsAt: '2027-01-01T00:00:00Z', endsAt: '2027-01-01T04:00:00Z',
    hits: [{ id, locationLabel: 'Entrance', status: 'submitted', note: 'Filed', evidence: [],
      stopId, classification: 'required', extraReason: null, obligationId: crypto.randomUUID(),
      locationStatus: 'verified', outcome: 'secure', submittedAt: '2027-01-01T00:00:00Z' }],
  }))
  const claims = choices.map((hitId, i) => ({
    hitId, assignmentId: assignments[i].id, issues: [], creditDecision: { canDecide: true, selected: null, choices },
    report: { reportNumber: 'PAT-20270101-1', revision: 1, status: 'in_review', signedName: 'Fixture',
      submittedAt: '2027-01-01T00:00:00Z', signedAt: '2027-01-01T00:00:00Z' },
  }))
  rpc.mockResolvedValueOnce({ data: claims }).mockResolvedValueOnce({ data: crypto.randomUUID() })
    .mockResolvedValueOnce({ data: claims.map(c => ({ ...c, creditDecision: { choices, selected: choices[0], canDecide: false } })) })
  render(<QueryClientProvider client={new QueryClient()}><CheckpointReview viewer={crypto.randomUUID()} assignments={assignments} /></QueryClientProvider>)
  fireEvent.click(screen.getByText('Training only'))
  fireEvent.click((await screen.findAllByText('Select this filing for credit'))[0])
  expect(screen.getByText('Confirm one visit credit')).toBeDisabled()
  fireEvent.change(screen.getByLabelText('Decision reason'), { target: { value: 'Compared both reports' } })
  fireEvent.click(screen.getByText('Confirm one visit credit'))
  await screen.findByText('Shared visit credited here.')
  expect(rpc).toHaveBeenCalledWith('resolve_patrol_shared_credit_v1', {
    target_hit_id: choices[0], expected_claim_ids: choices, training_scope: true, target_reason: 'Compared both reports',
  })
  expect(screen.getByText('Shared visit credited to the other filing.')).toBeVisible()
})
