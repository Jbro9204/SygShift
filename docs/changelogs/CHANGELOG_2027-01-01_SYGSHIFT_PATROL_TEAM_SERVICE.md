# SygShift | Patrol evidence, shared service and review | 01/01/2027

## Guard workflow

- Preserve the verified patrol workspace through a transient network failure, bounded by the prior verified identity, the session expiry and a 15-minute maximum. Never extend the deadline by retrying. Denial, expiry or account change still closes protected access.
- Offer camera and library selection, stage authorized transfers on selection, retry transient failures, and reconcile the stored receipt. Files stay in memory, not local persistent storage. A tab close, OS eviction or sign-out can require reselecting a file.
- Group evidence by visit, order scheduled hits across a stop, and allow a guard to add evidence to their own filed visit until its PAT submission. Verified additions invalidate the prior signature and a stale evidence list cannot be signed again. No change to a sealed report.
- Use the same published shift, service date, route version, active employee assignments, property, visit targets and windows to establish shared coverage. Keep separate officer records and signatures under one PAT family. Only a matching eligible visit can count. Competing eligible visits require one independent Operations Manager decision, without deleting either signature. Distinguish teammate coverage and held credit in review.
- Show short notes and advisory timing in supervisor review without introducing a new reason to withhold service. Keep original duty, required proof, spacing, location and service restrictions.

## Operations and reports

- Search submitted PATs and supplements; show training separately, counts by officer, site-zone dates, readable names, PAT references, and protected internal PDF previews. Client output must not include private timing or protected thumbnails.
- List unresolved connections independently of unrelated links; paginate review, keep prior work read-only and offer additional routes to authorized staff. No change to an existing shift, punch or payroll record.
- Companion Sygilant candidate: 6045edb62a00986f3d46ac7948a7565171c94f76. The shared release is seven ordered migrations against the 695-entry baseline. Guarded changes also cover Week grid test scheduling, patrol report review, assisted End of Shift status, search and protected storage.

- Preserve one credit decision across later schedule review and staffing changes. Historical and current activity reports count the same service once; recording that history does not grant evidence or signature access.

## Verification and release boundary

- Native isolated PostgreSQL covers ownership, independent signatures, retries, the PAT cutoff, proof selection, credit conflicts, published-route scope and rollback. Desktop and mobile emulation exercise clock, guard, route and reporting workflows. Both projects' release checks require the regression cases.
- Two matching rollback-only rehearsals of the final reviewed batch projected 702 ledger entries and restored the exact 695-entry starting state. No business-row writes were observed. Production installation, hosted verification and promotion are separate checks; the release receipts establish the live versions.
- No real staff notifications, production schedule saves, punches or payroll actions were used for testing. No history rewrite or deletion of prior test records.
- Physical iPhone and Android follow-up: Site T test guards, consecutive and shared visits, photo and video, HEIC, interrupted transfers and screen lock, review and signature reset, supplements, End of Shift and test-only schedules.
