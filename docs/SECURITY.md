# Security baseline

## Access

- Accounts are invite-only.
- Usernames are assigned from the employee directory and mapped to private Supabase Auth identifiers; employees sign in with usernames, not personal email addresses.
- The first administrator is created through a one-time service-role bootstrap command. Bootstrap credentials are never stored in source code, migrations, documentation, or browser-delivered files.
- Temporary bootstrap passwords must be replaced on first sign-in.
- New employee logins are provisioned only through an Admin + MFA server-side workflow. The browser never receives the service-role key.
- Temporary employee passwords are shown or exported once for handoff and must be treated as confidential.
- Privileged roles require multi-factor authentication before sensitive mutations.
- Disabled or separated employees cannot authenticate or accept work.
- Authorization is enforced in the database and server, never only in the interface.
- Administrative changes require a current authenticated account and are audited.

## Emergency access revocation and restoration

- Sygilant Security Center is the sole emergency-access mutation authority. SygShift User Accounts links authorized administrators to that control plane; it does not implement an independent revoke or restore endpoint.
- SygShift registers its exact platform sessions with the central authority, honors forced-logout events, revalidates after offline return, and acknowledges only the exact session that was cleared locally.
- The shared database deny boundary is checked for every authenticated SygShift request. A provider, network, or downstream cleanup failure therefore cannot reopen application access.
- Emergency revocation never changes employment status, identity, roles, permissions, schedules, punches, payroll, licensing, client records, or historical audit records. It does not remove registered MFA factors unless an administrator separately authorizes the established MFA-reset workflow.
- Restoration is initiated only in Sygilant Security Center. Routine administrative reinstatement preserves valid credentials and current explicitly reviewed roles and permissions after fresh operator verification and verified prior-session cleanup. Removed permissions, old sessions, and remembered-device assurances are never restored.
- Credential replacement is a separate, explicitly confirmed security-recovery action. It requires an employee password reset and only the identity/MFA checks required by the canonical current-access policy. Routine reinstatement must not silently become credential replacement.
- Accounts with credentials requiring recovery, inactive employment, an unfinished access operation, or unverified suspension cleanup are not eligible for routine reinstatement. Existing recovery evidence and requirements remain intact. Viewing an employee or updating this documentation never reinstates an account.
- Every phase has a durable central receipt and append-only evidence. A partial operation remains blocked and retryable; SygShift never reports central completion from a local-only cleanup.
- The already-applied October 29 SygShift emergency database artifacts are retained as immutable historical evidence and compatibility state. Their legacy mutation entry points are retired during central-control-plane convergence; they are not a second supported authority.
- Supabase Auth timestamps must remain provider-readable. Never write PostgreSQL `infinity` or `-infinity` into `auth.users.banned_until`: the Auth user-directory decoder cannot read those values. Normal blocking uses the canonical Security Center's finite Auth ban duration and independent account/access denial; it never requires a non-finite timestamp.
- Repairing an existing non-finite ban is a separately reviewed operational compatibility repair, not an unblock. Require an exact affected-row fingerprint, an independently disabled account, a supported future ban, preservation of credentials and all other account fields, and append-only before/after evidence. Rehearse with a complete rollback first. Do not weaken the disabled state, clear the ban, or add permanent triggers/constraints to Supabase-managed Auth tables as an improvised workaround.

## Data handling

- Service-role and secret keys are forbidden in browser configuration.
- Service-role keys must live only in local secret files, the Cloudflare secret store, or a sealed provisioning process.
- Sensitive site details are stored separately from ordinary site records.
- Sensitive site details are never included in announcement or email bodies.
- Access to sensitive site details is limited to Admins, Supervisors, and guards actively assigned to that location, and access is logged.
- Workbook source files and extracted private data are excluded from Git.
- Logs must not contain credentials, full request bodies, private contact information, or site secrets.

## Client File protection

