begin;
set local lock_timeout = '3s';
set local statement_timeout = '30s';

-- Employee publication copies both the live snapshot and the working draft.
-- Its normal capacity trigger checks overlaps for EACH assignment. The type
-- lookup is a direct read of a field already selected on both shifts. Avoid
-- repeatedly querying those rows and let the planner bound active intervals
-- by the indexed endpoints. Keep the original half-open predicate, checks,
-- locks, authorization and trigger order; no timeout increase or exemption.
do $overlap$
declare
  fn text;
  accessor text;
  overlap constant text := $predicate$tstzrange(shift.starts_at, shift.ends_at, '[)') && tstzrange(target_shift.starts_at, target_shift.ends_at, '[)')$predicate$;
begin
  select regexp_replace(p.prosrc,'[[:space:]]','','g') into strict accessor
    from pg_proc p where p.oid='private.shift_assignment_type(uuid)'::regprocedure;
  select pg_get_functiondef(p.oid) into strict fn from pg_proc p
    where p.oid='private.assignment_overlap_conflict(uuid,uuid,uuid)'::regprocedure
      and p.prosecdef and p.provolatile='s';
  if accessor is distinct from 'selectshift.assignment_typefrompublic.shiftsshiftwhereshift.id=target_shift_id'
    or strpos(fn,overlap)=0
    or strpos(fn,'private.shift_assignment_type(shift.id)')=0
    or strpos(fn,'private.shift_assignment_type(target_shift.id)')=0
    or strpos(fn,'target_schedule.previous_revision_id')=0 then
    raise exception 'Unexpected assignment overlap contract. Review the current deployment.';
  end if;
  fn := replace(fn,'private.shift_assignment_type(shift.id)','shift.assignment_type');
  fn := replace(fn,'private.shift_assignment_type(target_shift.id)','target_shift.assignment_type');
  execute replace(fn,overlap,'shift.starts_at < target_shift.ends_at and shift.ends_at > target_shift.starts_at and '||overlap);
end
$overlap$;

-- Compare the exact same assignment multisets used for the publication proof.
-- Return only display data, not notes, personnel IDs or private snapshots.
-- Show old and new windows separately: rearranged assignments need not have
-- a one-to-one pairing. Preserve multiplicity for simultaneous assignments.
create function private.publication_windows_v1(source_items jsonb, other_items jsonb)
returns jsonb language sql immutable security invoker set search_path=''
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'startsAt',x->1,'endsAt',x->2,'timeZone',x->0->>'timeZone',
    'location',coalesce(nullif(concat_ws(' / ',x->0->>'siteName',coalesce(x->0->>'postName',x->0->>'eventName')),''),'Scheduled shift'),
    'armed',x->0->'requiresArmed','overtime',x->0->'isOvertime','workType',x->6
  ) order by x->1,x->2,x),'[]'::jsonb)
  from (
    select value from jsonb_array_elements(source_items)
    except all select value from jsonb_array_elements(other_items)
  ) changed(x)
$$;
revoke all on function private.publication_windows_v1(jsonb,jsonb) from public,anon,authenticated,service_role;

-- Replace correlated, repeated snapshot comparisons with a single materialized
-- acknowledgment set for this week. Preview and write use one token and plan.
do $plan$
declare
  fn text := replace(pg_get_functiondef('private.schedule_publication_plan_v1(uuid,uuid)'::regprocedure),E'\r\n',E'\n');
  header constant text := '  ), diff as materialized (';
  review constant text := $old$d.eligible and not exists (
        select 1 from public.schedule_acknowledgments a
        where a.week_starts_on=draft.week_starts_on and a.status<>'superseded'
          and a.employee_id=d.employee_id and private.assignment_meaning_v1(a.shifts_snapshot)=d.meaning
      ) as needs_review$old$;
  person constant text := $old$'review',coalesce(needs_review,false)$old$;
begin
  if strpos(fn,header)=0 or strpos(fn,review)=0 or strpos(fn,person)=0
    or strpos(fn,'public.has_mfa()')=0 or strpos(fn,'private.can_manage_schedule_drafts()')=0 then
    raise exception 'Unexpected schedule publication plan. No change applied.';
  end if;
  fn:=replace(fn,header,$new$  ), prior_reviews as materialized (
    select a.employee_id,private.assignment_meaning_v1(a.shifts_snapshot) as meaning
      from public.schedule_acknowledgments a
      where a.week_starts_on=draft.week_starts_on and a.status<>'superseded'
  ), diff as materialized ($new$);
  fn:=replace(fn,review,$new$d.eligible and not exists (
        select 1 from prior_reviews a where a.employee_id=d.employee_id and a.meaning=d.meaning
      ) as needs_review$new$);
  fn:=replace(fn,person,person||$new$,
      'liveWindows',private.publication_windows_v1(old,proposed),
      'draftWindows',private.publication_windows_v1(proposed,old)$new$);
  execute fn;
end
$plan$;

-- These short, nested plans run repeatedly under a bounded request budget.
-- Keep JIT compilation overhead scoped out of the preview / commit paths only.
alter function private.schedule_publication_plan_v1(uuid,uuid) set jit = off;
alter function private.publish_reviewed_schedule_v1(uuid,uuid,text) set jit = off;
notify pgrst, 'reload schema';
commit;
