# IT ticket workbench

Date: 12/10/2026

Status: Production live and verified

## What changed

- Added an additive, read-only IT workbench RPC for the existing Sygilant Technology ticket queue.
- Preserved the existing workspace response contract for ticket rows, paging, and permissions, then added authorized work counts, rolling 30-day response and resolution measures, whole-minute medians, one response timestamp, and revocation-aware reminder readiness.
- Kept filtering, search, ordering, and pagination server-side. Counts are calculated over the fully authorized IT queue before search or paging.
- Added an explicit owner reminder for active, assigned IT tickets. It sends only to the current, eligible assignee, opens the exact ticket in either app, and expires after 24 hours. Exact retries replay the receipt and a 15-minute per-ticket/assignee cooldown prevents duplicates.

## Security and data boundaries

- The reader independently requires the existing Sygilant and SygShift app grants, current MFA, and existing IT-staff authority.
- The canonical desk-match predicate and record-level `support_can_view` check run before any count, performance measure, search, or page is produced.
- Confidential technical records, malformed legacy routes, and other departments do not enter totals or performance measures.
- Reminder readiness is capability detection only. It stays false unless `authenticated` can execute the separate reminder RPC, does not invoke a reminder, and does not bypass that RPC's independent authorization.
- Reminder delivery rechecks the exact ticket revision, active state, eligible assignee, record scope, existing management authority, and verified MFA. The caller cannot supply another recipient.
- No ticket, message, notification, employee, permission, schedule, time, payroll, or production record is changed by this read model.
- Reminders retain one private receipt and audit entry. They do not change a ticket or send email or device push. The existing push trigger excludes only the new reminder source; other categories retain their delivery behavior.

## Source and migration

- Read model migration: `20261210172000_it_ticket_workbench_read_model.sql`
- Reminder migration: `20261210172001_it_ticket_workbench_in_app_reminders.sql`
- Native triage regression: `supabase/tests/technology_support_triage_checks.sql`
- Canonical ticket regression runner: `tools/technology-support-postgres-regression.mjs`
- Reminder regression: `supabase/tests/technology_support_reminder_checks.sql` and `tools/technology-support-reminder-postgres-regression.mjs`
- Sygilant application source is tracked and released separately from this database reader.

## Verification

- The isolated native PostgreSQL runner passed **90/90** checks: 57 existing canonical Technology ticket workflow checks and 33 new workbench checks.
- Coverage includes every work bucket, more-than-ten-row pagination, literal search, stable ordering, legacy completion normalization, null and non-null medians, invalid-duration exclusion, high-priority waiting attention, MFA, read-only staff, missing route authority, confidential and cross-department exclusion, exact RPC grants, and reminder capability revocation.
- The separate reminder suite passed **22/22** checks for exact retry/conflict behavior, stale state, cooldown, ineligible/self/waiting/completed denial, private receipts, audit, 24-hour link expiry, zero email/ticket-event/device-push delivery, the one-source-only trigger exclusion, and unchanged push delivery for existing sources.
- The registered package gate passed both suites back to back: **112 checks total**.
- All suites used synthetic fixtures in separate transactions and rolled back completely.
- Production connections: **0**.
- `git diff --check` passed for the candidate changes.

## Production release

- Exact source `c3cd3770905bcca369cd99f5b3b53b6a07376f71` passed both full local and [hosted release gates](https://github.com/Jbro9204/SygShift/actions/runs/48602377615), including 2,703 unit tests (one skipped), 42/42 Time Clock browser cases, the 112 ticket database checks, and CodeQL. The existing Worker was not redeployed.
- The production database advanced from 499 to 500 to 501 exact entries in two guarded transactions. The observed owner/statement inventory is `docs/reliability/migration-ownership-2026-12-10-it-ticket-workbench-active-v2.json`. Phase 1 passed all six read-only postflight checks; phase 2 passed all nine, including authenticated-only RPC access, forced RLS and no direct receipt access, and exact inbox-only reminder trigger behavior.
- Atomic apply hashes: triage `df59aafbbb7c98b0ba49f8f86744e26a8b49d071f44c5a78e7960a0203bf9ae6`; reminders `fa9b30dceaf3120c4bcf27393e84d0f842d8d47ee4f5dc2a9426c7418d5c3b70`. Final ledger fingerprint: `93ca4f3d05de9daf2d095816cad61f1b624b03b078fcf834a8daf756fb8b4e41`.
- Production health/readiness passed. A signed-in test Guard opened the existing SygShift support desk after using Sygilant Requests Center; an Admin opened the live Sygilant IT queue. No production test ticket, reminder, punch, schedule change, or mail was sent or written by the release.
- The reminder RPC can be disabled without deleting any receipts, notifications, or audit history. The read model is additive; the prior Sygilant Pages deployment restores the legacy UI without changing data.
