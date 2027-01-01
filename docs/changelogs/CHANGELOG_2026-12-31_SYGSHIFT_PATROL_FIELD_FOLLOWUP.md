# SygShift | Patrol field follow-up | 12/31/2026

## What changes

- A Guard can sign each filed visit and submit the signed set for a PAT number. An unfinished stop stays open. Later visits form numbered supplements; retrying the same submission returns the existing receipt. A PAT number is not proof of service credit, approval or release to a client.
- Short observations and reasons save with review flags. Early, unverified or otherwise held work does not earn credit. An unconfigured geofence is advisory by itself. Where location is configured, an unavailable, declined or out-of-area result remains reviewable.
- Uploaded evidence is verified by object metadata, length, media type and a bounded content check. Interrupted checks retain the original. An embedded capture date requires a supported camera tag and explicit offset; file modification and upload time are not capture time.
- A brief network interruption can preserve the mounted Patrol editor for the same verified session only. Registration, identity changes, denial and expiry remove access. Guard notices and schedule snapshots use relevant assignment scope. PAT receipts and evidence stay subject to management, supervisor, training and evidence permissions.

## Cross-system release

- SygShift owns 20261231235100. Sygilant owns 20261231235200 (return to the existing End of Shift report, review and explicitly save a version) and 20261231235300 (Week grid positions and publishing). Reviewed full-week publishing remains separate from test-account publishing.
- Mandatory coverage: Worker storage failures and retries, session changes, EXIF time handling, Guard and review components, PostgreSQL visit, supplement and scope checks, and desktop/mobile reconnect and signing. The Sygilant gate covers End of Shift version history and Week grid publication, notice safeguards, date and layout checks.
- Local full SygShift release verification: 3,766 tests passed, one optional HR document corpus case skipped; 92 scheduling cases and all 132 Guard/Time Clock cases passed. The TypeScript, lint, isolated database, release-tooling, fresh build and asset checks passed.
- Database: a physical backup and 10 prior definitions were verified. Two identical rollback-only rehearsals preceded one quiet-window install on 12/31/2026 Mountain time. The follow-up reads matched the expected schema and [691-entry ownership record](../reliability/migration-ownership-2026-12-31-elliot-691.json). Transaction checks required zero application-row changes. No live schedule, punch, payroll or staff notification was used as a fixture.
- Release evidence: see the exact commit’s main push checks, shared ledger verification, deployment receipts and post-deployment probes. This source note is not deployment approval or phone sign-off.
- Field checks for Brittany: Site T test Guards only. Verify phone camera and library media including HEIC and PDF output, a real brief signal interruption, PAT supplements, and an End of Shift return with the first segment intact. No real schedule edits, real punches, payroll operations or staff notifications.
