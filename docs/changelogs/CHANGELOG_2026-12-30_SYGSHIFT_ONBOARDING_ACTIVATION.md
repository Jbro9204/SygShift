# SygShift | 12/30/2026 | Onboarding activation and assigned documents

## What changed

- HR onboarding requires the release flag, effective onboarding management permission, recent HR verification, a current unlinked hire and a verified recipient. Welcome and setup are separate. The general Welcome action remains credential-free and independently restricted.
- The Worker creates a random one-use secret, registers its digest through the Sygilant service contract and places the activation link only in the employee's setup message. Sygilant binds the account at verified redemption. Operators cannot submit links or recipients. Replies contain delivery information, not a password, secret, address or activation URL.
- Explicit activation resend accepts an employee ID and audit reason, checks for one eligible case and replaces only the setup link. A repeat welcome package skips recorded deliveries. Review an uncertain receipt before retrying. Legacy temporary-password and bulk credential routes are closed; existing accounts retain password recovery.
- Personal document actions reject restricted password-change sessions. The pending 143000 proposal permits eligible onboarding hires to view and complete their own exact assignments and signatures. It rechecks current eligibility, document scope and permissions at protected link redemption. HR verification, evidence, signing rules, the protected separation vault and staff-only administration remain in place.

## Verification

Synthetic Worker and UI tests cover recipient changes, malformed issuance receipts, resend, duplicate submissions, lost acknowledgments, revocation, verification, signing evidence and account recovery. The local PostgreSQL 17 regression uses existing document service routines, synthetic eligibility results and rolled-back fixtures. It verifies own assignments, cross-recipient refusal, stale MFA, reassignments, denied permissions, protected records, single-use access, acknowledgment evidence and completed certificates.

## Release status and limits

The reviewed eight-migration update from 654 to 662 includes Sygilant first-login, identity and activation contracts. The live ledger and definitions matched the rehearsal. Deploy and verify Sygilant before promoting SygShift. Account creation and checklist enforcement are Sygilant responsibilities. The Denver status test checks the shared vocabulary only. No real email or employee account change was used to test this. Application deployment must be verified separately.
