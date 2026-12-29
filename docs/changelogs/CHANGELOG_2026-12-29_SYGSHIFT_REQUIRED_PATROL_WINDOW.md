# SygShift | 12/29/2026 | Required patrol windows

A scheduled stop previously allowed completion before opening. My Patrol must preserve the time, note and files as a draft. Reopening or waiting cannot turn an early observation into a valid visit. Show the opening instant in the assignment zone and require a real new observation. Do not infer coverage from a general rotation rule. Extra and makeup visits have separate policies.

The proposed SQL (20261229160000) is not part of the earlier 16 migrations. It checks the exact preceding writer and reader. For required submissions it checks both the server time and original observation, not upload time. Only the original officer receives the saved required draft instant. No history rewrite or scheduling change. This file is not an activation receipt.

Required verification: isolated PostgreSQL reproduction before the change; test the exact boundary, reopened early drafts, evidence preservation and correct repeat-visit behavior after the proposal. Include Patrol page tests and the complete release gate. Recheck the exact production predecessor and both readers, secure approval, rehearse rollback and reconcile the ledger before deploying. Keep live field and physical-device checks distinct.
