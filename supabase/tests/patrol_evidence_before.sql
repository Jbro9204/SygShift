create function pg_temp.authorize(kind text, mime text, bytes bigint, duration integer default null,
  request uuid default gen_random_uuid(), hit uuid default null, filename text default '603.jpg',
  actor uuid default '10000000-0000-4000-8000-000000000001') returns jsonb language sql as $$
  select public.service_begin_patrol_evidence_upload(actor,coalesce(hit,(select id from public.patrol_hits order by id limit 1)),
    kind,filename,mime,bytes,duration,request,'synthetic')
$$;
do $$
declare mime text;
begin
  foreach mime in array array['image/jpeg','image/png','image/webp'] loop
    begin
      perform pg_temp.authorize('photo',mime,512);
      raise exception 'Expected historical photo rejection';
    exception when sqlstate '22023' then
      assert sqlerrm = 'Choose an approved photo or video.';
    end;
  end loop;
  assert not exists (select 1 from public.patrol_hit_evidence);
end $$;
