-- Apply to every dedicated alert writer, including older RPC clients. No grant,
-- pin mechanism or change to existing audience, delivery or approval authority.
begin;
set local lock_timeout = '3s';
lock table public.announcement_banners in share row exclusive mode;

do $preflight$
begin
  if exists (
    select 1 from public.announcement_banners
    where active and canceled_at is null and deleted_at is null
      and (expires_at is null or not isfinite(expires_at))
  ) then
    raise check_violation using message =
      'Active banners without a finite end require authorized review before this change.';
  end if;
end
$preflight$;

create function private.require_finite_banner_window()
returns trigger language plpgsql security invoker set search_path = ''
as $guard$
begin
  if new.active and new.canceled_at is null and new.deleted_at is null then
    if new.starts_at is null or not isfinite(new.starts_at)
      or new.expires_at is null or not isfinite(new.expires_at)
      or new.expires_at <= greatest(new.starts_at, clock_timestamp()) then
      raise check_violation using message =
        'Choose a banner expiration after both the start time and the current time.';
    end if;
    if new.audience is null or new.audience not in ('all', 'supervisors', 'roles')
      or (new.audience = 'roles' and (
        coalesce(cardinality(new.audience_roles), 0) = 0
        or array_position(new.audience_roles, null) is not null
      )) then
      raise check_violation using message = 'Choose a valid audience for this banner.';
    end if;
  end if;
  return new;
end
$guard$;
revoke all on function private.require_finite_banner_window() from public, anon, authenticated;
create trigger announcement_banners_require_finite_window
  before insert or update on public.announcement_banners
  for each row execute function private.require_finite_banner_window();
commit;
