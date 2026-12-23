# SygShift | 12/23/2026 | Reusable lists for operational patrol posts

## What changed

- Patrol → Operations → Floating patrol properties → Manage reusable post lists separates scheduling-only posts from client properties. Search by site, post or internal site code. For example, select PATROL LIBRARY · Patrol Agent, choose approved client properties and optional hit counts, enter a reason, confirm post-wide scope, and save. Verify the saved list before relying on it. No scheduled shift is required to prepare the list.
- Previously the client-only route catalog fed both selectors and the policy writer required a client for the scheduling post itself. Migration `20261223194850_floating_patrol_operational_posts.sql` adds a separate manager-only catalog for active posts at active sites with no client. It preserves the patrol workspace’s linked location list and existing permissions. No special-case property name or ID confers eligibility.
- Only the scheduling snapshot permits an absent client. Each reporting property still requires an active client and site. Snapshots bind the exact post, site, armed requirement and nullable client; changes invalidate inheritance. The post and site remain locked during authorization even without a client row. Existing native routes and exact assignment decisions retain precedence.
- No list is auto-approved. No client, site, account, schedule, report, payroll or punch data is changed by installing this migration. Both existing Sygilant scope readers consume the same approved property list.

## Local verification

- 84 focused tests passed, including the data contract, reusable editor and existing Patrol workflows. TypeScript and targeted lint passed. 20 loopback Chromium cases passed, including both linked and scheduling-only reusable lists, independent hit-count readback, no anchor checkbox, and light/dark layouts at 390, 1280 and 1440 pixels.
- 164 isolated PostgreSQL checks passed with rollback. Manager and MFA requirements, eligible properties, revocation, two test officers, republished schedules and a 61,440-row load were exercised. 31 component checks and 32 desktop/mobile browser scenarios passed, including independent hit counts, layout and site selection.
- The regression is part of `tools/floating-patrol-post-policy-postgres-regression.mjs` in the native schedule suite. The migration validates all four predecessor function bodies before modifying the schema. Catalog verification: `supabase/tests/floating_patrol_operational_posts_postflight.sql`.

## Release boundary

No production migration or Worker promotion was performed during these isolated checks. Verify the release ledger, hosted checks, deployment and authorized live readback in the coordinated release. If needed, restore the previous Worker, retain all policy and approval history, and correct the database forward. The previous Worker does not expose the new operational directory.