- Client Files use exact effective permissions for profile access, management, documents, contracts/pricing, activity, exports, source review, and future portal publication.
- Proposal, contract, amendment, and pricing visibility requires the separately restricted `clients.contracts.view` permission. Ordinary operational client access does not expose those files.
- The `client-documents` storage bucket is private. Anonymous and browser database roles have no table or object-storage access; the Worker rechecks the actor, effective permission, recent MFA or security-key verification, target client/document, file signature, MIME type, and size.
- Preview and download require an entered business reason, create an audit event, stream from the trusted origin with `no-store`, and never expose the service-role credential or a permanent public object URL.
- Document publication state is independent from internal availability. A file is not client-visible merely because it exists or is eligible to share.
- Spreadsheet client source remains in private staging tables identified by a SHA-256 source checksum. Staging creates no Client File, Site link, shift relationship, Patrol relationship, or portal publication.
- Client activity export is permission checked, audited, date-filterable, and capped at 10,000 source rows per request.
- Client Communications requires the exact MFA-protected `clients.communications.view` or `clients.communications.manage` permission in addition to its live Client Files base permission. View depends on `clients.view`; management depends on `clients.view`, `clients.manage`, and communications view. A direct base-permission denial therefore removes communications access even if a dependent grant still exists.
- Role permission saves normalize those dependencies at the database boundary, and the Access Control interface applies the same closure before submission. The rollout preserves the existing role and deliberate person-specific Client Files cohorts without overriding a person-specific Communications denial; every permission backfill and later role save remains auditable.
- A Client Communications read is the intersection of an active employee account, MFA/AAL2 verification, the SygSphere release gate, effective `sygsphere.comms.use`, the exact/base permissions, and current membership in the referenced conversation. Administrative or Client Files access never implicitly joins a private conversation, and loss of membership removes the link from that employee's results.
- The association and idempotency-receipt tables are private, forced-RLS, and denied to browser roles. Narrow `SECURITY DEFINER` functions use an empty controlled search path, bounded server-side search/pagination, and explicit authorization; link and unlink operations preserve actor, time, reason, request UUID, exact link generation, and historical rows in the audit trail. Matching retries are harmless, while a stale request cannot mutate a later link generation.
- Client Communications stores no message bodies, attachments, receipts, participant lists, or copied conversation history. Its message preview is resolved from SygSphere only after current access is rechecked, and linking never publishes content to a client portal or notifies a client contact.
- Client Communications browser caches are scoped by employee and are removed with cached session context on logout, account change, shared-session teardown, and inactivity logout so conversation metadata cannot carry between employees using the same browser.

## Browser and edge controls

- Production responses set a restrictive Content Security Policy and permit data connections only to the same origin and Supabase.
- HTML and API responses are not cached; fingerprinted static assets may retain Cloudflare's asset caching behavior.
- Every Worker response receives an opaque request ID for troubleshooting without echoing request content.
- Camera, microphone, geolocation, payment, and USB browser permissions are disabled by default.
- Standalone credential-free Welcome delivery requires `admin.users.invite` and MFA. The HR release gate, `hr.onboarding.manage` and recent HR verification apply separately to welcome packages and audited activation resends.
- Verify the single current onboarding case, unlinked employee and approved recipient. The Worker issues an opaque link only to that recipient; browser requests cannot supply the address or link. Do not log or return the setup token. Use the issuance receipt's effective MFA requirement for setup instructions.
- A welcome package has two distinct messages: Welcome and activation. Do not repeat recorded deliveries. Explicit resend replaces only the activation link; confirm uncertain results before retry. Legacy temporary-password provisioning and login mail are disabled.
- An activated onboarding hire is not active workforce. Personal document routes require the live, unrestricted emergency session, existing HR verification and assigned access. The database rechecks account eligibility, grants, exact recipient and vault before access. Keep the administrative, separation and workforce identity checks intact.
- Keep the `@guardianshipsecurity.net` block on account, recovery, security, manual and protected mail. A blocked or missing recipient must never trigger account creation or a password reset.
- Guarded operational email claims can authorize one exact work address. The Worker also verifies the lane and message type, and requires source-specific proof for task and support mail. Work notices contain a generic link to the signed-in workspace, not ticket or task details. Under the strict system cutoff a populated but rejected work address suppresses delivery rather than exposing the notice to an alternate inbox. The existing one-run pilot and fixed Dispatch routes remain separate.
- Framing is same-origin only. A future company hub should mount SygShift on the same origin or add one exact reviewed hub origin; wildcard framing is prohibited.
- Local development omits HSTS and CSP so hot reload works, while retaining the remaining response-hardening headers.

