# 12/11/2026 — SygShift work email delivery pilot

- Added a default-disabled, one-run delivery check in Announcements. Only the approved administrator with MFA can queue it. The review shows the two work mailboxes before the action is confirmed.
- The pilot publishes an email-only informational announcement through the existing outbox, guarded work-address claim, production renderer, and provider. Recipient and contact bindings are private, expire after at most one hour, and cannot be replaced after queueing. The worker suppresses a changed or ineligible binding. The legacy sender cannot claim pilot messages.
- The one authorized delivery test uses its own pilot recipient snapshot. Saved announcement preferences still apply to ordinary announcements.
- When both pilot copies reach the Inbox, the separate continuous work-email control can be activated. Pilot submission and preflight do not activate it.

## Arm the pilot after the release gates pass

In the reviewed database admin session, substitute the two independently verified SygShift employee UUIDs and Microsoft work email addresses below. Derive the two Auth IDs from their current employee-account links in the database. Keep the values in the private activation session. Verify that the guarded worker and this exact release have deployed before opening the Announcements page.

```sql
begin;
update private.sygshift_work_email_pilot pilot
set operator_employee_id=operator_account.employee_id,
    operator_auth_user_id=operator_account.auth_user_id,
    operator_work_email='VERIFIED_OPERATOR_WORK_EMAIL',
    participant_employee_id=participant_account.employee_id,
    participant_auth_user_id=participant_account.auth_user_id,
    participant_work_email='VERIFIED_PARTICIPANT_WORK_EMAIL',
    armed_at=statement_timestamp(),
    expires_at=statement_timestamp()+interval '30 minutes'
from private.employee_accounts operator_account, private.employee_accounts participant_account
where pilot.id and pilot.armed_at is null
  and operator_account.employee_id='VERIFIED_OPERATOR_EMPLOYEE_UUID'::uuid
  and participant_account.employee_id='VERIFIED_PARTICIPANT_EMPLOYEE_UUID'::uuid;

do $$ begin
  if not exists (
    select 1 from private.sygshift_work_email_pilot p where p.id and p.announcement_id is null
      and private.sygshift_work_email_pilot_recipient(p.operator_employee_id) is not null
      and private.sygshift_work_email_pilot_recipient(p.participant_employee_id) is not null
  ) then raise check_violation using message='The two verified work-mail bindings did not pass preflight.'; end if;
end $$;
commit;
```

The approved operator opens **Communication → Announcements → Review work email test**, checks both displayed destinations, and selects **Queue two test emails**. The app reports queueing. The two Inbox deliveries are verified in Exchange message trace. An uncertain provider outcome stays held for manual reconciliation.

To close eligibility for any unclaimed pilot message, set `canceled_at=statement_timestamp()` on the private pilot row if it is still null. The retained receipt prevents retries from publishing another event.
