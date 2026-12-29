import { useContext } from 'react'
import { sygilantPlatformAccessPermission } from '../app/accessPolicy'
import { RelatedWorkPermissions } from './relatedWorkPermissions'
import './SygilantRelatedWork.css'

const myActions = 'https://sygilant.us/my-actions'
const workRecords = ['apps.sygshift.access', 'actions.self.view']
type Destination = { href: string; label: string; hint?: string; all?: string[]; any?: string[] }
const destinations = {
  licenses: { href: myActions, label: 'Sygilant My Actions', hint: 'Choose My licenses to view your records.', all: workRecords },
  reviews: { href: myActions, label: 'Sygilant My Actions', hint: 'Choose Licensing reviews to view the queue.', all: ['apps.sygshift.access', 'licensing.view'] },
  leave: { href: myActions, label: 'Sygilant My Actions', hint: 'Choose Planned time off to view requests.', all: workRecords },
  availability: { href: myActions, label: 'Sygilant My Actions', hint: 'Choose My availability to view preferences.', all: ['apps.sygshift.access'], any: ['availability.view', 'availability.manage'] },
  documents: { href: 'https://sygilant.us/hr/my-tasks', label: 'My HR tasks in Sygilant', all: ['actions.self.view'] },
  actions: { href: myActions, label: 'My Actions in Sygilant', all: ['actions.self.view'] },
  cases: { href: 'https://sygilant.us/hr/cases-compliance', label: 'Open formal HR workflow', all: ['hr.conversations.view', 'hr.cases.view', 'hr.cases.manage'] },
  support: { href: 'https://sygilant.us/support', label: 'Requests Center in Sygilant', all: ['apps.sygshift.access'] },
  tasks: { href: myActions, label: 'My Actions in Sygilant', hint: 'Choose SygTasks boards. Edit and manage tasks here.', any: ['tasks.view', 'tasks.manage'] },
  directory: { href: myActions, label: 'Sygilant staff directory', hint: 'Choose Staff directory in My Actions.', all: ['apps.sygshift.access'], any: ['directory.view', 'directory.edit_basic'] },
  coaching: { href: myActions, label: 'Conversation history in Sygilant', hint: 'Choose Employee conversations. No notes are transferred.', all: ['apps.sygshift.access','hr.conversations.view'] },
  internal: { href: myActions, label: 'Internal discussions in Sygilant', hint: 'Choose Internal client discussions. Not client messages.', all: ['apps.sygshift.access','clients.view','clients.communications.view','sygsphere.comms.use'] },
  inbox: { href: 'https://sygilant.us/notifications', label: 'My Sygilant inbox', all: ['actions.self.view'] },
  clients: { href: 'https://sygilant.us/clients', label: 'Clients in Sygilant', any: ['clients.view', 'clients.manage'] },
  siteSetup: {
    href: 'https://sygilant.us/clients',
    label: 'Client locations in Sygilant',
    hint: 'Select the client, then Locations to set up a site and its posts. Schedule shifts here in SygShift.',
    all: ['clients.manage', 'sites.manage'],
  },
} satisfies Record<string, Destination>

export function SygilantRelatedWork({ workflow }: { workflow: keyof typeof destinations }) {
  const permissions = useContext(RelatedWorkPermissions)
  const target: Destination = destinations[workflow]
  if (!permissions.includes(sygilantPlatformAccessPermission)
    || target.all?.some(permission => !permissions.includes(permission))
    || (target.any && !target.any.some(permission => permissions.includes(permission)))) return null
  // A fresh, fixed destination preserves unsaved local work. The destination still checks access.
  return <span className="sygilant-related-work">
    <a href={target.href} target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer"
      aria-label={`${target.label} (new tab)`}>{target.label} ↗</a>
    {target.hint ? ` · ${target.hint}` : null}
  </span>
}
