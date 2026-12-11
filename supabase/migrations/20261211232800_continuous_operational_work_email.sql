begin;

set local lock_timeout = '3s';
set local statement_timeout = '15s';

do $dependency$
begin
  if not exists (
    select 1 from pg_proc p
    where p.oid = to_regprocedure('private.operational_work_email_window_contains(timestamptz)')
      and not p.prosecdef and p.provolatile = 's'
      and pg_get_userbyid(p.proowner) = 'postgres'
      and p.proconfig = array['search_path=""']::text[]
      and p.proacl = array['postgres=X/postgres']::aclitem[]
      and regexp_replace(p.prosrc, '[[:space:]]+', '', 'g') =
        regexp_replace($reviewed$
          select exists (
            select 1 from private.operational_email_delivery_control c
            where c.id and c.guarded_enabled
              and target_created_at >= c.work_email_since
              and target_created_at <= statement_timestamp()
              and statement_timestamp() < c.work_email_until
          )
        $reviewed$, '[[:space:]]+', '', 'g')
  ) or not exists (
    select 1 from pg_trigger t
    where t.tgrelid = 'private.operational_email_delivery_control'::regclass
      and t.tgname = 'operational_email_work_window_prevent_backdate'
      and t.tgenabled = 'O'
      and t.tgfoid = to_regprocedure('private.prevent_backdated_operational_work_email_window()')
  ) then
    raise check_violation using message = 'Continuous work email dependency drift.';
  end if;
end $dependency$;

-- Install inactive. The original finite window and its backdate guard remain
-- authoritative for establishing the cohort before an operator can adopt it.
alter table private.operational_email_delivery_control
  add column work_email_continuous boolean not null default false,
  add constraint operational_work_email_continuous_requires_cohort check (
    not work_email_continuous
    or (guarded_enabled and work_email_since is not null and work_email_until is not null)
  );

create function private.guard_continuous_operational_work_email()
returns trigger language plpgsql set search_path = '' as $$
begin
  if not new.work_email_continuous then return new; end if;

  if tg_op = 'INSERT' then
    raise check_violation using message = 'Establish the guarded work email window before enabling continuous delivery.';
  end if;

  if old.work_email_continuous then
    -- Legacy rollback and replacement-window updates also end continuous mode.
    if not new.guarded_enabled
      or new.work_email_since is distinct from old.work_email_since
      or new.work_email_until is distinct from old.work_email_until then
      new.work_email_continuous := false;
    end if;
  elsif not coalesce(new.guarded_enabled and new.work_email_since <= statement_timestamp()
      and statement_timestamp() < new.work_email_until, false) then
    raise check_violation using message = 'Continuous work email requires a current guarded work email window.';
  end if;

  return new;
end $$;

revoke all on function private.guard_continuous_operational_work_email()
  from public, anon, authenticated, service_role;

create trigger operational_email_continuous_work_guard
  before insert or update of guarded_enabled, work_email_since, work_email_until, work_email_continuous
  on private.operational_email_delivery_control
  for each row execute function private.guard_continuous_operational_work_email();

create or replace function private.operational_work_email_window_contains(target_created_at timestamptz)
returns boolean language sql stable set search_path = '' as $$
  select exists (
    select 1 from private.operational_email_delivery_control c
    where c.id and c.guarded_enabled
      and target_created_at >= c.work_email_since
      and target_created_at <= statement_timestamp()
      and (c.work_email_continuous or statement_timestamp() < c.work_email_until)
  )
$$;

commit;
