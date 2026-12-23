import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { initialGuardView, useSchedulerViewHandoff, type GridView } from './schedulerView'

const view: GridView = {
  week: '2026-12-20', mode: 'site', site: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  opening: '', employee: 'all', search: 'coverage', reviewOnly: true,
  guards: { ...initialGuardView, search: 'McTester', filters: ['Qualified'] },
}

const peers = new Set<Channel>()
class Channel {
  name: string
  constructor(name: string) { this.name = name; peers.add(this) }
  onmessage: ((event: {data: unknown}) => void) | null = null
  postMessage(data: unknown) {
    for (const peer of peers) if (peer !== this && peer.name === this.name) peer.onmessage?.({data})
  }
  close() { peers.delete(this) }
}
beforeEach(() => { vi.stubGlobal('BroadcastChannel', Channel) })
afterEach(() => { peers.clear(); vi.useRealTimers(); vi.unstubAllGlobals() })

it('pairs only with the originating user and permissions, retires the channel on scope change', () => {
  const restore = vi.fn()
  const host = renderHook((scope: string) => useSchedulerViewHandoff(scope, null, view, restore, false),
    {initialProps: 'scheduler-a'})
  const key = host.result.current()!
  const receive = vi.fn()
  const child = renderHook((scope: string) => useSchedulerViewHandoff(scope, key, view, receive, true),
    {initialProps: 'scheduler-b'})
  expect(receive).not.toHaveBeenCalled()
  child.rerender('scheduler-a')
  expect(receive).toHaveBeenCalledWith(view)
  host.rerender('permissions-changed')
  child.unmount()
  expect(peers.size).toBe(0)
})

it('ignores malformed or stale choices and never transmits a form', () => {
  const restore = vi.fn()
  const host = renderHook((editing: boolean) => useSchedulerViewHandoff('owner', null, view, restore, editing),
    {initialProps: false})
  host.result.current()
  const tab = new Channel([...peers][0].name)
  const send = (data: unknown) => act(() => tab.postMessage({type: 'changed', view: data}))
  send({...view, site: 'invalid'})
  send({...view, guards: {...view.guards, filters: ['Unknown']}})
  expect(restore).not.toHaveBeenCalled()
  send({...view, draft: 'unrelated'})
  expect(restore).toHaveBeenCalledWith(view)
  host.rerender(true)
  send({...view, search: 'stale'})
  expect(restore).toHaveBeenCalledTimes(1)
})

it('does not reclaim on child reload, stale close or permission change', () => {
  vi.useFakeTimers()
  const resume = vi.fn()
  const host = renderHook((scope: string) => useSchedulerViewHandoff(scope, null, view, vi.fn(), false, undefined, resume),
    { initialProps: 'scheduler-a' })
  host.result.current()
  const tab = new Channel([...peers][0].name)
  tab.postMessage({ type: 'leaving' })
  vi.advanceTimersByTime(700)
  tab.postMessage('ready')
  vi.advanceTimersByTime(3000)
  expect(resume).not.toHaveBeenCalled()
  tab.postMessage({ type: 'leaving', returning: true })
  host.rerender('scheduler-b')
  vi.advanceTimersByTime(3000)
  expect(resume).not.toHaveBeenCalled()
  host.result.current()
  tab.postMessage({ type: 'leaving', returning: true })
  vi.advanceTimersByTime(3000)
  expect(resume).not.toHaveBeenCalled()
  const active = new Channel([...peers].find(peer => peer !== tab)!.name)
  active.postMessage({ type: 'leaving' })
  vi.advanceTimersByTime(3000)
  expect(resume).toHaveBeenCalledTimes(1)
})
