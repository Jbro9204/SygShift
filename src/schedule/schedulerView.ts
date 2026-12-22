import { useEffect, useLayoutEffect, useRef } from 'react'
import { z } from 'zod'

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
  site: selection,
  opening: z.union([z.uuid(), z.literal('')]),
  employee: selection,
  mode: z.enum(['site', 'employee']),
  search: z.string().max(512),
  reviewOnly: z.boolean(),
  guards: guardView,
})
export type GridView = z.infer<typeof gridView>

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
) {
  const host = useRef<BroadcastChannel | null>(null)
  const child = useRef<BroadcastChannel | null>(null)
  const receive = useRef(restore)
  const lastSent = useRef('')
  useLayoutEffect(() => { receive.current = restore })
  useLayoutEffect(() => () => {
    host.current?.close()
    host.current = null
  }, [scope])

  // Resuming the original editor retires the pairing. A stale window cannot
  // overwrite a fresh selection, even when it is later reloaded.
  useEffect(() => {
    if (editing) {
      host.current?.close()
      host.current = null
    }
  }, [editing])

  useEffect(() => {
    if (!scope || !incoming || !z.uuid().safeParse(incoming).success) return
    let channel: BroadcastChannel
    try { channel = connect(scope, incoming) } catch { return }
    channel.onmessage = event => {
      if (child.current || event.data?.type !== 'initial') return
      const parsed = gridView.safeParse(event.data.view)
      if (!parsed.success) return
      lastSent.current = JSON.stringify(parsed.data)
      child.current = channel
      receive.current(parsed.data)
    }
    channel.postMessage('ready')
    return () => {
      channel.close()
      child.current = null
      channel.onmessage = null
    }
  }, [scope, incoming])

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
          channel.postMessage({ type: 'initial', view: latest })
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
