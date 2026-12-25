import { fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { MissingTimeRequestModal } from './MyTimePage'

const postId = '12345678-1234-4000-8000-111111111111'

function request(clockIn: string, clockOut: string, date = '2026-12-24') {
  const submit = vi.fn()
  render(<MissingTimeRequestModal employeeName="Test McTester" employeeTimeZone="America/Denver"
    onClose={vi.fn()} onSubmit={submit} pending={false} operationalDate={date}
    posts={[{ id: postId, siteId: postId, postName: 'Gate', siteName: 'Site T', timeZone: 'America/Chicago' }]} />)
  fireEvent.change(screen.getByLabelText('Clock-in time'), { target: { value: clockIn } })
  fireEvent.change(screen.getByLabelText(/^Clock-out time/), { target: { value: clockOut } })
  fireEvent.change(screen.getByLabelText('Site / Post'), { target: { value: postId } })
  fireEvent.change(screen.getByRole('textbox'), { target: { value: 'Missing shift after device failed.' } })
  return { submit, send: screen.getByRole('button', { name: 'Submit for review' }) }
}

describe('Employee-local missing time', () => {
  beforeEach(() => {
    HTMLDialogElement.prototype.showModal = vi.fn(function showModal(this: HTMLDialogElement) { this.open = true })
    HTMLDialogElement.prototype.close = vi.fn(function close(this: HTMLDialogElement) { this.open = false })
  })

  it('never changes 1–2 pm MST to Central when choosing Site T', () => {
    const { submit, send } = request('13:00', '14:00')
    expect(screen.getByText(/At the site/)).toHaveTextContent('America/Chicago')
    fireEvent.click(send)
    expect(submit).toHaveBeenCalledWith(expect.objectContaining({
      requestedClockInAt: '2026-12-24T20:00:00.000Z', requestedClockOutAt: '2026-12-24T21:00:00.000Z',
      postId, employeeTimeZone: 'America/Denver', confirmedOvernight: false,
    }))
  })
  it('requires new confirmation for a changed overnight end', () => {
    const { submit, send } = request('21:00', '06:00')
    expect(send).toBeDisabled()
    fireEvent.click(screen.getByLabelText(/Confirm overnight/))
    expect(send).toBeEnabled()
    fireEvent.change(screen.getByLabelText(/^Clock-out time/), { target: { value: '07:00' } })
    expect(send).toBeDisabled()
    fireEvent.click(screen.getByLabelText(/Confirm overnight/))
    fireEvent.click(send)
    expect(submit).toHaveBeenCalledWith(expect.objectContaining({
      requestedClockOutAt: '2026-12-25T14:00:00.000Z', confirmedOvernight: true,
    }))
  })
  it('retains the form rather than moving a daylight-saving gap', () => {
    const { submit, send } = request('02:15', '04:00', '2026-03-08')
    fireEvent.click(send)
    expect(submit).not.toHaveBeenCalled()
    expect(screen.getByRole('alert')).toHaveTextContent('does not exist')
  })
})
