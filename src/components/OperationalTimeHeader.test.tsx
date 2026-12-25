import { act, cleanup, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { browserSystemTimeZone } from '../lib/systemTimeZone'
import { OperationalTimeHeader } from './OperationalTimeHeader'

vi.mock('../lib/systemTimeZone', () => ({ browserSystemTimeZone: vi.fn() }))

function mockSystemTimeZone(timeZone: string) {
  vi.mocked(browserSystemTimeZone).mockReturnValue(timeZone)
}

describe('OperationalTimeHeader', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-07-03T18:45:00.000Z'))
    mockSystemTimeZone('America/New_York')
  })

  afterEach(() => {
    cleanup()
    vi.useRealTimers()
    vi.restoreAllMocks()
  })

  it('renders one employee-local clock with the date, not the browser clock', () => {
    mockSystemTimeZone('America/New_York')
    const view = render(
      <OperationalTimeHeader
        accountControls={<button type="button">My Account</button>}
        employeeTimeZone="America/Denver"
        serverTimestamp="2026-07-03T18:45:00.000Z"
      />,
    )

    const region = screen.getByRole('region', { name: /Current employee time: 12:45 PM MDT/ })
    expect(region).not.toHaveAttribute('aria-live')
    expect(screen.getByText('12:45 PM MDT')).toBeInTheDocument()
    expect(screen.queryByText('2:45 PM EDT')).not.toBeInTheDocument()
    expect(screen.getByText('Friday, 07/03/2026')).toBeInTheDocument()
    expect(screen.queryByText('System time', { exact: true })).not.toBeInTheDocument()
    expect(screen.queryByText('Eastern · EDT')).not.toBeInTheDocument()
    expect(view.container.querySelectorAll('.user-system-time')).toHaveLength(1)
    expect(view.container.querySelector('.operational-clock__face')).not.toBeInTheDocument()
    expect(screen.queryByText(/Pacific ·/)).not.toBeInTheDocument()
    expect(screen.queryByText(/Mountain ·/)).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'My Account' })).toBeInTheDocument()
    expect(vi.getTimerCount()).toBe(1)
  })

  it('updates the one server-synchronized digital time and clears its timer when unmounted', () => {
    mockSystemTimeZone('America/Denver')
    const clearInterval = vi.spyOn(window, 'clearInterval')
    const view = render(
      <OperationalTimeHeader
        accountControls={null}
        serverTimestamp="2026-07-03T18:45:00.000Z"
      />,
    )
    expect(screen.getByText('12:45 PM MDT')).toBeInTheDocument()

    act(() => vi.advanceTimersByTime(60_000))

    expect(screen.getByText('12:46 PM MDT')).toBeInTheDocument()
    view.unmount()
    expect(clearInterval).toHaveBeenCalledTimes(1)
    expect(vi.getTimerCount()).toBe(0)
  })

  it('uses Mountain standard time in winter even when the browser is Eastern', () => {
    mockSystemTimeZone('America/New_York')
    render(
      <OperationalTimeHeader
        accountControls={null}
        employeeTimeZone="America/Denver"
        serverTimestamp="2026-01-15T18:45:00.000Z"
      />,
    )

    expect(screen.getByText('11:45 AM MST')).toBeInTheDocument()
  })

  it('follows the current employee through local midnight, visibility changes and profile switches', () => {
    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible')
    const props = { accountControls: null, serverTimestamp: '2026-12-26T05:45:00.000Z' }
    const view = render(<OperationalTimeHeader {...props} employeeTimeZone="America/Denver" />)
    mockSystemTimeZone('America/Chicago')
    act(() => document.dispatchEvent(new Event('visibilitychange')))
    expect(screen.getByText('Friday, 12/25/2026')).toBeInTheDocument()
    expect(screen.getByText('10:45 PM MST')).toBeInTheDocument()
    view.rerender(<OperationalTimeHeader {...props} employeeTimeZone="America/New_York" />)
    expect(screen.getByText('Saturday, 12/26/2026')).toBeInTheDocument()
    expect(screen.getByText('12:45 AM EST')).toBeInTheDocument()
    view.rerender(<OperationalTimeHeader {...props} employeeTimeZone="Not/A_Zone" />)
    expect(screen.getByRole('region', { name: /Current device time: 11:45 PM CST/ })).toBeInTheDocument()
  })

  it('refreshes the device zone when the browser tab becomes visible again', () => {
    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible')
    render(<OperationalTimeHeader accountControls={null} serverTimestamp="2026-07-03T18:45:00.000Z" />)

    expect(screen.getByText('2:45 PM EDT')).toBeInTheDocument()
    mockSystemTimeZone('America/Denver')
    act(() => document.dispatchEvent(new Event('visibilitychange')))

    expect(screen.getByText('12:45 PM MDT')).toBeInTheDocument()
    expect(screen.queryByText('Eastern · EDT')).not.toBeInTheDocument()
  })
})
