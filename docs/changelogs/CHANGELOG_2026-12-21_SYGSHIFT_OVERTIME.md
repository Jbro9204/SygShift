# SygShift | Scheduling, timekeeping and payroll | 12/21/2026

## What changed

- Keep the shift and evidence together on the assignment start date. Derive Denver day and Sunday workweek minutes from ordered paid segments and approved corrections; carry consecutive work across midnight, workweeks, meal pauses and adjacent assignments. Non-contiguous sessions are separate. Use the greater daily/consecutive total, then only additional weekly premium minutes. No averaging across weeks.
- Compare proposed coverage against the proper revision and show affected payroll weeks before approval. Forecasts exclude concurrent nonpayable Dispatch duty. Historical approvals and assignments are not rewritten.
- Explain overtime in My Time, Timekeeping, and the payroll workbook. Category columns classify the same worked time, not additional earnings. M is non-OT regular pay hours, N is OT hours, R is total payable hours. Pay rates, eligibility, and payroll-provider settings are not edited. Review partial weeks before locking.
- Require matching row, allocation, category, reason and summary totals. Original allocation keys, legacy whole-week corrections and locked snapshots remain in place. No punch, schedule, account, export content or lock backfill.

## Verification and release boundaries

- Isolated PostgreSQL 18: synthetic payroll, overnight, partial and complete weeks, early/late punch, cross-zone override, MFA, corrections, break, weekly carry, DST, planning, approval and Dispatch. 2,000 employee-weeks / 14,000 intervals in the arithmetic stress test. Separate 1,500-shift, 300-person workbook. 35 hours including 14 continuous = 33 regular plus 2 OT, not 37 hours.
- Four-week read-only comparison, 11/22–12/19: 108 employee-weeks, no changes to paid minutes. One difference of 209 OT minutes in the week of 12/13. This is an audit lead, not proof of the amount issued by payroll. No employee identifiers exported.
- The first full run observed a partially edited shared import. Frozen recheck: 222 targeted timekeeping tests and 52 scheduling tests; 2,763 unit tests passed, one skipped. Verify both desktop/mobile clock projects on each release candidate.
- Rollback point: f128d96567490090ded9895ad53e3237ff8c8896, Worker 1eefb31a-d541-490c-8ab1-198c1ae18a08. Roll back the client if needed. Use a reviewed forward function repair for the database; never restore old payroll over newer activity. No live clock or pay write is part of release testing.
- Production: both forward-only function migrations applied together and verified by version, name, owner and ordered statements. The inventory covers 543 applied migrations. Initial pnpm release:verify passed, including all 42 desktop/mobile clock cases and fresh build. App promotion requires the separate clean-candidate, GitHub and Worker gates; this record does not certify an actual payroll payment or employee sign-in.
