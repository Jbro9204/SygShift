// Browser QA only: no auth, network, storage or publication endpoint.
export const isSupabaseConfigured = true
export const deactivateSharedIdentitySupabaseSession = () => undefined
export const activateSharedIdentitySupabaseSession = () => { throw new Error('No shared sessions in scheduler QA') }
export const isConfirmedInvalidSharedIdentitySupabaseSessionError = () => false
export const isTransientSharedIdentitySupabaseSessionError = () => false
export const isActiveSupabaseClient = () => true
const id = (n: number) => 'bb88e823-ecf5-4ac1-b33e-' + String(n).padStart(12,'0')
const time_zone = 'America/Denver'
const site = { id:id(80), code:'TEST', name:'Site T', time_zone:sessionStorage.getItem('central-site')?'America/Chicago':time_zone }
const post = { id:id(81), name:'Front Gate', site, requires_armed:false }
const armedPost = { ...post, id:id(82), name:'Armed Gate', requires_armed:true }
const restrictedPost = { ...post, id:id(83), name:'Restricted Gate', site:{ ...site, id:id(84), name:'Site R' } }
const people = ['McTester', 'Relief', 'Blocked', 'Full'].map((last_name, i) => ({
  id:id(i), first_name:'Test', last_name, preferred_name:null, employee_number:'TEST-'+i,
  role:'guard', employment_type:'hourly', has_armed_guard_credential:i===1, time_zone,
}))
const week = '2030-01-06'
const shift = { id:id(30), post, event:null, versionToken:'synthetic', notes:null, starts_at:'2030-01-08T15:00:00Z', ends_at:'2030-01-08T23:00:00Z',
  time_zone, headcount_required:1, requires_armed:false, is_open:true, is_overtime:false, assignments:[] }
