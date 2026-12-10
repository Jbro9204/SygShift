# December 10, 2026 — IT ticket escalation

- Added three opt-in, MFA-gated permissions for routing IT tickets: Tech 1, Tech 2, and Senior. Existing IT ticket management and scope are still required. No employee or role is assigned any of the three.
- Added scoped capabilities, a tier inbox, and guarded escalation and claim on the same ticket. Tech 1 uses an eligible Tech 2 or falls back to Senior; Tech 2 uses an eligible Senior. If nobody is eligible, nothing moves. Senior is the final tier.
- Kept escalation reasons internal and retained private audit and replay records. Escalation notification is in-app only. The migration does not update existing tickets or alter logins, schedules, punches, payroll, or reports.
- Added native PostgreSQL checks to the ticket gate. QA uses disposable data, not production ticket mutations or permission grants.
