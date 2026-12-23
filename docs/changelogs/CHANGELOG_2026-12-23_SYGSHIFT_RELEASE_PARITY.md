# SygShift | Release safeguards | 12/23/2026

## What changed
- Match production PostgreSQL 17 in the local and hosted checks. Validate all four native tools and carry only the binary directory through the isolated candidate environment. Keep the database host, application secrets and production data out of disposable clusters.
- Require high-volume SQL checks to prove 61,440 historical fixture rows and compare the actual versus estimated row count of a joined patrol query. Preserve the existing four-second budget for two complete service batches.
- Require a complete successful main push workflow for the exact revision before a normal release and again before moving production traffic. Do not accept a canceled, missing, manual or unrelated run.
- Keep readiness at HTTP 503 until the current revision completes its own cycle. Distinguish a recent clean previous cycle from stale, unconfigured, failed or recovering service. Display an update message only within a bounded two-minute window; no suppression of delivery failures.

## Shared migration receipt

The controlled 12/23/2026 update rehearsed three reviewed definitions together, rolled them back, then applied the identical transaction body. Exact statement-array review preserved 574 prior rows and verified 577 total. The three new versions are 20261223194813 (leave and advisories), 20261223194850 (patrol post catalog) and 20261223194908 (Fire Watch history). Operational row writes were barred by an in-transaction check. No assignments, releases of leave, coverage approvals, notices or reports were created. Evidence paths in the generated ledger are relative to the owning documentation where applicable. Prior Worker: 89e32905-5f61-47bf-829b-0218a2eb32bd. Preserve any new leave records in a forward correction; never discard operational history.

## Verification and recovery
- 164 isolated patrol checks passed, including the joined plan and both service batches (498 ms). Isolated PostgreSQL 17 timecard checks confirmed correction history, payroll locks and rollback. 148 Worker and status tests passed. Release, database gate and isolated main-gate suites passed locally.
- Only production checks establish actual promotion and signed-in service behavior. Do not treat anonymous readiness as employee acceptance. Keep promotion blocked on unresolved revisions or changed migration ownership. Restore only the verified compatible predecessor using the guarded release path. Never reset employee data or roll back the ledger.
