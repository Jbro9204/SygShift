# SygShift Development Log

## 01/01/2027 - Published call-off selections

- Limit Request Center upcoming assignments to active assignments on current published schedules, including shifts still underway.
- Require native revision-history and rendered call-off selection regressions. Verified migration 20270101234655 and the 704-entry ledger without filing a live request. The patrol rebuild is a separate release.

## 01/01/2027 - Patrol visit recovery and shared service

- Separate verified evidence storage from visit filing; reset signatures on verified additions and protect submitted PATs. Keep bounded, identity-specific retry for interrupted work.
- Reconcile the same published service across officers without replacing their signatures. Review competing credit separately. Add PAT lookup, internal site-time previews and independent route review.
- Mandatory isolation, continuity, field and report regressions; seven forward migrations with repeat rollback verification. See [release notes](docs/changelogs/CHANGELOG_2027-01-01_SYGSHIFT_PATROL_TEAM_SERVICE.md) for the release boundary and phone checks.

## 12/31/2026 - Patrol media recovery, End of Shift handoff and isolated Week grid publishing

- Verify uploaded files with Worker-supported manual handling of private storage responses. Background push now rejects redirects and preserves the existing bounded retry policy.
- Retain draft and upload receipts during a short interruption. Bound automatic retries to unchanged Guard work. Launch the officer's End of Shift from the Guard menu using the protected Sygilant session.
- Require isolated Worker media checks and both applications' Guard regressions. The companion Week grid adds eligible test-only shifts without replacing working staff assignments. No production schedule or payroll data was used for write tests.
- See [release checks and handoff](docs/changelogs/CHANGELOG_2026-12-31_SYGSHIFT_PATROL_UPLOAD_RECOVERY.md).

## 12/31/2026 - Consecutive patrol visits

Record consecutive visits without a countdown. Keep service credit, current signatures and private reviewer timing separate. [Visit rules, checks and database release](docs/changelogs/CHANGELOG_2026-12-31_SYGSHIFT_PATROL_HIT_CREDIT.md).

## 12/31/2026 - Patrol visits, supplements and private evidence

File and sign visits without closing unfinished stops. Keep a separate receipt for later work and verify stored evidence before completion. [Field checks and shared migration record](docs/changelogs/CHANGELOG_2026-12-31_SYGSHIFT_PATROL_FIELD_FOLLOWUP.md).

## 12/31/2026 - Field First and Night patrol updates

Recover a checkpoint after reconnect, prevent duplicate submissions and separate documented observations from service credit. [Checks and release notes](docs/changelogs/CHANGELOG_2026-12-31_SYGSHIFT_NIGHT_FIELD.md).

## 12/30/2026 - Evening field verification

[Patrol, scheduler, account and timecard safeguards](docs/changelogs/CHANGELOG_2026-12-30_SYGSHIFT_EVENING_FIELD.md). Keep unverified evidence separate from service credit, retain draft intent on retry and inspect conflicts without overriding approved leave.

## 12/30/2026 - Independent patrol filing database verification

[Shared ledger verification](docs/changelogs/CHANGELOG_2026-12-30_SYGSHIFT_PATROL_663.md). Verified the Sygilant-only successor to the reviewed 662 baseline. No change to the deployed SygShift application.

## 12/30/2026 - Patrol field drafts and evidence

[Guard draft recovery and four-visit checks](docs/changelogs/CHANGELOG_2026-12-30_SYGSHIFT_PATROL_FIELD_DRAFTS.md). Save an incomplete visit without awarding credit, reopen it to attach evidence and keep other eligible stops accessible. No clock, schedule or migration changes.

## 12/30/2026 - Guard follow-up retest

[Personal schedule search, training codes and frontend build identification](docs/changelogs/CHANGELOG_2026-12-30_SYGSHIFT_GUARD_RETEST_662.md). The local retest covers the original narrow-width failure in both browser projects. No migration or scheduling policy change. Confirm the deployed source and live service separately.

## 12/30/2026 - Guard acceptance and onboarding activation candidate

Reviewed the supplied changes against the current SygShift branch. [Guard sign-in, patrol continuity and training isolation](docs/changelogs/CHANGELOG_2026-12-30_SYGSHIFT_GUARD_ACCEPTANCE_649.md) and [verified onboarding, activation and assigned documents](docs/changelogs/CHANGELOG_2026-12-30_SYGSHIFT_ONBOARDING_ACTIVATION.md). After the initial five changes (654), the eight reviewed migrations passed a rollback rehearsal and were installed together. Readback verified 662 ledger entries. Both release gates and a separate production receipt are required before claiming an application deployment.

## 12/29/2026 - Patrol observations and notice confirmation

Revalidate the active patrol and check announcement receipts. [Tests, database rehearsal and limits](docs/changelogs/CHANGELOG_2026-12-29_SYGSHIFT_OBSERVATION_AND_DELIVERY.md).

## 12/29/2026 - Employee receipts and recovery

Protect uncertain signing results and isolate independent notice responses. [Scope and release checks](docs/changelogs/CHANGELOG_2026-12-29_SYGSHIFT_EMPLOYEE_RECEIPTS.md).

## 12/29/2026 - Elliot follow-up to database 645

Four approved forward changes are installed at 649. Every step matched its own rollout projection with no application data writes. Scheduling remains here. Application promotion requires separate verification.

Availability, board restoration, acknowledgment, HR handoff and overnight regression checks, including Central midnight on the previous Mountain workday. [Scope, rollback and release limits](docs/changelogs/CHANGELOG_2026-12-29_SYGSHIFT_ELLIOT_645_FOLLOWUP.md).

## 12/29/2026 - Required patrol windows (#13)

Keep early observations as drafts and check original observation times before completion. [Proposal and isolated checks](docs/changelogs/CHANGELOG_2026-12-29_SYGSHIFT_REQUIRED_PATROL_WINDOW.md).

## 12/29/2026 - Elliot #107: consecutive assignments

Separate assignments at the same post and repair verified missing punches in the existing versioned editor. [Scope and checks](docs/changelogs/CHANGELOG_2026-12-29_SYGSHIFT_ASSIGNMENT_REPAIR.md).

## 12/29/2026 - Elliot client location follow-up

- Sites & Posts: permission-checked client setup link, compact code search and active post guidance. [Validation and release boundaries](docs/changelogs/CHANGELOG_2026-12-29_SYGSHIFT_ELLIOT_SITE_READINESS.md). Scheduling stays in SygShift.

## 12/29/2026 - Elliot reporting and patrol release candidate

- Track the 16 reviewed changes across both systems, one version at a time, from 628 to 644. Database status: 644 confirmed and fresh release checks passed after each step. See [scope and release checks](docs/changelogs/CHANGELOG_2026-12-29_SYGSHIFT_ELLIOT_RELEASE.md).
- Brittany's team will test the live workflows after deployment. Scheduling remains on hold.

## 12/29/2026 - Elliot source inventory (pre-activation)

- Verified the 628-entry production ledger against the previous inventory and matched all 16 owner-approved pending sources to the rollback rehearsal. [Scope and verification](docs/changelogs/CHANGELOG_2026-12-29_SYGSHIFT_ELLIOT_INVENTORY.md). No deployment or live data write in this step.

## 12/28/2026 - Elliot reporting, patrol evidence and notice windows (local, not released)

- Correct report filters and exports, recover checkpoint evidence across retries, preserve the original observation, generate route codes and limit urgent notice windows. [Candidate checks and remaining proof](docs/changelogs/CHANGELOG_2026-12-28_SYGSHIFT_PATROL_EVIDENCE.md).
- Keep HR bookmarks without loading retired pages; link protected staff records without forwarding personal context.
- Verify checkpoint retry when reconnecting in the background. Refresh the offline inventory for the still-pending team-only Fire Watch revision. No changes to scheduling, payroll or live grants.

## 12/27/2026 - Upload cleanup compatibility

- Reject redirects explicitly in the scheduled storage checks. Require coverage of all three storage operations and verify the next cleanup by receipt count. See [production follow-up](docs/changelogs/CHANGELOG_2026-12-27_SYGSHIFT_PERSONAL_HISTORY_AND_CLEANUP.md).

## 12/27/2026 - Personal history and cleanup

- Separate active-period requests from earlier requests, align guard flag labels and weekly navigation, honor announcement deadlines and verify expired file reservations. See [release checks and handoff](docs/changelogs/CHANGELOG_2026-12-27_SYGSHIFT_PERSONAL_HISTORY_AND_CLEANUP.md).

## 12/26/2026 - Evening review

- Verify the focus window return by checking the click, closure and restored week together, including the fast-close case.
- Separate selected-period time flags from correction requests, keep the schedule heading aligned with the displayed week, and verify silent training-notice resolution. See [scope and verification](docs/changelogs/CHANGELOG_2026-12-26_SYGSHIFT_EVENING_REVIEW.md).

## 12/24/2026 - Time Tools navigation

- Payroll opens Team Attendance for authorized staff with the selected period. Guard self-service and separate editing privileges are preserved. See [scope and verification](docs/changelogs/CHANGELOG_2026-12-24_SYGSHIFT_TIME_TOOLS_TEAM.md).

## 12/23/2026 - Phases 6 to 9 release candidate

- Timekeeping exception targeting, ticket-number links, announcement expiration checks, Action Center HR retry, onboarding name check, overdue first-response inbox notices, Time Off helper notes, and repository metadata cleanup. See [release checks and rollback](docs/changelogs/CHANGELOG_2026-12-23_SYGSHIFT_PHASES_6_TO_9_RELEASE.md). Live migration apply and production acceptance remain separate.


## 12/23/2026 - Reliability, patrol, leave and sign-out

- [Release controls](docs/changelogs/CHANGELOG_2026-12-23_SYGSHIFT_RELEASE_PARITY.md), [operational posts](docs/changelogs/CHANGELOG_2026-12-23_SYGSHIFT_FLOATING_PATROL_OPERATIONAL_POSTS.md), [selected dates and staffing](docs/changelogs/CHANGELOG_2026-12-23_SYGSHIFT_SCHEDULER_LEAVE_DATES_AND_ADVISORIES.md), [sign-out](docs/changelogs/CHANGELOG_2026-12-23_SYGSHIFT_SIGN_OUT_CONTINUITY.md). Isolated evidence only; hosted quality, exact ledger verification, promotion and authenticated acceptance remain separate. No automatic changes to leave or scheduling.

## 12/23/2026 - Timecard corrections and exception reconciliation

- TKT-000042: Review the actual employee and workday before editing. Preserve overnight and revision ownership, refuse duplicate or stale decisions, and keep restores and reassignment auditable. See [release checks and rollback](docs/changelogs/CHANGELOG_2026-12-23_SYGSHIFT_TIMECARD_RECONCILIATION.md).

## 12/23/2026 - HR Manager scheduling and approved time off

- Manage approved time off from the employee week, shift editors and coverage review. Keep the original approval and a required reason; assignment and publication stay separate. See [scope, checks and rollback](docs/changelogs/CHANGELOG_2026-12-23_SYGSHIFT_HR_SCHEDULER.md).

## 12/23/2026 - Floating Patrol default and override visibility

- Show Operations the saved report hit count and source for eligible properties, preview changes and verify restored site defaults. No change to approval authority. See [scope and checks](docs/changelogs/CHANGELOG_2026-12-23_SYGSHIFT_FLOATING_PATROL_DEFAULTS.md).

## 12/22/2026 - Staffing and Guard reliability

- Separate full-week and remaining work, verify staffing per selected opening, restore scheduler filters, and keep mobile clock, reporting and document controls usable. Local development and 90-case clock browser checks passed. No hosted changes. See [checks and release limits](docs/changelogs/CHANGELOG_2026-12-22_STAFFING_AND_GUARD_RELIABILITY.md).

## 12/16/2026 - Protected ticket email routing

- Use the exact native Sygilant ticket link and generic copy for work and personal delivery. See `docs/changelogs/CHANGELOG_2026-12-16_SECURE_TICKET_MAIL.md` for tests, paired release and rollback boundaries.

## 12/16/2026 - Learning migration ownership

- Include Sygilant's separate learning SQL in release inventory checks without adding it to the replay chain. See `docs/changelogs/CHANGELOG_2026-12-16_LEARNING_MIGRATION_OWNERSHIP.md`.

## 12/16/2026 - Action Center training renewals

- Prepared a protected handoff for dated or interactive assignments to My Learning in Sygilant. Existing undated training keeps its SygShift review workflow. See `docs/changelogs/CHANGELOG_2026-12-16_ACTION_CENTER_LEARNING.md` for verification and release dependencies.

## 12/14/2026 - Inline email logo

- Prepared SygShift's transparent logo for inline delivery with a responsive email header and login details. Older emails retain the public image. See `docs/changelogs/CHANGELOG_2026-12-14_SYGSHIFT_INLINE_EMAIL_LOGO.md`.

## 12/14/2026 - Work-first system notices

- Prepared a separately activated cutoff for stricter routing of operational notices, SygTasks and routine support mail. See `docs/changelogs/CHANGELOG_2026-12-14_SYSTEM_WORK_EMAIL_FIRST.md`.

## 12/11/2026 - Temporary system mail to work addresses

- Prepared a bounded, off-by-default route for new eligible operational notices to company addresses. Older messages, HR forms, credential delivery, and other existing mail routing are unchanged. See `docs/changelogs/CHANGELOG_2026-12-11_TEMPORARY_OPERATIONAL_WORK_EMAIL.md`.
- Prepared an authorized one-run work email test using the ordinary announcement outbox and isolated, verified recipient bindings. See `docs/changelogs/CHANGELOG_2026-12-11_SYGSHIFT_WORK_EMAIL_DELIVERY_PILOT.md`.

## 12/11/2026 - SygShift HR forms pause candidate (held)

- The separate HR release candidate removes the built-in HR form catalog and its launch paths from SygShift only. It is preserved on `origin/hold-hr-forms-pause-20261211` and is not part of the operational work-email release. Existing live HR behavior and Sygilant's shared document service remain unchanged by the email release. See `docs/changelogs/CHANGELOG_2026-12-11_SYGSHIFT_HR_FORMS_PAUSE.md`.

## 12/10/2026 - IT ticket escalation

- Add IT-ticket-only Tech 1, Tech 2, and Senior permissions without granting them to any employee or role. The shared service verifies assignment, scope, and tier before any handoff, audit, or claim. See `docs/changelogs/CHANGELOG_2026-12-10_IT_TICKET_ESCALATION.md`.

## 12/10/2026 - IT ticket workbench candidate

- Added a read-only, MFA-gated IT ticket triage RPC with authorized work buckets, scoped counts, rolling 30-day response/resolution measures, paging/search, and revocation-aware reminder readiness. The existing ticket workflow and stored records remain unchanged.
- Added explicit, scoped owner reminders with private receipts, exact ticket links, a 15-minute cooldown, and 24-hour inbox expiry. No email or device push is sent for this source; other notifications retain their delivery.
- The isolated native PostgreSQL suites passed 112/112 checks: 57 existing canonical ticket checks, 33 new workbench checks, and 22 reminder checks. All synthetic transactions rolled back without touching production.
- Added a separate manager-only in-app assignee reminder with a 24-hour workbench link, 15-minute cooldown, exact retry, private receipt and audit evidence. It creates no email, ordinary ticket event, or device push; the guarded trigger excludes only this one source and preserves existing push delivery. Its isolated suite passed 22/22 checks, and the registered combined package gate passed 112 total.
- Production activation, exact-source release gates, and signed-in IT acceptance remain pending. See `docs/changelogs/CHANGELOG_2026-12-10_IT_TICKET_WORKBENCH.md`.

## 12/09/2026 - Protected employee Separation filing

- Released a private employee-record Separation PDF vault without recategorizing old files, changing employee status, or assigning administrative designations. The exact apps were verified before enabling the vault; the observed 497-entry inventory records the completed database rollout. See `docs/changelogs/CHANGELOG_2026-12-09_PROTECTED_HR_SEPARATION.md`.

## 12/03/2026 - Restore a recently removed employee record

- Add a protected, record-only restore for an exact, unexpired administrative removal. The same employee returns to the Separated directory. No login, roles, schedule, time, or payroll state is changed; a private receipt retains the original removal. See docs/changelogs/CHANGELOG_2026-12-03_EMPLOYEE_RECORD_RESTORE.md.

## 11/27/2026 - Guard call-off date

- Show the recorded start date for the selected shift and preserve the date-only draft. The existing shift-linked submission and coverage steps carry forward. See docs/changelogs/CHANGELOG_2026-11-27_GUARD_CALL_OFF_DATE.md.

## 11/27/2026 - Floating patrol property continuity

- Preserve separately approved patrol properties, or a deliberate revocation, through uniquely matched unchanged schedule revisions without enlarging Guard access. The local repair passed the disposable schedule and Dispatch coverage regression; production activation and signed-in acceptance remain held. See `docs/changelogs/CHANGELOG_2026-11-27_FLOATING_PATROL_SCHEDULE_CONTINUITY.md`.

## 11/25/2026 - Urgent Guard call-off repair candidate

- Keep the call-off bookmark usable while required actions are blocking, without opening unrelated My Time controls or waiting for payroll-period data. Preserve the existing authenticated attendance action and offer a clearly identified date-only option if assigned shifts cannot be loaded.
- Test the real shell, route and form with synthetic Guard sessions. No database migration, operational record, or production deployment is part of local verification. See `docs/changelogs/CHANGELOG_2026-11-25_URGENT_GUARD_CALL_OFF.md`.

## 11/24/2026 - Company-wide Requests shared database activation

- Installed one additive Requests migration and independently verified the 475-entry ledger with all 474 predecessors unchanged. Canonical SygShift ticket functions, audit, existing employee access, notification routing, and the Worker bundle are unchanged.
- All 57 isolated route, privacy, workflow, and safe transfer checks passed. The hosted rollback rehearsal and exact activation evidence are recorded in `docs/changelogs/CHANGELOG_2026-11-24_SYGILANT_TECHNOLOGY_SUPPORT_TICKETS.md`.

## 11/23/2026 - Floating patrol database activation

- Verified the coordinated floating patrol migrations in production. The independently observed 472-entry ledger preserves all earlier migration identities, statement fingerprints and ownership; the release granted no property access and changed no schedule or report records.
- Added the observed release baseline and dated changelog. Sygilant must be verified live before SygShift exposes the new Operations controls. Signed-in Guard Mode acceptance is separate and remains outstanding.

## 11/21/2026 - Floating patrol property approval

- Added an explicit, audited list of approved reporting properties for the exact published shift and assigned guard. Operations verifies the save by readback; fixed sites and native routes retain their own rules.
- Sygilant uses the selected property's canonical client, checklist and hit requirements without granting Operations access. See `docs/changelogs/CHANGELOG_2026-11-21_FLOATING_PATROL_PROPERTIES.md` for release order, verification and remaining field acceptance. No production change was made.

## 11/18/2026 - Retained patrol draft database ownership closeout

- Captured the verified 470-entry shared ledger after Sygilant's retained version-two patrol compatibility activation. Exactly one reviewed Sygilant source and six statements were added; all 469 prior entries, source fingerprints, ownership decisions and historical reconciliation debt remain unchanged.
- The coordinated operator verified unchanged security metadata and recognition of all 25 existing editable version-two patrol snapshots without changing those reports. Sygilant application CI and field acceptance remain separate; no SygShift application, Worker or database mutation is part of this metadata closeout.
- Added an independently checked append-only baseline and matching Desktop changelog. The normal isolated main-candidate source/42-case clock/build gate and exact-SHA GitHub gate remain required. See `docs/changelogs/CHANGELOG_2026-11-18_PATROL_V2_DISPOSITION_DATABASE_OWNERSHIP.md`.

## 11/18/2026 - Patrol disposition database ownership closeout

- Recorded the exact Sygilant-owned patrol-disposition migration after the coordinated operator verified activation and the observed 469-entry shared ledger. The capture preserves all 468 earlier entries, owning sources and statement fingerprints.
- Added a separate reviewed baseline with one new Sygilant source and 12 ordered statements. Existing reconciliation debt and all previous evidence remain unchanged; no replay or relaxed release exception is authorized.
- Metadata only: no SygShift application, login, schedule, clock, payroll, database mutation or Worker deployment. Local source checks passed 2,657 unit tests and native checks; all 42 desktop/mobile clock cases passed after an isolated full rerun of a diagnosed browser module-load failure, followed by a fresh production build. Exact-main/GitHub gates and Sygilant application acceptance remain separately required. See `docs/changelogs/CHANGELOG_2026-11-18_PATROL_DISPOSITION_DATABASE_OWNERSHIP.md` for the initial failure evidence and limits.

## 11/18/2026 - All-client patrol schedule continuity

- Added exact, immutable schedule-revision links for unchanged patrol work across all clients, including employee-only publication and intermediate revisions. Original assignments, obligations, reports and evidence remain authoritative.
- Changed or unverified work receives an explicit Operations review with current permission checks, safe future-only reconciliation, clear failures and idempotent receipts. No route is inferred from a client name or automatically granted to a guard.
- Final isolated native checks passed 305 lifecycle/rehearsal cases plus 11 ledger-lock concurrency cases. Application checks passed 2,657 tests and 42 clock browser cases; a production rehearsal also verified explicit denial of inherited service-role defaults on the new review action.
- Installed all three coordinated migrations with a verified 468-entry ledger and no guessed mappings. Deployed application source `878352a315a582ccfa3970873061c278e2c16c63` as Worker `4ef3ddbf-05bf-4191-a418-4d44d7b9fa1f`; the natural runtime succeeded on that source at `2026-11-18T14:58:52.718Z`, readiness passed all 12 checks and consecutive failures remained zero. Sygilant source `577a9f8b28c4fadc21282fb9615b13648dfe6396` is deployed and its protected production checks pass.
- Hardened release candidate selection after a successful upload was omitted by an immediately stale version list. A unique upload receipt and direct exact-version/source verification now recover that case without reuploading or accepting a concurrent different version. The existing test, promotion and rollback gates remain intact. See `docs/changelogs/CHANGELOG_2026-11-18_PATROL_SCHEDULE_CONTINUITY.md`.
- No live property mapping, schedule, punch, payroll, identity or permission record was edited during implementation.

## 11/17/2026 - Patrol route connection integrity (deployed; field acceptance open)

- Add property-first route setup, optional matched posts, active-client validation, and visible incomplete configuration before activation.
- Protect versioned route saves with exact request receipts, expected-version checks, explicit result/readback states, and no automatic mutation retry.
- Recheck current published assignments and prevent a later version of the same route from silently combining with retained earlier work.
- Preserve all live routes, schedules, punches, payroll, report records, permissions, and historical assignments. Both coordinated software migrations are applied and verified at 465 ledger entries; no guessed MG mapping or assignment changes were included.
- Add exact 463/464/465-entry release phases and immutable source/ledger admission, preserving the 462-entry predecessor. Expected state from a rollback rehearsal is labeled separately from observed production and must be matched by the fresh release gate.
- Verify the generated SygShift rollback batch with 74 native checks. Protected data checks cover full counts and a bounded 128-row cohort per table, not all content; security/catalog and prior-ledger checks remain strict. Register baseline/artifact tests in the release gate, and retain signed-in acceptance as pending despite the approved anonymous-boundary fallback. See `docs/changelogs/CHANGELOG_2026-11-17_PATROL_ROUTE_BUILDER.md`.
- Release source `20582b7378c07b15283892fe63ead80d6548b035` passed exact-candidate and GitHub push workflow `44155873858`, then deployed as Worker `0819cdf2-eb09-49fc-9539-5a33c457242e` with no rollback. Root/login/health/readiness returned 200; all 12 readiness checks passed, failures remained zero and the natural runtime advanced on that source at `2026-11-17T19:27:54.523Z`.
- Preserve the separately captured actual 465-entry baseline, SHA-256 `ab9f7bea266da232cb5c0b323c79448fc00c29ed2f990777f284e13f35ea3f6d`. The approved anonymous fallback was used; no candidate Version URL or post-release authenticated UI acceptance is claimed. MG mappings remain with Operations, followed by real-device Guard/Operations/client verification.

## 11/12/2026 - Complete Time Off history and verified context

- Replaced the Time Off page's capped client-side history/search with a bounded authenticated keyset reader, exact server counts and independent request-ID lookup. Other request tabs and all mutations remain unchanged.
- Preserved original approvals, early-return/cancellation receipts and historical timezone facts. Unverifiable historical action context leaves the record visible with HR guidance and no unverified Cancel/End action.
- Verified 47 native database checks, 134 focused application/session tests, 13 browser checks and desktop layouts. No leave, credential, permission, schedule, punch or payroll record was changed. Full candidate and production verification remain required; see `docs/changelogs/CHANGELOG_2026-11-12_TIME_OFF_HISTORY.md`.

## 11/12/2026 - Operational email delivery integrity

- Added recipient eligibility and current-address verification, immutable per-recipient delivery outcomes and guarded retry/finalization across the five operational lanes. Recovery, invitations and manual-password paths remain separate and unchanged.
- Installed the reviewed additive migration after 108 native checks, full application checks and 42 clock regressions. Exact source `2574c782571244f7dde00043def46a57da8a979b` passed GitHub, deployed, and completed a verified empty-claim cutover plus healthy post-activation natural cycle. See `docs/changelogs/CHANGELOG_2026-11-12_OPERATIONAL_EMAIL_RECIPIENTS.md`.

## 11/09/2026 - Manual password release closeout

- Deployed the chosen, non-expiring password workflow and independent next-login change checkbox, retaining current Admin verification and all employee access, Guard MFA, timekeeping and payroll boundaries.
- The owner completed the designated Test McTester assignment and personal-change flow and confirmed both apps. Authoritative receipts verified completion; Guard/access/permission fingerprints stayed unchanged. No other employee password operation or company-wide campaign was activated.
- Released direct verification/retry for an Admin password-status read, the narrow published-vacancy retirement repair, and the report iframe error-capture correction. Both exact-SHA hosted checks passed, and final production health/readiness and natural-runtime checks passed.
- Final Worker version: `9d275e99-6f25-4f86-82de-0abcc0b4553c`; Sygilant Pages: `3d83f187-8685-4f9e-9c3b-c687f85e6ecd`. Full evidence, limitations and rollback: `docs/changelogs/CHANGELOG_2026-11-09_MANUAL_PASSWORD_CLOSEOUT.md` and its matching Desktop copy.

## 11/09/2026 - Terminal coverage open-state consistency

- The natural-cycle check exposed the existing capacity normalizer reopening a retired empty vacancy. Added a separate forward correction; did not rewrite the earlier migration or weaken the published-schedule guard.
- Matched terminal coverage identity now keeps only an unassigned generated vacancy closed; the one existing shift write follows case closure in the same transaction. Ordinary capacity calculations and assigned replacements remain unchanged.
- Fifty-four integrated native PostgreSQL checks include the actual normalizer, guard and retirement routine. A rollback rehearsal preceded production application, and the reviewed 457-entry baseline preserves all prior migration history. Final natural-cycle and exact-candidate app verification remain required.

## 11/09/2026 - Published coverage retirement and release reconciliation

- Repaired the pre-existing operational-alert cleanup failure by respecting published-shift immutability: only the live open flag closes on an expired, unassigned published vacancy. Draft cancellation and assigned replacement protections remain intact.
- Thirty-four native PostgreSQL checks passed. A complete rollback-only production rehearsal preceded the exact-source-fenced forward migration; the next natural minute cycle restored readiness with no manual cron invocation.
- Installed the four manual-password foundation/boundary migrations atomically with default-off controls, preserving all 82 account settings and existing migration history. No credential or email operation was performed.
- Captured the reviewed 456-entry cross-repository migration baseline, preserving the prior 450 entries and admitting only the previously approved early-return entry, four password entries and the retirement repair.
- Full pre-release tests passed 2,556 application checks and 42 desktop/mobile clock checks; the final exact-candidate gate remains mandatory before release. Details are in the two dated November 9 changelogs.

## 11/09/2026 - Explicit Admin-set employee passwords

- Added the canonical, no-email Admin-selected password operation with optional next-login change and no credential expiration.
- Preserved role, MFA, suspension, scheduling, clock-in and payroll boundaries; the provider affects only the selected employee's existing sessions.
- Added once-only writes, transaction-bound non-secret receipts, explicit uncertain-outcome recovery and cancellation fences.
- Repaired stale operation-marker compatibility with later ordinary password recovery and added exact-employee canary narrowing.
- Verified 24 combined native PostgreSQL scenarios, 22 standalone canonical scenarios, 75 focused interface/Worker tests and six release-artifact tests before the full release gates. Production activation remains subject to the recorded coordinated release checks and the approved Test McTester canary.
- Details: `docs/changelogs/CHANGELOG_2026-11-09_ADMIN_SET_PASSWORD.md`.

## 11/06/2026 - Started Unpaid Leave Early Return

- Added a separate server-timed End leave now action for eligible in-progress unpaid hourly/flex leave. Original approved request, used prefix and approval evidence are retained; the unused remainder becomes available without assigning a shift.
- Connected the effective interval to assignment validation, week-copy eligibility, new-request overlap, shift-presence eligibility and receipt-only attendance projection. Existing unaffected date-only attendance output is preserved.
- Independent reviewer/MFA, salary/paid/unknown-classification, saved timezone, HR-linked and locked-payroll protections remain. No identities, permissions, logins, punches, payroll or published schedules are changed.
- Native PostgreSQL, actual-component phone/failure/retry, full application/clock, guarded rollback rehearsal and exact-commit release gates are required. See `docs/changelogs/CHANGELOG_2026-11-06_STARTED_LEAVE_EARLY_RETURN.md` and the final release receipt for completed verification and live activation status.

## 11/06/2026 - Routine Reinstatement Database Ownership Baseline

- Added a separate 450-entry ownership manifest for the approved Sygilant routine-reinstatement migration, verified against its exact committed source and a read-only production ledger capture after activation.
- Preserved the previous 449-entry and 447-entry manifests, all previous ledger/source fingerprints, and existing historical reconciliation debt. No replay, changed gate rule, or new exception is authorized.
- Clarified the existing central Security Center documentation: routine reinstatement preserves valid credentials and current reviewed access; explicit security recovery remains a distinct credential-replacement process. Neither restores revoked sessions or removed permissions.
- This is metadata and documentation only: no SygShift application, login, schedule, clock, payroll, or Worker deployment. The governed source/clock/build/CI checks remain required; see `docs/changelogs/CHANGELOG_2026-11-06_ROUTINE_REINSTATEMENT_DATABASE_OWNERSHIP.md` and the final operator receipt.

## 11/05/2026 - Shared Admin Preview Database Ownership Baseline

- Added a separate 449-entry ownership manifest for the two approved Sygilant Admin-preview migrations, verified from the exact committed owning source and read-only production ledger after activation.
- Preserved the previous 447-entry manifest, all prior ledger/source fingerprints, and historical reconciliation debt. No bulk replay, changed gate rule or new exception is authorized.
- This is metadata only: no SygShift application, login, schedule, clock, payroll or Worker change. The governed source/clock/build/CI checks remain required; see `docs/changelogs/CHANGELOG_2026-11-05_ADMIN_PREVIEW_DATABASE_OWNERSHIP.md` and the final operator receipt.

## 11/05/2026 - Approved Time Off Cancellation Candidate

- Added independent MFA-reviewed cancellation of future unused hourly/flex approved leave, with a separate append-only receipt and original approval/submission retained. Salary, used leave, HR-linked cases and locked payroll require explicit reconciliation rather than automatic changes.
- Preserved the existing pending self-withdrawal, assignment guard, effective permissions, payroll, punches and published schedules. Cancellation refreshes schedule/availability data but never assigns a shift or resets selected weeks.
- Focused data/component 32/32, native PostgreSQL 35-check lifecycle/concurrency regression, and 8/8 mobile actual-component browser checks passed. The cancellation-only clone passed the complete release verification (404 files / 2,519 tests plus one intentional skip, governance, 42/42 Time Clock browser checks, fresh production builds and no known production dependency vulnerabilities). Exact-commit push/hosted verification and production activation remain pending. See `docs/changelogs/CHANGELOG_2026-11-05_APPROVED_TIME_OFF_CANCELLATION.md`.

## 11/02/2026 - Employee Own-Time MFA Routing Repair

- Traced the widespread Time & Attendance checkpoint to the employee-own-time accessor calling the MFA-only team/payroll v2 endpoint. Production direct-RPC failures and a read-only AAL1 guard probe reproduce the exact rejection; general health/readiness remain healthy.
- Routed own-time reads to the existing authoritative self-authorized calculator, retaining the shared parser, payroll category normalization, employee filtering and summaries. Protected team/payroll v2 and its MFA requirement are unchanged; no server permission or assurance policy is weakened.
- Added real data-accessor and actual Command Center/My Time/Identity Host regressions for factorless employees, historical dates/background refresh, own-row isolation, failure handling and unchanged protected team denial.
- Preserved dates, effective punch calculations, DST/overnight instants, breaks, categories and weekly allocations. No database, account, identity, factor, role, permission, schedule, punch, payroll or report record is changed. Optional review-row training/classification annotations may be absent when the existing own-time payload omits v2-only enrichment; underlying hours/status and recent-punch training labels remain authoritative.
- Release evidence, the existing release fallback, remaining human confirmation and this presentation limitation are tracked in `docs/changelogs/CHANGELOG_2026-11-02_TIME_SELF_SERVICE_MFA_REPAIR.md` and the operator closeout. Do not infer production deployment from this candidate entry.

## 11/02/2026 - Login Instructions and Auth Directory Compatibility

- Verified that one provider-incompatible infinite Auth ban caused the shared Admin user lookup to fail before new login creation. Welcome delivery, the target record, and password policy were not the cause.
- Applied one audited, fingerprint-gated finite-ban compatibility repair while preserving the account's independent disabled state and every other protected Auth/access field. The real directory request now returns 200 instead of 500; migration history remains at 442 entries.
- Added safe stage/request references, request-local Auth lookup failure memoization, batch/response validation, duplicate-send prevention, truthful acceptance copy, and account readback after both outcomes. No real invite or password reset was used for testing.
- Added a release-only finite-ban check and documented the managed Auth timestamp invariant. The operational renderer defaults to rollback and uses exact transaction-local write checks, not expensive history scans or global employee-activity comparisons.
- Full application checks, focused invite tests, desktop/phone browser checks, nine renderer unit checks and sixteen isolated PostgreSQL scenarios pass. Application promotion remains separately gated and is not inferred from the applied data repair.
- Details, privacy boundaries and remaining human-send/release confirmation: `docs/changelogs/CHANGELOG_2026-11-02_LOGIN_INSTRUCTIONS_AUTH_COMPATIBILITY.md`.

## 11/02/2026 - Identity Verification Lifetime and Authority Errors

- Bound shared verification checkpoints and retries to the originating client, authenticated user/provider session, page, access generation and request ID. Sign-out/account/navigation changes cancel stale prompts; same-session refreshes and genuine protected-action MFA remain supported.
- Separated two actual Worker permission denials from MFA-required responses without changing authorization or assurance requirements. Preserved ambiguous legacy SQL verification behavior and existing enrollment/security-key management.
- Added coordinator, rendered Host, late verification-method, Shell lifecycle and isolated desktop/mobile browser regressions. No styling, employee account, MFA enrollment, operational record or database migration is changed.
- Reviewed the already released newer Sygilant factual-report migration and added a separate 442-entry ownership baseline after proving all prior ledger/source fingerprints unchanged. Existing historical exceptions and the old baseline remain intact.
- Exact release evidence and remaining signed-in confirmation limitations are tracked with `docs/changelogs/CHANGELOG_2026-11-02_IDENTITY_VERIFICATION_LIFETIME_REPAIR.md` and the operator closeout. Do not infer production deployment from this source-candidate entry.

## 10/31/2026 - Time-Correction Effective-Permission Repair

- Repaired the newer correction RPC's obsolete primary-role gate, restoring reviewed effective time-management/manual-edit capabilities while retaining mandatory MFA and direct-deny semantics.
- Preserved all correction validation, pending decisions, original punches, append-only audit and function security metadata. No identities, grants, roles, sessions, schedules or payroll records changed.
- Added an isolated native PostgreSQL authorization/correction/void regression and source contract guards. The exact production rollback rehearsal and atomic one-migration activation passed; the reviewed ledger advances from 440 to 441 with prior entries unchanged.
- Verified the installed authorized/MFA and denied/non-MFA paths with read-only NULL-event probes. The existing deployed DST application is retained; no Worker or browser update is needed for this database-only correction. Full source release gates remain part of the reconciled main-candidate process.
- Details and preservation boundaries: `docs/changelogs/CHANGELOG_2026-10-31_TIME_CORRECTION_PERMISSION_REPAIR.md`.

## 10/31/2026 - Daylight-Saving Scheduling and Manual Time Safety

- Added offset/elapsed-duration context and actor/snapshot-bound confirmation for supported repeated-hour schedule entry; unsafe first-occurrence reinterpretation stops before mutation.
- Preserved exact original/recommended instants and added explicit first/second choices for manual time and corrections. Skipped times fail without writes; pending saves keep submitted context.
- Added DST payroll reconciliation and existing-clock protection tests, valid midnight entry, and the reviewed v2 baseline for the already-applied Sygilant receipt migration.
- No clock route, published schedule, source punch, payroll policy/calculation, rate, permission or database migration changed. Full release gates and remaining limitations are in the dated DST changelog.

## 10/31/2026 - Shared Database Retry Safety

- Audited the effective shared-database function catalog after the overnight report retry storm. Reviewed and atomically corrected another 46 functions / 75 deterministic rejection clauses without changing business conditions or security metadata.
- Preserved earlier migration entries and the selected incident report/history fingerprints; added a service-only read-only probe that measured the existing eight-second PostgREST statement timeout without changing it.
- Added effective-definition and source guards plus an actual PostgREST 14.5 regression using a synthetic, disposable database. Sixty conflict requests produced sixty rollbacks while twenty access probes succeeded.
- Added an inert report-only coordination class for the separately governed Sygilant rollout; it does not replace authentication or alter Time Clock, payroll, schedules or SygSphere.
- Technical details, boundaries and rollback rules: `docs/changelogs/CHANGELOG_2026-10-31_SHARED_DATABASE_RETRY_SAFETY.md`. App deployment remains subject to exact-source release verification and runtime evidence.

## 10/29/2026 - Emergency Access Revocation Control Plane

- Replaced the misleading browser-direct login toggle in the release candidate with one SygShift-owned emergency access workflow for verified state, full revocation, and controlled restoration.
- Added fail-closed database markers, session epochs and tombstones, idempotent operation receipts, append-only event evidence, exact permission and recent-MFA checks, self/final-recovery-admin protection, and source-safe restoration.
- Added Worker orchestration for supported Supabase Auth password rotation, provider ban/unban, recovery-link delivery, provider/session verification, and durable partial results. Provider or delivery failure leaves the account blocked and retryable; it never re-enables access as compensation.
- Added a deliberate User Accounts workflow requiring an exact username, written reason, preservation acknowledgment, and stable operation identifier. The interface distinguishes completed cleanup from access that remains active and never reports an unverifiable operation as successful.
- Preserved employment, identity, roles, permissions, schedules, assignments, punches, time corrections, payroll, licensing, clients, documents, MFA factors, and historical audit records. Restoration does not revive old passwords, sessions, trusted devices, or shared sessions.
- Added forward migration `20261029225323_emergency_access_revocation_control_plane.sql`, rollback-only database regression coverage, fingerprint-gated atomic activation tooling, Worker authorization/provider/failure-path tests, browser contract guardrails, and rendered User Accounts interaction tests.
- Final candidate verification passed 387 application test files / 2,275 tests with one intentional skip, 189 release-control tests, the 42-check desktop/mobile Time Clock matrix, exact toolchain/type/lint/build/static-asset gates, and the generated rollback-only production database rehearsal with no retained candidate object, fixture, Auth session, refresh token, or ledger row.
- The clean-checkout gate exposed and repaired an account-handoff race that could momentarily reuse the prior employee's Schedule URL range. Schedule queries now remain paused until both the selection state and URL belong to the active account; repeated date-retention regressions pass.
- Captured a fresh 421-entry production migration baseline before activation. All 399 identities and 534 owning sources from the prior reviewed baseline remain byte-identical; the 22 later Sygilant release entries reconcile to 19 current default-chain sources plus three exact canonical-HR bundle ledger hashes. The new emergency migration remains unapplied in that baseline.
- Pushed exact source `27b203420391865a3d73568b4aaac12984954a88`; GitHub Actions run `40976027648` completed both CodeQL job `123804148736` and exact-candidate quality job `123804148950` successfully.
- Activated only fingerprint-gated migration `20261029225323` through atomic artifact SHA-256 `41a510b37c0bd9a90024329a1b0db6c9cd9cb50dfbc7bf094afe113fd9d4b1e8`. The live ledger advanced from 421 to 422 with one exact stored source statement whose SHA-256 is `f9bc9d56659662adaa8ec42fcebfa4412be00d890f57d44c0b19c80eda0a0335`.
- Both installed rollback-only SQL regressions passed without retaining their synthetic employee, Auth, session, schedule, punch, payroll, or operation fixtures. The generated post-activation ownership manifest preserved every earlier ledger identity and owning-source checksum and added only the reviewed emergency-access version.
- Committed the reviewed post-activation evidence as `3cc2a31eb69b028e73d047e3b3af96b18f72f25d`; GitHub Actions run `40978594959` completed exact-candidate job `123812664367` and CodeQL job `123812664695` successfully.
- Released exact source `3cc2a31eb69b028e73d047e3b3af96b18f72f25d` as Cloudflare Worker `02ee56ae-7692-4072-a4e2-fbf1c071a1da`, retaining `51ceb2bb-f759-421c-bc53-1927d5cbe3b0` as the rollback floor. Promotion was unambiguous, required no rollback, and the first natural full scheduled cycle completed at `2026-10-30T00:29:59.065Z` on the exact source with zero consecutive failures.
- Independent production checks passed for root, login, health, readiness, exact User Accounts asset parity, signed-out 401 enforcement, and zero retained emergency or synthetic regression records. No signed-in SygShift browser session was available for a final manual Admin-page read; the exact deployed bundle, protected endpoint boundary, rendered interactions, Worker tests, installed database contracts, and rollback-only production regressions were verified without changing a real account.

## 10/23/2026 - Required-Action Checkpoint Resilience

- Corrected the older AppShell policy flaw that converted any required-action detail-query failure into a positive blocking checkpoint and replaced the employee's verified workspace.
- Kept authentication, session, MFA, effective-permission, route, Worker, and database enforcement fail-closed while allowing a secondary metadata outage to degrade to a warning and Retry action.
- Added an eight-second cancellation-aware checkpoint deadline, preserved cached verified blocks across failed refreshes, and cleared employee-scoped checkpoint cache data on sign-out/account change.
- Added regressions for transport failure, recovery, true blocking, cached blocking, timeout/abort, signal forwarding, and cache teardown. No database, employee, schedule, timekeeping, payroll, permission, message, notification, or audit record changed.
- Complete verification and production status are recorded in `docs/changelogs/CHANGELOG_2026-10-23_REQUIRED_ACTION_CHECKPOINT_RESILIENCE.md`.

## 10/20/2026 - Main Release Governance and Candidate Safety

- Added a versioned, executable Git pre-push gate for `main`. It requires one clean fast-forward candidate, verifies it from a detached worktree, installs locked dependencies, audits production dependencies, runs the complete SygShift release verification, and rechecks source/remote state before Git can push.
- The gate now fails closed for dirty or mismatched source, branch deletion, non-fast-forward history, an earlier queued/running `main` **push** quality run, unavailable GitHub Actions status, concurrent local verification, and a remote change during validation. It uses bounded active-run pagination instead of treating a crowded history as a pass, streams command output while retaining bounded failure diagnostics, and gives candidate commands an explicit allowlisted environment and isolated runtime directories.
- Pinned the GitHub workflow to reviewed action commits and `ubuntu-24.04`, preserved all-path coverage, queues rather than cancels same-ref work across push, scheduled, and manual triggers, verifies the exact checked-out SHA and hook mode, installs Chromium, and runs the full candidate gate. The local environment isolation reduces accidental credential exposure but is not a security sandbox for files readable by the invoking user.
- Closed the Worker promotion race: after candidate validation and final production health checks, deployment now rechecks exact clean source before changing production traffic. The regression proves an uploaded candidate cannot be promoted if `origin/main` advanced.
- Added a dedicated Time Clock release runner with one loopback-only, OS-assigned-port Vite fixture; bounded startup, warmup, browser execution, process-tree termination, signal handling, and cleanup; and an exact 21-desktop plus 21-mobile Chromium matrix. It no longer inherits unrelated Playwright servers or relies on shell-launched package-manager shims.
- Added contract, lock, hook, race, environment-sanitization, runner-lifecycle, partial Windows worktree-cleanup recovery, and output-streaming tests. The gate verifies that Git fully unregistered a candidate before its guarded long-path filesystem fallback may remove the controlled temporary root; uncertain registration, process termination, or cleanup still quarantines the exact paths and locks.
- The final local `pnpm release:verify` passed 378 Vitest files plus one intentional skip, 2,204 application tests plus one intentional skip, all 174 release-governance tests, all 42 mandatory Time Clock browser checks, both production builds, and both static-asset contract checks.
- No application feature, database migration, employee record, schedule, timekeeping record, Cloudflare deployment, or production configuration was changed.
- GitHub API evidence confirmed that `main` is currently unprotected (the branch-protection endpoint returned `404 Branch not protected`). This change intentionally does not impose a PR-only workflow without owner approval; required checks, force-push/deletion protection, and bypass policy remain an external GitHub-owner action. The local/repository controls are defense in depth and do not claim to replace that server-side boundary.

## 10/19/2026 - Overnight Database Stabilization

- Captured and verified a protected native production application backup and complete definition/migration snapshots; successfully restored the archive into an isolated local PostgreSQL database.
- Installed seven fingerprint-gated HR/import SQL corrections and verified their functional regressions. The identity-backfill temporary-table lint finding is verified contextual noise; its production gate remains closed.
- Installed four timekeeping planner/collection repairs with exact ordered-payload and payroll preservation regressions. A measured concurrent covering index then reduced installed maximum probes to 5.370/5.149 seconds under the unchanged eight-second ceiling; all thirteen fresh integrity checks passed. Load variance remains monitored.
- Installed timestamp-only shift audit suppression, three narrow authorization corrections, and scoped urgent employee sick/call-off access during maintenance. Installed workflow, security, recovery and rollback-cleanup checks passed. Ten forward versions bring the ledger from 366 to 376; no application was deployed.
- Notification terminal-state changes remain an isolated tested database/browser/Worker candidate. Existing browser compatibility, normal readiness and authenticated canary requirements must pass before activation.
- Recovered owning migration sources and recorded unresolved history equivalence without altering applied history. Full stage status and production identifiers are maintained in the overnight work-order report and dated stabilization changelog.
- Production application release remains gated while the approved read-only maintenance window prevents a fresh scheduled full cycle. No readiness or maintenance gate is bypassed. Jordan's latest instruction revokes automatic shutdown; leave the computer running.

## 10/19/2026 - Automatic Scheduled Recovery and Release Safety

- Added a Durable Object coordinator design that persists the scheduled circuit across minute invocations, serializes work with renewable expiring leases, and skips cooldown/overlap cycles before they contact Supabase.
- Added a strictly read-only recovery path that checks maintenance status without starting any mutating scheduled lane and requires two successful recovery cycles before a later, separately leased invocation may resume full work.
- Added degraded readiness for missing, open, recovering, or stale coordinator state without creating another direct Supabase probe during an outage.
- Added a production release gate for baseline Worker/upstream checks, exact clean `origin/main` source, the complete local gate, mandatory Time Clock browser checks, a fresh post-Playwright production build, candidate upload/check when a Version URL exists, exact promotion, repeated verification, and exact-version rollback when upstream remains healthy.
- Documented a mandatory two-step release for new Durable Object/configuration lifecycle state: deploy and verify the behavior-neutral bootstrap first, then release dependent behavior with the verified bootstrap as the rollback floor.
- Released through a separate lifecycle bootstrap and rollback-protected operational promotion. Production readiness is healthy, the scheduler is `closed`, and the latest full cycle is owned by operational commit `54d021cd85e137739d5db33c9cf7418b613bf4d0`. Exact release identifiers and verification results are recorded in `docs/changelogs/CHANGELOG_2026-10-19_AUTOMATIC_RECOVERY_AND_RELEASE_SAFETY.md`.

## 10/19/2026 - Secure Access Incident Recovery

- Restored production after a project-wide Supabase data-plane outage left keyed Auth, REST, Storage, session-context, and required-action checks unavailable while Cloudflare health and readiness remained healthy.
- Contained recovery by temporarily pausing the minute cron, restarted the Supabase project, verified the authenticated workspace and **Messaging connected**, then restored the intended `* * * * *` trigger.
- Confirmed from Cloudflare telemetry that all nine outage-window scheduled failures stopped at the first `service_run_timekeeping_automation` RPC with an eight-second `504` timeout; downstream lanes did not run, and the final pre-outage cycle showed no backlog.
- Preserved the current source/database release and every employee, schedule, timekeeping, payroll, identity, message, notification, and audit record. No migration, rollback, or source-data correction was performed.
- Post-restart database health showed 26/60 connections, zero blocked or idle-in-transaction sessions, and normal session/checkpoint/SygSphere query timing. Root, health, readiness, authenticated secure access, and six consecutive restored scheduled cycles passed with no containment event.
- Complete incident evidence and the remaining provider-log limitation are recorded in `docs/changelogs/CHANGELOG_2026-10-19_SECURE_ACCESS_INCIDENT_RECOVERY.md`.

## 10/19/2026 - SygSphere Message Acknowledgment

- Added explicit, idempotent acknowledgment for group/channel instructions without adding events to the message stream or treating a view/read receipt as acknowledgment.
- Added a dedicated forced-RLS private relation behind the existing participant-gated SygSphere request boundary. Removed participants cannot fetch identities or acknowledge, and clients have no direct table/private-helper access.
- Preserved all historical check-mark reactions as ordinary visible/removable reactions. Editing an instruction clears its earlier acknowledgments while preserving and auditing the message revision.
- Added mobile/desktop action, count, identity, failure/retry, reload, multiple-user, direct-chat, channel, membership, edit, and security coverage.
- Rehearsed both installation and exact-function forward recovery against linked production under outer rollback transactions; both passed with no ledger or schema residue. The isolated history dry run selected only migration `20261019130405`.
- Applied and ledgered migration `20261019130405`, passed the installed rollback-only regression, preserved all 14 historical check-mark reactions, and left zero acknowledgment or acknowledgment-audit test rows. The changed SygSphere functions have zero database-lint errors and both Supabase advisors report zero errors.
- Released source `9a185e2bcd59697d3443f6f7e545916ba91a3d41` as Cloudflare Worker version `3909afa1-b032-4505-ad55-e61329e55336`. Both Worker origins passed health, readiness, exact-asset parity, and authenticated no-write UI verification.
- Released the separate Sygilant client from source `e18141fa9b414f139b0bf99d6227fc5a4acfb2f8` as Pages deployment `1ecfbbe9-ac17-4ce4-bd22-89c946f15808` after the shared backend was active. The custom and immutable origins returned `200` on the required routes, and authenticated UI verification confirmed the compatible group/channel controls without creating an acknowledgment.
- Pre-release source fallback is `rollback/pre-sygsphere-message-acknowledgment-20261019`; database fallback is the forward-only recovery at `supabase/recovery/20261019130406_sygsphere_message_acknowledgment_recovery.sql`, which preserves evidence while restoring the prior API functions.
- Full verification and production identifiers are recorded in `docs/changelogs/CHANGELOG_2026-10-19_SYGSPHERE_MESSAGE_ACKNOWLEDGMENT.md`.

## 10/19/2026 - My Time and Schedule Date Selection Retention

- Preserved historical My Time and Schedule selections independently for the signed-in session across app navigation, browser-tab switching, visibility refresh, and background data refresh.
- Defaulted to the current period only when no valid saved selection exists, kept Today/current-period controls intact, and cleared account-scoped state on sign-out or account change without changing schedules, punches, payroll, permissions, or timezone policy.
- Passed the complete quality gate and mandatory Time Clock matrix, then released implementation `7350f1e` through source checkpoint `3dc8007` and Cloudflare Worker version `6222fdac-24b7-43f7-80bf-bbd14b47ba78`.
- Both production origins passed health, readiness, exact-asset parity, and authenticated historical-range verification. The independent source fallback is `rollback/pre-date-selection-retention-20261019`.

## 10/18/2026 - Payroll Hours Reconciliation Repair

- Separated operational workday totals from payroll allocation slices so employee detail, hours breakdown, and
  scheduled variance retain complete overnight occurrences while payroll keeps the configured Sunday-midnight split.
- Repaired Team Attendance range pairing around the occurrence assignment anchor and aligned its totals with
  canonical occurrence rounding; next-day closing punches remain attached to the workday on which the shift began.
- Moved Clocked In, On Break, and current location to the protected live roster in Team Attendance and the Time
  Command Center; selected-range first/last punches are now labeled as historical workday evidence.
- Alejandro's October 4-17 contract now reconciles to 1,445 operational minutes / 24.08 hours against 24.00
  scheduled / +0.08 variance, while payroll intentionally retains 1,205 minutes in that range and 240 next period.
- Preserved original and adjusted punches, correction history, identity records, schedules, locked payroll,
  allocation policy, pay rates, and payroll submission controls. Incomplete pairs remain explicit exceptions.
- Added forward migration `20261018225038` and additive overtime-parity follow-up `20261018231406`, rollback-only
  SQL coverage, and application regressions for boundaries, partial-week overtime context, Sunday allocation,
  DST, adjustments, breaks, incomplete pairs, rounding, live status, and export preservation. The combined SQL
  suites passed against the linked schema inside one rollback-only transaction with no fixture or migration residue.
- Applied both production migrations and reran both rollback-only SQL suites. Alejandro remains at 1,445 operational
  minutes with a 1,205 + 240 payroll allocation, three complete segments, no incomplete punch, and a final clock-out.
- Full validation passed 374 files / 1 skipped and 2,154 tests / 1 skipped, strict TypeScript, zero-warning lint,
  production build, static-asset contract, and the 44/44 desktop/mobile Time Clock and Time Maintenance matrix.
- Released source `491a72f` as Cloudflare Worker `f2132e95-c5fb-4d02-be01-68021b672af4` through deployment
  `75639a73-dff3-4443-87de-fc1528146804`; both production origins passed root, login, health, and readiness checks,
  the same-origin shared-session probe returned the expected `204`, and all nine entry assets matched exactly.
- Rollback checkpoint: `rollback/pre-payroll-hours-reconciliation-20261018` at `dac0819`. See the full changelog for
  root cause, reconciliation evidence, migration hashes, test coverage, and rollback details.

## 10/11/2026 - Secure Access and Scheduled Work Containment

- Traced the production `Checking Secure Access...` stall to Supabase/PostgREST pool exhaustion amplified by
  overlapping minute-triggered Worker branches and contained the incident by temporarily removing the cron trigger
  before restarting Supabase. Production application, health, readiness, and shared-session responses recovered.
- Made no database migration, schema change, data repair, or destructive record operation during containment;
  employee, schedule, timekeeping, payroll, notification, audit, and active clock-in history were preserved.
- Added a 12-second secure-access deadline, explicit retry state, transient-session preservation, fail-closed
  invalidation rules, generation-based cancellation, isolated shared-client activation, and inactive-client event
  filtering so stalled or late authentication work cannot trap the shell or cancel a successful handoff.
- Replaced scheduled fanout with one serialized, budgeted pipeline: critical timekeeping and its notifications run
  first, each RPC has an 8-second deadline, the complete database lane has a 45-second budget, transient failures
  open a per-run circuit breaker, push completion is serial, and storage/recovery work honors the same abort signal.
- Preserved final signature objects across ambiguous commit timeouts, prevented accepted email from being resent
  when only best-effort audit logging fails, and moved availability recovery to bounded 15-minute batches.
- Final focused authentication (68/68), scheduler/push (72/72), and release-guard (16/16) regressions passed. Full
  `pnpm check` passed 370 test files / 1 skipped and 2,135 tests / 1 skipped, strict TypeScript, zero-warning lint,
  production builds, and the static-asset contract. The mandatory desktop/mobile Time Clock workflow passed 42/42,
  followed by a fresh production build. Independent final review found no remaining P0, P1, or P2 blocker.
- Promoted source `265e9d4` and deployed Cloudflare Worker version
  `db86f26d-7bec-4528-8007-027fc88ae53c` through deployment
  `5d9aab38-3672-4f71-820e-a5b9a5c1ee00`; the intended minute trigger was restored by the deployment.
- Production root, login, health, and readiness returned `200`; the same-origin unauthenticated shared-session probe
  returned the expected `204`, all six entry assets matched the verified build byte-for-byte, and the complete login
  form rendered in the live browser. Four consecutive coordinated cron cycles, including the five-minute attendance
  safety pass, completed in approximately 3.8 to 4.9 seconds with no exception or multi-minute overlap.
- Release-candidate record:
  `docs/changelogs/CHANGELOG_10-11-2026_SECURE_ACCESS_AND_SCHEDULER_CONTAINMENT.md`.

## 10/11/2026 - Shared-Session Outage Hardening

- Diagnosed the production outage path as Supabase connection-pool acquisition timeouts reaching
  `POST /api/v1/auth/shared-identity/session` as retryable `503` responses.
- Repaired the Worker so transient network, `408`/`425`/`429`, and upstream `5xx` restore failures preserve the
  protected HttpOnly session cookie and return `Retry-After`, while confirmed `204`/`401`/`403`, invalid envelopes,
  and explicit sign-out retain their destructive behavior.
- Added one-request-per-cycle browser recovery with capped exponential jitter, `Retry-After` support, and success
  cancellation; deterministic contract/configuration failures do not enter a retry loop. The active AppShell and
  Supabase client remain mounted during transient restore or session-context failures.
- Preserved rotated single-use refresh tokens by returning the newly encrypted protected cookie when downstream
  verification temporarily fails, and stopped Login and Account Security from signing out on transient context
  failures by presenting an explicit retry state.
- Added regressions for the observed PGRST003 connection-pool path, strict refresh rotation continuity, auth
  upstream failure, network timeout, staggered backoff, terminal responses, non-retryable contract errors,
  active-workspace preservation, and Login/Account Security recovery.
- Final verification passed 6 focused files / 75 tests; the full gate passed 369 test files / 1 skipped with 2,105
  tests / 1 skipped, strict TypeScript, zero-warning lint, production Worker/client builds, and the static-asset
  contract. The mandatory desktop/mobile Time Clock workflow passed 42/42, followed by a fresh production build.
- Independent final review found no remaining release blocker.
- Promoted source `bd48ed9` and deployed Cloudflare Worker version
  `dae186ae-f699-42f0-a30f-e01a18c9e6f2` through deployment
  `d2a71634-9ee0-478c-b645-778d1666b5c6`. Production root, login, health, and readiness all returned `200`; every
  readiness binding passed, all six entry assets matched the verified build byte-for-byte, the live login rendered,
  and repeated smoke traffic produced no Worker exception.
- No database migration, production configuration change, schedule, timekeeping, payroll, notification, or
  employee-data change was made.
- Full implementation and verification record:
  `docs/changelogs/CHANGELOG_10-11-2026_SHARED_SESSION_OUTAGE_HARDENING.md`.

## 10/08/2026 - Payroll Week-Boundary Allocation Without Timekeeping Rewrite

- Added versioned payroll-only allocation for worked occurrences that cross the configured Sunday 12:00 AM
  `America/Denver` workweek boundary. A Saturday 10:00 PM–Sunday 6:00 AM shift remains one Saturday schedule
  assignment and one canonical timecard, while payroll receives separate 2-hour and 6-hour week slices before
  break allocation.
- Preserved the existing schedule, punch/event chain, occurrence identity, operational work date, attendance,
  call-off, and internal timekeeping behavior. My Time payroll/week/pay-period totals, weekly overtime, payroll
  review, CSV/XLSX output, and future payroll integrations consume the derived allocation layer.
- Versioned the calculation as `elapsed_time_boundary_split` / `payroll-batch-v2`, configuration version 2,
  effective 10/08/2026. Existing locked `payroll-batch-v1` rows remain byte-for-byte historical records and own
  their complete occurrences; no prior batch, shift, punch, or assignment history is rewritten.
- Added allocation-aware locking and reconciliation, exact selected-range clipping, actual-week overtime context,
  DST-safe elapsed-time splitting, break attribution by elapsed interval, adjacent-week lock support, legacy-lock
  protection, and explicit fail-closed blockers for incomplete or mismatched allocation evidence.
- Preserved the detailed CSV's original first 24 columns and appended canonical-occurrence and allocation evidence.
  Official locked workbooks derive policy, week, and timezone from their stored rows instead of current live rules.
- Verification passed 369 test files / 1 skipped and 2,086 tests / 1 skipped, strict TypeScript, zero-warning lint,
  the production build/static-asset contract, and 46/46 desktop/mobile browser checks (including the mandatory
  42/42 Time Clock workflow), plus both linked-production rollback-only SQL
  regressions, unchanged canonical and locked-history hashes after rehearsal, and no new feature-specific database
  lint errors.
- Applied migration `20261008125500`, promoted source `10e4313`, and deployed Cloudflare Worker
  `1e0a20bd-c677-4b43-b995-6e1026f292d0`. Both production origins passed health/readiness, the exact new index
  assets were live, both installed SQL regressions passed, migration history was confirmed, and all canonical and
  locked-history counts and hashes remained unchanged.
- Full release record:
  `docs/changelogs/CHANGELOG_10-08-2026_PAYROLL_WEEK_BOUNDARY_ALLOCATION.md`.

## 10/08/2026 - Client Communications, Directory Search, and SygSphere Viewport Repair

- Added a searchable, paginated internal Client Communications workspace plus a Communications tab in each Client
  File and a protected return link from an associated SygSphere conversation.
- Kept SygSphere authoritative: the relationship stores no copied messages, files, receipts, or membership, never
  adds a participant, and never sends content to a client contact or future client portal.
- Added exact MFA-protected view/manage permissions on top of the live Client Files permissions, current SygSphere
  membership, the SygSphere release gate, and active-account checks. Role saves now normalize dependent permissions,
  and link/unlink history remains private and auditable.
- Scoped all Client Communications caches by employee and clears them on every identity teardown or account switch.
  A private forced-RLS request ledger also makes unchanged retries harmless and binds unlinking to the exact link
  generation, preventing delayed requests from resurrecting old links or retiring replacements.
- Repaired Client Directory search so the field keeps focus through result refreshes, and replaced SygSphere's
  DOM-shape-dependent height rule with deterministic route height ownership so only message history scrolls at the
  reported ultra-wide/short and high-zoom layouts.
- Traced the remaining live blank tail to absolutely positioned accessibility presence labels escaping a long
  conversation list. Conversation rows now contain those labels, the route is fixed to one dynamic viewport, and
  conversation/message scroll boundaries cannot move the page chrome.
- Verification passed: 368 test files / 1 skipped and 2,065 tests / 1 skipped, strict TypeScript,
  zero-warning lint, production builds, the combined 138/138 desktop/mobile Client Files, SygSphere, and mandatory
  Time Clock browser matrix, the final 84/84 SygSphere suite with an oversized real-shell inbox, and both linked-
  production rollback-only and installed migration regressions.
- Applied migration `20261008124500`, promoted source `380e1c2`, and deployed Cloudflare Worker
  `418bdcbd-ad37-41bf-95af-8acc75c07949`. Both origins passed health/readiness and exact six-asset verification;
  authenticated production checks confirmed Client search focus, Client Communications, and an `855/855` SygSphere
  document with long conversations/messages confined to their own scroll panes.
- Full release record:
  `docs/changelogs/CHANGELOG_10-08-2026_CLIENT_COMMUNICATIONS_SEARCH_AND_SYGSPHERE_VIEWPORT_REPAIR.md`.

## 10/08/2026 - SygSphere Upload and Inline Image Repair

- Corrected signed SygSphere and Patrol resumable uploads to use Supabase Storage's signed TUS endpoint.
- Restored the protected direct upload route for ordinary files through 25 MB while retaining resumable support
  through 100 MB and versioning resumable fingerprints away from stale authorizations.
- Added protected, lazy-loaded JPEG/PNG/WebP thumbnails inside chat messages with full preview, retry, download,
  responsive phone layout, and object-URL cleanup; Shared Files remains compact and on demand.
- Preserved current conversation-membership authorization, private no-store delivery, exact storage read-back, file
  validation, and audit boundaries. No migration or RLS change was required.
- The complete gate passed 365 test files / 1 skipped and 2,041 tests / 1 skipped. SygSphere passed 72/72 desktop and
  mobile browser checks, and the mandatory Time Clock matrix passed 42/42.
- Promoted source `7056a9f` to `origin/main` and deployed Cloudflare Worker version
  `c98f175c-39bf-484b-84cc-76b465b9ac9e`; health, readiness, fallback health, all six exact live assets, and a
  signed-in protected thumbnail/full-preview workflow passed in production.
- Full release record:
  `docs/changelogs/CHANGELOG_10-08-2026_SYGSPHERE_UPLOAD_AND_INLINE_IMAGE_REPAIR.md`.

## 10/07/2026 - Future Call-Off and Payroll Readiness Repair

- Restored next-day and nearest-later standard shift selection for employee and manager call-off reporting while
  preserving the server's existing early-clock enforcement.
- Excluded canceled, draft, and concurrent Dispatch duty records from call-off choices; corrected shift-date display
  to use each shift's time zone; and completed `unexcused` display, filtering, reliability, notification, and email
  handling.
- Removed empty payroll-summary employee/week placeholders, added server-reconciliation lock blockers and actionable
  Regular/EP/TRUEP classification guidance, and documented exact-minute rounding and status meaning in the workbook.
- Applied and recorded production migration `20261007182434`. Four rollback-only SQL regressions passed, including
  behavior fixtures for future call-offs and MFA denial.
- The complete gate passed 363 test files / 1 skipped and 2,030 tests / 1 skipped; the required desktop/mobile Time
  Clock Playwright matrix passed 42/42.
- Promoted source revision `1082ef7` to `origin/main` and deployed Cloudflare Worker version
  `2ba56ea0-fe80-4cef-9f3f-6b05cedaa06a`; production health, readiness, and exact live-asset checks passed.
- Attendance points, B'Nai site-responsibility scope, and live EP/TRUEP Site/rate activation remain deliberate
  decision boundaries and were not guessed. Schedule persistence checks passed without reproducing current loss.
- Full release record:
  `docs/changelogs/CHANGELOG_10-07-2026_FUTURE_CALLOFF_AND_PAYROLL_READINESS_REPAIR.md`.

## 10/07/2026 - Guard Notification Report Handoff

- Released SygShift notification inbox, live-notification, and push-click actions that open the exact related
  Sygilant dispatch call or supported report through the protected employee handoff.
- Added strict notification-category, record-reference, destination, official-address, session, access, and
  returned-destination validation. Invalid or mismatched actions fail closed with employee-safe recovery.
- Kept read state, acknowledgment, and required-action completion independent from navigation so opening related
  work cannot falsely complete an employee obligation.
- The complete gate passed 362 passing test files / 1 skipped and 2,020 passing tests / 1 skipped, plus strict TypeScript,
  zero-warning lint, production build, and the static-asset contract. The mandatory Time Clock desktop/mobile
  suite was previously verified at 42/42 and is not represented as a new 10/07 execution.
- Source `945f7500a00624a9cde64e26498928789df40df8` was promoted to `main`; the canonical `pnpm deploy` fresh build and
  static-asset checks passed, and Worker `d903f14a-be46-4d4c-813c-e5a4789e2b8f` is live on `app.sygilant.us`.
  GitHub **Security and release checks** run `37631489278` also completed successfully for that source.
  Health and readiness returned HTTP 200, all nine readiness checks were true, live HTML exactly matched the six
  fresh entry-asset references, and all six assets returned HTTP 200 to `HEAD` requests.
- The valid-origin anonymous launch returned HTTP 401 `authentication_required`, while an invalid origin returned
  HTTP 403. All four coordinated migration ledger entries matched their exact expected hashes, and all postflights
  passed.
  The ownership repair classified seven reports as five `untouched_dispatch_scaffold` plus two
  `edited_attested_dispatch_draft`, each with an immutable `author_reassigned` decision.
- The corrected rollback canary ended with `dispatch_incident_responder_ownership_rollback_canary_passed`; the
  separate read-only residue check returned `dispatch_canary_residue=0` and `report_canary_residue=0`.
- Authenticated Jordan Admin verification reached the Sygilant dashboard, the Market dispatch call, and its linked
  incident-report draft from SygShift. The final real-Guard notification, save/submission, and reviewer
  accept-or-reject ceremony remains open and is not claimed by this Admin smoke test. Final hosted cutover also
  remains open.
- Full record:
  `docs/changelogs/CHANGELOG_10-07-2026_GUARD_NOTIFICATION_REPORT_HANDOFF.md`.

## 10/06/2026 - Workforce Activity Report Employee Picker Repair

- Restored the grouped Workforce Activity report after a new payroll category
  exposed an unsafe wildcard shift projection, without reverting the existing
  call-off canonicalization safeguard.
- Added an independent, permission-protected employee roster so authorized
  report users can choose an employee even when that person has no activity in
  the selected period; the report never invents work history.
- Applied migration `20261006113000`, passed the full 359-file / 1,967-test
  gate, the 50/50 focused desktop/mobile Workforce Activity and Time Clock
  matrix, authenticated production verification, health/readiness, and deployed
  Worker `e85f0848-7615-45a4-9def-b7ea2f0eb5d9` from source `c4fe25b`.
- Release detail:
  `docs/changelogs/CHANGELOG_10-06-2026_WORKFORCE_ACTIVITY_REPORT_EMPLOYEE_PICKER_REPAIR.md`.

## 10/06/2026 - EP / TRUEP Payroll Classification

- Added Regular, EP, and TRUEP shift classifications with Regular as the
  default and an explicit per-Site enablement control; no Site is auto-enabled
  or inferred from its code/name.
- Preserved category through schedule copy, call-off/open coverage,
  replacements, and actual worked-time occurrences, with audited MFA-backed
  correction before payroll lock.
- Added separate category columns and totals across payroll review, CSV, XLSX,
  Site summaries, and employee detail while keeping overtime as a subset and
  leaving rates/legal allocation to Finance and Payroll.
- Hardened overnight/week-boundary, void, occurrence-repair, concurrency,
  permission-deny, legacy-lock, and salary-default handling. The linked
  migration/regression rollback rehearsal and independent review passed.
- Applied targeted migration `20261006130458`, pushed implementation commit
  `0792e12`, and deployed Cloudflare Worker
  `13556b9b-ef97-4e5b-b4ab-1fd85d37a31e`.
- Both production origins passed health/readiness, the live module exactly
  matched the fresh build, unauthenticated protected access remained rejected,
  and the freshly reloaded owner session rendered the authenticated workspace.
- Full verification and production release details are recorded in
  `docs/changelogs/CHANGELOG_10-06-2026_EP_TRUEP_PAYROLL_CLASSIFICATION.md`.

## 10/05/2026 - Call-Off Alert Lifecycle and Automatic Retirement

- Added one authoritative lifecycle for call-off alerts, notifications,
  coverage work, and retained audit history, including automatic retirement
  one hour after the scheduled shift ends.
- Reconciled production from 8 stale active call-off alerts, 59 stale
  actionable notifications, and 2 stale Patrol-review cases to zero without
  deleting any source or history row; call-off reports remained 15 and actions
  increased from 22 to 31.
- Added fail-closed Request Center and Time Operations handling, raw-write and
  claim-time guards, generation-safe reopening, Worker job isolation, and a
  rollback-only database lifecycle regression.
- Passed the linked production-schema rehearsal, exact-target dry run,
  installed SQL regression, 9-file / 101-test focused suite, full 1,949-test
  gate, and 42/42 actual-component desktop/mobile Time Clock matrix.
- Applied targeted migration `20261005123949` and released implementation
  commit `2341dbe` as Cloudflare Worker
  `4b9add8f-a9cd-4100-857a-e921de6f63c1`. Both production origins passed
  root, login, health, readiness, and exact-asset verification. Authenticated
  production acceptance showed **Current sick and call-off records — Clear**
  and no browser-console errors. Release detail:
  `docs/changelogs/CHANGELOG_10-05-2026_CALL_OFF_ALERT_LIFECYCLE.md`.

## 10/02/2026 - Document Center Usability Recovery

- Recovered the existing Document Center without creating a replacement
  system: form-like source PDFs can start a guided working copy immediately,
  while optional governance is labeled **Mark reviewed**.
- Reorganized completion around plain-language questions, locked mapped
  answers to their PDF boxes, moved manual placement behind Advanced tools,
  and repaired **Show on form** navigation on phones and high zoom.
- Restored protected PDF preview across HR Documents, Client Files, Licensing,
  My Documents, and SygSphere by passing secured bytes directly to the shared
  viewer instead of refetching blocked `blob:` URLs.
- Applied targeted migration `20261002190309`: stale availability references
  are 3→0 and reusable sources are excluded from both permanent-record counts
  and pages. Production data remained 542 active documents, 537 linked
  sources, and five actual active saved records.
- Passed 68/68 focused tests, the full 355-file / 1,923-test gate, and 80/82
  Document Center plus Time Clock browser checks with two intentional skips.
- Released application commit `1e93257` as Cloudflare Worker
  `ba1cb980-4416-4362-9d78-84d718fd7d8e`; both production origins passed
  health/readiness and exact live-asset hash parity.
- The live owner browser reached the intact HR MFA checkpoint; no security key
  or authenticator step was bypassed. Release detail:
  `docs/changelogs/CHANGELOG_10-02-2026_DOCUMENT_CENTER_USABILITY_RECOVERY.md`.

## 10/02/2026 - Document Library Timestamp Repair

- Repaired the Document Center response contract so valid PostgreSQL
  `timestamptz` values with explicit offsets no longer reject the complete
  source library.
- Preserved six-digit PostgreSQL precision through the exact approval and
  retirement concurrency token instead of truncating it through a JavaScript
  `Date`.
- Added Worker-side rolling compatibility, fail-closed handling for an invalid
  optional item timestamp, and a plain operational message for any future
  required-response mismatch.
- No database or production-data change is required. Focused coverage passed
  20/20, the full gate passed 1,919 tests with one intentional skip, and the
  Document Center plus actual Time Clock browser matrix passed 62/62.
- Released application commit `23e6137` as Cloudflare Worker
  `5681178e-e895-4dfd-949a-b0c0e92f6023`; both production origins passed
  health/readiness and exact live-asset hash parity.
- Authenticated production acceptance confirmed saved records and all 231 HR
  source items load without the prior datetime-validation failure.
- Release detail:
  `docs/changelogs/CHANGELOG_10-02-2026_DOCUMENT_LIBRARY_TIMESTAMP_REPAIR.md`.

## 10/01/2026 - Document Center Usability Overhaul

- Rebuilt the existing Document Center form engine around semantic fields,
  table/role-aware signature and date mapping, exact body-line reflow, bounded
  text and signature fitting, final-PDF preflight, and one shared output gate
  for preview, download, filing, and sending.
- Separated reusable sources, guides/training, and saved records; added clear
  field labels and source status, responsive phone/small-laptop/high-zoom
  layouts, and MFA-backed item-by-item source approval and retirement.
- Classified and pinned all 537 imported source PDFs without approving any on
  management's behalf: 203 controlled forms, 260 references, 12 training
  forms, and 62 training references remain protected drafts until individually
  reviewed. Approved and retired sources cannot be silently replaced or
  generically archived.
- Applied migration `20261001183000`, pushed implementation `e0232fb`, and
  deployed Cloudflare Worker `3b4f8185-d072-47cd-a558-0084391acba2`.
- Passed the full **353-file / 1,912-test** gate, **44/48** Document Center
  browser checks with four intentional skips, **42/42** actual-component Time
  Clock checks, the linked rollback rehearsal, production reconciliation,
  both health/readiness origins, and exact live-asset SHA-256 parity.
- The production route reaches the unified HR MFA checkpoint. The final
  owner-authenticated preview/download/file/reopen comparison remains open so
  QA does not bypass MFA or use an employee file as disposable test data.
  Release detail:
  `docs/changelogs/CHANGELOG_10-01-2026_DOCUMENT_CENTER_USABILITY_OVERHAUL.md`.

## 09/30/2026 - Unified Workforce Role Transitions

- Consolidated employee role administration around one authoritative primary
  workforce role plus clearly labeled additional access roles, with one
  consistent role-selection experience across User Accounts and Employee
  Permissions.
- Added audited, atomic promotion and demotion handling that removes obsolete
  canonical primary-role access while preserving unrelated custom roles,
  individual grants, and explicit denials.
- Enforced the transition contract at the database and Worker boundaries,
  including self-edit, separated-employee, protected Admin, and last active
  recovery Admin safeguards; onboarding, candidate conversion, and import
  paths now revalidate elevated roles at their final write.
- Isolated employee-specific editor state, standardized canonical role labels
  and protected-role classification across the product, and made the User
  Account Activity role filter use the active catalog for primary and
  additional memberships.
- Installed migrations `20260930201818 atomic_primary_role_access_profiles`
  and `20260930203517 access_profile_security_invoker_boundary`; released
  source lineage `8dedd681`, `9ec5b6e`, `48a0400`, and `b9d0972` as Worker
  `d69793e0-dede-413b-a4ed-90c097a19f57`.
- Passed the full **349-file / 1,860-test** gate, **8/8** responsive role
  checks, **42/42** Time Clock checks, SQL rollback/boundary regressions, exact
  production asset parity, health/readiness, and authenticated live role/report
  acceptance. No existing employee assignment was guessed, normalized, or
  changed. Release detail:
  `docs/changelogs/CHANGELOG_09-30-2026_UNIFIED_WORKFORCE_ROLE_TRANSITIONS.md`.

## 09/30/2026 - Document Immediate Availability

- Retired document scanning as a gate across HR Document Center and SygSphere:
  a supported file is now usable immediately after private storage,
  SHA-256/size/MIME verification, authorization, and audit recording succeed.
- Preserved MFA, permissions, private storage, signature/type/size validation,
  active-content rejection, immutable versions, legal holds, retention, and
  short-lived access. Eight stranded SygSphere files were safely recovered;
  expired, rejected, canceled, missing, or mismatched uploads were not reopened.
- Removed the scanner Worker, four scanner queues, scanner container, Pages
  bindings, and scanner-only Worker secret after both live application paths
  verified clean. Historical scan events remain audit-only.
- SygShift passed the full 344-file / 1,837-test quality gate; Sygilant passed
  its 240-file / 1,208-test quality gate. Both SygShift readiness origins and
  both active Sygilant health origins return 200. Release detail:
  `docs/changelogs/CHANGELOG_09-30-2026_DOCUMENT_IMMEDIATE_AVAILABILITY.md`.

## 09/30/2026 - Schedule Week Copy Reliability Repair

- Removed the repeated time-zone catalog scan that caused normal-size **Copy
  week** requests to exceed the authenticated timeout and atomically roll back.
- Preserved all copy safeguards and added approved-Time-Off-aware assignment
  carry-forward: the affected destination shift stays open instead of
  canceling the entire week, and the Scheduler states the exact open count.
- Applied the two forward-only production migrations, passed the 142-shift
  authenticated rollback-only capacity regression, live-size rollback
  rehearsal, DST, Dispatch-overlap, Time Off, full quality, and required Time
  Clock browser checks.
- Released implementation commit `011bcae` as Cloudflare Worker
  `c2f7033c-e087-428c-9d57-2adb05489b19`; both production origins are healthy,
  ready, and serving the verified Schedule bundle. Rollback checkpoint:
  `rollback/pre-schedule-week-copy-reliability-repair-20260930`. Release
  detail:
  `docs/changelogs/CHANGELOG_09-30-2026_SCHEDULE_WEEK_COPY_RELIABILITY_REPAIR.md`.
## 09/29/2026 - Workforce Activity Report

- Rebuilt **Scheduled vs. Actual** as the focused **Workforce Activity**
  workspace: a one-day **Who Worked** view by default, plus date-range and
  Schedule Comparison modes, useful employee/location/outcome filters,
  server-side pagination, clear states, and audited Excel/PDF exports.
- Preserved exact employee, client/event, site, post, schedule, attendance,
  outcome, and row-time-zone evidence; covered vacancies, call-offs,
  replacements, incomplete punches, corrections, overnight work, and
  same-signature assignments without counting Dispatch phone duty.
- Kept salaried work presence separate from hourly timekeeping: no punches,
  hours, breaks, overtime, or payroll readiness are inferred for salary rows.
- Enforced `time.reports.view`, recent MFA, and export authorization in the
  public route and PostgreSQL RPCs, with complete unpaged audited exports.
- Passed **23/23** focused tests, the full **338-file / 1,789-test** gate,
  **42/42** Time Clock checks, **12/12** responsive report checks, linked SQL
  regression before and after installation, and authenticated production UI
  acceptance. Released migration `20260929143850`, source `e1ff1c5`, and Worker
  `7ea0ee1b-b3ad-41b4-8eac-b8d09a531e48`.
- Historical boundary: the February 17 Jason Crow client-import note records
  six guards at Stanley Market Place but contains no employee roster and
  predates retained SygShift schedule/timekeeping data. No names were inferred;
  a reliable historical schedule, payroll, invoice, or event roster is needed
  for a controlled backfill. Release detail:
  `docs/changelogs/CHANGELOG_09-29-2026_WORKFORCE_ACTIVITY_REPORT.md`.

## 09/29/2026 - Patrol Assignment Link Repair

- Repaired `link_patrol_route_shift` after production returned SQLSTATE `42702`
  at 14:14:27 UTC on 09/29/2026 while Patrol management linked a route to a
  published employee shift.
- Removed the PL/pgSQL name collision between the local assignment identifier
  and the `patrol_hit_obligations.assignment_id` column while preserving the
  existing permission, MFA, route-version, shift/employee, audit, and retry
  boundaries.
- Applied and recorded forward migration `20260929143310`; both the exact
  rollback rehearsal and the installed rollback-only assignment lifecycle
  regression passed.
- Created the three intended live Patrol assignments: Joseph Lee on **MG
  Properties Patrol** version 7 with 11 obligations, Anthony Herman on
  **Tamarac Apartments Hourly Patrol** version 1 with 8, and Fernando Gomez on
  **Patrol hits (not MG properties)** version 3 with 23. All 42 obligations
  remain Scheduled, with 0 completed and 0 missed.
- Passed the complete **334-file / 1,766-test** gate, **2 focused files / 14
  tests**, and the mandatory **42/42** Time Clock matrix.
- No browser or Worker code changed, so no Cloudflare deployment was required.
  Source commit `e7043b535b49269338cc6e307b9369eb4ded9865` was pushed to
  `origin/main`; production health returned `status: ok`, and readiness returned
  `status: ready` with every required binding check true. Release detail:
  `docs/changelogs/CHANGELOG_09-29-2026_PATROL_ASSIGNMENT_LINK_REPAIR.md`.

## 09/29/2026 - Salaried Shift Confirmations

- Added a dedicated **Salaried Shifts** workspace that records one audited
  Worked marker for an ended scheduled salaried shift without creating punches,
  worked minutes, breaks, overtime, payroll hours, or assignment mutations.
- Limited access through the MFA-sensitive
  `schedule.salary_shifts.manage` permission, route guards, and authoritative
  database RPC enforcement; default grants cover Scheduler, Supervisor,
  Operations Manager, Human Resources Manager, and Admin.
- Preserved schedule-revision continuity, excluded supplemental Dispatch duty,
  call-offs, approved Time Off, future/canceled/hourly rows, and added audited
  correction plus idempotent retry behavior.
- Passed the complete **334-file / 1,765-test** gate, the **42/42** Time Clock
  matrix, linked rollback-only database lifecycle coverage, signed-out routing,
  and authenticated production UI verification.
- Released commits `3b36035` and `d6cd949` through migrations
  `20260929132655`, `20260929132854`, `20260929133936`, and `20260929135819`
  as Worker `33649eac-1aab-4287-a254-95cbc245c196`; health and readiness are
  green. Release detail:
  `docs/changelogs/CHANGELOG_09-29-2026_SALARIED_SHIFT_CONFIRMATIONS.md`.

## 09/29/2026 - Time Off Archived Schedule Conflict Repair

- Repaired Time Off approval so retained assignments on archived schedule
  revisions remain historical and do not block a valid decision.
- Preserved blocking for current draft and published assignments, employee
  transaction locking, MFA, independent review, audit history, and notification
  behavior.
- Expanded the production rollback-only interval regression for archived,
  draft, and published cases; no request, schedule, assignment, timekeeping, or
  payroll rows were rewritten.
- Released migration `20260929132650` in source commit `3b36035`. Release
  detail:
  `docs/changelogs/CHANGELOG_09-29-2026_TIME_OFF_ARCHIVED_SCHEDULE_REPAIR.md`.

## 09/28/2026 - Vacancy Patrol Service Recovery

- Added a separate, durable recovery lane for regular published shifts that
  remain fully unassigned. The source shift stays open; the workflow does not
  create a call-off, attendance occurrence, time entry, regular assignment,
  invoice, or automatic client charge.
- Added the permission-scoped Schedule request flow with an eligible route,
  bounded non-overlapping visit windows, planned hits, operational/billing
  reason, explicit boundary acknowledgment, stable request number, and
  persistent workflow markers.
- Added the Patrol management worklist and acceptance boundary. Acceptance
  revalidates the vacancy, current route, service-day requirements, employee
  Patrol authority, and armed qualification before creating a separate Patrol
  assignment and real My Patrol hit obligations whose completed and explicitly
  missed outcomes remain separate.
- Added the protected **Vacancy Patrol Coverage & Billing** Finance report,
  all-obligations-reconciled billing gate, distinct completed/missed/remaining
  totals, unique separate-billing references, and audited CSV, Excel, and PDF
  export authorization without generating an invoice or charge.
- Added forced-RLS storage with no direct authenticated table access,
  MFA-sensitive effective permissions, controlled security-definer RPCs,
  append-only status/audit evidence, targeted notifications, deterministic
  duplicate prevention, and fingerprinted idempotent retries.
- Passed the complete 329-file / 1,727-test gate, 54/54 focused workflow tests,
  42/42 desktop/mobile Time Clock checks, and the linked rollback-only database
  lifecycle before and after migration installation. Released migration
  `20260928021235`, source `b845808`, and Worker
  `e39db41d-486a-495d-9839-2d04cc6edcd6`; both production origins are healthy
  and ready, all three live route shells respond, and deployed feature bundles
  exactly match the fresh local build.
- Release detail:
  `docs/changelogs/CHANGELOG_09-28-2026_VACANCY_PATROL_SERVICE_RECOVERY.md`.

## 09/28/2026 - SygSphere Unread Target Contract

- Added an exact, additive unread message/reply target to the existing protected
  SygSphere inbox contract so clients can open and acknowledge hidden replies or
  older unloaded unread messages.
- Preserved active-membership enforcement, authenticated-only execution,
  structured mentions, the canonical private messaging implementation, and all
  existing message/read history.
- Extended rollback-only coverage for root and reply targets, newer own/read
  messages, unread `2 → 1 → 0`, and nonmember/removed-member exclusion.
- Passed the complete 321-file / 1,691-test gate, 42/42 Time Clock matrix,
  72/72 SygSphere responsive matrix, independent migration review, and an
  isolated linked-project dry run selecting exactly one migration.
- Applied migration `20260928010352` and released source `6a35c05` as Worker
  `3334c535-bc1f-47e1-adc3-f7c9509b2828`; both production origins returned
  healthy and ready. Paired Sygilant source `8ba65af` is live as Pages
  deployment `aed55a46-29b2-4a39-a11c-a65b8f9e07a1`.
- Release detail:
  `docs/changelogs/CHANGELOG_09-28-2026_SYGSPHERE_UNREAD_TARGET_CONTRACT.md`.

## 09/25/2026 - Employee and Schedule Time-Zone Contract

- Made the employee profile time zone authoritative for personal Schedule,
  Home, My Time, and early clock-in views while retaining trusted server time
  for punch creation and clock eligibility.
- Added explicit **Employee Time** versus **Site Time** scheduling, dual-zone
  previews, DST-safe repeated shifts, and wall-clock-preserving week copies.
- Required a supported Eastern, Central, Mountain, Arizona, or Pacific zone at
  employee-creation and site boundaries and retained controlled write grants.
- Corrected Misty Kimbal's profile to Eastern and relabeled exactly 11 active
  employee-sourced shifts without changing UTC instants or superseded history.
- Verified 321 test files / 1,691 tests, 19/19 focused guards, the post-deploy
  42/42 Time Clock matrix, six rollback-only production SQL regressions, live
  scheduler/user/site UI, exact deployed bundles, and both production origins.
- Released implementation commit `2acd642` through four targeted production
  migrations as Cloudflare Worker `a745a1bc-c6e4-489c-9b88-e7b9b906a70e`;
  rollback tag: `rollback/pre-employee-schedule-time-zone-contract-20260925`.
  Release detail:
  `docs/changelogs/CHANGELOG_09-25-2026_EMPLOYEE_AND_SCHEDULE_TIME_ZONE_CONTRACT.md`.

## 09/25/2026 - Employee Licensing Profile Contract Repair

- Repaired the employee Licensing response contract that rejected valid
  credential rows after the database correctly removed management-only notes
  and communication history.
- Added one dedicated employee credential type across load, save, submit,
  withdraw, renewal/update, and protected-document workflows while preserving
  the stricter management contract and existing database redaction boundary.
- Replaced raw response-validation output with concise recovery guidance and
  added client plus rollback-only database regressions for the exact protected-
  field omission that affected Eliot Olivarria's two-credential profile.
- Verified 308 test files / 1,626 tests, strict TypeScript, zero-warning lint,
  production builds, the mandatory 42/42 desktop/mobile Time Clock matrix, both
  production origins, exact live assets, and the authenticated employee
  Licensing workspace.
- Released source commit `c010b0d` as Cloudflare Worker
  `05127f91-f783-45c1-9e97-7335037ebd6b`; no database migration or employee
  data rewrite was required. Release detail:
  `docs/changelogs/CHANGELOG_09-25-2026_EMPLOYEE_LICENSING_PROFILE_CONTRACT_REPAIR.md`.

## 09/23/2026 - Call-Off Coverage Candidate Directory

- Repaired the **Coverage already found** workflow so Dispatch can select from
  every qualified employee instead of seeing only the first 12 Flex-first
  results.
- Added a searchable, grouped employee directory with **Recommended Flex**,
  **Available employees**, **Overtime approval required**, and an optional
  **Unavailable for this shift** review group.
- Added employee numbers, work classifications, conflict status, projected
  overtime, eligibility explanations, candidate counts, and a required
  overtime-approval acknowledgment before an overtime candidate can advance.
- Preserved the existing server-side qualification, armed-credential,
  overlapping-shift, overtime, assignment, audit, and original-call-off-history
  safeguards. No database migration or production-record rewrite was required.
- Verified the complete 304-file / 1,612-test repository gate, 4/4 focused
  desktop/mobile coverage layouts, and the mandatory 42/42 desktop/mobile Time
  Clock workflow. A read-only production walkthrough displayed 18 eligible
  employees across the Flex, available, and overtime groups and kept 13
  unavailable employees behind the review toggle.
- Released source commit `f9d1520` as Cloudflare Worker
  `1cb6a07b-ef71-4945-b81a-200c7beeb012`; both production origins passed
  health, readiness, Requests routing, and exact live-bundle verification.
  Release detail:
  `docs/changelogs/CHANGELOG_09-23-2026_CALL_OFF_COVERAGE_CANDIDATE_DIRECTORY.md`.

## 09/22/2026 - Single User System-Time Header

- Removed the four-zone analog clock strip from the authenticated application
  shell and replaced it with one compact digital system-time display.
- The display remains anchored to trusted server time while using the viewer's
  supported browser time zone, with the employee profile time zone as fallback.
- Updated the date in the same header to use that personal display time zone and
  preserved the appearance controls, account menu, notifications, alert strip,
  SygSphere composer behavior, and all Time Clock workflows.
- Verified the complete 301-file / 1,604-test repository gate, the 22-check
  desktop/mobile header matrix, 10 affected SygSphere layout checks, and the
  mandatory 42-check desktop/mobile Time Clock workflow.
- No database migration or production-record change was required. Release
  commit `48a034d` was deployed as Cloudflare Worker
  `d8c7bd86-35f1-4e5e-a771-62badf13e826`; both production origins passed
  health, readiness, and exact live-bundle verification. Release detail:
  `docs/changelogs/CHANGELOG_09-22-2026_SINGLE_USER_SYSTEM_TIME_HEADER.md`.

## 09/21/2026 - HR Short-Notice Call-Out Report and Report Library Alignment

- Added a protected HR report for call-outs received less than four hours
  before scheduled start. Exactly four hours remains compliant; after-start
  and no-call/no-show records are distinctly classified.
- Added complete search/filter/detail workflows, current coverage and HR review
  context, audited Excel/PDF exports, and direct operational follow-through.
- Standardized the entire Reports library on one uniform, responsive card
  structure without changing report visibility or destinations.
- Verified 299 test files / 1,596 tests, strict TypeScript, zero-warning lint,
  production builds, 50/50 desktop/mobile report and Time Clock browser checks,
  and a rollback-only production database boundary regression.
- Applied migration `20260921193740` and released source `b63d035` as Cloudflare
  Worker `bf9dfd7d-e577-45cf-800e-9b82b208b23a`. Both production origins passed
  health, readiness, Reports routing, and exact Reports-bundle verification.
- Release detail:
  `docs/changelogs/CHANGELOG_09-21-2026_HR_SHORT_NOTICE_CALL_OUT_REPORT.md`.

## 09/21/2026 - Coverage Review Boolean Contract Repair

- Repaired the coverage candidate contract so optional employee classification
  data cannot return a null `isFlex` value and disable the entire manager
  coverage review.
- Added a rollout-safe browser normalizer for existing payloads and replaced
  raw validation or database output with concise recovery guidance.
- Verified 291 test files / 1,523 tests, strict TypeScript, zero-warning lint,
  both production builds, and 44/44 coverage-layout plus actual-component Time
  Clock checks across desktop and mobile.
- Applied the single asserted migration and released source commit `2f16dec`
  as Cloudflare Worker version
  `387d975e-026f-4abd-a91f-a2fe6b5c5d51`; both origins passed health,
  readiness, Requests HTTP, and exact Requests-bundle verification.
- Release detail:
  `docs/changelogs/CHANGELOG_09-21-2026_COVERAGE_REVIEW_BOOLEAN_CONTRACT.md`.

## 09/20/2026 - SygSphere PTT Reliability Completion

- Completed the first-use browser microphone repair with a normal **Set up microphone** action, a visible
  in-progress state, retry recovery, keyboard Escape cancellation, and protection against late permission
  results overwriting an incoming call.
- Hardened the authoritative PTT coordinator against provider timing races: preparation leases remain
  bounded by the server, every provider return is revalidated, and stale tracks are closed before storage.
- Verified strict TypeScript, zero-warning lint, production build, and **110 focused communications/Worker
  tests**. Released source commit `a04dd85` as Cloudflare Worker version **466**
  (`9af54b63-7d94-4ff4-b569-6b6a74003230`) after both first-party health/readiness checks returned HTTP
  `200`, the exact-origin Communications preflight returned HTTP `204` with credentials and `Vary: Origin`,
  and an anonymous bootstrap remained HTTP `401`. Rollback point:
  `rollback/pre-sygsphere-ptt-reliability-completion-20260920`. Physical PTT reception remains a required
  two-authorized-device acceptance check. Release detail is recorded in
  `docs/changelogs/CHANGELOG_09-20-2026_SYGSPHERE_PTT_MICROPHONE_SETUP_RECOVERY.md` and
  `docs/changelogs/CHANGELOG_09-20-2026_SYGSPHERE_PTT_PROVIDER_RACE_HARDENING.md`.

## 09/20/2026 - SygSphere PTT Microphone Setup Recovery

- Replaced the broken first-time hold-to-talk permission interaction with a simple **Set up microphone**
  click followed by the existing **Hold to talk** control. The preflight stops its probe stream immediately
  and cannot create, publish, or authorize a PTT transmission.
- Eliminated false PTT release during ordinary SygSphere re-renders and suppressed an expected early-release
  cancellation that had been incorrectly shown as a red voice failure.
- Focused panel/controller/media/socket/PTT/Worker coverage passed **6 files / 102 tests**, along with
  strict TypeScript and zero-warning lint. Full release details:
  `docs/changelogs/CHANGELOG_09-20-2026_SYGSPHERE_PTT_MICROPHONE_SETUP_RECOVERY.md`.

## 09/20/2026 - SygSphere Worker-Origin PTT Recovery

- Repaired the strict Communications origin boundary that had rejected the exact official SygShift Worker
  launch address before its PTT WebSocket could prepare. The boundary now admits that one named
  first-party address, while retaining the existing custom origins and denying all other origins.
- Hardened PTT preparation for real device/network timing: an authorized channel can begin after one
  listener is ready, remaining listeners can join during the renewable floor lease, and the browser and
  server preparation windows no longer prematurely expire at five or ten seconds.
- Preserved server-owned membership, role/MFA authorization, microphone enablement, lease expiry, audit,
  provider cleanup, messages, schedules, payroll, and employee records. No database migration was needed.
- Focused Worker/controller/socket/PTT tests passed **4 files / 80 tests**; strict TypeScript,
  zero-warning lint, and production build passed. Release details:
  `docs/changelogs/CHANGELOG_09-20-2026_SYGSPHERE_WORKER_ORIGIN_PTT_RECOVERY.md`.
- Released as Cloudflare Worker version **463** (`e5232327-7048-4207-a14a-58a167059b6c`) after both
  first-party origins returned health HTTP `200`, readiness HTTP `200`, the Worker-origin preflight returned
  exact-origin HTTP `204`, and anonymous Communications bootstrap remained HTTP `401`.

## 09/19/2026 - SygSphere Communications Stage 6/7 Shared Presentation and PTT Preparation

- Added a SygShift-owned shared presentation profile for exact employee-facing Communications states in SygShift and Sygilant, with plain language and the existing SygSphere messages/Dispatch fallback.
- Added the shared PTT policy for assignment, shift, site, and Dispatch contexts. It uses a deliberate “Hold to talk” / “Release to stop” interaction and requires foreground use and server-side authorization.
- The gate remains closed by default. This preparation cannot mount a dock, request microphone access, create a connection, transmit audio, add a Worker route, change CSP, or grant a permission.
- Verified strict TypeScript, zero-warning lint, 271 test files / 1,370 tests, and both production builds through the complete `pnpm check` gate.
- Full Stage 6/7 acceptance and release gates are documented in `docs/operations/SYGSPHERE_COMMUNICATIONS_STAGE_6_7_ACCEPTANCE.md`.

## 09/19/2026 - SygSphere Communications Stage 4/5 Preparation

- Added a deterministic, server-derived coordinator core and the shared closed-by-default dual-application activation gate.
- Kept the implementation non-runnable: no Durable Object binding, Worker route, provider call, browser shell, CSP change, or media permission was introduced.
- Created rollback tag `rollback/pre-sygsphere-communications-stage4-20260919` from the independently verified Stage A/B checkpoint.
- The explicit controlled-database, real-device provider, coordinator review, and cross-platform compatibility gates are documented in `docs/operations/SYGSPHERE_COMMUNICATIONS_STAGE_4_5_GATES.md`.
- Added a release-gate check that verifies this branch cannot accidentally add a coordinator binding or Worker route while the runtime is intentionally closed.

## 09/19/2026 - SygSphere Communications Stage A/B Foundation

- Added a non-production Cloudflare Realtime evidence checklist and recorded successful staging TURN credential issuance plus SFU HTTP `201` offer acceptance and browser WebRTC transport. Real-device media behavior remains unvalidated until the two-device matrix is completed.
- Added the smallest private SygShift tenant registry, server-only tenant resolver, exact v1 communications permission catalog entries, and a service-only authorization-context bridge.
- Corrected the foundation before release: the registry now has a true one-row singleton invariant, and the approved Guard baseline communications vocabulary is AAL1-capable while elevated monitoring, moderation, configuration, and usage remain MFA-protected.
- Preserved existing employee identity, account status, MFA, direct denials, role assignments, SygSphere messages, notifications, schedules, timekeeping, and production media state. No permission was granted and no communications runtime was enabled.
- Passed the 4-test focused Stage B guard, complete 270-file / 1,367-test gate, strict TypeScript, zero-warning lint, both production builds, and the required 42/42 desktop/mobile actual-component Time Clock matrix.
- Rehearsed the migration and regression inside one production-schema transaction that ended in `ROLLBACK`, corrected the catalog risk labels to the established `sensitive` / `critical` vocabulary, and verified the empty function search path using PostgreSQL's canonical representation.
- Applied and recorded only migration `20260919170000_sygsphere_communications_tenant_authorization_foundation.sql` through an isolated migration workspace. Production postflight passed with one tenant, 14 active permissions, zero role grants, zero employee overrides, and the full rollback-only SQL regression.
- Created rollback tag `rollback/pre-sygsphere-communications-stageb-20260919` from `7b39ecd820f5e4c3e0a17f38e575ad651afb530a` before the additive migration.
- Full record: `docs/changelogs/CHANGELOG_09-19-2026_SYGSPHERE_COMMUNICATIONS_STAGE_A_B_FOUNDATION.md`.

## 09/19/2026 - SygSphere Communications Stage 0/1 Checkpoint

- Mapped the canonical SygShift identity, effective-permission, shared-session, SygSphere conversation/history, private Realtime invalidation, presence, notification, Worker, Durable Object, migration, and System Operations integration points.
- Added the owned `shared/sygsphere-communications/v1` contract, strict command/event envelope schemas, current capability vocabulary, and a verified artifact digest for Sygilant consumption.
- Added a staging-only provider-spike preflight and a real two-device validation matrix. It performs no provider request by default and records no simulated or mocked media behavior as a successful validation.
- Kept all communications runtime flags off. No provider secret, Worker route, Durable Object binding, database migration, user-facing call control, employee data, SygSphere message, notification, schedule, punch, payroll, or access record changed.
- The source checkpoint is tagged `rollback/pre-sygsphere-communications-stage0-20260919` at `bbd43d2dff6a79a870f63897ee2ff141e7170f43`. The focused contract guard passed 3 tests, and full `pnpm check` passed strict TypeScript, zero-warning lint, 268 test files / 1,360 tests, and both production builds. Actual provider testing remains blocked until approved isolated staging provider credentials and two physical devices are available.
- Full checkpoint record: `docs/changelogs/CHANGELOG_09-19-2026_SYGSPHERE_COMMUNICATIONS_STAGE_0_1.md`.

## 09/18/2026 - Sygilant Return Handoff Assurance Repair

- Reproduced the reported sidebar failure against the live SygShift Worker and confirmed the protected launch returned HTTP 403 before Sygilant navigation.
- Traced the rejection to the launch Worker dropping the existing platform shared-identity proof during its server-side `get_session_context` revalidation, even though the browser and ordinary SygShift workspace correctly recognized that proof as completed MFA.
- Forwarded the proof through the protected revalidation boundary and added a regression proving an AAL1 platform-return session is issued as `external_mfa` without weakening permission, MFA, identity, destination, expiry, or replay controls.
- Verification passed 4 focused files / 54 tests, the complete 267-file / 1,349-test gate, and the required 42/42 actual-component Time Clock matrix.
- Released source `6e356b5` as Cloudflare Worker `a7c7a65b-bca8-42c4-bdce-e5c1fa9e0a17`; both production origins returned healthy/ready, and the same live signed-in browser path advanced from the prior HTTP 403 to authenticated Sygilant `/dashboard` without another login.
- Production release evidence is recorded in `docs/changelogs/CHANGELOG_09-18-2026_SYGILANT_RETURN_HANDOFF_ASSURANCE_REPAIR.md`.

## 09/17/2026 - Sygilant Source Handoff Diagnostics

- Correlated the reported fresh SygShift-to-Sygilant failure through the production launch ledger and audit history: SygShift issued, verified, and atomically consumed the assertion once in approximately 182 milliseconds.
- Confirmed the signed identity matched the current active canonical employee and enabled account, and confirmed the universal launch-access migration predated the incident.
- Narrowed the fresh failure to Sygilant after successful SygShift introspection and before Sygilant local session creation; the immediate refresh was correctly denied as replay.
- Added privacy-safe issue, consume, and rejection correlation logs without recording assertions, secrets, employee/authentication identifiers, or usernames.
- Added direct fresh-success and replay-denial regression coverage while preserving HMAC signing, exact issuer/audience/destination validation, short expiry, canonical account revalidation, and one-time consumption.
- Verification passed 4 focused files / 53 tests, the complete 267-file / 1,348-test gate, and the required 42/42 actual-component Time Clock matrix.
- Released source `de1f02f` as Cloudflare Worker `17931ea9-d20b-4c00-9aa0-8cfc319616e6`; both production origins passed health, readiness, unauthenticated-launch denial, and invalid-consumer denial checks.
- Production release details are recorded in `docs/changelogs/CHANGELOG_09-17-2026_SYGILANT_SOURCE_HANDOFF_DIAGNOSTICS.md`.

## 09/17/2026 - Protected Employee Conversations Workspace

- Added a guided Employee Conversations workspace for routine supervisor conversations, coaching, and training without granting broad confidential Employee File access.
- Limited supervisors to active direct reports and qualified HR/operations reviewers to companywide records through dedicated view, manage, and review permissions, current MFA, and database-enforced scope checks.
- Added review-before-save, factual-writing guidance, automatic completion for routine records, open follow-up tracking, filters, pagination, and append-only follow-up, complete, reopen, and reasoned-void history.
- Kept the feature separate from employee notifications, discipline, attendance points, payroll, schedules, and formal corrective action; authenticated users have no direct access to the private conversation tables.
- Applied and recorded migration `20260917193852`; the rollback-only database regression and production postflight passed with no fixture data remaining.
- Verification passed 267 test files / 1,347 tests, 4/4 focused responsive and accessibility checks, and the combined 46/46 Employee Conversations and actual-component Time Clock matrix.
- Released source `60f9f88` as Cloudflare Worker `193c05a6-a217-451c-a770-f40780bea428`; rollback tag `rollback/pre-employee-conversations-20260917` points to `a711bef`; both production origins returned healthy/ready and served the exact new workspace bundle.
- Full record: `docs/changelogs/CHANGELOG_09-17-2026_EMPLOYEE_CONVERSATIONS_WORKSPACE.md`.

## 09/16/2026 - HR Lifecycle and Time Correction Usability

- Replaced the disconnected lifecycle employee search and dropdown with visible matching results, automatic unique/exact selection, an identified selected-person card, and a safe **Change** action.
- Repaired the magnifying-glass collision and separated the lifecycle action toolbar from the status cards on desktop and mobile.
- Added employee name and username to pending punch-correction and missing-time status cards without changing correction data or audit history.
- Preserved HR permissions, MFA, maker-checker approval, lifecycle eligibility, schedules, punches, payroll, and employee access; no database migration or production-data mutation was required.
- Verification passed 266 test files / 1,341 tests, 8/8 focused responsive browser checks, and both pre- and post-release 42/42 actual-component Time Clock matrices.
- Released source `e0b9a08` as Cloudflare Worker `6d3571ad-b3ee-44bb-89b0-71e99415db75`; both production origins returned healthy/ready and served the expected lifecycle, correction, and stylesheet assets.
- Full record: `docs/changelogs/CHANGELOG_09-16-2026_HR_LIFECYCLE_AND_TIME_CORRECTION_USABILITY.md`.

## 09/16/2026 - Profile and Activity Visibility

- Increased SygSphere profile identities and activity indicators across desktop and mobile layouts, and enlarged User Accounts presence dots.
- Strengthened Active, Away, and Offline contrast and made Never active a hollow shape while retaining the written status labels.
- Preserved presence calculation, shared account behavior, permissions, MFA, attendance, payroll, timekeeping, and notification behavior; no migration or data mutation was required.
- Verification passed the complete 264-file / 1,336-test gate and 102 responsive SygSphere, Accounts, and actual-component Time Clock browser checks.
- Released source `0c1b3de` as Cloudflare Worker `7904bb46-9846-4d3f-86e5-0025112b7cf0`; both origins returned healthy/ready and served the expected production assets.
- Coordinated Sygilant source `8652736` is live as Pages deployment `64c412ac-21dd-4135-875f-ddffd67608d1`, with complete custom and immutable host postflights.
- Full record: `docs/changelogs/CHANGELOG_09-16-2026_PROFILE_AND_ACTIVITY_VISIBILITY.md`.

## 09/16/2026 - Shared Identity Handoff Recovery

- Restricted Sygilant handoff creation to the exact official SygShift origin and added safe return-to-official recovery for stale Worker, preview, local, or copied-host pages.
- Preserved the signed one-time assertion, employee mapping, permissions, MFA, direct-login, and all workforce workflows; no migration or production-data mutation was required.
- Verification passed 2 focused files / 11 tests, the complete 260-file / 1,327-test gate, the production build, and the required 42/42 desktop/mobile Time Clock preservation matrix.
- Companion Sygilant verification passed 23 focused receiver tests and its complete 175-file / 824-test quality gate.
- Released source `4456691` as Cloudflare Worker `22e70f4c-2adc-411e-b6a7-35bbc1bfa3e8`; both health and readiness returned HTTP `200` with every dependency ready.
- Live Sygilant postflight accepted the official and bounded privacy-browser origin paths, denied the Workers-origin browser path with the recovery page, and passed 13 pages, 28 protected reads, one hostile mutation, 72 assets, and 26 recovery probes.
- No production credential or employee identity was fabricated for the remaining employee-present button click.
- Full record: `docs/changelogs/CHANGELOG_09-16-2026_SHARED_IDENTITY_HANDOFF_RECOVERY.md`.

## 09/16/2026 - Cross-Platform Presence and SygSphere Read Receipts

- Added one private, indexed presence model shared by SygShift and Sygilant, aggregating every authenticated tab/device with Active now, Away, Offline, and Never active states.
- Separated approximate presence from account sign-in history in User Accounts and added consistent status indicators throughout SygSphere.
- Upgraded **Read by N** to an accessible hover, focus, and tap panel with reader identity, avatar, and exact read time.
- Limited reader identity and exact read-time payloads to the message author at the database boundary.
- Preserved last-active history independently from short-lived heartbeat rows; disabled and inactive accounts remain Offline, and the signal is explicitly excluded from attendance, payroll, timekeeping, and discipline.
- Removed the retired SygSphere presence write from recurring directory/avatar reads while preserving access checks, conversations, and sound preferences.
- Applied production migrations `20260916132452`, `20260916134702`, `20260916135430`, `20260916140140`, `20260916141353`, `20260916142017`, and `20260916142703`; the rollback-only database regression passed and left no fixture data.
- Verification passed 263 test files / 1,334 tests and 100/100 responsive SygSphere, Accounts, and actual-component Time Clock browser checks.
- Released source `a623fe9` as Cloudflare Worker `4ac0e084-9f21-476b-b015-b40a428b19e3`; primary and fallback health/readiness returned HTTP `200`, readiness reported every dependency ready, and both origins served the same release assets.
- Coordinated Sygilant source `da91892` deployed through Cloudflare Pages deployment `3c029dd4-8108-451d-95a3-431e6df7dec5`; custom and immutable hosts each passed 13 pages, 28 protected reads, one hostile mutation rejection, and 72 versioned assets.
- Full release evidence: `docs/changelogs/CHANGELOG_09-16-2026_CROSS_PLATFORM_PRESENCE_AND_SYGSPHERE_READ_RECEIPTS.md`.

## 09/12/2026 - Accountability Notification Trigger Repair

- Repaired the production trigger that rolled back manager-recorded Accountability occurrences with `column reference "notification_id" is ambiguous`.
- Renamed the colliding PL/pgSQL variable, enabled strict variable-conflict checking, and preserved the existing in-app notification, employee email queue, Realtime signal, append-only action history, MFA, and permission boundaries.
- Added a rollback-only database regression covering create, review, reclassification, three employee notifications, and three email-delivery rows; the same test reproduced the failure before the migration and passed after it without leaving fixture data.
- Replaced raw database/provider output across the Accountability data boundary with safe retry guidance that confirms typed entries remain in the open form.
- Applied and recorded forward migration `20260912200000`; released source `3ea71a2` as Cloudflare Worker `86177ff5-32ec-48dd-b81a-80bfd713cec0`; rollback tag `rollback/pre-accountability-notification-trigger-repair-20260912` points to `1af4692`.
- Verification passed 253 test files / 1,295 tests, 322 complete browser checks with zero failures and 12 intentional skips, all 42 post-release Time Clock/Early Clock-In checks, both production health/readiness endpoints, the production database transaction, and exact live entry-asset identity.
- Full release evidence: `docs/changelogs/CHANGELOG_09-12-2026_ACCOUNTABILITY_NOTIFICATION_TRIGGER_REPAIR.md`.

## 09/11/2026 - Document Inventory Responsive QA Repair

- Rebuilt expanded Document Center rows so metadata keeps its own readable space and all four document actions live in a separate, consistently cushioned action bar.
- Made long filenames wrap normally, rebalanced metadata at laptop widths, and stacked full-width 44-pixel actions on compact screens and phones.
- Added accessible summary/detail relationships and automated geometry, overflow, touch-target, viewport, theme, and accessibility regression coverage.
- Preserved all document permissions, HR MFA, private storage, scanning, audit, archive/restore, employee data, and timekeeping behavior; no migration or data mutation was required.
- Released source `d483fb0` as Cloudflare Worker `8f8366d2-69a6-4ef1-bc4a-8b045f074860`; rollback tag `rollback/pre-document-inventory-layout-qa-20260911` points to `5d1b435`.
- Verification passed 251 test files / 1,287 tests, 322 complete browser checks with zero failures, all 46 post-release Time Clock/Early Clock-In checks, both production origins, the live API denial boundary, and byte-for-byte identity of every live entry asset.
- Full release evidence: `docs/changelogs/CHANGELOG_09-11-2026_DOCUMENT_INVENTORY_RESPONSIVE_QA.md`.

## 09/11/2026 - Document Center Complete Repair

- Repaired clipped File/Send employee results, long typed-signature cropping, and the failed finished-PDF preview path.
- Added guided completion for approved PDFs with bracketed prompts, including editable matching employee-name and employee-ID prefills.
- Added permission- and MFA-controlled recoverable document removal, archived-file discovery, Restore, immutable audit evidence, and plain-language blockers for protected or active workflows.
- Kept previews inside the existing production CSP by supplying stable PDF bytes and added a visible retry state; no security boundary was relaxed.
- Applied migration `20260912190000_hr_document_archive_restore.sql` and released source `978b8cf` as Cloudflare Worker `a36ca760-e124-4331-915e-7824091c7daa`.
- Verification passed 251 test files / 1,286 tests, 320 full browser checks with zero failures, all 46 post-release Time Clock/Early Clock-In checks, both production origins, the live API denial boundary, and exact live identity of every affected bundle.
- Full release evidence: `docs/changelogs/CHANGELOG_09-11-2026_DOCUMENT_CENTER_COMPLETE_REPAIR.md`.

## 09/11/2026 - Employee Document Discovery

- Added a prominent **Files for [employee]** card to each authorized Employee File and made it open that employee's filtered document inventory directly.
- Removed the general Document Studio dashboard from the employee-focused route, surfaced the matching files at the top, and added clear Employee File, Add document, and View all documents actions.
- Made employee-file uploads preselect the exact employee and kept pending background-processing uploads visible instead of appearing to vanish.
- Preserved every HR MFA, permission, vault, private-storage, validation, scanning, preview/download, and audit boundary; no migration or production-data change was required.
- Released source `9b58ed8` as Cloudflare Worker `487412dd-230e-4054-8820-53c32512606a`; rollback tag `rollback/pre-employee-document-discovery-20260911` points to `26de511`.
- Verification passed 250 test files / 1,279 tests, 320 browser checks with zero failures, 18 responsive employee-document checks, all 46 post-release Time Clock/Early Clock-In checks, both production health/readiness endpoints, and exact identity of every affected live bundle.
- Full release evidence: `docs/changelogs/CHANGELOG_09-11-2026_EMPLOYEE_DOCUMENT_DISCOVERY.md`.

## 09/11/2026 - Employee Document Filing Latency Repair

- Corrected the Document Workbench File action that kept users waiting after their completed PDF was already durably stored.
- Confirmed the reported 719,094-byte Zach Ward PDF reached durable storage in 0.322 seconds; the old foreground workflow then waited approximately 49 seconds for background scanner pickup and completion before admitting the filing succeeded.
- Removed only the redundant client-side scan polling and full-file re-download from ordinary employee/company filing, while preserving validation, checksums, private storage, queueing, scanning, permissions, MFA, auditing, and the Send action's clean-file requirement.
- Released source `9b99356` as Cloudflare Worker `f6539268-095e-42d3-8144-569a14d6a6d2`; rollback tag `rollback/pre-document-filing-latency-repair-20260911` points to `95d7608`.
- Verification passed 250 test files / 1,277 tests, 316 browser checks with zero failures, 82 combined document/clock checks, all 46 post-release Time Clock/Early Clock-In checks, both production health/readiness endpoints, and exact identity of all affected live bundles.
- Full release evidence: `docs/changelogs/CHANGELOG_09-11-2026_EMPLOYEE_DOCUMENT_FILING_LATENCY_REPAIR.md`.

## 09/11/2026 - Connected Workspace Reliability Repair

- Restored the HR Employee File by removing repeated Required Actions checkpoint evaluation from the effective-permission projection while preserving every permission, MFA, and urgent-action rule.
- Restored Accountability events tied to superseded or archived schedule revisions through a dedicated historical reconciliation path and replaced raw validation output with a safe employee-facing failure boundary.
- Coalesced repeated schedule-trigger refreshes, added targeted indexes, bounded non-full attendance safety work, and reduced only the global safety cadence from every minute to every five minutes; immediate schedule reconciliation, every-minute timekeeping automation, and the daily full pass remain intact.
- Improved the affected HR file request to 100.208 ms, effective permissions to 11.288 ms, and the incremental attendance safety refresh from 2,689.047 ms to 703.668 ms.
- Applied and recorded forward migrations `20260912180000_connected_reliability_repair.sql` and `20260912181000_bound_attendance_safety_refresh.sql` without rewriting employee, schedule, timekeeping, Accountability, HR, or audit history.
- Released source commits `f18bc5c` and `0c3cd3a` as Cloudflare Worker `3fd54f68-15b0-4210-a17d-9d22e64fcc27`; rollback tag `rollback/pre-connected-reliability-repair-20260911` points to `b99762d`.
- Verification passed 250 test files / 1,277 tests, 316 browser checks with zero failures, all 46 post-release Time Clock/Early Clock-In checks, both production health/readiness endpoints, database invariants, and byte-for-byte identity of all affected live assets.
- Full release evidence: `docs/changelogs/CHANGELOG_09-11-2026_CONNECTED_WORKSPACE_RELIABILITY_REPAIR.md`.

## 09/11/2026 - Termination Execution and Form Typography Repair

- Repaired the production lifecycle execution mismatch that rejected an approved separation after every checklist item was complete.
- Added `offboarding_case` to the existing effective-date authorization source constraint without removing or renaming any prior source type.
- Standardized text-entry controls on the SygShift product font at a readable 16px minimum, including textareas that previously fell back to a small browser monospace font.
- Applied and recorded forward migration `20260912170000_hr_lifecycle_effective_date_source_repair.sql`; a production rollback-only rehearsal completed the full separation transaction and left the case, employee, audit events, and access unchanged.
- Released source `cfbea64` as Cloudflare Worker version `0695996f-6f99-4488-ba5d-00a0fa28f664` with rollback tag `rollback/pre-termination-typography-repair-20260911`.
- Verification passed 249 test files / 1,271 tests, the six-check Employee Lifecycle desktop/mobile browser suite, all 42 Time Clock and Early Clock-In regression checks, both production readiness endpoints, and exact live stylesheet identity.
- Full release evidence: `docs/changelogs/CHANGELOG_09-11-2026_TERMINATION_EXECUTION_AND_FORM_TYPOGRAPHY_REPAIR.md`.

## 09/11/2026 - Security Foundation and External Integration Discovery

- Cleared the identified high-severity React Router advisory by updating to 7.18.2 and added a
  dependency/regression plus CodeQL release workflow.
- Applied the Worker security boundary to Cloudflare-served static pages and assets, then ran the
  browser matrix under that policy to prove the application remains usable.
- Configured Dependabot for grouped security updates only; routine version-update pull requests remain
  off to prevent review and notification flooding.
- Completed current official-source architecture decisions for Microsoft 365 calendar/Teams meetings,
  Dialpad, Duo, and Indeed without connecting a vendor or changing employee authentication.
- Recorded twelve legacy database-lint findings for bounded follow-up migrations instead of rewriting
  unrelated production functions together.
- Released runtime source `e105354` as Cloudflare Worker
  `9972373a-2450-4178-8664-8107c6ec1b48`; security workflow refinement source is `56111c4`.
- Verification passed 248 files / 1,268 tests, 146 pre-release browser checks, 42/42 post-release Time
  Clock checks, live header/endpoint/asset validation, owner-account preservation, and both GitHub
  dependency/regression and CodeQL jobs.
- Full evidence:
  `docs/changelogs/CHANGELOG_09-11-2026_SECURITY_FOUNDATION_AND_INTEGRATION_DISCOVERY.md`.

## 09/11/2026 - Unified 30-Minute HR MFA Window

- Replaced fragmented HR module and document reauthentication timers with one fixed, server-authoritative 30-minute window for every otherwise-authorized HR workflow.
- Coordinated protected requests across components and browser tabs so an expired window produces one verification prompt, then automatically retries the original action without clearing the page or entered information.
- Bound authenticator and security-key evidence to the active employee and authentication session, invalidated stale evidence after password or MFA reset, preserved every permission and approval check, and kept reusable grants out of browser storage.
- Applied forward migration `20260912100000_unified_thirty_minute_hr_mfa_window.sql` and released source commit `99ed1e2` as Cloudflare Worker `227c7dea-68c4-4639-94cf-a8f3f5ce3125`; rollback tag `rollback/pre-unified-hr-mfa-window-20260911` points to `e332cdf`.
- Verification passed 241 test files / 1,237 tests, 90 pre-release browser checks, 46 post-release Time Clock/Early Clock-In checks, the live database boundary probe, both production origins, and exact live identity of six application and HR assets.
- Full release evidence: `docs/changelogs/CHANGELOG_09-11-2026_UNIFIED_HR_MFA_WINDOW.md`.

## 09/10/2026 - Document Center Editor Controls

- Corrected the File and Send employee-search fields so global modal padding can no longer place the magnifying glass over the entered or placeholder text.
- Added a full-screen editing view, explicit annotation selection, pointer/touch and keyboard movement, resizable text boxes, font-size controls, selected-text editing, and deliberate removal controls.
- Added matching visual and exported-PDF wrapping for long-form text and paragraph breaks, plus complete-state undo/redo for editor changes.
- Released source commit `cbe1603` as Cloudflare Worker `9d86390f-91b1-4add-9552-25866bb5ed33`; rollback tag `rollback/pre-document-editor-controls-20260910` points to `d993ebb`.
- Verification passed 239 test files / 1,223 tests, 36 Document Center browser checks, the 42-check actual Time Clock/Early Clock-In matrix before and after deployment, both production origins, and exact live bundle identity.
- Full release evidence: `docs/changelogs/CHANGELOG_09-10-2026_DOCUMENT_EDITOR_CONTROLS.md`.

## 09/10/2026 - Document Center Workbench

- Replaced the ordinary Document Studio entry path with a direct Document Center workspace: open a PDF immediately, add text/date/checkmarks, generate a signature from a typed name, and download the finished PDF without first creating a policy or template.
- Added first-class filing to a selected employee record and a company-document destination, plus direct reuse of searchable company PDFs through working copies.
- Preserved optional internal delivery, signature-request tracking, authorization, recent-HR MFA, audit evidence, private storage, and asynchronous document scanning while removing those implementation details from the employee workflow.
- Added retry-safe document save/send behavior, responsive light/dark presentation, and regression coverage for Document Center, Document Studio, the company library, and the complete Time Clock workflow.
- Released source commit `73586c3` as Cloudflare Worker `509d4533-e1d6-4266-abe8-62f6a50eb080`; rollback tag `rollback/pre-document-center-workbench-20260910` points to `d3e9bc0`.
- Verification passed 238 test files / 1,220 tests, 70 pre-release browser checks, the 42-check post-deployment Time Clock matrix, both production origins, and exact live bundle identity.
- Full release evidence: `docs/changelogs/CHANGELOG_09-10-2026_DOCUMENT_CENTER_WORKBENCH.md`.

## 09/10/2026 - SygSphere Mention Send Repair

- Repaired the production `invalid regular expression: quantifier operand invalid` failure that blocked messages containing real-name mentions such as `@Michelle`.
- Replaced dynamic database regex construction with literal token matching, preserved employee-ID mention identity and private execution boundaries, aligned browser punctuation handling, and replaced raw SQL diagnostics with a draft-safe retry message.
- Hardened production verification to use completed MFA and always roll back its test message; removed and verified the absence of the one temporary verification message created while correcting that older probe.
- Released source head `d67aa85` and migration `20260912050000_repair_sygsphere_mention_token_matcher.sql` as Cloudflare Worker `c868692b-5d56-4b00-aafc-e22992cd02e0`; rollback tag `rollback/pre-sygsphere-mention-token-repair-20260910` points to `083d07b`.
- Verification passed 234 test files / 1,207 tests, the 92-check SygSphere/Time Clock desktop/mobile matrix, 20 repeated text-size refresh checks, the real transactional production send path, the 42-check post-deployment Time Clock matrix, both production origins, and byte-for-byte live identity of the main and SygSphere assets.
- Full release evidence: `docs/changelogs/CHANGELOG_09-10-2026_SYGSPHERE_MENTION_SEND_REPAIR.md`.

## 09/10/2026 - Document Access, Upload, and Preview Repair

- Removed redundant free-text access-reason gates from ordinary authorized HR, Licensing, and Client document views/downloads while retaining automatic specific audits, exact permissions, MFA, private storage, quarantine, malware scanning, short-lived access, and dangerous-content blocking.
- Rebuilt the shared PDF viewer around stable in-memory bytes and serialized canvas rendering, then widened and responsively reorganized the preview modal so documents paint reliably and paging/search controls remain readable on desktop and mobile.
- Corrected false-positive upload rejection for normal PDF initial-view actions, safe Office hyperlinks, and supported Windows/browser files whose MIME type is blank or generic; scripts, launch actions, embedded files, macros, ActiveX, OLE, remote templates, linked files, and external data sources remain blocked.
- Released source commit `2328da7` as Cloudflare Worker `29691cf9-16fb-4e02-a913-a90b0ce51e3d`; rollback tag `rollback/pre-document-workflow-repair-20260910` points to `47efe51`.
- Verification passed 234 test files / 1,205 tests, all 106 Document Studio/SygSphere/Time Clock browser checks, the 42-check post-deployment Time Clock matrix, production health/readiness and route checks on both origins, and byte-for-byte live identity for all affected assets.
- Full release evidence: `docs/changelogs/CHANGELOG_09-10-2026_DOCUMENT_ACCESS_UPLOAD_AND_PREVIEW_REPAIR.md`.

## 09/10/2026 - Document Delivery Wizard Presentation

- Refined all four **Send a document** wizard steps with one consistent rounded control system, balanced modal/panel/section padding, larger readable labels and helper text, and clearer light/dark contrast.
- Removed the browser-default monospace appearance from document descriptions and messages by explicitly inheriting SygShift typography across inputs, selects, textareas, and buttons.
- Corrected the employee search field with protected icon space, a 48-pixel control height, readable placeholder text, a 13-pixel radius, and a visible focus state so the magnifying glass cannot overlap the query.
- Added computed-style, overflow, responsive, screenshot, and automated accessibility coverage for the document fields and recipient-selection screen on desktop and mobile in both themes.
- Released source commit `b4c9799` as Cloudflare Worker `4031b5cc-6d02-4cb9-8992-8482caa43803`; rollback tag `rollback/pre-document-wizard-presentation-20260910` points to `530c08a`.
- Verification passed 231 test files / 1,193 tests, 14 focused component/guard checks, 16 Document Studio browser checks, and the 42-check Time Clock matrix before and after deployment. Both production origins are healthy/ready, `/hr/documents` is available, and exact live assets match the verified build.
- Full release evidence: `docs/changelogs/CHANGELOG_09-10-2026_DOCUMENT_DELIVERY_WIZARD_PRESENTATION.md`.

## 09/10/2026 - SygSphere Fast Upload Confirmation

- Removed the stacked, multi-second storage-confirmation waits that kept the **Share a file** dialog open after a normal attachment had already transferred.
- Kept the signed standard upload path for files through 6 MiB, the signed resumable path for larger files, private quarantine, Worker validation, asynchronous malware scanning, participant-only access, and completion-only recovery unchanged.
- Bounded ordinary post-transfer confirmation to two browser attempts and three short Worker visibility checks; if storage is genuinely delayed, **Check upload** still completes the same upload without selecting or transmitting the file again.
- Released source commit `182dcd9` as Cloudflare Worker `3e647311-ff96-4981-a90a-1cd5718cc1a6`; rollback tag `rollback/pre-sygsphere-fast-upload-confirmation-20260910` points to `2a23eae`.
- Verification passed 230 test files / 1,190 tests, 32 focused upload/Worker checks, 46 SygSphere desktop/mobile checks, and the 42-check Time Clock matrix before and after deployment. Both production origins are healthy/ready, exact live assets match, `/sygsphere` is available, and signed-out upload completion remains denied.
- Full release evidence: `docs/changelogs/CHANGELOG_09-10-2026_SYGSPHERE_FAST_UPLOAD_CONFIRMATION.md`.

## 09/10/2026 - Compensation Worklist Approvals

- Turned the Compensation approval worklist into the direct destination for pay-rate decisions: authorized reviewers can open the exact pending proposal, inspect its amount, effective date, proposer, and business reason, then approve or reject it without searching for the employee file.
- Preserved recent-MFA enforcement, `hr.compensation.approve`, independent approval, the self-approval prohibition, required review reasons, append-only decision evidence, and effective-dated compensation history at the existing Worker and database boundaries.
- Added clear loading, recovery, stale-proposal, insufficient-access, and independent-review states, plus immediate Compensation and notification refresh after a successful decision.
- Released source commit `39f1749` as Cloudflare Worker `1f424e63-12e2-46e6-97bb-d5f703214926`; rollback tag `rollback/pre-compensation-worklist-approvals-20260910` points to `6d85e23`.
- Verification passed 230 test files / 1,188 tests, 10 focused approval tests, 2 responsive light/dark browser checks, and the 42-check Time Clock matrix before and after deployment. Both production origins are healthy/ready, the live route and exact assets match, and signed-out decisions remain denied.
- Full release evidence: `docs/changelogs/CHANGELOG_09-10-2026_COMPENSATION_WORKLIST_APPROVALS.md`.

## 09/10/2026 - SygSphere Standard Upload Routing Repair

- Corrected the desktop and mobile SygSphere failure where normal PDFs and photos were authorized but no private storage object was created.
- Routed attachments through 6 MiB through signed standard upload while retaining signed TUS resumable transfer for larger media; both paths still use the same private quarantine, Worker validation, asynchronous malware scan, audit, and participant-access controls.
- Added direct unit and real-component desktop PDF coverage proving storage transfer occurs before upload completion.
- Released source commit `25fa3f3` as Cloudflare Worker `4d30f3ce-6b8d-4808-8ec6-c2f126d78961`; rollback tag `rollback/pre-sygsphere-standard-upload-routing-repair-20260910` points to `33ccf07`.
- Verification passed 229 test files / 1,184 tests, the 88-check combined SygSphere and mandatory Time Clock browser matrix, and the 42-check post-deployment Time Clock matrix. Both production origins are healthy/ready, live assets match exactly, and signed-out completion remains denied.
- Full release evidence: `docs/changelogs/CHANGELOG_09-10-2026_SYGSPHERE_STANDARD_UPLOAD_ROUTING_REPAIR.md`.

## 09/10/2026 - SygSphere Mobile Upload Completion Repair

- Repaired the mobile attachment race that could report an upload as unfinished after its resumable transfer had already completed but before private storage exposed the object to the Worker.
- Added bounded storage confirmation on both sides of finalization and a completion-only **Check upload** recovery action that preserves the selected file, message draft, upload identity, and request reference without retransmitting the attachment.
- Preserved private quarantine, security scanning, authorization, participant access, download behavior, notifications, and all non-SygSphere workflows; no database or production-data change is required.
- Released source commit `36accc2` as Cloudflare Worker `1b607a3b-f6af-4636-8409-127e0ea9c603`; the remote rollback tag is `rollback/pre-sygsphere-mobile-upload-repair-20260910`.
- Verification passed 229 test files / 1,182 tests, 24 focused data/Worker tests, 44 SygSphere desktop/mobile checks, the combined 86-check SygSphere plus mandatory actual-component Time Clock matrix, and the 42-check post-deployment Time Clock matrix. Both production origins are healthy/ready, the live SygSphere route is available, exact assets match, and signed-out completion remains denied.
- Full release evidence: `docs/changelogs/CHANGELOG_09-10-2026_SYGSPHERE_MOBILE_UPLOAD_COMPLETION_REPAIR.md`.

## 09/10/2026 - Small-Screen Shell and SygSphere Laptop Layout

- Replaced the permanent desktop rail with a full-size off-canvas navigation drawer on compact laptops, giving every module the full screen width while preserving all navigation groups, branded launchers, Need Help, and online status.
- Added explicit coverage for widths up to 1280 pixels and common 1366x768 laptops, while preserving the employee's saved rail preference when returning to a larger screen.
- Condensed the SygSphere alert at laptop sizes so conversations, the active message, composer, Send control, and all four required clocks stay visible and usable.
- Released source commit `99f7397` as Cloudflare Worker `a0b20e77-3855-4a17-a8a5-62ca5f92f7e4`; coordinated Worker `1b607a3b-f6af-4636-8409-127e0ea9c603` retains the responsive release alongside the separate SygSphere upload repair. Retained rollback tag `rollback/pre-small-screen-shell-20260910`.
- Verification passed 229 test files / 1,179 tests, the 58-check focused responsive matrix, 120 broad layout checks, the post-deployment 42-check Time Clock matrix, live asset identity, and production health/readiness. Full release evidence: `docs/changelogs/CHANGELOG_09-10-2026_SMALL_SCREEN_SHELL_AND_SYGSPHERE_LAPTOP.md`.

## 09/10/2026 - Attendance Alert Schedule Refresh

- Made the current published schedule authoritative for persistent missing-clock alerts after assignment removal, restoration, shift correction, and schedule revision publication.
- Added deferred database reconciliation triggers, idempotent reopen/resolve behavior, append-only action evidence, and a failure-isolated every-minute Worker safety pass.
- Reconciled production without deleting source history: 45 obsolete revision occurrences were resolved, 12 restored occurrences were reopened for payroll review, and zero unsupported unresolved or active-with-resolved-source alerts remain.
- Applied and recorded migration `20260912020000`, pushed runtime commit `87c250f`, and deployed Cloudflare Worker `427edcaf-4a38-48ec-8c6d-0764b85cf98f`.
- Verification passed 229 test files / 1,176 tests, both production builds, the 42-check actual-component Time Clock matrix, rollback-only live schedule/assignment/salary/Dispatch regression, production health/readiness, and a successful live scheduled refresh.
- Removed the completed initiative from Future Items. Full release evidence: `docs/changelogs/CHANGELOG_09-10-2026_ATTENDANCE_ALERT_SCHEDULE_REFRESH.md`.

## 09/10/2026 - Future Queue Employee Time-Zone Reconciliation

- Removed the completed **Employee-Local Shift Time Presentation** initiative from the active Future Items queue.
- Confirmed the production implementation was released on 09/01/2026 and its employee-local early-clock-in presentation was completed on 09/04/2026.
- Preserved the full implementation and verification evidence in the existing dated changelogs rather than retaining a duplicate queued item.
- Full reconciliation record: `docs/changelogs/CHANGELOG_09-10-2026_FUTURE_QUEUE_TIMEZONE_RECONCILIATION.md`.

## 09/09/2026 - SygTasks Reminders and Repeating Alarms

- Added private self reminders and manager-created assignee reminders to Task Detail, with one-time reminders, persistent alarms, relative or specific Mountain Time scheduling, and optional existing-route email delivery.
- Added a separate SygTasks launcher badge and a server-backed alarm card with Stop, 5/10/15/30/60-minute Snooze, Open Task, and permission-aware Mark Complete actions. The supplied sound repeats in one visible browser tab with roughly six seconds between plays, and its setting remains separate from ordinary notifications and SygSphere.
- Enforced idempotent per-recipient occurrences, due-date reflow, assignment/task/account lifecycle cancellation, private Realtime invalidation, service-only skip-locked processing, and an independent Worker scheduling branch that cannot block timekeeping or other notification jobs.
- Applied production migrations `20260911020000` and forward repair `20260911021000`, released source commit `e8e7dd3` as Cloudflare Worker `f408249b-e093-466f-8dd9-048adde6fc94`, and retained rollback tag `rollback/sygtasks-reminders-pre-release-20260909`.
- Verification passed 228 test files / 1,143 tests, both production builds, 10 responsive SygTasks layout/accessibility checks, the 42-check actual-component Time Clock matrix before and after deployment, both production health/readiness origins, `/tasks`, exact live JS/CSS/audio identity, and the repaired database lint/history checks.
- Full release evidence: `docs/changelogs/CHANGELOG_09-09-2026_SYGTASKS_REMINDERS_AND_ALARMS.md`.

## 09/09/2026 - SygSphere Upload, PWA, and Header Refinement

- Routed every supported SygSphere attachment through private quarantine and asynchronous scanning, preserving the draft and selected file on interruption and adding bounded scan retry without re-upload, safe reference IDs, and Notification Center outcomes.
- Added the native installable SygShift experience with local PWA icons and install guidance inside the existing device-notification settings, while preserving MFA and avoiding protected offline caching.
- Compacted and auto-grew the mobile composer, enlarged the static global date, and clarified per-device push permission and recovery states.
- Applied exact production migration `20260911013000`, released source commit `7aa98c6` as Cloudflare Worker `0852be11-1a59-406d-8ce8-396a7429e06d`, and retained rollback tag `rollback/sygsphere-pwa-pre-release-20260909`.
- Verification passed 226 test files / 1,132 tests, 114 responsive browser checks including the actual Time Clock workflow, the rollback-only production upload lifecycle, live signed-in SygSphere, health/readiness, exact asset identity, PWA assets, and signed-out retry denial.
- Full release evidence: `docs/changelogs/CHANGELOG_09-09-2026_SYGSPHERE_UPLOAD_PWA_AND_HEADER_REFINEMENT.md`.

## 09/09/2026 - SygTasks Parent-Scope Repair

- Repaired the silent SygTasks membership failure that treated an employee's membership on any board as membership on the selected board; Chief Hood's active, eligible account can now be added to another authorized team or company board.
- Qualified all 23 board/task/label parent comparisons in the central mutation function and enabled fail-closed PL/pgSQL ambiguity handling, protecting memberships, tasks, assignments, watchers, labels, checklists, dependencies, comments, and notification recipients from cross-parent matching.
- Applied forward-only production migration `20260910120000`, pushed runtime commit `f943f80` and strengthened regression commit `633597d`, and retained rollback tag `rollback/sygtasks-parent-scope-pre-release-20260909`.
- Verification passed 225 test files / 1,129 tests, TypeScript, zero-warning application lint, both builds, the full rollback-only live scope/data-contract suite, the exact Chief Hood canary, all 42 desktop/mobile Time Clock checks, and live health/readiness with zero leaked fixtures.
- Full release evidence: `docs/changelogs/CHANGELOG_09-09-2026_SYGTASKS_PARENT_SCOPE_REPAIR.md`.

## 09/09/2026 - SygTasks Communication Navigation Removal

- Removed the duplicate SygTasks entry from Communication while preserving the permanent branded lower-sidebar launcher and the `/tasks` route.
- Communication now contains only Announcements, Notifications, and Reports; no database, permission, task-data, notification, timekeeping, payroll, scheduling, HR, ticket, or SygSphere behavior changed.
- Released source commit `0f1fa0d` as Cloudflare Worker `d10c2ef1-b32d-40bf-a96b-c3daef064e03`; both production domains are healthy/ready, `/tasks` returns HTTP 200, and the live entry/SygTasks assets match the verified build byte-for-byte.
- Verification passed 224 test files / 1,127 tests, TypeScript, zero-warning lint, both builds, 18 focused navigation/launcher tests, and the 54-check desktop/mobile launcher and Time Clock preservation matrix.
- Full release evidence: `docs/changelogs/CHANGELOG_09-09-2026_SYGTASKS_COMMUNICATION_NAVIGATION_REMOVAL.md`.

## 09/09/2026 - Split-Shift Return and Request Notifications

- Enabled an employee to clock out for an unpaid appointment and return to the same assigned shift as a new append-only segment, including a bounded six-hour post-shift recovery window and a clear **Resume work** action across Home and Time & Attendance.
- Routed operational requests, time corrections, HR self-service/document work, independent lifecycle/candidate/compensation/payroll approvals, and signature actions into the existing live Notification Center using effective permissions, supervisor scope, active-account checks, maker-checker separation, and privacy-safe outcome messages.
- Protected unresolved workflow alerts from dismissal and **Clear all**, retained resolved alerts as completed history, and consolidated 39 existing compensation proposals into four reviewer queue alerts instead of 156 individual notifications.
- Applied and recorded exact migration `20260910110000`, pushed source commit `5648265`, retained rollback tag `rollback/split-shift-notifications-pre-release-20260909`, and deployed Worker `7059b973-0e4d-4ded-9019-8dd2b2e7496f`.
- Verification passed 224 test files / 1,126 tests, TypeScript, zero-warning lint, both builds, the linked rollback-only migration/lifecycle suite, and the 42-check actual-component Time Clock matrix both before and after deployment. Live health/readiness, exact release assets, 12 workflow triggers, recent automatic Timekeeping runs, and zero persisted test punches passed.
- Full release evidence: `docs/changelogs/CHANGELOG_09-09-2026_SPLIT_SHIFT_RETURN_AND_REQUEST_NOTIFICATIONS.md`.

## 09/09/2026 - SygTasks Production Redesign

- Rebuilt SygTasks as a branded, responsive work-management workspace with an always-visible first-position launcher, exact My Work summaries, every authorized board, server-backed search/filter/pagination, List and Board views, rounded creation/detail/settings dialogs, and permission-aware assignment.
- Preserved the existing SygTasks domain and Realtime behaviors while adding stable retry identities, Back/Forward state synchronization, server-authoritative Denver date classification, atomic create-and-assign, and owner-only personal-board enforcement for managers and ordinary employees alike.
- Applied exact isolated migration `20260910100000`, pushed source commit `edc3f77`, and retained remote fallback tag `rollback/sygtasks-redesign-pre-release-20260909` without using the unsafe broad migration path.
- Verification passed 224 test files / 1,124 tests, TypeScript, zero-warning lint, both production builds, 40 focused SygTasks tests, the 10-check responsive visual/accessibility matrix, the 50-check pre-release actual-component Time Clock/launcher matrix, the rollback-only live database contract, and the 38-check post-deployment Time Clock workflow.
- Deployed Cloudflare Worker `ee2ee67a-fc32-447d-8ca6-6d142a6264df`; primary/fallback health and readiness, `/tasks`, database signatures/grants/index/history, and byte-exact live SygTasks assets all passed.
- Full release evidence: `docs/changelogs/CHANGELOG_09-09-2026_SYGTASKS_PRODUCTION_REDESIGN.md`.

## 09/09/2026 - Additive Role Reports Access Repair

- Confirmed Zach's active production account owns Recruiting & Licensing plus assigned Admin and Human Resources access, with verified MFA and all required Reports permissions; no employee role or security record was changed.
- Replaced the Reports landing summary's remaining legacy single-workforce-role authorization check with the canonical effective `reports.view` boundary, so all assigned roles and direct overrides are evaluated consistently.
- Preserved MFA enforcement: an authorized additive-role session succeeds only at verified assurance, while users without the effective permission and authorized users at AAL1 remain denied.
- Applied production migration `20260910090000`, pushed implementation commit `f073f30` and rollback-only regression commit `81ded88`, and retained rollback tag `rollback/reports-effective-role-pre-fix-20260909`.
- Verification passed 220 test files / 1,101 tests, TypeScript, zero-warning lint, both builds, all 38 protected Time Clock browser checks, the rollback-only database permission/MFA matrix, Zach-context report execution, and live health/readiness. No application redeploy was needed because the repaired boundary is entirely database-resident.
- Full release evidence: `docs/changelogs/CHANGELOG_09-09-2026_ADDITIVE_ROLE_REPORTS_ACCESS_REPAIR.md`.

## 09/09/2026 - Approved Workflow Quick Wins

- Released the six approved usability and access corrections together: clearer My Time summary cards, separate Employee Lifecycle create/manage actions, secure Forgot Username recovery, additive multi-role report access, owner-only personal SygTasks boards, and the centralized secure PDF viewer in SygSphere.
- Enforced personal-board privacy in database read/write helpers, membership and assignment mutations, Realtime delivery, and notification recipients rather than relying on hidden interface controls.
- Added a generic, rate-limited username-reminder workflow that stores only hashed request identifiers, prevents account discovery, preserves MFA/password state, and uses the audited SygShift email path.
- Applied and verified production migration `20260910070000`; forced RLS, service-only username-claim execution, personal-board mutation guards, and zero cross-owner personal-board visibility were confirmed.
- Verification passed 220 test files / 1,100 tests, TypeScript, zero-warning lint, both production builds, targeted quick-win coverage, and the mandatory Time Clock browser workflow. Released commits `ddc8506` and `0ec878f` as Cloudflare Worker `fc6a1ae7-0829-4254-8a77-2d728175f7ab`; live health, readiness, exact asset identity, and the signed-out username-recovery boundary passed.
- Full release evidence: `docs/changelogs/CHANGELOG_09-09-2026_APPROVED_QUICK_WINS_RELEASE.md`.

## 09/09/2026 - SygTasks Dark Mode Readability Repair

- Reconnected the complete SygTasks workspace and dialogs to SygShift's canonical light/dark foreground, muted, border, surface, control, and semantic-state tokens.
- Corrected the undefined accessibility helper class that exposed search and filter labels as visible toolbar text.
- Added SygTasks-specific source guards and a rendered light/dark desktop/phone matrix covering empty and populated states, semantic chips, dialogs, WCAG contrast, and containment.
- Verification passed 210 test files / 1,053 tests, the fresh 250-check desktop/mobile browser matrix, and all 38 protected Time Clock workflows. Exact production identity is recorded in `docs/changelogs/CHANGELOG_09-09-2026_SYGTASKS_DARK_MODE_READABILITY.md`.
- Released source commit `3f3835a` as Cloudflare Worker `5a3e37d6-1b3c-4038-9fc2-f6187b97793d`; live health, complete readiness, exact SygTasks assets, signed-out route protection, and the repeated 38-check Time Clock matrix passed.

## 09/08/2026 - Communications, Tasks, Documents, and Sygilant Launch

- Consolidated ticket-opening delivery, exact effective-role routing, safe notification clearing, and queue ownership so specialized timekeeping/HR processors retain their work.
- Expanded SygSphere with authenticated live delivery, recoverable supplied audio, profile photos, mentions, private previews/downloads, larger protected image uploads, readable text sizing, and mobile-safe composition.
- Added the first production SygTasks work-management foundation with private personal/team/company boards, assignment, followers, status, priority, dates, labels, checklists, dependencies, comments, activity, notifications, and live refresh.
- Added privacy-safe write-up delivery, easier outside-document signature preparation, completed-PDF access, and visible signature completion pages when a template has no placed signature field.
- Extended synchronized inactivity handling to a 55-minute warning and 60-minute sign-out, mapped Dispatcher into the effective role system, and added the permanent branded Sygilant launcher.
- Activated the one-time server-signed SygShift-to-Sygilant bridge only after the reciprocal Sygilant consumer, independent secrets, exact database migration, and fail-closed live boundary were verified.
- Applied the seven SygShift-owned migrations individually, preserving the divergent remote-only history; all protected release details and remaining parity boundaries are recorded in `docs/changelogs/CHANGELOG_09-08-2026_COMMUNICATIONS_TASKS_DOCUMENTS_AND_PLATFORM_LAUNCH.md`.
- Pre-release verification passed 207 test files / 1,027 tests, the 236-check desktop/mobile browser matrix, all 38 protected Time Clock workflows, access inventory, exact database rehearsals, TypeScript, lint, and production build. The production Worker identity and post-release canaries are appended to the linked changelog after deployment.
- Released source commit `48e4fcb` (runtime implementation `799f0a3`) as Cloudflare Worker `ce87a2cc-7027-43b3-a0a7-12799e5a44cb` after regenerating and validating the checked-in Worker environment declarations. Live health/readiness, exact asset identity, CSP destination, provider denials, reciprocal consumer denials, the scheduled timekeeping cron, and the repeated 38-check Time Clock matrix passed; only the signed-in employee handoff remains a user-present acceptance canary.

## 09/08/2026 - Source Authority Hygiene

- Removed inherited development-tool and provider-specific references from owned documentation,
  configuration examples, and the HR packaging runtime default.
- Preserved the explicit Python-command override and made no product, identity, database, or production
  behavior change.
- Detailed verification and rollback notes are recorded in
  `docs/changelogs/CHANGELOG_09-08-2026_SOURCE_AUTHORITY_HYGIENE.md`.

## 09/08/2026 - Canonical Password Recovery Hardening

- Replaced provider action URLs with a first-party single-use token-hash recovery route and fresh-login completion.
- Kept the reset callback and password-completion checkpoint in the stable application bundle so a valid email link cannot depend on a replaceable lazy-loaded deployment chunk.
- Added a timestamped HMAC bridge so Sygilant can invoke SygShift's canonical employee recovery without receiving identity, email, token, or security authority.
- Preserved direct recovery, transactional limits, personal-first delivery, blocked-domain enforcement, MFA, security keys, trusted devices, schedules, payroll, and timekeeping.
- Passed 208 files / 1,034 tests, TypeScript, zero-warning lint, both builds, all 38 mandatory desktop/mobile time-clock checks, and a fresh production build after browser testing.
- Installed the encrypted bridge secret and released source commit `9a3df0a` as Cloudflare Worker `c3b8c7ac-7687-492c-b954-2c4a255916fe`; health, complete readiness, signed bridge acceptance, hostile-origin rejection, stable first-party recovery rendering, and the audited email handoff passed. Inbox receipt and final password submission remain user-present acceptance checks.
- Full release evidence: `docs/changelogs/CHANGELOG_09-08-2026_CANONICAL_PASSWORD_RECOVERY.md`.

## 09/08/2026 - Sygilant To SygSphere Shared Session

- Added a production shared-session receiver that opens the canonical SygSphere workspace from Sygilant without copying messages, files, permissions, or identity records.
- Revalidates every launch against the active SygShift auth account and employee, ignores external role claims, consumes each assertion once, and binds inherited MFA to the real Supabase session.
- Applied production migration `20260908183000` with forced RLS, service-only issuance, expiry and revocation controls, and canonical private audit events.
- Passed 191 files / 936 code tests, all 38 desktop/mobile time-clock workflow checks, and all 60 checks in the SygSphere browser configuration before final release packaging.
- Released commit `54b6414` as Cloudflare Worker version `a04bb509-a0df-4374-b868-e859c71c741b`; health, readiness, method/origin boundaries, missing-launch denial, and the authenticated canonical SygSphere workspace passed live verification.
- Full release evidence: `docs/changelogs/CHANGELOG_09-08-2026_SYGILANT_SYGSPHERE_SHARED_SESSION.md`.

## 09/07/2026 — Scheduled-Only Timecard Visibility Repair

- Corrected Team Attendance so an employee with a published scheduled shift remains visible and searchable even when no punches or other time activity exist.
- Production diagnosis confirmed John Holliday's active account, published September 5 assignment in the latest schedule revision, zero-punch state, and correct server response under Michael Hinz's authorized context. No production time or schedule data was changed.
- Preserved the existing omission of employees with neither schedule nor time activity and made no changes to scheduling, payroll, permissions, or database functions.
- `pnpm check` passed 925 tests / 187 files; all 214 desktop/mobile browser checks passed, including all 38 time-clock workflow checks.
- Released application commit `637b808` as Cloudflare Worker `7a26fab1-b36f-490e-ac79-100c55762c6b`; health, readiness, routes, and the exact deployed Team Attendance asset passed.
- Full release evidence: `docs/changelogs/CHANGELOG_09-07-2026_SCHEDULED_ONLY_TIMECARD_VISIBILITY.md`.

## 09/07/2026 — SygSphere Workspace and Composer Refinement

- Removed the fixed-height mismatch that left an unused page tail below SygSphere; the messaging workspace now fills the exact space remaining beneath the live application header and any shell notices, with scrolling retained inside its panes.
- Changed normal and threaded composers so Enter sends, Shift+Enter inserts a line break, empty messages remain blocked, and the existing send button and idempotent retry path remain available.
- Installed the supplied Franklin notification tone as a separate content-versioned SygSphere asset. The SygShift system/ticket notification and login sounds remain unchanged.
- Added exact-audio decode/hash, desktop/mobile keyboard, full-height shell, messaging, and time-clock regression coverage. Full release evidence is in `docs/changelogs/CHANGELOG_09-07-2026_SYGSPHERE_WORKSPACE_COMPOSER_SOUND.md`.

## 09/06/2026 — SygSphere Messaging

- Added branded company messaging with direct/group/channel conversations, threads, independent live alerts and unread state, drafts/retry, search, saved/pinned messages and private scanned attachments.
- Kept SygSphere authorization, cache keys, Realtime topics, styling and notification delivery separate from existing operational workflows.
- Verified all 923 code tests and 208 desktop/mobile browser checks, including 38 actual time-clock workflow cases. Additive database and exact release/history transactions passed rollback-only rehearsals.
- Release status, recovery version and deferred capabilities: `docs/changelogs/CHANGELOG_09-06-2026_SYGSPHERE_MESSAGING.md`.

## 09/06/2026 — Unified Employee Role Assignment

- Replaced the separate Workforce Role and specialized-access controls in User Accounts > Manage User with one searchable role list.
- Refined the live role selector into readable two-column desktop cards and single-column mobile cards with larger type, consistent cushioning, concise plain-language summaries, and clear security/default badges.
- Made the role library collapsed by default, added a compact assigned-role/default summary, repaired search-field icon spacing and rounding, and added lower cushion beneath role-status pills.
- Displayed the ordinary `Human Resources Employee` access role as `Human Resources` in this assignment interface while preserving its canonical database identity and permissions.
- Kept the existing operational-role and additional-role storage contract so scheduling, timekeeping, MFA requirements, and effective permissions are not redefined by the interface cleanup.
- Added a concise confirmation step for actual role changes; profile-only saves omit role memberships and preserve every existing assignment.
- Added actual-component and rendered browser coverage for additions, removals, cancellation, catalog failure, limited editors, Admin transitions, light/dark mode, desktop/mobile containment, and accessibility.
- No database migration or production employee-role mutation is part of this update.
- Presentation refinement evidence: `docs/changelogs/CHANGELOG_09-06-2026_EMPLOYEE_ROLE_VISUAL_REFINEMENT.md`.
- Collapse/search refinement evidence: `docs/changelogs/CHANGELOG_09-06-2026_EMPLOYEE_ROLE_COLLAPSE_SEARCH_REFINEMENT.md`.

## 09/06/2026 — Canonical Desktop Changelog Folder

- Owner-confirmed Desktop destination: `Desktop/SygShift Changelogs`.
- Updated repository and handoff instructions; keep the versioned source in `docs/changelogs/` and the matching Desktop copy at this exact path. Do not use the older `Desktop\Changelog` destination.
- Documentation-only correction. No application implementation or production deployment is included.

## 09/06/2026 — Document Studio FIDO Recovery

- Reproduced and corrected expired protected-document FIDO evidence returning generic HTTP 500 errors instead of triggering the existing identity-verification popup.
- Confirmed both production workspace queries return the 537-document catalog without changing database records, permissions, or the 15-minute verification policy.
- Added actual Worker and component recovery regressions. Release status and limitations: `docs/changelogs/CHANGELOG_09-06-2026_DOCUMENT_STUDIO_FIDO_RECOVERY.md`.

## 09/06/2026 — HR System v2.1 PDF and Training Rollout

- Prepared 537 canonical PDFs from the supplied HR and Training package, retaining the stronger `GS-HR-101` v2 as the sole canonical interview evaluation and excluding its older duplicate.
- Added one protected, searchable HR/Training catalog with audited PDF preview/download, a dedicated Training Module catalog, existing Action Center assignment/completion integration, and a resumable five-stage import with per-file SHA-256 verification.
- Applied production migration `20260906203000`; the master library remains HR/Admin-only and employees can access only training material actually assigned to them.
- Full implementation and release evidence: `docs/changelogs/CHANGELOG_09-06-2026_HR_SYSTEM_V21_PDF_TRAINING_ROLLOUT.md`.

## 09/06/2026 — System Clock Highlight Cushioning

- Added subtle responsive padding inside the highlighted Mountain/System time clock without changing its fonts, clock face, text, order, or timing behavior.
- Reserved sufficient width for the highlight and used the established constrained-header layout on laptop widths to prevent crowding.
- Runtime changes are CSS-only. Verification and release evidence: `docs/changelogs/CHANGELOG_09-06-2026_SYSTEM_CLOCK_CUSHIONING.md`.

## 09/06/2026 — Notification Sound Replacement

- Replaced the in-app notification tone with the exact supplied MP3 using a content-versioned asset URL to avoid stale browser audio caches.
- Preserved the login audio, sound preferences, mute/volume, duplicate suppression, background delivery, and all other workflows.
- Added asset-identity and native browser decoding/playback checks. Release evidence: `docs/changelogs/CHANGELOG_09-06-2026_NOTIFICATION_SOUND_REPLACEMENT.md`.

## 09/06/2026 — Notification Composer Layout Repair

- Corrected native square fields, monospace message entry, stretched checkboxes, inconsistent gutters, search-icon spacing, and long employee-title containment in the notification composer.
- Kept runtime changes CSS-only and preserved all sending, permission, email, acknowledgment, ticket, sound, clock, and timekeeping logic.
- Added real-component desktop/mobile browser coverage and a source guard. Production QA uses a separate tab without sending notifications or discarding the user's draft.
- Full release evidence: `docs/changelogs/CHANGELOG_09-06-2026_NOTIFICATION_COMPOSER_LAYOUT.md`.

## 09/06/2026 — Early Clock-In / Home Action Repair

- Reproduced the missing-popup path: no shift ID plus a future assignment outside the 12-hour dashboard window returned plain text instead of the structured warning. Home conditionally replaced Clock in with a navigation link in the same situation.
- Restored next-future-assignment visibility and default early-clock resolution, retained Home clock actions, and added safe clock-status error/retry behavior without changing the five-minute guard or access permissions.
- Applied migration `20260906175644`; rollback-only database lifecycle tests passed with zero persisted test punches/audits. The migration itself applied during verification; see the dated changelog for the transaction-boundary note.
- `pnpm check` passed 841 tests / 176 files; the full browser suite passed 170 desktop/mobile checks, including 38 real-component timekeeping regressions.
- Pushed application commit `a93ddb3` and deployed Worker `5e35b1f9-2814-40c1-aa9c-a7eefef8e953`. Health/readiness and exact live Home/Time workspace assets passed; database runtime checks passed again with no persisted test punches/audits. Signed-in production browser verification remains unavailable; rendered interaction tests use isolated transport.

This file is the project handoff trail. Update it whenever production behavior, database functions,
deployment status, or major workflow assumptions change.

## Current production URLs

- Primary app: https://app.sygilant.us
- Worker fallback: https://sygshift.sygilant.workers.dev
- GitHub repo: https://github.com/Jbro9204/SygShift

## Operational notes

- Supabase is the production database.
- Cloudflare Workers serves the app and Worker API.
- Supabase remote migration history contains older remote-only migration entries that are not present locally.
  Because of that, `supabase db push --linked` has previously refused to run.
- For urgent production SQL fixes, targeted migrations have been applied with:
  `pnpm dlx supabase db query --linked --file <migration-file>`
- Do not run Supabase migration repair blindly. First reconcile remote migration history or intentionally apply
  a targeted SQL file.
- Button/action layout is protected by `src/buttonLayoutGuard.test.ts`. Do not add page/card action buttons
  with only generic `.primary-action` / `.secondary-button` sizing; use a local action wrapper or a proven
  shared action container so mobile and narrow-card layouts cannot overlap.

## 09/06/2026

### 09/06/2026 attendance, historical Dispatch, and My Time history

- Implemented canonical attendance reporting with full weekly exports, recorded-type totals separate from review decisions, audited type correction, and current-plus-two-prior employee payroll periods.
- Added revision-aware Dispatch duplicate protection and missed-punch recognition while preserving original punch/payroll references.
- Release verification/status: `docs/changelogs/CHANGELOG_09-06-2026_ATTENDANCE_DISPATCH_HISTORY.md`.

## 09/04/2026

### HR pagination redesign

- Replaced the duplicated `compact-pagination panel` pattern that caused 290-pixel empty pagination slabs across the operational HR platform.
- Added one shared HR pagination component for Recruiting, Onboarding, Leave, Benefits, Compensation, Talent, Learning, Employee Cases, Safety, Assets, Offboarding, Self-Service, Reporting, Automation, and Payroll Integration.
- Empty first pages no longer display disabled navigation or **Items 0–0**; populated pages use a compact desktop footer and responsive phone layout, while an empty later page retains a safe Previous path.
- Preserved page sizes, query offsets, protected APIs, permissions, MFA, approval rules, and all HR records. No database migration was required.
- Full validation passed with 166 test files / 797 tests, both production builds, and 112 desktop/mobile Playwright checks.
- Pushed implementation commit `2036f33` and deployed Cloudflare Worker version `6f95614b-ae44-4020-ad5e-d32109245022`; primary and fallback health/readiness returned HTTP 200 and ready, and live assets contain the new component and responsive styling.
- Full evidence is recorded in `docs/changelogs/CHANGELOG_09-04-2026_HR_PAGINATION_REDESIGN.md`.

### Reported cross-workspace interface cleanup

- Completed the assistant's 24-image review across Schedule, Time Review, Action Center, Directory, Client Directory, Sites & Posts, HR employee records, Document Studio, Payroll, Patrol, and Administration.
- Repaired narrow Dispatch phone-duty cards, standardized the affected modal gutters and responsive actions, balanced Review Queue and Action Center summaries, improved Directory/search/role/pagination presentation, and made Payroll period selection persistent and accessible.
- Added a direct protected `/patrol/operations` route and URL-backed Patrol tabs, eliminating the Page Not Found result without weakening Patrol permissions.
- Consolidated the Administration sidebar into one **Users & Roles** landing page while preserving separate User Accounts and Roles & Permissions authorization boundaries.
- No database migration or production-record change was required.
- Full validation passed: TypeScript, zero-warning application lint, 164 test files / 792 tests, both production builds, and all 110 desktop/mobile Playwright checks.
- Pushed implementation commit `4fde2dc` and deployed Cloudflare Worker version `0233b737-e319-49d1-b13b-6fc927cc2d69`; primary and fallback health/readiness returned HTTP 200 and ready, direct Patrol/Administration routes returned HTTP 200, and deployed assets contained the new route and layout rules.
- Full release evidence is recorded in `docs/changelogs/CHANGELOG_09-04-2026_REPORTED_INTERFACE_CLEANUP.md`.

### West-to-east operational clock order

- Reordered the existing operational clocks to follow the U.S. map from west to east: Pacific, Mountain, Central, Eastern.
- Preserved the dynamic daylight/standard abbreviations, synchronized civilian/24-hour display, clock sizing, responsive layout, and highlighted Mountain **System time** treatment without changing CSS.
- Focused component checks passed 7 of 7, the responsive header suite passed 22 of 22 from 1920 through 320 pixels, and the full `pnpm check` gate passed with 163 test files / 785 tests.
- Pushed implementation commit `fcc2616` and deployed Cloudflare Worker version `d9b31d71-afb4-40d5-b354-1c9adf6f6f03`; primary and fallback health/readiness returned HTTP 200 and ready, and deployed-asset inspection confirmed the requested order.
- No database migration or production-record change was required.

### Employee-local early clock-in warning

- Updated the required early clock-in alert dialog to show the employee/device time zone prominently for current time, clock-in eligibility, shift date, and scheduled start/end.
- Kept Mountain SygShift server time visible only as a secondary verification reference; eligibility remains enforced against trusted database server time and cannot be bypassed by changing a device clock.
- Added the employee's configured continental-US time zone to the structured database rejection as the safe fallback when a browser does not report a supported Eastern, Central, Mountain, or Pacific zone.
- Preserved the existing five-minute clock-in window, non-dismissible acknowledgment, audit history, shift assignments, punches, and payroll behavior.
- Full validation passed: TypeScript, zero-warning application lint, 163 test files / 785 tests, and both production builds.
- Applied and verified migration `20260904122352_employee_local_early_clock_in_display.sql`, pushed implementation commit `5f4767c`, and deployed Cloudflare Worker version `a2b8dbb7-e970-4873-9b7f-9c62c23bb847`; primary and fallback URLs returned HTTP 200.
- Full release evidence is recorded in `docs/changelogs/CHANGELOG_09-04-2026_EMPLOYEE_LOCAL_EARLY_CLOCK_IN.md`.

## 09/03/2026

### Scheduler Dispatch-overlap acknowledgement

- Confirmed the production Scheduler role already owns the protected permissions required to schedule concurrent Dispatch phone duty.
- Added a required, server-authoritative acknowledgement displaying the overlapping Site/Post assignment before the Scheduler can save the permitted Dispatch-plus-one-site combination.
- Kept ordinary overlapping shifts blocked and preserved Dispatch exclusions from scheduled hours, overtime, punches, and missing-clock alerts.
- Added protected audit evidence for the acknowledging Scheduler, employee, both shifts, location/time context, timestamp, and zero payable minutes.
- Full validation passed: TypeScript, zero-warning application lint, 163 test files / 785 tests, both production builds, and a rollback-only MFA Scheduler database test for blocked-without-acknowledgement and accepted-with-acknowledgement behavior.
- Pushed implementation commit `c50c179` and deployed Cloudflare Worker version `141259f7-cdf4-45ee-87d6-9f6fb3e7cee4`; primary and fallback health/readiness returned HTTP 200 and ready, and authenticated production Scheduler QA passed.
- Full release evidence is recorded in `docs/changelogs/CHANGELOG_09-03-2026_SCHEDULER_DISPATCH_OVERLAP_ACKNOWLEDGEMENT.md`.

### Schedule requirement labels and compact operational time header

- Repaired the employee-facing mixed-coverage display so each shift uses its own armed/unarmed requirement instead of inheriting a generic armed label from the shared Post name.
- Centralized requirement-aware shift titles and explicit Armed/Unarmed labels across Schedule, Home, Action Center, open opportunities, My Time, and Time & Attendance without changing assignments, qualifications, or schedule authority.
- Rebuilt the existing four-zone header into one compact integrated date, clocks, and account bar. Eastern, Central, Mountain, and Pacific remain visible; Mountain is highlighted as **System time**.
- Preserved the synchronized server-time anchor and the existing civilian/24-hour teaching format, including values such as `1:00 PM (13:00)`.
- Added responsive four-clock and two-by-two layouts with no hidden zone, clipped afternoon time, or page-level horizontal overflow.
- No database migration, production record, permission, schedule assignment, punch, or payroll change is required.
- Full validation passed: TypeScript, zero-warning application lint, 163 test files / 783 tests, both production builds, and 108 desktop/mobile Playwright checks.
- Pushed implementation commit `f4ec99f` and deployed Cloudflare Worker version `5c6aa879-d39a-41cd-85f4-353b6796516d`; primary and fallback health/readiness returned HTTP 200 and ready.
- Authenticated production verification confirmed four visible clocks, the highlighted **System time** label, requirement-aware **Unarmed coverage** schedule cards, and no horizontal overflow.
- Follow-up legibility refinement increased the clock faces to 32–34 pixels, primary time text to 12 pixels, zone text to 11 pixels, and the **System time** badge to 9 pixels while preserving the compact header and all responsive four-zone layouts.
- Rebased the refinement over the concurrent Client Directory completion, passed the combined `pnpm check` gate with 163 files / 784 tests and all 22 clock-layout browser checks, and pushed commit `e10e913`.
- Deployed the combined branch tip as Cloudflare Worker version `60526ed7-b5d9-4e6c-b2e1-27f64574077e`; primary and fallback health/readiness returned HTTP 200 and ready. Authenticated production measurements confirmed four clocks, the intended 12/11/34-pixel desktop sizing, zero clipped times, and no horizontal overflow.
- A second controlled legibility increment raised the wide clock faces from 34 to 36 pixels, constrained faces from 32 to 34 pixels, desktop time text from 12 to 13 pixels, mobile time text to 12.5 pixels, zone text from 11 to 12 pixels, and the **System time** badge from 9 to 10 pixels.
- Rebased over the concurrent Scheduler Dispatch-overlap acknowledgement without losing either release, passed the combined `pnpm check` gate with 163 files / 785 tests and all 22 clock-layout browser checks, and pushed commit `3c50a88`.
- Deployed Cloudflare Worker version `dccced08-4911-4f72-a041-382dc9b0e2d5`; primary and fallback health/readiness returned HTTP 200 and ready. Authenticated production measurement confirmed four clocks, 13/12/36-pixel desktop sizing, a 10-pixel system badge, zero clipped times, and no horizontal overflow.
- The final gradual legibility increment raised wide clock faces from 36 to 38 pixels, constrained faces from 34 to 36 pixels, phone faces to 35 pixels, desktop time text from 13 to 14 pixels, phone time text from 12.5 to 13 pixels, zone text from 12 to 12.5 pixels, and the **System time** badge from 10 to 10.5 pixels.
- Preserved all four zones and the compact responsive structure; `pnpm check` passed with 163 files / 785 tests and all 22 clock-layout browser checks passed from 1920 through 320 pixels. Pushed implementation commit `4d62085`.
- Deployed Cloudflare Worker version `c69124f0-cda9-4d83-94c5-7e42c1267d27`; primary and fallback health/readiness returned HTTP 200 and ready. Authenticated production measurement confirmed four clocks, 14/12.5/38-pixel desktop sizing, a 10.5-pixel system badge, zero clipped times, and no horizontal overflow.
- Release validation and production deployment evidence are recorded in `docs/changelogs/CHANGELOG_09-03-2026_SCHEDULE_REQUIREMENT_AND_COMPACT_TIME_HEADER.md`.

### Client Directory completion

- Repaired the staged-source dead end by exposing the existing secure create-from-source path alongside searchable matching and explicit exclusion.
- Renamed the workspace to Client Directory while preserving canonical Client Files and added authorized, immutable Michelle source provenance inside each file.
- Added concurrency-safe client numbering and automatic import-batch lifecycle updates.
- Reconciled all 261 rows from Michelle's staged sales list into 219 canonical Client Files and 118 usable contacts: 219 promoted, 17 exact-name matches, 25 headings/blank rows excluded, and 0 pending.
- Released 12 active, 145 prospect, 56 former, and 6 do-not-renew files with 0 exact normalized duplicates or orphaned contacts; no Site, Post, Schedule, or Patrol relationship was guessed.
- Passed TypeScript, zero-warning application lint, 163 test files / 784 tests, and both production builds. Applied production migration `20260903194919_client_directory_completion.sql` and synchronized the next client number to `CLI-1219`.
- Pushed commit `72ed321` and deployed Cloudflare Worker version `3a9eef20-8cdb-475b-af43-35e3dbca7fa7`; primary and fallback health/readiness returned HTTP 200 and ready.
- Authenticated production QA confirmed the complete Directory, status totals, a real imported client/contact, and retained Michelle source evidence.
- Full release evidence is recorded in `docs/changelogs/CHANGELOG_09-03-2026_CLIENT_DIRECTORY_COMPLETION.md`.

### HR Suite operational release

- Released Recruiting, Leave, Benefits, Talent, Learning, Employee Cases, Safety, Assets, Offboarding & Rehire, HR Self-Service, and HR Reporting through a centralized service-only action boundary with exact permissions, audit events, recent MFA for restricted modules, and independent approval where required.
- Repaired pre-existing Stage 6 runtime ambiguities affecting onboarding template tasks, pre-hire duplicate-email checks, and candidate conversion.
- Applied and reconciled forward migration `20260903191657`; verified all 11 release gates enabled and all protected business-record counts unchanged at zero.
- Preserved every employee, access role, role membership, individual override, schedule, time, payroll, licensing, and document record. General HR automation and external payroll/iSolved integration remain gated.
- Passed 163 test files / 783 tests, zero-warning application lint, TypeScript, and both production builds. Pushed commit `4b2703b` and deployed clean Cloudflare version `0ff2cc0a-1876-4d1d-a735-9fd1f582420d`; primary and fallback health/readiness returned HTTP 200.
- Authenticated production QA confirmed Talent & Learning loads as an operational workspace, employee choices resolve through the protected options endpoint, and the responsive HR action dialog renders cleanly without creating a record.
- Full details are recorded in `docs/changelogs/CHANGELOG_09-03-2026_HR_SUITE_OPERATIONAL_RELEASE.md`.

### Future queue reconciliation

- Reconciled Jordan's 09/02 meeting list and related evening decisions against completed production work so finished releases were not placed back into the active queue.
- Added grouped future programs for remaining HR operations and advanced document capabilities, role governance, workforce reconciliation, client import and visibility, Patrol field validation, TrackTik migration, Sygilant shared identity and convergence, SigSales, and trademark research.
- Preserved the existing security, Duo, HR suite, employee-local time, mandatory required-actions, Client Portal, and Indeed items without duplication.
- Added a consistent execution-instructions block to all 16 active initiatives covering prerequisites, named decisions and source inputs, safe implementation order, canary and rollback expectations, operational validation, and closure evidence.
- Made no production, database, permission, employee, scheduling, timekeeping, document, or client-data change.
- Full details are recorded in `docs/changelogs/CHANGELOG_09-03-2026_FUTURE_QUEUE_RECONCILIATION.md`.

### Scheduled Overtime Forecast report

- Added a dedicated Sunday-through-Saturday planning report that identifies employees assigned above 40 hours before the week starts, separates armed and unarmed coverage, and shows every contributing Site/Post shift and approval note.
- Uses the latest draft schedule when present and otherwise the current published revision. Supplemental Dispatch phone duty is excluded so concurrent phone coverage does not duplicate scheduled hours.
- Added an armed Flex capacity planning section with explicit availability-review language plus an audited three-sheet Excel export for management review.
- Protected report access with verified MFA plus `time.reports.view`; export additionally requires `reports.export`. Anonymous and PUBLIC function execution are revoked.
- Preserved all employees, schedules, shifts, assignments, punches, and payroll records. Migration `20260903154821` was applied and reconciled after rollback compilation and live read-only validation.
- Live validation for 09/06–09/12 found four projected-overtime employees, including two with armed coverage, totaling 45 projected overtime hours on published revision 3.
- Full validation passed with 162 test files / 777 tests, zero-warning lint, TypeScript, and both production builds.
- Pushed implementation commit `d989764` and workbook-presentation refinement `71e40c5`, then deployed Cloudflare Worker version `1421a6b9-18fd-4430-9353-61a7e126132e`. Authenticated production verification confirmed the report, shift-detail modal, and audited Excel download; primary and fallback health/readiness checks returned HTTP 200.
- Rebuilt the report header and controls after visual review: Back is now compact navigation, the title/export action share a balanced two-column header, filters align on one desktop grid, and the selected week/revision and calculation note use separate compact status rows. Responsive layouts were rendered at 1440px, 1024px, and 390px plus dark mode; all four checks passed without overflow or accessibility violations.
- Pushed presentation commit `6320175` and deployed Cloudflare Worker version `1b2fbf0c-b6a3-440a-a687-827def14c5d3`; primary and fallback API health/readiness and the report route returned HTTP 200, and the live stylesheet contains the new report layout system.
- Full details are recorded in `docs/changelogs/CHANGELOG_09-03-2026_SCHEDULED_OVERTIME_FORECAST.md`.


### Concurrent Dispatch phone-duty assignment

- Classified the existing **Dispatch Phone Coverage** schedule source as an explicit supplemental duty and now permit it to overlap one normal Site/Post responsibility for the same employee.
- Kept ordinary physical-shift overlaps blocked. Dispatch with Dispatch and Dispatch with Training also remain blocked.
- Excluded the supplemental Dispatch duty from clock eligibility, new time-event creation, missing-clock exceptions, attendance alerts, and scheduled-overtime minutes so the same elapsed time is not counted twice.
- Added auditable assignment evidence and visible **Dispatch phone duty** labels throughout the Schedule views. No new pay premium, stipend, or compensation rule was inferred.
- Preserved all existing employees, shifts, assignments, punches, and historical Dispatch-linked time events. Migration `20260903132400` was applied and reconciled; direct database checks confirmed Dispatch + Post is allowed while Post + Post remains blocked.
- Full validation passed with 159 test files / 767 tests, zero-warning lint, TypeScript, and both production builds. Pushed commit `376a093` and deployed Cloudflare Worker version `8d0b8974-8f05-4985-b448-3ac830f315be`; primary and fallback health/readiness checks returned HTTP 200.
- Full details are recorded in `docs/changelogs/CHANGELOG_09-03-2026_CONCURRENT_DISPATCH_PHONE_DUTY.md`.

### Scheduler Leave Unassigned repair

- Restored the ability to save a draft shift as **Leave open / unassigned**. A disabled scheduled-overtime preview had been reported as pending by the query client and was incorrectly disabling the save action even though no employee required validation.
- Scoped overtime preview pending/error enforcement to actual employee assignments and cleared stale overtime error/approval presentation when the assignment is removed.
- Preserved the existing server-side draft update, assignment removal, overlap, overtime, credential, availability, publication, and audit controls.
- Added focused regression coverage; full validation passed with 158 test files / 763 tests and both production builds.
- Pushed implementation commit `bf4e570` and deployed Cloudflare Worker version `e4d89663-837b-415b-8a5d-e41fa4995b98`. Primary and fallback application, health, and readiness checks returned HTTP 200.

## 09/02/2026

### Document Studio Human Resources access boundary

- Restricted the complete Document Studio to the exact `documents.workspace.view` permission, assigned by default only to Admin, Human Resources Manager, and Human Resources Employee. Other roles require an explicit grant.
- Replaced the employee-facing Document Library entry with a separate **My Documents** workspace containing only the signed-in employee's assigned forms, signature actions, requested uploads, previews, downloads, and completed records.
- Enforced the boundary in navigation, both management routes, employee-file/onboarding deep links, every management Worker handler, service-only database functions, the template catalog wrapper, and HR employee-file document summaries.
- Preserved self-service document endpoints and all existing employee, access, document, workflow, and signature records. Migration `20260903020750` verified record counts and permission fingerprints before commit.
- Full validation passed: TypeScript, zero-warning lint, 157 test files / 760 tests, both production builds, 23/23 focused access guards, and 12/12 responsive light/dark browser checks with accessibility validation.
- Pushed implementation commit `2f5b143` and test commit `ba190d9`, applied and reconciled the migration, and deployed Cloudflare Worker version `5ce97fd2-b8d7-4e21-b530-187b78b5fbac`. Primary and fallback application, health, and readiness checks returned HTTP 200; anonymous Studio API access returned HTTP 401.
- Full details are recorded in `docs/changelogs/CHANGELOG_09-02-2026_DOCUMENT_STUDIO_HR_ACCESS_BOUNDARY.md`.

### User Account role assignment cleanup

- Replaced the duplicated **Role** plus scrolling **Additional access roles** presentation with a clearly labeled **Workforce role** and a compact **Department & management access** control.
- Built-in roles no longer repeat in the specialized selector. Assigned packages appear once as removable cards and remaining specialized roles use one bounded add-role dropdown.
- Removed the redundant **Primary Supervisor** line from employee summaries and directory rows when a named package such as Human Resources Manager is already displayed.
- Preserved the underlying workforce-routing and effective-permission model, every existing assignment identifier, audited atomic saves, and MFA-sensitive access controls; no database or employee record was changed by the release.
- Full validation passed: TypeScript, zero-warning lint, 156 test files / 755 tests, both production builds, and 4/4 focused desktop/mobile accessible browser checks.
- Pushed implementation commit `d15753f` and deployed Cloudflare Worker version `2f81d99f-f42e-4dd2-b8c0-7ede951d2d44`; primary and fallback app, health, and readiness endpoints returned HTTP 200 and the production User Accounts bundle contains the new experience without the legacy labels.
- Full details are recorded in `docs/changelogs/CHANGELOG_09-02-2026_USER_ACCOUNT_ROLE_ASSIGNMENT_CLEANUP.md`.

### Protected PDF preview repair

- Replaced the final iframe-based protected PDF previews in Licensing Center and Client Files with the shared PDF.js canvas viewer already used by Document Studio and employee signature documents.
- Fixed Chrome's blocked-page failure without weakening the application content-security policy or changing private storage, permission, recent MFA/FIDO, business-reason, no-store, download, or audit controls.
- Added an explicit protected-PDF loading state, widened the Client Files preview modal, and added guards that fail if iframe previews return.
- Full validation passed: TypeScript, zero-warning lint, 156 test files / 755 tests, both production builds, and 20/20 focused desktop/mobile light/dark browser checks.
- Pushed implementation commit `fe9e99e` and deployed Cloudflare Worker version `0e57e4a9-ff51-4c06-bcb3-16c49fc501ad`; primary and fallback app, health, and readiness endpoints returned HTTP 200 and the production bundles contain the shared viewer with no iframe token.
- Full details are recorded in `docs/changelogs/CHANGELOG_09-02-2026_PROTECTED_PDF_PREVIEW_REPAIR.md`.

### Protected Document Studio production activation

- Added an isolated Cloudflare Container running pinned ClamAV 1.5.4, a one-file Cloudflare Queue consumer, bounded retry/dead-letter handling, checksum verification, and automatic deletion of rejected quarantined objects.
- Added an append-only production release-evidence ledger. Core document gates can activate only after the same canary run proves a clean file, known-malware rejection, and private-storage write/read/delete/restore verification.
- Enabled company/shared HR records, automatic inventory refresh while scans are pending, and safe browser-readable previews for clean Word and Excel files while retaining the exact original for authorized download.
- Core activation covers the protected workspace, processing, and internal employee signature routing. OCR, native PDF editing/redaction/page operations, regulated-document automation, external signers, and organizational seals remain fail-closed because those separate capabilities are not implemented.
- Production canary `361b9d1e-b63a-41f7-bf21-2319ddd5837a` passed clean-file detection, EICAR rejection, and private-storage recovery using ClamAV 1.5.4. The document pipeline, workspace, processing, and internal-signature gates are now enabled; every HR storage bucket remains private.
- Applied and reconciled both production release migrations, deployed Cloudflare version `933343fe-3975-485c-bf3e-94c50aec835f`, passed post-deployment lifecycle canary `69fdc03a-2e27-43b9-a9de-a5b0a23d0063`, and verified primary/fallback health and readiness at HTTP 200. Validation passed TypeScript, zero-warning lint, 155 test files / 750 tests, both production builds, four targeted release guards, and eight responsive light/dark Document Studio browser checks.
- Advanced editing, regulated-document automation, external signers, and organizational seals remain fail-closed because those separate capabilities are not implemented; the production interface does not advertise them as operational. Full evidence is recorded in `docs/changelogs/CHANGELOG_09-02-2026_DOCUMENT_STUDIO_PRODUCTION_ACTIVATION.md`.

### Searchable Guardianship HR forms library

- Indexed all 56 controlled forms from the supplied Guardianship HR Template Library v1.0 with authoritative code, title, category, record class, purpose, source filename, sensitivity, role audience, and plain-language aliases.
- Added one shared, server-filtered catalog in employee My Documents and HR Document Studio, plus an all-employee **Document Library** navigation entry.
- Added search, category/audience filters, expandable details, and compact 5/10/20 pagination with 10 rows by default.
- Kept completed employee records separate and left protected file upload, preview, and download gates unchanged; entries remain **Indexed** until their canonical clean source is deliberately released.
- The production rollback rehearsal compiled the complete migration and rolled back all 56 catalog rows and schema objects cleanly while preserving 78 employees, two role assignments, zero overrides, and the existing zero-document baseline.
- Applied and recorded migration `20260902232050_searchable_hr_template_library.sql`, pushed implementation commit `7834464`, and deployed Cloudflare Worker version `915f4548-ab9e-40ab-94af-b755d466c542`.
- Full validation passed: TypeScript, zero-warning lint, 154 test files / 746 tests, production builds, and all 100 desktop/mobile browser checks. Primary and fallback health/readiness returned HTTP 200 and the anonymous library endpoint returned the expected HTTP 401.
- Full release status is recorded in `docs/changelogs/CHANGELOG_09-02-2026_SEARCHABLE_HR_DOCUMENT_LIBRARY.md`.

### My Time pay-period total alignment

- Repaired My Time's pay-period query order: employee views now load authoritative payroll rules first, calculate the anchored range from the trusted server timestamp, and only then request review rows.
- The displayed period now comes from the returned review boundaries, so a card can no longer be labeled with one date range while totaling another. Time Command Center employee totals use the same rule-first boundary.
- Read-only production diagnosis confirmed the report: the correct 08/23–09/05 range contains 2,406 paid minutes (40.10 hours), while the incorrect 08/30–09/12 fallback contained 1,206 minutes (20.10 hours). No production records were changed.
- Full validation passed: TypeScript, zero-warning lint, 152 test files / 737 tests, both production builds, and all 88 desktop/mobile Playwright checks.
- Pushed implementation commit `f33b19f` and deployed Cloudflare Worker version `f42d7e80-a378-44fc-ac57-acdad654064a`; primary and fallback login, health, readiness, and deployed asset checks passed.
- Full details are recorded in `docs/changelogs/CHANGELOG_09-02-2026_MY_TIME_PAY_PERIOD_TOTAL_ALIGNMENT.md`.

### Patrol route edit and address persistence repair

- Repaired the existing-route branch of `save_patrol_route`, which rejected every route edit with PostgreSQL `42702` because the local `route_id` variable conflicted with the route-version column.
- Kept the versioned-route model, permissions, audit history, and public function contract intact while giving the local identifier a distinct name and qualifying the version lookup.
- Rollback-only production saves before and after release confirmed that an existing route advances to its next version and retains street, city, state, and postal code without leaving diagnostic data behind.
- Production remains unchanged at 2 routes, 2 versions, 11 current stops, and zero populated stop addresses; real addresses must be re-entered once now that saves work.
- Full validation passed: TypeScript, zero-warning lint, 151 test files / 734 tests, and both production builds. Applied and recorded migration `20260902214839_patrol_route_update_persistence.sql` and deployed Worker version `a0bf6721-4fc6-458d-bf7e-61c1beda9e0f`.
- Primary and fallback login, health, and readiness returned HTTP 200. Full details are recorded in `docs/changelogs/CHANGELOG_09-02-2026_PATROL_ROUTE_EDIT_AND_ADDRESS_PERSISTENCE.md`.

### Enterprise Document Studio and electronic signatures

- Extended the dormant secure HR document platform into one shared Document Studio with versioned policies, templates, field definitions, record associations, signature envelopes, signer consent/authentication evidence, saved signatures, exact-version finalization, immutable signed PDFs, and audit certificates.
- Added protected management and employee interfaces, a PDF.js viewer, compact bounded worklists, homepage pending-document actions, FIDO/authenticator step-up, retry/backoff/dead-letter processing, and audit-safe downloads.
- Kept upload, processing, signatures, advanced editing, regulated documents, external signers, and seals fail-closed. No HR document, template, envelope, signature, or role assignment was created during installation.
- True OCR, native PDF content editing, irreversible redaction, page restructuring, and malware release remain blocked on an approved document-processing/scanner service and recovery canary; no fake controls were exposed.
- Applied and recorded production migration `20260902202948_enterprise_document_studio.sql`; preservation verification retained 78 employees and the existing access/document baselines, confirmed all seven release gates disabled, all new private tables under row-level security, and zero browser-role access to the service routines.
- Full validation passed: TypeScript, zero-warning lint, 151 test files / 733 tests, production builds, and all 88 desktop/mobile Playwright checks. Deployed Cloudflare Worker version `387f7f00-1527-4e87-bb97-e313f3901eab`; primary and fallback health/readiness returned HTTP 200 and ready.
- Full details and final release evidence are recorded in `docs/changelogs/CHANGELOG_09-02-2026_ENTERPRISE_DOCUMENT_STUDIO_AND_SIGNATURES.md`.

## 09/01/2026

### Action Center active/history separation

- Added clear **Needs Attention**, **In Progress**, and **History** views to the Action Center. Completed records now leave the active queue while remaining permanently traceable.
- Added a protected, read-only history query over the authoritative announcement acknowledgment, training assignment, schedule acknowledgment, and HR workflow task records; no duplicate history store was created.
- Added search, action/outcome/date filters, 5/10/20 pagination with 10 rows by default, compact light/dark layouts, and a read-only detail modal with original context, employee, timestamps, resolver, resolution source/note, and applicable site/post information.
- Self history requires `actions.self.view`. Authorized team history requires current MFA and remains independently restricted by each source's management permission.
- Migration preservation checks confirmed zero action-record or access-control mutations. Production retained 693 schedule acknowledgment records and the existing role assignment/override counts.
- Full validation passed: type checking, zero-warning lint, 146 test files / 707 tests, both production builds, and 62 responsive light/dark browser checks.
- Applied and reconciled forward migration `20260902080000_action_center_history.sql`, pushed implementation commit `57a2d78`, and deployed Cloudflare Worker version `9dd4d714-f1df-4f8f-bcdf-cb16f80c7f3c`.
- Primary and fallback login, health, and readiness returned `200`; live authenticated smoke tests confirmed 10-row paginated history and active-only queue states.
- Full details are recorded in `docs/changelogs/CHANGELOG_09-01-2026_ACTION_CENTER_HISTORY.md`.

### Mandatory authenticated cursors and restored Human Resources Employee role

- Added one centralized six-state premium-gold cursor system for authenticated fine-pointer sessions: default, action, text, busy, move, and blocked. Signed-in desktop users cannot opt out; public login, touch/coarse devices, and forced-colors accessibility environments retain appropriate native cursors.
- Kept all assets local and 24 by 26 pixels, supplied semantic native fallbacks, preserved resize cursors, and added no JavaScript cursor follower, pointer tracking, animation loop, or dependency.
- Restored **Human Resources Employee** as the normal protected, MFA-required HR role with the exact original 78-permission scope and moved the one prior HR assignment back to it while preserving assignment metadata.
- Kept **Human Resources Manager** separate and unchanged with 110 enabled permissions and no current assignment. Migration assertions preserved every unrelated role, permission bundle, assignment, override, and catalog record and added private audit evidence.
- Full validation passed: type checking, zero-warning lint, 145 test files / 702 tests, Worker/client builds, and 60 desktop/mobile browser checks. Cursor-specific checks passed in Chrome, Edge, and Firefox, including forced-colors, coarse-pointer, scaling, and zoom coverage. Safari requires physical validation outside the Windows release host and retains native fallbacks.
- Applied and reconciled forward migration `20260902070000_human_resources_employee_role_split.sql`, pushed implementation commit `259c940`, and deployed Cloudflare Worker version `d4792c75-e14a-4579-a984-9d04984aeaa0`.
- Primary and fallback login, health, and readiness returned `200`; all six live cursor assets returned `200` as SVG, and the deployed JavaScript/CSS contain the authenticated trigger and centralized accessibility-safe mappings.
- Full details are recorded in `docs/changelogs/CHANGELOG_09-01-2026_AUTHENTICATED_CURSOR_SYSTEM_AND_HR_ROLE_SPLIT.md`.

### Human Resources Manager and role-category controls

- Upgraded the existing protected `human_resources` role in place to **Human Resources Manager**, preserving its role ID and existing one-employee assignment.
- Granted every current active HR & Finance permission plus supporting employee-lifecycle, licensing, communications, reporting, payroll-preparation, and time-management access; roles/security administration, maintenance/backend controls, destructive deletion, account-security administration, sites, patrol, and schedule management remain excluded.
- Production verification confirmed 110 intended permissions, 110 enabled, zero missing, and zero extra; the migration also verified that assignments, individual overrides, every other role, every other permission bundle, and the permission catalog were unchanged.
- Added category-level **Select all** and **Clear all** to Create Role and existing-role editing. Actions use the complete category even during a filtered search and preserve selections in unrelated categories.
- Full validation passed: type checking, zero-warning lint, 143 test files / 695 tests, access-control inventory, HR Admin baseline, Worker/client builds, and responsive desktop/mobile browser checks.
- Applied forward migration `20260902050000_human_resources_manager_complete_authority.sql`, reconciled only that exact migration marker, and deployed Cloudflare Worker version `ffbd5c87-b5e0-4f40-9758-c5a8710a25fc`.
- Primary and fallback login, health, and readiness returned `200`; the live Roles & Permissions asset contains the category controls.
- Full details are recorded in `docs/changelogs/CHANGELOG_09-01-2026_HUMAN_RESOURCES_MANAGER_AND_ROLE_CATEGORY_CONTROLS.md`.

### System-wide identity verification triggers

- Replaced protected-access MFA dead ends with one shared application-level identity checkpoint that opens automatically on explicit server `*_mfa_required` responses and retries the blocked action once after successful verification.
- Extended the verified FIDO-first/authenticator-fallback workflow across all Worker-backed HR modules, protected User Administration actions, notification processing, and attendance reporting while preserving the existing context-aware Licensing workflow.
- Coordinated concurrent protected requests behind one modal, rebuilt session/assurance headers for every retry, preserved entered state, and retained the existing 15-minute recent-verification boundary.
- Kept authentication and permission failures blocked, excluded raw `aal2_required` security-key management actions from automatic FIDO authorization, and made cancellation fail closed.
- Added a visible **Verify and retry** recovery action to the Employee File Compensation card for a dismissed or unsuccessful checkpoint.
- No database migration or production record change was required.
- Full validation passed: type checking, zero-warning lint, 142 test files / 693 tests, Worker/client builds, and all 52 responsive light/dark browser checks.
- Deployed Cloudflare Worker version `7ba88d1a-a665-4334-b979-e7bbc5c2e8c6`; primary and fallback login/health/readiness returned `200`, live bundle checks passed, and unauthenticated Compensation and Admin Security Keys routes returned `401`.
- Full details are recorded in `docs/changelogs/CHANGELOG_09-01-2026_SYSTEM_WIDE_IDENTITY_VERIFICATION_TRIGGERS.md`.

### Identity verification and FIDO workflow repair

- Replaced protected Licensing document MFA dead ends with one forced identity-verification modal that supports a registered FIDO2 key and authenticator fallback.
- Preserved selected uploads and written access reasons, then automatically resumed list, upload, preview, or download after successful verification.
- Made account-security key discovery explicit and recoverable so a temporary lookup failure cannot silently hide a registered key or sign the employee out.
- Confirmed Jordan's existing production FIDO credential remains active; no re-enrollment or credential mutation was performed.
- Preserved password-first login, exact Licensing permissions, the 15-minute recent-MFA boundary, authenticator fallback, session-bound FIDO assurance, document audit evidence, and raw-authenticator verification before key-management changes.
- Full validation passed: type checking, zero-warning lint, 140 test files / 685 tests, Worker/client builds, and all 52 responsive light/dark browser checks.
- Deployed Cloudflare Worker version `85034419-a055-4554-9f23-a31611f48f4c`; primary and fallback login/health/readiness returned `200`, live asset checks passed, and protected unauthenticated Licensing and Security Keys routes returned `401`.
- Post-deployment verification confirmed one active and zero revoked keys for `jbrown`. The first physical key touch remains the final real ceremony check because production `last_used_at` is still empty.
- Full release details are recorded in `docs/changelogs/CHANGELOG_09-01-2026_IDENTITY_VERIFICATION_AND_FIDO_WORKFLOW_REPAIR.md`.

### Secure Licensing Center document workflow

- Repaired the credential/license upload failure caused by the old browser-to-Storage RLS boundary by routing upload, list, preview, and download through one authenticated Worker workflow.
- Kept credential files private, removed direct authenticated Storage access, and exposed no storage paths or public URLs to the browser.
- Required exact Licensing or credential-editing permission plus recent authenticator or FIDO2 security-key verification; file access additionally requires a written reason and creates an append-only audit event.
- Added signature/MIME/extension validation, active-PDF rejection, 25 MB limits, SHA-256 checksums, idempotent upload requests, and hidden failed-upload states.
- Added compact five-row document lists with 5/10/20 pagination, responsive light/dark styling, upload progress, in-browser PDF/image preview, and download controls in the credential editor and employee licensing profile.
- Applied and recorded production migration `20260902030000_secure_licensing_document_workflow.sql`; its preservation assertions passed and post-apply verification confirmed five secure functions, no direct browser Storage policy, no browser service-RPC grants, and no existing licensing document/object to alter.
- Full validation passed: type checking, zero-warning lint, 139 test files / 680 tests, Worker/client builds, and all 48 desktop/mobile browser checks.
- Deployed Cloudflare Worker version `137f2bbb-03f8-4e41-9d9e-4734fce4d57a`; primary and fallback health/readiness returned `200`, protected licensing routes returned `401` without authentication, and the live bundle contains the new document workspace.
- Full release details are recorded in `docs/changelogs/CHANGELOG_09-01-2026_SECURE_LICENSING_DOCUMENT_WORKFLOW.md`.

### Full Employee File editing, protected pay rates, and urgent red actions

- Replaced the former mostly read-only Employee File presentation with audited editors for legal identity, employee number, job title, Hourly/Salary timekeeping treatment, Full Time/Part Time/Flex classification, personal/company contact details, home address, and emergency-contact name, relationship, phone, and email.
- Kept start/hire and separation/termination dates in the established audited date editor and kept role, login, permissions, onboarding, leave, and offboarding data in their existing authoritative modules so the release did not create duplicate employee records.
- Required verified MFA, exact HR permissions, a written reason, server validation, and append-only audit evidence for every Employee File mutation; restricted contact information additionally requires `hr.people.restricted`.
- Released base pay only to exact compensation permissions through verified Worker operations sessions and recent MFA. Added effective-dated Hourly, Weekly, Biweekly, Semimonthly, Monthly, and Annual rates with independent maker-checker approval; Human Resources and Operations Manager roles did not receive compensation access.
- Added compensation permissions to the existing system Admin role, preserving the established requirement that Admin has the full permission catalog. No pay amount, work classification, contact, or emergency-contact value was inferred or backfilled.
- Restyled Clock Out and both Report Sick / Call-Off entry points with a shared rounded, raised red treatment, white content, strong focus state, hover lift, and pressed state in light and dark modes.
- Applied production migration `20260902010000_employee_file_editing_and_pay_rates.sql`. Its first attempt rolled back before commit after a preservation assertion referenced the obsolete `private.payroll_batches` name; the corrected migration used `private.payroll_export_batches`, applied successfully, and the remote migration check reports up to date.
- Preservation assertions verified employees, contacts, accounts, roles, individual permission overrides, schedules, time events, payroll export batches, compensation records/proposals/events, and non-Admin permissions were unchanged.
- Full validation passed: type checking, zero-warning lint, 138 test files / 676 tests, Worker/client builds, targeted Employee File, Stage 7 compensation, and Admin validators, plus 44 rendered desktop/mobile browser tests with accessibility and overflow checks.
- Deployed Cloudflare Worker version `ca7d270d-cea9-449d-bef2-0e86bb1679f1`; primary and Worker fallback health/readiness endpoints returned `200`, the production login rendered successfully, and an unauthenticated compensation request returned `401`.
- Full release details are recorded in `docs/changelogs/CHANGELOG_09-01-2026_EMPLOYEE_FILE_EDITING_PAY_RATES_AND_URGENT_ACTIONS.md`.

### Guard Licensing Status report

- Added a dedicated report under Reports for current, expiring, expired, not licensed, pending-review, and restricted guard-license states.
- Kept Licensing Center authoritative and used legal names only; no duplicate license record or alternate editor was created.
- Added active-guard defaults, status totals, focused filters, ten-row pagination, employee detail, and a direct route back to Licensing Center.
- Added a professional two-sheet Excel workbook with an employee summary and complete credential detail, frozen/filterable headers, status colors, and report-scope metadata.
- Excluded emails, phone numbers, notes, document contents, SSN, PHI, payroll, compensation, banking, and tax information from the workbook.
- Enforced `licensing.view`, verified MFA, and `reports.export` at the database boundary and added a private append-only export audit event.
- Applied production migration `20260901230000_licensing_status_report_export.sql`; preservation checks confirmed no employee, credential, role membership, or individual override changed.
- Full validation passed: type checking, zero-warning lint, 134 test files / 659 tests, Worker/client builds, 34 browser tests, and rendered workbook inspection.
- Deployed Cloudflare Worker version `604d6b83-bf35-4239-ae4f-1c1342255209`; the primary and Worker fallback health/readiness endpoints returned `200`, the release is active at 100% of traffic, and the live report bundle/style checks passed.
- Full release details are recorded in `docs/changelogs/CHANGELOG_09-01-2026_GUARD_LICENSING_STATUS_REPORT.md`.

### Global operational time header

- Extended the single authenticated `AppShell` header with Eastern, Central, Mountain, and Pacific analog/digital clocks; no second header or alert system was created.
- Anchored the one-second display timer to the existing maintenance-status server timestamp, with automatic 30-second resynchronization through the shell's existing query. Browser time remains display-only and cannot authorize or record punches, payroll, patrol, or other secured events.
- Added cached IANA-zone formatters with dynamic daylight/standard abbreviations and zone-specific calendar dates.
- Added compact digital formatting that shows parenthetical 24-hour time only during `00:xx` and `13:xx–23:xx`, without changing established time formatting elsewhere in the application.
- Kept Mountain visibly identified as the operational default and preserved employee identity, My Account, Sign Out, sidebar, session, MFA, maintenance, update, and service-status behavior.
- Repositioned the existing rotating alert strip beneath the clocks with inset spacing, rounded containment, immediate text wrapping, and unchanged count, severity, permission, destination, and rotation behavior.
- Verified 1920, 1440, 1280, 1024 expanded, 1024 collapsed, 768, 390, and 320 pixel layouts with no horizontal overflow or clipped clock text. Reduced motion hides the decorative second hand while retaining digital information.
- Full validation passed: type checking, zero-warning lint, 132 test files / 653 tests, Worker/client builds, 32 full browser tests, focused responsive screenshots, and automated accessibility analysis.
- Deployed Cloudflare Worker version `f786e0dd-6337-48ab-9bdf-5bd0ffffafdf`; production app, login, health, readiness, main script, and stylesheet returned `200`, and the live bundle contains the four-zone header and responsive alert treatment.
- Full release details are recorded in `docs/changelogs/CHANGELOG_09-01-2026_GLOBAL_OPERATIONAL_TIME_HEADER.md`.

### Unified editable employment-date workflow

- Removed the obsolete locked employment-date modal from Employment Data Readiness after HR reported that existing dates could not be clicked or corrected.
- Added one shared employment-date editor used by both Employment Data Readiness and the authoritative Employee File.
- Existing start/hire and separation/termination dates are editable from either entry point by MFA-verified users with `hr.people.manage`; every save still requires evidence and a written reason.
- Both entry points now use the same protected database transaction, permanent employee record, and append-only date evidence chain. No duplicate date record or alternate save path was introduced.
- Preserved schedules, punches, active clock sessions, time cards, payroll history, access records, and HR identity backfill controls.
- Added regression guards that reject a return of the legacy disabled inputs or the obsolete “permanent dates cannot be overwritten” notice.
- Full validation passed: type checking, zero-warning lint, 130 test files / 644 tests, Worker build, and client production build.
- Deployed Cloudflare Worker version `7f7d93c5-6cf7-4797-ade9-1cc2e1d925b5`; production app, login, health, readiness, shared editor, Employee File, and Employment Data Readiness assets returned `200`.
- Full release details are recorded in `docs/changelogs/CHANGELOG_09-01-2026_UNIFIED_EDITABLE_EMPLOYMENT_DATES.md`.

### Employee File employment-date maintenance

- Made start/hire and separation/termination dates directly maintainable from the protected Employee File Employment card.
- Required MFA-verified `hr.people.manage`, server validation, a verified evidence source, source reference, and a written reason for every change.
- Updated the permanent employee dates and appended a superseding record to the existing HR effective-date evidence chain in one transaction; no duplicate date-history table was created.
- Added a compact five-entry employment-date history with actor, evidence source, reason, timestamp, and current-evidence status.
- Allowed future start dates only for onboarding employees, required a termination date for separated employees, rejected impossible date order, and kept future separation planning in Offboarding.
- Preserved schedules, punches, active clock sessions, time cards, payroll history, employee access, and all other employee-file modules.
- Applied production migration `20260901210000_employee_file_employment_date_maintenance.sql` through an isolated one-migration workspace. The first syntax-validation attempt rolled back fully before any commit; the corrected migration then applied successfully and post-apply verification reported the database up to date.
- Full validation passed: type checking, zero-warning lint, 130 test files / 644 tests, Worker build, client production build, migration preservation assertions, and live application health/readiness checks.
- Deployed Cloudflare Worker version `742d6601-5182-4123-804e-c816ace33591`; production app, login, health, and readiness returned `200`.
- Removed the completed Employee File start/hire date item from the active future queue.
- Full release details are recorded in `docs/changelogs/CHANGELOG_09-01-2026_EMPLOYEE_FILE_EMPLOYMENT_DATE_MAINTENANCE.md`.

### Continental U.S. employee schedule time zones

- Added employee profile time zones for Eastern, Central, Mountain, and Pacific operations.
- Personal Home, My Time, and Schedule views now use the employee's supported browser time zone, with the employee profile as the controlled fallback.
- Future one-person assigned shifts are entered in that employee's profile time zone; open and multi-person coverage continue to use the Site/Post time zone.
- Updated Zach Ward's employee profile fallback to Central Time without changing his existing shift, punch, workday, or payroll records. His existing 7:00 AM Mountain occurrence therefore presents as 8:00 AM Central while retaining the same absolute shift instant and clock-in window.
- Added transactional User Accounts time-zone maintenance, database audit evidence, shift time-zone provenance, and a migration preservation guard that rejects the release if any existing shift or time-event fingerprint changes.
- Applied production migration `20260901190000_continental_employee_time_zones.sql` through an isolated one-migration workspace after dry-run verification.
- Full validation passed: type checking, zero-warning lint, 129 test files / 640 tests, Worker build, client production build, production migration preservation checks, and live application health/readiness checks.
- Deployed Cloudflare Worker version `400b7dbe-cd07-4e6b-9d4e-7a7a5c8781cb`; production app, login, health, and readiness returned `200`.
- Full release details are recorded in `docs/changelogs/CHANGELOG_09-01-2026_CONTINENTAL_EMPLOYEE_TIME_ZONES.md`.

### Forced early clock-in acknowledgment

- Replaced the passive early clock-in guidance with a prominent red blocking dialog on both Home and My Time.
- Kept Clock In visible before the allowed window so an early attempt produces clear guidance instead of a disabled control or navigation detour.
- The dialog states the exact hours/minutes until the scheduled shift begins, shows the scheduled time and location, and can be closed only with **I understand**; there is no close button and Escape is ignored.
- Preserved the server-enforced five-minute clock-in window and all existing punch, schedule, workday, and payroll behavior.
- Added shared modal support for explicitly non-dismissible acknowledgment workflows without changing the default behavior of any existing dialog.
- Full validation passed: type checking, zero-warning lint, 127 test files / 634 tests, Worker build, and client production build.
- Deployed Cloudflare Worker version `a783fbe6-65ef-4234-aa08-43e9cddd2518`; the production login loaded with no browser console errors.
- Full release details are recorded in `docs/changelogs/CHANGELOG_09-01-2026_FORCED_EARLY_CLOCK_IN_ACKNOWLEDGMENT.md`.

### Salaried missing-clock alert exclusion

- Excluded salaried employees from missing-clock-in operational exceptions and alerts at the database boundary because salaried staff do not use the shift punch workflow.
- Automatically resolved existing salaried missing-clock exceptions and cleared their live alerts while preserving the original exceptions and append-only action history.
- Added immediate reconciliation when an employee is reclassified to salary, plus a second database guard against direct missing-clock alert insertion.
- Preserved all schedules, assignments, punches, payroll records, employee records, and non-missing-clock alert types.
- Applied production migration `20260901170000_salary_missing_clock_alert_exclusion.sql` through an isolated one-migration workspace after dry-run verification.
- Full validation passed: type checking, zero-warning lint, 126 test files / 630 tests, Worker build, client production build, and production login/health/readiness checks.
- Full release details are recorded in `docs/changelogs/CHANGELOG_09-01-2026_SALARY_MISSING_CLOCK_ALERT_EXCLUSION.md`.

### Human Resources role

- Added a protected, MFA-required Human Resources access role covering the ordinary employee lifecycle without granting Admin, Finance, payroll, compensation, or security authority.
- Included HR People, recruiting, onboarding, ordinary documents, leave, benefits, talent, learning, employee cases, non-medical safety, assets, offboarding, self-service, HR automation, reporting, licensing, communications, and limited account recovery.
- Excluded SSN/PHI vaults, identity/medical/financial documents, protected leave, compensation, total rewards, payroll integration/export/reassignment, security administration, roles/permissions, maintenance, schedule editing, and time correction.
- Preserved every existing role membership, individual override, role definition, and unrelated role permission bundle; assigned the new role to no employee and enabled no dormant HR release gate.
- Applied production migration `20260901150000_human_resources_role.sql` through an isolated one-migration workspace after dry-run verification.
- Full validation passed: type checking, zero-warning lint, 125 test files / 627 tests, Worker build, and client production build.
- Full release details are recorded in `docs/changelogs/CHANGELOG_09-01-2026_HUMAN_RESOURCES_ROLE.md`.

### Operations Manager role

- Added a protected, MFA-required Operations Manager access role for companywide operational leadership between Supervisor and Admin.
- Preserved every existing employee role membership and individual permission override; no employee was assigned automatically.
- Included scheduling, attendance, patrol, sites/posts, licensing management, communications, reports, training, basic HR visibility, and limited account recovery.
- Excluded roles/security administration, MFA and security-key controls, maintenance/backend controls, protected HR, compensation, payroll integration, official payroll export, and locked payroll reassignment.
- Split audited employee password recovery into the exact `admin.users.password_reset` permission so operational support does not confer MFA or login-security administration.
- Applied production migration `20260901120000_operations_manager_role.sql` through an isolated one-migration workspace after a dry run proved no historical migration replay.
- Full validation passed: type checking, zero-warning lint, 124 test files / 624 tests, Worker build, and client production build.
- Deployed Cloudflare Worker version `eed799e3-b840-4b66-ab7b-d662e9895ceb`; production login, health, and readiness returned `200`.
- Full release details are recorded in `docs/changelogs/CHANGELOG_09-01-2026_OPERATIONS_MANAGER_ROLE.md`.

## 08/31/2026

### Comprehensive Employee File

- Expanded the Employee File into a single secure index across identity, employment, documents, onboarding, leave, benefits, compensation status, talent, learning, employee relations, safety, assets, offboarding, and employee requests.
- Kept every fact in its authoritative module and routed authorized users to the owning workspace for changes, preventing duplicate employee records and competing editors.
- Added server-enforced permission and release-gate checks for every connected section; unreleased or unauthorized modules expose neither data nor counts.
- Kept compensation amounts out of the general Employee File and preserved anonymous-access denial at the database boundary.
- Applied and verified production migration `20260831234500`; confirmed 123 test files / 620 tests, type checking, linting, and production builds pass.
- Full release details are recorded in `docs/changelogs/CHANGELOG_08-31-2026_COMPREHENSIVE_EMPLOYEE_FILE.md`.

### Sidebar collapse tab refinement

- Moved the desktop collapse control back inside the sidebar brand area so it no longer protrudes into the workspace.
- Reduced the control to a compact gold rectangular tab that peeks inward from the sidebar edge.
- Preserved its accessible name, tooltip, keyboard focus, saved collapse state, and mobile exclusion.

### Sidebar collapse control and active-backlog cleanup

- Rebuilt the desktop sidebar collapse/expand control as a visible 44-by-44-pixel SygShift control attached to the sidebar edge, with consistent hover, active, tooltip, and keyboard-focus behavior.
- Preserved desktop collapse preference and the existing mobile navigation pattern without resetting routes or page state.
- Removed the completed My Time/Review Queue navigation and sidebar-collapse tasks from the active future-items list.
- Updated the FIDO2 pilot record to show Jordan Brown's physical-key enrollment while keeping only the remaining validation work active.
- Added a source regression test covering control placement, accessibility, and mobile exclusion.
- Full details are recorded in `docs/changelogs/CHANGELOG_08-31-2026_SIDEBAR_COLLAPSE_AND_BACKLOG_CLEANUP.md`.

### Duo authentication feasibility added to the active queue

- Added a separate High-priority feasibility and controlled-pilot item for evaluating Cisco Duo against the current Supabase Auth, Cloudflare Worker, PostgreSQL, authenticator MFA, remembered-device, recovery, and FIDO2 architecture.
- Required an explicit compatibility, security, privacy, licensing, outage, recovery, support, and rollback review before any production login change or user enrollment is authorized.
- This update changed planning documentation only; the existing SygShift login and MFA experience remains unchanged.
- Full planning details are recorded in `docs/changelogs/CHANGELOG_08-31-2026_DUO_AUTHENTICATION_FEASIBILITY_FUTURE_ITEM.md`.

### Enterprise breach-protection program added to the active queue

- Added an Urgent, eight-stage security-hardening program covering credential containment, Cloudflare perimeter protection, identity and session controls, database authorization, restricted-data handling, detection, secure releases, incident response, recovery, and governance.
- Kept the ordinary employee login experience unchanged as an explicit constraint while preserving privileged-role MFA and the Jordan-only FIDO2 pilot.
- This update changed planning documentation only; no production security setting or application behavior was changed.
- Full planning details are recorded in `docs/changelogs/CHANGELOG_08-31-2026_ENTERPRISE_BREACH_PROTECTION_FUTURE_ITEM.md`.

## 08/30/2026

### Protected Admin complete-permission baseline

- Established the protected Admin role as the complete administrative baseline for the active permission catalog: 135 of 135 permissions after adding 69 previously missing HRIS permissions.
- Confirmed both active Admin accounts inherited the baseline through their existing role without changing any employee identity, username, primary role, extra role membership, individual grant, or individual denial.
- Preserved every non-Admin role exactly as configured and kept all dormant HRIS release gates disabled; the access update did not activate unreleased modules.
- Added transactional production assertions, protected-role enforcement, a reviewed repair function, dedicated validation, and independent before/after production verification.
- Applied and recorded production migration `20260831210000`; confirmed 119 test files / 603 tests, type checking, linting, and production builds pass.
- Full release details are recorded in `docs/changelogs/CHANGELOG_08-30-2026_HRIS_ADMIN_PERMISSION_BASELINE.md`.

### HRIS Stage 8 talent, learning, cases, safety, and assets — dormant foundation

- Added private, row-level-secured foundations for talent and performance, learning and training, restricted Employee Cases, Safety and workers' compensation, and asset custody and reconciliation.
- Added compact permission-aware workspaces with bounded 5/10/20 worklists, exact server-side permissions, service-only database access, independent release gates, and recent MFA for Employee Cases and Safety.
- Applied and recorded forward-only production migration `20260831120000`; verified all five gates remain disabled, all 15 permissions remain unassigned, no individual override exists, and all five Stage 8 workspaces contain zero business records.
- Preserved existing employees and access assignments; no current user received a new route, permission, role, or navigation item.
- Confirmed 116 test files / 583 tests, type checking, zero-warning linting, Stage 8 validation, access inventory, access preservation, production builds, and Git whitespace validation pass.
- Deployed implementation commit `8a34f42` as Cloudflare Worker version `6ad77790-b974-4271-b8bb-31bdaaee2e85`; both production domains returned healthy and ready, login returned `200`, and unauthenticated Stage 8 APIs returned `401`.
- Full release details are recorded in `docs/changelogs/CHANGELOG_08-30-2026_HRIS_STAGE_8_TALENT_LEARNING_CASES_SAFETY_ASSETS.md`.

### HRIS Stage 6 recruiting and onboarding — dormant foundation

- Added protected recruiting records for requisitions, applicants, applications, interviews, scorecards, offers, dispositions, and append-only recruiting history.
- Added duplicate-aware candidate conversion with two-person approval; conversion creates one onboarding-state employee record without creating login access or assigning permissions.
- Added reusable onboarding templates, task dependencies, cases, reminders, readiness evidence, and links to the existing User Accounts, Licensing, Training, equipment, document, and site-access systems.
- Added compact Recruiting and Onboarding workspaces, permission-controlled routes, service-only APIs, private row-level-secured tables, architecture documentation, and an activation/emergency-stop runbook.
- Applied and reconciled forward-only production migrations `20260831010000`, `20260831020000`, and `20260831030000`; verified 19 of 19 Stage 6 tables have RLS, all six permissions exist with zero role assignments, and both release gates remain disabled.
- Confirmed 113 test files / 565 tests, type checking, zero-warning linting, production build, Stage 6 validation, Cloudflare dry run, and post-deploy live boundary probes pass.
- Deployed implementation commit `b265c19` as Cloudflare Worker version `d33a4d9a-cfbf-4576-aaab-f5f2891feba7`; production health and readiness returned `200` and unauthenticated Recruiting and Onboarding APIs returned `401`.
- Full release details are recorded in `docs/changelogs/CHANGELOG_08-30-2026_HRIS_STAGE_6_RECRUITING_ONBOARDING.md`.

### HRIS Stage 4 document workflows — dormant Run 4 completion

- Completed the Secure Document Platform lifecycle with service-only document requests, assignment review, exact immutable-version employee access, acknowledgments, signatures, and append-only request, assignment, completion, and access evidence.
- Added separate compact manager and employee workspaces with bounded 5/10/20-item pagination, focused dialogs, legal-name boundaries, and no unbounded document lists.
- Required clean scan state, active assignment, recent authenticator or security-key verification, and exact assigned document version before employee preview, download, acknowledgment, or signature.
- Preserved original files and versions; completion evidence is independent and immutable, and no workflow mutates or replaces a source document.
- Applied forward-only production migration `20260830200000_hris_stage4_document_workflows.sql`; the post-apply dry run reported the database fully up to date and the migration ledger recorded the new version.
- Kept the database release gate disabled, left `SYGSHIFT_DOCUMENT_PIPELINE_ENABLED` unconfigured, and assigned no document permissions or employee documents. Manager and employee workflow boundaries return the expected closed-gate `503` response.
- Confirmed **112 test files / 562 tests**, type checking, zero-warning linting, all ten HRIS validators, both production builds, and Git whitespace validation pass.
- Deployed implementation commit `2ef6dd3` as Cloudflare Worker version `a2f3c1b9-64de-404e-a5b9-359dd092afe0`; live health and readiness returned `200`.
- Full release details are recorded in `docs/changelogs/CHANGELOG_08-30-2026_HRIS_STAGE_4_DOCUMENT_WORKFLOWS.md`.

### HRIS Stage 4 secure document pipeline — dormant Run 2 controls

- Added exact server-side validation for supported HR document formats, including extension/MIME/signature agreement, a 25 MB limit, active-PDF rejection, and macro/embedded/external Office content rejection.
- Added quarantine-only upload operations, append-only scanner evidence, an authenticated scanner callback, and explicit clean/rejected/error states.
- Added recent authenticator or security-key verification, permission-scoped one-time document access, hashed 60-second single-use tokens, and access-time revalidation of document version, clean scan state, active account, and vault permission.
- Added operating and rollback runbooks, the `check:hris-document-pipeline` release validator, and focused pipeline regression tests.
- Applied forward-only production migration `20260830120000_hris_stage4_secure_document_pipeline.sql` and verified 78 employees, 68 accounts, zero document/version/upload/access records, zero document permission assignments, and a disabled document release gate.
- Kept the Worker feature switch unconfigured and added no employee-facing document controls; the new platform remains dormant until scanner integration, UI authorization tests, recovery evidence, permission assignments, and controlled canary activation are complete.
- Confirmed 110 test files / 551 tests, type checking, zero-warning linting, both production builds, and both Stage 4 validators pass.
- Deployed release commit `1cdba1c` as Cloudflare Worker version `8a03d031-18bd-457f-9a98-b169049ff3df`; production health and readiness returned `200`, and an upload-boundary probe returned the expected disabled-gate `503` response.
- Full release details are recorded in `docs/changelogs/CHANGELOG_08-30-2026_HRIS_STAGE_4_SECURE_DOCUMENT_PIPELINE.md`.

## 08/29/2026

### HRIS Stage 2 Controlled Backfill Plane — protected Run 3 controls

- Added a disabled-by-default database control plane for a future employee-identity canary; this release did not backfill any employee or enable an HR browser feature.
- Required authoritative hire and separation dates, current isolated-recovery evidence, recent MFA, `hr.people.manage`, a fresh preservation snapshot, a single-use 15-minute authorization, and service-only execution.
- Capped canary authorization at three employees and rejected stale approvals whenever protected employee, account, access, licensing, schedule, time, time-off, or payroll counts change.
- Added append-only authorization and execution evidence, cross-module before/after preservation assertions, a closed-gate installation assertion, validation tooling, focused tests, architecture documentation, and a controlled operating procedure.
- Applied forward-only production migration `20260830005500_hris_stage2_controlled_backfill.sql`; verified the production gate is disabled with zero effective-date authorizations, recovery-evidence records, backfill authorizations, or executions.
- Kept production execution blocked because authoritative dates and isolated recovery evidence have not been supplied; no dates were inferred or invented.
- Full release details are recorded in `docs/changelogs/CHANGELOG_08-29-2026_HRIS_STAGE_2_CONTROLLED_BACKFILL.md`.

### HRIS Stage 2 Reconciliation Proposal — Run 2 of 3

- Added a deterministic, service-only proposal layer that maps each existing `public.employees.id` to planned private HR person and worker identifiers without copying names, contact details, or authentication data.
- Added explicit blockers for identifier collisions, mismatched existing identifiers, mismatched source systems, and mismatched worker references; no ambiguity can be silently promoted into protected HR history.
- Added aggregate-only reconciliation reporting, a release assertion, and browser-role revocations while retaining service-role inspection for controlled administration.
- Applied only migration `20260829233000_hris_stage2_reconciliation_proposal.sql` through an isolated forward-only workspace; no migration repair or historical replay was performed.
- Production reconciliation evaluated 78 employee records: 78 deterministic proposals, zero identity blockers, 78 missing-hire-date warnings, and nine missing-separation-date warnings.
- Kept protected backfill, HR features, role mapping, and browser access disabled. No HR person or worker rows were created and no live employee, access, payroll, licensing, schedule, timekeeping, or audit history was changed.
- Added the `check:hris-reconciliation` validator, focused regression tests, architecture documentation, and an operating procedure for the final controlled backfill run.
- Full release details are recorded in `docs/changelogs/CHANGELOG_08-29-2026_HRIS_STAGE_2_RECONCILIATION.md`.

### HRIS Stage 2 Core Data Architecture — Run 1 of 3

- Extended the existing permanent `public.employees` identity with private one-to-one HR person and worker identifiers; no second directory or duplicate name/contact/authentication data was created.
- Added dormant private Core HR structures for legal entities, organization units, locations, job profiles, positions, employment, assignments, manager history, employment changes, and compensation history.
- Enforced row-level security, no direct browser access, append-only audits, no-delete reference/history controls, close-only effective records, overlap prevention, self-manager prevention, and required closing actor/reason metadata.
- Registered six deny-by-default HR permission definitions but assigned none of them to current roles or employees.
- Kept the Stage 1 protected-data gate, Stage 2 feature, protected backfill, role mapping, and browser access disabled.
- Added the `check:hris-core` contract validator and Stage 2 architecture regression tests.
- Applied only migration `20260829230000_hris_core_data_architecture.sql` through an isolated migration workspace after the normal command detected legacy remote-history drift; no migration repair or replay was performed.
- The migration transaction verified that employee count, employee role memberships, role permission assignments, and individual permission overrides remained unchanged before commit.
- Confirmed 104 test files / 518 tests, type checking, zero-warning linting, the production build, and focused HRIS contract validation pass.
- Full architectural and rollback details are recorded in `docs/changelogs/CHANGELOG_08-29-2026_HRIS_STAGE_2_CORE_ARCHITECTURE.md`.

## 08/28/2026

### Reports workspace redesign

- Rebuilt Reports as a compact library with exactly eight operational reports and focused nested workspaces.
- Added shared date-range persistence, report-specific search and filters, active/archive views, stable sorting, 10/25/50-row server pagination, bounded detail modals, and canonical workflow links.
- Kept Reports read-only and left Payroll in its dedicated HR & Finance workspace.
- Added the server-authoritative `get_timekeeping_operations_report_page(...)` RPC with a 50-row request cap, legal-name projection, validated inputs, stable ordering, total counts, and `time.reports.view` enforcement.
- Preserved every existing role assignment, employee role membership, individual grant, and individual denial.
- Applied targeted production migration `20260828203000_reports_workspace_server_pagination.sql` and verified the function and authenticated execution grant remotely.
- Confirmed 97 test files / 490 tests, type checking, linting, the production build, and Git whitespace validation pass.
- Released implementation commit `443deed` as Cloudflare Worker version `60587ba8-6ec9-44f9-94bb-6f5993869256`.
- Confirmed the primary and fallback health/readiness endpoints, the deployed Reports route, the branded login boundary, and a clean browser console after release.
- Full release details are recorded in `docs/changelogs/CHANGELOG_08-28-2026_REPORTS_WORKSPACE_REDESIGN.md`.

### Compact operational exception queue

- Replaced the unbounded Operational Time Exceptions list with a compact queue that shows 10 records initially.
- Added progressive **Show next 10** controls, an exact **Showing X of Y** count, and a **Show first 10** collapse action so a large queue never takes over the page at once.
- Reduced row height without shrinking or truncating the employee, exception, location, date, or time information.
- Reset the queue to the first 10 whenever the operations date range changes and added full-width mobile controls.
- Added a regression guard that prevents the unbounded exception rendering from returning.
- Confirmed all 96 test files and 487 tests, linting, type checking, and the production build pass.
- Deployed Cloudflare Worker version `a29553a8-3ebd-4ce6-9891-8110499eb265`; public health and readiness checks passed.
- Full release details are recorded in `docs/changelogs/CHANGELOG_08-28-2026_COMPACT_OPERATIONAL_EXCEPTION_QUEUE.md`.

### Prominent Home call-off action

- Replaced the weak low-contrast call-off link in the Home time-status strip with a dedicated high-contrast urgent-action control.
- Added an icon tile, explicit urgency context, and complete hover, focus, pressed, desktop, and mobile states while preserving the existing call-off route and permissions.
- Confirmed all 95 test files and 485 tests, linting, type checking, and the production build pass.
- Deployed Cloudflare Worker version `91f047ee-86fe-41d6-9c06-0a5f58210a1d`; public health and readiness checks passed.
- Full release details are recorded in `docs/changelogs/CHANGELOG_08-28-2026_HOME_CALL_OFF_ACTION_VISIBILITY.md`.

### Permission-aware navigation and workflow controls

- Removed dead-end controls that were visible even when the signed-in employee could not open the destination workflow.
- Review Queue, Team Attendance, Time Operations, Daily Attendance Review, Accountability, Payroll, announcement actions, and operational-alert actions now use the same route-access policy that protects the destination page.
- Updated the primary sidebar and Time workspace navigation to derive visibility from the canonical route policy instead of maintaining separate permission lists that could drift.
- Prevented the application shell from loading operational attendance alerts for users who cannot access Time Operations.
- Preserved every existing role, role membership, individual permission grant, and individual permission denial; this release changes visibility only.
- Added route-policy and source regression tests to prevent unauthorized dead-end controls from returning.
- Full release details are recorded in `docs/changelogs/CHANGELOG_08-28-2026_PERMISSION_AWARE_NAVIGATION.md`.

### Role-aware Home redesign

- Replaced the shared operational landing page with two focused Home experiences: **Employee Home** for hourly and non-operational staff, and **Operations Home** for Administrators and Supervisors.
- Deployed production version `4928a460-05bc-4d06-80cf-a8ecb38f5b37` to `https://app.sygilant.us` on 08/28/2026.
- Employee Home now prioritizes current clock status, clock/break actions, the next shift, personal schedule, time-card help, time-off and shift-pool access, and a concise announcement preview.
- Operations Home now prioritizes payroll readiness, live attendance, schedule coverage, time-off and correction queues, and permission-filtered operational workspaces without removing personal schedule or time actions.
- Preserved all existing time-clock, schedule, request, announcement, payroll, and permission services; this release changes presentation and routing composition rather than creating parallel business logic.
- Moved Time-Off Requests into **HR & Finance** and prevented normal announcements from duplicating the urgent global banner.
- Added responsive layouts and regression guards for role mapping, greeting fallbacks, Sunday week boundaries, preview limits, announcement separation, permission filtering, canonical time actions, and mobile behavior.
- Rollback checkpoint: `dffac10`.
- Full release details are recorded in `docs/changelogs/CHANGELOG_08-28-2026_HOME_REDESIGN.md`.

### HR & Finance navigation and dedicated Payroll workspace

- Added a permission-aware **HR & Finance** navigation group and moved Payroll into its own focused workspace.
- Deployed production version `ef99ef8e-baf8-4e99-aa41-23d482965a0c` to `https://app.sygilant.us` on 08/28/2026.
- Added Payroll Overview, Review Queue, Employee Payroll, Export & History, and administrator-only Rules destinations.
- Preserved existing payroll calculations, Week 1/Week 2 separation, overnight attribution, exception resolution, workbook generation, official locks, and export history.
- Added one selected pay-period control shared through Payroll URLs and reloads, with current, previous, next, last-completed, and custom date-range workflows.
- Kept Payroll Overview concise with readiness metrics and no more than five priority records.
- Added searchable, filterable, sortable, paginated Review Queue and Employee Payroll workspaces with 10 rows by default and 25/50 row options.
- Added open-on-demand employee payroll detail with Week 1 and Week 2 totals and vertical punch detail.
- Reduced Time & Attendance list density by paginating Team Attendance and Review Queue at 10 rows by default and limiting live missing-clock-in summaries to five items.
- Kept Payroll Rules out of non-admin navigation, content, and data-query execution.
- Added `src/payrollWorkspaceGuard.test.ts` and `docs/PAYROLL_WORKSPACE_PRESERVATION_MATRIX.md` to protect the new boundaries and existing payroll behavior.
- Staged rollback points: `11cb93c`, `68eeaf4`, `a5aedcd`, and `15c4df1`.
- Full release details are recorded in `docs/changelogs/CHANGELOG_08-28-2026_HR_FINANCE_PAYROLL_WORKSPACE.md`.

### Time navigation and button polish

- Made the sidebar Back control inherit the same transparent navigation treatment and hover behavior as Home.
- Prevented Time workspace action labels from wrapping inside their buttons; complete buttons wrap as units when the action row runs out of space.
- Removed repeated Time Command Center links from nested Time pages because the persistent Time workspace tabs already provide that navigation.
- Preserved useful contextual actions and the existing full-width mobile button layout.
- Added `src/timeNavigationPolishGuard.test.ts` to prevent the navigation and wrapping regressions from returning.
- No database, permission, payroll, or time-record behavior changed.
- Full validation passed with type checking, linting, 90 test files / 458 tests, production build, and 10 desktop/mobile browser tests.
- Released Cloudflare production version `3b125a09-04a8-4d29-9ab6-e07ff32c37b7`; custom-domain and Worker-fallback health and readiness checks passed after deployment.
- Full release details are recorded in `docs/changelogs/CHANGELOG_08-28-2026_TIME_NAVIGATION_AND_BUTTON_POLISH.md`.

## 08/27/2026

### Time & Attendance workspace redesign

- Consolidated employee and operations timekeeping into one permission-aware Time & Attendance workspace with Overview, My Time, Team, Review Queue, Operations, and Accountability tabs.
- Added distinct Back and Home controls. Back follows safe in-app history and falls back to the last valid SygShift location; Home always returns to the role-appropriate landing page.
- Reorganized the primary sidebar into collapsible operational groups while preserving permission-based visibility and the mobile navigation boundary.
- Added a persistent clock-status strip across the Time workspace so employees can clock in/out or start/end a break without leaving their current time view.
- Simplified the employee My Time experience around the current pay period, prior-period navigation, punch and break history, worked totals, locations, and correction-request status.
- Rebuilt Team as a compact searchable employee summary with details opened only when needed instead of rendering every employee's punch history at once.
- Grouped Exceptions, Correction Requests, and Daily Reconciliation into a clear Review Queue and preserved deep links into each existing audited workflow.
- Kept Operations focused on missing starts, manual time entry, call-offs, and operational history; Accountability remains a distinct factual occurrence record.
- Added safe redirects from the superseded `/time/tools`, `/time/timecards`, and `/time/exceptions` routes so saved links do not strand users.
- Preserved payroll calculations and export behavior unchanged; the separate Payroll workspace remains an approved future initiative.
- No database migration or time-record mutation was required.
- Full validation passed with type checking, linting, 89 test files / 455 tests, production build, and 10 desktop/mobile browser tests covering accessibility, authentication boundaries, password visibility, Time Maintenance layout, and User Accounts containment.
- The staged rollback checkpoints are `b5bd343`, `5f4cfb3`, `7d761aa`, `19e1281`, `703d1b3`, `23235bf`, and `aeb4f1e`.
- Released Cloudflare production version `54001f50-93a4-4fb4-b7b9-576a25805144`; custom-domain and Worker-fallback health/readiness checks passed after deployment.
- Full release details are recorded in `docs/changelogs/CHANGELOG_08-27-2026_TIME_ATTENDANCE_WORKSPACE_REDESIGN.md`.

### Licensing Center redesign

- Rebuilt the Licensing Center into a compact active-employee worklist with clear priority cards, focused filtering, sorting, and separate historical access for non-active employees.
- Kept legal employee names authoritative throughout Licensing while expanding search to username, employee number, credential number, and credential type.
- Replaced the oversized nested credential workspace with a focused employee licensing profile using Credentials, Renewals, and Documents & Activity tabs.
- Added one-record-at-a-time credential disclosure and grouped standard guard licensing with armed endorsements without merging their underlying records.
- Preserved credential editing, renewal tracking, document handling, communications, onboarding, MFA enforcement, permissions, audit behavior, and server APIs.
- Current workload totals now include active employees only; inactive, leave, and separated records remain intentionally accessible through the employment filter.
- No database migration or credential data change was required.
- Full validation passed with type checking, linting, 88 test files / 451 tests, and the production build.
- Released Cloudflare production version `0bfb5ae9-7685-45e1-861d-1121bbda6ebb`.
- Full release details are recorded in `docs/changelogs/CHANGELOG_08-27-2026_LICENSING_CENTER_REDESIGN.md`.

### My Account self-service workspace

- Added a dedicated My Account workspace for every signed-in employee with focused Profile & Contact, Employment, Security, and Notifications tabs.
- Moved the normal account-security entry point into My Account while preserving the protected first-login and MFA checkpoint route.
- Added audited self-service updates for preferred name, personal email, and mobile phone; company email and employment records remain read-only.
- Added private profile-photo upload, replacement, and removal with JPEG/PNG validation, a 5 MB limit, immediate header refresh, and protected object storage.
- Added personal-email verification and employee-controlled email preferences while preserving mandatory operational call-off delivery.
- Consolidated password, authenticator, trusted-device, session, recovery-code, and security-activity controls into the Security tab with confirmation and audit safeguards.
- Applied targeted production migration `20260827110000_my_account_self_service.sql`; all required RPCs, the verification column, and the private photo bucket were verified remotely.
- Full validation passed with type checking, linting, 87 test files / 442 tests, access-control inventory, and the production build.
- Released Cloudflare production version `e413f329-edc4-4ba3-9b24-65102ecf0327`; live health/readiness and protected-endpoint checks passed.
- Full release details are recorded in `docs/changelogs/CHANGELOG_08-27-2026_MY_ACCOUNT.md`.

### Sites & Posts directory redesign

- Rebuilt Sites & Posts as a compact, full-width operational directory with one expanded site at a time.
- Added search across sites, posts, codes, cities, and addresses plus All, Active, and Inactive filters.
- Added focused Add Site, Recently Deleted, Manage, Edit Site, Add Post, Edit Post, and protected Delete workflows.
- Kept new posts locked to their selected parent site and displayed post coverage times in civilian and military formats.
- Added responsive desktop, tablet, and mobile layouts without horizontal page scrolling.
- Preserved `sites.manage` authorization, existing API calls, validation, audit logging, protected deletion, and 14-day deleted-record retention.
- No database migration or operational data change was required.
- Added 10 focused Sites & Posts tests; full validation passed with 86 test files / 437 tests, type checking, linting, production build, Cloudflare packaging, and production health/readiness checks.
- Released Cloudflare production version `7c1e4ee0-9ba0-4b61-8302-ed42ace44679`.
- Full release details are recorded in `docs/changelogs/CHANGELOG_08-27-2026_SITES_AND_POSTS_DIRECTORY_REDESIGN.md`.

## 08/26/2026

### User Accounts redesign

- Reorganized User Accounts into a compact summary, focused account filters, separate bulk actions, and a responsive five-column employee account list.
- Rebuilt the employee account workspace into Profile, Login & Security, and Onboarding tabs while preserving every existing account field, security action, onboarding action, permission check, and backend operation.
- Added explicit profile dirty-state handling, close/tab-change confirmation, and a sticky save bar without introducing autosave.
- Kept MFA reset, trusted-device revocation, password, account-status, invite, welcome-email, and login-instruction actions independent from profile saving.
- Moved sensitive separation and deletion controls into an administrator-only collapsed area and retained the Licensing Center boundary for credentials.
- Added responsive account cards, standardized modal and button layout, and expanded regression coverage.
- No database migration or account-data change was required.
- Full release validation and production version are recorded in `docs/changelogs/CHANGELOG_08-26-2026_USER_ACCOUNTS_REDESIGN.md`.

### Role and Employee Permission Center

- Rebuilt Roles & Permissions into two focused workspaces: **Role & Group Permissions** and **Employee Permissions**.
- Added compact, searchable permission categories; role summaries; employee search; additional role memberships; individual additive permissions; and effective-access totals.
- Replaced the normal employee deny workflow with a safer additive-only editor while preserving existing legacy restrictions.
- Added dirty-state save controls, required employee audit reasons, sensitive-access confirmations, and unsaved-navigation protection.
- Added server-authorized atomic employee access saves with active Admin, MFA, and `admin.roles.manage` enforcement.
- Added row locking, permission/role validation, inherited-access normalization, and before-and-after access audit records.
- Corrected active role assignment counts and kept legal employee names in the administrative access workspace.
- Applied and recorded targeted production migration `20260826230000_additive_employee_access_profile.sql` without changing existing employee access assignments.
- Full release validation and production version are recorded in `docs/changelogs/CHANGELOG_08-26-2026_ROLE_AND_EMPLOYEE_PERMISSION_CENTER.md`.

### Manage Employee Access workspace redesign

- Replaced the two-step employee chooser and oversized access editor with one focused, responsive workspace.
- Added a searchable active-employee directory and clear tabs for role memberships, individual exceptions, and effective-access review.
- Grouped permissions by the established application categories and collapsed effective-access details so administrators can inspect them without scrolling through one continuous list.
- Kept role saves and exception actions beside the settings they change, with required audit reasons, loading states, success/error feedback, and immediate server-confirmed refreshes.
- Preserved all existing role assignments, employee-specific grants and denials, server-enforced Admin/MFA authorization, audit records, and protected Admin recovery rules.
- Added regression coverage for the complete workspace, mutation boundaries, refreshed state, responsive modal sizing, controlled scrolling, and button layout.
- Full validation passed: type checking, linting, 85 test files / 426 tests, and production build.
- Cloudflare packaging and startup validation passed; the deployed Worker started in 4 ms.
- Released Cloudflare production version `cd600e36-3420-4071-9226-c0a19f8d1634`.
- Verified HTTP 200 health and readiness responses on both the custom domain and Workers fallback, confirmed the public sign-in route loads, and confirmed the live access-control asset contains the new role-membership, individual-exception, and effective-access workspace.

### Production data connection recovery and actionable service diagnostics

- Restored browser-side data and authentication access after a production build supplied blank public connection values.
- Confirmed the incident was a frontend release-configuration defect, not a Cloudflare outage, Supabase outage, maintenance restriction, or loss of operational data.
- Production releases now recover from blank public build values using the approved public browser configuration; local/test disconnected-state coverage remains available.
- Expanded the protected System Operations health view so administrators see the affected service, detected problem, operational impact, and recommended next action.
- Added focused configuration and diagnostic regression tests plus responsive diagnostic presentation guards.
- Full validation passed: type checking, linting, 84 test files / 423 tests, production build, Cloudflare dry run, compiled release inspection, and live custom-domain/fallback health and readiness checks.
- Released Cloudflare production version `05625299-3dcd-4dc3-a785-8c90e0397911`.

### User Accounts and legal-name boundary

- Renamed the employee account-administration workspace from **Users & Access** to **User Accounts** across active navigation, headings, tests, and operating documentation.
- Kept usernames, account activation, login history, MFA recovery, onboarding messages, and account-state controls together while leaving role and permission design in the separate Roles & Permissions workspace.
- Removed preferred-name editing from User Accounts and preserved existing preferred-name values when an administrator updates account data.
- Standardized controlled account and current payroll-review records on the employee's legal/profile name, including a recorded middle name when present.
- Preserved preferred-name use and existing name-disambiguation behavior in schedule-facing workflows, including clear handling for employees who share a last name.
- Added a protected payroll-review database boundary so current review and export data uses legal/profile names without rewriting immutable historical export snapshots.
- Applied and recorded targeted production migration `20260826220000_user_accounts_legal_name_boundary.sql`.
- Removed the completed initiative from the active future queue; the separate Manage Employee Access workspace redesign remains queued.
- Full validation passed: type checking, linting, 84 test files / 420 tests, 20 focused browser tests across both configured viewports, production build, Cloudflare package dry-run, current Worker startup profiling, and live database authorization checks.
- Released Cloudflare production version `75f5bb9c-9b1a-4da6-95c9-13bcd4d5e018`; the custom domain and Workers fallback health/readiness endpoints returned HTTP 200, and the live User Accounts bundle passed the release-content checks.

### Operational alert lifecycle and backlog reconciliation

- Added stable occurrence identities so schedule revisions and repeated automation runs cannot create multiple unresolved alerts for the same employee, rule, shift window, and work location.
- Reconciled the production backlog from 693 active alerts to 22 current actionable alerts, moved 235 older unresolved occurrences to payroll review, retained 436 resolved occurrences in history, and reduced unresolved duplicate occurrence groups to zero.
- Automatically resolves missing-clock-in occurrences only when a valid clock-in, canceled shift, reassignment, or valid call-off proves the alert is no longer applicable.
- Keeps genuine missed clock-ins visible to Dispatch through the shift and for one hour afterward, then transfers unresolved occurrences to payroll review without deleting history.
- Added one-minute incremental reconciliation and a 02:00 Mountain Time full safety pass.
- Preserved original punches, schedules, acknowledgments, exception actions, and payroll history.
- Applied and recorded targeted production migration `20260826210000_operational_alert_lifecycle_reconciliation.sql`.
- Full validation passed: type checking, linting, 83 test files / 415 tests, production build, Cloudflare package dry-run, live data reconciliation, and production health/readiness checks.
- Released Cloudflare production version `14992d6d-2c02-4e7d-9446-a5c7b453ffbc`.

### Mixed coverage and additive guard assignment

- Added explicit **Total guards needed** and **Armed positions** controls so schedulers can create any supported armed/unarmed staffing mix for a Site/Post or event.
- Represented mixed coverage as separate armed and unarmed coverage blocks at the same location and time, preserving the existing schedule, qualification, publish, copy, and payroll architecture.
- Changed the focused staffing action to **Add guard to open position** so each save fills one remaining position without replacing or canceling guards already assigned.
- Kept intentional reassignment in the full-block editing workflow and left the existing Miss Fits schedule entry unchanged.
- Preserved permissions, MFA, availability checks, credential checks and documented overrides, capacity limits, audit history, and immediate post-save refresh behavior.
- Applied and recorded targeted production migration `20260826200000_scheduler_mixed_coverage_assignments.sql`.
- Passed a rollback-safe production database regression proving a 1-armed/2-unarmed plan and two retained additive assignments, with no residual test data.
- Full validation passed: type checking, linting, 82 test files / 410 tests, production build, Cloudflare package dry-run, live bundle inspection, and production health/readiness checks.
- Released Cloudflare production version `347b38fe-0091-4b57-a2af-2dd1a9734fa9`.

### Platform status and maintenance communication cleanup

- Removed the oversized technical data-connection banner from Home.
- Added one compact service indicator with plain-language `Online`, `Attention Needed`, and `Service Disruption` states.
- Limited detailed, sanitized platform checks to the protected System Operations workspace for authorized administrators.
- Added live checks for application delivery, data and authentication, protected integrations, and safe release controls without exposing credentials or private connection values.
- Replaced internal maintenance-test wording with the calm employee-facing message: `Maintenance complete. SygShift is available normally.`
- Added manual dismissal for upcoming and completed notices, 15-second automatic dismissal for completed notices, and event-specific persistence so dismissed notices do not reappear.
- Kept active maintenance persistent and preserved existing server enforcement, permissions, update prompts, unsaved-work protection, and automatic maintenance expiration.
- Removed the completed maintenance-communication item from the active future queue and synchronized the Desktop mirror.
- Full validation passed: type checking, lint, 80 test files / 401 tests, production build, Git whitespace validation, and live production health/readiness checks.
- Released Cloudflare production version `9a5858d8-8f86-47f2-9965-3c6da6c65298`.

### Live scheduled no-show visibility for dispatch

- Corrected the Time Command Center so Missing Punches includes employees who are currently scheduled but have not clocked in.
- Restored the operational missing-clock-in grace period to 15 minutes after a published shift starts.
- Kept the separate 14-hour guardrail for unusually long active clock-ins; the two rules no longer share one threshold.
- Added a focused dispatcher panel with the employee name, Site/Post, and scheduled start time, plus a direct route to the actionable Time Operations queue.
- Limited the live dashboard panel to shifts that are currently in progress; older missed starts remain in operational history instead of cluttering the current dispatch view.
- Preserved all punches, schedules, exception history, and audit data.
- Applied and recorded targeted production migration `20260826150000_missing_clock_in_dispatch_visibility.sql`.
- Verified the live 15-minute setting and confirmed production generated the expected current missing-clock-in record for Randall Hurst.
- Full validation passed: type checking, linting, 77 test files / 392 tests, production build, Cloudflare package dry-run, and live health/readiness checks.
- Released Cloudflare production version `ccd5a6ea-7e83-4700-9523-80ab530e49fd`.

### Timecard and Team Attendance current-week default

- Corrected Time Maintenance so it no longer reopens on the last completed payroll period.
- Corrected Team Attendance so it opens to the current Sunday-through-Saturday operational week instead of the full biweekly payroll period.
- Preserved deliberate Team Attendance ranges in the URL so browser navigation and saved links restore the selected dates.
- Kept employee changes from resetting the active review range.
- Preserved exact one-day/date-specific ranges opened from Exceptions, Payroll Review, and Daily Attendance.
- Left Payroll Export and payroll exception period logic unchanged.
- Full validation passed: type checking, lint, 77 test files / 390 tests, and production build.
- Released Cloudflare production version `e150c43e-edc5-4e8a-b380-9d5c85fb0ef8`; health and readiness returned HTTP 200 on both the custom domain and Workers fallback.

### Automatic clock-out schedule-revision continuity

- Corrected a production defect that could skip automatic clock-out when an employee clocked into a shift and the schedule was later republished as a new revision.
- Kept each punch linked to its original immutable shift for audit integrity; no punch or shift relationship was rewritten.
- Automatic clock-out now accepts the exact session-linked shift when its parent schedule is either published or superseded, while draft and archived schedules remain excluded.
- Missing-clock-in detection remains restricted to the current published schedule so obsolete revisions cannot create duplicate attendance alerts.
- Audited the live one-minute automation across all active employees: the scheduler was healthy, no job failures occurred, and one additional unambiguous overdue scheduled session was automatically closed at its authoritative scheduled end after the correction.
- Left one unrelated supervisor-entered session without a linked shift untouched for human review because no authoritative end time exists.
- Added a dedicated regression guard for revision continuity, exact shift matching, duplicate protection, excluded schedule states, and published-only missing-clock-in detection.
- Applied targeted production migration `20260826100000_auto_clock_out_revision_continuity.sql` and recorded it in remote migration history.
- Full validation passed: type checking, lint, 76 test files / 385 tests, production build, current Wrangler startup analysis, live health/readiness, and post-release automation reconciliation.

## 08/25/2026

### Future work queue categorization

- Rebuilt `docs/future-items/FUTURE_ITEMS.md` as an active queue containing only unfinished or intentionally retained work.
- Assigned every active item an owning category, priority, target window, status, and added date.
- Added the approved operational-alert lifecycle, employee-access redesign, User Accounts consolidation, employee timecard history, and dedicated payroll workspace initiatives that had been discussed but were missing from the file.
- Retained supervisor-scoped workforce visibility and Indeed integration research in their proper long-term categories.
- Removed completed initiatives from the active queue; their history remains in dated changelogs and this development log.
- Updated the Build and Handoff Guide to reflect the completed permission-enforcement audit and Guard access hardening.
- Synchronized the repository queue with the Desktop Future Items mirror.
- Added the urgent Platform Operations follow-up for employee-safe maintenance banner wording, audience controls, and 15-second completion-message expiration.
- No production behavior, permissions, schedules, time records, payroll data, or employee information changed.

## 08/24/2026

### Large payroll preview download repair

- Reproduced the production `Maximum call stack size exceeded` error with a 1,200-row payroll workbook fixture.
- Replaced unsafe large-array expansion in the XLSX ZIP writer with bounded typed-array writes and one final allocation.
- Added explicit ZIP-format limit checks so unsupported sizes fail with a controlled explanation instead of creating a broken workbook.
- Preserved workbook layout, Week 1 / Week 2 separation, employee detail sheets, and all payroll calculations.
- No production punches, schedules, payroll records, locked exports, or audit history were modified.
- Full validation passed: type checking, lint, 72 test files / 370 tests, and the production build.
- Deployed Cloudflare Worker version `18034a71-2c86-419c-b52e-b6368e9db473`; custom-domain and Worker-fallback health/readiness checks passed, and the live payroll asset contains the bounded workbook packager.

### Payroll web week separation and preview download reliability

- Separated the browser payroll summary into distinct Sunday-through-Saturday Week 1 and Week 2 sections instead of presenting only one combined pay-period total.
- Added a clear weekly payable total and employee count to each section, with employee detail opening in the correct payroll week.
- Made the browser summary and Excel workbook use the same weekly grouping and total-calculation source so the two views cannot silently disagree.
- Kept overnight work entirely in the payroll week containing its authoritative scheduled start or clock-in.
- Repaired preview downloads by validating the generated workbook, attaching the download element to the page, and retaining its object URL long enough for Chrome and Edge to finish the save.
- Added visible download progress, success, and actionable failure feedback instead of allowing the download button to appear unresponsive.
- Hardened workbook XML generation against illegal control characters while retaining correct XML escaping for names and other text.
- No punches, schedules, payroll calculations, locked exports, or audit records were rewritten.
- Full validation passed: type checking, lint, 72 test files / 369 tests, production build, workbook XML/package validation, and Git whitespace validation.
- Deployed Cloudflare Worker version `59ee2599-8e27-467c-9eb1-06050a98269a`; custom-domain and Worker-fallback health/readiness checks passed, and the live payroll asset contains the weekly-summary release.

### Weekly payroll export by payroll week

- Reorganized payroll workbooks so Finance receives one employee row for each Sunday-through-Saturday payroll week in the selected range, followed by separate Week 1, Week 2, and pay-period totals.
- Added clear weekly columns for scheduled, worked, training, regular, overtime, sick, PTO, other paid, and total payable hours.
- Added separate `Week 1 Detail` and `Week 2 Detail` worksheets for a standard biweekly export, with additional numbered weekly worksheets when a custom range spans more weeks.
- Added weekly rollups to every employee detail worksheet while preserving the full punch-level audit trail.
- Kept each overnight occurrence entirely in the payroll week containing its authoritative scheduled start or clock-in; Saturday-night work is not split at Sunday midnight.
- Preserved the distinction between worked punch time, scheduled comparison hours, and approved paid-time categories.
- No production punches, schedules, payroll batches, locked exports, or audit history were rewritten.
- Full validation passed: type checking, lint, 72 test files / 367 tests, production build, Cloudflare deployment dry-run, and live production health/readiness checks.
- Generated and visually reviewed all eight worksheets in a representative workbook; workbook formula-error inspection returned zero errors.
- Deployed Cloudflare Worker version `1992a2c1-7d46-4870-86f6-0e966e56d354`.

### Authoritative overnight occurrence resolution

- Consolidated overnight punch assignment, workday grouping, Time Maintenance, team attendance totals, payroll review, and exports onto one canonical occurrence resolver.
- Made the session clock-in authoritative so later break and clock-out events remain on the workday and assignment where the session began, including across midnight and payroll boundaries.
- Invalid stored shift links are now rejected; only a single deterministic assigned candidate is repaired automatically, while unsupported or ambiguous events remain unscheduled for human review.
- Updated live and supervisor-entered punch paths to use the same occurrence relationship and timestamp guardrails.
- Updated Time Maintenance to display the canonical Shift/Site/Post instead of an obsolete raw event link.
- Preserved every source punch and stored historical repairs in the append-only audited occurrence-override ledger.
- Production verification found zero resolved punch links outside their shift working window and confirmed real overnight clock-in/out pairs share one occurrence and operational date.
- Full validation passed: type checking, lint, 70 test files / 356 tests, and the production build.
- Applied targeted production migrations `20260824224500_authoritative_overnight_occurrence_resolution.sql` and `20260824230000_time_maintenance_canonical_occurrence_display.sql`.

### Overnight manual-punch workday integrity

- Corrected Gaston Musambay's 08/13/2026 6:00 PM clock-in so it belongs to the 08/13/2026 operational shift and pairs with the 08/14/2026 6:00 AM clock-out.
- Preserved the original punch record and added a separate append-only occurrence correction with its own reason, source, and audit history.
- Added an explicit operational date to Time Maintenance shift choices and limited manual-punch Site/Post choices to shifts that start on the selected workday.
- Added a database guard that rejects a new manual punch when the selected shift is outside the punch's permitted working window.
- Confirmed production now groups 08/12/2026 6:00 PM–08/13/2026 6:00 AM as the 08/12 workday and 08/13/2026 6:00 PM–08/14/2026 6:00 AM as the 08/13 workday.
- Full validation passed: type checking, lint, 69 test files / 351 tests, and the production build.
- Applied targeted production migration `20260824213000_time_event_operational_shift_integrity.sql`.
- Deployed Cloudflare Worker version `76f367b7-1c8d-44f4-a17e-bde2b14525f1`.

### Role and permission QA with Guard least-privilege hardening

- Audited the live permission catalog, all six system roles, 47 active employee assignments, route/navigation policies, protected page actions, public database functions, and row-level database policies.
- Reduced the Guard role to the approved 11-permission self-service baseline: Home, own action center, own published schedule, own time and time clock, own availability, own requests, employee announcements, eligible events/open shifts, and assigned training.
- Removed team-wide time visibility and accountability-event creation from Guards.
- Made Guard request, availability, and announcement viewing usable without MFA while keeping each database read restricted to the signed-in employee or the intended announcement audience.
- Restricted raw employee, schedule, shift, assignment, availability, site, post, event, and announcement reads at the production database boundary.
- Made the existing Scheduler and Supervisor `Edit credentials` permission functional by allowing credential editors into the Licensing Center while independently hiding employee-profile, configuration, and communication actions they are not permitted to use.
- Preserved all employee role assignments: 35 Guards, 3 Dispatchers, 1 Scheduler, 5 Supervisors, 2 Admins, and 1 Recruiting & Licensing employee. No additional access-role assignment or person-specific override exists.
- Verified all 47 active employees have an enabled account.
- Production role impersonation confirmed a Guard can see only their own published assignment records and cannot access team or Licensing Center data; Scheduler and Supervisor credential editing succeeds only in an MFA-verified session.
- Full validation passed: type checking, lint, 68 test files / 347 tests, production build, and access-control inventory.
- Deployed Cloudflare Worker version `5d17d26a-e401-460b-8847-914bfa77281f`; live health, readiness, login-route, and static-asset checks passed.

### Time Maintenance scheduled-hours boundary

- Corrected the scheduled-hours range rule so an overnight shift belongs to the operational date on which it starts.
- Prevented a prior-day overnight shift from leaking into the next selected Time Maintenance range merely because its clock-out occurs after midnight.
- Excluded canceled shifts from the scheduled-hours summary.
- Verified Bernard Petermon's 08/09/2026 through 08/22/2026 production data: the former overlap rule returned 9 shifts / 64.00 hours; the corrected operational-date rule returns 8 shifts / 56.00 hours.
- Confirmed `Needs attention: 0` is correct for this record: 56 hours are divided across two payroll weeks at 28 hours per week, worked time matches scheduled time, and no correction or payroll exception is pending.
- Added regression coverage for the operational-date boundary and the removal of the old overlap rule.
- Full validation passed: type checking, lint, 67 test files / 339 tests, and the production build.
- Applied targeted production migration `20260824170000_time_maintenance_operational_schedule_range.sql`; this database-only correction became live immediately and did not require a Worker redeployment.

### Personal and company-wide schedule access

- Added the locked baseline permission `schedule.self.view` (`View own schedule`) for every system role so active employees can always reach their own published schedule without an individual permission grant.
- Redefined the existing `schedule.view` permission as `View all schedules`. It remains the elevated company-wide schedule permission and now requires MFA.
- Removed inherited company-wide schedule access from Guard and Recruiting & Licensing while preserving every other role and person-specific permission.
- Kept Dispatch, Scheduler, Supervisor, and Admin access to company-wide schedules through their existing elevated roles.
- Enforced the separation in the production schedule database function: personal-only users receive only shifts assigned to their employee record, while authorized team viewers retain all schedule coverage and draft access.
- Confirmed Zachary Ward receives personal schedule access through the Recruiting & Licensing role; no person-specific grant was added.
- Added route, navigation, UI, SQL-boundary, and regression tests for the access split.
- Full validation passed: type checking, lint, 66 test files / 337 tests, and the production build.
- Applied targeted production migration `20260824113000_schedule_self_view_permission.sql`.
- Deployed Cloudflare Worker version `cc3cecf7-a3c9-4565-a43b-ac5514bb1e8c`.
- Live production health returned `ok` and readiness returned `ready` on the custom domain; the Worker fallback health endpoint also returned `ok`.

## 08/23/2026

### MFA-aware onboarding emails

- Replaced the older rollout-era Welcome email with the approved, permanent SygShift introduction and Jordan Brown's current title, `IT and Business Development Engineer`.
- Kept Welcome and Login Instructions as separate admin actions so a new employee receives no more than two deliberate onboarding messages.
- Added mutually exclusive standard and MFA Login Instructions. Employees without an MFA requirement receive the short password-setup path; employees with protected access receive the authenticator setup path.
- Tied the MFA email decision to the same effective-access sources used by authenticated sessions: base system role, assigned access roles, and person-specific MFA-sensitive permission grants.
- Added prominent Microsoft Authenticator and Google Authenticator instructions, including that codes come from the app rather than email or text and that the QR code must be scanned inside the authenticator app.
- Preserved the existing `admin.users.invite` + MFA sending boundary, approved personal-email routing, blocked company-domain safeguard, branded email shell, and one-time temporary-password controls.
- Applied targeted production migration `20260823200000_mfa_aware_onboarding_email_targets.sql` and verified the installed database functions.
- Full validation passed: type checking, lint, 65 test files / 333 tests, and the production build.
- Deployed Cloudflare Worker version `38c0aa11-dbb2-4dbf-91ef-4d48e7cc1b43`; live health, readiness, and login-route checks passed.

### Professional title update

- Updated Jordan Brown's active SygShift title to `IT and Business Development Engineer`.
- Updated the branded Welcome email signature and stored Welcome announcement template to use the current title.
- Removed the former abbreviated title from the active Users & Access job-title guidance.
- Added a regression guard to keep the employee record, email signature, and active administration surface aligned.
- Applied targeted production migration `20260823193000_jordan_brown_title_update.sql`.
- Deployed Cloudflare Worker version `0b415a56-c5ac-412c-a60e-c65d00ef4e94`; live health, readiness, and login-route checks passed.

### Personal-first employee email delivery

- Made personal email the primary employee delivery address across onboarding, announcements, schedule publication, call-off alerts, and automatic clock-out notifications.
- Excluded `@guardianshipsecurity.net` during database recipient selection and retained the independent Worker-level provider suppression safeguard.
- Added preflight protection so login creation or temporary-password reset does not occur when an employee lacks an approved delivery address.
- Updated Users & Access recipient messaging and added routing, database-boundary, and Worker regression coverage.
- Applied targeted production migration `20260823190000_personal_email_delivery_routing.sql`.
- Deployed Cloudflare Worker version `9b5da939-b8f0-4686-b90c-a8bd88f19f0f`; live health, readiness, and login-route checks passed.

### Manual punch Site/Post completion

- Added a required Site/Post step directly to the supervisor-entered time event form so an authorized user no longer has to create a punch and then repair its location afterward.
- The form now separates employee-assigned shifts from other scheduled Site/Posts for the selected date and also supports a verified Other location when no schedule block applies.
- Punch and location are saved together in one audited database transaction; a partial save cannot leave a new punch without its chosen location.
- Preserved database-enforced `time.manage` permission and MFA requirements, append-only maintenance notes, original punch history, and the existing Site/Post correction workflow.
- Added unit, database-boundary, desktop-layout, mobile-layout, type, lint, full regression, and production-build validation.
- Applied targeted production migration `20260823170000_manual_time_event_site_post.sql`.
- Deployed Cloudflare Worker version `6b959ca8-ca47-411b-baa4-c96d700126a7`; live health, readiness, and application route checks passed.

### Overnight operational workday and Time Maintenance workflow

- Fixed Time Maintenance range filtering so an overnight occurrence stays on the workday and payroll week where it started, even when the clock-out occurs after midnight or outside the selected calendar-date boundary.
- Verified Daron Jones's 08/15/2026 11:00 PM through 08/16/2026 7:00 AM occurrence remains one 08/15/2026 workday, belongs to the week ending 08/15/2026, totals 480 paid minutes, and produces no missing-punch exception.
- Added operational workday context to each punch row so the physical punch date remains visible without misrepresenting payroll ownership.
- Made the employee's Needs Attention total open that exact employee and date range in Time Exceptions.
- Moved all punch correction choices into a centered, responsive modal that stays at the point of work and retains the existing audited correction functions.
- Simplified the employee punch table to five fixed-layout columns and removed the unnecessary horizontal scrollbar at desktop and phone widths.
- Clarified worked-versus-scheduled totals: only completed punches count as worked time, and actual clocked-out gaps remain unpaid without requiring a fabricated schedule break.
- Preserved existing MFA and `time.manage` enforcement, original punches, correction history, payroll rules, employee access, roles, and permissions.
- Applied and recorded production migration `20260823123000_time_maintenance_operational_workday.sql`.
- Full validation passed: type checking, lint, 59 test files / 312 tests, production build, and two Chrome viewport checks.
- Deployed Cloudflare Worker version `dcc75844-a009-4de2-b3ee-25dd75e0a456`.

## 08/22/2026

### Accountability Tracker

- Added a permission-controlled Accountability Tracker inside the Time Command Center for authorized operations users.
- Added factual occurrence entry for late arrivals, early departures, no-call/no-show events, and other documented attendance events.
- Kept sick reports and call-offs in Time Operations and time-off requests in their existing approval workflow.
- Added occurrence-specific review outcomes: confirmed, excused/protected, corrected, dismissed, voided, and reopened.
- Added an append-only decision history recording the actor, action, time, reason, and before/after state.
- Added schedule, worked-segment, unpaid-gap, variance, and time-rule context to each review without changing original punches.
- Limited negative reliability totals to reviewed and confirmed call-offs, no-call/no-show events, late arrivals, and early departures.
- Excluded protected sick time, vacation, excused events, dismissed events, corrected events, voided events, and open reviews from negative reliability totals.
- Kept hard payroll/timekeeping blockers in Time Exceptions instead of allowing them to be bypassed in Accountability Tracker.
- Updated the missing-clock-in grace period to 14 hours to support 12-hour operations before creating a missing-punch exception.
- Preserved all production roles, effective permissions, employee access, and individual overrides exactly.
- Added database, permission, UI-state, audit-history, and reliability-total regression coverage.
- Applied and recorded targeted production migration `20260822143000_accountability_tracker_workspace.sql`.
- Full validation passed: type checking, lint, 58 test files / 308 tests, and production build.
- Live health and readiness checks passed, and the protected route correctly redirected an unauthenticated browser session to sign-in.
- Deployed Cloudflare Worker version `f3a8c659-8836-4034-b9a5-14f71636fd59`.

## 08/21/2026

### Full permission enforcement and access preservation

- Made effective permissions authoritative for navigation, direct routes, protected page actions, Worker endpoints, database functions, row-level policies, and protected storage.
- Removed reviewed fixed-role authorization bypasses while preserving role names for defaults, labels, targeting, eligibility semantics, and protected Admin-role safety.
- Applied migration `20260821203000_permission_enforcement_integrity.sql` with a fail-closed transaction fingerprint over roles, grants, assignments, overrides, employee roles, and status.
- Verified the production before/after access projection matched exactly: 47 active employees, 6 roles, 64 permissions, no additional role assignments, and no person-specific overrides.
- Confirmed zero current row-level policies retain role-name authorization checks.
- Added central route policy tests, live access-boundary capture, and production access-preservation verification.
- Full validation passed: type checking, lint, 56 test files / 295 tests, and production build.
- Live smoke checks passed for the application and `/api/v1/health` with HTTP 200 responses.
- Deployed Cloudflare Worker version `abaa7292-382c-4c6d-b861-7bc1d5ed63e4`.

### Payroll review timeout repair

- Fixed the Payroll Export readiness failure caused by the full review exceeding the database statement timeout.
- Consolidated effective punches, corrections, voids, shift/location overrides, manual entries, occurrence identity, and payroll assignment into reusable set-based sources.
- Preserved occurrence-aware handling for incomplete, mapped, overnight, and multi-segment work without changing original punches or append-only audit history.
- Reduced the protected 08/09/2026–08/22/2026 production payroll review from approximately 34 seconds to approximately 3.2 seconds.
- Verified 196 returned rows, unchanged paid-minute totals, and passing reconciliation for the complete range and both individual payroll weeks.
- Added regression guards covering performance structure, complex occurrences, immutable identity, and audit preservation.
- Applied targeted production migrations `20260821173000_payroll_review_set_based_performance.sql`, `20260821174500_payroll_review_context_equivalence.sql`, `20260821175000_occurrence_context_effective_event_performance.sql`, and `20260821175500_set_based_occurrence_identity.sql`.
- Full validation passed: type checking, lint, 54 test files / 287 tests, and production build.

## 08/19/2026

### Audited punch type corrections

- Time Maintenance can now correct Clock In, Clock Out, Start Break, and End Break without voiding a valid punch.
- Original punches remain immutable; effective type, actor, reason, and approval details are stored in append-only correction history.
- Corrected types now drive clock state, attendance, reconciliation, payroll, exports, exceptions, and automation consistently.
- Void is explicitly reserved for duplicate or accidental punches.
- Added a regression guard covering authorization, audit preservation, database consumers, and the maintenance UI.

### Time Maintenance overnight and patrol clarity

- Fixed Time Maintenance so newer audited actions, including automatic clock-out history, cannot make the entire employee timecard unreadable.
- Ordered Time Maintenance employee choices by preferred/first name with username as a stable fallback.
- Grouped unlinked supervisor-entered clock-in/clock-out activity into a bounded work occurrence that can cross midnight without changing either original punch.
- Anchored unlinked overnight payroll assignment to the actual session clock-in, so a 10:00 PM to 6:00 AM occurrence remains assigned to the Sunday work/payroll week in which it began.
- Added Site Code to Time Operations Site/Post choices and explicit guidance to select the client/accounting location for patrol work.
- Applied targeted production migration `20260819123000_time_maintenance_overnight_and_patrol_clarity.sql` and recorded it in migration history.
- Production verification confirmed Joseph Lee's reported 10:00 PM to 6:00 AM pair remains two original events, one work occurrence, and one 08/09/2026 payroll-week assignment.
- Full validation passed: type checking, lint, 49 test files / 266 tests, and production build.
- Deployed Cloudflare Worker version `e5dbe73d-492e-4f74-8ec5-db2defbe60e4`.

## 08/17/2026

### Attendance-review performance and seven-day Schedule layout

- Fixed Daily Attendance Review date-range timeouts that could leave the missed-punch queue empty or incomplete.
- Added an optimized read-only snapshot for published schedule occurrences with no recorded activity while retaining the full reconciliation path for occurrences with punches, overrides, call-offs, or attendance events.
- Production verification for 08/09/2026 through 08/16/2026 returned 739 review rows, including 737 no-recorded-time occurrences and 35 distinct scheduled employees missing time, in approximately 4.4 seconds.
- Verified sampled optimized results exactly matched the existing detailed reconciliation output.
- Updated the desktop Schedule to fit the Site/Post column plus all seven days without horizontal scrolling, while preserving the dedicated mobile layout.
- Applied targeted production migration `20260817120000_attendance_review_missing_time_fast_path.sql`.
- Full validation passed: type checking, lint, 45 test files / 223 tests, and production build.
- Production health and readiness checks passed.
- Deployed Cloudflare Worker version `a0a18990-425b-404b-b99d-27e759dbf47b`.

## 08/16/2026

### Attendance review coverage consolidation

- Fixed Daily Attendance Review so identical published coverage slots no longer appear as repeated review cards.
- Consolidation is based on the same published schedule, Site/Post or event, start, end, time zone, and armed requirement.
- Repeated copies of the same employee assignment now remain one scheduled position instead of inflating the required headcount.
- Legitimately different employees assigned to the same coverage window remain separate people under one combined occurrence.
- The combined review preserves every underlying shift ID, employee assignment, worked segment, unpaid gap, call-off, punch, and audit record.
- Attendance decisions now resolve the canonical combined occurrence and remain protected by the current occurrence fingerprint.
- Applied targeted production migration `20260816170000_attendance_review_coverage_grouping.sql`.
- Production verification confirmed the reported MG Properties Patrol and Neon Local duplicate groups now calculate as one scheduled employee for one required position.
- Full validation passed: type checking, lint, 45 test files / 219 tests, and production build.

### Daily attendance reconciliation

- Added a next-morning review workspace that compares ended published shifts with effective SygShift punches and recorded call-offs after a two-hour grace period.
- Preserved the published schedule as the original staffing plan and preserved all original punches.
- Added planned-versus-actual employee lists, worked segments, unpaid gaps, schedule variance, call-off context, and plain-language rule explanations.
- Added controlled outcomes for replacement coverage, call-offs, uncovered work/client impact, legitimate variances, incorrect findings, and reopened reviews.
- Made review decisions append-only, audited, MFA-protected, permission-enforced, and specific to a fingerprint of the exact underlying occurrence.
- Kept incomplete or impossible punch sequences as hard correction blockers and linked authorized reviewers directly to Time Maintenance.
- Applied production migrations `20260816120000_daily_attendance_reconciliation.sql`, `20260816123000_daily_attendance_review_permission_alignment.sql`, and `20260816124500_daily_attendance_resolution_grace_guard.sql`.
- Full validation passed: 45 test files, 217 tests, type checking, lint, and production build.
- Production health and readiness checks passed.
- Deployed Cloudflare Worker version `00118503-b231-46fd-aea4-8ba789fbf2dc`.

## 08/13/2026

### Scheduled paid training

- Removed the global Post Time and Training Time setup from payroll review and removed its export gate.
- Made regular scheduled work the automatic default without requiring a payroll classification step.
- Added a Paid training time checkbox to Add Shift/Event and Edit Shift so training is identified where the schedule is created.
- Replaced visible Post Time terminology with Worked Time across employee time, exceptions, team attendance, payroll review, CSV, and Excel exports.
- Kept Paid Training separate in payroll totals and employee detail sheets while hiding empty training totals.
- Retained authorized, audited time-category correction for genuine classification mistakes.
- Applied and verified targeted production migration `20260813120000_scheduled_paid_training.sql` without changing existing shifts, punches, or payroll history.
- Full validation passed: 43 test files, 207 tests, type checking, lint, and production build.
- Production health, readiness, login route, and deployed asset verification passed.
- Deployed Cloudflare Worker version `f6410166-3c88-45cf-8ef3-2c28238ef816`.

## 08/12/2026

### Schedule name disambiguation

- Updated Schedule and Scheduler employee names so a one-character preferred name is never shown as an ambiguous initial-only identity.
- Employees with a normal preferred name continue to use it; for example, `Zachary` with preferred name `Zach` still appears as `Zach Ward`.
- Employees with a one-character preferred name now include the full first name and preference; for example, `Jainique` with preferred name `J` appears as `Jainique (J) Lee`.
- Applied the same rule to shift cards, assignment dialogs, employee selectors, staffing suggestions, and employee-specific training assignments.
- Added employee numbers to scheduling selectors and selected-assignment details as a second identity check when employees have similar names.
- Kept schedule and builder permission boundaries intact while extending the production database payloads.
- Applied and verified production migration `20260812153000_schedule_name_disambiguation.sql`.
- Full validation passed: 42 test files, 204 tests, type checking, lint, and production build.
- Deployed Cloudflare Worker version `245945a4-2071-4f5b-b57b-84e34b308263`.
- Verified production health, readiness, Schedule route delivery, and the live login surface without browser console errors.

### New User Invites permission

- Added the configurable `New User Invites` permission (`admin.users.invite`).
- Separated Welcome and Login Instructions email delivery from broad login-account management access.
- Added a dedicated onboarding-email card in each employee's Users & Access dialog.
- Added `Send new user invites` as the protected batch action for active employees who still need login accounts.
- Kept login creation, password resets, account disabling, MFA resets, and remembered-device controls under `Manage Login Access`.
- Enforced the new permission on all three Worker email routes, including individual welcome emails, individual login-instruction emails, and batch new-user invitations.
- Effective per-person denies are honored for these email routes even when the employee has an Admin app role.
- Granted the new permission to the protected system Admin role so existing Admin workflows continue after deployment.
- Updated the Users & Access directory permission boundary so custom roles or individual grants can use the invitation workflow without receiving login-security controls.
- Added regression tests for denied delivery, authorized delivery, route coverage, catalog registration, interface separation, and prevention of account-security changes by invite-only users.
- Applied and verified production migration `20260812133000_new_user_invites_permission.sql`.
- Full validation passed: 41 test files, 199 tests, type checking, lint, and production build.
- Cloudflare startup analysis passed with the current Wrangler runtime.
- Deployed Cloudflare Worker version `2fb56772-a659-4c83-bf52-83f80f03a536`.

## 07/31/2026

### Directory and Licensing Center workflow cleanup

- Widened the Directory profile modal so employee records have room to breathe on desktop while staying responsive on smaller screens.
- Removed credential/license management from the Directory profile modal.
- Kept scheduling availability inside Directory because schedulers need that information beside the employee profile.
- Replaced the old Directory credential summary with a clean profile snapshot focused on employment, role, title, contact, and schedule availability.
- Moved credential workflow ownership into Licensing Center:
  - Added an Employee List view for the licensing workflow.
  - Added a Credential List view for record-level review.
  - Added a cleaner employee licensing profile workflow where the licensing user selects one employee, selects one credential/license, and manages that item without scrolling through every credential card at once.
- Updated navigation so Directory no longer advertises credential-editing access. Licensing Center remains the credential workspace.
- Added guardrail tests to prevent credentials from being reintroduced into Directory and to protect the new Licensing Center employee/credential layout.
- Validation completed:
  - `pnpm typecheck`
  - `pnpm lint`
  - `pnpm test` — 32 files / 143 tests passing
  - `pnpm build`
- Production deployment completed to `https://app.sygilant.us`.
- Cloudflare Worker version: `58d7a0cc-df54-4645-838a-97e86b405387`.

### Employee Overview, Break Controls, and Time-Card Correction Requests

- Reworked the Overview landing page so non-operations employees see a personal dashboard instead of company-wide operational totals.
- Employees now see simple cards for their next shift, their own time card, and time-card help.
- Operations/Admin/Supervisor/Scheduler/Dispatcher users still keep the broader operations metrics.
- Added a break action beside the time-clock action:
  - While clocked in: `Clock out` and `Start break`.
  - While on break: `End break`.
- Added employee time-card correction requests inside My Time:
  - Employees can request a correction from a recent punch or time-card row.
  - Requests preserve the original punch until reviewed.
  - Requests route into the existing pending time-correction workflow for supervisor/admin handling.
- Added UI guard coverage for employee Overview behavior, break controls, correction request wiring, and the supporting layout styles.
- Validation completed:
  - `pnpm typecheck`
  - `pnpm lint`
  - `pnpm test` — 32 files / 142 tests passing
  - `pnpm build`
- Production deployment completed to `https://app.sygilant.us`.
- Cloudflare Worker version: `928240b6-4279-42f7-aa62-e84d7074ca2e`.

### Added employee-scoped schedule publishing

- Added a focused Scheduler workflow for publishing one employee's schedule without publishing the entire week.
- When the Scheduler is in Employee Schedule view and a specific employee is selected, SygShift now shows a
  `Publish [employee] only` action beside the normal full-week publish option.
- The scoped publish copies the selected employee's active draft assignments into a new live schedule revision
  while preserving the rest of the team's current live schedule.
- The remaining working draft is automatically rebased afterward, so other scheduler work stays in draft and is
  not accidentally pushed live.
- The normal full-week publish path remains available as `Publish full week`.
- The publish workflow now closes the employee week/full shift editing surfaces after a successful save/publish
  so users are not left inside stale windows.

### Production deployment

- Applied targeted Supabase migration: `supabase/migrations/20260731161500_employee_scoped_schedule_publish.sql`.
- Deployed Cloudflare Worker/site version `c6b8fbae-e5d3-4542-836f-f23dbdaf028a`.
- Live app: https://app.sygilant.us

### QA completed

- `pnpm vitest run src/schedulerBehaviorGuard.test.ts` passed.
- `pnpm typecheck` passed.
- `pnpm lint` passed.
- `pnpm test` passed: 31 files, 138 tests.
- `pnpm build` passed.

## 2026-07-27

### Added scheduler-safe shift removal

- Added a controlled “Remove duplicate/open shift” action to the Scheduler selected-shift panel.
- Added a matching “Remove from draft” action inside the full shift editor so the action is available from both scheduler workflows.
- Removal now uses a confirmation dialog with an optional note field, so schedulers can record why a block was removed.
- If a scheduler is looking at a live published schedule, SygShift opens a working draft first, removes the matching draft shift, and keeps the live schedule unchanged until the draft is published.
- Removed shifts no longer show on the Schedule/Scheduler board, no longer count in staffing suggestions, and no longer enter Events & Openings / Shift Pool.
- Pending requests attached to a removed shift are canceled, and active assignments are canceled with the removal reason.
- The database now keeps a soft-removal audit trail on shifts instead of hard-deleting operational history.

### Scheduler access/responsibility clarification prepared

- Prepared scheduler-facing guidance for Michael’s questions about duplicate shift cleanup, employee setup, contract/site setup, time editing, manual current-week schedule additions, and Denver license/armed credential ownership.
- Recommendation: Admin/Ops owns official employee setup and contract/site records; Schedulers maintain schedule coverage, assignments, open shifts, availability, and credential updates needed to schedule armed work.

### Production deployment

- Applied targeted Supabase migration: `supabase/migrations/20260727103000_scheduler_shift_removal.sql`.
- Deployed Cloudflare Worker/site version `764edcd1-bbc7-4951-a5e8-b5edfd85d0c0`.
- Verified live URL responded with HTTP 200: https://app.sygilant.us

### QA completed

- `pnpm typecheck` passed.
- `pnpm lint` passed.
- `pnpm test` passed: 23 files, 78 tests.
- `pnpm build` passed.

## 2026-07-23

### Added Flex employment and Directory-based availability controls

- Added `Flex` as a first-class employment type in frontend schemas, Users & Access, Directory, timekeeping, import mapping, operations metrics, Worker auth typing, and the Supabase enum.
- Moved practical availability management into the Directory profile dialog so schedulers, supervisors, and admins can manage a person’s credentials and scheduling availability from one place.
- Added a compact weekly availability snapshot to each Directory profile, plus a polished form for adding approved available/unavailable rules and removing active/pending availability rules.
- Kept the UI intentionally contained: no new sidebar clutter, no crowded card controls, and responsive styling for narrow screens.
- Added database-backed availability cancellation through `public.cancel_employee_availability`.

### Added availability override guardrails to scheduling

- Added inline availability conflict warnings when assigning an employee from the scheduler panel, full shift editor, or Add shift/event form.
- Schedulers/admins can override availability only by entering a written reason; the save button stays disabled until that reason exists.
- Added `public.schedule_assignment_overrides` so availability overrides are stored with shift, employee, note, actor, and timestamp for history/audit.
- Updated schedule assignment RPCs so the database rejects assignments against approved unavailable time unless an override note is supplied.
- Updated staffing suggestions so Flex employees are labeled and scored intentionally, while approved unavailable windows continue to exclude employees from automatic suggestions.

### Production deployment

- Applied targeted Supabase migration: `supabase/migrations/20260723143000_flex_directory_availability_overrides.sql`.
- Deployed Cloudflare Worker/site version `57d80885-0b71-4eb0-925c-f665398fa46a`.
- Verified live URL responded with HTTP 200: https://app.sygilant.us

### QA completed

- `pnpm typecheck` passed.
- `pnpm lint` passed.
- `pnpm test` passed: 23 files, 77 tests.
- `pnpm build` passed.

### Reconciled the July 26-August 1 operational schedule

- Loaded the scheduler-provided CSV for the upcoming 07/26/2026-08/01/2026 week into the live SygShift schedule.
- Published the corrected week as schedule revision 8 with 142 shifts.
- Replaced the older week data where the new CSV differed, because the scheduler sent the newer file as the source of truth.
- Added missing operational sites/posts needed by the new schedule data, including 3300 Tamarac, Stone Cliff, and Patrol-daytime PERA lunch/day-hit coverage.
- Removed stale schedule rows that were not in the new CSV week.
- Kept operational wording clean: no visible `Bible`, `Import`, or `Source` schedule notes remain in the published week.
- Preserved scheduling safeguards instead of forcing unsafe assignments. Unresolved people, missing armed credentials, and overlapping assignments were left open with plain review notes so a scheduler can resolve them intentionally.
- Added `tools/schedule-sync/reconcile_dispatch_csv.py` so this specific CSV reconciliation can be audited or rerun without hand-editing production data.

### Improved save feedback and immediate admin refresh

- Added a global progress cursor while database-backed saves are running, so users get immediate visual feedback that the system is working.
- Updated Users & Access employee create/update/enable/disable flows to refresh the open employee dialog immediately after save instead of requiring users to close and reopen it.
- Tightened the Availability form layout so date fields, repeat selectors, and save buttons stay inside the card without overlap on narrower screens.

### QA completed

- `pnpm typecheck` passed.
- `pnpm lint` passed.
- `pnpm test` passed: 23 files, 77 tests.
- `pnpm build` passed.

## 2026-07-22

### Hardened button layout guardrails site-wide

- Removed the mobile rule that made every `.primary-action` full-width globally, which was the recurring
  source of action buttons stretching or crowding inside cards and toolbars.
- Added shared button safeguards: bounded width, stable line-height, wrapped approval/history action rows,
  and shrink-safe action children.
- Kept intentional full-width mobile buttons targeted to standalone page-intro, data-state, route-error,
  connection-banner, and direct request-form submit actions.
- Added `src/buttonLayoutGuard.test.ts` so the build fails if the global full-width button pattern or missing
  action-row safeguards are reintroduced.

### Corrected Availability-specific action layout

- Replaced Availability's remaining generic approval action wrapper with a dedicated
  `availability-card__actions` wrapper for approve/decline controls.
- Wrapped the Availability submit action in `availability-form__actions` so it is no longer caught by generic
  direct request-form button behavior.
- Updated `src/buttonLayoutGuard.test.ts` to fail if Availability regresses back to generic action wrappers.

## 2026-07-21

### Enlarged the scheduler shift editor

- Increased the Shift Edit dialog from roughly 610px to 920px wide on desktop.
- Consolidated date, start time, end time, and headcount into one row, with employee assignment and notes
  side by side, so the complete editor and action buttons remain visible without dialog scrolling.
- Preserved a single-column responsive layout for narrow screens so fields and buttons remain usable.
- The first deployment was rolled back after QA caught missing client-side Supabase configuration.
- Verified production deploy version: `521bfff9-0983-40b0-90b9-8095a54a2ad9`.

### Preserved legacy armed assignments when opening schedule drafts

- Issue: Opening any shift for editing could fail with an armed-qualification error, including unarmed and
  dispatch shifts, because draft creation revalidated every copied assignment in the week.
- Fix: An unchanged armed assignment inherited from the prior published revision can now be copied into the
  editable draft while certificate records are still being uploaded.
- Guardrails remain in place for new armed assignments, employee changes, changed shift blocks, and armed
  shift requests; those actions still require a valid armed credential for the shift date.
- Existing Bible-derived assignments were not removed or changed.
- Applied directly to production Supabase with migration
  `20260722003300_allow_inherited_legacy_armed_assignments.sql`; no Cloudflare deployment was required.

## 2026-07-16

### Added payroll rules and salary default payroll rows

- Added centralized payroll rules in Supabase:
  - Payroll week starts Sunday at 12:00 AM and ends Saturday at 11:59 PM.
  - Pay frequency is bi-weekly with a known pay-date anchor of July 17, 2026.
  - Daily OT starts after 12 paid hours in a day.
  - Weekly OT starts after 40 paid hours in the Sunday-Saturday payroll week.
  - Breaks are unpaid with a 30-minute typical break reference.
  - Salary employees receive a 40-hour weekly payroll default.
  - Approved time off reduces salary default hours.
- Payroll review now receives and displays active payroll rules.
- Salary employees now appear as `Salary default` payroll rows instead of fake clock punches.
- Payroll export CSV now includes row type, week start/end, regular hours, overtime hours, salary default hours, time-off deductions, and payroll notes.
- The payroll review default date range now opens on the active Sunday-Saturday payroll week.
- Overtime calculations avoid double-counting by allocating daily OT first, then weekly OT on remaining non-daily-OT hours.

### Added operations time maintenance workbench

- Added a live Time Maintenance workspace inside Time & Attendance for dispatcher/scheduler/supervisor/admin roles.
- Operations users can now:
  - filter employee time by date range and employee,
  - view detailed punch events,
  - add a missing supervisor-entered punch with a required reason,
  - prefill a related punch from an existing event so missing clock-ins/outs stay attached to the same shift when available,
  - change a punch time through an approved correction,
  - void an incorrect punch through an approved correction.
- Added Supabase function support:
  - `get_time_maintenance(date, date, uuid)`
  - `supervisor_record_time_event(uuid, time_event_kind, timestamptz, uuid, text, text)`
  - `supervisor_correct_time_event(uuid, timestamptz, boolean, text)`
- Added `public.time_event_maintenance_notes` so manual time work keeps actor, reason, action, timestamp, and audit history.
- Original punch records remain append-only; maintenance actions create auditable events/corrections instead of silently rewriting history.
- Fixed Add Missing Punch form layout so the button, reason field, and optional shift-link context do not crowd or drift.
- Payroll review rows now include a direct "Review / edit time" action that filters Time Maintenance to that employee/date and scrolls to the editable records.

## 2026-07-15

### Hid legacy import tools from daily navigation

- Import Review and Operational Import were removed from the normal sidebar because the Bible import has become legacy source data, not the operating system of record.
- The underlying pages/code/data were intentionally left in place as maintenance/reference tools if a future admin cleanup requires them.
- Production navigation now points users toward the live workflows: Schedule, Scheduler, People, Sites, Time-Off Requests, Events/Openings, Announcements, Time, and Reports.

### Fixed MFA remembered-device persistence

- Issue: "Remember this device for 14 days" still required MFA after each normal logout/login.
- Root cause: the browser trusted-device token was being cleared during regular sign-out.
- Fix:
  - Normal sign-out now keeps the remembered-device token so the next login can satisfy MFA with the trusted-device record.
  - Remembered devices are still removed by expiration, the user's Remove action, or admin revoke.
  - Account Security copy now explains that signing out does not remove a remembered device.
- Note: browsers that already lost the token before this fix must complete MFA one more time and check "Remember this device" again.

### Fixed time-off approval/decline permissions

- Issue: Approving/declining time-off requests failed with `permission denied for schema private`.
- Root cause: `public.decide_time_off_request` was still running as `security invoker` while the workflow depends
  on private account lookup helpers.
- Fix: Added migration `20260715100000_fix_time_off_decision_private_schema_permissions.sql`.
- New behavior:
  - Function runs as `security definer`.
  - Actor is resolved with `private.current_employee_id()`.
  - Only MFA-verified operations roles can approve/decline.
  - Decline still requires a decision note.
  - Approved time off blocks future scheduling through existing assignment guardrails.

## 2026-07-14

### Confirmed MFA requirement for operations roles

- Verified live Supabase `get_session_context()` requires MFA for:
  - Dispatcher
  - Scheduler
  - Supervisor
  - Admin
- Guards are not forced into MFA unless the policy changes later.

## 2026-07-09

### Priority operations workflow fixes

- Added `scheduler` role across app schemas/navigation/data access.
- Confirmed scheduler/dispatcher operational access uses MFA.
- Fixed Events & Openings access by moving to a controlled database payload.
- Added credential editing for guard license and armed guard credential in Users & Access.
- Added inactivity logout:
  - Warning at 8 minutes.
  - Logout at 10 minutes.
- Improved mobile MFA setup persistence when switching apps.
- Normalized main operational date displays toward MM/DD/YYYY.
- Time-off approval no longer forces current shift resolution before approval.
- Time-off decisions optimistically clear from the request queue and restore on failure.
- Past shift requests/call-offs are filtered out of action queues.

### Scheduler draft assignment fix

- Issue: Opening a schedule draft could fail with `schedules_week_revision_unique`.
- Root cause: draft creation picked the next revision from draft/published only, ignoring superseded/archived
  revisions that still occupy the unique `(week_starts_on, revision)` key.
- Fix:
  - `ensure_schedule_draft()` now locks by week and uses `max(revision)+1` across all statuses.
  - Manual assignment can open a draft and then apply the assignment instead of appearing dead.
- Production deploy version from that fix: `969c5668-81f4-4911-9b14-1e911b052534`.

## Standard QA before saying an update is done

Run these before deploy when code changes:

```powershell
pnpm lint
pnpm test
pnpm build
```

Deploy with:

```powershell
pnpm exec wrangler deploy --keep-vars
```

## 08/28/2026 — Home Time-Off Request Workflow

- Added a universal Home time-off request action for every authenticated user with an active employee record.
- Kept planned leave separate from urgent sick/call-off reporting.
- Added server-enforced Salary, Hourly, and Flex leave-type eligibility.
- Added affected-shift and estimated-hours review, immutable submission snapshots, audited reviewer decisions, and employee decision notifications.
- Reused the established Time-Off Requests queue, history, cancellation, permission, MFA, and audit boundaries.
- Added migration `20260828180000_home_time_off_request_workflow.sql` and full workflow regression coverage.
- Full validation passed: 95 test files, 485 tests, lint, type checking, and production build.

## 08/29/2026 — Announcements and Notifications Workspaces

- Rebuilt Announcements around Overview, Banner Alerts, and History & Acknowledgments.
- Added staged message creation, audience targeting, recipient-count previews, drafts, scheduling, controlled publication, expiration, and immutable recipient snapshots.
- Rebuilt Notifications as a grouped delivery center with bounded filters, focused detail, queued processing, and audited retries.
- Enforced compact lists throughout: 5-item work queues, 10-item history, selectable 5/10/20 pagination, and 5-result site searches.
- Added scheduled publication to the Worker and service-only delivery from the published recipient snapshot.
- Applied production migration `20260829120000_communications_workspaces.sql`.
- Full validation passed: 98 test files, 493 tests, lint, type checking, production build, database verification, deployment, and live route checks.
- Production Cloudflare version: `94fecbf4-5a09-49ad-b062-16a4af578018`.

## 08/29/2026 — FIDO2 Hardware Security Key Pilot

- Added optional FIDO2/WebAuthn hardware-key authentication after the existing username-and-password step.
- Preserved authenticator MFA as the fallback and left every non-pilot user's login behavior unchanged.
- Restricted the initial production pilot to `jbrown` through a server-enforced feature flag and allowlist.
- Fixed the production relying-party boundary to `sygilant.us` and accepted only `https://app.sygilant.us`; preview and `workers.dev` origins cannot use production credentials.
- Added **My Account > Security** controls to register, name, rename, inspect, and remove a physical key.
- Required fresh raw authenticator AAL2 before adding, renaming, or removing keys.
- Added browser-session-scoped security-key sessions bound to the current Supabase authentication session, with a maximum 12-hour lifetime and sign-out revocation.
- Added authorized User Accounts visibility, individual lost-key revocation, and MFA reset integration that revokes all keys and key sessions for the employee.
- Added security notices and append-only audit records for registration, rename, successful verification, removal, administrator revocation, and recovery.
- Added migrations `20260829163000_security_key_mfa.sql` and `20260829213000_security_key_pilot_controls.sql` and verified both production control functions.
- Full automated validation passed: type checking, zero-warning lint, 102 test files, 508 tests, Worker build, and client production build.
- The only remaining pilot step is the physical key ceremony and Chrome/Edge validation by Jordan Brown; the allowlist must not be expanded before that evidence is recorded.

## 08/29/2026 — HRIS Stage 1 Discovery and Security Foundation

- Completed the current-system inventory and authoritative source-of-truth map for the approved HRIS/HCM program.
- Defined HR data classifications, six isolated document-vault families, deny-by-default authorization, recent-MFA controls, audited break-glass requirements, recovery, maintenance, feature-flag, and rollback rules.
- Added a machine-readable foundation contract, validator, and regression tests.
- Kept the protected HR production-data gate closed until later stages supply their required authorization, quarantine, backup/restore, production-verification, and rollback evidence.
- No production database, employee data, role assignments, or deployed runtime behavior changed in this stage.

## 08/29/2026 — HRIS Stage 2 Employment Data Readiness

- Added a protected HR & Finance workspace for authoritative hire- and separation-date verification before any HR identity backfill.
- Enforced active identity, recent MFA, `hr.people.manage`, bounded server-side results, immutable evidence, future-date rejection, and closed-gate visibility.
- Kept all identity execution controls unavailable from the browser and left the production backfill gate closed.
- Preserved all 78 source employees and existing access, schedule, timekeeping, payroll, licensing, and audit relationships without creating protected HR identities.
- Applied migration `20260830013000_hris_stage2_identity_readiness_workspace.sql` and deployed Cloudflare version `9a31c43f-c457-40e0-9316-5a2a349cc3d1`.
- Full validation passed: 107 test files / 534 tests, type checking, zero-warning lint, production build, HRIS validators, live database checks, and Worker deployment.

## 08/30/2026 — HRIS Stage 5 Automation and Action Center

- Added a dormant, private HR workflow engine with immutable versions, instances, human tasks, reminders, escalations, due dates, append-only events, schedules, jobs, retries, and dead letters.
- Added bounded, idempotent Worker processing with concurrency leases and notification-outbox handoff.
- Connected eligible HR tasks to the existing Action Center and added a compact administrative workspace with server-side 5/10/20 pagination.
- Added separate HR automation view, manage, operate, and override permissions without assigning them to any current role or employee.
- Applied three additive production migrations and verified all nine new private tables have row-level security enabled.
- Preserved employee, account, role-membership, role-permission, and employee-override counts exactly.
- Kept the database and Worker release gates disabled; production contains zero workflow definitions, jobs, and tasks.
- Full validation passed: Stage 5 contract checks, type checking, zero-warning lint, 113 test files / 565 tests, production build, Cloudflare dry run, database verification, deployment, and live HTTP checks.
- Production Cloudflare version: `f7baf887-f7e1-4cd7-83bc-918094fef097`.

## 08/30/2026 — HRIS Stage 7 Leave, Benefits, and Compensation Foundation

- Added independently protected Leave Administration, Benefits Administration, and Compensation workspaces.
- Kept operational time-off requests authoritative and linked protected leave cases without duplicating employee requests.
- Added explicit downstream authorization records so a leave decision cannot silently change Schedule, Time & Attendance, or Payroll.
- Added separately protected medical and leave records connected to the private HR document vault.
- Added effective-dated benefits and compensation foundations with append-only event history.
- Required exact permissions for every workspace, recent MFA for Compensation, and database-enforced separation between compensation proposers and approvers.
- Added compact 5/10/20 worklists, private row-level security, service-only data access, and independent database and Worker release gates.
- Applied production migration `20260831040000_hris_stage7_leave_benefits_compensation_foundation.sql` with preservation assertions.
- Left all three release gates disabled and created no policies, balances, plans, enrollments, grades, bands, compensation records, proposals, or approvals.
- Assigned no Stage 7 permissions and changed no existing role or employee access.
- Full validation passed: Stage 7 contract checks, type checking, zero-warning lint, 114 test files / 571 tests, and production build.
- Deployed Cloudflare Worker version `47a38110-9c5f-4833-9420-d2ac77bc993a`; the live login surface returned `200` and all three unauthenticated Stage 7 API probes returned the expected `401`.

## 08/30/2026 — HRIS Stage 9 Offboarding, Self-Service, and Reporting

- Added protected separation and rehire cases, explicit approvals, preserved history, and auditable handoffs to User Accounts, Schedule, Payroll, Licensing, documents, training, and assets.
- Added permission-scoped employee and manager HR self-service foundations.
- Added permission-aware report definitions, schedules, asynchronous export runs, and append-only report history.
- Added nine exact permissions without assigning them to any current role or employee.
- Applied production migration `20260831160000_hris_stage9_offboarding_self_service_reporting_foundation.sql`; all three database and Worker release gates remain disabled and all Stage 9 workspaces remain empty.
- Preserved existing employee, account, role-assignment, schedule, and time-event records.
- Full validation passed: Stage 9 contract checks, type checking, zero-warning lint, 117 test files / 589 tests, Worker and client production builds, production database verification, and live health/readiness checks.
- Deployed Cloudflare Worker version `ed79e5e6-1f9d-4ab6-a148-92b93d3e81db`.

## 08/30/2026 — HRIS Stage 10 Payroll Integration Hardening

- Added a dormant, protected HR-to-Payroll integration control plane while keeping SygShift Payroll authoritative.
- Added versioned contracts, payroll-impacting proposals, maker-checker approvals, locked-snapshot reconciliation, immutable events, disabled HTTPS-only webhooks, rollback evidence, and enterprise verification runs.
- Added six exact permissions without assigning them to any current role or employee.
- Kept integration, webhook delivery, and enterprise cutover disabled in both the database and Worker configuration.
- Applied production migration `20260831200000_hris_stage10_payroll_integration_hardening.sql` with preservation assertions for access, schedules, punches, and payroll records.
- Full validation passed: Stage 10 contract checks, type checking, zero-warning lint, 118 test files / 597 tests, and production builds.
- Deployed Cloudflare Worker version `850b1311-73c3-4007-a512-c6688ac201b8`; the live login surface returned `200` and the unauthenticated Stage 10 API returned the expected `401`.
## 08/31/2026 — Active Admin Count Alignment

- Corrected the User Accounts Admin summary so it counts only active employees whose current primary role is Admin.
- Aligned the summary with the active account list and Role Library without changing any employee, role, permission, membership, grant, or denial.
- Preserved inactive and separated Admin-role records for audit history while removing them from the current-access headline.
- Added regression tests covering active and non-active employee statuses.
- Full validation passed: type checking, zero-warning lint, 122 test files / 615 tests, Worker build, and client production build.
- Deployed Cloudflare Worker version `9dee6d0a-6313-479e-90cc-f7d9b8ba925f`; production login, health, and readiness checks returned `200` and readiness was confirmed.

## 08/31/2026 — Sidebar Collapse Tab Placement

- Lowered the compact gold collapse/expand tab to the seam beneath the SygShift logo.
- Prevented the control from covering the brand mark in the collapsed sidebar.
- Preserved desktop keyboard access, saved collapse state, and the existing mobile navigation behavior.

## 09/01/2026 — Global Theme and Header Refinement

- Combined the approved full-site dark appearance and authenticated utility-bar refinement into one shared-shell release.
- Added flash-free OS-aware light/dark initialization, persistent explicit selection, dark login/security surfaces, and coordinated dark tokens for shared cards, forms, tables, modals, alerts, and statuses.
- Replaced the separate account controls with one photo/initials profile link and compact appearance/sign-out controls while preserving the existing account, clock, alert, session, and logout behavior.
- Removed the redundant Mountain-default sentence from the utility bar; the clock strip retains the explicit Mountain operational-default badge.
- Full validation passed: type checking, zero-warning lint, 135 test files / 663 tests, production builds, Wrangler dry run, and all 38 desktop/mobile Playwright checks.
- Deployed Cloudflare Worker version `b06bf981-bd42-4148-99d2-49be0968c254`; production app, login, theme bootstrap, health, and readiness returned HTTP 200 and readiness reported ready.

## 09/01/2026 — System-Wide Dark Theme Correction

- Replaced remaining light-only page and component surfaces with explicit light/dark color pairs across the full SygShift interface.
- Corrected white cards, translucent gradients, sticky bars, controls, tables, modals, and semantic states in Communications, HR, Time, Schedule, Payroll, Licensing, Reports, User Accounts, and Roles & Permissions.
- Removed broad class-name overrides that were flattening component-specific active, warning, success, and danger treatments.
- Preserved the exact existing light presentation and added an explicit compiled light-scheme boundary.
- Added source contract protection plus desktop/mobile rendered checks for dark surfaces, light preservation, contrast, modals, controls, semantic states, and horizontal containment.
- Full validation passed: type checking, zero-warning lint, 136 test files / 666 tests, production builds, and all 42 desktop/mobile Playwright checks.
- No migration or production-data change was required.
- Deployed Cloudflare Worker version `ed12f19f-9d55-40ed-9f3e-5d54b8bb5f0b`; production app, login, theme bootstrap, compiled stylesheet, health, and readiness returned HTTP 200 and readiness reported ready.
- Live explicit light and dark login renders resolved to the correct surface colors with zero horizontal overflow and zero console errors.

## 09/01/2026 — Scheduler Overtime Override Repair

- Corrected the new-coverage overtime warning so schedulers can see existing, added, resulting, and overtime hours plus the exact active shifts included in the calculation.
- Added the missing required approval-note field and preserved the existing audited override authority.
- Excluded canceled shifts and canceled assignments from overtime calculations.
- Made new coverage creation and assignment atomic, including employee-local-time coverage.
- Full validation passed: type checking, zero-warning lint, 137 test files / 671 tests, production migration, Worker and client production builds, deployed-asset inspection, and live health/readiness checks.
- Applied production migration `20260901233000_scheduler_new_coverage_overtime_override.sql` and deployed Cloudflare Worker version `d7c72a80-c078-4977-b9ac-a7720be6b0b4`.

## 09/02/2026 — Enterprise Patrol Operations

- Rebuilt Patrol as a connected operational workspace for guards, route managers, exception review, protected evidence, and reporting.
- Added versioned and editable armed/unarmed routes, Schedule-linked assignments, per-day hit requirements, optional time windows/location rules, makeup work, and separately tracked extra hits.
- Added meaningful required notes, configurable photo/video evidence, private signed resumable uploads, file-signature validation, protected audited preview/download, and configurable standard/incident video limits.
- Added compact 5/10/20 lists and Patrol Activity CSV, Excel, and PDF exports in Reports.
- Closed the full makeup loop with same-route assignment, a guard-facing completion action, and required/extra/makeup rows in reporting and exports.
- Bound evidence completion to the exact actor-owned private object authorized for that evidence record.
- Seeded the supplied MG Properties and Armed route information as editable drafts without inventing addresses or patrol times.
- Applied production migration `20260902110000_enterprise_patrol_operations.sql`; preservation assertions passed and production verified 2 draft routes, 11 stops, 61 requirements, a private evidence bucket, and 5 service functions.
- Added a focused forward hardening migration so Admin Patrol management follows the same recent-MFA permission boundary as every other privileged role.
- Full validation passed: type checking, zero-warning lint, 147 test files / 715 tests, and Worker/client production builds.
- Deployed Cloudflare Worker version `5c272129-50de-4b21-beac-b8279de4d070`; the app shell, Patrol route, health, and readiness checks returned HTTP 200 and readiness reported ready.

## 09/02/2026 — Supervisor Scope, My Time Readability, and Live Clock Roster

- Added an explicit, audited Assigned Supervisor relationship maintained from the Employee File without changing role or permission authority.
- Added My Employees, All Employees, Unassigned, and By Supervisor Directory views with a 10-row default and 5/10/20 pagination.
- Added a dedicated `/time/on-duty` roster for only currently clocked-in or on-break employees; Home and Team Attendance live-count links now open it instead of broad Time Operations.
- Increased shared Time snapshot label readability and renamed the employee Corrections label to Needs Review.
- Applied production migration `20260902160000_supervisor_scope_and_live_time_roster.sql` after a successful rollback rehearsal and verified both protected RPC contracts under an MFA-authenticated Admin context.
- Full validation passed: type checking, zero-warning lint, 148 test files / 718 tests, production builds, all 68 desktop/mobile Playwright checks, and focused Firefox coverage.
- Deployed Cloudflare Worker version `0530a0ad-e53d-46ea-92aa-b8e7d301b225`.

## 09/02/2026 — Enterprise Client Files

- Added a full Client Files workspace with client identity, contacts, lifecycle, renewals, billing channels, authoritative Site/Post links, editable Site/geofence details, and connected Schedule/Patrol/Event/service history.
- Added a private client-document vault with protected upload, in-browser preview, download, recent authenticator/security-key verification, contract/pricing separation, business-reason capture, and audit history.
- Added ten exact permissions, permission-aware navigation/routes, a Reports entry, audited CSV activity export, portal-ready publication states, and compact bounded lists throughout.
- Staged 261 nonblank rows from the supplied Sales workbook in a private checksum-controlled review queue without creating an operational Client File or changing existing Site, Schedule, Patrol, employee, Time, or Payroll records.
- Applied production migrations `20260902180918_enterprise_client_files.sql`, `20260902185602_client_activity_export_cap.sql`, and `20260902190456_client_document_mfa_volatility.sql` after successful rollback rehearsals.
- Production verification confirmed the schema, permissions, private bucket, source queue, and rollback-only MFA Admin workflow.
- Full validation passed: type checking, zero-warning lint, 149 test files / 722 tests, production builds, all 72 full Playwright checks, and eight focused Client Files desktop/mobile light/dark accessibility checks.
- Deployed Cloudflare Worker version `82e0fe7d-c0e7-4fb0-8ccb-b9d09776cd5d`.

## 09/02/2026 — Production Early Clock-In Restriction

- Replaced the incomplete client-side early-clock warning with one server-driven `EARLY_CLOCK_IN_BLOCKED` domain response and a mandatory premium alert dialog.
- Wired Home, My Time, and the Time & Attendance workspace header—including responsive layouts—to the same reusable workflow.
- Enforced the five-minute early window with trusted server time before punch insertion, allowed the exact boundary, and added deduplicated blocked-attempt audit records.
- Added precise timing and shift context, a single required **Acknowledge & close** action, focus management, Escape/backdrop protection, and post-acknowledgment guidance.
- Applied production migration `20260902194500_structured_early_clock_in_restriction.sql` after an isolated linked dry run.
- Full validation passed: type checking, zero-warning lint, 150 test files / 726 tests, production builds, and all 80 desktop/mobile Playwright checks.
- Deployed Cloudflare Worker version `ed096da4-e91a-4940-bfe6-f6657d76e44d`; production health, readiness, login, and release assets verified successfully.

## 09/02/2026 — HR Termination and Complete User Role Assignment

- Added a protected **Terminate employment** workflow to the authoritative HR Employee File, using the same account-separation engine as User Accounts.
- Added required date, reason, and exact-username confirmation while preserving historical employee, schedule, timekeeping, payroll, and account records.
- Enforced recent MFA plus exact HR management/offboarding permissions; blocked self-termination and protected Admin targets from non-Admin HR users.
- Replaced User Accounts' six-role assumption with the complete active Roles & Permissions library and an atomic, audited additional-role selector.
- Applied production migration `20260902222001_hr_employee_termination_and_user_role_assignment.sql` after a successful linked rollback rehearsal.
- Full validation passed: type checking, zero-warning lint, 153 test files / 741 tests, production builds, and all 92 desktop/mobile Playwright checks.
- Deployed Cloudflare Worker version `b6718bb1-20ef-462a-bcec-80aaf79a18a8`; both production endpoints passed health/readiness and the live release assets were verified.

## 09/02/2026 — Access Control Visual Refinement

- Replaced long sensitive-access confirmation lists with compact, expandable category summaries and a bounded internal review area.
- Added consistent modal cushion, a visible theme-aware scrollbar, responsive permission details, and stable confirmation actions.
- Corrected the Role Library layout so its scrollable list and **Create role** footer stay inside the card.
- Added explicit space before the **Rule of record** banner to prevent touching or overlap.
- Full validation passed: type checking, zero-warning lint, 153 test files / 742 tests, production builds, and all 96 desktop/mobile Playwright checks.
- No database, role membership, permission, employee, or authentication change was required.
- Deployed Cloudflare Worker version `6cc7bb2b-cdcb-4bd3-8a75-a7bac648b762`; production health, readiness, and live release assets verified successfully.

## 09/02/2026 — Time Self-Service Access Repair

- Restored My Time and Time Command Center totals for ordinary employees after the pay-period alignment release incorrectly called an operations-only, MFA-protected payroll-rule function.
- Added a narrow active-employee payroll-period context endpoint that returns only the server-resolved current range and non-sensitive calendar labels.
- Preserved the protected `get_payroll_rules()` authorization boundary and all existing clock, time-event, payroll, employee, role, and permission records.
- Production AAL1 verification returned the correct 08/23/2026–09/05/2026 period and eight own-time rows totaling 2,406 minutes for the reported employee.
- Full validation passed: TypeScript, zero-warning lint, 156 test files / 754 tests, and production Worker/client builds.
- Deployed Cloudflare Worker version `949aa361-be36-435d-be42-5431674002bd`; production login, repaired assets, health, and readiness verified successfully.

## 09/06/2026 — Support Ticket System

- Added the global **Need Help?** entry point and a thorough four-step employee issue form with operational-impact, confidentiality, related-record, and safe diagnostic context.
- Added the permission-routed Administration ticket workspace with queues, search, pagination, detail, assignment, status and priority management, public replies, private internal notes, unread state, and lifecycle history.
- Admin can access every ticket. Other handlers require support access plus the existing permission for the ticket's Scheduling, Timekeeping, Payroll, HR, Benefits, Training, Site, Equipment, Safety, Account, Technical, Client, or general Administration route.
- Added protected database storage and RPC boundaries, impact-derived priority, audit events, in-app notifications, and audited system-email updates through the existing Cloudflare delivery processor.
- Applied production migration `20260906125806_support_ticket_system.sql` from an isolated release history; no historical migration was replayed.
- Full validation passed: type checking, zero-warning lint, 167 test files / 801 tests, production builds, and all 112 desktop/mobile Playwright checks.
- Deployed Cloudflare Worker version `3769215d-8bf0-4226-950a-3ef84d2ce1c7`; production health, readiness, support-route, live-asset, and database-boundary checks all passed.

## 09/06/2026 — Employee Notification Center and Ticket Layout Guardrail

- Added a personal notification inbox and top-bar unread/urgent bell for every authenticated employee, with read, acknowledgment, related-action, filtering, and dismissal workflows.
- Added MFA-protected direct messaging to active employees and roles, Admin-only company-wide delivery, review-before-send, optional required acknowledgment, and optional transactional email.
- Mirrored Support Ticket lifecycle updates into the unified inbox and retained administrative delivery operations as a separate protected view.
- Corrected Support Tickets search/status fields, removed the oversized empty-panel stretch, and added compact 58-pixel pagination.
- Slightly tightened clock spacing and increased the date size while preserving all four time zones, Mountain system-time highlighting, clock order, and the dual 12/24-hour display.
- Applied production migrations `20260906133034_employee_notification_center.sql` and `20260906140000_employee_notification_composer_title_fix.sql` after isolated single-migration previews. Production schema lint confirmed the repaired composer function is valid.
- Full validation passed: type checking, zero-warning lint, 168 test files / 805 tests, production builds, and all 116 desktop/mobile Playwright checks.
- Deployed Cloudflare Worker version `7cddbe03-f0c6-4752-b514-b57c5234e1ea`; production health, readiness, `/notifications`, live release assets, and the database RPC boundary all passed verification.

## 09/06/2026 — Timekeeping Automation and Employee Password Recovery

- Traced the production automatic-clock failure to a historical Dispatch Phone session that caused the atomic scheduled routine to roll back every minute after September 3.
- Preserved the current non-payable Dispatch Phone rule while allowing the system to close only a legitimate historical session that predates that rule.
- Applied production migration `20260906141658_repair_timekeeping_automation_and_self_service_password_reset.sql` from an isolated history after a single-migration dry run.
- Verified the resumed scheduled routine completed, reconciled two overdue automatic clock-outs, processed the accumulated exception work, completed normally on its following run, and left zero eligible automatic clock-out candidates.
- Confirmed employee clock-in remained operational with 31 browser clock-ins across 18 employees during the reviewed period.
- Added the missing signed-out **Forgot password?** workflow with username lookup, approved-personal-email delivery, a single-use recovery link, generic enumeration-safe responses, transactional rate limits, and a private append-only audit ledger.
- Full validation passed: type checking, zero-warning lint, 169 test files / 811 tests, production builds, and all 116 desktop/mobile Playwright checks.
- Deployed Cloudflare Worker version `01521bc0-91ab-4d9d-b9e1-26248671aab4`; production health, readiness, login recovery UI, generic reset endpoint, hashed audit evidence, Account Security return route, and the next scheduled timekeeping run all passed live verification.

## 09/06/2026 — Multi-Day Supervisor Time Entry

- Removed the Time Maintenance state trap that required closing and reopening an employee time card before changing workdays after a scheduled shift was selected.
- Workday changes now clear the prior occurrence link, synchronize the default punch date, and load the correct new day’s Site/Post choices without losing the selected employee or leaving the time card.
- Added Previous, Next, and Add next workday controls while preserving overnight workday ownership and next-calendar-day punch recommendations.
- Added focused date, state-reset, and desktop/mobile layout regression coverage.
- Full validation passed: type checking, zero-warning lint, 170 test files / 815 tests, production builds, and all 116 desktop/mobile Playwright checks.
- Deployed Cloudflare Worker version `40af714c-8d38-490a-b57d-0d7917c08c00`; production health, readiness, `/time`, and the live multi-day controls all passed verification.

## 09/06/2026 — Dispatch Primary Shift Timekeeping Repair

- Corrected the overbroad rule that treated every Dispatch Phone Coverage assignment as concurrent non-payable duty, which prevented employees whose Dispatch assignment was their primary paid shift from clocking in.
- Added explicit primary-paid and concurrent-duty modes throughout Scheduler creation, editing, copying, overtime preview, publication, and server-side validation.
- Preserved duplicate-session protection for genuine concurrent phone duty and preserved all historical time, payroll, schedule, audit, and access records.
- Added a forward-only production data repair for current and future standalone Dispatch assignments while retaining concurrent classification where a standard physical-post shift overlaps.
- A post-migration database lint caught and corrected two invalid composite-row loads in the new Scheduler edit/preview helpers before web deployment; the forward repair received its own regression guard and linked rollback rehearsal.
- Full validation passed: type checking, zero-warning lint, 171 test files / 821 tests, production builds, and all 118 desktop/mobile Playwright checks.
- Applied production migrations `20260906154620_dispatch_primary_shift_timekeeping.sql` and `20260906160934_repair_dispatch_scheduler_composite_loads.sql`. Michael's four published Dispatch shifts are standard paid shifts, his authenticated Timekeeping dashboard exposes the current shift, and no historical punch was added or changed.
- Deployed Cloudflare Worker version `37594341-ffdd-4b28-96eb-b992c31bc8a2`; production health, readiness, `/schedule`, and live release assets passed verification.
## 09/06/2026 — Support Ticket Lifecycle and Interface Refinement

- Removed misleading unchanged-status emails, deduplicated event recipients and opening retries, synchronized ticket/inbox reads, and added a ticket-email delivery claim lease.
- Consolidated completion into Resolved while preserving existing statuses, original messages, closure timestamps, and event history. Open tickets now excludes resolved requests.
- Rebuilt the intake spacing, rounded controls, current-step/lifecycle progress, conversation typography, and compact mobile pagination. Fixed premature submission when entering Review and exposed management errors.
- Applied migration `20260906172200` with successful transactional data-preservation assertions. Final `pnpm check` passed 176 files / 841 tests; browser regression suite passed 132 checks; database regressions and function lint passed.
- Pushed release commit `3d5534a` and deployed Worker `46676a5d-e600-40ef-be56-b862b9dc6b99`. Health/readiness, exact live assets, and production RPC/history checks passed. The signed-in visual walkthrough remains pending an active browser session; see the dated changelog for evidence and limits.

## 09/06/2026 — Live Notifications and Sound

- Added private recipient-channel refresh for tickets, replies, status, assignments, priorities, personal inboxes, and bell counts; added silent reconnect catch-up and bounded fallback refresh without resetting drafts.
- Added clickable popups, cross-tab and foreground/background deduplication, the approved login/notification MP3s, and device sound controls. Login audio is gated behind completed manual authentication and security verification.
- Added opt-in private Web Push with authenticated session ownership, encrypted delivery, a protected Vault-backed wakeup, retry leases, and a push-only service worker that does not intercept operational requests.
- Applied forward migration `20260906190358` after rollback-only lifecycle, private-channel authorization, and function-lint checks. No test operational records or employee messages were committed.
- Final release checks: 874 tests across 180 files; all 182 desktop/mobile browser checks, including 38 actual clock workflow regressions; no error-level security advisor findings.
- See `docs/changelogs/CHANGELOG_09-06-2026_LIVE_NOTIFICATIONS_AND_SOUNDS.md` for configuration, instructions, browser limits, and final production deployment verification.

## 09/06/2026 — HR System v2.1 PDF and Training Rollout

- Prepared 537 canonical PDFs from the supplied HR System v2.1 package, retained the stronger GS-HR-101 version, and found no other exact duplicates.
- Corrected inherited Word table-width defects during PDF conversion without changing the source files; all 537 final PDFs passed full-page readability and boundary QA.
- Added the searchable protected HR library, training-module catalog, secure Preview/Download actions, assigned-employee training access, and a checksum-verified five-stage importer.
- Applied and verified forward migration `20260906203000_hr_system_v21_library_and_training.sql` and deployed Worker `e4740b5c-7ae2-4910-b7dd-f3d56a413992` from commit `d3bead8`.
- Full project checks passed 181 files / 881 tests before production import; 52 desktop/mobile browser regressions passed, including the actual Time Clock workflow.
- Replaced the unreliable browser bulk-upload handoff with an ephemeral-secret administrative runner that preserved checksum validation, idempotency, quarantine, ClamAV, immutable storage, audit identity, and HR permissions. The secret was deleted after completion.
- Fixed compressed-stream PDF false positives without relaxing structural active-content rejection, and repaired the training registration function's ambiguous course identifier.
- Production now contains exactly 537 unique v2.1 catalog records with zero missing document links and exactly 52 document-backed training courses/versions. All 537 passed ClamAV, all 537 are searchable, no training assignment was created automatically, and the final gate passed 181 files / 883 tests. Deployed final Worker `998614d3-e531-4109-a4f5-6df540ef1836` with health/readiness green, the rollout channel disabled, and the completed browser setup panel removed.

## 09/07/2026 — SygSphere Mobile Usability Repair

- Corrected the full-shell mobile layout that allowed the SygSphere composer and Send button to extend beneath the visible phone viewport when the operational clocks and a workspace alert were present.
- Made message history shrink and scroll independently, refined mobile composer spacing and touch targets, added safe-area handling, and temporarily compacted the clock grid and workspace alert only while the mobile composer has focus.
- Added full-shell and keyboard-height regressions that reproduce the reported condition and perform an actual Send action; all four clocks and alerts return after composition.
- `pnpm check` passed 187 files / 925 tests; the focused SygSphere and Time Clock matrix passed 60/60; the full desktop/mobile browser suite passed 218/218.
- Pushed application commit `c07d1f8` and deployed Worker `4c96555f-cc91-414b-ac9c-afea845a780d`; live assets, health, readiness, and post-release scheduled Timekeeping runs passed verification.

## 09/07/2026 — Role Library and Patrol Operations Repair

- Repaired compressed Role Library and Manage Employee role cards, restored consistent scroll/card spacing, corrected the role-search icon/text overlap, and added dependable cushion below MFA badges.
- Fixed an invalid Patrol date/time formatter that could crash the Operations view, made schedule linking employee-specific when a shift has multiple assignees, and added truthful operational states plus status filtering.
- Preserved Patrol capability boundaries: view-only Operations access no longer displays route-linking or makeup-assignment controls.
- No database or operational record changed. `pnpm check` passed 189 files / 931 tests; 14 targeted desktop/mobile visual checks and all 38 required Time Clock workflow checks passed.
- Pushed release commit `8db9e0e` and deployed Worker `18e0cfd5-6db7-4fda-ae9d-51805d6bdcad`; production health/readiness and exact live JavaScript/CSS asset hashes passed verification.
- See `docs/changelogs/CHANGELOG_09-07-2026_ROLE_LIBRARY_AND_PATROL_OPERATIONS_REPAIR.md` for detailed scope and release evidence.
## 09/08/2026 - Communications, Tasks, Documents, and Reciprocal Platform Launch

- Consolidated ticket opening delivery, corrected exact-role routing and Admin fallback, normalized Closed to Resolved, added safe Clear all, and prevented the generic claimant from stealing specialized notification queue rows.
- Expanded SygSphere with authenticated Realtime, recoverable audible alerts, profile photos, local text sizes, structured mentions, private previews/downloads, scanned resumable images through 100 MB, mobile overflow protection, and clean-file retry deletion safeguards.
- Added SygTasks with private My Work and personal/team/company boards, list/kanban views, assignees, followers, dates, status, priority, labels, checklists, dependencies, comments, history, notifications, Realtime refresh, and effective-role controls.
- Added privacy-safe write-up delivery, improved outside-document/signature guidance, completed signed-PDF access, and a visible signature completion page when a source template has no placed signature field.
- Extended synchronized inactivity handling to a 55-minute warning and 60-minute sign-out, moved Dispatcher capability onto the effective role model, and added a secure one-time SygShift-to-Sygilant launch provider and branded sidebar control.
- Applied seven exact forward migrations individually while preserving the Sygilant-owned migration history. Production rollback rehearsals passed for notification claimant ownership and the SygSphere resumable lifecycle without retaining test data.
- Passed `pnpm check` with 207 files / 1,027 tests, the 236-check desktop/mobile browser matrix, all 38 mandatory Time Clock checks, and the 36-navigation/66-route/79-permission access inventory.

## 09/09/2026 — Password Recovery, Completed Sign-In Activity, and SygSphere Popovers

- Confirmed and preserved the canonical first-party password-recovery release: Forgot Password opens
  the full signed-out form, emailed links land on the stable eager reset route, and invalid/expired
  links show an explicit recovery state instead of a blank screen.
- Replaced provider-derived Last Activity with an application-owned, immutable per-session completion
  ledger. Native sessions require a live linked account, password proof, completed password-change
  checkpoint, and required MFA; shared SygSphere sessions require their bound shared assertion.
- Added row locking, idempotent concurrent-session handling, monotonic Last Activity updates,
  auth-session-aware client triggering, bounded transient retry, and explicit recovery-session
  exclusion. The separate account-activation lifecycle and historical records were not changed.
- Made SygSphere reaction and More menus dismiss on outside click/tap, peer-menu opening, Escape, and
  action selection while preserving drafts and all existing message actions.
- Applied exact migration `20260910030000`, pushed source commit `32109da`, and deployed Worker
  `8550606d-a554-452c-b6c0-3aea68ec49f4`.
- Final verification passed 209 files / 1,048 tests, 74 combined desktop/mobile feature checks, all 38
  required post-deployment Time Clock checks, production health/readiness, live recovery visuals, and
  a clean reset-page browser console.

## 09/09/2026 - Shared Platform Receiver And Native SygSphere Bridge

- Added destination-bound `platform` and `sygsphere` shared identity scopes while preserving SygShift
  as the sole identity, role, permission, MFA, FIDO2, trusted-device, and SygSphere data authority.
- Kept shared tokens in an encrypted HttpOnly Worker session, disabled browser token refresh, and
  confined SygSphere-only sessions to the exact messaging route.
- Added the critical `apps.sygshift.access` entitlement for the canonical `system_admin` role and
  introduced the additive Sygilant session binding used by the native SygSphere workspace.
- Applied and recorded exact migrations `20260909064652`, `20260910040000`, and `20260910050000`;
  forced RLS, session scope, trigger state, entitlement assignment, and active-session binding passed
  production verification, and Supabase Security Advisor reported no errors.
- `pnpm check` passed 214 files / 1,074 tests, TypeScript, zero-warning lint, Worker build, and client
  build. The mandatory Time Clock browser workflow passed 38/38 desktop and mobile checks.
- Released source `8a3d495` under tag `release/sygshift-platform-receiver-20260909` as Worker
  `52f596d2-286f-4ea0-974a-20c7be80421b`. Live health/readiness, native shared SygSphere delivery, the
  authenticated Sygilant-to-SygShift launch, matching SygSphere state, and the authenticated return to
  Sygilant all passed without another login.
- See `docs/changelogs/CHANGELOG_09-09-2026_SHARED_PLATFORM_RECEIVER_AND_NATIVE_SYGSPHERE_BRIDGE.md`
  for implementation, security, rollback, and release evidence.

## 09/09/2026 — Time Correction Workflow Repair

- Unified legacy punch corrections with adjustment and missing-time requests so Team Attendance,
  Operations, Review Queue, and employee timecards report the same pending state.
- Preserved the selected employee and date range when opening Review Requests, corrected the pending
  filter, and made direct manager corrections atomically resolve matching or superseded requests while
  retaining every source punch and audit row.
- Applied exact migration `20260910060000`, reconciled Jason's two stale current-week requests from 2
  to 0, pushed source `bf998e1`, and deployed Worker
  `2454efb2-82e1-4d79-8e61-8cc88f8f51e8`.
- `pnpm check` passed 217 files / 1,081 tests; the required post-deployment Time Clock workflow passed
  38/38 desktop/mobile checks; live health, readiness, Operations, and current-week Review Queue checks
  passed.
- See `docs/changelogs/CHANGELOG_09-09-2026_TIME_CORRECTION_WORKFLOW_REPAIR.md` for full implementation,
  database, rollback, and release evidence.

## 09/09/2026 — Dispatcher Role and Landing Repair

- Traced the Dispatcher-only blank screen to an audited 08/31 role save that disabled Home / Operations,
  Scheduler, Reports, and Timekeeping Reports on the protected canonical Dispatcher role.
- Restored the four permissions in place for both active Dispatcher employees without changing accounts,
  role assignments, schedules, shifts, time records, or MFA, and protected that baseline from accidental
  removal through future role-editor saves.
- Replaced the unauthorized-to-Home redirect loop with a resolver that selects an actually permitted
  landing workspace, preventing another valid signed-in role from being stranded on a blank screen.
- Applied and recorded exact migration `20260909164732`, pushed source `d811363`, and deployed Worker
  `1f5fc59e-8184-4ea8-8f6a-7805d9bfb650`.
- `pnpm check` passed 218 files / 1,088 tests; the focused access-control plus Time Clock browser matrix
  passed 44/44, the required post-deployment Time Clock workflow passed 38/38, and live health,
  readiness, asset-integrity, Schedule, and Home checks passed.
- See `docs/changelogs/CHANGELOG_09-09-2026_DISPATCHER_ROLE_AND_LANDING_REPAIR.md` for full evidence.

## 09/09/2026 — Basic Home and Operations Home Selection

- Added one clear role-level Home experience selector: Basic Home for employee self-service or
  Operations Home for organization-wide staffing, coverage, priority, and management information.
- Made Basic Home the authenticated fallback and required both `home.operations.view` and
  `operations.view` for Operations Home, eliminating blank landing paths without broadening management
  access.
- Released Operations Home for Admin, Supervisor, Chief, Human Resources Manager, and Operations
  Manager; Guard, Dispatcher, Scheduler, Recruiting & Licensing, and Human Resources Employee remain
  on Basic Home unless an additive role explicitly grants Operations Home.
- Applied and recorded exact migration `20260909190000`, pushed source commits `bc94ea8` and `0bdd0f4`,
  and deployed Cloudflare Worker `b8828c1d-af96-41cc-bb9b-45ab828bc365`.
- `pnpm check` passed 219 files / 1,091 tests; final Home selector checks passed 2/2 desktop/mobile; the
  required post-deployment Time Clock matrix passed 38/38; live health, readiness, asset integrity, and
  authenticated Admin/Dispatcher behavior passed.
- See `docs/changelogs/CHANGELOG_09-09-2026_BASIC_AND_OPERATIONS_HOME_SELECTION.md` for full evidence.

## 09/09/2026 — Future Queue Management Decisions

- Recorded management's decision to retain the existing Dispatch log and removed the open
  retain/replace/retire decision from Future Items.
- Removed the active-employee headcount audit, related record-cleanup/count-definition work, and the
  already-completed On Duty Now action from the active queue.
- Preserved the separate schedule-driven attendance-alert refresh item and updated the TrackTik
  transition instructions to protect Dispatch-log continuity.
- This documentation-only change did not alter production code, data, access, or workflows.

## 09/10/2026 - Guard AAL1 Sygilant Launch Repair

- Corrected the authenticated permission projection so an active canonical Guard whose effective policy does not require MFA retains the locked `apps.sygilant.access` launcher entitlement at AAL1.
- Preserved direct employee denials and all existing MFA filtering for every other protected permission and role.
- Applied and recorded migrations `20260912020100` and the independently verified hardening follow-up `20260912030000`; neither changes identity, credential, role, assignment, override, or permission-grant records.
- Added postflight contracts, shared-identity source guards, and a rollback-only production session-context matrix that proves eligible Guard AAL1 access without admitting any unrelated MFA-sensitive permission.
- Created rollback tag `rollback/pre-guard-aal1-permission-projection-20260910` at `88c37a6` before the production change.
- Released source commit `54069aa` as Cloudflare Worker `061e3d2a-1f0d-4360-8206-029356e2000a`; primary/fallback roots, health, and readiness passed, and the anonymous launch boundary rejected access.
- Verification passed 228 test files / 1,172 tests, TypeScript, zero-warning application lint, both production builds, the live database matrix, and all 54 desktop/mobile launcher and actual-component Time Clock checks.
- See `docs/changelogs/CHANGELOG_09-10-2026_GUARD_AAL1_SYGILANT_LAUNCH_REPAIR.md` for release and verification evidence.

## 09/10/2026 - Universal SygShift Return Access

- Corrected the reciprocal handoff gap by enabling the existing locked `apps.sygshift.access` permission for exactly the ten approved canonical roles.
- Extended the narrow Guard AAL1 projection to the two platform-launch permissions while preserving direct denials and MFA filtering for every unrelated protected permission.
- Applied and recorded migration `20260912040000`; protected identity, account, assignment, override, role, catalog, and unrelated-permission fingerprints remained unchanged.
- Production postflight confirmed 10 approved grants, 0 unapproved grants, 2 intact launch safeguards, authenticated-only projection execution, and 9 append-only grant audit events.
- A live synthetic Guard completed SygShift to Sygilant to SygShift without another login or MFA; direct Dispatch and Access Control routes remained denied.
- Verification passed 229 test files / 1,178 tests, TypeScript, zero-warning application lint, both production builds, the production assurance matrix, and all 54 desktop/mobile launcher and actual-component Time Clock checks.
- See `docs/changelogs/CHANGELOG_09-10-2026_UNIVERSAL_SYGSHIFT_RETURN_ACCESS.md` for complete security, acceptance, and rollback evidence.

## 09/10/2026 - SygSphere Mobile Viewport and Banner Repair

- Reclaimed the initial phone viewport by converting SygSphere's four-clock mobile header into a compact, horizontally swipeable row and the missing-clock-in banner into a concise one-row alert.
- Preserved all four approved clocks, their Pacific-to-Eastern order, Mountain system-time emphasis, alert review action, account controls, and desktop behavior.
- Added navigation-button clearance, kept the SygSphere toolbar on one row, and proved the composer and Send control remain contained and usable before focus and at keyboard height.
- No database, account, message, schedule, shift, punch, role, permission, MFA, notification, or shared-identity data changed.
- `pnpm check` passed 229 files / 1,178 tests; the combined SygSphere/header/Time Clock matrix passed 98/98; the post-deployment Time Clock workflow passed 42/42.
- Released source `2adbe72` as Cloudflare Worker `1957c6e2-abed-440b-9024-4f33b00a4146`; primary/fallback roots, `/sygsphere`, health, readiness, and exact live CSS markers passed verification.
- See `docs/changelogs/CHANGELOG_09-10-2026_SYGSPHERE_MOBILE_VIEWPORT_AND_BANNER.md` for complete scope, preservation, verification, and rollback evidence.

## 09/10/2026 - Direct Document Delivery and Task Alarm Repair

- Rebuilt the normal Document Studio path around the work HR actually needs to do: choose an outside file, select one to 25 employees and the required action, review, then let SygShift securely upload, scan, apply the approved standard policy, send, notify, and track the request.
- Kept advanced templates, policy management, existing-document delivery, immutable versions, private storage, malware quarantine, audit evidence, and fail-closed external signing intact while making ordinary vault and policy choices automatic.
- Corrected task alarms to enable audible delivery when scheduled or received, play the complete supplied sound, wait exactly three seconds, and repeat until stopped, snoozed, completed, or canceled. Opening the task no longer silences the alarm.
- Added a dedicated task-alarm volume control without changing login/notification volume and preserved the single-tab playback lease.
- No database migration or protected-data mutation was required. Source `2f8ee5f` was released as Worker `17397cfe-66c0-454c-9bc4-76839f949a4f`; 231 files / 1,193 tests, 22 focused responsive browser checks, both production origins, exact live assets, and the post-release 42/42 Time Clock matrix passed. See `docs/changelogs/CHANGELOG_09-10-2026_DOCUMENT_DELIVERY_AND_TASK_ALARM_REPAIR.md` for complete release evidence.

## 09/10/2026 - SygSphere Name Mentions and Alert Reliability

- Replaced username-first tagging with human-name mention entry: typing a unique name resolves the employee directly, the picker inserts readable names, and duplicate first names require a full name while employee UUIDs remain authoritative.
- Corrected the SygSphere launcher so a newly observed incoming message produces its toast and sound even when its conversation is already open, its unread count was immediately cleared, or fallback delivery was delayed.
- Preserved message permissions, read receipts, Realtime, polling, cross-tab deduplication, explicit mute/volume settings, existing username-tag history, mobile behavior, and every non-SygSphere workflow.
- Applied and recorded exact migration `20260910163434`; the isolated release preview named only that migration and the changed functions have no database-linter finding.
- Verification passed 231 test files / 1,196 tests, TypeScript, zero-warning lint, both production builds, 20 focused unit tests, the 90/90 desktop/mobile SygSphere plus mandatory Time Clock browser matrix, and the post-release 42/42 Time Clock matrix.
- Released source `6fb6076` as Cloudflare Worker `45243dba-f4ea-4bed-bb65-cceb494fca44`; primary/fallback roots, `/sygsphere`, health, readiness, exact live application assets, and the approved SygSphere sound passed production verification.
- See `docs/changelogs/CHANGELOG_09-10-2026_SYGSPHERE_NAME_MENTIONS_AND_ALERT_RELIABILITY.md` for the full release record.

## 09/10/2026 - Schedule Week Copy Dispatch-Overlap Repair

- Repaired **Copy week** so a copied concurrent Dispatch phone-duty shift receives its authoritative classification before employee-overlap validation runs.
- Preserved the atomic exact-revision replacement, MFA/effective-permission boundary, valid Dispatch-plus-post overlap, and the prohibition against genuine standard-shift double-booking.
- Applied and recorded migration `20260910165913`; Michael-context rollback verification copied 125 shifts, 126 assignments, 13 sites, and both Dispatch-duty classifications without creating the actual 09/13/2026 draft.
- Verification passed 232 files / 1,199 tests, 24 focused Schedule/Dispatch guards, the rollback-only database lifecycle, all 42 required desktop/mobile Time Clock checks, database advisors, and production health/readiness.
- Source repair commit: `c21d3b3`. No Cloudflare deployment was required because this repair is entirely database-resident.
- See `docs/changelogs/CHANGELOG_09-10-2026_SCHEDULE_WEEK_COPY_DISPATCH_OVERLAP_REPAIR.md` for full diagnosis, preservation, and release evidence.

## 09/10/2026 - SygSphere Direct Document Upload Repair

- Replaced the unreliable browser-to-storage path for ordinary SygSphere attachments with the existing authenticated same-origin Worker upload endpoint, so valid documents are received, checked, stored, and published in one action.
- Removed the broken secure-storage confirmation loop and **Finish upload** action; an interrupted upload now keeps the selected file and **Retry upload** resends its bytes.
- Kept authorization, conversation membership enforcement, type/size validation, scanning, and auditability behind the interface without requiring a manual security step from employees.
- No database migration or production-data rewrite was required.
- Verification passed 234 files / 1,207 tests, the 92/92 desktop/mobile SygSphere plus Time Clock browser matrix, the post-release 42/42 Time Clock matrix, production health/readiness, and exact live-asset comparison on both origins.
- Released source `8bb1622` as Cloudflare Worker `2a4387ec-9f4f-4de2-9894-9721dbba7304`; see `docs/changelogs/CHANGELOG_09-10-2026_SYGSPHERE_DIRECT_DOCUMENT_UPLOAD_REPAIR.md` for complete evidence and rollback details.

## 09/10/2026 - SygSphere PDF Preview Stability Repair

- Replaced direct painting into the visible PDF canvas with a detached render buffer and a single completed-frame swap, so the last good page remains visible through resize, zoom, rotation, and page changes.
- Removed the layout-triggered hide/show cycle that allowed the rendering message, scrollbar, and `ResizeObserver` to sustain severe white flashing.
- Added an actual PDF.js browser audit that samples every animation frame; desktop and mobile both recorded zero blank frames and zero hidden-canvas transitions after initial render.
- No database, document, message, permission, timekeeping, schedule, payroll, HR, or employee data changed.
- Verification passed 234 files / 1,208 tests, the serial 94/94 desktop/mobile SygSphere plus Time Clock matrix, the post-release 42/42 Time Clock matrix, and exact production-asset checks on both origins.
- Released source `c57fd69` as Cloudflare Worker `b0b7c330-1c96-45ae-8057-54de7c4f23c9`; see `docs/changelogs/CHANGELOG_09-10-2026_SYGSPHERE_PDF_PREVIEW_STABILITY.md` for complete evidence and rollback details.

## 09/10/2026 - Document Roundtrip and SygSphere Thread Layout

- Required the Document Center to reopen completed uploads and match their byte length and SHA-256 digest before showing **Saved** or creating a signature envelope.
- Reused one exact finalized PDF for preview, download, filing, and sending, preventing completion paths from silently producing different document output.
- Made typed-name signatures selectable, movable, resizable, and explicitly removable; annotation placement now returns to selection mode to prevent accidental duplicates.
- Repaired narrow SygSphere attachment cards so filenames remain readable and file actions reflow beneath the details instead of compressing the name into a one-character column.
- No database migration or production-data mutation was required; document authorization, HR MFA, private storage, scanning, audit, versioning, and delivery boundaries remain intact.
- Verification passed 239 files / 1,227 tests, 9 focused PDF/workbench tests, 54/54 Document Studio plus Time Clock browser checks, the corrected 2/2 narrow attachment layout, all document validators, and the post-release 42/42 Time Clock matrix.
- Released source `691431f` as Cloudflare Worker `dcad2b7a-34df-4e1e-9ac9-fa0f8a1fe1cd`; see `docs/changelogs/CHANGELOG_09-10-2026_DOCUMENT_ROUNDTRIP_AND_SYGSPHERE_THREAD_LAYOUT.md` for complete output-integrity, production, and rollback evidence.

## 09/13/2026 - Preserved Absence Coverage Workflow

- Replaced the call-off opening shortcut with a guided three-step manager workflow supporting direct assignment, Flex-first open pool, one-night Patrol review, and no-replacement decisions.
- Preserved the absent employee's original assignment and immutable snapshot while publishing a separate linked coverage shift through a focused schedule revision.
- Rebased unrelated manager drafts and remapped live coverage cases, requests, announcements, and replacement assignments across later schedule publications.
- Added database-boundary eligibility and overtime revalidation, idempotent retries, append-only action history, and service-only notification waves at 0, 10, and optionally 20 minutes.
- Added the Unexcused accountability classification without activating points or payroll consequences.
- Verification passed 255 files / 1,305 tests, the complete 328-pass desktop/mobile browser matrix with 12 intentional skips, the post-release 42/42 actual-component Time Clock matrix, and a rollback-only production-data lifecycle through later revision remapping and guard approval.
- Applied and recorded migration `20260913175135`; production postflight preserved all baseline row counts and confirmed RLS, execution grants, and zero error-level advisor findings.
- Released source `195fc83` as Cloudflare Worker `e96c1545-001d-480c-8bd8-a8c5b49e6611`; primary/fallback roots, Requests, health, readiness, signed-out access boundary, and exact live application assets passed.
- See `docs/changelogs/CHANGELOG_09-13-2026_ABSENCE_COVERAGE_WORKFLOW.md` for complete behavior, preservation, verification, and release evidence.

## 09/13/2026 - Salary Payroll Blocker and Timecard Range Repair

- Excluded salaried punch activity and pending punch corrections from hourly payroll totals, overtime, export rows, and blocker queues while retaining the normal salary default.
- Preserved every salaried employee's schedule presence, assignments, punches, corrections, and audit history; no source record was deleted or rewritten.
- Synchronized the employee time-detail heading with its actual From/Through controls so a prior week's totals cannot be labeled as the current week.
- Production now reports Matthew Swinney with his 40-hour salary default, zero hourly salary punch rows, zero salary overtime, and zero hourly blockers.
- Production confirmed Ernesto Munguia at 40.75 scheduled hours for September 6–12 and 36.00 scheduled hours for September 13–19.
- Verification passed 256 files / 1,308 tests, 33 focused guards, the clean 328-pass desktop/mobile browser matrix with 12 intentional skips, rollback-only live-schema rehearsal, and the post-release 42/42 Time Clock matrix.
- Applied and recorded migration `20260913211117`; released source `6aa0dbc` as Cloudflare Worker `9ab647a7-fd65-4a69-9b42-2b9ec1c706b5`. Both production origins passed health, readiness, signed-out access, and exact-asset verification.
- See `docs/changelogs/CHANGELOG_09-13-2026_SALARY_PAYROLL_BLOCKER_AND_TIMECARD_RANGE_REPAIR.md` for complete production and rollback evidence.

## 09/14/2026 - Equal Clocks and Document Center Guidance

- Enlarged all four operational clocks while keeping Pacific, Mountain, Central, and Eastern identical in width, height, padding, border, background, and dial treatment.
- Removed Mountain-only visual emphasis; its small **System time** line remains informational without making MDT more prominent.
- Added a common-laptop header layout that gives the full clock strip its own row, preventing account-control overlap and Eastern-clock clipping.
- Rebuilt the Document Center start banner as an evenly cushioned, rounded guide with the plain-language flow **Choose → Complete → Save or send**.
- Preserved all document actions, permissions, storage, HR data, timekeeping, schedule, payroll, and employee behavior; no database migration or production-data mutation was required.
- Verification passed 256 files / 1,308 tests, 42 focused clock/Document Center browser checks, the complete 328-pass desktop/mobile browser matrix with 12 intentional skips, and the post-release 42/42 Time Clock matrix.
- Released source `597846c` as Cloudflare Worker `ecae9668-f0c4-4645-9ce8-074c4e26b860`; both production origins passed health, readiness, signed-out access, and exact application/CSS/Document Center asset verification.
- See `docs/changelogs/CHANGELOG_09-14-2026_EQUAL_CLOCKS_AND_DOCUMENT_CENTER_GUIDANCE.md` for complete scope, preservation, verification, and rollback evidence.

## 09/14/2026 - Attendance Absence Coverage Completion

- Connected Accountability Tracker absences and Time Operations call-offs directly to the guided coverage workflow instead of ending after the factual attendance record.
- Added the explicit **Absent / call-off** path, durable call-off linkage, interruption recovery, alert deep links, active coverage status, and safe correction of older **Other** occurrences.
- Restored the required Request Center manager capability contract and aligned it with effective permissions; missing capability data no longer silently hides controls.
- Preserved the absent employee's original published assignment and created a separate coverage shift only after management chooses the coverage outcome.
- Left Randy's existing manually handled **Other** occurrence unchanged to prevent accidental duplicate coverage.
- Applied and recorded migrations `20260914141934` and `20260914145246`; a rollback-only production lifecycle proved the exact separate open-shift path and left no test data.
- Verification passed 259 files / 1,315 tests, the complete 328-pass desktop/mobile browser matrix with 12 intentional skips, the post-release 44/44 coverage plus Time Clock matrix, production database advisors, health/readiness, access boundaries, and byte-identical live assets.
- Released source `420656e` as Cloudflare Worker `3a182c1b-44c2-4426-8ba8-425b19d0937e`.
- See `docs/changelogs/CHANGELOG_09-14-2026_ABSENCE_COVERAGE_COMPLETION.md` for complete behavior, preservation, verification, and rollback evidence.

## 09/14/2026 - Document Field Output Repair

- Repaired the shared Document Center PDF finalizer so long job titles stay within one short field row and narrative answers wrap within the detected field height instead of overlapping later form content.
- Applied deterministic font fitting to both bracketed static prompts and native fillable text fields before completed PDFs are flattened.
- Replaced fragile dingbat checkmarks with centered vector strokes that remain visible in the finished PDF.
- Recognized static and native signature fields, added a guided placement action, removed the underlying signature prompt, and constrained the complete generated signature by both field width and height.
- Kept preview, download, employee filing, and sending on the same completed-PDF bytes without changing document authorization, storage, scanning, audit, employee data, schedules, punches, payroll, or access control.
- Verification passed 259 files / 1,319 tests, 18 focused PDF/workbench tests, a rendered completed-PDF audit, the 12/12 focused desktop/mobile Document Center matrix, and the complete 328-pass browser matrix with 12 intentional skips.
- Post-release verification passed the 42/42 actual-component Time Clock matrix, health/readiness and signed-out access checks on both production origins, and byte-identical live application, stylesheet, Document Center, and PDF viewer assets.
- Released source `f0124c2` as Cloudflare Worker `bb8684d6-4b8c-422e-8c66-dc414f42122c`; no database migration was required.
- See `docs/changelogs/CHANGELOG_09-14-2026_DOCUMENT_FIELD_OUTPUT_REPAIR.md` for complete scope, preservation, verification, and release evidence.

## 09/14/2026 - Document Direct Field Editing

- Made detected native and flattened HR form fields directly clickable and editable on the PDF while keeping the guided side list synchronized as a secondary navigation aid.
- Added direct on-page text, long-text, choice, checkbox, and signature controls; signature selection now opens the signer controls at the top of the panel instead of requiring a long side-panel search.
- Limited long-form editors to their printed section boundary with internal scrolling so narrative entry cannot cover later sections or fields.
- Kept File and Send transitions from hiding completed answers and retained manual placement for outside PDFs without detectable fields.
- Preserved the existing final-PDF byte path, permissions, storage, scanning, audit, filing, and delivery controls; no database migration or production-data mutation was required.
- Verification passed 259 files / 1,321 tests, 20 focused PDF/workbench tests, 23 focused theme/component tests, the 12/12 focused desktop/mobile Document Center matrix, and the complete 328-pass browser matrix with 12 intentional skips.
- Post-release verification passed the 42/42 actual-component Time Clock matrix, health/readiness and signed-out access checks on both production origins, and byte-identical live application, stylesheet, Document Center, and PDF viewer assets.
- Released source `52a194a` as Cloudflare Worker `110a65f2-f98a-4fd5-9883-5bc349810a68`; no database migration was required.
- See `docs/changelogs/CHANGELOG_09-14-2026_DOCUMENT_DIRECT_FIELD_EDITING.md` for complete scope, preservation, verification, and release evidence.

## 09/15/2026 - Recoverable Licensing Credential Removal

- Added **Remove from profile** to Licensing Center credential management with an identified employee/credential summary, required plain-language reason, and explicit notice that the record is not deleted.
- Archived credentials now leave active eligibility and reporting calculations, return required types to **Missing**, retain their documents and history, and remain visible under **Removed credentials**.
- Added authorized restore with a same-type active-credential conflict guard, plus before-and-after audit evidence for both removal and restore.
- Applied and recorded migration `20260915151039`; rollback-only production verification covered lifecycle, permissions, documents, audit, required-status recalculation, conflict handling, and complete fixture rollback.
- Verification passed 260 files / 1,325 tests, the full 336-pass desktop/mobile browser matrix with 12 intentional skips, database advisors, exact live assets, signed-out access checks, and the post-release 42/42 Time Clock matrix.
- Released source `6cca7ff` as Cloudflare Worker `676b05a2-7039-4587-81ca-032fef31a0ab`; both production origins passed health and readiness.
- See `docs/changelogs/CHANGELOG_09-15-2026_LICENSING_CREDENTIAL_REMOVAL.md` for complete behavior, preservation, verification, and rollback evidence.
## 09/19/2026 - SygSphere Full Communications Workspace

- Replaced the call-only SygShift client with the full shared SygSphere runtime: PTT, direct calls, meetings, camera, screen sharing, remote media, incoming-call handling, reconnect guidance, and safe fallbacks.
- Mounted the runtime once at the authenticated application shell and added the complete controls to the SygSphere workspace without coupling it to reports, schedules, timekeeping, HR, documents, or message persistence.
- Activated and validated the reviewed Cloudflare Realtime boundary, Worker runtime flag, SFU/TURN bindings, protected scope resolver, and baseline communications permissions for all ten canonical employee roles.
- Production migration history matches the communications chain through `20260920030635`.
- Verification passed 291 files / 1,479 tests, strict TypeScript, zero-warning lint, both production builds, the Worker package dry run, and all communications activation validators.
- Deployed Cloudflare Worker version `075b5606-a51e-403f-9cb0-a3571c3bc380`; production health, SygSphere routing, signed-out authorization, and exact application-asset checks passed.
- Created rollback checkpoint `rollback-sygsphere-full-workspace-20260919`; physical two-user/device acceptance remains explicitly open in the pilot record.

## 09/20/2026 - SygSphere PTT Release Repair

- Repaired requester end-event delivery and immediate local floor cleanup so releasing PTT cannot leave the employee visually transmitting.
- Added overlapping-request prevention plus window-level pointer and touch release fallbacks.
- Passed 18 communications files / 111 tests, full typecheck, lint, and production build; the paired Sygilant suite passed 192 files / 905 tests plus its production release gates.
- Released SygShift source `7fda16c` as Worker `8ed25f22-1e2d-4b52-9806-10f1d40ecbe0` and Sygilant source `d33bc87` as Pages deployment `4ffd83c5-48ef-41c5-8b6a-32dc84bc3bea`.
- Updated the active queue to retain only the controlled physical two-device and usage-reconciliation acceptance work.

## 09/20/2026 - SygSphere Conversation Voice Experience

- Replaced the oversized communications dashboard with a compact voice bar inside the selected SygSphere
  conversation in both applications.
- Bound PTT to the open channel, private calls to the open direct conversation, and meetings to the open channel
  or group while preserving server-authoritative permissions and membership.
- Moved authorized incoming audio playback to the authenticated shell and added one-tap autoplay recovery so
  receiving audio does not depend on the SygSphere page being open.
- Passed 291 files / 1,489 tests, the 60/60 responsive SygSphere browser matrix, the 42/42 mandatory Time Clock
  matrix, both production builds, and paired communications/UI release contracts.
- Released SygShift source `ab6a596` as Worker `44579962-45c2-4b6a-bd4b-d67c0ad9513d` and Sygilant source
  `f0c7eed` as Pages deployment `105f574b-ae06-4f10-ae5d-78395909a41f`. Health, readiness, protected-route,
  exact-asset, authenticated Ready-state, and light/dark live visual checks passed.
- Physical two-account/device media acceptance remains deliberately open.

## 09/20/2026 - SygSphere Media Preparation Reliability

- Extended and refreshed the protected PTT preparation lease so TURN, ICE, SFU publication, and listener setup
  can complete under real network conditions.
- Allowed the first authorized ready listener to open the floor while keeping additional selected listeners
  eligible to join, preventing a stale background device from blocking the channel.
- Added the exact Worker origin to the narrow CORS boundary, increased browser ICE tolerance, and replaced the
  generic preparation error with actionable guidance in both products.
- Corrected the compact Communications typography to the 13-pixel readability floor and retained complete PTT
  instructions for assistive technology without expanding the conversation-first voice bar.
- Passed 291 files / 1,491 SygShift tests, 194 files / 912 Sygilant tests, all release gates and builds, and the
  102/102 desktop/mobile SygSphere plus Time Clock browser matrix.
- Released SygShift source `c223a6a` as Worker `05b5f5ee-2baa-42c4-9e3c-dae51b7169d1` and Sygilant source
  `adba2df` as Pages deployment `90bd6482-9813-4a09-9805-c5b8e03cad16`.
- Physical two-account/device audible reception remains the final controlled acceptance step.

## 09/20/2026 - SygSphere SFU Response and Stuck-Floor Repair

- Corrected the shared Cloudflare Realtime parser to accept documented successful track responses that omit
  the optional location field instead of misclassifying valid SFU answers as provider failures.
- Added provider/browser timing headroom, authoritative failed-media floor cleanup, provider-race protection,
  disconnect cleanup, and call-state truthfulness across PTT, direct calls, and meetings.
- Passed 291 files / 1,509 SygShift tests, strict TypeScript, zero-warning lint, both production builds, and
  both Communications activation gates. The paired Sygilant quality gate passed 196 files / 926 tests.
- The complete desktop/mobile browser matrix passed 348 checks with 12 intentional project skips, including
  SygSphere and the mandatory Time Clock preservation workflow.
- Released SygShift `f2ab608` as Worker `71fd9f73-631c-4012-9c6d-a4aece5b79f0` and Sygilant `a560455` as
  Pages deployment `3418c578-ed19-4f85-a8b2-10ad82c9d93b`. Health/readiness, exact assets, protected bootstrap,
  exact-origin CORS, hostile-origin denial, and the Sygilant live production verifier passed.
- Physical two-account/device audible acceptance remains open.

## 09/20/2026 - SygSphere Browser Connection Lifecycle Hardening

- Stopped treating successful SDP exchange as a connected call. PTT listeners, direct calls, and meetings now
  become active only after the browser peer connection reports `connected`.
- Added bounded connecting, reconnecting, and failed handling with deterministic call/floor cleanup that does
  not take messaging offline.
- Made the PTT display coordinator-authoritative: pointer-down shows **Checking channel** until the channel is
  granted and ready; denial, expiry, or media failure clears the held state and releases the floor.
- Ignored stale camera and screen-share events from an older call and added a direct regression for the supplied
  false **Talking now** plus coordinator-denial sequence.
- Passed strict TypeScript, zero-warning lint, both production builds, **291 test files / 1,521 tests**, and the
  paired Sygilant quality gate with **198 test files / 945 tests**.
- Released SygShift lifecycle code `c2c42ca` plus sanitized provider diagnostics `211a3dd` as Worker
  `ab53a0c9-99be-4748-8e42-8ee143780e31` and Sygilant code
  `3eef2c1` as accepted Pages deployment `a1c18caf-a8a8-4daa-87d2-99a4443c15dc`.
- The final 102-check desktop/mobile SygSphere plus mandatory Time Clock matrix, Sygilant production verifier,
  health/readiness, authorization perimeter, exact CORS, hostile-origin denial, and byte-identical asset
  checks passed. Physical two-device audible acceptance remains open.
# 09/22/2026 - Attendance Coordination Repair

- Repaired protected Accountability and employee-detail payroll reads so recent identity verification is requested and the original operation is retried instead of failing or displaying a false zero-hour total.
- Added structured late-arrival delays with expected/actual arrival evidence and a live operations alert that resolves automatically when the employee clocks in.
- Added durable CALL OFF and COVERAGE schedule markers, excluded called-off employees from active staffing counts, and blocked clock-in against the original called-off occurrence while preserving the original schedule record.
- Added Supabase Realtime schedule refresh and portable `.ics` calendar downloads for team and personal schedule views.
- Added forward migration `20260922145137_structured_late_arrival_and_coverage_markers.sql`, rollback-only database regression coverage, calendar tests, and source guardrails.

# 09/22/2026 - SygSphere Responsive Viewport Repair

- Repaired height and overflow ownership so SygSphere uses the available screen without a dead area below the chat or a composer pushed outside the viewport.
- Added compact short-screen and high-zoom behavior plus a focused one-column conversation layout through 760 CSS pixels while preserving readable text and all messaging controls.
- Added regression coverage for 1024x600 and 800x600 laptops, 700x500 and 683x384 zoomed layouts, and 390x667 and 320x480 phones.
- Passed the full 301-file / 1,604-test quality gate, the 114-check SygSphere plus Time Clock Chromium matrix, and 9 focused Firefox checks.
- Released source `e5abd45` as Worker `6f2a4ae7-3dd3-4658-9f4e-845876b4b79f`; custom-domain and Worker-origin health/readiness plus exact live assets passed.
- No database, messages, permissions, notifications, voice behavior, employee records, schedules, timekeeping, or payroll workflows changed.

# 09/22/2026 - Accountability and SygSphere Upload Reliability

- Restored the production Accountability Tracker by moving its expensive schedule-versus-time reconciliation from the initial list query to the individual occurrence review. The live list query fell from about 9.7 seconds to about 0.12 seconds without rewriting operational records.
- Routed all SygSphere attachments through protected resumable storage and the background security-scan queue so a cold scanner no longer holds the share dialog open until the browser request fails.
- Preserved scan-before-share, authorization, recent MFA, retry, recovery, immutable schedule context, and action-history controls.
- Passed 303 test files / 1,607 tests, 6 focused desktop/mobile upload checks, the 42-check mandatory Time Clock matrix, production builds, health/readiness checks, and byte-identical asset verification.
- Released source `224dd3c` as Worker `4522090e-cc28-4a36-ae7c-d4d7fc874292`; applied only migration `20260922174500_accountability_lazy_reconciliation.sql` because unrelated remote migration history is owned by other active work.

# 09/24/2026 - Onboarding and User Account Activity Report

- Repaired pre-hire onboarding transaction ambiguity and replaced the creation dialog with a guided, responsive four-step workflow that supports both new pre-hires and existing employees without duplicating identity records.
- Added account-readiness status to onboarding cases and a protected User Account & Sign-In Activity report with login, MFA, role, session, trusted-device, and security-exception filters plus audited Excel/PDF exports.
- Restricted the report baseline to Admin and Human Resources Manager through exact permissions enforced across navigation, routes, Worker endpoints, service functions, and database privileges.
- Applied exact migrations `20260924154218` and `20260924160323`; a production rollback transaction verified real employee, profile, case, task, readiness, and report behavior without retaining fixture data.
- Passed 305 files / 1,615 tests, the focused Stage 6 validator, 4/4 desktop/mobile layout checks, the 42/42 actual-component Time Clock matrix, production builds, health/readiness, signed-out authorization, and byte-identical live asset checks.
- Released source `118f04c` as Cloudflare Worker `7719f206-1c8b-40f0-8fed-de8363b309e3`; rollback checkpoint is `rollback/pre-onboarding-account-activity-20260924`.
- See `docs/changelogs/CHANGELOG_09-24-2026_ONBOARDING_AND_ACCOUNT_ACTIVITY_REPORT.md` for the complete workflow, security, verification, and release record.

# 09/24/2026 - Report PDF Layout and Rendering Repair

- Rebuilt the User Account & Sign-In Activity PDF with measured column fitting,
  clean two-line employee rows, separators below each row, repeated page
  headings, and page-numbered footers.
- Added a shared compatibility-safe report PDF layer and applied it to the
  account, short-notice attendance, and patrol PDF exporters.
- Reduced each report page to two stable font resources and disabled PDF object
  streams for reliable rendering across viewers.
- Passed 306 files / 1,617 tests, focused multi-page PDF rendering and font
  resource checks, and the 42/42 desktop/mobile Time Clock matrix.
- Released source `1df96ae` as Cloudflare Worker
  `e29f8937-d62f-40a9-9c54-b78aba44ed5d`; both production origins passed
  health, readiness, route, and exact-asset verification.
- See `docs/changelogs/CHANGELOG_09-24-2026_REPORT_PDF_LAYOUT_REPAIR.md`.

# 09/24/2026 - Existing Licensing Center Major Update

- Expanded the existing Licensing Center with employee self-service for new
  credentials, renewals, corrections, renewal-in-progress evidence, protected
  multi-file uploads, status history, correction guidance, and secure document
  access.
- Preserved the established management worklist and added a searchable review
  queue that promotes approved submissions into the canonical credential record
  with immutable prior-version history.
- Enforced ownership, Licensing permissions, recent MFA, service-role upload
  boundaries, forced RLS, protected storage, scan-before-access, audit, and
  permission-scoped notifications across the database and Worker.
- Applied migration `20260924213024`; rollback-only production verification
  passed and left no fixture rows.
- Removed raw null and negative expiration-day wording from the retained team
  worklist and replaced it with clear no-expiration and expired-day language.
- Passed 307 files / 1,623 tests, strict TypeScript, zero-warning app/Worker
  lint, production builds, and the 42/42 mandatory Time Clock matrix.
- Released source `45e11b4` as Cloudflare Worker
  `b7ceb004-13a4-4d2f-930e-a0a7decc3827`; both production origins passed
  health, readiness, exact-asset, and authenticated Licensing workspace checks.
- See
  `docs/changelogs/CHANGELOG_09-24-2026_EMPLOYEE_LICENSING_CENTER_MAJOR_UPDATE.md`.

# 09/28/2026 - Time Off Workspace Rebuild

- Rebuilt planned Time Off as a dedicated employee and management workspace,
  with separate Shift Requests and urgent Call-Offs tabs and compatibility for
  existing `/requests` links.
- Added guided employee submission, profile-zone dates, DST-aware partial-day
  previews, upcoming/history tracking, confirmed withdrawal, exact-record
  notification links, and safe user-facing failures.
- Added an effective-permission management queue with searchable decision
  history, independent-review enforcement, MFA decisions, affected-shift
  evidence, and superseded-schedule protection.
- Replaced divergent request-center implementations with one authoritative
  RPC, revoked direct authenticated time-off writes, serialized time-off and
  schedule mutations, and preserved all existing request, schedule, payroll,
  notification, and audit history.
- Added forward migration `20260928203430_rebuild_time_off_request_center.sql`
  plus authorization, interval, overnight, DST, race, notification, withdrawal,
  and preservation regressions.
- Full validation passed: 332 files / 1,751 tests, strict TypeScript,
  zero-warning lint, production builds, 6/6 focused responsive Time Off browser
  checks, 42/42 mandatory Time Clock checks, and a linked-production
  rollback-only migration/regression rehearsal.
- Applied production migration `20260928203430`, reran both rollback-only SQL
  regression suites, and verified Michael Hinz's real AAL2 management payload
  returns the live 2 pending Time Off and 3 pending Shift Request records.
- Released source `a876434` as Cloudflare Worker
  `2141e044-e45b-4ccb-90ea-0a8c64ddfd3e`; both production origins passed
  health/readiness, `/time-off`, authenticated workspace, and exact-asset
  verification.
- See
  `docs/changelogs/CHANGELOG_09-28-2026_TIME_OFF_WORKSPACE_REBUILD.md` for the
  complete security, verification, release, and rollback record.

# 09/30/2026 - Accountability Call-Off Idempotency Repair

- Repaired Accountability and call-off identity across republished schedule
  revisions so employee, manager, Time Operations, and legacy retries reuse one
  canonical occurrence and coverage handoff.
- Retained and linked historical duplicate rows instead of deleting evidence;
  preserved original notes, assignments, time events, payroll, and coverage
  decisions while filtering duplicates from every operational reader.
- Added the missing employee-to-Operations coverage handoff, automatic terminal
  alert cleanup, resumable/completed coverage UI states, and recoverable audited
  Dispatch email delivery.
- Applied hosted migration `20260930144337`; both the combined pre-release
  rollback rehearsal and the installed rollback-only SQL regression passed
  without retained fixtures.
- Passed the focused 7-file / 49-test regression, the full 339-file / 1,797-test
  quality gate and production builds, and the 42/42 mandatory desktop/mobile
  Time Clock matrix.
- Released source `681f585` as Cloudflare Worker
  `49d767db-7af0-4f64-bd04-9403525ed35e`; both production origins passed
  health, readiness, exact-asset, and authenticated live Accountability checks.
- Rollback source checkpoint:
  `rollback/pre-accountability-calloff-idempotency-repair-20260930`.
- See
  `docs/changelogs/CHANGELOG_09-30-2026_ACCOUNTABILITY_CALL_OFF_IDEMPOTENCY_REPAIR.md`
  for the complete repair, verification, limitations, and release record.

# 10/27/2026 - Announcement Banner Delivery Contract Repair

- Traced the missing global banner to a mixed-response contract mismatch: dedicated banners included lifecycle fields, while ordinary published announcements omitted `lifecycleStatus` and `canceledAt`, causing strict validation to reject the entire feed.
- Prepared forward migration `20261027131606_repair_announcement_banner_delivery_contract.sql` to normalize the ordinary-announcement mapper without changing any stored announcement, audience, expiration, acknowledgment, or delivery record.
- Added a plain-language global warning for an initial banner-feed failure while retaining usable cached banners during background-refetch failures.
- Added mixed-payload parser, rendered-shell, and rollback-only database regressions covering dedicated and ordinary announcement sources.
- Added a fingerprint-guarded, exact-ledger production activation preparer and included its regression in the release-tool gate.
- Local validation passed: 2,263 application tests, 183 release-tool tests, 42 Time Clock browser tests across desktop/mobile, production builds, static-asset validation, and the rollback-only production activation rehearsal.
- Pushed exact source `b47643b` and received a successful GitHub quality workflow for that SHA, including CodeQL and the exact-candidate gate.
- Applied only migration `20261027131606` through the guarded atomic release, verified its exact ledger/source/security metadata, and reran the rollback-only mixed-feed production regression with no retained fixtures.
- Verified in a fresh authenticated production session that the existing urgent `System Maintenance!!` notice renders in the global workspace alert strip without editing the announcement record.
- Released exact source `01dd28b` as Cloudflare Worker `51ceb2bb-f759-421c-bc53-1927d5cbe3b0`; the scheduled runtime advanced on that exact source and rollback was not needed.
- Independent production checks passed for health, readiness, zero scheduled-runtime failures, exact source, the SygShift root shell, and a fresh authenticated rendering of the existing urgent banner.
- See `docs/changelogs/CHANGELOG_2026-10-27_ANNOUNCEMENT_BANNER_DELIVERY_REPAIR.md` for the complete contract, safety, database, CI, release, verification, and limitation record.

# 10/29/2026 - Central Emergency-Access Bridge

- Replaced the independent SygShift **Disable login** / **Enable login** controls with a signed entry point to the centralized Sygilant Security Center and removed the unsupported claim that SygShift alone ends every session.
- Made browser, protected Worker, and shared-identity authorization fail closed on the centralized emergency-access contract, including live Auth-session verification.
- Added private forced-logout handling and returning-browser revalidation so open and previously offline clients honor central revocation.
- Added exact `/security` signed-navigation support plus focused source, browser, Worker, and shared-identity regression coverage.
- Final verification passed strict TypeScript, zero-warning lint, 389 application test files with one intentional skip, 2,286 tests with one intentional skip, 189 release-control tests, all 42 mandatory desktop/mobile Time Clock browser checks, and the production build/static-asset contract. Exact source `dd5b532df4f792dd60be98002909b84d42c11e66` aligned the browser fixture with `get_session_context_emergency` and its enforced emergency-access fields.
- Released exact source `dd5b532df4f792dd60be98002909b84d42c11e66` as Cloudflare Worker `40129fe3-84d2-4d5c-956f-3c9339711f39`, retaining Worker `02ee56ae-7692-4072-a4e2-fbf1c071a1da` at source `3cc2a31eb69b028e73d047e3b3af96b18f72f25d` as the application rollback floor. The governed release completed as released and promoted with no rollback, two reconciliation reads, 31 live probes, and three upstream probes; Wrangler did not provide a candidate Version URL.
- Live health and readiness returned HTTP 200 on the exact source. Readiness was true with scheduled-runtime mode closed, zero consecutive failures, and all required runtime, Supabase, and shared-identity checks true. The pre-promotion full-success watermark was `2026-10-30T03:31:06.414Z`; the post-promotion scheduled full success was `2026-10-30T03:31:57.399Z`.
- After compatible application paths were live, activated only `20261029233000_activate_emergency_access_control_plane`. The activation postflight passed, and the rollback-only canary returned `emergency_access_control_plane_passed_in_rollback` without retaining synthetic fixtures.
- Captured a 427-entry post-central-activation ownership baseline with repository-relative evidence paths, file SHA-256 `f44866d45a8bd06133f3a3951da87274b101f38c437b7ea4033ad9d83d399fe0`, and ledger SHA-256 `76529a52ac0d0fc4bdfda85ceb0eeb33c65009efa6776f4a70cbf4131d20bdb8`. All 426 precursor entries remain unchanged; the only addition is the eight-statement activation migration.
- No approved controlled production account was available for the simultaneous Sygilant, SygShift, SygSphere, and SygTasks multi-device zero-access exercise. Production release and activation are verified, but full controlled-account acceptance remains open and is not claimed complete.
- See `docs/changelogs/CHANGELOG_10-29-2026_CENTRAL_EMERGENCY_ACCESS_BRIDGE.md` for activation order, dependencies, verification, and rollback.
# 10/30/2026 - Login Session Recovery

- Preserved healthy native and shared-identity logins during central-service, context-contract, registry, and access-generation compatibility failures while keeping the SygShift workspace closed until verification succeeds.
- Limited destructive sign-out to explicit centralized suspension or revocation; the private forced-logout path and exact acknowledgement remain unchanged.
- Reconciled the repair with current main, including the canonical legacy-host entry correction.
- Focused validation passed on the exact release toolchain: 114 tests, TypeScript, zero-warning lint, and diff validation.
- Full release verification passed 390 test files with one intentional skip, 2,307 of 2,308 tests, 189 release-control tests, the production build, and all 42 mandatory desktop/mobile Time Clock checks. GitHub workflow `41055433836` passed the exact-candidate and CodeQL gates for source `b447d08e7cc6c46df005b05d3baa0ca2b45bcc8a`.
- Applied and verified the Sygilant-owned forward migration `20261030120000_emergency_access_login_admission_repair`; SygShift adds no duplicate database authority.
- Captured the read-only 428-entry ownership baseline after the repair. All 427 earlier applied entries and 559 earlier owning sources are unchanged; only `20261030120000` and its exact Sygilant source were added. The retained file SHA-256 is `9af4faef88dad05adfb67fe0aa4ecaa68d6cfb731340e6f244d0db5ffc682171`, and its ledger SHA-256 is `981f307c4057c83090e1def7b89c4612ba14ad46db101dd3137aaa8af7a97a2d`.
- Lifecycle-bootstrap deployed source `b447d08e7cc6c46df005b05d3baa0ca2b45bcc8a` as Worker `78484513-73c5-423c-ae19-9e84836ef589`, establishing reviewed routing/configuration continuity before the normal release.
- GitHub workflow `41060754638` passed the exact-candidate and CodeQL gates for tracked post-repair source `d0f5aee37bcc7d17ea6b42f0033a4fcfe244a542`. The fresh production database gate accepted the 428-entry post-repair baseline with zero drift.
- The normal rollback-safe release promoted exact source `d0f5aee37bcc7d17ea6b42f0033a4fcfe244a542` as Worker `7dcc3e05-ef0c-464e-a769-0ecd5ee4229e`; outcome was released, promotion was unambiguous, and rollback was not required. The scheduler advanced to `2026-10-30T13:22:54.011Z` on the exact source after 31 production probes and three upstream probes.
- Independent production checks returned HTTP 200 for root, login, health, and readiness. Readiness reported all 11 checks true, zero failures, and exact source `d0f5aee37bcc7d17ea6b42f0033a4fcfe244a542`.
- No controlled release-canary credentials were configured, so the approved boundary-only probe was used. Authenticated login confirmation remains a separate user-assisted check and is not claimed complete.
- See `docs/changelogs/CHANGELOG_10-30-2026_LOGIN_SESSION_RECOVERY.md`.

# 10/30/2026 - Secure-Access Browser Recovery Race Repair

- Traced the live recovery wall beyond healthy Worker and database responses: shared-session verification completed in 2 ms, emergency platform registration completed in 99 ms, and the browser then discarded the verified result.
- Debounced focus/online/visibility revalidation, removed a redundant Supabase session lookup, split independent recovery timers, and made manual retry invalidate older requests and timers before rechecking.
- Prevented the page's separate `BroadcastChannel` subscriber from aborting and rebroadcasting its own shared-session update.
- Kept an already verified workspace mounted during pending background checks while preserving fail-closed behavior for completed failures and explicit revocation.
- Focused browser/session validation passed 4 files and 51 tests, including completed transient and terminal Auth-session failures after a mounted workspace. Full `pnpm check` passed 390 application files with 2,311 of 2,312 tests, 189 release-control tests, strict TypeScript, zero-warning lint, production build, and static-asset validation. All 42 mandatory desktop/mobile Time Clock checks also passed, followed by a fresh production build.
- No database migration or production record change is required.
- See `docs/changelogs/CHANGELOG_10-30-2026_SECURE_ACCESS_BROWSER_RECOVERY_RACE_REPAIR.md`.

# 11/12/2026 - Operational email recipient and delivery integrity

- Replace address-only operational delivery with exact job/employee proof and
  delivery-time eligibility, canonical address and existing preference checks.
- Retain published audience evidence and first-dispatch dynamic identities;
  append recipient claims/outcomes so partial sends and uncertain provider
  responses cannot trigger blind repeat delivery.
- Leave recovery, security, onboarding, manual passwords, timekeeping records,
  schedules, payroll, reports and original notification history unchanged.
- Focused Worker/adapter and native PostgreSQL checks passed. Complete release
  status and limitations are recorded in
  `docs/changelogs/CHANGELOG_2026-11-12_OPERATIONAL_EMAIL_RECIPIENTS.md`.
