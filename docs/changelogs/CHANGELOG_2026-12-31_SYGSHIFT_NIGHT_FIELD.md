# 12/31/2026 | SygShift Field First and Night checkpoint recovery

## Changes

- Save assigned officers' checkpoint observations and flag timing, evidence, continuity and sequence exceptions for authorized review. Submission does not imply obligation credit. A submitted observation missing required evidence or flagged for review does not satisfy the obligation. Guard, training, supervisor and management access remain distinct.
- Recover editable checkpoint notes across brief same-account interruptions, scoped to the exact visit and revision. Keep file bytes and coordinates out of draft recovery. Preserve explicit save intent. Recheck the prior transfer before retry and refuse unverifiable or mismatched uploads without overwriting an existing object.
- Serialize competing checkpoint requests. An exact replay returns the original hit, while another actor, different payload or closed obligation cannot create a duplicate. No changes to scheduling, timekeeping or payroll.
- Pin both changed report-evidence functions through the exact Sygilant migration and ordered ledger statements. The only permitted replacement of a private function is the reviewed evidence trigger with unchanged permission and configuration metadata.

## Verification and release

- The first release stopped before upload on an intermittent supplied-bytes PDF test. Reproduced the test observing render start before the canvas became visible. Both preview tests now wait for the visible page and require exactly one render and buffer copy. All four viewer cases passed in each of 20 uncached repetitions. This changes verification only, not the viewer or database.

- Tests cover two-session retries against isolated PostgreSQL, missing proof, assignment and permission boundaries, supervisor scope, Worker storage replay, app lifecycle, automatic note recovery and the desktop/mobile Guard browser fixture. Local verification passed 3,744 unit tests, 92 Scheduler browser cases and 130 Guard/time-clock browser cases. One optional HR document corpus test was skipped. The dedicated database and retry-safety suite passed 25 tests. These checks do not replace iPhone and Android field acceptance.
- The rollback rehearsal projected 675 entries from 667 in the requested order: Field First (020000-023000), the guarded coverage lookup (031000), then Night (032000-034000), all dated 20261231. SygShift owns 022000, 023000 and 034000. Do not repeat the one-time coverage change.
- Verified live database install: the eight changes committed together in the reviewed order. Follow-up reads matched the rehearsed database structure, all 675 migration entries and 807 owning sources. [Reviewed release baseline](../reliability/migration-ownership-2026-12-31-elliot-675.json).
- Candidate record, not proof of promotion. Verify the exact migration ledger, full local and hosted gates, new Worker identity, health, readiness and scheduled pipeline success. Roll back applications through verified releases, never by deleting records or altering the migration ledger.
