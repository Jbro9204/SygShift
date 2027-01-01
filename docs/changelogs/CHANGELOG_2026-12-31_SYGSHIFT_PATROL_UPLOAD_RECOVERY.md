# SygShift | Patrol evidence, draft recovery and Guard navigation | 12/31/2026

## Changes

- Fixed the Worker fetch option that prevented uploaded checkpoint photos and video from being verified. Check stored media metadata, length and file headers without following redirects. An untrusted redirect cannot complete an evidence record or receive private credentials.
- Background Web Push uses the supported manual redirect policy. Redirects enter the existing bounded retry path instead of being delivered to another address. No subscriptions, staff notices or live push tests were created for this release.
- The Guard menu opens End of Shift in Sygilant using the existing protected dashboard handoff. No extra role, destination, schedule or credential is granted.
- Both patrol editors retry recoverable draft and media interruptions up to five times while the dialog stays open. Existing request IDs and saved upload receipts are reused. Edits and access changes cancel retries. A timer cannot sign or submit a report.
- Integrated the field changes on top of the current patrol and Week grid releases, retaining consecutive-hit filing and the authorized full-week publisher path.
- The companion Sygilant Week grid can add fully staffed test-only shifts at configured training sites while other employees are working. Unrelated coverage links no longer prevent review. Changed or blocked reviews require a fresh decision. No automatic staff notices. This does not change SygShift's scheduler controls.

## Verification and release status

- Applied Sygilant 20270101033305 and 20270101033813 in one quiet-window transaction after two identical rollback-only rehearsals. Verified the new 695-entry ledger, function catalog and schema shape against the rehearsal and retained the previous 693 ledger entries. The installation wrote no application data.
- The isolated database covered a shared two-guard shift plus a separate third guard beside existing work; conflicting requests, live staff reports, mixed assignments, stale proofs and acknowledgments; a retry for the same guards; and notification rollback. Three consecutive clean rounds passed with all 16 scheduling migrations and six concurrent editors.
- The SygShift local release check passed with 3,791 unit tests, 92 scheduler browser cases, 132 Guard and time-clock browser cases, database regressions and a production build. The optional HR corpus test had no source archive. All 12 extra Guard runs and 276 repeated Worker storage and redirect cases passed. Storage checks run under workerd against isolated substitutes, not staff storage. The mandatory checks include the new Worker verification and both apps' Guard and publishing regressions.
- Sygilant companion: 424d2cfc4d0d2774ba59c5a8a41c169404f817b5. The local clean release check passed. The release procedures still require exact-commit verification, the hosted jobs, database ownership gate and live deployment receipts. The deployment receipts, not this entry, establish what is live.
- Physical iPhone/Android follow-up: new and existing photos, short video, interrupted uploads, four visits, mixed photo PDF, End of Shift, and approved test shifts only. No live schedule saves, punches, payroll actions or staff sends were used for acceptance.
