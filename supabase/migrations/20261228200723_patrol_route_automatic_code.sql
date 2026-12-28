begin;
set local lock_timeout='2s';
set local statement_timeout='10s';

-- Keep the installed, permission-checked writer and the original payload digest.
-- Reserve a code only for a new request, after replay and version validation.
do $patch$
declare
  writer regprocedure := 'public.save_patrol_route(jsonb)'::regprocedure;
  definition text := pg_get_functiondef(writer);
  anchor text := '  saved_route_id := private.save_patrol_route_version_body_v1(target_route);';
begin
  if not exists(select from pg_proc where oid=writer and prosecdef and provolatile='v'
    and encode(sha256(convert_to(replace(prosrc,chr(13),''),'UTF8')),'hex')
      ='3500aa73f4867a0ee4b109617d0bb6d3270247581a1b5913a0ac0224728b74be')
    or cardinality(string_to_array(definition,anchor))<>2 then
    raise check_violation using message='Unexpected patrol route save definition.';
  end if;
  execute replace(definition,anchor,$code$
  if requested_route_id is null then
    -- A single transaction lock also covers cross-stem collisions:
    -- a second "Hill" and the first "Hill 2" both want hill-2.
    -- Existing explicit-code clients participate in the same reservation.
    perform pg_advisory_xact_lock(hashtextextended('patrol:route-code-allocation',0));
    if target_route -> 'autoCode' = 'true'::jsonb or nullif(btrim(target_route->>'code'),'') is null then
      declare
        stem text;
        candidate text;
        suffix text;
        ordinal bigint := 1;
      begin
        stem := btrim(regexp_replace(translate(coalesce(target_route->>'name',''),
          'ABCDEFGHIJKLMNOPQRSTUVWXYZ','abcdefghijklmnopqrstuvwxyz') collate "C",'[^a-z0-9]+','-','g'),'-');
        stem := rtrim(left(stem,63),'-');
        if length(stem)<2 then stem := 'patrol'; end if;
        candidate := stem;
        while exists(select from public.patrol_routes r where r.code=candidate) loop
          ordinal := ordinal+1;
          suffix := '-'||ordinal::text;
          candidate := rtrim(left(stem,63-length(suffix)),'-')||suffix;
        end loop;
        target_route := jsonb_set(target_route,'{code}',to_jsonb(candidate));
      end;
    end if;
  elsif not exists(select from public.patrol_routes r where r.id=requested_route_id
      and r.code=lower(btrim(target_route->>'code'))) then
    raise invalid_parameter_value using message='The saved patrol route code cannot be changed. Reload the route.';
  end if;
$code$||anchor);
end
$patch$;
commit;
