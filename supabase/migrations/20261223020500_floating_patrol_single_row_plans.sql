-- These helpers return at most one row per exact employee and shift.
-- Correct the planner's 1000 x 1000 default; no predicate, role, timeout,
-- executable function body or data changes.
begin;
set local lock_timeout = '3s';
set local statement_timeout = '15s';

alter function private.floating_patrol_shift_v1(uuid,uuid) rows 1;
alter function private.floating_patrol_post_assignment_v1(uuid,timestamptz,boolean) rows 1;
alter function private.floating_patrol_scope_state_v1(uuid,uuid) rows 1;

commit;
