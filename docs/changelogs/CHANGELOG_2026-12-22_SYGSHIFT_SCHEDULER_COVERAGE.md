# SygShift | 2026-12-22 | Scheduling: site coverage & projected hours (TKT-000041)

## Changes

- Add a lowest-hours-first coverage roster for the selected site and Find coverage for shift vacancies. Standard sites (including future sites) use qualified field staff by default. Restricted sites require approved or preferred clearance. Training alone is not clearance. Authorized editors can manage restrictions, blocks and expirations with audit history. Showing all employees does not bypass mandatory restrictions.
- Replace indefinite hour lookups with bounded, retryable checks. Compare current and proposed Sunday–Saturday hours across locations using the applicable draft or published revision (never both copies). Account for edits, overnight work, leave, overlap, armed requirements and overtime. Keep overtime warnings distinct from the manual schedule label and preserve existing exception authorization and notes.
- Add week review before publication, Focus mode, Escape, a dedicated grid tab, and remembered planner and summary preferences. Keep session, urgent alerts, edit protection and access boundaries.
- No scheduled shifts were assigned or published during rollout. No changes to punches, payroll, credentials, roles or existing site clearances.

## Validation & release status

- 110 targeted tests; eight desktop and mobile-layout Chrome tests using synthetic McTester, relief and scheduler fixtures. PostgreSQL 18 isolated checks with real scheduling functions (including overnight, daylight saving, eligibility, conflict, expiration and maintenance). Added the scheduling database regression to the main quality suite.
- Migration 20261222220916_scheduler_site_coverage rehearsed, applied and verified (ledger 560). Three enforcement triggers and two authenticated-only endpoints; zero initial policy and clearance rows. Before/after totals: 667 schedules, 89,184 shifts, 81,134 assignments; latest publication unchanged at 2026-12-22 19:53:31.637012 UTC.
- At packaging, application deployment requires exact-main release verification, the production Worker gate and live checks. Isolated browser results are not a signed-in production test. Record final SHA, Worker and live checks in the Desktop release receipt.
- Rollback point: Worker ec027bc6-5bb6-4962-a224-ad2d961e224b, previous main bdf08ff01cc46aff1bdb083c055cb5e96609fb9e. Restore the previous Worker if necessary. Preserve the migration, audit records and clearance data; correct database issues forward without republishing schedules.
