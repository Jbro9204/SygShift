# 12/14/2026 — Work-first system notices

New announcements, schedule publications, supervisor call-off alerts, automatic clock-outs, SygTasks reminders and nonconfidential routine support events use the assigned work mailbox first after activation. Only an absent or blank work address allows the normal personal route. A malformed, shared, reserved or ineligible assignment suppresses delivery. An uncertain provider handoff remains held. Existing queued jobs retain their prior policy; no historical jobs or employee contacts are rewritten.

Both the database and the Worker check delivery eligibility. SygTasks and support require the exact source scope on the individual claim. Work mail contains a generic sign-in link, never task details, ticket subjects, or replies. Protected HR, time-off, payroll, security and account mail, manual campaigns, client requests, the closed pilot and fixed Dispatch delivery keep their separate policies. Nothing in this release clears work, acknowledgments or inbox history.

## Release and rollback

1. Verify the exact clean main candidate, push quality workflow and projected v2 ownership manifest. Apply forward migration `20261214193000` under its own ID; it installs inactive. Check `supabase/tests/system_work_email_first_postflight.sql` for an inactive cutoff.
2. After the shared migration ledger verifies, deploy the matching Worker using the guarded production release command. Verify the deployed source, health, readiness, production bundle and authenticated workspace before activation.
3. In the reviewed admin session, set `private.operational_email_delivery_control.system_work_first_since` on the singleton to a fresh `statement_timestamp()`, recording the reason and `changed_at`. Require the existing guarded, continuous and work-first settings to be active and the new cutoff to be null. Repeat the read-only postflight and confirm `system_work_first_active`.
4. To roll back, clear only `system_work_first_since` with an audited reason before restoring the predecessor Worker. This restores the earlier routing policy. It does not recall accepted mail or retry held recipients.

## Verification at candidate preparation

Type checking and lint passed. All 126 targeted Worker and guard tests passed with a mock provider. The isolated PostgreSQL harness passed 196 checks plus the scoped SQL assertions, including activation, no replay, opt-outs, contact ambiguity, unsupported source types, protected routes and rollback. The production dependency audit found no known vulnerabilities. The ownership record projects 518 shared migrations from the reviewed 515-entry baseline. Full release verification, remote push, migration application, Worker promotion, activation and live acceptance are not claimed by this candidate log. No real email was sent by these tests.
