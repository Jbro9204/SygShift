# SygShift | Timecard corrections and reconciliation | 12/23/2026

## TKT-000042 · Time & Attendance

Timekeeping → Exceptions or Daily review → open the employee's workday. Review the existing sequence and the before/after timeline, check the Mountain date and AM/PM, then correct an existing entry rather than adding another. A location label is not a change of workday ownership. Move a single punch only to a verified scheduled assignment. Restore creates one audited replacement; the original remains void. A manual pair stays together in its own editor. For reassignment of a manual pair, stop for payroll reconciliation instead of moving just the label.

- Workday, assignment and employee survive review navigation. Reload changed decisions, close the correction dialog on a confirmed save, recount distinct blockers, and separate full-shift segments from in-range totals.
- The server checks current permissions, MFA, expected values, superseded requests, adjacent and overlapping sessions, edited shifts, automatic closes, locks and equivalent revisions. A verified start can resolve its matching missing-start exception. A clock-out review is separate. Genuine gaps, unresolved sequences and unverified hours remain for review.
- Full and indexed event readers preserve pre-12/20/2026 links and consecutive same-post coverage. A missing clock-out cannot capture the next assignment. Show an incomplete row's own evidence instead of substituting time from a similarly labeled shift. Payroll export and authorized timecard repairs are serialized.
- No backfill of employee time, reapproval, schedule changes or payroll batch creation. No access grants to staff. A schedule is not proof of time worked.

## Verification and recovery

- Native rollback-only PostgreSQL checks now run in the mandatory check chain. Synthetic tests cover revised overnight assignments, duplicate and conflict prevention, lifecycle, alert reconciliation, payroll locks, restored punches, re-linking and permission failures. Component tests cover mobile-friendly previews, save state, exceptions, scope and payroll handoff.
- Database 20261223174114 and 20261223174140 applied in one transaction after a rollback-only rehearsal. All 573 ledger entries checked against SygShift and Sygilant sources. Confirmed the affected account's punch timestamps and void history are unchanged. Reviewed assignment link corrected; conflicting employee time remains a human review item.
- Local checks: application tests passing (2,934, one skipped at initial run); 40 desktop/mobile scheduler checks, isolated database and clock-in/out tests. One local browser navigation failed with ERR_NO_BUFFER_SPACE; full unmodified clock matrix rerun passed 90/90, followed by a production build. Detached exact-main, hosted quality gates and live acceptance are required separately. See Desktop release receipt for final rollout status.
- Recovery: previous Worker 973a430e-52eb-41fc-9b51-e3c3b5eab164 (source 1e4ae322957d2a467d70e11d93420f6622f141ae) is API-compatible. If a database regression occurs stop repairs and reconcile with an audited forward patch. Never undo real time, erase corrections or remove ledger entries.
