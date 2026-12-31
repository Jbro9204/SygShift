import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import type { PatrolAssignment } from '../data/patrol'
import { CheckpointReview } from './CheckpointReview'

const rpc = vi.hoisted(() => vi.fn())
vi.mock('../lib/supabase', () => ({ getSupabaseClient: () => ({ rpc }) }))
afterEach(() => { cleanup(); rpc.mockReset() })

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
  expect(await screen.findByText(/Before the visit window/)).toHaveTextContent('Upload pending')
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
