# Protected employee Separation filing

This narrowly scoped candidate extends the existing secure PDF pipeline for completed separation paperwork. It does not create a separation case, execute offboarding, send anything, or change account, employment, schedule, payroll, or retained document state.

- The dedicated `hr-separation` vault and private PDF-only bucket require a named employee and `highly_restricted` classification. Storage is accessed through the existing protected Worker; browser identities cannot read the bucket directly.
- Existing canonical HR role membership and existing base document access are required. A separate, initially empty set can support specifically designated System Admins in the future. Ordinary admin privileges and generic permission overrides do not designate an admin. No accounts or existing grants are changed.
- The isolated vault is not available to general document searches, employee self-service, View-as, electronic send/signature, or training. Access still uses the existing recent verification, scoped grants, and audit protections. No test PDF belongs in a production employee file.

The linked production inventory was reconciled from the prior 489-entry review to an independently observed 494-entry predecessor. All 489 earlier records and five exact new owning sources were verified. The Employee Preview fence and the closed Separation vault were then rehearsed with rollback and applied individually, producing an observed 496-entry inventory. The transactions verified that existing role grants, employee overrides, and existing permission definitions did not change; the closed vault has no admin designations or filed documents.

Use the tracked `docs/reliability/migration-ownership-2026-12-09-hr-separation-inactive-v2.json` baseline for the Worker release while the vault is closed. The operator approved the documented anonymous fallback; it proves the release boundary and availability, not signed-in HR visibility. Use a separate real HR visibility check without filing a test copy.

Release in order: deploy the independent Sygilant Employee Preview exclusion and the inactive shared vault, verify the intended Worker and Sygilant build with the vault closed, then run the guarded activation and confirm authorized/denied listings read-only on the live service. Do not activate when any dependency is missing. In an emergency disable only this vault; keep document bytes, access history, and audit records intact. Any rollback must retain the database protections and View-as exclusion once files have been accepted.
