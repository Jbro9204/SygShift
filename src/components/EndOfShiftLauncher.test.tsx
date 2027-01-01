import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { EndOfShiftLauncher } from './EndOfShiftLauncher'

const api = vi.hoisted(() => ({
  isOfficialSygShiftOrigin: vi.fn(), launchSygilantPlatform: vi.fn(), submitSygilantPlatformLaunch: vi.fn(),
}))
vi.mock('../data/platformLaunch', () => api)
const handoff = { destination: '/dashboard', assertion: 'fixture' }
const click = () => fireEvent.click(screen.getByRole('button', { name: 'End of Shift' }))

describe('End of Shift menu', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    api.isOfficialSygShiftOrigin.mockReturnValue(true)
    api.launchSygilantPlatform.mockResolvedValue(handoff)
  })

  it('launches just the dashboard and then posts the fixed action', async () => {
    render(<EndOfShiftLauncher />)
    click()
    expect(screen.getByRole('button', { name: /Opening End of Shift/ })).toBeDisabled()
    await waitFor(() => expect(api.submitSygilantPlatformLaunch).toHaveBeenCalledWith(handoff, 'end-of-shift'))
    expect(api.launchSygilantPlatform).toHaveBeenCalledWith('/dashboard')
    expect(api.launchSygilantPlatform).toHaveBeenCalledOnce()
  })

  it('rejects unofficial origins and abandons a pending launch after an account change', async () => {
    api.isOfficialSygShiftOrigin.mockReturnValueOnce(false)
    const view = render(<EndOfShiftLauncher />)
    click()
    expect(screen.getByRole('alert')).toHaveTextContent(/official SygShift/)
    expect(api.launchSygilantPlatform).not.toHaveBeenCalled()
    click()
    view.unmount()
    await Promise.resolve()
    expect(api.launchSygilantPlatform).toHaveBeenCalledOnce()
    expect(api.submitSygilantPlatformLaunch).not.toHaveBeenCalled()
  })

  it('leaves a failed handoff retryable without surfacing private error data', async () => {
    api.launchSygilantPlatform.mockRejectedValueOnce(new Error('private details'))
    render(<EndOfShiftLauncher />)
    click()
    expect(await screen.findByRole('alert')).toHaveTextContent('End of Shift could not open securely.')
    expect(screen.getByRole('button', { name: 'End of Shift' })).toBeEnabled()
    expect(api.submitSygilantPlatformLaunch).not.toHaveBeenCalled()
  })
})
