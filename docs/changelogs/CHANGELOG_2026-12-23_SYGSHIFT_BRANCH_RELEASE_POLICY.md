# SygShift | Branch names and release verification | 12/23/2026

Verified 14 retired remote names. Six tips are already reachable from main, including the held forms change. Eight have neutral release or work names at the exact original commits. No feature has been activated. No history rewrite, data migration, operating record change or application feature change.

## Controls

- Use a neutral task-based branch name. Check active source and destination refs for all branch pushes; allow clean removal of obsolete refs. Normal tags, detached verification and dependency updates remain supported.
- Verify the complete published branch list before and after main branch checks. Require the same policy in hosted verification and both normal and lifecycle deployment paths. Missing or invalid branch evidence blocks release. Names in immutable history are retained.
- Local checks: targeted naming and release-discipline tests, prohibited push dry run, remote inventory and production dependency audit. A remote workflow result is separate from local tests. This change does not claim server-wide branch creation protection.

## Recovery

If blocked, verify repository access and review the named workstream. Preserve the existing target commit under a neutral name and verify it before retiring an old name. Correct a false match through a reviewed update and rerun the full checks. Never bypass the gate, rewrite history or publish an unrelated change.
