do $$
begin
  if current_database()<>'sygshift_timecard_write_fixture'
    or inet_server_addr() is distinct from inet '127.0.0.1'
    or current_setting('sygshift.test_fixture',true) is distinct from 'time_correction_permission_isolated'
    then raise exception 'Disposable timecard fixture required'; end if;
end
$$;
alter table public.time_events add column work_type text, add column payroll_category text;
alter table public.time_event_occurrence_overrides add column original_shift_id uuid, add column reason text, add column created_by uuid;
alter table public.time_event_shift_overrides add column reason text, add column created_by uuid;
create table public.shift_assignments(employee_id uuid,shift_id uuid,status text,canceled_at timestamptz);
create table public.events(id uuid,name text,location_name text);
alter table public.posts add column name text;
alter table public.sites add column name text;
-- Install reconciliation here.
do $$
begin
  assert private.get_timekeeping_review_operations_base(current_date,current_date)->>'paidMinutes'='0';
end
$$;
do $$
declare
  subject uuid := (select id from public.employees where username='fixture7');
  second_worker uuid := (select id from public.employees where username='fixture8');
  actor uuid := private.current_employee_id();
  old_version uuid := gen_random_uuid();
  current_version uuid := gen_random_uuid();
  prior_site uuid := gen_random_uuid();
  new_site uuid := gen_random_uuid();
  opening uuid := gen_random_uuid();
  first_shift uuid := gen_random_uuid();
  next_shift uuid := gen_random_uuid();
  revision uuid := gen_random_uuid();
  prior_out uuid := gen_random_uuid();
  later_out uuid := gen_random_uuid();
  other_punch uuid := gen_random_uuid();
  stamp timestamptz := '2026-12-20 18:00 America/Denver';
  jwt text := current_setting('request.jwt.claims');
begin
  assert actor is not null;
  assert not has_function_privilege('anon','public.restore_timecard_punch(uuid,timestamptz,uuid,timestamptz,text)','EXECUTE');
  assert not has_function_privilege('authenticated','private.repair_timecard_punch(uuid,timestamptz,uuid,timestamptz,text,uuid,public.time_event_kind,boolean)','EXECUTE');
  insert into public.schedules values(old_version,'2026-12-20','superseded'),(current_version,'2026-12-20','published');
  insert into public.shifts(id,schedule_id,starts_at,ends_at,post_id) values
    (first_shift,current_version,stamp-interval '24 hours',stamp-interval '16 hours',prior_site),
    (next_shift,old_version,stamp,stamp+interval '13 hours',new_site),
    (revision,current_version,stamp,stamp+interval '13 hours',new_site);
  insert into public.shift_assignments(employee_id,shift_id,status)
    select subject,x,'assigned' from unnest(array[first_shift,next_shift,revision]) x;
  insert into public.time_events(id,employee_id,kind,recorded_at,source,idempotency_key,shift_id) values
    (opening,subject,'clock_in',stamp-interval '24 hours','web','initial-in',first_shift),
    (prior_out,subject,'clock_out',stamp-interval '16 hours','system','initial-out',first_shift),
    (other_punch,subject,'clock_in',stamp,'web','second-in',next_shift),
    (later_out,subject,'clock_out',stamp+interval '13 hours','system','second-out',revision);
  assert (select original_shift_id=next_shift from private.get_effective_time_events(subject) where id=later_out);
  perform public.supervisor_correct_time_event_checked(prior_out,null,null,true,'Test void for recovery',stamp-interval '16 hours','clock_out');
  assert (select original_shift_id=next_shift from private.get_effective_time_events(subject) where id=later_out);
  assert (select original_shift_id=next_shift from private.get_effective_time_events_bounded(subject,stamp-interval '36 hours',stamp+interval '24 hours') where id=later_out);
  -- Even with the opening on a prior revision, the second shift cannot
  -- close the first. It must remain paired with the correct opening.
  begin
    perform public.restore_timecard_punch(prior_out,stamp,first_shift,null,'Stale restore attempt');
    raise exception 'stale restore succeeded';
  exception when check_violation then assert sqlerrm like 'This punch changed%'; end;
  perform set_config('request.jwt.claims',(jwt::jsonb||'{"aal":"aal1"}')::text,true);
  begin
    perform public.restore_timecard_punch(prior_out,stamp-interval '16 hours',first_shift,null,'Not authorized');
    raise exception 'restored without MFA';
  exception when insufficient_privilege then null; end;
  perform set_config('request.jwt.claims',jwt,true);
  assert public.restore_timecard_punch(prior_out,stamp-interval '16 hours',first_shift,stamp-interval '12 hours','Confirmed later departure');
  assert (select voided from private.get_effective_time_events(subject) where id=prior_out);
  assert (select count(*)=1 from public.time_events where idempotency_key='timecard-restore:'||prior_out and recorded_at=stamp-interval '12 hours');
  begin
    perform public.restore_timecard_punch(prior_out,stamp-interval '16 hours',first_shift,null,'Duplicate recovery attempt');
    raise exception 'restored twice';
  exception when check_violation then assert sqlerrm like 'Check the employee%'; end;
  assert not exists(select 1 from private.get_effective_time_events(subject) where id=later_out and original_shift_id is distinct from next_shift);
  insert into public.time_events(id,employee_id,kind,recorded_at,source,idempotency_key)
    values(gen_random_uuid(),second_worker,'clock_in',stamp,'web','test-unassigned') returning id into other_punch;
  begin
    perform public.reconcile_timecard_punch(other_punch,stamp,null,null,'Not assigned to this guard',revision,'clock_in');
    raise exception 'linked other employee assignment';
  exception when check_violation then assert sqlerrm like 'Select an assigned%'; end;
  insert into public.shift_assignments values(second_worker,revision,'assigned',null);
  insert into public.posts(id,name) values(new_site,'Assigned test post');
  insert into public.time_event_location_overrides(time_event_id,location_name,time_zone,reason,created_by)
    values(other_punch,'Former location','America/Denver','Test other location',actor);
  assert public.reconcile_timecard_punch(other_punch,stamp,null,stamp+interval '1 minute','Verify assigned shift',revision,'clock_in');
  assert (select location_override_name='Assigned test post' from private.get_effective_time_events(second_worker) where id=other_punch);
  assert (select original_shift_id=revision and effective_at=stamp+interval '1 minute' from private.get_effective_time_events(second_worker) where id=other_punch);
  assert (select recorded_at=stamp and shift_id is null from public.time_events where id=other_punch);
  assert exists(select 1 from public.time_event_occurrence_overrides where time_event_id=other_punch and created_by=actor);
end
$$;
