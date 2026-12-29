# 12/29/2026 — Elliot reporting and patrol release candidate

## What changed

Guards could see a signal error before a valid photo began uploading because authorization and file-type checks disagreed. Retries now preserve the original observation and distinguish stored evidence from a completed visit. Report exports check the current filters and access before download. Patrol route codes are generated automatically, urgent banners have end times, and old HR links lead to permission-checked Sygilant pages.

Key files: `src/data/patrol.ts`, `src/patrol/checkpointPolicy.ts`, `src/patrol/routeCode.ts`, `src/reports/reportCriteria.ts`, `src/data/announcements.ts`, `src/app/RouteElements.tsx` and `tools/review-elliot-manifest.mjs`.

## Database and verification

- SygShift owns checkpoint evidence recovery (`20261228193000`), route codes (`20261228200723`), checkpoint validation (`20261228201028`) and banner windows (`20261228201627`). Sygilant owns the other 12 changes covering report access, shared patrols, evidence, management review, visit credit and urgent incidents.
- The rollback-only rehearsal covered all 16 sources and 198 statements. It exited 0 with no reported problems and identical before/after checks. This verifies the rehearsal, not deployment.
- Production ledger: 628 → 644 verified. Each migration matched its isolated rollback projection and its new reviewed inventory. All 16 database gates passed; the final gate checked 201 functions. Transaction checks required one ledger insert and zero application-table writes.
- Local pre-push preparation: 3,467 unit tests, 90 scheduler and 122 clock browser checks passed on fixtures. The optional archived HR fixture was unavailable. All nine paired renderer tests passed with the second source tree. No GitHub push, Cloudflare deployment or live acceptance is certified by this entry. Verify the exact main push, Worker version, production bundle, health, readiness and signed-in workspace separately.

## After deployment

Brittany's team will check all report types, phone capture and reconnect, shared patrols, review permissions and cross-app handoffs. Use Guard Test Accounts and synthetic records only. Keep scheduling on hold. Do not change real punches or payroll, contact staff or publish to clients.
