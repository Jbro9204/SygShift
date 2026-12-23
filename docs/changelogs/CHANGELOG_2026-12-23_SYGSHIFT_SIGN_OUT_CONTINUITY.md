# SygShift — Sign-out continuity • December 23, 2026

## What changed

- An explicit sign-out closes the browser session first. Late shared-session responses, visibility restoration, and automatic login no longer reopen a signed-out account. Same-origin tabs clear their active session and cached account data.
- The sign-in page remains available for a deliberate new login. A fresh verified SSO handoff can still enter the normal access checks. No change to roles, MFA or remembered devices.
- Server revocation failure clears the bridge cookies without falsely confirming a successful remote sign-out. Local access stays closed and login shows the unconfirmed result.

## Verification

- Reproduced late shared-session hydration restoring in-memory state after logout. Regression tests now cover that race, peer-tab logout, manual login, and failed remote revocation with cookie cleanup.
- 211 focused checks in 13 files passed. Includes a frozen tab returning after a sign-out and an intervening explicit login. A stale browser session must not replace that newer account.
- Isolated Chromium: 10 two-tab cycles of the browser sign-out helper with reload and explicit reset. No production accounts were used.

## Release status

No database migration. Local candidate only at verification; full release checks and authenticated production verification remain separate. Storage-restricted browsers fall back to memory when persistent storage is unavailable.
