do $test$
declare
  banner uuid;
  blank_end timestamptz;
begin
  begin
    perform public.upsert_announcement_banner(target_title=>'Denied', target_message=>'Fixture',
      target_expires_at=>now()+interval '1 hour');
    raise exception 'Manager permission was not rechecked';
  exception when insufficient_privilege then null; end;
  perform set_config('fixture.banner', 'on', true);
  begin
    perform public.upsert_announcement_banner(target_title=>'Old client', target_message=>'No end');
    raise exception 'Old client published without an end';
  exception when check_violation then null; end;
  perform public.upsert_announcement_banner(target_title=>'Scheduled', target_message=>'Fixture',
    target_starts_at=>now()+interval '1 hour', target_expires_at=>now()+interval '2 hours',
    target_audience=>'roles', target_audience_roles=>array['guard'::public.app_role]);
  select id into strict banner from public.announcement_banners where title='Scheduled'
    and starts_at=now()+interval '1 hour' and audience='roles';
  foreach blank_end in array array[null, 'infinity'::timestamptz, now()-interval '1 hour'] loop
    begin
      perform public.upsert_announcement_banner(target_banner_id=>banner, target_title=>'Changed',
        target_message=>'Fixture', target_starts_at=>now()-interval '1 day', target_expires_at=>blank_end);
      raise exception 'Old client edited an invalid end';
    exception when check_violation then null; end;
  end loop;
  begin
    update public.announcement_banners set starts_at='-infinity' where id=banner;
    raise exception 'Nonfinite start accepted';
  exception when check_violation then null; end;
  begin
    update public.announcement_banners set audience_roles=array[]::public.app_role[] where id=banner;
    raise exception 'Missing audience accepted';
  exception when check_violation then null; end;
  begin
    update public.announcement_banners set active=true where title='Historical only';
    raise exception 'Old record reopened without expiration';
  exception when check_violation then null; end;
  if not exists (select 1 from public.announcement_banners where id=banner and title='Scheduled'
     and starts_at=now()+interval '1 hour' and expires_at=now()+interval '2 hours')
    or not exists (select 1 from public.announcement_banners where title='Historical only'
     and not active and expires_at is null) then raise exception 'History changed unexpectedly'; end if;
  update public.announcement_banners set active=false, canceled_at=now() where id=banner;
  if not found then raise exception 'Could not cancel'; end if;
end
$test$;
