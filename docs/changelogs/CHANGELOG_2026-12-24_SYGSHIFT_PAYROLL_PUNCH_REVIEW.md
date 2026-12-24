# SygShift | Payroll punch review | 12/24/2026

## TKT-000042 — keep punch conflicts visible through payroll review

- Compare effective punches across schedule revisions, including cross-midnight, corrected, manual and automatic events. Do not substitute matching timestamps for the actual punch identities. Flag duplicate openings or departures, overlaps and invalid break order. Keep relevant zero-minute evidence. Preserve unrelated valid shifts and adjacent handoffs.
- Keep punch conflicts separate from attendance notifications. Closing an alert does not clear a payroll blocker. The shared server review checks the selected account scope and the official export rechecks under lock before creating a batch. Training accounts stay outside official payroll.
- In Payroll → Review Queue, choose Fix blocker. Compare the flagged punches by workday, source and correction status. Verify the actual times before correcting the specific entry. Reviewers cannot dismiss a conflict to authorize an export. No access grants changed.

## Verification

- Mandatory isolated PostgreSQL 17 regression: replay a voided departure, an early corrected start, a moved departure and two simultaneous departures across revisions 3, 14 and 17. Check both training and official control accounts, a Monday-only window, rejected locks, verified synthetic correction, overlapping positive-minute shifts and a valid touching shift. All writes roll back.
- Mandatory desktop and mobile scheduler suite: open from either affected workday, show five related events only, target the corrected start, cancel and confirm the export remains blocked. Focused timekeeping checks and the companion timekeeping API suite also passed.
- No real hours, schedule edits, exports, alert actions or ticket changes. The employee's original evidence still needs human verification. A scheduled shift is not proof of hours worked.
- The first hosted run timed out during a synthetic export in the legacy boundary-minute query. The isolated PostgreSQL fixture now explicitly matches production's JIT-off setting for this transaction. It asserts the same 30-second statement budget. No release check, export assertion or process timeout was removed or extended.
- Supplementary isolated replay: the complete 12/13–12/26 pay period remained blocked and the later 12/22–12/26 slice stayed clear. A mixed 2,000-shift exercise blocked exactly 800 affected shifts and left 1,200 untouched, with no cross-employee evidence.

## Release

- Candidate based on debd151a. Require exact-revision local and hosted verification and a rollback-only rehearsal before activating the single forward migration 20261224153738. It changes functions and migration metadata, not operational rows. Do not apply the whole migration directory.
- Verify the production entry bundle, Worker readiness and protected workflow separately. The deployment receipt records live status. Previous Worker: 185cb1c0-615e-4936-af9e-2f66707723e1. Retain history and correct forward.
