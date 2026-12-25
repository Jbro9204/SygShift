begin;
set local lock_timeout = '2s';
set local statement_timeout = '10s';

-- Employee-facing reads only. Preserve management, delivery and signed history.
create function private.employee_notice_copy(value text)
returns text language sql immutable strict set search_path='' as $copy$
  select case when value ilike '%we are migrating to a new application%'
      and value ~* 'there should ha[vd]e? been an email from' and position('@' in value)>0
    then 'We are moving to SygShift. Sign in using your welcome email. If it is missing, open Profile → Requests Center and ask for sign-in help.'
    else regexp_replace(value, $rx$(?<![a-z0-9.!#$%&'*+/=?^_{}|~-])(?:mailto:)?[a-z0-9.!#$%&'*+=?^_{}|~-]+@[a-z0-9.-]+\.[a-z]{2,}$rx$, 'Requests Center','gi')
  end
$copy$;
create function private.employee_notice_card(item jsonb)
returns jsonb language sql immutable strict set search_path='' as $card$
  select item || jsonb_build_object('title',private.employee_notice_copy(item->>'title'),
    'message',private.employee_notice_copy(item->>'message'),
    'ctaLabel',private.employee_notice_copy(item->>'ctaLabel'))
$card$;
revoke all on function private.employee_notice_copy(text), private.employee_notice_card(jsonb) from public, anon, authenticated, service_role;

do $patch$
declare
  target regprocedure;
  body text;
begin
  foreach target in array array['public.get_active_announcement_banner()'::regprocedure,
      'public.get_active_announcement_banners()'::regprocedure] loop
    body := pg_get_functiondef(target);
    if position('private.announcement_banner_record(candidate) as record' in body)=0
       or position('private.announcement_workspace_record(announcement) as record' in body)=0
       or not (select prosecdef from pg_proc where oid=target) then
      raise check_violation using message='Unexpected employee notice reader.';
    end if;
    body := replace(body,'private.announcement_banner_record(candidate) as record',
      'private.employee_notice_card(private.announcement_banner_record(candidate)) as record');
    execute replace(body,'private.announcement_workspace_record(announcement) as record',
      'private.employee_notice_card(private.announcement_workspace_record(announcement)) as record');
  end loop;
  target := 'public.get_employee_action_center()'::regprocedure;
  body := pg_get_functiondef(target);
  if position('acknowledgment.title_snapshot,' in body)=0 or position('acknowledgment.body_snapshot,' in body)=0
    or not (select prosecdef from pg_proc where oid=target) then
    raise check_violation using message='Unexpected acknowledgment reader.';
  end if;
  body := replace(body,'acknowledgment.title_snapshot,','private.employee_notice_copy(acknowledgment.title_snapshot),');
  execute replace(body,'acknowledgment.body_snapshot,','private.employee_notice_copy(acknowledgment.body_snapshot),');
end;
$patch$;
commit;
