import assert from 'node:assert/strict'
import { execFile, spawnSync } from 'node:child_process'
import { promisify } from 'node:util'
import { mkdtempSync, readFileSync } from 'node:fs'
import net from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { isolatedPostgresRuntime, startIsolatedPostgres, stopIsolatedPostgres } from './isolated-postgres-startup.mjs'

// Loopback-only, disposable PostgreSQL cluster. No application configuration,
// service credentials, external database arguments or real records are used.
assert.equal(process.versions.node, '24.19.0')
assert.equal(process.argv.length, 2)
const environment = Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^PG|^(?:DATABASE_URL|SUPABASE_)/iu.test(key)))
const { bin, extension } = isolatedPostgresRuntime({ platform: process.platform, environment })
const directory = mkdtempSync(join(tmpdir(), 'sygshift-announcement-sla-'))
const data = join(directory, 'data')
const socket = net.createServer()
await new Promise((yes, no) => { socket.once('error', no); socket.listen(0, '127.0.0.1', yes) })
const port = socket.address().port
await new Promise((yes) => socket.close(yes))
const run = (name, args, options = {}) => {
  const result = spawnSync(join(bin, name + extension), args, { encoding: 'utf8', env: environment, windowsHide: true,
    timeout: 45_000, maxBuffer: 8 * 1024 * 1024, ...(name === 'pg_ctl' ? { stdio: 'ignore' } : {}), ...options })
  assert.equal(result.status, 0, result.error?.message ?? result.stderr ?? result.stdout)
  return (result.stdout ?? '').trim()
}
const db = 'announcement_sla_fixture'
const sql = (input, database = db) => run('psql', ['-X', '--no-password', '-h', '127.0.0.1', '-p', String(port), '-U', 'postgres', '-d', database, '-v', 'ON_ERROR_STOP=1', '-qAt', '-f', '-'], { input })
const read = (file) => readFileSync(file, 'utf8').replaceAll('\r\n', '\n')
const migration = (file) => read('supabase/migrations/' + file + '.sql')
const transaction = file => {
  const source = migration(file)
  assert.deepEqual(source.match(/^(?:begin|commit|rollback);$/gimu), ['begin;', 'commit;'])
  return source.slice(source.indexOf('begin;')+6,source.lastIndexOf('commit;'))
}

const inbox = migration('20260906133034_employee_notification_center')
const schema = inbox.slice(inbox.indexOf('create table public.employee_notification_campaigns'), inbox.indexOf('alter table public.employee_notification_campaigns'))
const insertNotice = inbox.slice(inbox.indexOf('create or replace function private.create_employee_notification('), inbox.indexOf('create or replace function private.mirror_support_ticket_notification()'))
const readProjection = (file, signature, namespace = 'public') => {
  const source = migration(file)
  const start = source.indexOf('create or replace function ' + namespace + '.' + signature)
  const end = source.indexOf('$$;', start)
  assert(start >= 0 && end > start, 'Missing read projection: ' + signature)
  return source.slice(start, end + 3)
}
const rehearsal = [
  'begin;',
  read('supabase/tests/announcement_sla_fixture.sql'),
  schema, insertNotice,
  transaction('20261223221000_announcement_expiration_validation'),
  transaction('20261223222000_support_first_response_overdue'),
  read('supabase/tests/announcement_sla_regression.sql'),
  read('supabase/tests/operations_counts_fixture.sql'),
  readProjection('20260704195500_actionable_schedule_review_counts', 'get_operations_report()'),
  transaction('20260910090000_effective_role_operations_report_access'),
  readProjection('20260906172200_support_ticket_lifecycle_and_delivery', 'get_support_workspace('),
  transaction('20261224132955_operational_counts_and_ticket_deadlines'),
  read('supabase/tests/operations_counts_regression.sql'),
  read('supabase/tests/employee_notice_readers_fixture.sql'),
  transaction('20261225221500_employee_notice_projection'),
  read('supabase/tests/employee_notice_projection.sql'),
  read('supabase/tests/banner_window_fixture.sql'),
  readProjection('20260729100000_announcement_banner_permissions', 'require_announcement_banner_manager()', 'private'),
  readProjection('20260829150000_banner_alert_lifecycle_controls', 'announcement_banner_record(', 'private'),
  readProjection('20260829150000_banner_alert_lifecycle_controls', 'get_announcement_banner_manager()'),
  readProjection('20260829150000_banner_alert_lifecycle_controls', 'upsert_announcement_banner('),
  transaction('20261228201627_banner_finite_windows'),
  read('supabase/tests/banner_window_regression.sql'),
  'rollback;',
].join('\n')
assert.deepEqual(rehearsal.match(/^\s*(?:begin|commit|rollback);/gimu)?.map(s => s.trim()), ['begin;', 'rollback;'])

