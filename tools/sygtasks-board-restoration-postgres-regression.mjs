import assert from 'node:assert/strict'
import { execFile, spawn, spawnSync } from 'node:child_process'
import { once } from 'node:events'
import { randomUUID } from 'node:crypto'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import net from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { isolatedPostgresRuntime, startIsolatedPostgres, stopIsolatedPostgres } from './isolated-postgres-startup.mjs'

const environment = Object.fromEntries(Object.entries(process.env)
  .filter(([key]) => !/^(?:PG|DATABASE_URL|SUPABASE_)/iu.test(key)))
const { bin, extension } = isolatedPostgresRuntime({ platform: process.platform, environment })
const socket = net.createServer()
await new Promise((yes, no) => { socket.once('error', no); socket.listen(0, '127.0.0.1', yes) })
const port = socket.address().port
await new Promise(yes => socket.close(yes))
const psql = ['-X', '--no-password', '-h', '127.0.0.1', '-p', String(port), '-U', 'postgres', '-d', 'postgres', '-v', 'ON_ERROR_STOP=1', '-qAt']
const local = { encoding: 'utf8', env: environment, windowsHide: true, timeout: 45_000 }
function run(name, args, options = {}) {
  const result = spawnSync(join(bin, name + extension), args, {
    ...local, ...(name === 'pg_ctl' ? { stdio: 'ignore' } : {}), ...options,
  })
  assert.equal(result.status, 0, result.error?.message ?? result.stderr ?? result.stdout)
  return (result.stdout ?? '').trim()
}
const sql = input => run('psql', [...psql, '-f', '-'], { input })
const concurrent = input => promisify(execFile)(join(bin, 'psql' + extension), [...psql, '-c', input], local)
const read = file => readFileSync(new URL('../supabase/migrations/' + file, import.meta.url), 'utf8').replaceAll('\r\n', '\n')
function section(source, start, end) {
  const from = source.indexOf(start)
  const to = source.indexOf(end, from)
  assert(from >= 0 && to > from, 'Missing source boundary: ' + start)
  return source.slice(from, to)
}
const foundation = read('20260909010000_sygtasks_work_management_foundation.sql')
const privacy = read('20260910070000_secure_forgot_username_and_personal_board_privacy.sql')
const worklist = read('20260910100000_sygtasks_redesign_data_contract.sql')
const mutationScope = read('20260910120000_sygtasks_parent_scope_repair.sql')
const recurrence = read('20260912160000_sygtasks_recurring_work.sql')
const reminders = read('20260911020000_sygtasks_task_reminders.sql')
const migration = read('20261229170500_sygtasks_board_restoration.sql')
assert.match(migration, /^begin;[\s\S]+\ncommit;\s*$/u)
assert.deepEqual(migration.match(/^(?:begin|commit|rollback);/gimu), ['begin;', 'commit;'])
const [owner, manager, viewer, training, disabled, personal, team, company, backup, key] = Array.from({length: 10}, () => randomUUID())
const archivedAt = '2026-12-29T13:15:12.123456Z'
const signature = 'public.restore_sygtasks_board(uuid,integer,timestamptz,uuid)'
const guard = 'private.enforce_sygtasks_active_board_capacity()'
const restore = (actor, board, request = randomUUID(), version = 3, stamp = archivedAt) => `
  set role authenticated;
  set fixture.actor = '${actor}';
  select public.restore_sygtasks_board('${board}', ${version}, '${stamp}', '${request}');`
const create = () => `
  set role authenticated;
  set fixture.actor = '${owner}';
  select public.mutate_sygtasks('create_board','{"scope":"personal","name":"New board"}','${randomUUID()}');`
