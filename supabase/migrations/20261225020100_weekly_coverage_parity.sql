begin;
set local lock_timeout = '3s';
set local statement_timeout = '30s';

-- The roster had returned an empty review whenever no draft existed. Evaluate
-- the same already-authorized week in both states. Retain all site, credential,
-- leave, override, MFA and role checks, including inheritance rules.
do $roster$
declare
  fn text := pg_get_functiondef('public.get_scheduler_roster_v1(date,uuid,uuid,uuid,date[],time,time,boolean,text,text,boolean,boolean)'::regprocedure);
  prior constant text := $old$if roster.status='draft' and site_key is null and target_shift_id is null and not editing then$old$;
begin
  if strpos(fn,'public.has_mfa()')=0 or strpos(fn,'private.scheduler_candidate_checks_v1(')=0
    or length(fn)-length(replace(fn,prior,''))<>length(prior) then
    raise exception 'Expected a single weekly coverage check. Review the installed roster.';
  end if;
  execute replace(fn,prior,$new$if roster.status in ('draft','published') and site_key is null and target_shift_id is null and not editing then$new$);
end
$roster$;

notify pgrst, 'reload schema';
commit;
