# SygShift | Clock eligibility and draft-only coverage | December 22, 2026

## Changes
- Home and Timekeeping derive choices from server time and assigned or confirmed shifts. A future assignment is context, not a punch target. Show the next opening with date, time and zone and a link to Report Missing Shift in Sygilant.
- Preserve open punches, breaks, explicit continuation, overlap selection, server early warnings and refusals across background reads. No automatic clock-ins.
- Scheduling shows authorized users a read-only comparison of current and next-day draft assignments against published coverage. No automatic publishing.
- Reconciled the shared inventory with Sygilant 20261222165101, a read-only invoker lookup with explicit management and app permissions. No changes to stored schedules, time events or payroll.

## Checks and release
- Targeted timekeeping and scheduler tests, type and lint checks passed. Required clock release suite passed 58 desktop/mobile cases on loopback including Test McTester; schedule cases run in required unit suite. No hosted test punches or Dispatch messages.
- Database rollback rehearsal, activation and inventory readback completed. Production release remains gated by committed inventory, clean main verification, hosted CI and guarded Worker deployment including a fresh production build. Check anonymous boundaries separately from authenticated use.
- Prior Worker d0f4dd63-9d88-4add-ba80-58bec3dd26cb (source before this candidate: 0b72738). If verification fails, use guarded rollback to prior Worker; keep the additive lookup and migration history. Never reverse punches or publish a schedule to test.