// Hold the creator lock until BOTH writers are queued, so serial execution
// cannot accidentally satisfy this test. Poll the local lock queue, not a
// guessed delay, and submit each synthetic request exactly once.
async function raceForLastSlot(first, second) {
  const holder = spawn(join(bin, 'psql' + extension), [...psql, '-f', '-'], local)
  const stopped = once(holder, 'close')
  const ready = once(holder.stdout, 'data')
  holder.stdin.write(`begin;
    select pg_advisory_xact_lock(hashtextextended(concat('sygtasks:capacity:', '${owner}'), 0));
    \\echo locked
  `)
  let attempts
  try {
    await Promise.race([ready, stopped.then(() => { throw new Error('Test capacity lock did not start') })])
    attempts = Promise.allSettled([concurrent(first), concurrent(second)])
    sql(`do $$
      declare deadline timestamptz := clock_timestamp() + interval '10 seconds';
      begin
        while (select count(*) from pg_locks where locktype='advisory' and not granted) < 2 loop
          if clock_timestamp() > deadline then raise exception 'Both writers must wait on the capacity lock'; end if;
          perform pg_sleep(0.01);
        end loop;
      end $$;`)
  } finally {
    holder.stdin.end('rollback;\n')
    await stopped
    if (attempts) await attempts
  }
  const results = await attempts
  assert.equal(results.filter(result => result.status === 'fulfilled').length, 1)
  assert.match(results.find(result => result.status === 'rejected').reason.stderr, /Archive an unused board/u)
  assert.equal(sql(`select count(*) from private.sygtasks_boards where created_by='${owner}' and archived_at is null;`), '250')
}
const fixture = `
create role anon;
create role authenticated;
create role service_role;
create schema private;
create schema auth;
create table public.employees(id uuid primary key, permissions text[], first_name text default 'Board',
  last_name text default 'Fixture', preferred_name text, username text default 'fixture', status text default 'active');
create table private.employee_accounts(employee_id uuid primary key, disabled_at timestamptz);
create table public.employee_notifications(id uuid primary key);
create table private.audit_events(auth_user_id uuid, employee_id uuid, request_id text, schema_name text,
  table_name text, operation text, row_id text, new_record jsonb);
create table private.training_accounts(employee_id uuid primary key);
create function private.current_employee_id() returns uuid language sql stable as $$
  select current_setting('fixture.actor', true)::uuid
$$;
create function auth.uid() returns uuid language sql stable as $$ select private.current_employee_id() $$;
create function auth.role() returns text language sql stable as $$ select current_setting('role') $$;
create function private.employee_effective_permissions(uuid) returns text[] language sql stable as $$
  select permissions from public.employees where id=$1
$$;
${section(foundation, 'create table private.sygtasks_boards (', 'create function private.sygtasks_signal_scope(')}
${section(privacy, 'create or replace function private.sygtasks_can_view_board(', 'create or replace function private.sygtasks_signal_scope(')}
${section(foundation, 'create function private.sygtasks_task_json(', 'create function public.mutate_sygtasks(')}
create function private.sygtasks_signal_scope(uuid,uuid) returns void language plpgsql as $$ begin return; end $$;
${section(foundation, 'create function public.mutate_sygtasks(', 'revoke all on function private.prevent_sygtasks_append_only_change(')}
${mutationScope}
${section(worklist, 'create function private.sygtasks_is_my_work(', 'create function public.create_sygtasks_task(')}
${section(privacy, 'create or replace function private.enforce_sygtasks_personal_board_owner_write()', 'create or replace function private.enforce_sygtasks_personal_relationship()')}
${section(recurrence, 'create table private.sygtasks_recurring_series (', 'create table private.sygtasks_recurring_occurrences (')}
${section(recurrence, 'create function private.stop_sygtasks_series_when_board_archived()', 'revoke all on function private.sygtasks_next_recurrence_date(')}
${section(reminders, 'create table private.sygtasks_task_reminders (', 'create index sygtasks_task_reminders_task_idx')}
insert into public.employees(id, permissions) values
 ('${owner}',array['apps.sygshift.access','tasks.view']),
 ('${manager}',array['apps.sygshift.access','tasks.manage']),
 ('${training}',array['apps.sygshift.access','tasks.manage']),
 ('${viewer}',array['apps.sygshift.access','tasks.view']),
 ('${disabled}',array['tasks.manage']);
insert into private.training_accounts values ('${training}');
insert into private.employee_accounts(employee_id) select id from public.employees;
insert into private.sygtasks_boards(id,name,scope,owner_employee_id,created_by,updated_by,version,archived_at)
select id::uuid, 'Archived test board', scope, '${owner}', '${owner}', '${owner}', 3, '${archivedAt}'
from (values ('${personal}','personal'), ('${team}','team'), ('${company}','company'), ('${backup}','team')) f(id,scope);
insert into private.sygtasks_board_memberships(board_id, employee_id, added_by) values ('${team}','${viewer}','${owner}');
insert into private.sygtasks_tasks(board_id,title,created_by,updated_by,archived_at) values
 ('${team}','Current','${owner}','${owner}',null), ('${team}','Archived','${owner}','${owner}','${archivedAt}');
insert into private.sygtasks_task_reminders(task_id,created_by,kind,recipient_scope,timing_kind,offset_minutes)
select id, '${owner}', 'reminder', 'self', 'relative', 10 from private.sygtasks_tasks;
insert into private.sygtasks_task_reminder_occurrences(reminder_id,recipient_employee_id,scheduled_for,state,cancelled_at,cancellation_reason)
select id, '${owner}', now(), 'cancelled', now(), 'test' from private.sygtasks_task_reminders;
insert into private.sygtasks_recurring_series(board_id,title,frequency,local_due_time,starts_on,next_occurrence_on,status,
  status_reason,created_by,updated_by,canceled_at) values ('${team}','Old work','daily','01:00',current_date,current_date,
  'canceled','board_archived','${owner}','${owner}',now());
insert into private.sygtasks_activity(board_id, actor_employee_id, action, entity_type, entity_id, client_request_id)
values ('${team}', '${owner}', 'board.archived', 'board', '${team}', gen_random_uuid());
`
const protectedTables = ['public.employee_notifications', ...['tasks','board_memberships','task_assignees',
  'task_watchers','comments','checklist_items','task_reminders','task_reminder_occurrences','recurring_series']
  .map(name => 'private.sygtasks_' + name)]
