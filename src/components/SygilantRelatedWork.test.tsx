import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it } from 'vitest'
import { SygilantRelatedWork } from './SygilantRelatedWork'
import { RelatedWorkPermissions } from './relatedWorkPermissions'

const destinations = [
  ['directory', '/my-actions', ['apps.sygshift.access','directory.view']],
  ['directory', '/my-actions', ['apps.sygshift.access','directory.edit_basic']],
  ['coaching', '/my-actions', ['apps.sygshift.access','hr.conversations.view']],
  ['internal', '/my-actions', ['apps.sygshift.access','clients.view','clients.communications.view','sygsphere.comms.use']],
  ['licenses', '/my-actions', ['apps.sygshift.access', 'actions.self.view']],
  ['reviews', '/my-actions', ['apps.sygshift.access', 'licensing.view']],
  ['leave', '/my-actions', ['apps.sygshift.access', 'actions.self.view']],
  ['availability', '/my-actions', ['apps.sygshift.access', 'availability.view']],
  ['availability', '/my-actions', ['apps.sygshift.access', 'availability.manage']],
  ['documents', '/hr/my-tasks', ['actions.self.view']],
  ['actions', '/my-actions', ['actions.self.view']],
  ['cases', '/hr/cases-compliance', ['hr.conversations.view', 'hr.cases.view', 'hr.cases.manage']],
  ['support', '/support', ['apps.sygshift.access']],
  ['tasks', '/my-actions', ['tasks.view']],
  ['tasks', '/my-actions', ['tasks.manage']],
  ['inbox', '/notifications', ['actions.self.view']],
  ['clients', '/clients', ['clients.view']],
  ['clients', '/clients', ['clients.manage']],
  ['siteSetup', '/clients', ['clients.manage', 'sites.manage']],
] as const

describe('related work between SygShift and Sygilant', () => {
  it.each(destinations)('offers only the approved %s destination with no context in URL or referrer', (workflow, path, needed) => {
    const renderLink = (permissions: string[]) => <MemoryRouter initialEntries={['/example?employeeId=private&ticket=private#private']}>
      <RelatedWorkPermissions.Provider value={permissions}>
        <SygilantRelatedWork workflow={workflow} />
      </RelatedWorkPermissions.Provider>
    </MemoryRouter>
    const granted = ['apps.sygilant.access', ...needed]
    const { rerender } = render(renderLink(granted))
    const link = screen.getByRole('link', { name: /new tab/ })
    expect(link).toHaveAttribute('href', `https://sygilant.us${path}`)
    expect(link).toHaveAttribute('referrerpolicy', 'no-referrer')
    expect(link).toHaveAttribute('rel', 'noopener noreferrer')
    expect(link).toHaveAttribute('target', '_blank')
    for (const removed of granted) {
      rerender(renderLink(granted.filter(permission => permission !== removed)))
      expect(screen.queryByRole('link')).not.toBeInTheDocument()
    }
    expect(document.querySelector('form, input')).toBeNull()
  })

  it('does not treat availability management as a directory grant', () => {
    render(<RelatedWorkPermissions.Provider value={['apps.sygilant.access','apps.sygshift.access','availability.manage']}>
      <SygilantRelatedWork workflow="directory" />
    </RelatedWorkPermissions.Provider>)
    expect(screen.queryByRole('link')).toBeNull()
  })

  it('never shows a related-work link outside the verified shell', () => {
    render(<>{destinations.map(([workflow], index) => <SygilantRelatedWork key={index} workflow={workflow} />)}</>)
    expect(screen.queryByRole('link')).not.toBeInTheDocument()
  })
})
