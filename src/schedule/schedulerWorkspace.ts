import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useIsMutating, useQueryClient } from '@tanstack/react-query'
import type { ReturnToHost } from './schedulerView'

type Panel = 'planner' | 'summary'
type EditorState = 'checking' | 'editing' | 'busy' | 'paused' | 'unavailable' | 'failed'

function readLayout(owner: string | null) {
  const layout = { owner, planner: true, summary: true }
  if (!owner) return layout
  try {
    const saved = JSON.parse(localStorage.getItem(`sygshift:scheduler-layout:${owner}`) ?? '{}')
    layout.planner = saved?.planner !== false
    layout.summary = saved?.summary !== false
  } catch { /* Storage is optional; keep both sections available. */ }
  return layout
}

function dialogOpen() {
  return Boolean(document.querySelector('dialog[open], [aria-modal="true"]'))
}

function editingClearance() {
  return Boolean(document.querySelector('.page--scheduler .roster-settings__body'))
}

// Only one of a user's Scheduler windows may edit. This is coordination, not
// authorization: both windows use the same route, protected reads and write RPCs.
function useSchedulerEditor(owner: string | null, detached: boolean) {
  const client = useQueryClient()
  const [attempt, setAttempt] = useState(0)
  const [paused, setPaused] = useState<string | null>(null)
  const [handoffWarning, setHandoffWarning] = useState<string | null>(null)
  const [lease, setLease] = useState<{ owner: string, attempt: number, state: EditorState } | null>(null)
  const locks = typeof navigator === 'undefined' ? undefined : navigator.locks
  const suspended = Boolean(owner && paused === owner)
  const state: EditorState = !owner ? 'unavailable'
    : !locks ? detached ? 'unavailable' : 'editing'
    : suspended ? 'paused'
    : lease?.owner === owner && lease.attempt === attempt ? lease.state : 'checking'

  useEffect(() => {
    if (!owner || !locks || suspended) return
    let disposed = false
    let release: (() => void) | undefined
    const report = (next: EditorState) => {
      if (!disposed) setLease({ owner, attempt, state: next })
    }
    report('checking')
    void locks.request(`sygshift:scheduler-editor:${owner}`, { ifAvailable: true }, async (lock) => {
      if (disposed) return
      if (!lock) {
        report('busy')
        return
      }
      // Recheck current data under the lock, including after a window handoff.
      const filter = { queryKey: ['weekly-schedule'], type: 'active' as const }
      await client.refetchQueries(filter, { cancelRefetch: true, throwOnError: true })
      if (disposed) return
      if (client.getQueryCache().findAll(filter).some((query) => query.state.fetchStatus === 'paused')) {
        report('failed')
        return
      }
      report('editing')
      await new Promise<void>((resolve) => { release = resolve })
    }).catch(() => report('failed'))
    return () => {
      disposed = true
      release?.()
    }
  }, [attempt, client, locks, owner, suspended])

  useEffect(() => {
    if (!owner || typeof BroadcastChannel === 'undefined') return
    let channel: BroadcastChannel
    try {
      channel = new BroadcastChannel(`sygshift:scheduler:${owner}`)
    } catch { return } // The existing realtime subscription is still active.
    // Send only an invalidation, never a schedule, identity or session.
    const unsubscribe = state === 'editing'
      ? client.getQueryCache().subscribe((event) => {
        if (event.type === 'updated' && event.action.type === 'success'
          && event.query.queryKey[0] === 'weekly-schedule' && event.query.queryKey[2] === 'scheduler') {
          channel.postMessage('refresh')
        }
      })
      : undefined
    channel.onmessage = (event) => {
      if (event.data === 'refresh' && state !== 'editing') {
        void client.invalidateQueries({ queryKey: ['weekly-schedule'] })
      }
    }
    return () => {
      unsubscribe?.()
      channel.close()
    }
  }, [client, owner, state])

  return {
    state,
    handoffWarning,
    setHandoffWarning,
    resume() {
      setPaused(null)
      setAttempt((previous) => previous + 1)
    },
    popOut(week: string, beginHandoff: () => string | undefined) {
      if (dialogOpen() || client.isMutating()) return
      if (editingClearance()) {
        setHandoffWarning('Finish and close site settings before popping out the grid. Your changes are still here.')
        return
      }
      setHandoffWarning(null)
      if (locks && state === 'editing') setPaused(owner)
      const query = new URLSearchParams({ week, grid: '1' })
      const viewId = beginHandoff()
      if (viewId) query.set('view', viewId)
      window.open(`/scheduler?${query}`, '_blank', 'noopener,noreferrer,popup,width=1440,height=950')
    },
  }
}

