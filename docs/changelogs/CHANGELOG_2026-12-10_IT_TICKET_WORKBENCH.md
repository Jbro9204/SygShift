# IT ticket workbench candidate

Date: 12/10/2026

Status: Local candidate; production activation and signed-in acceptance remain pending

## What changed

- Added an additive, read-only IT workbench RPC for the existing Sygilant Technology ticket queue.
- Preserved the existing workspace response contract for ticket rows, paging, and permissions, then added authorized work counts, rolling 30-day response and resolution measures, whole-minute medians, one response timestamp, and revocation-aware reminder readiness.
- Kept filtering, search, ordering, and pagination server-side. Counts are calculated over the fully authorized IT queue before search or paging.
- Added an explicit owner reminder for active, assigned IT tickets. It sends only to the current, eligible assignee, opens the exact ticket in either app, and expires after 24 hours. Exact retries replay the receipt and a 15-minute per-ticket/assignee cooldown prevents duplicates.
- Added a separate manager-only action that sends the current eligible assignee one bland in-app ticket link. The notification expires after 24 hours, has a 15-minute cooldown, is exactly retryable by request ID, and records a private receipt plus the existing audit event.
- The reminder creates no email, ordinary ticket event, or device push. Its guarded trigger change excludes only `support_ticket_assignee_reminder`; every existing notification source retains the prior push path.

## Security and data boundaries

- The reader independently requires the existing Sygilant and SygShift app grants, current MFA, and existing IT-staff authority.
- The canonical desk-match predicate and record-level `support_can_view` check run before any count, performance measure, search, or page is produced.
- Confidential technical records, malformed legacy routes, and other departments do not enter totals or performance measures.
- Reminder readiness is capability detection only. It stays false unless `authenticated` can execute the separate reminder RPC, does not invoke a reminder, and does not bypass that RPC's independent authorization.
- Reminder delivery rechecks current ticket version, active state, exact assignee eligibility, IT record scope, manage authority, and recent MFA. The caller cannot select or infer another recipient.
- No ticket, message, notification, employee, permission, schedule, time, payroll, or production record is changed by this read model.
- Reminders lock and verify the exact saved ticket revision, require existing management authority and MFA, and keep one private audit receipt. They do not change a ticket or send email or device push. The existing push trigger excludes just this new reminder source; every existing notification category retains its delivery behavior.

## Source and migration

- SygShift migration candidate: `20261210172000_it_ticket_workbench_read_model.sql`
- SygShift migration candidate: `20261210172001_it_ticket_workbench_in_app_reminders.sql`
- Reminder migration candidate: `20261210172001_it_ticket_workbench_in_app_reminders.sql`
- Native triage regression: `supabase/tests/technology_support_triage_checks.sql`
- Canonical ticket regression runner: `tools/technology-support-postgres-regression.mjs`
- Reminder regression: `supabase/tests/technology_support_reminder_checks.sql` and `tools/technology-support-reminder-postgres-regression.mjs`
- Sygilant application source is tracked and released separately from this database reader.

## Verification

- The isolated native PostgreSQL runner passed **90/90** checks: 57 existing canonical Technology ticket workflow checks and 33 new workbench checks.
- The separate reminder runner passed **22/22** checks, including exact link, private receipt, eligible assignee, stale revision, waiting ticket, cooldown and replay, no email/push, and preservation of the standard push trigger for other sources. Both runners are part of the canonical source gate.
- Coverage includes every work bucket, more-than-ten-row pagination, literal search, stable ordering, legacy completion normalization, null and non-null medians, invalid-duration exclusion, high-priority waiting attention, MFA, read-only staff, missing route authority, confidential and cross-department exclusion, exact RPC grants, and reminder capability revocation.
- The separate reminder suite passed **22/22** checks for exact retry/conflict behavior, stale state, cooldown, ineligible/self/waiting/completed denial, private receipts, audit, 24-hour link expiry, zero email/ticket-event/device-push delivery, the one-source-only trigger exclusion, and unchanged push delivery for existing sources.
- The registered package gate passed both suites back to back: **112 checks total**.
- All suites used synthetic fixtures in separate transactions and rolled back completely.
- Production connections: **0**.
- `git diff --check` passed for the candidate changes.

## Release status and remaining acceptance

- The migration is not recorded here as installed or deployed.
- No source push, database activation, Worker release, ticket mutation, reminder delivery, or production account impersonation was performed by this candidate work.
- Before activation, the exact combined candidate must pass the repository quality gate, exact-source GitHub gate, guarded database predecessor/ledger check, and post-install function/grant verification.
- Signed-in IT acceptance should confirm authorized visibility, denied private and other-department records, search/paging, narrow mobile and desktop layouts, and a no-send reminder-readiness state before the separate reminder capability is enabled.