const snapshot = () => sql([...protectedTables.map(table =>
  'select jsonb_agg(to_jsonb(t) order by id) from ' + table + ' t;'),
  "select jsonb_agg(to_jsonb(t) order by id) from private.sygtasks_activity t where action <> 'board.restored';"].join('\n'))
const directory = mkdtempSync(join(tmpdir(), 'sygshift-board-restore-'))
// Exercise the two live reader contracts used by both applications. The
// confirmation timestamp passes through as text to retain sub-millisecond precision.
const workspace = (actor, includeArchived) => JSON.parse(sql(`
  set role authenticated;
  set fixture.actor='${actor}';
  select jsonb_build_object(
    'workspace', public.get_sygtasks_workspace('${team}', null, null, null, 5, ${includeArchived}),
    'list', public.get_sygtasks_worklist('board', '${team}', '', null, null, 1, 5, ${includeArchived})
  );`))
const data = join(directory, 'data')
let started = false
let priorError
try {
  run('initdb', ['-D', data, '-U', 'postgres', '--auth-local=trust', '--auth-host=trust', '--encoding=UTF8', '--locale=C'])
  startIsolatedPostgres({ data, directory, port, run, utc: true })
  started = true
  sql(fixture)
  const before = snapshot()
  const check = migration.replace(/commit;\s*$/u, restore(owner, personal) + '\nrollback;')
  assert.equal(sql(check + `
    select to_regprocedure('${signature}') is null
      and to_regprocedure('${guard}') is null
      and (select count(*) from private.sygtasks_boards where archived_at is not null)=4
      and not exists(select from private.audit_events)
      and not exists(select from private.sygtasks_action_requests);`).split(/\r?\n/u).at(-1), 't')
  assert.equal(snapshot(), before)
  sql(migration)
  const archived = workspace(manager, true)
  const reviewed = archived.list.boards.find(board => board.id === team)
  assert.equal(reviewed.archivedAt, archived.workspace.selectedBoard.archivedAt)
  assert.match(reviewed.archivedAt, /\.123456/u)
  assert.equal(reviewed.canManageBoard, true)
  assert.equal(archived.list.boards.some(board => board.id === personal), false)
  assert.equal(archived.list.tasks.length, 2)
  assert.equal(workspace(viewer, true).workspace.selectedBoard.canManageBoard, false)
  assert.equal(workspace(manager, false).list.boards.length, 0)
  assert.equal(sql(`select has_function_privilege('authenticated','${signature}','execute')
      and not has_function_privilege('anon','${signature}','execute')
      and not has_function_privilege('authenticated','${guard}','execute')
      and not has_function_privilege('anon','${guard}','execute')
      and not has_function_privilege('service_role','${guard}','execute')
      and not has_function_privilege('service_role','${signature}','execute');`), 't')
  for (const [actor, board] of [[manager,personal], [owner,team], [viewer,team], [viewer,company],
    [disabled,team], [training,team], [training,company]]) {
    assert.throws(() => sql(restore(actor,board)), /not available to this account/u)
  }
  assert.throws(() => sql(restore(manager,team,key,2)), /archive changed/u)
  assert.throws(() => sql(restore(manager,team,key,3,'2026-12-29T13:15:12.123455Z')), /archive changed/u)
  assert.equal(sql('select count(*) from private.sygtasks_action_requests'), '0')
  assert.equal(JSON.parse(sql(restore(owner,personal))).version, 4)

  const retries = await Promise.allSettled(Array.from({length: 8}, () =>
    concurrent(restore(manager,team,key,reviewed.version,reviewed.archivedAt))))
  for (const attempt of retries) {
    if (attempt.status === 'rejected') throw attempt.reason
    assert.deepEqual(JSON.parse(attempt.value.stdout), {
      clientRequestId:key, boardId:team, action:'restore_board', changed:true, version:4,
    })
  }
  assert.throws(() => sql(restore(manager,company,key)), /already been used/u)
  const restored = workspace(manager, false)
  assert.equal(restored.workspace.selectedBoard.version, reviewed.version + 1)
  assert.equal(restored.workspace.selectedBoard.archivedAt, null)
  assert.deepEqual(restored.list.boards.map(board => board.id), [team])
  assert.deepEqual(restored.list.tasks.map(task => task.title), ['Current'])
  assert.deepEqual(workspace(viewer, false).list.tasks.map(task => task.title), ['Current'])
  const race = await Promise.allSettled(Array.from({length: 8}, () => concurrent(restore(manager,company))))
  assert.equal(race.filter(attempt => attempt.status === 'fulfilled').length, 1)
  for (const attempt of race) if (attempt.status === 'rejected') assert.match(attempt.reason.stderr, /archive changed/u)
  assert.equal(sql(`select (select count(*) from private.sygtasks_boards where archived_at is null and version=4)=3
    and (select count(*) from private.sygtasks_activity where action='board.restored' and details->>'previousVersion'='3')=3
    and (select count(*) from private.audit_events where operation='BOARD_RESTORED')=3
    and (select count(*) from private.sygtasks_action_requests where action='restore_board')=3
    and exists(select from private.audit_events where employee_id='${manager}' and request_id='${key}'
      and row_id='${team}' and (new_record->>'previousArchivedAt')::timestamptz='${archivedAt}');`), 't')
  sql(`update public.employees set permissions=array['apps.sygshift.access','tasks.view'] where id='${manager}';`)
  assert.throws(() => sql(restore(manager,team,key)), /not available to this account/u)
  sql(`update public.employees set permissions=array['apps.sygshift.access','tasks.manage'] where id='${manager}';
    update private.sygtasks_boards set archived_at=now(),version=5 where id='${team}';
    insert into private.sygtasks_boards(name,owner_employee_id,created_by,updated_by)
      select 'Capacity test', '${owner}', '${owner}', '${owner}' from generate_series(1,248);`)
  assert.throws(() => sql(restore(manager,team,key)), /changed after restoration/u)
  assert.throws(() => sql(restore(manager,backup)), /Archive an unused board/u)
  assert.equal(snapshot(), before)
  const releaseSlot = () => sql(`set fixture.actor='${owner}';
    update private.sygtasks_boards set archived_at=now()
    where id=(select id from private.sygtasks_boards where name='Capacity test' and archived_at is null limit 1);`)
  releaseSlot()
  assert.throws(() => sql('begin isolation level repeatable read; ' + create()), /requires a current read/u)
  await raceForLastSlot(restore(manager,backup), create())
  releaseSlot()
  await raceForLastSlot(create(), create())
  releaseSlot()
  const extra = [randomUUID(), randomUUID()]
  for (const id of extra) sql(`insert into private.sygtasks_boards
    (id,name,scope,owner_employee_id,created_by,updated_by,version,archived_at)
    values ('${id}','Archived capacity test','team','${owner}','${owner}','${owner}',3,'${archivedAt}');`)
  await raceForLastSlot(restore(manager,extra[0]), restore(manager,extra[1]))
  assert.equal(sql('select count(*) from private.sygtasks_action_requests'), '6')
  assert.equal(sql('select count(*) from private.audit_events'), '6')
  assert.equal(sql('select count(*) from public.employee_notifications'), '0')
  console.log(JSON.stringify({ passed:true, rollbackVerified:true, concurrentAttempts:22, capacityRaces:3,
    protectedTablesUnchanged:protectedTables.length, syntheticOnly:true, productionConnections:0 }))
} catch(error) {
  priorError = error
  throw error
} finally {
  stopIsolatedPostgres({ data, run, started, priorError })
  rmSync(directory, { recursive:true, force:true, maxRetries:3 })
}
