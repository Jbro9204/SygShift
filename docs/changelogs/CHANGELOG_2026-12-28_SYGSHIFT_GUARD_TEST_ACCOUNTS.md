# SygShift | December 28, 2026 | Guard-only Test Accounts

**Release candidate; not deployed.** This replaces the broader role proposal in the December 27 timed-access notes. The earlier rehearsal covered different SQL. The two revised migrations require a new rollback-only rehearsal and approval before activation.

## User Accounts

A verified System Administrator can add a Guard Test Account in one step. Enter the name, username, password, time zone, employment type and access period. There is no role picker, email address, invitation or second setup screen. The default is 12 hours; choose 1–168 whole hours. Manage test access lets an authorized administrator activate, extend or deactivate access. Existing Test Accounts start closed on installation. Reopening a window requires a new login.

The Guard signs in with a username and password under the ordinary Guard policy. A timed session never acts as proof of MFA. Added roles, a different primary role and individual permission grants are not supported. Historical non-Guard and mixed-role accounts remain registered for audit and payroll exclusion; they cannot be reopened. Regular employees retain their existing role and verification requirements.

The shared identity check reevaluates eligibility when resolving an employee and at application handoff. The Worker rejects non-Guard setup requests before contacting the login provider. The original setup endpoint and pending setup completion enforce the same restriction.

## Checks and release status

Required checks cover account creation, authorization, blocked roles, expiration, and desktop and mobile access. Disposable database testing included 128 new Guards, 26 expected Guard permissions, closed and mixed-role legacy records, expired and reopened sessions, and exclusion from payroll. The shared session check ran against both pending sources. Production sign-in and deployment are not claimed.

Only the two pending versions 20261228014015 and 20261228014100 changed. The read-only baseline retained 626 historical migrations. No employee reclassification or operational data changes are part of this installation. Use designated test records only.
