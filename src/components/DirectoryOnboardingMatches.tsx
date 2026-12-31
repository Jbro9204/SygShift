import { useQuery } from '@tanstack/react-query'
import { getAdminUserDirectory } from '../data/adminUsers'

// Keep the ordinary directory (and assignment/availability controls) limited to
// its existing population. Use the authorized account reader, not a new grant,
// and never cache the account details or include training records in results.
async function readOnboarding(actor: string) {
  const directory = await getAdminUserDirectory(true)
  if (directory.currentEmployeeId !== actor) throw new Error('Directory account changed.')
  return directory.users.filter(user => user.status === 'onboarding' && user.isTraining === false)
    .map(({ id, employeeNumber, displayName, username, jobTitle, credentials }) => ({
      id, employeeNumber, displayName, username, jobTitle,
      licenses: credentials.filter(item => item.kind === 'guard_license')
        .map(item => item.credentialNumber?.trim()).filter(Boolean),
    }))
}

export function DirectoryOnboardingMatches({ actor, search }: { actor: string; search: string }) {
  const results = useQuery({
    queryKey: ['admin-user-directory', 'onboarding-search', actor],
    queryFn: () => readOnboarding(actor),
    retry: false,
    gcTime: 0,
  })
  if (results.isPending) return <p role="status">Checking onboarding records…</p>
  if (results.isError) return <p role="alert">Onboarding records could not be verified. Check User Accounts.</p>
  const term = search.trim().toLocaleLowerCase()
  const matches = results.data.filter(user => [
    user.displayName, user.username, user.employeeNumber, user.jobTitle, ...user.licenses,
  ].filter(Boolean).join(' ').toLocaleLowerCase().includes(term))
  return <section className="directory-panel" aria-label="Onboarding matches">
    <h2>Onboarding · {matches.length}</h2>
    <p>Not active for scheduling. Review these records in User Accounts.</p>
    {matches.map(user => <div className="employee-identity" key={user.id}>
      <div>
        <strong>{user.displayName}</strong>
        <span>{user.employeeNumber ?? 'ID pending'} · @{user.username}</span>
        {user.jobTitle && <small>{user.jobTitle}</small>}
        <small>{user.licenses.length ? 'BFN ' + user.licenses.join(', ') : 'No BFN on file'}</small>
      </div>
    </div>)}
  </section>
}
