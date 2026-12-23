-- Lightweight scaffolding around the actual workspace and publication procedures.
-- Do not supply a test property catalog through the legacy route directory.
alter table public.sites add column name text, add column code text;
alter table public.posts add column name text;
alter table private.patrol_schedule_continuity add column employee_id uuid;
create function private.get_patrol_workspace_before_continuity_v1() returns jsonb language sql as $$
  select '{"locations":[],"assignments":[],"scheduleCandidates":[]}'::jsonb
$$;
create function private.patrol_effective_shift_id_v1(uuid) returns uuid language sql as $$select null::uuid$$;
create function private.patrol_assignment_needs_schedule_review_v1(uuid) returns boolean language sql as $$select false$$;
create function private.patrol_assignment_shift_is_authorized_v1(uuid,uuid,uuid) returns boolean language sql as $$select false$$;
create function private.patrol_schedule_continuity_issues_v1() returns jsonb language sql as $$select '[]'::jsonb$$;
