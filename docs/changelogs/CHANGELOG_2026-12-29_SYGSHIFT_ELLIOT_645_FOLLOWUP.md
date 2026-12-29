# SygShift | 12/29/2026 | Elliot follow-up to database 645

Four approved migrations installed on 12/29/2026. The production ledger advanced 645 → 649 in four separately checked steps. All ordered SQL arrays, source identities and postflight projections matched. Each transaction inserted only its migration receipt and verified zero business writes. The 44 historical reconciliation exceptions remain unchanged. The reviewed manifests are in docs/reliability/migration-ownership-2026-12-29-elliot-645.json through -649.json. This is the database receipt, not an application deployment receipt.

Local release: SygShift 3,529 passed, one skipped, 90 scheduler and 124 Time Clock browser cases passed. Sygilant c7838f09 passed isolated clean verification (11,094 tests). SygShift must ship first. Both application releases still require their exact candidate gates, hosted results and production readbacks. Scheduling remains in SygShift. No new live storage, alert timer, site or GPS settings.

- #94: distinguish an existing active self-submission from other save errors. Keep the employee's note in the form, refresh the list, and keep pending decisions separate from on-behalf preferences. The corresponding migration protects exact concurrent matches (including unrestricted times) and uses Denver's current date in the existing submit RPC. No historical deduplication.
- #99: deliberate restoration of an archived board by an authorized user. Recheck access, archive time and version, retain the request key, and refresh. Serialization protects the last available slot across both new boards and restorations. No new notification, role, membership or repeat processing.
- #100: prevent simultaneous acknowledgment submissions and require a verified response before showing success.
- #91: block retired HR page modules in the compiled output, including indirect and lazy imports. The existing 18 bookmark handoffs and employee documents remain. Scheduling stays here (#90).
- #107: harden synthetic editor checks for assignment identity, adjoining assignments, overlap, permission changes, anomalous DST intervals and locks. No new time or payroll writer.
- #107: cover a completed assignment absent from both lists at 00:30 Central on the next calendar day. Check the site window and employee entry zone against the preceding Mountain workday and exact assignment ID.
- #67: a separate rollback-ended proposal holds the five SygShift patrol bindings for local tests with Sygilant. It is not part of the deployment. No storage, site, geofence or on-duty settings changed.

## Review and verification

The shared rollback-only rehearsal started on 645 and returned to 645. It included SygShift 20261229170000 and 20261229170500, then Sygilant 20261229171000 and 20261229171500. The final SQL batch digest was bb9c7cd8d1a433ac172a73cba596bdff09303cb8248cda6b81a1105b262bf5c7. Verified exact statement arrays, role boundaries, no business writes and unchanged schema and ledger after rollback. No database activation.

Mandatory checks include two 16-session availability races, six seasonal Denver boundary checks, 22 concurrent board attempts including three last-slot races, and the normal timecard and browser regression suites. The separate paired 12-hour rehearsal used disposable data in both directions and checked for zero notifications. Do not replay it against production.

Before deployment: database-owner review of these four exact sources, activation and postflight, updated reviewed ownership baseline, clean local and hosted release checks, authenticated verification and current source readiness. Do not remove remaining fallback workflows based solely on browser regressions.
