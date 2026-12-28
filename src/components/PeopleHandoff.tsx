import { Link, useLocation } from 'react-router-dom'
import { peopleHandoffTargets } from '../lib/peopleHandoff'

export function PeopleHandoff({ permissions = [] }: { permissions?: string[] }) {
  const { pathname } = useLocation()
  const targets = peopleHandoffTargets(pathname, permissions)
  const title = targets.length && pathname !== '/hr/reporting'
    ? `${targets.map(target => target.label).join(' & ')} in Sygilant`
    : `${targets[0]?.label ?? 'People & HR'} has moved to Sygilant`
  const guidance = pathname === '/hr/automation' || pathname === '/hr/payroll-integration'
    ? 'This administration page has no direct replacement. Contact your system administrator for help.'
    : targets.length && pathname.startsWith('/hr/people/')
      ? 'Find the employee again in Employee files. No employee identifier is sent with this link.'
      : targets.length && pathname === '/hr/cases-compliance'
        ? 'Choose the employee again in Sygilant. No case is created and no conversation notes are transferred.'
        : targets.length
          ? 'Choose the workspace below. Sygilant checks your access before showing any records.'
          : 'Continue there for employee records, forms and HR requests.'
  return <section className="page page--people-handoff">
    <header className="page-intro">
      <p className="eyebrow">SygShift</p>
      <h1>{title}</h1>
      <p className="page-summary">{guidance} Verify your identity in Sygilant if asked.</p>
      {targets.map(target => <a key={target.href} className="primary-action" href={target.href} referrerPolicy="no-referrer">Open {target.label}</a>)}
      <a className={targets.length ? 'secondary-button' : 'primary-action'} href="https://sygilant.us/hr" referrerPolicy="no-referrer">Open People &amp; HR</a>
      <Link className="secondary-button" to="/">Back to SygShift</Link>
    </header>
  </section>
}
