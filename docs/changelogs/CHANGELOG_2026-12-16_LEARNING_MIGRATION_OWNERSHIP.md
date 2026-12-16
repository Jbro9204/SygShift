# 12/16/2026 — Learning migration ownership

The release inventory recognized Sygilant's separate HR migration directory but missed its training renewal and course intake sources. `tools/database-migration-ownership.mjs` now also scans `supabase/canonical-learning/migrations` for Sygilant only. The scanner does not recurse into subdirectories, add SQL to the normal replay chain or alter either app's runtime.

The new coverage in `tools/database-migration-ownership.test.mjs` reproduced the missing source before the fix. All 40 focused ownership, database release gate and retry-safety tests passed. They cover owner isolation, exact source identity, changed and removed SQL, unrelated folders and continued denial of automatic replay.

The existing 520-entry inventory is unchanged. The new 522-entry review matched both the statement arrays and ordered source hashes for 20261216132727 and 20261216132900, with no other drift. Prior historical exceptions remain; automatic replay is not authorized.

SygShift 368842b passed its exact GitHub gate and CodeQL. Worker 2a4c0f93-6aed-46fa-b084-09c33431c8f6 reached full traffic, passed health, readiness and the approved anonymous fallback, and confirmed scheduled work. No separate preview URL or automated signed-in canary was available. The paired learning release then passed all 21 postflight checks after rollback rehearsal and again after activation. The 52 existing courses and zero assignments were unchanged. No live course, employee record or training credit was created. These inventory tools are release-only and do not change the deployed bundle.
