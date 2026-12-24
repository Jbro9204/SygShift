# SygShift | Ticket follow-up and workforce corrections | 12/23/2026

## What changed
- Time & Attendance exceptions now open the matching punch or assignment. Overnight rows keep the scheduled window, and an ambiguous workday asks for an explicit punch choice instead of guessing. Duplicate-block errors leave the exception unresolved. Exception decisions refresh the shell alert banner with the rest of the time-review queries.
- Support tickets open from a ticket number or UUID through the same view checks as the existing ticket reader. Routine ticket email excerpts stay within 160 characters, with the existing escaping and sensitive-content withholding.
- Announcement save and publish refuse an expiration that is not later than the publish time. The existing schedule-publish skip for stale vacancy notices is unchanged.
- Action Center treats an HR verification-window failure as a retryable check, not a hard permission denial. Announcements, schedules, and training stay usable.
- Onboarding blocks identical first and last names after trim and case folding.
- Open tickets with no first staff reply create one in-app notice after the priority window: urgent 4 hours, high 24 hours, normal 72 hours, low 7 days. Notices go to the current assignee, or to the existing route handlers when the ticket is unassigned. Repeated scheduled runs do not create a second notice. No new email blast is sent. Admin and route-handler membership, and Tech 2 to Senior escalation, are unchanged.
- Time Off leave actions use the same helper notes as the scheduler dialog for ending leave now, releasing selected dates, and canceling remaining future leave.
- Repository metadata cleanup removes the unused local skill tree, strips embedded branding-image provenance chunks without changing pixels, and replaces workstation paths in handoff notes, ownership evidence, and archived work-order fixtures with relative descriptions. `AGENTS.md` is unchanged.

## Database
Forward migrations, in activation order:
- `20261223220000_support_ticket_number_lookup.sql`
- `20261223221000_announcement_expiration_validation.sql`
- `20261223222000_support_first_response_overdue.sql`

Do not edit these files after they are applied. If a later correction is required, add a new forward migration. Do not remove ledger rows or rewrite ticket, leave, or time history.

## Release corrections
- The final installed announcement save function validates the date, as does publish. Earlier duplicate declarations are not installed.
- Only tickets created from activation onward are considered for first-response notices. The 100-notice batch is selected after eligibility and delivery checks. Inactive recipients, closed tickets, previous deliveries and existing tickets cannot crowd new notices out of the queue.
- A required isolated PostgreSQL regression exercises the installed functions and rolls back all fixture work. Eligible deliveries in the backlog test were 100, 100, 3 and 0 on repeat. No ticket messages or emails are replayed.
- Separate migration inventories cover review (577 applied), ticket activation (580) and the later report activation (583). Each stage checks exact sources against the shared ledger. The last inventory is not used to release the first stage.

## Verification
- Required checks: 2,980 unit tests passed, one skipped; 46 scheduler checks, 92 desktop and mobile time-clock checks, isolated PostgreSQL 17 regressions and a fresh production build.
- Branding images kept 2048×768 pixels and identical decoded image data after the metadata strip.
- Ownership evidence kept the original SQL and ledger checksums. Patrol baseline tests and branch-policy checks passed.
- The release sequence requires a green exact-revision build, verified migration history and a healthy Worker promotion. Signed-in production acceptance is reserved for a separate window.

## Recovery
- Source rollback point: `0c0acd88ac163d2aa386085e66356eb4d556f42c`.
- Worker rollback point: version `572771a6-4d1b-4cb6-a26a-9e9bc7e927f0`.
- If a database regression appears after apply, stop the new writes and correct forward. Do not reverse applied migrations or discard operational records.
