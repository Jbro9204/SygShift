begin;
-- Proposal only. Do not replay historical migrations or rewrite saved observations.
set local lock_timeout = '2s';
set local statement_timeout = '10s';

do $install$
declare
  writer regprocedure := 'private.save_patrol_hit_before_continuity_v1(uuid,uuid,uuid,uuid,uuid,text,text,text,text,text,numeric,numeric,numeric,timestamptz,uuid,boolean)'::regprocedure;
  reader regprocedure := 'private.get_patrol_workspace_before_continuity_v1()'::regprocedure;
  save_body text;
  read_body text;
  required_anchor constant text := '    if obligation_record.minimum_spacing_minutes is not null then';
  time_anchor constant text := $time$    'actor', jsonb_build_object($time$;
  hit_anchor constant text := $hit$            'submittedAt', hit.submitted_at,$hit$;
begin
  -- Patch only the reviewed observation writer and workspace projection. Keep
  -- the public continuity wrappers, permission checks, signatures and ACLs.
  select pg_get_functiondef(p.oid) into save_body from pg_proc p
    where p.oid = writer and p.prosecdef and p.provolatile = 'v' and p.proconfig = array['search_path=""']
      and encode(sha256(convert_to(replace(p.prosrc,chr(13),''),'UTF8')),'hex')
        = '9015129d1d371b67cc80b16674d2b97fd8b702c3371062f66c1d551c4a44ea5e';
  select pg_get_functiondef(p.oid) into read_body from pg_proc p
    where p.oid = reader and p.prosecdef and p.provolatile = 'v' and p.proconfig = array['search_path=""']
      and encode(sha256(convert_to(replace(p.prosrc,chr(13),''),'UTF8')),'hex')
        = '0b5acc7a529b4913653b1c47e1e91d212f9d46cd3a1386484b8d979154526dc5';
  if save_body is null or read_body is null
     or cardinality(string_to_array(save_body,required_anchor)) <> 2
     or cardinality(string_to_array(read_body,time_anchor)) <> 2
     or cardinality(string_to_array(read_body,hit_anchor)) <> 2 then
    raise check_violation using message = 'The reviewed patrol checkpoint writer or workspace changed.';
  end if;

  -- Inside the required-only submit branch, after locking the obligation
  -- and restoring the original observation of an existing draft. now() is
  -- also the trusted submitted_at value. A failed submit rolls back its edits.
  execute replace(save_body,required_anchor,$window$
    if not coalesce(isfinite(obligation_record.due_start_at),false)
       or now() < obligation_record.due_start_at then
      raise invalid_parameter_value using message = 'The required checkpoint is not open yet.';
    end if;
    if not coalesce(isfinite(target_client_recorded_at),false)
       or target_client_recorded_at < obligation_record.due_start_at then
      raise invalid_parameter_value using message = 'This checkpoint needs an original observation at or after the window opens. Keep the draft and contact Dispatch.';
    end if;
$window$ || required_anchor);

  -- Only the original officer receives their draft's observation time.
  -- Never substitute creation/upload time or disclose location coordinates.
  read_body := replace(read_body,time_anchor,$clock$    'serverTimestamp', now(),
$clock$ || time_anchor);
  execute replace(read_body,hit_anchor,hit_anchor || $observation$
            'clientRecordedAt', case when hit.status = 'draft' and hit.classification = 'required'
              and hit.submitted_by = actor_id and isfinite(hit.client_recorded_at)
              then hit.client_recorded_at end,$observation$);
end
$install$;

commit;
