# SygShift | December 27, 2026 | Timed Test Account access

**Release candidate. Not deployed.** Requires both shared migrations (20261228014015 and 20261228014100). The new inventory describes an expected 628 entries; the read-only preflight found the prior 626. No employee conversion or payroll, punch, schedule or notification writes are part of the installation.

## User Accounts

System Administrators use their verified session to create a Test Account without email or an extra verification prompt. Access begins at successful login setup and lasts 12 hours by default. Set 1–168 hours at creation, activate a closed account, extend a running window, or close one or all accounts. Activating and extending existing accounts requires role management. Existing Test Accounts start closed on rollout. Test classification and payroll exclusion persist independently of access. Use designated test records only; role actions can affect real data.

The server owns the clock and serializes access changes. An expired or closed login cannot be revived by refreshing its token. Reopening requires a new sign-in. The session header shows the deadline. Account changes are audited without writing credentials. A suspended or otherwise blocked account cannot be reopened here.

## Verification and limits

The existing mandatory release suites now include window lifecycle and denial tests, browser coverage and isolated database checks. The combined local rehearsal exercised the five primary role types and five additional role combinations. Password-only login does not assert a second factor. Permissions marked as requiring MFA, protected operations and privileged cross-app launches retain their separate checks. Full privileged acceptance is not established. The shared production rehearsal passed and rolled back; 626 ledger entries remained unchanged. An isolated 200-session comparison using actual role definitions found a password-only permission gap in nine of the ten combinations. Only Guard received its entire baseline grant set. This is a release hold, not approval for promotion.
