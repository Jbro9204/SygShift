# SygShift | 12/30/2026 | Guard schedule and build identification

## What changed

- On the personal Schedule, a fixed-width input cut off the search prompt even when the container had room. A shorter prompt now fills the available width, with a permanent accessible name and search instructions. Day cards reflow when seven columns would hide dates, shift counts or work details.
- Personal searches match the exact STET or TQTP2 training site code in addition to the existing fields. Schedule cards show the code beside the training label. Paid training remains separate. A single site helper handles post and event codes; a mixed assignment or client name is not proof of a training site.
- The sign-in page and My Account identify the loaded frontend using the first 12 characters of the revision built into the page. No status endpoint, worker timer or URL parameter supplies this value. Sygilant sign-in recovery is a separate change.

## Files and verification

- SchedulePage, shiftDisplay, opportunities, App.css and the synthetic clock fixture and Guard browser suite. Before the fix, a 320-pixel viewport clipped the placeholder and all 14 day cards. The mandatory Time Clock browser suite now exercises post/event labels, filtering and reset, accessible hints and 12 widths (320–1920 pixels), in light and dark on desktop and mobile Chromium.
- Vite config, BuildLabel, LoginPage, MyAccountPage, static asset validator and corresponding tests. The production build now rejects missing, malformed or duplicate build tags.
- Local: 62 tests across eight focused suites passed. Lint, TypeScript, production build and asset contract passed. The local index identified the checked-out revision. All 56 Guard browser cases passed. Five repeats of the new test passed 20/20, covering 240 viewport checks.

## Release status and limits

No migration, Worker, authentication, permission, scheduling rule or payroll change. No live test punches, staff notifications or paid services. SygShift remains the scheduling authority. Physical device checks stay with Brittany.

This is the local candidate record, before commit or push. The clean release gate, hosted exact-commit workflow, deployment, production build-tag match, health and readiness require separate release receipts.
