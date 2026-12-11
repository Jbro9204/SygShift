# 12/11/2026 — Temporary operational work-email delivery

- Added an initially disabled, bounded work-email window for new SygShift announcements, schedule notices, supervisor call-off alerts, and automatic clock-out notices when the employee has no eligible personal address. The existing audience, employee access, contact ownership, preferences, and per-recipient delivery checks still apply.
- A new, authenticated call-off can notify the fixed Dispatch mailbox within the window. The email does not contain the employee's note. New work-address queue messages use a generic notice and a link to the signed-in SygShift workspace; personal-address delivery is unchanged.
- Password recovery, account verification, login/welcome emails, HR documents, leave, support tickets, free-form employee messages, and staged coverage wave delivery are unchanged. No schedule, employee, payroll, or report records are written by the mail routing change. Older queued, attempted, suppressed, or delivered messages do not gain work-address eligibility.
- The migration ships inactive. After the exact Worker is verified, a reviewed operator can set a fresh window on the private operational email control row. The start cannot be backdated, the window expires in at most 24 hours, and clearing both work-email timestamps restores the default block without reopening any jobs. This does not recall a message already handed to the provider.

Verification: 162 assertions passed against a synthetic PostgreSQL database, including the inactive default, activation, rollback, expiration, rejection of ambiguous work addresses, and no replay. All 199 targeted Worker, email, timekeeping-policy and sign-in regressions passed against a mocked provider. The read-only postflight is `supabase/tests/operational_work_email_postflight.sql`.

Full local `pnpm release:verify` passed on `31b0f6678d27125ffc46a67cd11eee5b1b918f3e`: 2,717 application tests passed (one skipped), all 42 desktop/mobile time-clock scenarios passed, and the fresh packaged asset check passed. These local tests are not an exact-main production release or signed-in production acceptance.

Status: local candidate only; production migration, exact-source promotion, and signed-in checks are pending. No test emails were sent to real recipients.
