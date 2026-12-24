# SygShift | Time Tools navigation | 12/24/2026

## Change
- Payroll → Time Tools now opens Team Attendance for staff who can access Team (time.view or time.manage). The selected From and Through dates travel with the link. Expand the employee in Team to find Open Employee Time when time.manage is present. View-only staff can inspect attendance without making changes.
- Saved /time/tools links use the same destination rule, retain the query and fragment, and replace the redirect in browser history. Self-service employees keep My Time. Export or exception permissions alone do not grant Team access. No employee-specific rules.
- No access grants, clock or timecard mutations, schedule publication, payroll calculation changes, or database migrations.

## Verification and release
- Isolated McTester: 18 desktop and mobile Payroll Review cases passed, including the manager and viewer links and retained dates. 62 focused application checks passed, including the legacy route, Guard boundaries, unauthorized routes, time zones, and early clock-in. Typecheck and lint passed.
- Based on f6dc5e6, prior Worker 13f4fa0c-6e9d-4ce8-acab-8efe5c48a07d. The exact-source gate, hosted push checks, standard deployment with fresh baseline and read-only acceptance are required. Record the live outcome and any limitations in the dated Desktop release receipt. Roll back to the prior Worker if release checks fail.