// Each client owns a fresh psql session to this test-only database.
async function duplicateSends() {
  const proposal = read('supabase/proposals/20261230020000_communication_duplicate_guard.sql')
  const setup = [read('supabase/tests/announcement_sla_fixture.sql'),schema,insertNotice,
    read('supabase/tests/communication_duplicate_fixture.sql'),
    migration('20261223221000_announcement_expiration_validation'),
    readProjection('20260906133034_employee_notification_center','send_employee_notification('),
    readProjection('20260829120000_communications_workspaces','publish_announcement_work_item(')].join('\n')
  sql(setup)
  assert.deepEqual(proposal.match(/^(?:begin|commit|rollback);$/gmu),['begin;','commit;'])
  sql(proposal.replace(/^commit;$/mu,'rollback;'))
  assert.equal(sql("select to_regclass('private.communication_send_reservations') is null"),'t')
  sql(proposal)
  assert.equal(sql(`select bool_and(not has_table_privilege(r,'private.communication_send_reservations','SELECT,UPDATE,DELETE,INSERT')
    and not has_function_privilege(r,'private.reserve_communication_send_v1(jsonb)','EXECUTE'))
    from unnest(array['anon','authenticated','service_role']) r`),'t')
  async function race(commands) {
    const results = await Promise.allSettled(commands.map(q => promisify(execFile)(join(bin,'psql'+extension),
      ['-X','--no-password','-h','127.0.0.1','-p',String(port),'-U','postgres','-d',db,'-qAt','-v','ON_ERROR_STOP=1',
        '-c','begin; '+q+'; select pg_sleep(0.2); commit;'], {env:environment,windowsHide:true,timeout:15000})))
    for (const result of results) if (result.status==='rejected') assert.match(result.reason.stderr,/An identical send was already recorded/)
    assert.equal(results.filter(r=>r.status==='fulfilled').length,1)
  }
  const ids = sql('select id from public.announcement_work_items').split(/\s+/u)
  const publish = id => "select public.publish_announcement_work_item('"+id+"')"
  assert.equal(ids.length,12)
  await race(ids.map(publish))
  assert.equal(sql('select count(*) from public.announcements'),'1')
  assert.equal(sql('select count(*) from private.announcement_recipient_snapshots'),'2')
  assert.equal(JSON.parse(sql(publish(sql('select work_item_id from public.announcements')))).alreadyPublished,true)
  const send = (params={}) => "select public.send_employee_notification('"+JSON.stringify({title:'Fixture',body:'A test only message',everyone:true,emailEnabled:false,...params})+"')"
  await race(Array.from({length:12},()=>send()))
  assert.equal(sql('select count(*) from public.employee_notification_campaigns'),'1')
  assert.equal(sql('select count(*) from public.employee_notifications'),'2')
  assert.equal(sql('select count(*) from public.employee_notification_email_deliveries'),'0')
  sql(send({body:'Distinct message'}))
  sql(send({actionPath:'/other'}))
  sql(send({everyone:false,employeeIds:[sql('select private.current_employee_id()')]}))
  sql("update private.communication_send_reservations set reserved_at=now()-interval '61 seconds'")
  sql('begin; '+send()+'; rollback;')
  sql(send())
  assert.equal(sql('select count(*) from public.employee_notification_campaigns'),'5')
  console.log('Two 12-client concurrent publication races: one send each. Replay, audience, action, changed text, rollback and expiry passed; disposable cluster only.')
}

let started = false, priorError
try {
  run('initdb', ['-D', data, '-U', 'postgres', '--auth-local=trust', '--auth-host=trust', '--encoding=UTF8', '--locale=C'])
  startIsolatedPostgres({ data, directory, port, run, utc: true })
  started = true
  sql('create database announcement_sla_fixture;', 'postgres')
  sql(rehearsal)
  assert.equal(sql("select to_regclass('public.support_tickets') is null and to_regclass('private.support_first_response_overdue_receipts') is null;"), 't')
  console.log('Finite banner windows, announcement deadlines, response notices, scoped ticket targets and active-only employee counts passed in isolated PostgreSQL. All fixture data rolled back.')
  await duplicateSends()
} catch (error) { priorError = error; throw error } finally { stopIsolatedPostgres({ data, run, started, priorError }) }