## Password recovery protection

- The signed-out recovery endpoint accepts only a username and always returns the same generic accepted message. It never reveals whether the username, linked authentication account, employee status, or delivery address exists.
- The Worker resolves eligible targets with its service credential and sends only to the approved personal-first employee address. Internal authentication aliases are never used as the external delivery destination.
- Supabase generates the short-lived, single-use recovery link. Recovery returns to the existing SygShift Account Security flow and does not reset, remove, or bypass MFA and security keys.
- Username and request-source limits are serialized in the database to prevent concurrent bypass. The audit ledger stores SHA-256 hashes instead of raw request-source addresses, uses forced row-level security, denies browser table access, and is append-only.
- Cross-platform requests from Sygilant use a dedicated secret to create an HMAC signature over a version, timestamp, nonce, one-way source fingerprint, and normalized username. SygShift rejects stale or invalid signed requests before querying identity data. Direct SygShift recovery remains available under the same database limits.
- Provider and target failures are logged with an opaque request ID and generic failure classification only. Username and email values are omitted from Worker error logs and every browser response.

## Support ticket protection

- Support ticket storage uses row-level security, revoked browser table privileges, and narrowly granted authenticated functions.
- Employees may read only tickets they submitted. Admin may read every ticket. Non-Admin handlers must hold ticket access plus the exact permission associated with the ticket category; confidential HR tickets additionally require HR authority.
- The database derives submitter identity, timestamps, routed permission, and impact-based priority from authenticated context and validated facts.
- Handler-only internal notes never appear in employee responses and never enter requester-facing email notifications.
- Ticket email jobs expose only the minimum recipient and message envelope to the service worker. User-authored content is supplied as plain text to the branded renderer.
- Direct ticket attachments are disabled in the initial release. Future attachments must use private object storage, signature, size, active-content, and checksum validation, audited access, and expiring delivery through the existing document-security boundary.

## Employee notification protection

- Personal notification, campaign, and delivery tables enforce row-level security and revoke direct anonymous and authenticated table access. Narrow authenticated functions are the application boundary.
- Inbox functions resolve the employee from the authenticated account and limit read, acknowledge, and dismiss operations to that employee's records.
- Notification sending and recipient discovery require `notifications.manage` plus MFA. Company-wide sends require Admin even when another role holds notification-management permission.
- Employee and role selections are expanded from active database records and deduplicated server-side. Browser-provided sender identities, recipient counts, timestamps, and delivery status are not trusted.
- Required acknowledgment is persistent and audited; a required item cannot be dismissed before acknowledgment.
- Email delivery uses plain-text message input, personal-first recipient selection, existing blocked-domain safeguards, bounded retry, and audited provider results. Direct notification content must not contain passwords, Social Security numbers, banking details, medical information, or other unnecessary restricted data.

## Hardware security keys

- FIDO2/WebAuthn security keys are an optional phishing-resistant MFA factor. They never replace the account password and never create password-only access.
- Security-key authentication is offered only after a successful username-and-password sign-in and satisfies the same protected SygShift MFA boundary as the authenticator-app challenge.
- The production relying-party identity is fixed to `sygilant.us`, with `https://app.sygilant.us` as the only accepted origin. Preview and `workers.dev` origins cannot register or authenticate a production key.
- The initial release is protected by both a feature flag and an explicit username allowlist. The first pilot is limited to `jbrown`; users outside the allowlist keep the existing authenticator workflow without a UI or policy change.
- Authenticator MFA remains enrolled and available as the fallback during the pilot. A cancelled, absent, unknown, or failed key challenge never falls back to password-only access.
- Key registration, rename, and removal require a freshly verified authenticator session at raw Supabase AAL2. A remembered device or security-key application session cannot authorize key-management changes.
- A successful key challenge creates a browser-session-scoped, server-validated security-key session. It is bound to the current Supabase JWT session identifier, expires after no more than 12 hours, and is cleared during sign-out.
- User verification and a physical authenticator are required. Platform-only passkeys are not accepted during the hardware-key pilot.
- Credential public keys, counters, transports, and credential identifiers remain in the private database schema. The interface exposes only the friendly name, creation date, last-used date, and limited device metadata.
- Registration, rename, successful verification, user removal, administrator revocation, and MFA recovery actions create append-only audit records.
- Authorized User Accounts administrators can inspect registered-key status and revoke a lost key. Resetting MFA also revokes every registered security key and active security-key session for that employee.
- Adding, removing, or administratively revoking a key sends a security notice through the established recipient-safety rules. No email is sent to the temporarily blocked company domain.
- Disabling the feature flag immediately removes the key option while preserving the authenticator path and stored credential records for controlled rollback.

