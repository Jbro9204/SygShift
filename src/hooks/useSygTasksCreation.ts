import { useState } from 'react'
import { z } from 'zod'
import { sygTaskPriorities, sygTaskRecurrenceFrequencies, sygTaskRecurrenceTimeZones, sygTaskStatuses, type SygTasksWorkspace } from '../data/sygtasks'
import { useScopedRecovery } from './useScopedRecovery'

const audience = { employeeId: z.uuid(), boardId: z.uuid().nullable() }
const boardDraft = z.strictObject({
  ...audience,
  kind: z.literal('board'),
  name: z.string().max(120),
  scope: z.enum(['personal', 'team', 'company']),
})
const taskDraft = z.strictObject({
  ...audience,
  kind: z.literal('task'),
  title: z.string().max(240),
  status: z.enum(sygTaskStatuses),
  priority: z.enum(sygTaskPriorities),
  dueAt: z.union([z.literal(''), z.iso.datetime({ local: true, precision: -1 }).refine((value) => value.length === 16)]),
  repeat: z.strictObject({
    frequency: z.enum(sygTaskRecurrenceFrequencies),
    intervalCount: z.string().regex(/^(?:[1-9]|1[0-2])?$/),
    timeZone: z.enum(sygTaskRecurrenceTimeZones),
    endRule: z.enum(['never', 'date', 'count']),
    endsOn: z.union([z.literal(''), z.iso.date()]),
    maxOccurrences: z.string().regex(/^(?:[1-9]\d?|[1-4]\d\d|500)?$/),
  }).nullable(),
})
const creationDraft = z.discriminatedUnion('kind', [boardDraft, taskDraft])
export type TaskDraft = z.infer<typeof taskDraft>
export type BoardDraft = z.infer<typeof boardDraft>
type Kind = 'task' | 'board'
type Editor = { scope: string; kind: Kind | null; restored?: TaskDraft | BoardDraft }

// Creation forms only: descriptions, assignees, reminders, email selections,
// existing tasks, notes and files never enter the tab recovery store.
function readFields(kind: Kind, data: FormData) {
  if (kind === 'board') return { kind, name: data.get('name'), scope: data.get('scope') }
  const repeats = data.has('repeats')
  const status = String(data.get('status'))
  const endRule = data.get('endRule') ?? 'never'
  return {
    kind, title: data.get('title'), priority: data.get('priority'), dueAt: data.get('dueAt'),
    status: repeats && !['backlog', 'ready', 'in_progress'].includes(status) ? 'backlog' : status,
    repeat: repeats ? {
      frequency: data.get('frequency') ?? 'weekly', timeZone: data.get('timeZone') ?? 'America/Denver',
      intervalCount: data.get('intervalCount') ?? '1', endRule,
      endsOn: endRule === 'date' ? data.get('endsOn') ?? '' : '',
      maxOccurrences: endRule === 'count' ? data.get('maxOccurrences') ?? '10' : '',
    } : null,
  }
}

export function useSygTasksCreation(workspace: SygTasksWorkspace | undefined, boardId: string | null, taskId: string | null) {
  const recovery = useScopedRecovery()
  const employeeId = workspace?.employeeId
  const board = workspace?.selectedBoard
  const active = Boolean(employeeId && !taskId && (!boardId || boardId === board?.id))
  const allowShared = workspace?.permissions.manageShared === true
  const allowTask = Boolean(active && boardId && board?.canCreateTask && !board.archivedAt)
  const key = `tasks:create:${employeeId}:${boardId ?? 'home'}`
  const scope = JSON.stringify([recovery.scopeKey, key, active, allowShared, allowTask, taskId])

  function initial(): Editor {
    const empty = { scope, kind: null }
    if (!active) return empty
    const result = creationDraft.safeParse(recovery.read(key))
    if (!result.success) return empty
    const saved = result.data
    if (saved.employeeId !== employeeId || saved.boardId !== boardId) return empty
    if (saved.kind === 'task' ? !allowTask : saved.scope !== 'personal' && !allowShared) return empty
    return { scope, kind: saved.kind, restored: saved }
  }
  const [editor, setEditor] = useState(initial)
  if (editor.scope !== scope) setEditor(initial())

  function save(data: FormData) {
    if (!active || !editor.kind || editor.scope !== scope) return
    const draft = creationDraft.safeParse({ employeeId, boardId, ...readFields(editor.kind, data) })
    if (draft.success) recovery.write(key, draft.data)
    else recovery.remove(key)
  }
  function finish() {
    setEditor((current) => current === editor ? { scope, kind: null } : current)
  }
  return {
    scope,
    kind: editor.scope === scope ? editor.kind : null,
    restored: editor.restored,
    open: (kind: Kind) => setEditor({ scope, kind }),
    save,
    discard: () => recovery.remove(key),
    finish,
  }
}
