import { Link } from 'react-router-dom'


export function PeopleHandoff() {
  return <section className="page page--people-handoff">
    <header className="page-intro">
      <p className="eyebrow">SygShift</p>
      <h1>People &amp; HR has moved to Sygilant</h1>
      <p className="page-summary">Continue there for employee records, forms and HR requests. Verify your identity in Sygilant if asked.</p>
      <a className="primary-action" href="https://sygilant.us/hr">Open People &amp; HR</a>
      <Link className="secondary-button" to="/">Back to SygShift</Link>
    </header>
  </section>
}
