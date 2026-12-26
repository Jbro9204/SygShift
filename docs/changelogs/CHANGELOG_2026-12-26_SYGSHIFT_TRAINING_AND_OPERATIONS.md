# SygShift · December 26, 2026 · Training and operations

## Timekeeping

- Keep training requests in authorized training review. Stop inbox, email, push and operational alerts at the source and on reopens or delivery retries. Preserve the request, audit trail and prior notifications. Use enrollment rather than a person's name.
- Use the effective punch status for pending counts. Show “Voided” before pending status and do not offer another correction on an already pending or voided personal event. No changes to time entries, pay calculations, exports or scheduled shifts.
- Keep date-only labels, period navigation and attendance filters on their original calendar days when a device is abroad. Count days across daylight-saving changes without dividing elapsed hours by 24. Required phone and desktop checks cover the New Year's overnight confirmation on a device at UTC+05:45.

## Navigation and review

- Send the Fire Watch shortcut to the exact Sygilant register through the existing permission-checked handoff. Offer a fixed sign-in option when handoff is unavailable.
- Label an unpublished draft as a working draft instead of showing an internal revision as a publication number. Preserve version checks and publication history.
- Show employee-zone abbreviations in Action Center. Move the old work email pilot receipt into History; do not send email on navigation.

## Verification and rollout

The mandatory release suite includes the new database and interface regressions. An isolated McTester run covered 128 requests, decisions and reopens with no training inbox, push or email delivery. A matched non-training control reached 11 simulated reviewers. Isolated clock, correction, payroll protection, alert lifecycle, handoff and permission tests passed.

The shared database plan adds six versions to the 617-version baseline, including 20261226180000 and 20261226180100 here. No historical migration is replaced. Apply only the reviewed batch after rehearsal; the receiving Sygilant version must support the new route before enabling the sending shortcut. This entry describes the candidate, not production acceptance. Verify exact hosted revisions and the signed-in, training-only workflows separately.
