# SygShift | HR Manager scheduling and time off | 12/23/2026

## Workflow

Scheduler → Employee schedule → choose the employee → Manage time off. Works without a shift. Shows approved requests intersecting the selected Denver week, including requests spanning a week boundary. Confirm only the intended request: cancellation covers its entire displayed date range. Eligible unpaid leave already in progress can end now; the used portion remains in history. The reason is mandatory. Continue in the same schedule to review coverage, save specific changes to the draft and deliberately publish the selected employee's week, if appropriate. Never displace an existing guard automatically.

Find coverage, Week review, Add, Edit and Assign show the same action for blocking approved time off. Selection uses exact employee, request and overlapping service windows, including overnight and multi-day work. Current eligibility is read again before submission. Existing MFA, self-review exclusion, HR and payroll restrictions and auditing still apply. No automatic replay on reconnect.

## Scope and checks

- SchedulePage, SchedulerRoster, schedule/leaveReview and SchedulerTimeOffDialog use the existing authorized request reader and writers. No new privileged endpoint. The protected Human Resources Manager role gains schedule.manage and schedule.publish only. No override, deletion, payroll, individual permission or regular HR role changes.
- Applied 20261223164055_hr_manager_schedule_access atomically and checked the role and audit entry. 571 ledger entries verified against owning sources. No schedules published, time off canceled or real employee shifts changed by this release.
- Disposable PostgreSQL tested role projections, MFA, personal denies, disabled and separated employees, and repeat application. Focused component and roster tests passed (23); ten controlled desktop/mobile Chromium checks passed, including two requests on one employee, existing coverage, early return, stale payroll lock, access denial and separate test-only publication. Included in the normal Scheduler and application gates.
- At packaging, the exact-main candidate, hosted checks, production deployment and acceptance are release gates. Record final status in the Desktop release receipt. Isolated tests are not a live leave change.
- Rollback: Worker 0bb0b7a1-56c1-47ad-a8f6-28bfc84b93c0 (source 0d97d4f27f1c856cfc245bdb5bf7142de4b2f5d6). The previous UI is compatible. To revert role access, review the migration audit delta and later edits before a targeted forward change. Preserve audit and all leave/schedule history.
