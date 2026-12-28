-- #83: proposal only. This rehearsal operates exclusively on temporary, synthetic
-- rows. Never promote this fixture or retime existing shifts/reports. Deployment
-- requires proving every historical reader uses an immutable service-zone snapshot.
create temporary table proposed_sites (
 id uuid primary key default gen_random_uuid(), code text unique, active boolean, time_zone text
);
insert into proposed_sites(code, active, time_zone) values
  ('TAMARA', true, 'America/Los_Angeles'), ('TAM3300', true, 'America/Los_Angeles');
create temporary table frozen_evidence as
select id as site_id, label, time_zone, '2026-12-28 07:15:00Z'::timestamptz as occurred_at
from proposed_sites cross join (values ('assignment'), ('published'), ('report'), ('hit')) as record(label);

create function pg_temp.propose_tamara(expected_id uuid) returns void language plpgsql as $proposal$
declare changed integer;
begin
  if (select count(*) from pg_temp.proposed_sites where upper(btrim(code)) = 'TAMARA') <> 1 then
    raise check_violation using message = 'Site identity is ambiguous or missing';
  end if;
  update pg_temp.proposed_sites set time_zone='America/Denver'
  where id=expected_id and code='TAMARA' and active and time_zone='America/Los_Angeles';
  get diagnostics changed = row_count;
  if changed <> 1 then raise check_violation using message = 'Property or prior zone changed'; end if;
end
$proposal$;

do $test$
declare
  target uuid := (select id from pg_temp.proposed_sites where code='TAMARA');
  other uuid := (select id from pg_temp.proposed_sites where code='TAM3300');
  evidence jsonb := (select jsonb_agg(to_jsonb(s) order by site_id, label) from pg_temp.frozen_evidence s);
  zone_name text;
begin
  begin
    perform pg_temp.propose_tamara(other);
    raise exception 'TAM3300 must not qualify';
  exception when check_violation then null; end;
  begin
    insert into pg_temp.proposed_sites(code, active, time_zone) values ('tamara ', true, 'America/Los_Angeles');
    perform pg_temp.propose_tamara(target);
    raise exception 'Ambiguous property accepted';
  exception when check_violation then null; end;
  begin
    update pg_temp.proposed_sites set active=false where id=target;
    perform pg_temp.propose_tamara(target);
    raise exception 'Inactive property accepted';
  exception when check_violation then null; end;
  perform pg_temp.propose_tamara(target);
  begin
    perform pg_temp.propose_tamara(target);
    raise exception 'Changed predecessor accepted';
  exception when check_violation then null; end;
  select time_zone into strict zone_name from pg_temp.proposed_sites where id=target;
  if zone_name is distinct from 'America/Denver'
    or not exists (select 1 from pg_temp.proposed_sites where id=other and code='TAM3300' and time_zone='America/Los_Angeles')
    or evidence is distinct from (select jsonb_agg(to_jsonb(s) order by site_id, label) from pg_temp.frozen_evidence s)
    or exists (select 1 from pg_temp.frozen_evidence where occurred_at at time zone time_zone <> timestamp '2026-12-27 23:15')
    then raise exception 'Proposed change crossed a site or snapshot boundary'; end if;
  if exists (
    select 1 from (values
      ('2026-12-28 07:15Z'::timestamptz, timestamp '2026-12-28 00:15'),
      ('2026-03-08 08:59Z'::timestamptz, timestamp '2026-03-08 01:59'),
      ('2026-03-08 09:00Z'::timestamptz, timestamp '2026-03-08 03:00'),
      ('2026-11-01 07:30Z'::timestamptz, timestamp '2026-11-01 01:30'),
      ('2026-11-01 08:30Z'::timestamptz, timestamp '2026-11-01 01:30')
    ) cases(instant, expected) where instant at time zone zone_name is distinct from expected
  ) then raise exception 'Mountain service date or daylight-saving boundary mismatch'; end if;
end
$test$;
