import { useQuery } from '@tanstack/react-query'
import { useEffect, useRef, useState } from 'react'
import { getSygTasksWorklist, restoreSygTaskBoard, type SygTaskBoard } from '../../data/sygtasks'
import { ModalDialog } from '../ModalDialog'

interface Props {
  employeeId: string
  manageShared: boolean
  onClose: () => void
  onRestored: (board: SygTaskBoard) => void
}

export function RestoreBoardDialog({ employeeId, manageShared, onClose, onRestored }: Props) {
  const archives = useQuery({
    queryKey: ['sygtasks', 'archives', employeeId],
    queryFn: async () => (await getSygTasksWorklist({ mode: 'my_work', includeArchived: true, pageSize: 5 })).boards,
    gcTime: 0,
    refetchOnMount: 'always',
    retry: false,
  })
  const boards = archives.data?.filter(board => board.archivedAt && Number.isFinite(Date.parse(board.archivedAt)) &&
    board.canManageBoard && (board.scope === 'personal' ? board.ownerEmployeeId === employeeId : manageShared)) ?? []
  const [selected, select] = useState<SygTaskBoard>()
  const [state, setState] = useState<'ready' | 'saving' | 'uncertain'>('ready')
  const submitted = useRef(false)
  const mounted = useRef(false)
  useEffect(() => { mounted.current = true; return () => { mounted.current = false } }, [])
  const busy = state === 'saving'
  const current = selected && boards.find(board => board.id === selected.id && board.archivedAt === selected.archivedAt &&
    board.version === selected.version && board.scope === selected.scope && board.ownerEmployeeId === selected.ownerEmployeeId)

  async function restore() {
    if (submitted.current || !current || archives.isFetching || archives.isError) return
    submitted.current = true
    setState('saving')
    try {
      const restored = await restoreSygTaskBoard(current, employeeId)
      if (mounted.current) onRestored(restored)
    } catch {
      if (mounted.current) setState('uncertain')
    }
  }
  return <ModalDialog className="sygtasks-dialog sygtasks-confirm-dialog" title="Archived boards"
    eyebrow="SygTasks" description="Choose an archived board you manage to return it to active views."
    busy={busy} busyLabel="Restoring board…" dismissible={!busy} onClose={onClose}>
    {state === 'uncertain' ? <p role="alert">Restoration could not be confirmed. Refresh and check active boards before trying again. Do not create a second board.</p>
      : archives.isError ? <p role="alert">Could not verify your access. Close and reopen Archived boards to refresh.</p>
      : archives.isPending ? <p role="status">Checking access…</p>
      : !boards.length ? <p>No archived boards available to restore.</p> : <>
        <label className="sygtasks-field"><span>Archived board</span><span className="sygtasks-field__control">
          <select value={current?.id ?? ''} disabled={busy} onChange={event => select(boards.find(board => board.id === event.target.value))}>
            <option value="">Choose a board</option>
            {boards.map(board => <option key={board.id} value={board.id}>
              {board.name} · {board.scope} · {board.ownerName} · {new Date(board.archivedAt!).toLocaleString()} · {board.id.slice(0, 8)}
            </option>)}
          </select>
        </span></label>
        {selected && !current && <p role="alert">This board changed. Check active boards or choose a current archive.</p>}
        {current && <section className="sygtasks-settings-section">
          <h3>Restore “{current.name}”?</h3>
          <p>Current members regain access to active tasks. Archived tasks stay archived. No new tasks, memberships or notifications are created. Canceled recurring work will not restart.</p>
        </section>}
      </>}
    <div className="sygtasks-dialog__actions">
      <button type="button" className="sygtasks-button sygtasks-button--secondary" disabled={busy} onClick={onClose}>
        {state === 'uncertain' ? 'Refresh workspace' : 'Close'}
      </button>
      {current && !archives.isError && state !== 'uncertain' &&
        <button type="button" className="sygtasks-button sygtasks-button--primary" disabled={busy || archives.isFetching} onClick={() => void restore()}>
          {busy ? 'Restoring…' : 'Confirm restore'}
        </button>}
    </div>
  </ModalDialog>
}
