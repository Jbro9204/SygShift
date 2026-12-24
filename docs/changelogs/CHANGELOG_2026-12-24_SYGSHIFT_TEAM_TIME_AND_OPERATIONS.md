# SygShift | Attendance, payroll review and operations | 12/24/2026

## Time and attendance
- Keep personal clock controls on My Time. Shorten the header, separate the tabs and notices, and make unavailable clock actions distinct. Review opens on the current payroll window and identifies the employee filter. Show all removes that filter.
- Daily groups include overnight work that finishes within the selected range. Match only verified assignment history across schedule revisions. Call out ambiguous coverage; never move a punch to make it match. Show employee names, local time zones, active shifts and actual recorded minutes. Preserve the original worker, breaks and edits.
- Record routine policy clock-outs separately from manual decisions, only for new alerts with a verified system event. No historical resolution rewrite. Incomplete and conflicting sequences remain reviewable.
- Reject unchanged saves; show the exact blocker and revision evidence. Conflicts with no paid minutes still prevent a ready label. Preserve payroll totals. Support the Sygilant editor with authenticated employee-scoped reads, locked and versioned writes, independent manager checks, manual-entry permissions, audit history and rollback of the whole correction on failure.

## Scheduling and service
- Require impact review for full and individual publishing after both applications use the reviewed paths. Do not publish a schedule during deployment.
- Keep training accounts out of operational licensing results. Explain time-off status changes, restore MFA setup guidance, improve compact layouts, and show site times with zones.
- Direct home and dashboard addresses work. A different saved account on a cold open requires a verified launch. The shared appearance preference grants no access.
- Separate undelivered, held, suppressed and empty-audience notification jobs. Only eligible failures may be retried. No delivery replay. Correct weather and coverage wording.

## Verification and release order
- The isolated PostgreSQL 17 attendance suite checks 672 overnight assignments across 1,344 shift records, unlinked breaks, supersession and automatic alert history. The correction regression covers independent review, payroll locks, rollback after a second write, split work and ambiguous matches. Use the dedicated training account only in fixtures.
- Desktop/mobile Scheduler and payroll-review browser matrix: 70 passed. Direct account restoration and theme regression suites: 65 passed. Keep these and the clock workflow in the required release path.
- Candidate only. Previous main 6cc89411, Worker 38d53699-6bc6-4df0-9212-25e5679a0d4b. All prior migration sources retained. Apply and verify 20261224214500, 20261224214511 and 20261224214518 before the Sygilant client. Verify the reviewed schedule path before 20261224214522. Apply 20261224215426 before the corresponding Worker. Keep old publish privileges closed after cutoff. Restore compatible clients or use a reviewed forward repair, never roll back employee data.
- Exact-source gates, deployment and live role checks are separate requirements. This source record alone is not evidence of production acceptance. No production test punches, schedule edits or payroll writes are authorized.
