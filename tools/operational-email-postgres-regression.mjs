import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import net from 'node:net'
import { isolatedPostgresRuntime, startIsolatedPostgres, stopIsolatedPostgres } from './isolated-postgres-startup.mjs'

// Synthetic loopback database only; no application credentials are read.
assert.equal(process.versions.node, '24.19.0')
const environment = Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^PG|^(?:DATABASE_URL|SUPABASE_)/iu.test(key)))
const { bin, extension } = isolatedPostgresRuntime({ platform: process.platform, override: process.env.OPERATIONAL_EMAIL_TEST_POSTGRES_BIN, environment })
const directory = mkdtempSync(join(tmpdir(), 'sygshift-operational-email-'))
const data = join(directory, 'data')
const listener = net.createServer()
await new Promise((yes, no) => { listener.once('error', no); listener.listen(0, '127.0.0.1', yes) })
const port = listener.address().port
await new Promise((yes, no) => listener.close(error => error ? no(error) : yes()))
const run = (name, args, input) => {
  const result = spawnSync(join(bin, name + extension), args, { input, encoding: 'utf8', env: environment, windowsHide: true, timeout: 30_000, maxBuffer: 4 * 1024 * 1024, ...(name === 'pg_ctl' ? { stdio: 'ignore' } : {}) })
  assert.equal(result.status, 0, result.stderr || result.error?.message)
  return (result.stdout ?? '').trim()
}
const connection = ['-X', '--no-password', '-h', '127.0.0.1', '-p', String(port), '-U', 'postgres', '-d', 'postgres', '-v', 'ON_ERROR_STOP=1', '-qAt', '-f', '-']
const sql = source => run('psql', connection, source)
const read = path => readFileSync(resolve(path), 'utf8').replaceAll('\r\n', '\n')
const migration = read('supabase/migrations/20261112205236_operational_email_recipient_delivery_guard.sql')
const workMailMigration = read('supabase/migrations/20261211182104_temporary_work_email_operational_routing.sql')
const continuousWorkMailMigration = read('supabase/migrations/20261211232800_continuous_operational_work_email.sql')
const service = source => sql(`set role service_role;set request.jwt.claim.role='service_role';${source}`)
const id = n => `12000000-0000-4000-8000-${String(n).padStart(12, '0')}`
let checks = 0
const check = (value, expected, name) => { assert.deepEqual(value, expected, name); checks += 1 }
const reject = (statement, code, asService = true) => {
  const source = `do $test$ begin begin ${statement} raise exception 'Expected rejection did not occur'; exception when sqlstate '${code}' then null;end;end $test$;`
  ;(asService ? service : sql)(source); checks += 1
}
const resolveJob = (n, lane='general') => JSON.parse(service(`select public.service_resolve_operational_email_recipients('${id(n)}','${lane}');`))
const claim = (n, e, lane='general') => JSON.parse(service(`select public.service_claim_operational_email_recipient('${id(n)}','${lane}','${id(e)}');`))
const finish = (n, e, attempt, outcome, lane='general') => JSON.parse(service(`select public.service_record_operational_email_recipient_result('${id(n)}','${lane}','${id(e)}','${attempt}','${outcome}');`))
const finalize = (n, lane='general') => JSON.parse(service(`select public.service_finalize_operational_email_job('${id(n)}','${lane}');`))
const seedJob = (n, type, source, recipient=null) => sql(`insert into private.notification_outbox(id,message_type,aggregate_id,recipient_employee_id,attempt_count,attempted_at) values('${id(n)}','${type}','${id(source)}',${recipient ? `'${id(recipient)}'` : 'null'},1,now());`)
const functions = [
  ['supabase/migrations/20261005123949_call_off_alert_lifecycle_retirement.sql','public.service_claim_notification_batch','03cf0f7c948839dc21274d12f5755b7d'],
  ['supabase/migrations/20260909220000_employee_writeup_and_signature_delivery.sql','public.service_claim_notification_batch','cdf3e8111e99d0e4066172880d092424','private.service_claim_notification_batch_pre_call_off'],
  ['supabase/migrations/20261005123949_call_off_alert_lifecycle_retirement.sql','public.service_claim_employee_notification_batch','04a1a9e927be69cd329e2fc43df67660'],
  ['supabase/migrations/20260906133034_employee_notification_center.sql','public.service_claim_employee_notification_batch','11ddfe3ec4e15c6ecd7608636fe93b14','private.service_claim_employee_notification_batch_pre_call_off'],
  ['supabase/migrations/20260827110000_my_account_self_service.sql','public.service_filter_notification_recipients','284d52e3f1eac114823e97876cf82968'],
  ['supabase/migrations/20260823190000_personal_email_delivery_routing.sql','public.service_claim_timekeeping_notification_batch','f1e611dd9378bd9a4407e750fad10ab3'],
  ['supabase/migrations/20260828180000_home_time_off_request_workflow.sql','public.service_claim_time_off_notification_batch','05ae34871e1bad549880d0c3e5d6b8ab'],
  ['supabase/migrations/20260829120000_communications_workspaces.sql','public.service_get_announcement_email_recipients','6920f867592b2cb40f81b72560bf96e1'],
  ['supabase/migrations/20260921182231_support_ticket_email_redesign.sql','public.service_claim_support_ticket_notification_batch','3fa61260ba733975e4a7e73b18eb50e9'],
  ['supabase/migrations/20260908143000_support_notification_routing_and_session_foundation.sql','private.support_employee_can_view','b68974bcf6176b9e367c624f125e640d'],
  ['supabase/migrations/20260823190000_personal_email_delivery_routing.sql','private.preferred_delivery_email','d4fbf5510bffe6cc09f7386901aaa546'],
]
const installReviewed = ([path, name, expected, renamed]) => {
  const source = read(path)
  const start = source.search(new RegExp(`create (?:or replace )?function ${name.replaceAll('.', '\\.')}\\(`, 'iu'))
  assert(start >= 0, name)
  const end = source.indexOf('$$;', start)
  assert(end > start, name)
  let definition = source.slice(start, end + 3)
  if (renamed) definition = definition.replace(name, renamed)
  const signature = `${renamed ?? name}(${name.endsWith('preferred_delivery_email') ? 'text,text' : name.endsWith('service_filter_notification_recipients') ? 'text,uuid,jsonb' : name.endsWith('service_get_announcement_email_recipients') ? 'uuid' : name.endsWith('support_employee_can_view') ? 'uuid,public.support_tickets' : 'integer'})`
  // Exact historical bodies can carry CRLF from the original Windows checkout.
  // Check both byte encodings, never substitute or bypass the reviewed hash.
  sql(definition)
  let hash = sql(`select md5(pg_get_functiondef('${signature}'::regprocedure));`)
  if (hash !== expected) {
    sql(definition.replace(/create function/iu,'create or replace function').replace(/as \$\$([\s\S]*)\$\$;/iu, (_,body) => `as $$${body.replaceAll('\n','\r\n')}$$;`))
    hash = sql(`select md5(pg_get_functiondef('${signature}'::regprocedure));`)
  }
  check(hash, expected, `Reviewed exact dependency ${signature}`)
  sql(`revoke all on function ${signature} from public,anon,authenticated,service_role;${renamed || (name.startsWith('private.') && !name.endsWith('preferred_delivery_email')) ? '' : `grant execute on function ${signature} to service_role;`}`)
}
let started = false
let failure
try {
  run('initdb', ['-D', data, '-U', 'postgres', '-A', 'trust', '--no-locale', '-E', 'UTF8'])
  startIsolatedPostgres({ data, directory, port, run, utc:true }); started=true
  sql(read('tests/fixtures/operational-email-postgres.sql'))
  {const source=read('supabase/migrations/202607030001_foundation.sql');const start=source.indexOf('create function private.write_audit_event()');const end=source.indexOf('$$;',start);sql(source.slice(start,end+3))}
  {const source=read('supabase/migrations/20260909220000_employee_writeup_and_signature_delivery.sql');const start=source.indexOf('create or replace function private.enforce_notification_delivery_lease()');const end=source.indexOf('$$;',start);sql(source.slice(start,end+3));sql('create trigger fixture_outbox_lease before update on private.notification_outbox for each row execute function private.enforce_notification_delivery_lease();create trigger fixture_employee_lease before update on public.employee_notification_email_deliveries for each row execute function private.enforce_notification_delivery_lease();')}
  functions.forEach(installReviewed)
  const dependencySnapshot=()=>JSON.parse(sql(`select jsonb_agg(jsonb_build_object('oid',p.oid,'body',p.prosrc,'owner',p.proowner,'acl',p.proacl,'config',p.proconfig) order by p.oid) from pg_proc p where p.oid in(${functions.map(([,name,,renamed])=>`'${renamed??name}(${name.endsWith('preferred_delivery_email')?'text,text':name.endsWith('service_filter_notification_recipients')?'text,uuid,jsonb':name.endsWith('service_get_announcement_email_recipients')?'uuid':name.endsWith('support_employee_can_view')?'uuid,public.support_tickets':'integer'})'::regprocedure`).join(',')});`))
  const priorDependencies=dependencySnapshot()
  const protectedBefore=sql(`select jsonb_build_object('employees',(select jsonb_agg(e) from public.employees e),'accounts',(select jsonb_agg(a) from private.employee_accounts a),'time',(select jsonb_agg(t) from public.time_events t),'payroll',(select jsonb_agg(p) from private.payroll_rows p));`)
  assert.equal((migration.match(/^begin;$/gmu)??[]).length,1)
  assert.equal((migration.match(/^commit;$/gmu)??[]).length,1)
  const rollbackRehearsal=migration.replace(/^commit;$/mu,'rollback;')
  assert.equal((rollbackRehearsal.match(/^rollback;$/gmu)??[]).length,1)
  sql(rollbackRehearsal)
  check(sql("select to_regclass('private.operational_email_delivery_ledger') is null"),'t','One outer transaction rolls back all new objects')
  const drift=spawnSync(join(bin,'psql'+extension),connection,{input:`begin;alter function public.service_get_announcement_email_recipients(uuid) set search_path='public';${migration.replace(/^begin;$/mu,'').replace(/^commit;$/mu,'rollback;')}`,encoding:'utf8',env:environment,windowsHide:true})
  check(drift.status!==0&&drift.stderr.includes('Operational email dependency drift'),true,'Changed prior definition stops migration rather than overriding drift')
  const start=Date.now();sql(migration);check(Date.now()-start<10000,true,'Migration completes within bounded timeout')
  check(dependencySnapshot().map(row=>({...row,body:row.body.replace(/and private\.operational_email_claim_allowed\('support',notification\.id\) /u,'').replace(/private\.operational_email_claim_allowed\('(general|employee|timekeeping|time_off)',(outbox|delivery)\.id\) and /gu,'')})),priorDependencies,'Only five reviewed pending predicates change; all other body bytes and metadata remain exact')
  check(sql('select count(*) from private.operational_email_delivery_ledger'),'0','Migration does not backfill jobs or recipient identities')
  check(sql(`select jsonb_build_object('employees',(select jsonb_agg(e) from public.employees e),'accounts',(select jsonb_agg(a) from private.employee_accounts a),'time',(select jsonb_agg(t) from public.time_events t),'payroll',(select jsonb_agg(p) from private.payroll_rows p));`),protectedBefore,'Migration preserves business rows')
  check(sql("select relrowsecurity and relforcerowsecurity from pg_class where oid='private.operational_email_delivery_ledger'::regclass"),'t','Forced RLS')
  for(const role of ['anon','authenticated','service_role']) check(sql(`select has_table_privilege('${role}','private.operational_email_delivery_ledger','select,insert,update,delete')`),'f',`No table grants ${role}`)
  reject(`perform public.service_resolve_operational_email_recipients('${id(999)}','general');`,'22023')
  seedJob(201,'announcement_published',101)
  check(resolveJob(201).recipientEmployeeIds,[id(1),id(2),id(3),id(4),id(5)],'Retained snapshot IDs, no new arbitrary employee')
  sql(`update private.employee_contacts set personal_email='updated@example.test' where employee_id='${id(1)}';`)
  const first=claim(201,1);check(first.email,'updated@example.test','Fresh address by stable ID')
  check(claim(201,1).state,'held','Unresolved claim is not resent')
  check(finish(201,1,first.attemptId,'accepted').state,'accepted','Accepted proof')
  check(finish(201,1,first.attemptId,'unknown').state,'accepted','Accepted proof never downgrades')
  for(const e of [2,3,5]) check(claim(201,e).state,'suppressed',`Inactive/separated/suspended excluded ${e}`)
  reject(`perform public.service_finalize_operational_email_job('${id(201)}','general');`,'23514')
  const leaveClaim=claim(201,4);check(leaveClaim.state,'send','Employee on leave retains ordinary email eligibility')
  check(finalize(201).status,'held','Unresolved claim prevents aggregate success')
  check(sql(`select delivered_at is null and failed_at is not null from private.notification_outbox where id='${id(201)}'`),'t','Held job not marked delivered')
  finish(201,4,leaveClaim.attemptId,'accepted')
  reject(`perform public.service_finalize_operational_email_job('${id(201)}','general');`,'23514')
  seedJob(202,'schedule_published',102)
  const schedule=resolveJob(202);check(schedule.recipientEmployeeIds.includes(id(6)),false,'Unassigned Guard not included')
  sql(`update public.employees set role='supervisor' where id='${id(6)}';`)
  check(resolveJob(202).recipientEmployeeIds,schedule.recipientEmployeeIds,'Late role promotion cannot expand retained audience')
  reject(`perform public.service_claim_operational_email_recipient('${id(202)}','general','${id(6)}');`,'42501')
  sql(`update private.employee_notification_preferences set schedule_published=false where employee_id='${id(1)}';`)
  check(claim(202,1).state,'suppressed','Current preference is checked before send')
  seedJob(203,'time_off_decision',103,1);resolveJob(203,'time_off')
  check(claim(203,1,'time_off').state,'send','Time off uses its own preference')
  seedJob(204,'automatic_clock_out_employee',104);resolveJob(204,'timekeeping')
  sql(`update auth.users set banned_until=now()+interval '1 day' where id='${id(1)}';`)
  check(claim(204,1,'timekeeping').state,'suppressed','Current Auth ban excludes operations delivery')
  sql(`update auth.users set banned_until=null where id='${id(1)}';`)
  seedJob(205,'announcement_published',105);resolveJob(205)
  sql(`update private.employee_contacts set personal_email='updated@example.test' where employee_id='${id(6)}';`)
  check(claim(205,1).state,'suppressed','Ambiguous shared canonical address fails closed')
  sql(`update private.employee_contacts set personal_email='person6@example.test' where employee_id='${id(6)}';`)
  seedJob(206,'announcement_published',106);resolveJob(206)
  check(finalize(206).status,'suppressed','Empty retained audience is terminal suppression')
  reject(`perform public.service_resolve_operational_email_recipients('${id(203)}','general');`,'22023')
  reject(`perform public.service_record_operational_email_recipient_result('${id(203)}','time_off','${id(1)}','${id(999)}','accepted');`,'42501')
  seedJob(207,'announcement_published',105);resolveJob(207)
  sql(`update private.employee_accounts set disabled_at=now() where employee_id='${id(1)}';`)
  check(claim(207,1).state,'suppressed','Disabled account never gets operational delivery')
  sql(`update private.employee_accounts set disabled_at=null where employee_id='${id(1)}';`)
  seedJob(208,'announcement_published',105);resolveJob(208)
  sql(`delete from private.employee_accounts where employee_id='${id(1)}';`)
  const unprovisioned=claim(208,1);check(unprovisioned.state,'send','Active unprovisioned employee remains eligible for ordinary announcements')
  finish(208,1,unprovisioned.attemptId,'accepted')
  check(finalize(208).status,'delivered','One verified acceptance completes exact job')
  check(finalize(208).status,'delivered','Terminal finalize is idempotent')
  sql(`insert into private.employee_accounts values('${id(1)}','${id(1)}',null);`)
  seedJob(209,'announcement_published',105);resolveJob(209)
  sql(`update auth.users set deleted_at=now() where id='${id(1)}';`)
  check(claim(209,1).state,'suppressed','Deleted Auth identity is excluded')
  sql(`update auth.users set deleted_at=null where id='${id(1)}';`)
  seedJob(210,'schedule_published',102);resolveJob(210)
  sql(`update public.employees set role='guard' where id='${id(6)}';`)
  check(claim(210,6).state,'suppressed','Lost role membership cannot retain privileged operational mail')
  sql(`insert into public.support_tickets values('${id(107)}','${id(1)}','support.route');
    insert into public.support_ticket_notifications values('${id(211)}','${id(107)}','${id(1)}','support_ticket_opened',1,now(),null,null,null,null);
    insert into public.employee_notifications values('${id(108)}','${id(1)}',null,null,null);
    insert into public.employee_notification_email_deliveries values('${id(212)}','${id(108)}','${id(1)}',1,now(),null,null,null,null);`)
  check(resolveJob(211,'support').recipientEmployeeIds,[id(1)],'Support bound to exact recipient ID')
  const supportClaim=claim(211,1,'support');check(supportClaim.state,'send','Support keeps existing view authority')
  finish(211,1,supportClaim.attemptId,'accepted','support')
  check(finalize(211,'support').status,'delivered','Support accepted outcome finalizes correct source')
  check(resolveJob(212,'employee').recipientEmployeeIds,[id(1)],'Employee notification bound to exact ID')
  sql(`update public.employee_notifications set resolved_at=now() where id='${id(108)}';`)
  check(claim(212,1,'employee').state,'suppressed','Resolved employee notification suppressed')
  check(finalize(212,'employee').status,'suppressed','Employee suppression is terminal without delivered success')
  seedJob(213,'document_signature_required',109,1);resolveJob(213)
  sql(`update private.employee_notification_preferences set announcements=false,time_off_decision=false where employee_id='${id(1)}';`)
  const required=claim(213,1);check(required.state,'send','Required document does not inherit optional preferences')
  finish(213,1,required.attemptId,'suppressed')
  check(finalize(213).status,'suppressed','Worker pre-provider suppression remains truthful')
  seedJob(214,'time_off_decision',103,1);resolveJob(214,'time_off')
  check(claim(214,1,'time_off').state,'suppressed','Time-off current preference respected')
  seedJob(215,'announcement_published',105);resolveJob(215)
  sql(`update private.notification_outbox set aggregate_id='${id(106)}' where id='${id(215)}';`)
  reject(`perform public.service_resolve_operational_email_recipients('${id(215)}','general');`,'23514')
  seedJob(216,'announcement_published',999)
  reject(`perform public.service_resolve_operational_email_recipients('${id(216)}','general');`,'23514')
  for(const role of ['anon','authenticated']){
    const denied=spawnSync(join(bin,'psql'+extension),connection,{input:`set role ${role};set request.jwt.claim.role='service_role';select public.service_resolve_operational_email_recipients('${id(215)}','general');`,encoding:'utf8',env:environment,windowsHide:true})
    check(denied.status!==0,true,`${role} cannot spoof service JWT to call delivery RPC`)
  }
  seedJob(217,'announcement_published',105)
  check(JSON.parse(service(`select public.service_defer_operational_email_job('${id(217)}','general')`)).status,'deferred','Lookup failure backs off an unclaimed provider attempt')
  check(JSON.parse(service(`select public.service_defer_operational_email_job('${id(201)}','general')`)).status,'held','Lost finalization reply cannot clear a held terminal state')
  check(JSON.parse(service(`select public.service_defer_operational_email_job('${id(208)}','general')`)).status,'delivered','Lost finalization reply cannot clear accepted terminal state')
  sql(`update private.employee_notification_preferences set announcements=true where employee_id='${id(1)}';`)
  seedJob(218,'announcement_published',105);resolveJob(218)
  const processSql=(input,onData)=>new Promise(resolveResult=>{
    const process=spawn(join(bin,'psql'+extension),connection,{env:environment,windowsHide:true,stdio:['pipe','pipe','pipe']});let out='';let error='';
    process.stdout.on('data',data=>{out+=data;onData?.(out)});process.stderr.on('data',data=>{error+=data});process.on('close',code=>resolveResult({code,out,error}));process.stdin.end(input)
  })
  let ready;let readyTimeout
  const claimReady=new Promise((yes,no)=>{ready=yes;readyTimeout=setTimeout(()=>no(new Error('First isolated claim did not reach its lock checkpoint.')),5000)})
  const firstProcess=processSql(`set role service_role;set request.jwt.claim.role='service_role';begin;select public.service_claim_operational_email_recipient('${id(218)}','general','${id(1)}');select pg_sleep(1);commit;`,out=>{if(out.includes('"state": "send"')){clearTimeout(readyTimeout);ready()}})
  await claimReady
  const competing=await processSql(`set role service_role;set request.jwt.claim.role='service_role';select public.service_claim_operational_email_recipient('${id(218)}','general','${id(1)}');`)
  check(competing.code!==0,true,'Concurrent second sender cannot claim the same job')
  check((await firstProcess).code,0,'Original recipient claim completes')
  check(claim(218,1).state,'held','Later retry sees unresolved claim, never send again')
  check(Number(sql(`select count(*) from private.operational_email_delivery_ledger where job_id='${id(218)}' and event='claimed'`)),1,'Exactly one durable claim under race')
  sql(`update public.employees set role='supervisor' where id='${id(1)}';
    insert into public.call_off_reports(id,shift_id,canceled_at,resolved_at,duplicate_of_call_off_report_id,replacement_needed) values('${id(110)}','${id(112)}',null,null,null,true);`)
  seedJob(219,'call_off_supervisor_alert',110);resolveJob(219)
  check(claim(219,1).state,'send','Required call-off warning bypasses optional preferences only')
  seedJob(220,'document_signature_required',109,1);resolveJob(220)
  sql(`update private.employee_accounts set disabled_at=now() where employee_id='${id(1)}';`)
  check(claim(220,1).state,'suppressed','Required document cannot bypass disabled account')
  sql(`update private.employee_accounts set disabled_at=null where employee_id='${id(1)}';`)
  seedJob(221,'call_off_supervisor_alert',110);resolveJob(221)
  sql(`update public.call_off_reports set resolved_at=now() where id='${id(110)}';`)
  check(claim(221,1).state,'suppressed','Call-off resolved after snapshot is not delivered')
  seedJob(222,'announcement_published',105);resolveJob(222)
  sql(`update private.employee_contacts set personal_email='invalid@local' where employee_id='${id(1)}';`)
  check(claim(222,1).state,'suppressed','Unusable external address suppressed before any provider claim')
  sql(`update private.employee_contacts set personal_email='updated@example.test' where employee_id='${id(1)}';`)
  sql(read('supabase/tests/operational_email_delivery_postflight.sql'));checks+=1
  // Mixed-version rollback uses the actual old claimers and lease trigger.
  sql("update private.notification_outbox set available_at=now()+interval '1 day' where delivered_at is null and failed_at is null;")
  seedJob(230,'announcement_published',105);sql(`update private.notification_outbox set available_at=now()-interval '1 minute' where id='${id(230)}';`)
  check(JSON.parse(service("select public.service_claim_guarded_operational_email_batch('general',10)")).length,0,'Guarded facade is inert before verified activation')
  check(JSON.parse(service('select public.service_claim_notification_batch(10)')).map(job=>job.id),[id(230)],'Legacy no-ledger job continues before cutover')
  check(sql(`select available_at>now()+interval '19 minutes' from private.notification_outbox where id='${id(230)}'`),'t','Actual legacy20minute lease retained')
  sql(`update private.notification_outbox set delivered_at=now() where id='${id(230)}';update private.operational_email_delivery_control set guarded_enabled=true,reason='Synthetic verified cutover',changed_at=now();`)
  seedJob(231,'announcement_published',101);sql(`update private.notification_outbox set available_at=now()-interval '1 minute' where id='${id(231)}';`)
  const atomic=JSON.parse(service("select public.service_claim_guarded_operational_email_batch('general',10)"));check(atomic.map(job=>job.id),[id(231)],'Guarded facade returns only claimed jobs')
  check(Number(sql(`select count(*) from private.operational_email_delivery_ledger where job_id='${id(231)}' and event='audience'`)),1,'Audience ownership committed atomically before batch response')
  check(service("select coalesce(current_setting('sygshift.operational_email_claim_lane',true),'')"),'','Facade marker never leaks to next request')
  const accepted=claim(231,1);finish(231,1,accepted.attemptId,'accepted')
  sql(`update private.notification_outbox set available_at=now()-interval '1 minute' where id='${id(231)}';update private.operational_email_delivery_control set guarded_enabled=false,reason='Synthetic rollback safety check';`)
  seedJob(232,'announcement_published',105);sql(`update private.notification_outbox set available_at=now()-interval '1 minute' where id='${id(232)}';`)
  check(JSON.parse(service('select public.service_claim_notification_batch(10)')).map(job=>job.id),[id(232)],'Old worker skips guarded accepted-subset job and processes unrelated legacy job')
  check(sql(`select failed_at is null and delivered_at is null from private.notification_outbox where id='${id(231)}'`),'t','Rollback filter does not destructively quarantine active guarded job')
  check(claim(231,1).state,'accepted','Accepted recipient is never authorized for a second handoff')
  sql(`update private.notification_outbox set delivered_at=now() where id='${id(232)}';update private.operational_email_delivery_control set guarded_enabled=true,reason='Synthetic guarded resume';`)
  check(JSON.parse(service("select public.service_claim_guarded_operational_email_batch('general',10)")).map(job=>job.id),[id(231)],'New worker can resume the same retained audience')
  sql("update private.notification_outbox set available_at=now()+interval '1 day' where delivered_at is null and failed_at is null;")
  seedJob(233,'announcement_published',999);seedJob(234,'announcement_published',105)
  sql(`update private.notification_outbox set available_at=now()-interval '1 minute' where id in('${id(233)}','${id(234)}');`)
  check(JSON.parse(service("select public.service_claim_guarded_operational_email_batch('general',10)")).map(job=>job.id),[id(234)],'One malformed source cannot head-block unrelated valid mail')
  check(sql(`select failed_at is not null and delivered_at is null from private.notification_outbox where id='${id(233)}'`),'t','Malformed source held without provider-success claim')
  sql(`update private.notification_outbox set available_at=now()+interval '1 day' where delivered_at is null and failed_at is null;
    update public.timekeeping_operational_exceptions set shift_id='${id(112)}',scheduled_end_at=now() where id='${id(104)}';
    insert into public.support_ticket_notifications(id,ticket_id,recipient_employee_id,message_type,attempt_count,available_at) values('${id(242)}','${id(107)}','${id(1)}','support_ticket_opened',0,now()-interval '1 minute');
    insert into public.employee_notifications(id,recipient_employee_id)values('${id(111)}','${id(1)}');
    insert into public.employee_notification_email_deliveries(id,notification_id,recipient_employee_id,attempt_count,available_at)values('${id(243)}','${id(111)}','${id(1)}',0,now()-interval '1 minute');`)
  seedJob(240,'automatic_clock_out_employee',104);seedJob(241,'time_off_decision',103,1)
  sql(`update private.notification_outbox set available_at=now()-interval '1 minute' where id in('${id(240)}','${id(241)}');`)
  for(const [lane,n]of[['timekeeping',240],['time_off',241],['support',242],['employee',243]]){
    const jobs=JSON.parse(service(`select public.service_claim_guarded_operational_email_batch('${lane}',10)`))
    check(jobs.some(job=>job.id===id(n)),true,`Actual ${lane} claimant runs through guarded facade`)
    check(Number(sql(`select count(*) from private.operational_email_delivery_ledger where lane='${lane}' and job_id='${id(n)}' and event='audience'`)),1,`Atomic ${lane} audience reservation`)
  }
  sql("update private.notification_outbox set available_at=now()+interval '1 day' where delivered_at is null and failed_at is null;")
  seedJob(250,'announcement_published',105);seedJob(251,'announcement_published',105)
  sql(`update private.notification_outbox set available_at=now()-interval '1 minute' where id in('${id(250)}','${id(251)}');`)
  let batchReady;let batchTimer
  const batchCheckpoint=new Promise((yes,no)=>{batchReady=yes;batchTimer=setTimeout(()=>no(new Error('Guarded batch did not reach its lock checkpoint.')),5000)})
  const firstBatch=processSql("set role service_role;set request.jwt.claim.role='service_role';begin;select public.service_claim_guarded_operational_email_batch('general',1);select pg_sleep(1);commit;",out=>{if(out.includes(id(250))||out.includes(id(251))){clearTimeout(batchTimer);batchReady()}})
  await batchCheckpoint
  check(JSON.parse(service("select public.service_claim_guarded_operational_email_batch('general',1)")).length,0,'Concurrent guarded batch observes lane lock without duplicate claim')
  check(JSON.parse(service('select public.service_claim_notification_batch(10)')).length,0,'Concurrent old caller cannot claim guarded batch or bypass cutover')
  check((await firstBatch).code,0,'Atomic first batch finishes')
  check(JSON.parse(service("select public.service_claim_guarded_operational_email_batch('general',1)")).length,1,'Next guarded batch can claim unrelated remaining job')
  check(Number(sql(`select count(*) from private.operational_email_delivery_ledger where job_id in('${id(250)}','${id(251)}') and event='audience'`)),2,'Mixed-version race retains one audience per claimed job')
  sql(read('supabase/tests/operational_email_cutover_observation.sql'));checks+=1
  reject(`update private.operational_email_delivery_ledger set created_at=now();`,'42501')
  reject(`delete from private.operational_email_delivery_ledger;`,'P0001',false)
  check(sql('select count(*) from public.time_events'),'1','Punch preserved')
  check(sql('select minutes from private.payroll_rows'),'480','Payroll preserved')

  const control='private.operational_email_delivery_control'
  const dispatch=(n)=>service(`select public.service_can_send_work_dispatch_alert('${id(n)}');`)
  const announcementClaim=(n)=>{seedJob(n,'announcement_published',105);resolveJob(n);return claim(n,1)}
  const setEmail=(personal,company)=>sql(`update private.employee_contacts set personal_email=${personal ? `'${personal}'` : 'null'},company_email=${company ? `'${company}'` : 'null'} where employee_id='${id(1)}';`)
  const windowOff=()=>sql(`update ${control} set work_email_since=null,work_email_until=null where id;`)
  const workBefore=sql(`select jsonb_build_object('legacyHelper',pg_get_functiondef('private.preferred_delivery_email(text,text)'::regprocedure),
    'ledger',(select jsonb_agg(l order by id) from private.operational_email_delivery_ledger l),
    'outbox',(select jsonb_agg(o order by id) from private.notification_outbox o),
    'work',(select jsonb_agg(e order by id) from public.employees e),
    'accounts',(select jsonb_agg(a order by employee_id) from private.employee_accounts a),
    'time',(select jsonb_agg(t) from public.time_events t),'payroll',(select jsonb_agg(p) from private.payroll_rows p));`)
  const workAfter=()=>sql(`select jsonb_build_object('legacyHelper',pg_get_functiondef('private.preferred_delivery_email(text,text)'::regprocedure),
    'ledger',(select jsonb_agg(l order by id) from private.operational_email_delivery_ledger l),
    'outbox',(select jsonb_agg(o order by id) from private.notification_outbox o),
    'work',(select jsonb_agg(e order by id) from public.employees e),
    'accounts',(select jsonb_agg(a order by employee_id) from private.employee_accounts a),
    'time',(select jsonb_agg(t) from public.time_events t),'payroll',(select jsonb_agg(p) from private.payroll_rows p));`)
  check((workMailMigration.match(/^begin;$/gmu)??[]).length,1,'Work mail migration has a single transaction start')
  check((workMailMigration.match(/^commit;$/gmu)??[]).length,1,'Work mail migration has one transaction finish')
  sql(workMailMigration.replace(/^commit;$/mu,'rollback;'))
  check(sql("select to_regprocedure('public.service_can_send_work_dispatch_alert(uuid)') is null"),'t','Work mail rehearsal fully rolls back')
  const workDrift=spawnSync(join(bin,'psql'+extension),connection,{input:`begin;alter function private.operational_email_address(jsonb,uuid) set search_path='public';${workMailMigration.replace(/^begin;$/mu,'').replace(/^commit;$/mu,'rollback;')}`,encoding:'utf8',env:environment,windowsHide:true})
  check(workDrift.status!==0&&workDrift.stderr.includes('Operational work email dependency drift'),true,'Work email migration refuses to replace altered resolver')
  sql(workMailMigration)

  const existingWorkRouting = () => sql(`select jsonb_object_agg(signature,pg_get_functiondef(signature::regprocedure))
    from unnest(array['private.preferred_delivery_email(text,text)','private.operational_work_email_for_job(jsonb,uuid,text)',
      'private.operational_email_address(jsonb,uuid)','public.service_claim_operational_email_recipient(uuid,text,uuid)',
      'public.service_can_send_work_dispatch_alert(uuid)','private.prevent_backdated_operational_work_email_window()']) as inputs(signature);`)
  const routingBeforeContinuous = existingWorkRouting()
  sql(continuousWorkMailMigration.replace(/^commit;$/mu,'rollback;'))
  check(sql("select to_regprocedure('private.guard_continuous_operational_work_email()') is null"),'t','Continuous work mail rehearsal fully rolls back')
  const continuousDrift=spawnSync(join(bin,'psql'+extension),connection,{input:`begin;
    alter function private.operational_work_email_window_contains(timestamptz) set search_path='public';
    ${continuousWorkMailMigration.replace(/^begin;$/mu,'').replace(/^commit;$/mu,'rollback;')}`,
    encoding:'utf8',env:environment,windowsHide:true})
  check(continuousDrift.status!==0&&continuousDrift.stderr.includes('Continuous work email dependency drift'),true,'Continuous work mail refuses to replace an altered window predicate')
  sql(continuousWorkMailMigration)
  check(existingWorkRouting(),routingBeforeContinuous,'Continuous mode preserves the recipient, job, Dispatch, backdate, and claim rules')
  check(sql(`select work_email_continuous from ${control} where id`),'f','Continuous work mail installs disabled')
  check(sql(read('supabase/tests/operational_work_email_postflight.sql')).endsWith('|f'),true,'Read-only work email postflight confirms inactive install')
  check(workAfter(),workBefore,'Installation preserves canonical resolver, queue, ledger, employees, accounts, time and payroll byte-for-byte')
  check(sql(`select work_email_since is null and work_email_until is null from ${control} where id`),'t','Work mail installs disabled')
  for(const role of ['anon','authenticated','service_role']) {
    check(sql(`select has_table_privilege('${role}','${control}','select,update')`),'f',`${role} cannot alter or read the private window`)
    check(sql(`select has_function_privilege('${role}','public.service_can_send_work_dispatch_alert(uuid)','execute')`),role==='service_role'?'t':'f',`${role} dispatch proof privilege is exact`)
  }
  reject(`perform public.service_can_send_work_dispatch_alert('${id(980)}');`,'42501',false)
  reject(`update ${control} set work_email_since=statement_timestamp() where id;`,'23514',false)
  reject(`update ${control} set work_email_since=statement_timestamp(),work_email_until=statement_timestamp()+interval '25 hours' where id;`,'23514',false)
  reject(`update ${control} set work_email_since=statement_timestamp()-interval '1 minute',work_email_until=statement_timestamp()+interval '1 hour' where id;`,'23514',false)
  sql(`update private.employee_notification_preferences set announcements=true where employee_id='${id(1)}';`)
  setEmail(null,' Person.Work@GuardianshipSecurity.Net ')
  check(announcementClaim(580).state,'suppressed','Disabled window keeps work-only announcement blocked')
  seedJob(581,'announcement_published',105);resolveJob(581)
  seedJob(582,'announcement_published',105);resolveJob(582)
  sql(`insert into public.attendance_accountability_events(id,event_type) values('${id(980)}','call_off');`)
  check(dispatch(980),'f','Disabled window keeps Dispatch blocked')
  sql(`update ${control} set work_email_since=statement_timestamp(),work_email_until=statement_timestamp()+interval '1 hour',reason='Isolated temporary work mail test' where id;`)
  check(sql(read('supabase/tests/operational_work_email_postflight.sql')).endsWith('|t'),true,'Read-only work email postflight confirms active window')
  check(claim(581,1).state,'suppressed','An already-pending pre-window job is not replayed to work')
  check(claim(582,1).state,'suppressed','Retained audience from before activation cannot use the new route')
  check(dispatch(980),'f','Pre-window Dispatch retry is not newly enabled')
  const workClaim=announcementClaim(583)
  check([workClaim.state,workClaim.email,workClaim.workEmailApproved],['send','person.work@guardianshipsecurity.net',true],'Fresh work-only announcement uses a normalized, explicitly approved company address')
  check(claim(583,1).state,'held','Unresolved work claim is not replayed')
  finish(583,1,workClaim.attemptId,'accepted');check(finalize(583).status,'delivered','Approved work delivery finalizes through the original ledger')
  reject(`perform public.service_claim_operational_email_recipient('${id(583)}','general','${id(1)}');`,'22023')
  check(claim(580,1).state,'suppressed','Previously suppressed work address cannot be reopened')
  setEmail('personal@canary.example','person.work@guardianshipsecurity.net')
  const personal=announcementClaim(584)
  check([personal.email,personal.workEmailApproved],['personal@canary.example',undefined],'Personal wins and never carries the work proof')
  sql(`update private.employee_contacts set personal_email='personal@canary.example' where employee_id='${id(6)}';`)
  check(announcementClaim(585).state,'suppressed','Ambiguous preferred address remains denied, not rerouted to work')
  setEmail(null,'person.work@guardianshipsecurity.net')
  sql(`update private.employee_contacts set company_email=' PERSON.WORK@GUARDIANSHIPSECURITY.NET ' where employee_id='${id(6)}';`)
  check(announcementClaim(586).state,'suppressed','Duplicate company mailbox blocks a work claim')
  sql(`update private.employee_contacts set company_email=null,personal_email='person.work@guardianshipsecurity.net' where employee_id='${id(6)}';`)
  check(announcementClaim(587).state,'suppressed','Company mailbox duplicated as another personal contact is blocked')
  sql(`update private.employee_contacts set personal_email='person6@example.test' where employee_id='${id(6)}';`)
  setEmail(null,'dispatch@guardianshipsecurity.net')
  check(announcementClaim(588).state,'suppressed','Dedicated Dispatch mailbox is not an employee fallback')
  setEmail('work.personal@guardianshipsecurity.net',null)
  check(announcementClaim(589).state,'suppressed','A company mailbox in the personal field alone is not approved')
  setEmail(null,'mal formed@guardianshipsecurity.net')
  check(announcementClaim(590).state,'suppressed','Malformed work address is not approved')
  setEmail(null,'person.work@guardianshipsecurity.net')
  sql(`update private.employee_notification_preferences set announcements=false where employee_id='${id(1)}';`)
  check(announcementClaim(591).state,'suppressed','Recipient preferences still block optional work mail')
  sql(`update private.employee_notification_preferences set announcements=true where employee_id='${id(1)}';update private.employee_accounts set disabled_at=now() where employee_id='${id(1)}';`)
  check(announcementClaim(592).state,'suppressed','Disabled access still blocks work mail')
  sql(`update private.employee_accounts set disabled_at=null where employee_id='${id(1)}';`)
  seedJob(601,'schedule_published',102);resolveJob(601)
  check(claim(601,1).state,'suppressed','Schedule preferences still block work mail')
  sql(`update private.employee_notification_preferences set schedule_published=true where employee_id='${id(1)}';`)
  seedJob(593,'schedule_published',102);resolveJob(593)
  check(claim(593,1).workEmailApproved,true,'Eligible schedule publication can use work fallback')
  seedJob(594,'automatic_clock_out_employee',104);resolveJob(594,'timekeeping')
  check(claim(594,1,'timekeeping').workEmailApproved,true,'Eligible automatic clock-out notice can use work fallback')
  sql(`update public.employees set role='supervisor' where id='${id(1)}';
    insert into public.call_off_reports(id,shift_id,employee_id,replacement_needed) values('${id(802)}','${id(112)}','${id(6)}',true);`)
  seedJob(602,'call_off_supervisor_alert',802);resolveJob(602)
  check(claim(602,1).workEmailApproved,true,'Eligible supervisor call-off notice can use work fallback')
  seedJob(603,'call_off_supervisor_alert',802);resolveJob(603)
  sql(`update public.call_off_reports set resolved_at=now() where id='${id(802)}';update public.employees set role='guard' where id='${id(1)}';`)
  check(claim(603,1).state,'suppressed','Resolved/source-ineligible supervisor notices remain blocked')
  seedJob(595,'document_signature_required',109,1);resolveJob(595)
  check(claim(595,1).state,'suppressed','HR signature notices never use work fallback')
  sql(`update private.employee_notification_preferences set time_off_decision=true where employee_id='${id(1)}';`)
  seedJob(596,'time_off_decision',103,1);resolveJob(596,'time_off')
  check(claim(596,1,'time_off').state,'suppressed','Time-off decisions never use work fallback')
  sql(`insert into public.support_ticket_notifications(id,ticket_id,recipient_employee_id,message_type,attempt_count,attempted_at) values('${id(597)}','${id(107)}','${id(1)}','support_ticket_opened',1,now());`)
  resolveJob(597,'support');check(claim(597,1,'support').state,'suppressed','Ticket details never use work fallback')
  sql(`insert into public.employee_notifications(id,recipient_employee_id) values('${id(109)}','${id(1)}');
    insert into public.employee_notification_email_deliveries(id,notification_id,recipient_employee_id,attempt_count,attempted_at) values('${id(598)}','${id(109)}','${id(1)}',1,now());`)
  resolveJob(598,'employee');check(claim(598,1,'employee').state,'suppressed','Direct employee messages never use work fallback')
  sql(`insert into public.attendance_accountability_events(id,event_type,status,dispatch_notified_at) values
    ('${id(981)}','call_off','reported',null),('${id(982)}','called_in_sick','reported',null),
    ('${id(983)}','call_off','voided',null),('${id(984)}','call_off','reported',now()),('${id(985)}','other','reported',null);`)
  check([981,982,983,984,985,986].map(dispatch),['t','t','f','f','f','f'],'Only fresh, unnotified, non-voided Sick or Call-off events get the Dispatch proof')
  sql(`update ${control} set work_email_since=statement_timestamp(),work_email_until=statement_timestamp()+interval '50 milliseconds' where id;
    insert into public.attendance_accountability_events(id,event_type) values('${id(987)}','call_off');
    select pg_sleep(0.1);`)
  check(announcementClaim(599).state,'suppressed','Expired activation suppresses a later queued work claim')
  check(dispatch(987),'f','Expired activation stops an in-window Dispatch event')
  sql(`update ${control} set work_email_since=statement_timestamp(),work_email_until=statement_timestamp()+interval '1 hour' where id;
    insert into public.attendance_accountability_events(id,event_type) values('${id(988)}','call_off');`)
  check(dispatch(988),'t','Fresh Dispatch event eligible before explicit rollback')
  windowOff()
  check(announcementClaim(600).state,'suppressed','Cleared window restores personal-first-only routing')
  check(dispatch(988),'f','Same private rollback stops Dispatch')

  const continueWorkMail = `update ${control} set work_email_continuous=true,reason='Synthetic continuous work email activation' where id;`
  const disableContinuous = `update ${control} set work_email_continuous=false,reason='Synthetic continuous work email rollback' where id;`
  reject(continueWorkMail,'23514',false)
  sql(`update ${control} set work_email_since=statement_timestamp()+interval '1 hour',work_email_until=statement_timestamp()+interval '2 hours' where id;`)
  reject(continueWorkMail,'23514',false)
  sql(`update ${control} set guarded_enabled=false,work_email_since=statement_timestamp(),work_email_until=statement_timestamp()+interval '1 hour' where id;`)
  reject(continueWorkMail,'23514',false)
  sql(`update ${control} set guarded_enabled=true where id;`)
  windowOff()
  seedJob(610,'announcement_published',105);resolveJob(610)
  sql(`insert into public.attendance_accountability_events(id,event_type) values('${id(990)}','call_off');
    update ${control} set work_email_since=statement_timestamp(),work_email_until=statement_timestamp()+interval '1 second' where id;
    insert into private.notification_outbox(id,message_type,aggregate_id,attempt_count,attempted_at)
      values('${id(611)}','announcement_published','${id(105)}',1,now());
    insert into public.attendance_accountability_events(id,event_type) values('${id(991)}','call_off');
    ${continueWorkMail}
    select pg_sleep(1.05);`)
  check(sql(`select work_email_continuous and statement_timestamp()>=work_email_until from ${control} where id`),'t','Current cohort stays active past the original window end')
  check(sql(read('supabase/tests/operational_work_email_postflight.sql')).endsWith('|t|t'),true,'Read-only postflight confirms active continuous work mail after expiry')
  check(claim(610,1).state,'suppressed','Continuous adoption does not authorize a queued pre-window announcement')
  check(dispatch(990),'f','Continuous adoption does not authorize an older Dispatch event')
  resolveJob(611)
  const continuedClaim=claim(611,1)
  check([continuedClaim.state,continuedClaim.workEmailApproved],['send',true],'Announcement queued during the current cohort can use work email after expiry')
  check(claim(611,1).state,'held','Continuous adoption does not replay an outstanding provider claim')
  finish(611,1,continuedClaim.attemptId,'accepted')
  check(claim(611,1).state,'accepted','Continuous adoption does not replay a provider acceptance')
  check(claim(580,1).state,'suppressed','Continuous adoption does not reopen previously suppressed delivery')
  check(dispatch(991),'t','An eligible in-window Dispatch event still qualifies after expiry')
  check(announcementClaim(612).workEmailApproved,true,'A fresh announcement still gets the existing work-address proof after expiry')

  setEmail('personal@canary.example','person.work@guardianshipsecurity.net')
  const continuedPersonal=announcementClaim(613)
  check([continuedPersonal.email,continuedPersonal.workEmailApproved],['personal@canary.example',undefined],'Continuous mode leaves personal-first routing in force')
  setEmail(null,'person.work@guardianshipsecurity.net')
  seedJob(614,'document_signature_required',109,1);resolveJob(614)
  check(claim(614,1).state,'suppressed','Continuous mode still excludes HR signature notifications')

  sql(disableContinuous)
  check(announcementClaim(615).state,'suppressed','Turning continuous mode off after expiry stops work email')
  check(dispatch(991),'f','Turning continuous mode off after expiry stops Dispatch work email')
  reject(continueWorkMail,'23514',false)
  sql(`update ${control} set work_email_since=statement_timestamp(),work_email_until=statement_timestamp()+interval '1 hour',
    work_email_continuous=true,reason='Synthetic continuous work email fresh cutoff' where id;`)
  check(dispatch(991),'f','A fresh activation after expiry does not reopen the prior Dispatch cohort')
  windowOff()
  check(sql(`select work_email_continuous from ${control} where id`),'f','The existing clear-window rollback also clears continuous mode')

  sql(`update ${control} set work_email_since=statement_timestamp(),work_email_until=statement_timestamp()+interval '1 hour',
    work_email_continuous=true,reason='Synthetic window replacement check' where id;
    update ${control} set work_email_since=statement_timestamp(),work_email_until=statement_timestamp()+interval '2 hours' where id;`)
  check(sql(`select work_email_continuous from ${control} where id`),'f','Replacing a temporary window does not keep the previous continuous mode')
  windowOff()

  sql(`update ${control} set work_email_since=statement_timestamp(),work_email_until=statement_timestamp()+interval '1 second',
    work_email_continuous=true,reason='Synthetic guarded rollback check' where id;
    update ${control} set guarded_enabled=false where id;
    select pg_sleep(1.05);
    update ${control} set guarded_enabled=true where id;`)
  check(sql(`select work_email_continuous from ${control} where id`),'f','Disabling and then restoring the guarded route does not restore continuous mode')
  check(announcementClaim(616).state,'suppressed','Guard rollback followed by restoration leaves the expired temporary cutoff in force')
  windowOff()
  setEmail('updated@example.test',null)

  sql(`insert into public.employees select ('22000000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid,'active','guard' from generate_series(1,100000)n;
    insert into private.employee_contacts select id,'scale-'||id||'@example.test',null from public.employees where id::text like '22000000%';analyze public.employees;analyze private.employee_contacts;`)
  const statement=`select 1 from public.employees e join private.employee_contacts c on c.employee_id=e.id where e.status in('active','leave') and private.preferred_delivery_email(c.personal_email,c.company_email)='updated@example.test' and e.id<>'${id(1)}'`
  check(sql("select to_regclass('private.operational_email_current_address_idx') is not null"),'t','Migration installs measured private lookup index')
  sql('drop index private.operational_email_current_address_idx;')
  const beforePlan=JSON.parse(sql(`explain(analyze,format json,timing off) ${statement}`))[0]
  sql('create index operational_email_current_address_idx on private.employee_contacts(private.preferred_delivery_email(personal_email,company_email));analyze private.employee_contacts;')
  const afterPlan=JSON.parse(sql(`explain(analyze,format json,timing off) ${statement}`))[0]
  check(JSON.stringify(afterPlan).includes('operational_email_current_address_idx'),true,'Canonical address ambiguity lookup uses tested expression index')
  sql(`update private.employee_contacts set company_email='person.work@guardianshipsecurity.net' where employee_id='${id(1)}';analyze private.employee_contacts;`)
  const workLookup=JSON.parse(sql(`explain (analyze,format json,timing off) select 1 from private.employee_contacts c join public.employees e on e.id=c.employee_id
    where c.employee_id<>'${id(6)}' and e.status in('active','leave') and (
      (lower(split_part(btrim(c.company_email),'@',2))='guardianshipsecurity.net' and lower(btrim(c.company_email))='person.work@guardianshipsecurity.net')
      or (lower(split_part(btrim(c.personal_email),'@',2))='guardianshipsecurity.net' and lower(btrim(c.personal_email))='person.work@guardianshipsecurity.net'));`))[0]
  for(const name of ['operational_work_email_personal_contact_idx','operational_work_email_company_contact_idx']) {
    check(JSON.stringify(workLookup).includes(name),true,`Company ownership check uses ${name}`)
  }
  const enqueueSource = read('supabase/migrations/20260913175135_absence_coverage_workflow.sql')
  const enqueueStart = enqueueSource.indexOf('create or replace function private.enqueue_published_announcement()')
  assert.ok(enqueueStart >= 0)
  const enqueueEnd = enqueueSource.indexOf('$$;', enqueueStart)
  assert.ok(enqueueEnd > enqueueStart)
  const pilotMigration = read('supabase/migrations/20261211235500_sygshift_work_email_delivery_pilot.sql')
  assert.equal((pilotMigration.match(/^begin;$/gmu) ?? []).length, 1)
  assert.equal((pilotMigration.match(/^commit;$/gmu) ?? []).length, 1)
  const pilotSetup = enqueueSource.slice(enqueueStart, enqueueEnd + 3) + '\n' + pilotMigration.replace(/^begin;$|^commit;$/gmu, '')
  const pilotRegression = read('supabase/tests/sygshift_work_email_delivery_pilot_regression.sql')
  const pilotFixture = pilotRegression.replace('-- INSTALL REVIEWED PILOT SQL HERE', () => pilotSetup)
  sql(`begin;\n${pilotFixture}\nrollback;`)
  check(sql("select to_regclass('private.sygshift_work_email_pilot') is null"), 't', 'Pilot regression rolled back all fixture changes')

  const workFirstMigration = read('supabase/migrations/20261212004300_operational_work_email_first.sql')
  assert.equal((workFirstMigration.match(/^begin;$/gmu) ?? []).length, 1)
  assert.equal((workFirstMigration.match(/^commit;$/gmu) ?? []).length, 1)
  const workFirstSetup = workFirstMigration.replace(/^begin;$|^commit;$/gmu, '')
  const workFirstDrift = spawnSync(join(bin,'psql'+extension), connection, {
    input: `begin;\n${pilotFixture}\nalter function private.operational_email_address(jsonb,uuid) set search_path='public';\n${workFirstSetup}\nrollback;`,
    encoding:'utf8',env:environment,windowsHide:true,
  })
  check(workFirstDrift.status !== 0 && workFirstDrift.stderr.includes('Operational work-first recipient resolver dependency drift'), true,
    'Work-first migration refuses to replace an altered pilot resolver')
  const workFirstRegression = read('supabase/tests/operational_work_email_first_regression.sql')
  const workFirstPostflight = read('supabase/tests/operational_work_email_first_postflight.sql').replace(/^begin read only;$|^rollback;$/gmu, '')
  const pilotCancellation = '  update private.sygshift_work_email_pilot set canceled_at=clock_timestamp() where id;'
  const cancellationIndex = pilotFixture.indexOf(pilotCancellation)
  assert.ok(cancellationIndex >= 0 && cancellationIndex === pilotFixture.lastIndexOf(pilotCancellation))
  const activePilotFixture = pilotFixture.slice(0, cancellationIndex) + 'end $$;\n'
  const workFirstResult = sql(`begin;\n${activePilotFixture}\n${workFirstSetup}\n${workFirstPostflight}\n${workFirstRegression}\nrollback;`)
  check(workFirstResult.endsWith('|f'), true, 'Work-first postflight confirms inactive install')
  check(sql("select to_regprocedure('private.guard_operational_work_first_cutoff()') is null"), 't', 'Work-first regression rolled back all fixture changes')
  const systemMigration = read('supabase/migrations/20261214193000_system_work_email_first.sql')
  assert.equal((systemMigration.match(/^begin;$/gmu) ?? []).length, 1)
  assert.equal((systemMigration.match(/^commit;$/gmu) ?? []).length, 1)
  const systemSetup = systemMigration.replace(/^begin;$|^commit;$/gmu, '')
  const systemPostflight = read('supabase/tests/system_work_email_first_postflight.sql').replace(/^begin read only;$|^rollback;$/gmu, '')
  const systemRegression = read('supabase/tests/system_work_email_first_regression.sql')
  const previous = [activePilotFixture, workFirstSetup, workFirstRegression].join('\n')
  const systemDrift = spawnSync(join(bin,'psql'+extension),connection,{
    input: `begin;\n${previous}\nalter function private.operational_work_email_for_job(jsonb,uuid,text) set search_path='public';\n${systemSetup}\nrollback;`,
    encoding:'utf8',env:environment,windowsHide:true,
  })
  check(systemDrift.status !== 0 && systemDrift.stderr.includes('System work email dependency drift'), true,
    'System work routing rejects changed validator privileges')
  const ticketMigration = read('supabase/migrations/20261222183909_authorized_ticket_email_context.sql')
  assert.match(ticketMigration, /^begin;[\s\S]*\bcommit;\s*$/iu)
  const ticketSetup = ticketMigration.replace(/^begin;/iu, '').replace(/\bcommit;\s*$/iu, '')
  const ticketDependency = (migrationFile, routine) => {
    const source = read('supabase/migrations/' + migrationFile)
    const start = source.indexOf('function private.' + routine + '(')
    const end = source.indexOf('$$;', start)
    assert(start >= 0 && end > start, 'Missing ticket access dependency: ' + routine)
    return 'create ' + source.slice(start, end + 3)
  }
  const desk = '20261124231044_sygilant_technology_ticket_workspace.sql'
  const ticketRegression = [
    ticketDependency('20260906125806_support_ticket_system.sql', 'support_route_permission'),
    ticketDependency(desk, 'sygilant_technology_ticket_staff_allowed_v1'),
    ticketDependency(desk, 'sygilant_technology_ticket_destination_v1'),
    read('supabase/tests/authorized_ticket_email_context_regression.sql'),
  ].join('\n')
  const noticeMigration = read('supabase/migrations/20261222184034_operational_notice_context.sql')
  assert.match(noticeMigration, /^begin;[\s\S]*\bcommit;\s*$/iu)
  const noticeSetup = noticeMigration.replace(/^begin;/iu, '').replace(/\bcommit;\s*$/iu, '')
  const noticeRegression = read('supabase/tests/operational_notice_context_regression.sql')
  const rehearsal = ['begin;', 'set local plpgsql.check_asserts=on;', previous, systemSetup, systemPostflight, systemRegression,
    ticketSetup, ticketRegression, noticeSetup, noticeRegression, systemPostflight, 'rollback;'].join('\n')
  assert.equal((rehearsal.match(/^begin;$/gimu) ?? []).length, 1)
  assert.equal((rehearsal.match(/^commit;$/gimu) ?? []).length, 0)
  assert.equal((rehearsal.match(/^rollback;$/gimu) ?? []).length, 1)
  check(sql(rehearsal).split(/\r?\n/u).map(row => row.split('|').at(-1)), ['f','t'], 'System work mail installs inactive and passes scoped activation checks')
  check(sql("select to_regprocedure('private.system_work_email_scope(jsonb,uuid)') is null"), 't', 'System routing rehearsal rolled back')
  check(sql("select to_regprocedure('private.approved_ticket_email_fields(jsonb,uuid,uuid)') is null"), 't', 'Ticket email context rehearsal rolled back')
  check(sql("select to_regprocedure('private.system_notice_fields(jsonb,uuid)') is null"), 't', 'Operational notice context rehearsal rolled back')
  const priorRoutine = (file, signature) => {
    const source = read('supabase/migrations/' + file)
    const start = source.indexOf('create or replace function public.' + signature + '(')
    const end = source.indexOf('$$;', start)
    assert(start >= 0 && end > start, 'Missing notification source: ' + signature)
    return source.slice(start, end + 3)
  }
  const communications = read('supabase/migrations/20260829120000_communications_workspaces.sql')
  const retrySchema = communications.slice(communications.indexOf('create table if not exists private.notification_retry_events ('), communications.indexOf('notification_retry_events_count check (affected_count >= 0)') + 'notification_retry_events_count check (affected_count >= 0)'.length) + ');'
  const outcomes = read('supabase/migrations/20261224215426_notification_delivery_evidence.sql')
  assert.match(outcomes, /^begin;[\s\S]*\bcommit;\s*$/iu)
  const deliveryRegression = [
    'begin; set local plpgsql.check_asserts=on;',
    read('supabase/tests/notification_delivery_fixture.sql'), retrySchema,
    read('supabase/migrations/20260704195500_actionable_schedule_review_counts.sql'),
    read('supabase/migrations/20260910090000_effective_role_operations_report_access.sql').replace(/^begin;/iu,'').replace(/\bcommit;\s*$/iu,''),
    priorRoutine('20260829120000_communications_workspaces.sql', 'retry_notification_job'),
    priorRoutine('20260829120000_communications_workspaces.sql', 'retry_all_failed_notifications'),
    priorRoutine('20260910110000_time_segments_and_request_notifications.sql', 'get_my_notifications'),
    priorRoutine('20261005123949_call_off_alert_lifecycle_retirement.sql', 'service_process_shift_coverage_notification_waves'),
    outcomes.replace(/^begin;/iu,'').replace(/\bcommit;\s*$/iu,''),
    read('supabase/tests/notification_delivery_evidence.sql'), 'rollback;',
  ].join('\n')
  assert.equal((deliveryRegression.match(/^begin;/gimu) ?? []).length, 1)
  assert.equal((deliveryRegression.match(/^commit;/gimu) ?? []).length, 0)
  check(sql(deliveryRegression), '', 'Delivery outcomes, guarded retries and localized coverage notices pass in isolation')
  check(sql("select to_regprocedure('private.delivery_disposition(private.notification_outbox)') is null"), 't', 'Delivery outcome rehearsal rolled back')
  console.log(JSON.stringify({checks,passed:true,workEmailPilotPassed:true,workFirstPassed:true,systemWorkFirstPassed:true,ticketContextPassed:true,noticeContextPassed:true,productionConnections:0,scaleRows:100000,addressLookupMs:{unindexed:beforePlan['Execution Time'],indexed:afterPlan['Execution Time'],workIndexed:workLookup['Execution Time']}}))
} catch(error) {failure=error;throw error} finally {stopIsolatedPostgres({data,run,started,priorError:failure})}
