# SygShift | 12/29/2026 | Elliot #107

The Site/Post list represents locations, not unique assignments. Use published shift IDs in the workday view so a completed visit does not conceal a second shift at the same post. Check both dates, display the employee zone and site preview, and require explicit confirmation of the actual work and reason. Enter a pair only for uninterrupted work. An assignment is not proof of attendance.

Use the existing audited, version-checked shift editor. No new production SQL, schedule, payroll export or permission. Keep the initial recorded out, reject true overlap, block stale and locked edits and refresh after a write. Check the recorded result before any further action if confirmation is lost.

Mandatory coverage: TimePage.assignments.test.tsx plus the isolated PostgreSQL timecard regression. Synthetic scenario: 18:00-22:00 and 22:00-06:00 on distinct assignments, no unpaid break, 12 hours by start date. Check no duplicate write, no notices and no changes to neighboring assignments. Verify in both apps on isolated fixtures; do not make live test punches. Release and field acceptance are tracked separately.
