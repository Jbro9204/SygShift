# 01/01/2027 — Current published call-off assignments

## Change

- Requests → Call-offs → Assigned shift now reads only the signed-in employee’s assigned or confirmed shifts on published schedules. Canceled assignments, canceled shifts and ended shifts are excluded. A shift in progress remains selectable until its end.
- The forward migration patches only the reviewed upcoming-assignment selection inside the existing Request Center reader. The later wrappers, manager scope, access rules, prior requests and underlying schedule revisions are preserved.
- No real schedule, punch, payroll, employee or delivery records were modified. No real call-off or notification was sent.

## Verification and release

- Added a required PostgreSQL regression to the release history checks. Synthetic revision history reproduces 92 choices, verifies four distinct current choices across repeated reads, and tests the selected published ID through the resolver. Added a Requests-page selection and confirmation test.
- Passed the local SygShift release gate, including scheduling and desktop/mobile Time Clock workflows. Two matching rollback-only rehearsals preceded activation of 20270101234655. Verified the exact catalog, complete 704-entry ledger and source inventory afterward.
- The call-off correction runs in the database. The matching Worker release still requires this commit’s clean hook, hosted quality, protected production deployment and live checks. No patrol rollout is part of this change.
- Phone acceptance: in Requests → Call-offs compare the list with current published assignments. Use an isolated test account. Do not submit an actual staff call-off. For rollback, preserve history and prepare a reviewed forward change from the recorded prior reader definition; never replay historical migrations.
