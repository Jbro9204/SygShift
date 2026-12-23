# SygShift | Selected leave dates and staffing notices | 12/23/2026

## Workflow

- Request history remains readable when cancellation details are absent. Ineligible requests do not offer release controls.
- Scheduler → Employee schedule → choose an employee → Manage time off, or open the approved request in Time Off. For eligible unpaid leave, release a single future day or a continuous range in the request's time zone. Review both the dates being released and those remaining approved, enter a reason, and confirm. No shifts are created or published. Review availability and coverage separately.
- Cancel approved time off releases all remaining dates when none have been used. If the first day was released earlier, cancel the last future day this way even after the original start. End leave now is only for someone returning immediately. When leave has already been used and today is a gap, release selected future dates instead.
- Scheduler → Employee schedule → Set unavailable until. Authorized staff can add, change or clear a temporary notice. The notice expires automatically. Staffing views show the end time without the private reason, and warn on affected coverage and shift selections. Notices do not block assignment or change leave, punches, pay or payroll.

- Interrupted saves time out after 15 seconds. Review current dates before retrying; a lost response is not proof of a failed save. Staff access, maintenance locks, separate payroll protections and overnight windows were verified in disposable data. Sixty unit tests and 16 desktop/mobile scheduler checks passed.

## Data and controls

Migration 20261223194813_scheduler_leave_dates_and_advisories adds private release records and temporary staffing notices. Original approvals are preserved. Effective dates account for splits and returns when checking overlap, copying shifts, calculating eligibility and displaying history. Release requires permission, recent verification, a reason, the exact employee, request and expected revision. Rechecks prevent self-review, stale edits and changes involving protected HR or payroll records. Staffing notices use their own permission and revision checks.

## Verification and release

- Passed: application type check, focused lint, 76 unit/component tests and 14 desktop/mobile Scheduler checks using isolated test identities. The isolated PostgreSQL 17 regression covered a four-day approval, releasing the last date for an 8 p.m.–4 a.m. overnight shift, split ranges, cancellation of a final unused day, stale updates, payroll protection, effective history, coverage eligibility and notice expiry. Fixture data rolled back. No real records changed.
- Coverage checks actual remaining leave and refreshes staffing notices even when initially empty. Employees with only an advisory still count toward eligibility and overtime totals but are not recommended. Adjusted leave history uses the last retained instant in the saved leave zone.
- Deploy the forward migration before enabling the new UI. Confirm migration and release gates separately. If an issue appears, suspend affected writes, retain original requests and audit receipts, and correct readers with a forward migration. After releases are recorded, do not revert to readers that ignore released dates.
