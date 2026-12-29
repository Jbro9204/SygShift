import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { AvailabilityConflict, submitAvailability } from '../data/availability'
import { AvailabilityPage } from './AvailabilityPage'

const rpc = vi.hoisted(() => vi.fn())
vi.mock('../lib/supabase', () => ({
  isSupabaseConfigured: true,
  getSupabaseClient: () => ({ rpc }),
}))

const duplicate = {
  code: '23505',
  message: 'duplicate key value violates unique constraint "employee_availability_self_active_preference_uq"',
}
const current = {
  id: '11111111-1111-4111-8111-111111111111',
  employeeId: '22222222-2222-4222-8222-222222222222',
  employeeName: 'Test Guard',
  startsOn: '2099-01-01',
  endsOn: '2099-01-14',
  availabilityStatus: 'unavailable' as const,
  dayOfWeek: 0,
  startTime: null,
  endTime: null,
  approvalStatus: 'pending',
  note: 'Existing request',
  decisionNote: null,
  createdAt: '2026-12-29T20:00:00Z',
}

const workspace = { role: 'guard', hasMfa: false, employees: [], availability: [] }

async function addForm() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: 2 } } })
  render(<QueryClientProvider client={client}><AvailabilityPage /></QueryClientProvider>)
  const submit = await screen.findByRole('button', { name: 'Save availability' })
  fireEvent.change(screen.getByLabelText('Start date'), { target: { value: current.startsOn } })
  fireEvent.change(screen.getByLabelText('End date'), { target: { value: current.endsOn } })
  fireEvent.change(screen.getByLabelText(/Repeats on/), { target: { value: '0' } })
  const note = screen.getByLabelText(/Note/)
  fireEvent.change(note, { target: { value: 'New note' } })
  return { submit, note }
}

describe('employee availability across devices', () => {
  beforeEach(() => { rpc.mockReset() })

  it('distinguishes only a conflict on the active self-preference index, without revealing SQL', async () => {
    rpc.mockResolvedValueOnce({ error: duplicate })
      .mockResolvedValueOnce({ error: { code: '23505', message: 'other index employee_availability_pkey' } })
    await expect(submitAvailability(current)).rejects.toBeInstanceOf(AvailabilityConflict)
    await expect(submitAvailability(current)).rejects.toThrow('Availability could not be saved. Check your records before trying again.')
  })

  it('preserves Sunday and the rejected note, refreshes pending work without granting review, and never resends', async () => {
    rpc.mockResolvedValueOnce({ data: workspace })
      .mockResolvedValueOnce({ error: duplicate })
      .mockResolvedValueOnce({ data: { ...workspace, availability: [current] } })
    const { note, submit } = await addForm()
    fireEvent.click(submit)
    expect(await screen.findByRole('alert')).toHaveTextContent('Matching availability is already pending or approved.')
    expect(screen.getByText(current.note)).toBeInTheDocument()
    expect(screen.getByText(/Sunday/, { selector: 'p' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Approve|Decline/ })).not.toBeInTheDocument()
    expect(screen.queryByText(/submitted for review/)).not.toBeInTheDocument()
    expect(note).toHaveValue('New note')
    expect(rpc).toHaveBeenCalledTimes(3)
    expect(rpc).toHaveBeenNthCalledWith(2, 'submit_availability_request', {
      target_employee_id: null, target_starts_on: current.startsOn, target_ends_on: current.endsOn,
      target_availability_status: 'unavailable', target_note: 'New note',
      target_day_of_week: 0, target_start_time: null, target_end_time: null,
    })
  })

  it('keeps the note through an unsuccessful refresh and retries the read only', async () => {
    rpc.mockResolvedValueOnce({ data: workspace })
      .mockResolvedValueOnce({ error: duplicate })
      .mockResolvedValueOnce({ error: { message: 'No connection' } })
      .mockResolvedValueOnce({ data: { ...workspace, availability: [current] } })
    const { note, submit } = await addForm()
    fireEvent.click(submit)
    fireEvent.click(await screen.findByRole('button', { name: 'Refresh records' }))
    expect(await screen.findByText(current.note)).toBeInTheDocument()
    expect(note).toHaveValue('New note')
    expect(rpc.mock.calls.filter(([name]) => name === 'submit_availability_request')).toHaveLength(1)
  })

  it('fences rapid submits and clears the previous success on a later conflict', async () => {
    let resolveSave!: (value: { data: string }) => void
    const pending = new Promise<{ data: string }>(resolve => { resolveSave = resolve })
    rpc.mockResolvedValueOnce({ data: workspace })
      .mockReturnValueOnce(pending)
      .mockResolvedValueOnce({ data: { ...workspace, availability: [current] } })
      .mockResolvedValueOnce({ error: duplicate })
      .mockResolvedValueOnce({ data: { ...workspace, availability: [current] } })
    const { submit } = await addForm()
    const form = submit.closest('form')!
    fireEvent.submit(form)
    fireEvent.submit(form)
    await waitFor(() => expect(submit).toBeDisabled())
    expect(rpc).toHaveBeenCalledTimes(2)
    resolveSave({ data: current.id })
    expect(await screen.findByText('Availability submitted for review.')).toBeInTheDocument()
    await waitFor(() => expect(submit).toBeEnabled())
    fireEvent.change(screen.getByLabelText('Start date'), { target: { value: current.startsOn } })
    fireEvent.change(screen.getByLabelText('End date'), { target: { value: current.endsOn } })
    fireEvent.change(screen.getByLabelText(/Repeats on/), { target: { value: '0' } })
    fireEvent.click(submit)
    expect(await screen.findByRole('alert')).toHaveTextContent('No new entry was saved')
    expect(screen.queryByText(/submitted for review/)).not.toBeInTheDocument()
    expect(rpc).toHaveBeenCalledTimes(5)
  })
})
