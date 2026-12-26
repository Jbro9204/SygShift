// @vitest-environment jsdom
import { StrictMode } from 'react'
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { FireWatchHandoff } from './FireWatchHandoff'

const f = vi.hoisted(() => ({ context: vi.fn(), launch: vi.fn(), send: vi.fn(), session: vi.fn() }))
vi.mock('../data/auth', () => ({ getSessionContext: f.context }))
vi.mock('../lib/supabase', () => ({ isSupabaseConfigured: true,
  getSupabaseClient: () => ({ auth: { getSession: f.session } }) }))
vi.mock('../data/platformLaunch', () => ({ isOfficialSygShiftOrigin: () => true,
  launchSygilantPlatform: f.launch, submitSygilantPlatformLaunch: f.send }))
afterEach(() => { cleanup(); vi.resetAllMocks() })

it('opens the exact Fire Watch register once for a signed-in McTester', async () => {
  f.context.mockResolvedValue({ permissions: ['apps.sygilant.access'] })
  f.session.mockResolvedValue({ data: { session: {} } })
  f.launch.mockResolvedValue({ destination: '/fire-watch' })
  render(<StrictMode><FireWatchHandoff /></StrictMode>)
  await waitFor(() => expect(f.send).toHaveBeenCalledOnce())
  expect(f.launch).toHaveBeenCalledExactlyOnceWith('/fire-watch')
  expect(f.send).toHaveBeenCalledWith({ destination: '/fire-watch' })
})
it('offers a fixed sign-in path instead of repeatedly retrying a failed handoff', async () => {
  f.context.mockResolvedValue({ permissions: ['apps.sygilant.access'] })
  f.session.mockResolvedValue({ data: { session: {} } })
  f.launch.mockRejectedValue(new Error('unavailable'))
  render(<FireWatchHandoff />)
  expect(await screen.findByRole('alert')).toBeVisible()
  expect(screen.getByRole('link', { name: 'Continue in Sygilant' })).toHaveAttribute('href','https://sygilant.us/fire-watch')
  expect(f.launch).toHaveBeenCalledOnce()
  expect(f.send).not.toHaveBeenCalled()
})
it('requires platform access before issuing a launch', async () => {
  f.session.mockResolvedValue({ data: { session: {} } })
  f.context.mockResolvedValue({ permissions: [] })
  render(<FireWatchHandoff />)
  expect(await screen.findByRole('alert')).toBeVisible()
  expect(f.launch).not.toHaveBeenCalled()
  expect(f.send).not.toHaveBeenCalled()
})
it('does not send a stale launch after leaving the shortcut', async () => {
  let finish!: () => void
  f.context.mockResolvedValue({ permissions: ['apps.sygilant.access'] })
  f.session.mockResolvedValue({ data: { session: {} } })
  f.launch.mockImplementation(() => new Promise<void>(resolve => { finish = resolve }))
  const view = render(<FireWatchHandoff />)
  await waitFor(() => expect(f.launch).toHaveBeenCalledOnce())
  view.unmount()
  finish()
  await f.launch.mock.results[0].value
  expect(f.send).not.toHaveBeenCalled()
})
