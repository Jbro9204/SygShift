# SygShift | Payroll Review Queue | 12/24/2026

## What changed
- The Review Queue separates shifts in progress, individual timecard blockers, pending requests, and pay-period reconciliation failures. The same checks inform Payroll Overview, Time & Attendance, and the official export hold.
- Open shifts show the employee, post, clock-in, scheduled end and the review time in the shift time zone. After clock-out use Refresh review. The existing review deadline is the later of 14 hours from clock-in or 2 hours after the scheduled end. Actual conflicts, mixed classifications, overdue and incomplete punches still need review.
- For specific records, time managers can select Fix blocker or Review request and use the existing audited workflow. Verify actual hours before any adjustment. View-only users cannot edit. An unexplained period-level mismatch shows the affected totals, counts or failed checks and a link to Employee Payroll, not a request to enter extra time.
- In-progress shifts alone are not a totals mismatch. They still hold the official export. Retain server verification, schedule-revision conflict checks, separate assignment overrides, MFA, audit and locked-batch protections. No access, calculation, policy, schedule or punch changes. No migration.

## Verification and deployment
- Isolated McTester: desktop and mobile open → refresh after clock-out, actual minute mismatch alongside open work, deadline, manager and viewer access, duplicate punches across revisions. 14/14 focused browser checks passed twice. Focused payroll, dashboard, evidence and component checks passed, including seven simultaneous users, one minute off and incomplete verification. The browser checks and unit regressions run in the existing mandatory release suites.
- Release candidate based on 831e040. Require the detached exact-source gate, the corresponding hosted push workflow and the production deployment gate with a fresh reviewed database baseline. Confirm health, readiness, exact production entry asset and authenticated review separately. Release outcome belongs in the dated deployment receipt; this source entry does not assert live acceptance.
- Prior Worker: 2c235a3a-15bb-4ea0-b842-9ca825992b47. No live corrections or payroll lock are part of acceptance. The queue validates punch integrity, not whether recorded hours reflect hours worked.
