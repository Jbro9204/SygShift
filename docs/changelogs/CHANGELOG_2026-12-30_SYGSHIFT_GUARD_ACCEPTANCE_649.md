# SygShift | 12/30/2026 | Guard acceptance follow-up

## What changed

- Shared sign-in resolves its own service-only identity target. A verified, completed Guard test account can use the shared sign-in window without becoming eligible for account email. Missing, stale and disallowed targets fail closed.
- Only authorized managers can unlink the exact unused future patrol assignment. A reason is required. Completed work, evidence and reports cannot be unlinked. A publication can retain a patrol on one verified matching occurrence, but cannot guess between alternatives. No working draft is rebased.
- Training views and shift requests accept only the designated STET and TQTP2 site codes. Client names do not confer access. Schedule labels, Home and Events use the training restrictions.
- Guards see a clock-in explanation for Fire Watch, immediate HEIC guidance and bounded MP4 duration recovery. A verified open checkpoint can survive a brief interruption. No forced page refresh or new persistent personal drafts were introduced.

## Verification

Local tests cover shared identity, training-only opportunities, active patrol ownership, checkpoint evidence, Fire Watch, reconnect and invitation boundaries. The mandatory disposable PostgreSQL 17 test (`node tools/guard-acceptance-649-postgres-regression.mjs`) covers unlink denial and replay, unique and ambiguous occurrences, training reads and requests, and the onboarding document boundary. The transaction rolls back. No production connections or employee notifications.

The required patrol lifecycle test now distinguishes a same-day time change from a change across Denver midnight. It verifies that a route with no next-day requirement cannot be linked, that the original work is preserved and that no receipt is issued. This fixes a wall-clock-dependent fixture; it changes no scheduling rules.

## Release status and limits

The incoming label 649 describes the earlier source, not the current ledger. The 12/30 read-only ownership snapshot records 654 migrations, including ticket follow-through, duplicate communication protection, patrol cycles, patrol handoff notes and licensing write receipts. Seven Sygilant migrations and SygShift 20261230143000 passed the rollback-only rehearsal and the installation readback at 662. No historical data repair, real punch, payroll entry or staff notification was part of that installation. Application deployment requires independent confirmation for each revision.

SygShift remains the scheduling authority. Existing ambiguous or historical links are not rewritten. Shared identity and self-service checks depend on the matching Sygilant contracts. Verify the exact eight changes separately before release; do not bulk-push either repository.
