# 2026-12-22 — Schedule publication, clock-in help and operational notices

- TKT-000040: ignore invalid or obsolete prepared vacancy announcements when publishing. Preserve valid openings, audit rows, null-expiry semantics and the original transaction. Keep draft visibility on the scheduling side, not in the staff schedule or home view.
- Align clock-in assistance on narrow and wide screens. No changes to punches, pay calculations or employee shifts.
- Use verified ticket context, scoped short excerpts and direct links; keep sensitive queues and fallback addresses generic. Provide operational context, timestamps, next steps and matching text/HTML. Never requeue historical notices.
- Inventory: independently compared the previous 554 entries and all five new database changes against their sources in both repositories; carried forward existing exceptions unchanged. TKT-000039 onboarding UI and service live in Sygilant.
- Release coverage: isolated PostgreSQL regression for the publish failure, published-only reads and email audience/context, worker and rendering tests, guard browser and production verification gates. Local PostgREST exercise returned 200 against disposable data. No production schedule published by this release.
- Rollback point: pre-change source 2657f5f0dbf440265124b0a2f66cd665ad8b0143 / Worker 93211f42-8aa6-40fc-8974-04fc74ab1fe0. Keep the additive database inventory; use a reviewed forward correction for SQL if necessary. Never replay old mail or schedules.
- Final mail rendering also suppresses physical access codes, keypad combinations and short numeric credentials; cover subject and reply paths in the release suite.
