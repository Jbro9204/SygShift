# SygShift | Pay period readability | 12/24/2026

## Outcome and causes
The hosted check stopped on the prior candidate. The public failure summary did not identify its failing assertion. Independently reproduced overflow of a 276px selector with larger fonts, reaching 378px at 20px text. Keep the deployment blocked pending a new exact revision check.

## Changes
- Shorten selector labels, keep complete dates with years in the summary and accessible labels, and identify the third period as two periods ago.
- Exercise the populated panel at 20px. Include the synthetic clock browser test failure in hosted annotations without changing the required test or retries.

## Security and data
Presentation only; no payroll calculations, grants, migrations, roster actions or production data changes.

## Verification
The 320px browser retained 276px internal width with 13–20px text. Four desktop and mobile repeats with UTC settings passed. All 13 My Time tests passed. No underlying historical record was edited.

## Production status and limitations
Independent follow-up; this does not establish what caused the blocked hosted run. Release only after an exact hosted pass, local verification and promotion checks.
