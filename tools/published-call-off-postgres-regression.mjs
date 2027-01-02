import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import net from 'node:net'
import { isolatedPostgresRuntime, startIsolatedPostgres, stopIsolatedPostgres } from './isolated-postgres-startup.mjs'

assert.equal(process.versions.node,'24.19.0')
const environment=Object.fromEntries(Object.entries(process.env).filter(([key])=>!/^PG|^(?:DATABASE_URL|SUPABASE_)/iu.test(key)))
const {bin,extension}=isolatedPostgresRuntime({platform:process.platform,override:process.env.POSTGRES_BIN,environment})
const directory=mkdtempSync(join(tmpdir(),'sygshift-published-call-off-'));const data=join(directory,'data')
const listener=net.createServer();await new Promise((yes,no)=>{listener.once('error',no);listener.listen(0,'127.0.0.1',yes)})
const port=listener.address().port;await new Promise((yes,no)=>listener.close(error=>error?no(error):yes()))
const run=(name,args,input)=>{const result=spawnSync(join(bin,name+extension),args,{input,encoding:'utf8',env:environment,windowsHide:true,timeout:30000,maxBuffer:8*1024*1024,...(name==='pg_ctl'?{stdio:'ignore'}:{})});assert.equal(result.status,0,result.stderr||result.error?.message);return(result.stdout??'').trim()}
const connection=['-X','--no-password','-h','127.0.0.1','-p',String(port),'-U','postgres','-d','postgres','-v','ON_ERROR_STOP=1','-qAt','-f','-']
const sql=source=>run('psql',connection,source)
const read=path=>readFileSync(resolve(path),'utf8').replaceAll('\r\n','\n')
const extract=(path,name)=>{const source=read(path);const start=source.search(new RegExp(`create (?:or replace )?function ${name.replaceAll('.','\\.')}\\(`,'iu'));assert(start>=0,name);const end=source.indexOf('$$;',start);assert(end>start,name);return source.slice(start,end+3).replace(/create function/iu,'create or replace function')}
const base='supabase/migrations/20260928203430_rebuild_time_off_request_center.sql'
const canonical='supabase/migrations/20260930133740_accountability_calloff_idempotency_repair.sql'
const sqlBlock=(path,label)=>{
  const marker='$'+label+'$'
  const file=read(path)
  const start=file.indexOf('do '+marker)
  const end=file.indexOf(marker+';',start)
  assert(start>=0&&end>start)
  return file.slice(start,end+marker.length+1)
}
const migration=read('supabase/migrations/20270101234655_published_call_off_assignments.sql')
const actor=n=>"set fixture.actor='10000000-0000-4000-8000-00000000000"+n+"';"
const payload=(n=2)=>JSON.parse(sql(actor(n)+'select public.get_request_center_payload()'))
const ids=()=>payload().upcomingAssignments.map(a=>a.shift.id)
const sample=i=>sql('select private.sample('+i+')')
let started=false, failure
try {
  run('initdb',['-D',data,'-U','postgres','-A','trust','--no-locale','-E','UTF8'])
  startIsolatedPostgres({data,directory,port,run,utc:true})
  started=true
  sql(read('tests/fixtures/time-off-cancellation-postgres.sql'))
  sql(read('tests/fixtures/published-call-off-assignments.sql'))
  sql(extract(base,'public.get_request_center_payload'))
  sql(sqlBlock(canonical,'request_center_canonical_call_offs'))
  sql(sqlBlock('supabase/migrations/20261005123949_call_off_alert_lifecycle_retirement.sql','request_center_call_off_lifecycle'))
  sql(extract(canonical,'private.resolve_published_accountability_shift'))
  const before=payload()
  assert.equal(before.upcomingAssignments.length,92)
  assert.equal(before.callOffs.length,1)
  const manager=payload(1)
  assert.equal(manager.upcomingAssignments.length,0)
  const snapshot=()=>sql("select jsonb_build_array((select jsonb_agg(a order by id) from public.shifts a),(select jsonb_agg(a order by id) from public.schedules a),(select jsonb_agg(a order by id) from public.shift_assignments a))")
  const preserved=snapshot()
  assert.deepEqual(migration.match(/^(?:begin|commit|rollback);$/gmu),['begin;','commit;'])
  sql(migration.replace(/^commit;$/mu,'rollback;'))
  assert.deepEqual(payload(),before)
  sql(migration)
  const after=payload()
  const published=[89,25,94,88].map(sample)
  const accepted=ids()
  assert.deepEqual([...accepted].sort(),[...published].sort())
  assert.equal(accepted[0],published[0])
  assert.deepEqual({...after,upcomingAssignments:[]},{...before,upcomingAssignments:[]})
  assert.deepEqual(payload(1),manager)
  assert.deepEqual(payload(3).upcomingAssignments.map(a=>a.shift.id),[sample(93)])
  assert.equal(snapshot(),preserved)
  const stress=sql(actor(2)+"select count(*) from generate_series(1,200) i where jsonb_array_length(public.get_request_center_payload()->'upcomingAssignments') + i = 4 + i")
  assert.equal(stress,'200')
  // Use the real resolver at the write boundary; store only a synthetic receipt locally.
  const saved=sql(actor(2)+"insert into public.call_off_reports(employee_id,shift_id,reason) select private.current_employee_id(), private.resolve_published_accountability_shift((a#>>'{shift,id}')::uuid,private.current_employee_id()),'Test only' from jsonb_array_elements(public.get_request_center_payload()->'upcomingAssignments') a returning shift_id;")
  assert.deepEqual(saved.split(/\r?\n/u).sort(),published.sort())
  assert.equal(payload().callOffs.length,5)
  assert.equal(snapshot(),preserved)
  assert.equal(sql(actor(2)+'select private.resolve_published_accountability_shift(private.sample(3),private.current_employee_id()) is null'),'t')
  console.log(JSON.stringify({passed:true,productionConnections:0,previous:92,eligible:4,reads:200,verifiedResolver:true}))
} catch(error) {failure=error;throw error}
finally {stopIsolatedPostgres({data,run,started,priorError:failure})}
