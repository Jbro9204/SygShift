# SygShift | December 26, 2026 | Evening review

- My Time separates flagged shifts, pending punch corrections and pending missing-time requests for the selected pay period. Dated request history is separate. An unavailable request feed is not a zero.
- The schedule heading and daily columns use one date range. No previous-week data is retained as a placeholder when navigating. Scheduling writes are unchanged.
- Release checks include a synthetic 22-punch multi-segment period, narrow phones, week rollover and the isolated retirement of eleven old training notices. The latter verifies no delivery, repeat resolution, changed request or real-time signal.
- Focused personal-time tests, the time-clock browser suite, week navigation and the isolated database lifecycle passed in development. The full candidate and hosted checks are required before promotion.
- No schema migration, schedule edit, time edit or payroll action. Resolving existing training notices is a separate, bounded operation. A new release does not resolve those notices by itself.
- Deployment and signed-in verification are tracked separately against the exact revision. Revert the presentation changes through a tested subsequent release if needed; do not replay historical migrations.
