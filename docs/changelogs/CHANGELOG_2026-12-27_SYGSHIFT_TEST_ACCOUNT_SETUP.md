# SygShift | December 27, 2026 | One-step Test Account setup

## User administration

Choose Add Test Account, review the suggested username and select employment type, time zone and roles. Set and confirm the sign-in password in the same form. Only an active, verified System Administrator with user management permission can create a test identity. Role management permission is required to assign non-Guard and additional access. Test accounts cannot become System Administrators. The account uses the same username, password and normal verification requirements in both applications.

Setup does not ask for a contact email or send a message. The sign-in provider uses an internal, non-deliverable identifier. After an interrupted request use Resume setup with the original password. Check the directory before resubmitting after a reload. An incomplete login can be resumed by the original administrator with the same username and profile; setup never resets an existing login.

## Safeguards and release

- Register payroll exclusion before the login can become active. Use the normal employee and role workflows. Require matching server-owned identity details before activation. Keep the audit trail separate from the password.
- The directory identifies test accounts and omits setup email actions. Use only designated test records: job permissions still perform real operations.
- The required release suite includes server and form checks, isolated database cycles with payroll preview and export controls, and browser coverage. Synthetic data only; no live test account or official payroll activity is required.
- Invite-only delegates see the same Test account label without gaining account setup. The original directory omits removed staff and preserves its access rules. Onboarding and emailed login actions remain available for eligible staff only.
- Release candidate. Requires enrollment, Policy Center scope and the directory label migrations (20261227210213, 20261227210231, 20261227222702). The training-directory manifest describes the expected 626-entry state, not proof of deployment. Production verification and real sign-in are separate steps.
