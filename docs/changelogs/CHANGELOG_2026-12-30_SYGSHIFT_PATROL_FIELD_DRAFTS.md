# SygShift | 12/30/2026 | Patrol draft recovery

## Guard workflow

On an active, authorized patrol, an officer can choose Save checkpoint draft if required evidence is missing. The visit remains clearly marked as not submitted. Reopen the required, makeup or extra visit in My Patrol to attach the original media before submitting. The upload picker permits saved files without requesting camera access. A failed transfer triggers a refresh so the saved record can be reopened. Files that have not transferred must be kept on the device and reselected if the dialog is closed.

The save checks the published assignment and stop again, including a check for a changed draft before creating or resuming a visit. An earlier draft does not hide later stops. Each stop retains its own note, outcome, evidence and original time. Existing opening, spacing, sequence, duty, ownership, evidence verification and completion rules still apply. A draft is not a credited visit.

## Mandatory checks

- The Patrol page suite runs under `pnpm check`. It covers a missing required file, restoring all three visit types, double-clicks, stale tabs, connection loss, pending uploads, evidence on a separate early observation, publication changes and closed assignments.
- The existing isolated PostgreSQL evidence gate now saves four drafts at one synthetic stop. Missing or pending files are rejected. Hit 2 files first; three other immediate submissions fail the 30-minute spacing requirement and retain their own files. One completion and one submission audit entry are verified before rollback.
- The Guard browser suite in `pnpm release:verify` uses the real My Patrol page, a loopback RPC fixture and a simulated upload interruption at 320 pixels. It leaves Hit 1 as a draft, files Hits 2 and 3, keeps the future Hit 4 draft-only, then reopens Hit 1 with the same upload key and no camera request.

## Release boundary

No new migration or changes to clock-ins, scheduling, payroll, sign-in, permissions or notifications. The database test ran entirely in a disposable local PostgreSQL instance and rolled back. Targeted browser checks passed on desktop and mobile Chromium. Physical iPhone and Android acceptance remains with Brittany. The complete clean-candidate gate, hosted quality and live application verification require separate release receipts.
