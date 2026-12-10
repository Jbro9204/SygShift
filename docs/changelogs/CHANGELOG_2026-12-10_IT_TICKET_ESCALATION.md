# December 10, 2026 — IT ticket escalation

- Added three opt-in, MFA-gated permissions for routing IT tickets: Tech 1, Tech 2, and Senior. Existing IT ticket management and scope are still required. No employee or role is assigned any of the three.
- Added scoped capabilities, a tier inbox, and guarded escalation and claim on the same ticket. Tech 1 uses an eligible Tech 2 or falls back to Senior; Tech 2 uses an eligible Senior. If nobody is eligible, nothing moves. Senior is the final tier.
- Kept escalation reasons internal and retained private audit and replay records. Escalation notification is in-app only. The migration does not update existing tickets or alter logins, schedules, punches, payroll, or reports.
- Added native PostgreSQL checks to the ticket gate. QA uses disposable data, not production ticket mutations or permission grants.

## Release verification

- Verified source `ef2b28162b5a45e6601c7440dc04ac6f37765e9e` passed [the hosted release](https://github.com/Jbro9204/SygShift/actions/runs/48614612460). Native ticket coverage included the 24 new escalation checks and 112 previous checks. The full local release gate included 42 browser clock workflow cases.
- Applied only migration `20261210180616` after the verified Sygilant build was live. All 12 read-only production postflight checks passed; the [observed 502-entry ledger](../reliability/migration-ownership-2026-12-10-it-ticket-escalation-active-v2.json) retained all 501 predecessor entries. No SygShift Worker deployment or operational records were changed.
