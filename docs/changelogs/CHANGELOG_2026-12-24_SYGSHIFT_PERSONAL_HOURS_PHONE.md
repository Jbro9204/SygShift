# SygShift | Personal hours on small phones | 12/24/2026

## Outcome and causes
The clock surface fit a narrow phone, but a fixed second column in a populated My Time card squeezed dates, hours and the correction action. A page-width test alone missed this.

## Changes
Stack the personal-hour card at narrow widths, preserve a full-width correction action and fit the pay-period selector. Add a populated McTester fixture and regression test to the required desktop and mobile clock workflow.

## Security and data
No migration, clock rule, time event, permission, schedule or payroll changes. All test data is synthetic.

## Verification
Verified the updated form at 320 px including seven days, three periods and the missing-time modal. Both isolated browser projects passed. Require clean release verification and deployment checks separately.

## Production status and limitations
Candidate. Physical device and authenticated field checks remain separate.
