import { fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { MissingTimeRequestModal } from './MyTimePage'

const postId = '12345678-1234-4000-8000-111111111111'
function chooseOccurrence(endpoint: 'Clock-in' | 'Clock-out', instant: string) {
  fireEvent.change(screen.getByRole('combobox', { name: endpoint + ' time clock occurrence' }), { target: { value: instant } })
}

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

  it.each([
    ['01:30', '01:30', '07:30', '08:30', 60],
    ['01:45', '01:15', '07:45', '08:15', 30],
  ] as const)('uses both occurrences for same-day %s MDT to %s MST', (clockIn, clockOut, utcIn, utcOut, minutes) => {
    const { submit, send } = request(clockIn, clockOut, '2026-11-01')
    const requestedClockInAt = '2026-11-01T' + utcIn + ':00.000Z'
    const requestedClockOutAt = '2026-11-01T' + utcOut + ':00.000Z'
    expect(send).toBeDisabled()
    chooseOccurrence('Clock-in', requestedClockInAt)
    expect(send).toBeDisabled()
    chooseOccurrence('Clock-out', requestedClockOutAt)
    expect(screen.queryByLabelText(/Confirm overnight/)).toBeNull()
    expect(screen.getByText(/MDT.*MST/)).toBeVisible()
    expect(screen.getByText(/At the site/)).toHaveTextContent(/CST.*CST/)
    expect(screen.getByText(/elapsed min/)).toHaveTextContent(minutes + ' elapsed min')
    fireEvent.change(screen.getByLabelText('Unpaid break'), { target: { value: '15' } })
    expect(screen.getByText(/elapsed min/)).toHaveTextContent((minutes - 15) + ' worked min')
    fireEvent.click(send)
    expect(submit).toHaveBeenCalledWith(expect.objectContaining({
      requestedClockInAt, requestedClockOutAt, workDate: '2026-11-01', confirmedOvernight: false, unpaidBreakMinutes: 15,
    }))
  })

  it('blocks reversed occurrences and invalid breaks rather than inventing overnight work', () => {
    const { submit, send } = request('01:45', '01:15', '2026-11-01')
    chooseOccurrence('Clock-in', '2026-11-01T08:45:00.000Z')
    chooseOccurrence('Clock-out', '2026-11-01T07:15:00.000Z')
    expect(screen.getByRole('alert')).toHaveTextContent('must follow')
    expect(send).toBeDisabled()
    chooseOccurrence('Clock-in', '2026-11-01T07:45:00.000Z')
    chooseOccurrence('Clock-out', '2026-11-01T08:15:00.000Z')
    fireEvent.change(screen.getByLabelText('Unpaid break'), { target: { value: '30' } })
    expect(screen.getByRole('alert')).toHaveTextContent('shorter')
    expect(send).toBeDisabled()
    fireEvent.submit(send.closest('form')!)
    expect(submit).not.toHaveBeenCalled()
  })

  it('allows actual overnight work on a repeated date only after confirming the date and valid elapsed time', () => {
    const { submit, send } = request('01:45', '01:15', '2026-11-01')
    chooseOccurrence('Clock-in', '2026-11-01T07:45:00.000Z')
    fireEvent.change(screen.getByLabelText('Clock-out day'), { target: { value: '2026-11-02' } })
    expect(screen.getByRole('alert')).toHaveTextContent('24 hours')
    expect(send).toBeDisabled()
    chooseOccurrence('Clock-in', '2026-11-01T08:45:00.000Z')
    expect(screen.getByText(/elapsed min/)).toHaveTextContent('1410 elapsed min')
    expect(send).toBeDisabled()
    fireEvent.click(screen.getByLabelText(/Confirm overnight work: clock-out is on 11\/02\/2026/))
    fireEvent.click(send)
    expect(submit).toHaveBeenCalledWith(expect.objectContaining({
      requestedClockInAt: '2026-11-01T08:45:00.000Z', requestedClockOutAt: '2026-11-02T08:15:00.000Z', confirmedOvernight: true,
    }))
  })

  it('invalidates confirmation when an overnight clock-out switches between first and second occurrence', () => {
    const { submit, send } = request('23:00', '01:30', '2026-10-31')
    chooseOccurrence('Clock-out', '2026-11-01T07:30:00.000Z')
    fireEvent.click(screen.getByLabelText(/Confirm overnight/))
    expect(send).toBeEnabled()
    chooseOccurrence('Clock-out', '2026-11-01T08:30:00.000Z')
    expect(screen.getByText(/elapsed min/)).toHaveTextContent('210 elapsed min')
    expect(screen.getByLabelText(/Confirm overnight/)).not.toBeChecked()
    fireEvent.click(send)
    expect(submit).not.toHaveBeenCalled()
  })

  it('still blocks equal times on a normal day', () => {
    const { send } = request('01:30', '01:30')
    expect(send).toBeDisabled()
    expect(screen.queryByLabelText('Clock-out day')).toBeNull()
  })

  it('does not reuse a repeated-hour selection after the employee changes an endpoint and changes it back', () => {
    const { send } = request('01:30', '01:30', '2026-11-01')
    chooseOccurrence('Clock-in', '2026-11-01T07:30:00.000Z')
    chooseOccurrence('Clock-out', '2026-11-01T08:30:00.000Z')
    expect(send).toBeEnabled()
    const end = screen.getByLabelText(/^Clock-out time/, { selector: 'input' })
    fireEvent.change(end, { target: { value: '03:00' } })
    fireEvent.change(end, { target: { value: '01:30' } })
    expect(screen.getByRole('combobox', { name: 'Clock-out time clock occurrence' })).toHaveValue('')
    expect(send).toBeDisabled()
  })

  it('previews elapsed time across the missing spring hour instead of counting the skipped minutes', () => {
    const { submit, send } = request('01:30', '03:30', '2026-03-08')
    expect(screen.getByText(/elapsed min/)).toHaveTextContent('60 elapsed min')
    fireEvent.click(send)
    expect(submit).toHaveBeenCalledWith(expect.objectContaining({
      requestedClockInAt: '2026-03-08T08:30:00.000Z', requestedClockOutAt: '2026-03-08T09:30:00.000Z', confirmedOvernight: false,
    }))
  })
})
