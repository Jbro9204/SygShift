# SygShift | December 27, 2026 | Personal history and cleanup

## Guard and scheduling workflows

- My Time gives guards the same plain-language flags as reviewers. Missing-time requests outside the selected period stay visible under a separate history heading. The counts and list use the same employee work date, including overnight requests.
- The destination week controls the board and revision as soon as navigation starts. Reject a mismatched planning response. The personal schedule uses server time for the next assignment and no longer substitutes a past shift when nothing is upcoming.
- Home and the urgent banner respect the visibility window on each announcement, including older informational cards. The archive, receipts and underlying notices are unchanged.

## Expired file reservations

- Check the private SygSphere bucket, conversation folder and exact upload ID before cleanup. Record confirmed absence separately from deletion, leave failures eligible for retry, and reconcile the database receipt count. Keep the existing late-upload rechecks and scheduled limits.
- No schema changes, data backfill, user notices or changes to punch, pay or schedule writes. Only the existing expired-upload job is affected; controls for active, uploaded and retained files are unchanged.

## Verification and handoff

- Mandatory tests cover the 22-punch McTester case, mobile period navigation with corrected and split shifts, late and stale week responses, notice expiry, six missing reservations, a late upload, partial failures, invalid storage responses and a full cleanup batch. The focused checks passed in isolation.
- A trusted clock in the Guard browser fixture exposed an unimplemented schedule subscription. The isolated transport now exercises week changes without connecting to realtime. All four light/dark desktop and mobile schedule checks passed with the extra week and empty-range assertions.
- This entry documents the candidate. The full gate, hosted checks, production promotion and authenticated acceptance are tracked separately. Verify the next scheduled cleanup by aggregate counts only. If needed, restore the prior application through the normal tested release path; do not replay old migrations or manually delete files.
