# SygShift | Request recovery and repeated times | 12/24/2026

## Outcome and cause
My Time could show an empty correction queue if just one of the two lookups failed. Also, a clock time that looks equal or earlier can be later on a daylight-saving transition. Treating these as ordinary wall times can imply an overnight shift.

## Changes
- Show loading or unavailable when a complete count is unknown. Preserve known requests and retry the failed lookup. Do not show an all-clear when either request source fails.
- Choose which occurrence was worked. Show both employee and site previews, elapsed minutes, unpaid break and worked minutes. Require explicit overnight confirmation and reset it when the selected time, day, break, site or occurrence changes.
- Extend the mandatory synthetic employee-only publication check with the 6:00–8:45 PM Mountain shift and its six punch times, 9:00 PM revision, 252 staffed assignments and single acknowledgment. Keep the separate twenty-minute preview check.
- Verify in isolated PostgreSQL that the approved first and second 1:30 AM instants stay exactly one hour apart, even after an employee time-zone change.

## Verification and data
56 focused UI and conversion tests passed. Native publication rehearsal passed 488 checks and the timecard approval suite passed. No changes to applied migrations, payroll rules, site settings, actual shifts or actual punches. Release checks and independent signed-in acceptance remain separate.
