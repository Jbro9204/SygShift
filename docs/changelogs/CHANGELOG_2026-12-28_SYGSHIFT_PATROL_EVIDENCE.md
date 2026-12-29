# 12/28/2026 — Patrol checkpoint evidence / local candidate

**Not released.** Elliot cross-app work including the full Reports review. No change to scheduling, payroll or real patrol records.

## Why

A valid checkpoint photo could fail at authorization before transfer and the Guard saw a generic signal error. The photo branch and MIME checks did not agree. The private routine also referenced a required-only record on extra and makeup submissions. A retry must not replace the original observation or earn another visit.

## Local changes

- Checkpoint photo authorization, validated upload state and idempotent recovery, plus a specific action for common failures.
- Guard and server retain the original evidence identity across a retry and distinguish pending transfer, confirmed storage and filing.
- Pending forward migration 20261228193000. Preserve GPS observation before the existing private save and audit logic runs. Leave the published assignment/continuity wrapper and historical data intact. An unknown predecessor definition blocks installation.

- Pending 20261228200723 for unique generated route codes, 20261228201028 for active checkpoint fact checks, and 20261228201627 for finite notice windows. These are local forward migrations only. Keep #90 schedule integration on hold; the temporary TAMARA time-zone fixture is not a production change.
- On video retry, use the same content and visit identity as Sygilant. Use bounded 1 MiB chunks and the existing reviewed package family with exact dependency @noble/hashes 1.8.2. Receipt identity is not proof of completion.
- Reports: reject invalid or mismatched ranges and old criteria, prevent stale exports when access changes, align filtered totals with downloads, correct Excel filters, keep CSV text safe and use named time zones instead of the machine default. All report and time inputs under test are synthetic.

## Paired handoff and rollback rehearsal

- Contextual links at 12 entry points, legacy HR destinations and protected My Actions tabs preserve existing work and the destination's own permission checks. Mandatory actions and an unresolved access check hide complementary links. The fixed addresses carry no employee identifier or return URL. Automation, Payroll Integration and directory changes are not claimed; retain unverified workflows. Two direct notification launch types still need an approved server and SQL contract. Existing alternative: My Sygilant inbox, then Open.
- 277 focused integration checks in 17 files passed with the pinned toolchain. All 21 fixed destinations pass local Sygilant sign-in and MFA return checks. No live employee, role or business changes. No scheduling implementation.
- Production rollback rehearsal: 628 prior entries and 773 sources checked. Combined 13-migration rehearsal verified the 641-entry state, restricted access, trigger installation and zero business DML. Repeated after hardening Sygilant's pending incomplete-visit rule. Postflight returned to the same 628-entry ledger and procedure/trigger fingerprints. Final SQL batch SHA-256 1c5b134dd669b5d1c1e97194e661c181502c8dda4de61412f940abba82608f96. No migrations applied or release promoted.

## Verification and recovery

The full local suite passed 3,429 unit tests with one skip after adding a rendered check of all authorized Report library links. The eight operational and six dedicated reports and the linked Client Portfolio are checked separately from the overview and legacy HR handoff.

A clean candidate reached 121/122 browser results before Chromium could not load TimeWorkspace from loopback (ERR_NO_BUFFER_SPACE). The isolated release server now bundles the three fixture pages in memory and refuses a real data client. Repeated the failed case 20 times successfully. A first full rerun passed in Chromium but the parent did not exit; do not count that attempt as a successful release gate. Disabled unnecessary development socket and filesystem watching for the test server. Release checks and timeouts remain in place. Final clean install and independent field review still required.

Final local pnpm release:verify passed after the catalog, filters and HR reporting handoff changes: 3,373 unit tests passed (one skipped), 90 isolated Scheduler and 122 Time Clock browser checks passed. This includes the two narrow-phone personal-hours cases on both desktop and mobile Chromium. PostgreSQL and release checks, TypeScript, lint, final build and static asset contract passed. This is not a hosted or clean paired candidate. Do not apply SQL or promote this working tree.

Report hub: require effective destination access before showing the Client Portfolio and Payroll links. Keep the legacy HR Reporting handoff specific to /hr/reporting, without forwarding old identifiers, queries or fragments. Both ends retain their own authorization. Check missed versus completed visits, time zones, mixed roles, late filters and totals. The 110 checks across 20 report suites, 54 related catalog and client checks, and 37 related HR handoff and access checks overlap. These are not field sign-offs. The paired scorecard includes 51 SygShift reporting rows across three device classes.

Time-zone stress: 103/103 in 15 suites on each of America/Denver, America/New_York, America/Phoenix, UTC and Pacific/Auckland using five shuffled seeds, including the catalog, report workspaces, exports, workforce activity and legacy HR handoff.

The mandatory check now runs tools/patrol-evidence-postgres-regression.mjs against isolated PostgreSQL. The test reproduces the photo failure, verifies type, size and ownership, replays, GPS preservation, stored receipts and required, extra and makeup submission; final rollback is checked. Browser-facing transport and component checks cover recovery. The revised isolated gate passed after adding the predecessor routine to the fixture. The complete local pnpm release:verify rerun passed: 3,292 unit passes (one skipped), 90 scheduler and 122 time browser passes, database checks and final build with static contract. This earlier local gate preceded the separate paired rollback rehearsal.

Before any promotion, verify exact source and migration baseline, old/new compatibility, rollout and rollback in isolation. Recheck checkpoint recovery from both apps on phones. Browser eviction, original phone HEIC behavior, off-network recovery and field GPS accuracy are not established. Stop on mismatched receipts. Do not clear a guard's work, reassign coverage or retry a delivery on an uncertain outcome.

New and changed checkpoint visits now start without an outcome. A restored answer stays tied to its saved visit. The focused 86-test check passed. The release suite now requires offline Elliot migration review tests. For an independently captured format v2 manifest, use node tools/review-elliot-manifest.mjs <path> <step 0-13>. The check compares all 13 owners and exact applied evidence, including the previous 628 rows. It never writes a baseline or authorizes activation. The normal database gate and independent field review still apply.

Retired the dormant HR route imports. All 18 bookmarks keep the permission-aware Sygilant handoff. My Documents, required actions and security remain independent. Added fixed, permission-checked My Actions links for directory, coaching and internal client conversations, without employee, client or record context. The focused route, lifecycle, client and handoff checks passed (169 tests). Deployment still requires clean checks, paired independent acceptance and database review. No scheduling or delivery changes.

## Paired recovery and coverage follow-up

Checkpoint retries must handle a hidden page regaining signal, then returning to the foreground. Keep the pending attempt bound to the current officer and stop; do not treat a wake event as credit. The paired offline verifier now expects the restricted Fire Watch destination selector in Sygilant's pending 20261228203439; the original 13-file rehearsal is not evidence for this revision. No applied migration changed.

## #106 · Operations Manager reporting

- SygShift remains the source for active Operations Manager membership. No role, permission, schedule, time or payroll change. Sygilant owns internal certification and the separate safety inbox. The paired offline verifier pins Sygilant migration 20261228235855 in addition to the prior 13. This does not grant release authority or replace independent review. No deployment.
