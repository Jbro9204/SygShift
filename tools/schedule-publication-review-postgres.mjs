// Only imported by the disconnected patrol schedule lifecycle cluster.
// Build the prior acknowledgment records with the historical production writer.
export function testPublicationReview({ sql, read, migrationBody, seed, check, rejected, id, context, actor, guard, otherGuard,
  sourceSchedule, sourceShift, postA, protectedSnapshot, materialize, newShiftFor }) {
  const legacy = read('supabase/migrations/20260810180000_employee_action_center.sql')
  const migration = read('supabase/migrations/20261224132708_schedule_publication_review.sql')
  sql(`alter table public.employees add column employment_type text not null default 'hourly';
    alter table public.events add column name text;
    create table public.announcements(id uuid primary key,shift_id uuid references public.shifts(id),
      published_at timestamptz,expires_at timestamptz,kind text);
    create function public.has_mfa() returns boolean language sql stable as $$select current_setting('fixture.mfa',true)='true'$$;
    ${legacy.slice(legacy.indexOf('create table public.schedule_acknowledgments'), legacy.indexOf('create trigger schedule_acknowledgments_updated_at'))}
    ${legacy.slice(legacy.indexOf('create or replace function private.create_schedule_acknowledgments'), legacy.indexOf('-- One query supplies a concise employee action queue'))}`)
  seed({ secondClient:true, started:true, punchedEvening:true })
  const extract = (file, name) => {
    const source = read('supabase/migrations/' + file + '.sql')
    const begin = source.indexOf('create or replace function private.' + name + '(')
    if (begin < 0) throw Error('Missing fixture function: ' + name)
    return source.slice(begin,source.indexOf('$$;',begin)+3)
  }
  sql(context() + `
    alter table public.events add column location_name text;
    alter table public.employees add column preferred_name text;
    alter table public.time_events add column kind text default 'clock_in';
    update public.employees set first_name='Test',last_name='McTester' where id='${otherGuard}';
    insert into public.time_events(id,employee_id,shift_id,occurred_at,kind)
    select md5('attendance-'||n)::uuid,'${otherGuard}','${id(51)}',starts_at+make_interval(secs=>(array[1472,1617,1761,1882,1934,2067])[n]),
      (array['clock_in','break_start','break_end','clock_out','clock_in','clock_out'])[n]
    from public.shifts cross join generate_series(1,6) n where id='${id(51)}';
    ${extract('20260906154620_dispatch_primary_shift_timekeeping','shift_assignment_type')}
    ${extract('20260903132400_concurrent_dispatch_phone_duty','assignment_overlap_conflict')}
    insert into public.employees(id,first_name,last_name,status,time_zone)
      select md5(i::text)::uuid,'QA','Guard '||i,'active','America/Denver' from generate_series(1,25) i;
    insert into public.shifts(id,schedule_id,post_id,starts_at,ends_at,time_zone,created_by)
      select md5('slot'||i)::uuid,'${sourceSchedule}','${postA}',now()+make_interval(mins=>30*i),
        now()+make_interval(mins=>30*i+20),'America/Denver','${actor}' from generate_series(1,250) i;
    insert into public.shift_assignments(shift_id,employee_id,status,assigned_by)
      select md5('slot'||i)::uuid,md5((1+i%25)::text)::uuid,'assigned','${actor}' from generate_series(1,250) i;
    select private.create_schedule_acknowledgments('${sourceSchedule}');
    update public.schedule_acknowledgments set status='acknowledged',viewed_at=now(),acknowledged_at=now() where employee_id='${guard}';
    update public.schedule_acknowledgments set status='viewed',viewed_at=now() where employee_id='${otherGuard}';`)
  const acks = (condition='true') => sql(`select jsonb_agg(to_jsonb(a) order by a.id) from public.schedule_acknowledgments a where ${condition}`)
  const original = acks()
  check(JSON.parse(original).length,27,'Set up the previous 27 pending, viewed and completed reviews')
  const existing = protectedSnapshot()
  sql(`begin;\n${migrationBody(migration)}\nrollback;`)
  check(sql("select to_regprocedure('public.get_schedule_publish_impact_v1(uuid,uuid)') is null"),'t','Rehearsal rolls back')
  sql(migration)
  const enforcement = read('supabase/migrations/20261224214522_enforce_reviewed_publication.sql')
  sql(`begin;\n${migrationBody(enforcement)}\nrollback;`)
  sql(enforcement)
  const windows = read('supabase/migrations/20261225020000_schedule_review_windows_and_overlap.sql')
  sql(`begin;\n${migrationBody(windows)}\nrollback;`)
  check(sql("select to_regprocedure('private.publication_windows_v1(jsonb,jsonb)') is null"),'t','Window migration rehearsal rolls back')
  sql(windows)
  const sequence = read('supabase/migrations/20261225160200_schedule_publication_sequence.sql')
  const loadRoutine = (file, signature, delimiter) => {
    const raw = read('supabase/migrations/' + file + '.sql')
    const from = raw.indexOf(signature)
    const to = raw.indexOf(delimiter + ';', from)
    if (from < 0 || to < from) throw new Error('Missing publication fixture routine: ' + signature)
    return raw.slice(from, to + delimiter.length + 1)
  }
  sql([
    loadRoutine('20260925175035_explicit_employee_time_zone_and_misty_repair','create or replace function public.get_weekly_schedule_payload(', '$function$')
      .replace('public.get_weekly_schedule_payload(', 'public.get_weekly_schedule_payload_unversioned_20261026('),
    loadRoutine('20261222183424_schedule_published_view','create function private.published_weekly_schedule_payload(', '$function$'),
    loadRoutine('20260802103000_scheduler_manual_notifications_and_week_copy','create or replace function public.queue_schedule_published_notification(', '$$'),
    loadRoutine('20260909220000_employee_writeup_and_signature_delivery','create or replace function public.service_claim_notification_batch(', '$$')
      .replace('public.service_claim_notification_batch(', 'private.service_claim_notification_batch_pre_call_off('),
    loadRoutine('20261221164001_scheduled_overtime_alignment','create or replace function public.get_scheduled_overtime_forecast(', '$$'),
    'alter table public.schedules add constraint schedules_week_revision_unique unique(week_starts_on,revision);',
  ].join('\n'))
  sql(`begin;\n${migrationBody(sequence)}\nrollback;`)
  check(sql("select to_regprocedure('private.schedule_draft_content_v1(uuid)') is null"), 't', 'Sequence rehearsal rolls back')
  sql(sequence)
  check(sql("select count(*) from public.schedules where publication_revision is not null"),'0','No historical renumbering')
  check(acks(),original,'Sequence migration leaves pending and completed reviews alone')
  check(sql("select array_length(string_to_array(prosrc,'coalesce(schedule.publication_revision,schedule.revision)'),1) from pg_proc where oid='private.service_claim_notification_batch_pre_call_off(integer)'::regprocedure"),'3','Both text and HTML notices use the public revision')
  check(sql(`select count(*) from public.time_events where employee_id='${otherGuard}' and shift_id='${id(51)}'`),'6','Edited guard has a break and two completed time segments')
  // Exercise the real conflict lookup on every copied assignment in both
  // publication and rebase. The isolated cluster has no production triggers.
  sql(`create function private.validate_fixture_overlap() returns trigger language plpgsql as $fn$
    begin
      if private.assignment_overlap_conflict(new.id,new.shift_id,new.employee_id) is not null then
        raise check_violation using message='Unexpected overlapping assignment.';
      end if;
      return new;
    end $fn$;
    create trigger validate_fixture_overlap before insert on public.shift_assignments
      for each row execute function private.validate_fixture_overlap();`)
  for (const role of ['anon', 'authenticated', 'service_role']) {
    for (const endpoint of ['publish_schedule_draft(uuid)', 'publish_employee_schedule_slice(uuid,uuid)']) {
      check(sql(`select has_function_privilege('${role}','public.${endpoint}','execute')`),'f',
        `${role} cannot publish without reviewing: ${endpoint}`)
    }
  }
  check(acks(),original,'Forward migration does not rewrite review history')
  check(protectedSnapshot(),existing,'Installing does not touch schedules, time, payroll or reports')
  const draft = materialize()
  const otherSlot = newShiftFor(draft,id(51))
  const selected = newShiftFor(draft)
  const impact = (week,person=null) => `public.get_schedule_publish_impact_v1('${week}',${person ? "'"+person+"'" : 'null'})`
  const preview = (week,person=null) => JSON.parse(sql(context()+'select '+impact(week,person)))
  rejected(context()+`set local role authenticated; perform public.publish_schedule_draft('${draft}');`, '42501')
  rejected(context()+`set local role authenticated; perform public.publish_employee_schedule_slice('${draft}','${otherGuard}');`, '42501')
  rejected(context(guard)+`perform ${impact(draft)};`,'42501')
  rejected(context(actor,false)+`perform ${impact(draft)};`,'42501')
  const unchanged = preview(draft,otherGuard)
  check([unchanged.affected,unchanged.reviews,unchanged.unchanged,unchanged.expectedPeople],[0,0,27,undefined],'Exact prior reviews survive revision-key churn')
  sql(`update public.shifts set ends_at=ends_at+interval '20 minutes' where id='${otherSlot}';
    update public.shifts set notes='Unrelated draft instruction' where id='${selected}';`)
  const extraPreview = preview(draft,otherGuard).people[0]
  check(Date.parse(extraPreview.draftWindows[0].endsAt)-Date.parse(extraPreview.liveWindows[0].endsAt),20*60_000,'Preview shows a twenty-minute extension')
  // Reproduce the six-punch incident's 18:00–20:45 local window and 21:00
  // revision in the active fixture week, independent of the runner's time zone.
  sql(`update public.shifts set ends_at=starts_at+interval '3 hours' where id='${otherSlot}';`)
  const scoped = preview(draft,otherGuard)
  check([scoped.affected,scoped.reviews,scoped.unchanged,scoped.changed],[1,1,26,1],'Preview reflects employee scope and changes, not unrelated edits')
  const [person] = scoped.people
  check([person.name,person.liveWindows.length,person.draftWindows.length],['Test McTester',1,1],'Exact guard and changed windows only')
  check(Date.parse(person.draftWindows[0].endsAt)-Date.parse(person.liveWindows[0].endsAt),15*60_000,'Preview shows the actual changed end time')
  const clock = new Intl.DateTimeFormat('en-GB', { timeZone:'America/Denver',hour:'2-digit',minute:'2-digit' })
  check([person.liveWindows[0].startsAt, person.liveWindows[0].endsAt, person.draftWindows[0].endsAt]
    .map(instant=>clock.format(new Date(instant))),['18:00','20:45','21:00'],'McTester scope and exact local times')
  check(person.draftWindows[0].timeZone,'America/Denver','Preview preserves the saved zone')
  check(JSON.stringify(scoped).includes('Unrelated draft instruction'),false,'Only safe fields in scoped preview')
  check(preview(draft).affected,2,'Full-week review includes both draft changes')
  const employeePublish = token => `public.publish_employee_schedule_slice_v2('${draft}','${otherGuard}','${token}')`
  rejected(context()+`perform ${employeePublish(unchanged.token)};`,'23514')
  rejected(context()+`perform public.publish_employee_schedule_slice_v2('${draft}',null,'${scoped.token}');`,'23514')
  rejected(context()+`perform public.publish_schedule_draft_v2('${draft}','${scoped.token}');`,'23514')
  rejected(context(guard)+`perform ${employeePublish(scoped.token)};`,'42501')
  check(acks(),original,'Canceled, stale, wrong-scope and unauthorized reviews cause no changes')
  const unaffected = `employee_id<>'${otherGuard}'`
  const before = acks(unaffected)
  const next = JSON.parse(sql(context()+`set role authenticated; set statement_timeout='8s'; select ${employeePublish(scoped.token)};`))
  check(next.status,'draft','Employee publication returns the rebased working draft')
  check(sql("select publication_revision from public.schedules where status='published'"),'2','Employee publish increments the publication number by one')
  check(sql(`select schedule_revision from public.schedule_acknowledgments where status='pending' and employee_id='${otherGuard}'`),'2','McTester receives the sequential publication number')
  check(sql("select count(*) from public.shifts s join public.schedules w on w.id=s.schedule_id join public.shift_assignments a on a.shift_id=s.id where w.status='published' and s.canceled_at is null and a.canceled_at is null"),'252','All staffed assignments retained')
  check(sql(`select count(*) from public.shifts s join public.schedules w on w.id=s.schedule_id
    where w.status='published' and s.canceled_at is null and s.is_open and s.ends_at=(select ends_at from public.shifts where id='${id(51)}')`),'1','Scoped move keeps the prior coverage window open until the team publishes coverage')
  check(sql("select count(*) from public.shifts s join public.schedules w on w.id=s.schedule_id where w.status='published' and s.notes='Unrelated draft instruction'"),'0','No other draft instruction leaked')
  check(acks(unaffected),before,'All 26 unaffected reviews, including the original signature, are byte-for-byte unchanged')
  check(sql(`select string_agg(status,',' order by schedule_revision) from public.schedule_acknowledgments where employee_id='${otherGuard}'`),'superseded,pending','Viewed schedule superseded once for a changed shift')
  check(protectedSnapshot(),existing,'Scoped publication leaves evidence, original assignments, punches and payroll intact')
  rejected(context()+`perform ${employeePublish(scoped.token)};`,'23514')
  check(sql(`select count(*) from public.schedule_acknowledgments where employee_id='${otherGuard}' and status='pending'`),'1','Retry does not create another pending acknowledgment')
  sql('drop trigger validate_fixture_overlap on public.shift_assignments;')
  const final = preview(next.id)
  check([final.affected,final.reviews,final.changed],[1,1,1],'Instruction update still exists in the rebased draft')
  sql(context()+`set role authenticated; select public.publish_schedule_draft_v2('${next.id}','${final.token}');`)
  check(sql("select publication_revision from public.schedules where status='published'"),'3','Full publish also advances by one')
  check(sql(`select count(*) from public.schedule_acknowledgments where employee_id='${guard}' and status='superseded' and acknowledged_at is not null`),'1','Prior confirmation retained, not transferred to a changed assignment')
  check(sql(`select count(*) from public.schedule_acknowledgments where employee_id='${guard}' and status='pending' and acknowledged_at is null`),'1','Changed duty requires exactly one new confirmation')
  const removal = materialize()
  sql(`update public.shifts set canceled_at=now() where schedule_id='${removal}' and post_id<>'${postA}'`)
  const removalPlan = preview(removal)
  check([removalPlan.removed,removalPlan.reviews],[1,0],'Removing the last assignment requires no acknowledgment of a missing shift')
  sql(context()+`select public.publish_schedule_draft_v2('${removal}','${removalPlan.token}');`)
  check(sql(`select count(*) from public.schedule_acknowledgments where employee_id='${otherGuard}' and status<>'superseded'`),'0','No stranded review after final removal')
  const identical = materialize()
  const unchangedAcks = acks()
  const sameToken = preview(identical,guard).token
  const closed = JSON.parse(sql(context()+`set role authenticated; select public.publish_employee_schedule_slice_v2('${identical}','${guard}','${sameToken}');`))
  check(closed.status,'published','An identical working rebase closes immediately')
  check(closed.publication_revision,5,'Copies never consume a publication number')
  check(sql("select count(*) from public.schedules where status='draft'"),'0','No dangling working draft')
  check(acks(),unchangedAcks,'Unchanged assignments do not replace existing acknowledgments')
  const openDraft = materialize()
  sql(`insert into public.shifts(schedule_id,post_id,starts_at,ends_at,time_zone,created_by,is_open)
    values('${openDraft}','${postA}',now()+interval '4 days',now()+interval '4 days 1 hour','America/Denver','${actor}',true)`)
  const openToken = preview(openDraft,guard).token
  const retained = JSON.parse(sql(context()+`set role authenticated; select public.publish_employee_schedule_slice_v2('${openDraft}','${guard}','${openToken}');`))
  check(retained.status,'draft','New unassigned coverage is a real unpublished change')
  check(sql(`select count(*) from public.shifts where schedule_id='${retained.id}' and is_open and canceled_at is null`)>0,true,'The open block remains editable')
  check(acks(),unchangedAcks,'Unrelated open coverage cannot reset employee acknowledgments')
  check(protectedSnapshot(),existing,'Repeated publications leave historical evidence, punches and payroll intact')
  sql('alter table public.time_events drop column kind;')
}
