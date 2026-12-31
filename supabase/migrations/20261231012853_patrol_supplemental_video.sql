begin;
-- Unknown length is supplemental evidence, never proof of a required visit.
-- Keep the original authorization, duty, size, stop limits, storage and retry checks.
do $supplement$
declare
  authorize regprocedure := 'public.service_begin_patrol_evidence_upload(uuid,uuid,text,text,text,bigint,integer,uuid,text)'::regprocedure;
  save_hit regprocedure := 'private.save_patrol_hit_before_continuity_v1(uuid,uuid,uuid,uuid,uuid,text,text,text,text,text,numeric,numeric,numeric,timestamptz,uuid,boolean)'::regprocedure;
  upload_source text;
  save_source text;
  length_rule constant text := 'or max_seconds is null or target_duration_seconds is null or target_duration_seconds not between 1 and max_seconds';
  count_rule constant text := $rule$select count(*) into stored_evidence_count from public.patrol_hit_evidence evidence where evidence.hit_id = saved_hit_id and evidence.status = 'stored'$rule$;
begin
  select pg_get_functiondef(oid) into upload_source from pg_proc
    where oid = authorize and prosecdef and provolatile = 'v' and proconfig = array['search_path=""'];
  select pg_get_functiondef(oid) into save_source from pg_proc
    where oid = save_hit and prosecdef and provolatile = 'v' and proconfig = array['search_path=""'];
  if coalesce(cardinality(string_to_array(upload_source,length_rule)),0) <> 2
     or coalesce(cardinality(string_to_array(save_source,count_rule)),0) <> 2 then
    raise check_violation using message = 'The reviewed patrol video or credit boundary changed.';
  end if;
  execute replace(save_source, count_rule, count_rule ||
    $rule$ and (evidence.media_kind = 'photo' or (evidence.media_kind = 'video' and evidence.duration_seconds between 1 and 3600))$rule$);
  execute replace(upload_source, length_rule,
    'or max_seconds is null or max_seconds < 1 or (target_duration_seconds is not null and target_duration_seconds not between 1 and max_seconds)');
end
$supplement$;
commit;
