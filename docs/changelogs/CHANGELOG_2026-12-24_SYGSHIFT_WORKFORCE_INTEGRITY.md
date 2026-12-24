# SygShift | Workforce integrity | 12/24/2026

## Scope
- Show the impact of publishing a selected employee or a full week, reconfirm changed previews, and preserve acknowledgments when assignment details do not change. Replace per-row schedule copying with scoped bulk operations. Existing drafts, published shifts and prior acknowledgments are not rewritten at installation.
- Require an explicit time-off type; retain the selected dates, treatment and filters. Stop outdated eligibility responses and repeated submissions. Validate announcement expiration before progressing.
- Separate registered training employees from operational payroll calculations and exports. Provide a read-only preview in Payroll > Export & History. Only the confirmed synthetic employee is enrolled. Existing punches and locked batches remain unchanged.
- Scope active headcounts, distinguish renewals in progress from submissions, keep ticket search mounted, wait for a selection before opening a ticket, and show response targets to authorized staff.
- Restore a retry path after dismissed verification and invalidate local workspaces on a same-browser sign-out. No authority is granted by a browser message.

## Verification and release
- Isolated PostgreSQL 17 tests covered two payroll identities with matching names, 1,000 fixture rows, blocked test export, payroll locks, support deadlines, and a 252-assignment schedule with 27 acknowledgment records. Scheduler desktop/mobile: 50 checks passed. Time off, support, operations and related UI: 174 focused checks passed.
- New regressions run through the existing mandatory release suite. This document records the candidate, not evidence of live acceptance. Check exact-revision quality, the three reviewed workforce migrations and the live Worker readiness receipt before sign-off. No production schedule publication, punching, or payroll locking is part of verification.
- Recovery point: 8f3d3f8. Retain history and correct database changes forward. Do not run the full migration directory.
- The first complete browser pass stopped on the 360px dark Guard Home startup check (91/92). Six exact repetitions succeeded without reproducing it. Prepare both clock and Guard entry modules, disable development live reload during the gate, and check the rendered Guard page before inspecting the action. Missing-shift visibility, layout checks and zero retries remain required. Record startup errors when a module fails.
