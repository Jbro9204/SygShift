# SygShift | December 17, 2026 | Schedule display

## Change
Removed source worksheet dates and cell coordinates from schedule cards, assignment details, review lists, events, shift editing, open coverage, search, historical schedule previews and calendar descriptions. Historical previews identify the actual week. The editor restores the original source lines when saving changed instructions. Original assignee, context, qualification, review controls and protected import history remain available.

The filter applies to existing and future sites, based on importer labels rather than property names or date patterns. Real dates, times and instructions remain visible. No database migration, historical rewrite, permissions or payroll change.

## Verification
42 tests passed across seven schedule, source-note, calendar, opportunity and behavior suites, including editing a shift with imported notes. Git diff checks passed. Test data only; no live shift edits.

## Release
Release inventory: preserved all 527 prior applied identities and 659 owning sources. Verified the six subsequently applied Sygilant migrations by name, version, owner, source hash, ordered SQL hash and statement count. The refreshed read-only manifest has 533 applied versions; no schema or ledger write.

Prepared for the protected main release workflow. Record actual promotion and health results separately after deployment. Prior revision: 9fc5055ceb17221fbdcad00555f5e37ae8199e14. Rollback is application-only; no data rollback is needed.
