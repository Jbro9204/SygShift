# SygShift | 2026-12-22 | Scheduler counts and grid pop-out (TKT-000041 follow-up)

## Changes

- Multi-day Add shift now lists and counts only dates in the existing save and hours preview. Already-assigned dates appear separately. When no new dates remain, Save is disabled.
- Pop out grid carries week, view mode, selected site, opening, employee, searches, review filter, roster filters, show-all choice and list size. Changes return to the original tab; refresh of the pop-out can restore its view while the original tab remains open.
- A temporary channel pairs same-account, same-access tabs. No employee or site criteria in the address. No transfer of edits or overrides. Existing editor protection and authorization remain in force. Separate windows without a connected peer cannot recover its in-memory filters.

## Validation and release

- Passed 36 focused tests, including scope changes and stale messages, and 14 desktop/mobile Scheduler browser tests with synthetic McTester and Site T. Included five selected dates with one overlap (four creations), all skipped, overtime, both schedule modes, child refresh, return navigation and exclusive editing.
- Application-only. No database migration, no schedule writes, no publication, no permission, punch or payroll changes. Production baseline: 667 schedules, 89,184 shifts, 81,134 assignments.
- At packaging, exact-main verification, deployment and live read-only confirmation are pending. Record final results in the Desktop release receipt. Do not save or publish to test.
- Rollback point: production Worker 2141143e-5355-40ea-a67c-0ceb3cabc170 (main f751a41326422cda437e22635847330e49a3aafa). No data rollback required.
