# SygShift | Consecutive patrol visits | 12/31/2026

## Officer workflow

- File the inspections actually performed, including consecutive visits. Count distinct filed obligations, not upload retries. No waiting for the next planned opening. An unfinished stop stays open, never marked performed by another visit.
- A late visit still on the active published assignment can be recorded when the database confirms it is not already covered, reassigned, waived or in recovery. This does not reverse a missed service decision.
- Sign filed visits, submit for a PAT number and use a supplement for later visits. Before submission, an officer can correct their own observation. Corrections preserve prior signatures and evidence while requiring a new signature. Submitted visits stay locked.
- Two initial photo choices plus additional photos, subject to existing per-file checks and upload/storage limits. A short note, missing location setup, early/late observation or fewer than two photos is review information, not a reason to stop the officer from recording a visit.

## Internal review

- Keep service credit separate from filing. No extra credit for repeat attempts, false GPS claims or unresolved evidence. Assignment, permission, training, proof and duty protections still apply.
- Visit times and exceptions are for scoped reviewers. Elapsed entry time is not verified physical presence or paid time. Unknown and interrupted durations remain unreported. Client output excludes the private timing fields and flags.

## Database and release status

- Rehearsed the complete ordered pair twice in one rollback-only transaction per run and compared the restored definitions, ledger and schema after rollback. Applied SygShift 20261231235400 before Sygilant 20261231235500 in one transaction with short lock limits in a verified quiet window. The original 691 ledger entries are preserved. Postflight matched the rehearsed 693 entries, function and schema fingerprints. The application changes neither backfill historic patrols nor edit schedules, punches or payroll.
- Local SygShift release verification passed: 3,772 unit tests, 92 scheduler browser checks, 132 time-clock and Guard checks, lint, type checks, isolated database rehearsals and production builds. One optional HR source archive test was unavailable. Repeated Guard browser checks passed 12/12. The new release checks are mandatory.
- Sygilant companion: 8d025a8b047d8c576d3bc4b6f7d6b0dd28990b8d. Isolated shared coverage and two-guard filing checks, phone layouts, four consecutive visits and report PDF checks passed.
- Application release candidate at commit time: hosted quality, the main push, database ownership gate and Worker promotion must be verified independently on the exact revision. The deployment receipt and live health checks are authoritative; a push alone does not prove production.
- Field follow-up: reserved Site T test-account run on physical Android and iPhone, mixed phone photos in a report PDF, interrupted uploads, correction and re-signing, supplements and cross-app review. Browser emulation does not substitute for hardware or hosted image conversion. Checkpoint photos accept JPEG, PNG or WebP.
