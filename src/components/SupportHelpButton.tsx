import { useState } from 'react'
import { LifeBuoy } from 'lucide-react'
import { useScopedRecovery } from '../hooks/useScopedRecovery'
import { newTicketDraft, recoverTicketDraft, ticketDraftKey, type TicketEntry } from '../lib/supportTicketRecovery'
import { SupportTicketForm } from './SupportTicketForm'

export function SupportHelpButton({ entry = 'sidebar' }: { entry?: TicketEntry }) {
  const { scopeKey } = useScopedRecovery()
  return <ScopedHelpButton key={scopeKey} entry={entry} />
}

function ScopedHelpButton({ entry }: { entry: TicketEntry }) {
  const recovery = useScopedRecovery()
  const [active, setActive] = useState(() => recoverTicketDraft(recovery.read(ticketDraftKey), entry))
  const open = () => setActive(newTicketDraft())
  return <>
    {entry === 'workspace'
      ? <button className="primary-action" onClick={open} type="button"><LifeBuoy size={19} />New support ticket</button>
      : <button className="support-help-button" onClick={open} title="Need Help?" type="button"><LifeBuoy aria-hidden="true" size={20} /><span>Need Help?</span></button>}
    {active ? <SupportTicketForm entry={entry} recovered={active} onClose={() => setActive(null)} /> : null}
  </>
}