const draft = { id:id(71), revision:2, week_starts_on:week, status:'draft', published_at:null, shifts:[shift] }
const history: string[] = []
Object.assign(window, { fixtureCalls:history })
let payrollRefresh: { fromDate: string; throughDate: string } | undefined
export function setPayrollRefresh(review: { fromDate: string; throughDate: string }) {
  payrollRefresh = review
}
let restricted = false
let saved = ''
// These cases exist only in the isolated Scheduler harness. All effects stay in
// this module's memory and reset on reload. Deliberately model a non-scheduler
// with time-off authority, not an admin or a holder of schedule overrides.
const leaveScenario = sessionStorage.getItem('scheduler-leave')
const hrPermissions = ['schedule.view','schedule.manage','schedule.publish','apps.sygshift.access','requests.view','requests.manage']
const asOf = '2030-01-07T17:00:00Z'
let leaveCleared = false
let staffingActive = leaveScenario === 'dispatch'
let staffed = false
const staffedDraft = () => ({ ...draft, shifts: [{ ...shift, is_open:false, assignments:[{id:id(42),status:'assigned',employee:people[0]}] }] })
function timeOffPage(args:Record<string,any>) {
  if (!leaveScenario || leaveScenario === 'denied') throw new Error('No time-off authority in this fixture')
  const search = (args.target_search || '').toLowerCase()
  if (!args.target_request_id && !['test-0','test mctester'].includes(search)) throw new Error('Expected an employee search')
  if (args.target_request_id && (search || args.target_status !== 'all' || args.target_bucket !== 'all')) throw new Error('Unexpected filters on exact request')
  const current = leaveScenario === 'current'
  const partial = leaveScenario === 'partial'
  const locked = leaveScenario === 'locked' && args.target_request_id === id(50)
  const request = (number:number, start:string, end:string, active:boolean) => ({
    id:id(number), employeeId:people[0].id, employeeName:'Test McTester', employeeNumber:people[0].employee_number,
    startsOn:start,endsOn:'2030-01-' + (number === 50 ? partial ? '09' : '08' : '10'),partialDayStart:null,partialDayEnd:null,
    requestType:'unpaid_time_off',employmentType:'hourly',payTreatment:'unpaid',reason:null,
    status:'approved',decisionNote:null,createdAt:'2029-12-01T12:00:00Z',returnOn:end,
    cancellationContext:{phase:active?'in_progress':'future',canCancel:!active && !locked,canEndNow:active,
      ...(partial && number===50 ? {revision:leaveCleared ? 1 : 0,firstReleasableOn:'2030-01-08',canReleaseDates:!leaveCleared,
        remaining:[{from:leaveCleared?'2030-01-09':'2030-01-08',through:'2030-01-09',
          startsAt:(leaveCleared?'2030-01-09':'2030-01-08')+'T07:00:00Z',endsAt:'2030-01-10T07:00:00Z'}],
        released:leaveCleared?[{from:'2030-01-08',through:'2030-01-08',recordedAt:asOf}]:[]} : {}),
      blockReason:locked?'A locked payroll export covers this employee and date range.':null,
      startsAt:start+'T07:00:00Z', endsAt:end+'T07:00:00Z',timeZone:time_zone},
  })
  const items = [
    request(51,'2030-01-10','2030-01-11',false),
    ...(!leaveCleared || partial ? [request(50,current?'2030-01-07':'2030-01-08',partial?'2030-01-10':'2030-01-09',current)] : []),
  ].filter(row => !args.target_request_id || row.id === args.target_request_id)
  return {employeeId:id(20),employeeTimeZone:time_zone,permissions:{canManage:true},items,
    counts:{all:2,pending:0,approved:items.length,declined:0,withdrawn:0,canceled:0,endedEarly:0,closed:0,pastOrClosed:0,upcoming:items.length,history:2},
    page:{limit:args.target_limit,total:items.length,currentCursor:{version:1,scope:'a'.repeat(64),asOf,createdAt:null,id:null},
      nextCursor:null,hasMore:false,asOf},
    filters:{search,status:args.target_status,bucket:args.target_bucket,requestId:args.target_request_id}}
}
function lookup(name: string, args: Record<string,any> = {}) {
  history.push(name)
  const preview = (employeeId:string) => {
    const i = people.findIndex(p => p.id === employeeId)
    const currentMinutes = [32,36,16,40][i] * 60
    const proposedMinutes = 480 * (name === 'get_scheduled_overtime_create_preview_v2' ? args.shift_operational_dates.length : 1)
    const resultingMinutes = currentMinutes + proposedMinutes
    const overtimeMinutes = Math.max(0, resultingMinutes - 2400)
    return {employeeId,shiftId:args.target_shift_id??shift.id,currentMinutes,proposedMinutes,resultingMinutes,overtimeMinutes,
      additionalOvertimeMinutes:overtimeMinutes,requiresOverride:overtimeMinutes>0,weekStartsOn:week,weekEndsOn:'2030-01-12',countedShifts:[]}
  }
  switch(name) {
    case 'get_timekeeping_review_v2':
      if (!payrollRefresh || args.target_from_date !== payrollRefresh.fromDate || args.target_through_date !== payrollRefresh.throughDate)
        throw new Error('Unexpected payroll review period')
      return payrollRefresh
    case 'get_session_context_emergency': return {
      employee_id:id(20),username:'test.scheduler',display_name:'Test Scheduler',time_zone,
      role:leaveScenario === 'dispatch' ? 'dispatcher' : leaveScenario && leaveScenario !== 'denied' ? 'guard' : 'scheduler',
      permissions:leaveScenario === 'dispatch' ? ['scheduler.view','schedule.view','apps.sygshift.access'] :
        leaveScenario && leaveScenario !== 'denied' ? hrPermissions :
        ['scheduler.view','schedule.view','scheduler.manage','schedule.manage','schedule.override_warnings','sites.manage'],
      accessGeneration:1,active:true,authSessionActive:true,emergencyAccessEnforced:true,emergencyAccessState:'active',
      has_mfa:true,mfa_required:true,mfa_enrolled_at:null,must_change_password:false,password_changed_at:null,
    }
    case 'get_published_weekly_schedule_payload': {
      const start = args.target_week_starts_on
      if (start !== '2026-12-20' && start !== '2026-12-27') return null
      return {id:id(start === '2026-12-20' ? 72 : 73),week_starts_on:start,revision:start === '2026-12-20' ? 31 : 32,
        status:'published',published_at:'2026-12-19T12:00:00Z',shifts:[{
          ...shift,starts_at:start+'T16:00:00Z',ends_at:start+'T20:00:00Z',is_open:false,
          assignment_type:'standard',work_type:'post',payrollCategory:'regular',coverage:null,
          assignments:[{id:id(42),status:'assigned',employee:people[0]}],
        }]}
    }
    case 'get_weekly_schedule_payload': {
      if (staffed && args.target_week_starts_on === week) return staffedDraft()
      if (leaveScenario === 'locked' && args.target_week_starts_on === week) {
        return {...draft,shifts:[{...shift,headcount_required:2,assignments:[{id:id(42),status:'assigned',employee:people[1]}]}]}
      }
      if (args.target_week_starts_on === week && sessionStorage.getItem('multi-seat')) {
        return {...draft,shifts:[{...shift,headcount_required:3,assignments:[{id:id(42),status:'assigned',employee:people[0]}]}]}
      }
      if (args.target_week_starts_on === week && sessionStorage.getItem('open-week')) {
        const shifts = Array.from({ length: 7 }, (_, i) => {
          const date = '2030-01-' + String(6 + i).padStart(2,'0')
          return { ...shift, id:id(30+i), post:i<5?post:restrictedPost,
            starts_at:date+'T15:00:00Z', ends_at:date+'T23:00:00Z' }
        })
        return {...draft,revision:11,shifts}
      }
      if (args.target_week_starts_on === week && sessionStorage.getItem('assigned-days')) {
        const assigned = ['2030-01-06','2030-01-07'].map((date,i)=>({
          ...shift, id:id(31+i), is_open:false, starts_at:date+'T15:00:00Z', ends_at:date+'T23:00:00Z',
          assignments:[{id:id(41+i),status:'assigned',employee:people[0]}],
        }))
        return {...draft,shifts:[...assigned,shift]}
      }
      return {...draft,week_starts_on:args.target_week_starts_on}
    }
    case 'get_schedule_builder_options': return {employees:people,posts:[post,armedPost,restrictedPost]}
    case 'get_maintenance_status': return {active:[],recentlyCompleted:[],upcoming:[],serverTime:sessionStorage.getItem('server-time')??'2030-01-07T17:00:00Z'}
    case 'get_availability_workspace': return {role:'scheduler',hasMfa:true,employees:[],availability:[]}
    case 'sygilant_schedule_publish_warnings_v1': return {checkedAt:'2030-01-07T17:00:00Z',total:0,warnings:[]}
    case 'get_scheduler_roster_v1': {
      if(args.target_shift_id && sessionStorage.getItem('roster-error')) throw new Error('Synthetic roster interruption')
      const onLeave = leaveScenario && !leaveCleared && (args.target_shift_id === shift.id || args.shift_operational_dates?.includes('2030-01-08'))
      return {siteId:args.target_site_id,mode:restricted?'restricted':'standard',canManage:true,review:sessionStorage.getItem('weekly-checks')?[
        {employeeId:id(0),shiftId:shift.id,blockers:[],warnings:['Documented scheduled overtime approval.']},
        {employeeId:id(1),shiftId:shift.id,blockers:['Leave conflict'],warnings:['Documented availability override.']},
        {employeeId:id(2),shiftId:shift.id,blockers:[],warnings:['Documented armed credential override.','New conflict']},
      ]:[],
      employees:people.map((p,i)=>({
        employeeId:p.id,fieldStaff:true,trained:i===0,hasWorkedHere:i===0,expired:false,
        status:i===2?'restricted':saved===p.id?'approved':'default',expiresOn:null,available:true,
        qualified:!args.target_requires_armed||p.has_armed_guard_credential,
        currentMinutes:preview(p.id).currentMinutes,overtimeMinutes:0,projection:args.target_shift_id||args.shift_operational_dates?preview(p.id):null,
        blockers:onLeave && i===0?['Approved time off overlaps this shift.']:i===2?['Site restriction']:(restricted || args.target_post_id===restrictedPost.id) && saved!==p.id?['Approval needed']:[],
        warnings:args.target_requires_armed&&!p.has_armed_guard_credential?['No current armed credential for this shift.']:[],
      }))}
    }
    case 'get_staffing_advisories_v1': return staffingActive
      ? [{id:id(95),employeeId:id(0),name:'Test McTester',remainingMs:3600000,until:'2030-01-08T19:00:00Z'}] : []
    case 'set_staffing_advisory_v1':
      if (args.target_employee_id !== id(0) || args.expected_id !== (staffingActive ? id(95) : null)
        || args.until_date !== (staffingActive ? null : '2030-01-08') || args.until_time !== (staffingActive ? null : '12:00')
        || args.target_reason !== 'Synthetic notice') throw new Error('Incorrect notice')
      staffingActive = !staffingActive
      return true
    case 'release_approved_leave_dates_v1':
      if (!leaveScenario || leaveScenario!=='partial' || leaveCleared || args.target_request_id!==id(50)
        || args.expected_revision!==0 || args.target_employee_id!==id(0) || args.release_from!=='2030-01-08'
        || args.release_through!==args.release_from || args.target_reason!=='Synthetic partial release') throw new Error('Incorrect date release')
      leaveCleared=true
      return true
    case 'get_time_off_request_page_v1': return timeOffPage(args)
    case 'cancel_approved_time_off_request':
    case 'end_approved_time_off_now':
      if (!leaveScenario || leaveScenario === 'denied' || leaveCleared || args.target_request_id !== id(50)
        || (name === 'end_approved_time_off_now') !== (leaveScenario === 'current')
        || args.target_note !== 'Synthetic return to coverage') throw new Error('Incorrect time-off change')
      leaveCleared = true
      return true
    case 'scheduler_add_draft_shift_assignment_v3':
      if (!leaveCleared || staffed || args.target_shift_id !== shift.id || args.target_employee_id !== people[0].id)
        throw new Error('Incorrect assignment')
      staffed = true
      return staffedDraft()
    case 'get_schedule_publish_impact_v1': {
      if (args.target_schedule_id !== draft.id) throw new Error('Incorrect publication target')
      const personal = args.target_employee_id !== null
      if (personal && args.target_employee_id !== people[0].id) throw new Error('Incorrect employee')
      return {scheduleId:draft.id,employeeId:args.target_employee_id,revision:draft.revision,week,token:(personal?'a':'b').repeat(64),
        affected:personal?1:0,unchanged:26,added:personal?1:0,removed:0,changed:0,reviews:personal?1:0,prepared:personal?0:1,
        people:personal?[{name:'Test McTester',before:0,after:1,review:true,liveWindows:[],draftWindows:[{
          startsAt:'2030-01-08T15:00:00Z',endsAt:'2030-01-08T23:00:00Z',location:'Site T / Front Gate',
          timeZone:'America/Denver',armed:false,overtime:false,workType:'post',
        }]}]:[]}
    }
    case 'publish_schedule_draft_v2':
      if (args.target_schedule_id !== draft.id || args.review_token !== 'b'.repeat(64))
        throw new Error('Incorrect full publication')
      return {...draft,status:'published',published_at:asOf}
    case 'publish_employee_schedule_slice_v2':
      if (!staffed || args.target_schedule_id !== draft.id || args.target_employee_id !== people[0].id || args.review_token !== 'a'.repeat(64))
        throw new Error('Incorrect scoped publication')
      return staffedDraft()
    case 'save_scheduler_coverage_v1':
      if(args.target_mode) restricted = args.target_mode==='restricted'
      else saved = args.target_employee_id
      return {siteId:site.id}
    case 'get_scheduled_overtime_preview':
    case 'get_scheduled_overtime_create_preview_v2':
    case 'get_scheduled_overtime_update_preview_v2':
      if(sessionStorage.getItem('preview-error')) throw new Error('Test interruption')
      return preview(args.target_employee_id)
    case 'get_concurrent_dispatch_overlap_preview': return {requiresAcknowledgement:false,employeeId:args.target_employee_id,targetShiftId:shift.id,
      targetAssignmentType:'standard',targetLocation:site.name,overlappingShiftId:null,overlappingAssignmentType:null,
      overlappingLocation:null,overlappingDate:null,overlappingStartsAt:null,overlappingEndsAt:null,overlappingTimeZone:null}
    case 'get_shift_work_type_map': case 'get_shift_assignment_type_map': case 'get_shift_payroll_category_map':
    case 'get_shift_coverage_status_map': return []
    default: throw new Error('No fixture for '+name)
  }
}
const channel = {on:()=>channel,subscribe:()=>channel}
// Only the isolated client upload page supplies an XHR session and a client read.
const uploadPage = location.pathname === '/tests/fixtures/client-upload.html'
export const getSupabaseClient = () => ({
  ...(uploadPage ? { auth: { getSession: async () => ({ data: { session: { access_token: 'synthetic-upload' } }, error: null }) } } : {}),
  rpc: (name:string, args:Record<string,any>) => {
    const call = Promise.resolve().then(()=>{
      if (uploadPage && name === 'get_client_file') {
        const file = Reflect.get(window, 'uploadFixtureFile')
        if (!file || args.target_client_id !== file.client.id) throw new Error('Unexpected client file')
        history.push(name)
        return { data: structuredClone(file), error: null, status: 200 }
      }
      if (name === 'publish_employee_schedule_slice_v2' && sessionStorage.getItem('publication-timeout')) {
        history.push(name)
        return {data:null,error:{code:'57014',message:'canceling statement due to statement timeout'},status:500}
      }
      return {data:lookup(name,args), error:null,status:200}
    })
    return Object.assign(call,{abortSignal:()=>call})
  },
  channel:()=>channel, removeChannel:()=>undefined,
})
