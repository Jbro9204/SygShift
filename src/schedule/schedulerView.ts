import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react'
import { z } from 'zod'
import { useScopedRecovery } from '../hooks/useScopedRecovery'

export const rosterFilters = ['Available', 'No OT', 'Previous here', 'Site trained', 'Armed', 'Qualified'] as const
export type GuardFilter = typeof rosterFilters[number]
const guardView = z.object({
  search: z.string().max(512),
  filters: z.array(z.enum(rosterFilters)).max(rosterFilters.length),
  limit: z.number().int().positive().max(100000),
  showAll: z.boolean(),
})
export type GuardView = z.infer<typeof guardView>
export const initialGuardView: GuardView = { search: '', filters: [], limit: 5, showAll: false }

const selection = z.union([z.uuid(), z.literal('all')])
const gridView = z.object({
  week: z.iso.date().refine(date => new Date(date).getUTCDay() === 0),
  site: z.union([selection, z.templateLiteral(['event:', z.uuid()])]),
  opening: z.union([z.uuid(), z.literal('')]),
  employee: selection,
  mode: z.enum(['site', 'employee']),
  search: z.string().max(512),
  reviewOnly: z.boolean(),
  guards: guardView,
})
export type GridView = z.infer<typeof gridView>
export type ReturnToHost = (reply: (closeChild?: () => void) => void) => void

// The app's tab-scoped recovery binding checks identity, session, access
// generation, permissions and route. Never persist a form or an assignment.
export function useSchedulerViewRecovery(
  ready: boolean,
  view: GridView,
  restore: (next: GridView) => void,
  valid: (next: GridView) => boolean,
) {
  const recovery = useScopedRecovery()
  const [initialized, setInitialized] = useState('')
  const previous = useRef('')
  useEffect(() => {
    if (!ready || !recovery.scopeKey) return
    const key = 'scheduler-grid'
    if (initialized !== recovery.scopeKey) {
      const saved = gridView.safeParse(recovery.read(key))
      if (saved.success && saved.data.week === view.week && valid(saved.data)) restore(saved.data)
      previous.current = ''
      setInitialized(recovery.scopeKey)
      return
    }
    const snapshot = JSON.stringify(view)
    if (snapshot === previous.current) return
    previous.current = snapshot
    const parsed = gridView.safeParse(view)
    if (parsed.success && valid(parsed.data)) recovery.write(key, parsed.data)
    else recovery.remove(key)
  }, [initialized, ready, recovery, restore, valid, view])
}

// Separate from the schedule invalidation channel. Only the paired tabs, with
// the same authenticated read scope, exchange view choices. No row data,
// forms, approval notes or account identifiers go into the URL or messages.
function connect(scope: string, id: string) {
  return new BroadcastChannel('sygshift:scheduler-view:' + scope + ':' + id)
}

export function useSchedulerViewHandoff(
  scope: string | null,
  incoming: string | null,
  view: GridView,
  restore: (next: GridView) => void,
  editing: boolean,
  returnToHost?: RefObject<ReturnToHost | null>,
  resume?: () => void,
) {
  const host = useRef<BroadcastChannel | null>(null)
  const child = useRef<BroadcastChannel | null>(null)
  const receive = useRef(restore)
  const reclaim = useRef(resume)
  const resumeTimer = useRef<number | undefined>(undefined)
  const lastSent = useRef('')
  useLayoutEffect(() => {
    receive.current = restore
    reclaim.current = resume
  })
  useLayoutEffect(() => () => {
    window.clearTimeout(resumeTimer.current)
    host.current?.close()
    host.current = null
  }, [scope])

  // Resuming the original editor retires the pairing. A stale window cannot
  // overwrite a fresh selection, even when it is later reloaded.
  useEffect(() => {
    if (editing) {
      window.clearTimeout(resumeTimer.current)
      host.current?.close()
      host.current = null
    }
  }, [editing])

  useEffect(() => {
    if (!scope || !incoming || !z.uuid().safeParse(incoming).success) return
    let channel: BroadcastChannel
    try { channel = connect(scope, incoming) } catch { return }
    let pending: { nonce: string, reply: Parameters<ReturnToHost>[0], timer: number } | null = null
    const onLeave = () => {
      if (child.current === channel) channel.postMessage({ type: 'leaving' })
    }
    window.addEventListener('pagehide', onLeave)
    channel.onmessage = event => {
      if (pending && event.data?.type === 'return-ready' && event.data.nonce === pending.nonce) {
        const { timer, reply } = pending
        window.clearTimeout(timer)
        pending = null
        reply(() => {
          // A script-closed popup may be destroyed before pagehide is delivered.
          window.removeEventListener('pagehide', onLeave)
          channel.postMessage({ type: 'leaving', returning: true })
          window.close()
        })
        return
      }
      if (child.current || event.data?.type !== 'initial') return
      const parsed = gridView.safeParse(event.data.view)
      if (!parsed.success) return
      lastSent.current = JSON.stringify(parsed.data)
      child.current = channel
      if (returnToHost) returnToHost.current = reply => {
        // The original tab could have closed or switched accounts. Without
        // a fresh acknowledgement, restore the scheduler in this window.
        if (pending) return
        const nonce = crypto.randomUUID()
        const timer = window.setTimeout(() => {
          pending = null
          reply()
        }, 750)
        pending = { nonce, reply, timer }
        channel.postMessage({ type: 'return-request', nonce })
      }
      receive.current(parsed.data)
    }
    channel.postMessage('ready')
    return () => {
      if (pending) window.clearTimeout(pending.timer)
      window.removeEventListener('pagehide', onLeave)
      if (returnToHost) returnToHost.current = null
      channel.close()
      child.current = null
      channel.onmessage = null
    }
  }, [scope, incoming, returnToHost])

  // Mirror changes as they happen, including an updated search just before
  // the tab closes. Do not rely on unload or transmit initial empty defaults.
  useEffect(() => {
    if (!child.current) return
    const snapshot = JSON.stringify(view)
    if (snapshot !== lastSent.current) {
      child.current.postMessage({ type: 'changed', view })
      lastSent.current = snapshot
    }
  }, [view])

  return function begin() {
    if (!scope) return
    window.clearTimeout(resumeTimer.current)
    host.current?.close()
    host.current = null
    try {
      const id = crypto.randomUUID()
      const channel = connect(scope, id)
      host.current = channel
      let latest = view
      channel.onmessage = event => {
        if (host.current !== channel) return
        if (event.data === 'ready') {
          window.clearTimeout(resumeTimer.current)
          channel.postMessage({ type: 'initial', view: latest })
        } else if (event.data?.type === 'return-request' && z.uuid().safeParse(event.data.nonce).success) {
          channel.postMessage({ type: 'return-ready', nonce: event.data.nonce })
        } else if (event.data?.type === 'leaving') {
          // Pagehide also fires on reload. Give a rejoining grid time to
          // cancel the return. A message can only trigger a fresh lock and
          // protected refetch, never grant edit rights directly.
          window.clearTimeout(resumeTimer.current)
          resumeTimer.current = window.setTimeout(() => {
            if (host.current === channel) reclaim.current?.()
          }, event.data.returning === true ? 250 : 2000)
        } else if (event.data?.type === 'changed') {
          const parsed = gridView.safeParse(event.data.view)
          if (!parsed.success) return
          latest = parsed.data
          receive.current(latest)
        }
      }
      return id
    } catch { return }
  }
}
