-- SygShift-owned #67 proposal. Isolated PostgreSQL fixtures only; NOT an
-- activation. Rehearse in one transaction after the Sygilant preservation
-- functions. Neither half establishes provider retention or restore safety.
begin;
set local lock_timeout='3s';
set local statement_timeout='20s';

do $prerequisite$
begin
  if to_regprocedure('private.sygilant_preservation_bindings_ready_v1()') is null
    or to_regprocedure('private.sygilant_preservation_guard_v1()') is null
    or to_regprocedure('private.sygilant_preserve_checkpoint_v1()') is null
  then raise exception 'Sygilant preservation prerequisite missing'; end if;
  if exists(select from private.sygilant_shift_preservations) then
    raise exception 'Preservation reconciliation required';
  end if;
end;
$prerequisite$;

create trigger sy_preserve_checkpoint after insert on public.patrol_hits
  for each row execute function private.sygilant_preserve_checkpoint_v1();
create trigger sy_preserve_delete before delete on public.patrol_hits
  for each row execute function private.sygilant_preservation_guard_v1('checkpoint','id');
create trigger sy_preserve_identity before update of id,assignment_id on public.patrol_hits
  for each row when ((old.id is not null and old.id is distinct from new.id)
    or (old.assignment_id is not null and old.assignment_id is distinct from new.assignment_id))
  execute function private.sygilant_preservation_guard_v1('checkpoint','id');
create trigger sy_preserve_delete before delete on public.patrol_hit_evidence
  for each row execute function private.sygilant_preservation_guard_v1('checkpoint','hit_id');
create trigger sy_preserve_identity before update of hit_id,id,bucket_name,object_key,sha256_checksum,deleted_at,status on public.patrol_hit_evidence
  for each row when ((old.hit_id is not null and old.hit_id is distinct from new.hit_id)
    or (old.id is not null and old.id is distinct from new.id)
    or (old.bucket_name is not null and old.bucket_name is distinct from new.bucket_name)
    or (old.object_key is not null and old.object_key is distinct from new.object_key)
    or (old.sha256_checksum is not null and old.sha256_checksum is distinct from new.sha256_checksum)
    or (old.deleted_at is null and new.deleted_at is not null)
    or (new.status='deleted' and old.status<>'deleted'))
  execute function private.sygilant_preservation_guard_v1('checkpoint','hit_id');

do $verify$
begin
  if private.sygilant_preservation_bindings_ready_v1() is not true then
    raise exception 'Incomplete SygShift preservation hooks';
  end if;
end;
$verify$;
rollback;