export function useSchedulerWorkspace(owner: string | null, mayEdit: boolean, detached: boolean, exitDetached: () => void) {
  const stored = useMemo(() => readLayout(owner), [owner])
  const [layout, setLayout] = useState(stored)
  const visible = layout.owner === owner ? layout : stored
  const [focus, setFocus] = useState<{ owner: string, value: boolean } | null>(null)
  const focused = Boolean(owner && (focus?.owner === owner ? focus.value : detached))
  const pending = useIsMutating() > 0
  const editor = useSchedulerEditor(mayEdit ? owner : null, detached)
  const focusButton = useRef<HTMLButtonElement>(null)
  const returnToHost = useRef<ReturnToHost | null>(null)
  const client = useQueryClient()
  const priorFocus = useRef(focused)
  const { setHandoffWarning } = editor

  const toggleFocus = useCallback(() => {
    if (!owner || dialogOpen()) return
    if (focused && detached) {
      if (pending || editingClearance()) {
        setHandoffWarning('Finish your changes and close site settings before returning to the scheduler.')
        return
      }
      const finish = (closeChild?: () => void) => {
        if (dialogOpen() || client.isMutating() || editingClearance()) return
        closeChild?.()
        if (window.closed) return
        // A detached tab without Web Locks must never become a second editor.
        if (navigator.locks) exitDetached()
        setFocus({ owner, value: false })
      }
      if (returnToHost.current) returnToHost.current(finish)
      else finish()
      return
    }
    setFocus({ owner, value: !focused })
  }, [client, detached, exitDetached, focused, owner, pending, setHandoffWarning])

  useLayoutEffect(() => {
    if (priorFocus.current === focused) return
    priorFocus.current = focused
    if (!owner) return
    // The sticky header, intro and planner change height together. Don't let
    // scroll anchoring pin the old grid row above the restored header.
    const root = document.scrollingElement
    if (root) root.scrollTop = 0
    focusButton.current?.focus({ preventScroll: true })
  }, [focused, owner])

  useEffect(() => {
    if (!owner) return
    function onEscape(event: KeyboardEvent) {
      if (!owner || !focused || event.key !== 'Escape' || event.defaultPrevented || event.repeat || dialogOpen()) return
      toggleFocus()
    }
    function protectChanges(event: BeforeUnloadEvent) {
      if (!pending && !editingClearance() && !document.querySelector('.page--scheduler dialog[open]')) return
      event.preventDefault()
      event.returnValue = true
    }
    window.addEventListener('keydown', onEscape)
    window.addEventListener('beforeunload', protectChanges)
    return () => {
      window.removeEventListener('keydown', onEscape)
      window.removeEventListener('beforeunload', protectChanges)
    }
  }, [focused, owner, pending, toggleFocus])

  return {
    editor,
    pending,
    focused,
    planner: !focused && visible.planner,
    summary: !focused && visible.summary,
    toggleFocus,
    focusButton,
    returnToHost,
    togglePanel(panel: Panel) {
      if (!owner) return
      const next = { ...visible, [panel]: !visible[panel] }
      setLayout(next)
      try {
        localStorage.setItem(`sygshift:scheduler-layout:${owner}`, JSON.stringify({
          planner: next.planner, summary: next.summary,
        }))
      } catch { /* This tab can still use the selected layout. */ }
    },
  }
}
