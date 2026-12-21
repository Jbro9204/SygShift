import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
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
const directory = mkdtempSync(join(tmpdir(), 'sygshift-scheduled-overtime-'))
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
const sql = (input) => run('psql', ['-X', '--no-password', '-h', '127.0.0.1', '-p', String(port), '-U', 'postgres', '-d', 'postgres', '-v', 'ON_ERROR_STOP=1', '-qAt', '-f', '-'], { input })
const read = (file) => readFileSync(file, 'utf8').replaceAll('\r\n', '\n')
const migration = (file) => read('supabase/migrations/' + file + '.sql')
const extract = (file, name) => {
  const match = migration(file).match(new RegExp('create(?: or replace)? function ' + name.replaceAll('.', '\\.') + '\\([^]*?\\n\\$\\$;', 'iu'))
  assert(match, 'Missing canonical function ' + name)
  return match[0]
}
const dst = '20260925182312_enforce_schedule_dst_boundaries'
const dispatch = '20260903132400_concurrent_dispatch_phone_duty'
const guardrail = '20260831051000_schedule_overtime_guardrail'
const overlap = '20260903202000_scheduler_dispatch_overlap_acknowledgement'
const calculator = migration('20261221164000_overtime_minutes_v3').match(/^[^]*?revoke all on function private\.overtime_minutes_v3\(jsonb\)[^;]*;/iu)
assert(calculator, 'Missing canonical payroll calculator')

// Keep identity, availability, credential lookup and response serialization
// isolated. Use the real scheduler guards, RPC chain and calculation logic.
const fixture = `
create role anon; create role authenticated; create role service_role;
create schema auth; create schema private;
create table auth.users(id uuid primary key, email text);
create table private.employee_accounts(employee_id uuid,auth_user_id uuid,activated_at timestamptz);
create table private.audit_events(auth_user_id uuid,employee_id uuid,schema_name text,table_name text,operation text,row_id text,new_record jsonb);
create table private.payroll_rules(id bool primary key,time_zone text,payroll_week_start_time time,week_starts_on int,daily_overtime_minutes int,weekly_overtime_minutes int);
insert into private.payroll_rules values(true,'America/Denver','00:00',0,720,2400);
create table public.employees(id uuid primary key,first_name text,last_name text,role text,time_zone text,status text default 'active',
  employee_number text default 'QA',employment_type text default 'full_time',work_classification text,job_title text);
create table public.schedules(id uuid primary key,week_starts_on date,revision int,status text,created_by uuid,published_at timestamptz,published_by uuid,previous_revision_id uuid,unique(week_starts_on,revision));
create table public.events(id uuid primary key,location_name text,name text,site_id uuid);
create table public.sites(id uuid primary key,code text,name text,time_zone text,supports_dispatch_phone_duty boolean,active bool default true);
create table public.posts(id uuid primary key,site_id uuid,name text,requires_armed boolean,active bool default true);
create table public.shifts(id uuid primary key,schedule_id uuid,post_id uuid,event_id uuid,starts_at timestamptz,ends_at timestamptz,time_zone text,
  headcount_required int,requires_armed bool,is_open bool,is_overtime bool,work_type text,payroll_category text,created_by uuid,
  assignment_type text not null default 'standard',canceled_at timestamptz,updated_at timestamptz);
create table public.shift_assignments(id uuid primary key default gen_random_uuid(),shift_id uuid,employee_id uuid,status text,assigned_by uuid,assigned_at timestamptz default now(),canceled_at timestamptz,unique(shift_id,employee_id));
create table public.schedule_assignment_overrides(id uuid primary key default gen_random_uuid(),shift_id uuid,employee_id uuid,override_kind text,note text,created_by uuid,created_at timestamptz default now());
create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
create function private.current_employee_id() returns uuid language sql stable as $$select employee_id from private.employee_accounts where auth_user_id=auth.uid()$$;
create function public.has_mfa() returns boolean language sql stable as $$select current_setting('request.jwt.claims',true)::jsonb->>'aal'='aal2'$$;
create function public.is_supervisor_or_admin() returns boolean language sql stable as $$select exists(select from public.employees where id=private.current_employee_id() and role='admin')$$;
create function public.has_effective_permission(text) returns boolean language sql stable as $$select public.has_mfa() and public.is_supervisor_or_admin()$$;
create function public.has_any_effective_permission(text[]) returns boolean language sql stable as $$select public.has_effective_permission($1[1])$$;
create function public.has_valid_credential(uuid,text,date) returns boolean language sql stable as $$select false$$;
create function private.active_shift_assignment_count(uuid) returns integer language sql stable as $$select count(*)::integer from public.shift_assignments where shift_id=$1 and canceled_at is null$$;
create function private.assignment_availability_conflict(uuid,timestamptz,timestamptz,text) returns uuid language sql stable as $$select null::uuid$$;
create function public.get_weekly_schedule_payload(date) returns jsonb language sql stable as $$select '{}'::jsonb$$;
${extract('20260821203000_permission_enforcement_integrity', 'private.can_manage_schedule_drafts')}
${extract('20260728093000_production_regression_repair', 'private.can_override_schedule_warnings')}
${extract('20260818121000_timekeeping_operations_workflows', 'private.timekeeping_require_permission')}
${extract('20260906154620_dispatch_primary_shift_timekeeping', 'private.shift_assignment_type')}
${extract('20260826200000_scheduler_mixed_coverage_assignments', 'public.scheduler_add_draft_shift_assignment')}
alter function public.scheduler_add_draft_shift_assignment(uuid,uuid,text,text) rename to scheduler_add_draft_shift_assignment_core;
${extract(guardrail, 'public.scheduler_add_draft_shift_assignment_v2')}
${extract(guardrail, 'public.get_scheduled_overtime_preview')}
${extract(overlap, 'private.concurrent_dispatch_overlap_preview')}
${extract(overlap, 'public.scheduler_add_draft_shift_assignment_v3')}
${extract(dst, 'private.validate_schedule_wall_clock_range')}
${extract(dst, 'public.get_scheduled_overtime_create_preview_v2')}
${extract(dst, 'public.get_scheduled_overtime_update_preview_v2')}
${extract(dispatch, 'private.scheduled_overtime_preview')}
${extract(dispatch, 'private.scheduled_overtime_create_preview')}
${extract(dispatch, 'private.scheduled_overtime_update_preview')}
${extract('20260903154821_scheduled_overtime_forecast_report', 'public.get_scheduled_overtime_forecast')}
revoke all on all functions in schema private from public,anon,authenticated;
revoke all on all functions in schema public from public,anon;
grant execute on all functions in schema public to authenticated;
${calculator[0]}
`

let started = false, priorError
try {
  run('initdb', ['-D', data, '-U', 'postgres', '--auth-local=trust', '--auth-host=trust', '--encoding=UTF8', '--locale=C'])
  startIsolatedPostgres({ data, directory, port, run, utc: true })
  started = true
  sql(fixture)
  sql(migration('20261221164001_scheduled_overtime_alignment'))
  sql(read('supabase/tests/scheduled_overtime_alignment_regression.sql'))
  assert.equal(sql('select count(*) from public.shift_assignments;'), '0')
  console.log('Scheduled overtime: forecast, preview, assignment approval, edits, dispatch exclusion and MFA checks passed in isolated PostgreSQL; all fixtures rolled back.')
} catch (error) { priorError = error; throw error } finally { stopIsolatedPostgres({ data, run, started, priorError }) }
