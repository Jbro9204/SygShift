# SygShift | Timekeeping field review | 12/24/2026

## Outcome and causes
The review identified employee-local hours entered as site time, mixed personal and payroll scopes, limited correction history and an expensive assignment overlap check. The employee-only publish scenario is covered with existing test punches. Its original production timeout is not attributed to a particular lock or query without a trace.

## Changes
- Schedule: bound the overlap scan without removing the half-open check, preserve the published and draft assignment comparison, and show before/after windows. Count weekly coverage under the same rules for both versions.
- Employee privacy: project safe opening summaries; restrict private notices by source ownership before computing pages and counts. Keep protected details out of personal previews and reconnect messages.
- Time: preserve employee and site time bases for missing work, require explicit overnight intent, expose personal worked hours including isolated training activity, and retain request references and decisions.
- Management: inspect event history, confirm disclosed warnings only, void a manual pair atomically with a reason under verified editing authority, reject stale or locked edits and keep original events. Clarify break, resume, loading, date, search, mobile and navigation states.

## Security and data
Seven forward-only changes 20261225000000 through 20261225020100 precede the matching personal notification change. No schedule publication, repair of historical time, test-pair cleanup, payroll action, permission grant to a person or historical migration edit is part of this release.

## Verification
Synthetic approval across Central and Mountain time, manual pair, stale edit, history, payroll lock and feed isolation checks passed in rollback-only databases. The McTester scheduler matrix passed on desktop and mobile, including the narrow phone and active-punch cases. Native, browser and unit suites remain mandatory. Validate the exact revision in the complete release gate before promotion.

## Release status and limitations
Candidate only. Verify database ownership, deployment, readiness, signed-in workflows and unchanged protected data separately. A field approval is not inferred from fixture results. Historical D9 and the unpublished draft are preserved.