## Workforce rules

- Armed posts require a current armed qualification. The rule applies to visibility, requests, approvals, and direct assignment.
- Schedule publication and payroll locking are privileged actions.
- Timeclock events use server time. Client timestamps may be recorded only as diagnostic metadata.
- Original punches cannot be edited or deleted; corrections are separate amendments with actor, reason, and time.
- Correcting an unlocked payroll-batch assignment requires the effective `time.override_payroll_assignment` permission and an MFA-verified session. The correction requires a reason and creates append-only history without rewriting punch evidence.
- Locked payroll exports and their rows remain append-only. Recalculation skips locked occurrences, and an assignment correction is rejected when the occurrence is already present in a locked export.
- Username reservations are never reused.

## Production checks

- Review all row-level security policies with Guard, Supervisor, Admin, disabled, and unauthenticated test accounts.
- Enable leaked-password protection, rate limits, bot protection, and custom SMTP in Supabase.
- Require MFA for Supervisors and Admins.
- Configure restrictive Cloudflare security headers and rate limits.
- Run dependency, secret, static-analysis, accessibility, and end-to-end checks before release.
- Test restoration from database backup before launch and on a recurring schedule.
# HRIS Stage 8 security boundary

Talent, Learning, Employee Cases, Safety, and Assets use deny-by-default permissions and independent database and Worker release gates. No Stage 8 permission is assigned by the foundation migration. Private tables have row-level security enabled, browser roles are revoked, and service access is rechecked against the actor's exact effective permission. Employee Cases and Safety require recent MFA at both the Worker and database layers. Restricted case, medical, performance, and financial-review data must never be inferred, exposed through general Directory access, or used for an automated adverse decision. Stage 8 events and asset acknowledgments are append-only.

## Document Studio and electronic-signature boundary

- The HR forms index releases searchable metadata separately from document binaries. Private catalog tables are inaccessible to anonymous and authenticated browser database roles; the Worker calls one service-only routine that rechecks an active employee and filters employee, supervisor, and HR audiences at the database boundary.
- An indexed form is not downloadable merely because its metadata is searchable. File availability additionally requires an explicit canonical-document link, the existing document-pipeline release gate, a current immutable version, and completed protected-storage and checksum verification.
- Document Studio reuses the private HR document vault, strict validation, protected-storage verification, exact-version access, and audit controls. It does not create a parallel browser-accessible document store.
- Every protected stream, template mutation, association, signature request, recipient action, and audit-certificate download is authorized at the Worker and database boundaries with exact effective permissions.
- Signature execution is limited to the signed-in assigned employee. The preparer cannot retrieve or apply another employee's saved appearance, and a recipient cannot submit fields assigned to another signer role.
- Elevated document policies require recent authenticator or FIDO verification. Consent text and version, authentication method/time, request ID, source version/checksum, intent, signature method, field-value checksum, final checksum, and evidence-package checksum are retained.
- Original uploads and completed signed renditions are immutable. Finalization creates a new version, locks the document, and emits a checksum-linked audit certificate; later correction requires a new controlled version.
- Signature images use a private bucket, random object keys, strict PNG/JPEG signature validation, one-megabyte limits, checksum verification, no-store streaming, and owner-only saved-appearance access.
- All document and signature release gates default to disabled. HR uploads and signatures cannot be activated until protected-storage recovery, checksum verification, processing retry verification, and deliberate permission/release approval pass.
