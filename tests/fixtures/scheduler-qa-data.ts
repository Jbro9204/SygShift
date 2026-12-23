// Browser QA only: no auth, network, storage or publication endpoint.
export const isSupabaseConfigured = true
export const deactivateSharedIdentitySupabaseSession = () => undefined
export const activateSharedIdentitySupabaseSession = () => { throw new Error('No shared sessions in scheduler QA') }
export const isConfirmedInvalidSharedIdentitySupabaseSessionError = () => false
export const isTransientSharedIdentitySupabaseSessionError = () => false
export const isActiveSupabaseClient = () => true
const id = (n: number) => 'bb88e823-ecf5-4ac1-b33e-' + String(n).padStart(12,'0')
const time_zone = 'America/Denver'
const site = { id:id(80), code:'TEST', name:'Site T', time_zone }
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
let restricted = false
let saved = ''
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
    case 'get_session_context_emergency': return {
      employee_id:id(20),username:'test.scheduler',display_name:'Test Scheduler',role:'scheduler',time_zone,
      permissions:['scheduler.view','schedule.view','scheduler.manage','schedule.manage','schedule.override_warnings','sites.manage'],
      accessGeneration:1,active:true,authSessionActive:true,emergencyAccessEnforced:true,emergencyAccessState:'active',
      has_mfa:true,mfa_required:true,mfa_enrolled_at:null,must_change_password:false,password_changed_at:null,
    }
    case 'get_weekly_schedule_payload': {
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
      return {siteId:args.target_site_id,mode:restricted?'restricted':'standard',canManage:true,review:[],
      employees:people.map((p,i)=>({
        employeeId:p.id,fieldStaff:true,trained:i===0,hasWorkedHere:i===0,expired:false,
        status:i===2?'restricted':saved===p.id?'approved':'default',expiresOn:null,available:true,
        qualified:!args.target_requires_armed||p.has_armed_guard_credential,
        currentMinutes:preview(p.id).currentMinutes,overtimeMinutes:0,projection:args.target_shift_id||args.shift_operational_dates?preview(p.id):null,
        blockers:i===2?['Site restriction']:(restricted || args.target_post_id===restrictedPost.id) && saved!==p.id?['Approval needed']:[],
        warnings:args.target_requires_armed&&!p.has_armed_guard_credential?['No current armed credential for this shift.']:[],
      }))}
    }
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
export const getSupabaseClient = () => ({
  rpc: (name:string, args:Record<string,any>) => {
    const call = Promise.resolve().then(()=>({data:lookup(name,args), error:null,status:200}))
    return Object.assign(call,{abortSignal:()=>call})
  },
  channel:()=>channel, removeChannel:()=>undefined,
})
