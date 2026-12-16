# 12/16/2026 — SygShift Action Center and My Learning

Employees need one place to complete each training assignment. The old Action Center ignored renewal dates and course delivery flags. That left an ordinary review button on work that requires a specific learning cycle or an interactive course.

## Changes

- In `src/data/actionCenter.ts`, retain and validate the optional cycle date and interactive flag. Keep a calendar day in MM/DD/YYYY even west of UTC. Training compliance CSV adds a final Cycle start column only when there is a dated assignment.
- In `src/pages/ActionCenterPage.tsx`, open dated renewals and interactive assignments in Sygilant My Learning in a separate protected tab. The fixed link carries no assignment, account, or session details. Returning to SygShift refreshes these assignments. History displays the server-supplied cycle label in the list and details. Legacy undated, non-interactive reviews still use the existing SygShift material, view and completion workflow.
- The protected course card offers no local view mutation, material shortcut or self-attestation. Database enforcement and the new assignment fields belong to the coordinated learning migrations. The UI can ship against the earlier response shape, but is not a substitute for those controls.
- `src/index.css` keeps long course titles and actions inside training cards on narrow screens. No global navigation, login, scheduling, timekeeping, payroll, employee records, reporting permissions or Worker lifecycle changes.

## Verification

- Added regressions in `src/data/actionCenter.test.ts` and `src/pages/ActionCenterLearning.test.tsx`. The earlier code dropped the cycle and flag and had no protected handoff. All 23 focused checks passed, covering malformed responses, mixed and legacy exports, protected assignment routing, no view or completion mutation, refresh on return, and legacy completion.
- Isolated Chrome rendered the Action Center with synthetic responses and external requests blocked. Tested light and dark at 320, 390, 1280 and 1600 px. A narrow-screen overflow found in the first pass was corrected. All eight cases passed with the fixed links, no write on card clicks, refreshed state, readable cycle in History and its details dialog, and no training-card violations in the automated WCAG 2.0/2.1 A/AA checks. This does not establish live sign-in or course completion.
- Pinned Node 24.19.0 and pnpm 11.25.0, frozen dependencies; production dependency audit returned no known vulnerabilities. The local quality checks passed: TypeScript, lint, 2,732 application tests (one optional HR corpus test skipped), isolated native database checks and release tooling. Four conditional release tests were skipped in the default environment; rerunning their two suites with both source roots passed all nine tests.
- `pnpm release:verify` passed, including the complete `pnpm check`, 42/42 desktop and mobile Chromium time-clock regressions, a fresh production build after the browser tests, and the static asset contract. The build reported a non-blocking chunk-size warning. No live punches were created.

## Inventory and rollout

- The reviewed [520-entry migration inventory](../reliability/migration-ownership-2026-12-16-action-center-learning-v2.json) covers the shared database before the learning rollout. All 518 prior ledger statement-array fingerprints and 650 normalized source hashes match the previous review. The only additions are the Sygilant draft-resolution and Operations Manager migrations (20261215223000 and 20261215232638). Their 28 and 12 ordered statements matched the owning source arrays byte for byte after the standard migration renderer's normalization. Prior historical reconciliation exceptions remain; this evidence does not authorize replay.
- Local UI candidate based on `67eaaaf`. No SygShift database migration, production write, push or deployment at this checkpoint. Exact source verification, the guarded Worker release, the matching Sygilant learning migrations and live checks are separate release steps. If the ledger changes first, review a fresh baseline rather than replaying history. Use the verified prior Worker for a guarded rollback and keep server-side authorization in place.
