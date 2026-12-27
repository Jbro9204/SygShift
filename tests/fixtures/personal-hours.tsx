import {createRoot} from 'react-dom/client'
import {QueryClient, QueryClientProvider} from '@tanstack/react-query'
import {MemoryRouter, Routes, Route} from 'react-router-dom'
import '../../src/index.css'
import '../../src/App.css'
import '../../src/theme.css'
import '../../src/cursors.css'
import '../../src/documentStudio.css'
import '../../src/styles/platform-launchers.css'
import '../../src/styles/form-controls.css'
import {TimeWorkspace} from '../../src/time/TimeWorkspace'
import {MyTimePage} from '../../src/time/MyTimePage'

const q = new QueryClient({defaultOptions:{queries:{staleTime:Infinity,retry:false,refetchOnWindowFocus:false}}})
const employeeId = '10000000-0000-4000-8000-000000000001'
const employee = {id: employeeId, employeeId, displayName:'Test McTester', username:'synthetic-mctester', timeZone:'America/Denver'}
const clock = '2026-12-24T23:00:00Z'
const period = {fromDate:'2026-12-13', throughDate:'2026-12-26', offset:0}
const previous = {fromDate:'2026-11-29',throughDate:'2026-12-12', offset:1}
const prior = {fromDate:'2026-11-15',throughDate:'2026-11-28', offset:2}
const date = (m: number) => new Date(Date.UTC(2026,11,24,14,m)).toISOString()
const events = Array.from({length:7},(_,d)=>([
  ['clock_in',0],['break_start',120],['break_end',150],['clock_out',480],
] as const).map(([kind,n],i)=>({
  id:'e'+d+'-'+i,shiftId:'s'+d,kind, recordedAt:date(n-d*1440),effectiveAt:date(n-d*1440),source:'web',
  workType:'post',voided:d===5&&i===3
}))).flat().reverse()
const dashboard = {employee,serverTimestamp:clock,operationalDate:'2026-12-24',eligibleShifts:[],
  lastEvent:events.find(e=>e.id==='e0-3'),recentEvents:events,pendingCorrectionCount:1}
q.setQueryData(['session-context'],{employeeId, role:'guard', displayName:employee.displayName, hasMfa:true,permissions:['time.punch','time.self.view']})
q.setQueryData(['my-time-dashboard'],dashboard)
q.setQueryData(['my-time-dashboard',employeeId],dashboard)
q.setQueryData(['my-time-payroll-period',employeeId],{...period,serverTimestamp:clock,timeZone:'America/Denver',weekStartsOn:0,availablePeriods:[period,previous,prior]})
const rows = Array.from({length:7},(_,d)=>({
  employeeId, employeeName: employee.displayName, username:employee.username, shiftId:'s'+d, rowKind:'time_event',
  operationalDate:date(-1440*d).slice(0,10), timeZone:'America/Chicago',siteName:'Site T',siteCode:'T',locationName:'Site T · Test Overnight Patrol',
  postName:'Administrative / Human Resources',workType:'post',requiresArmed:false,
  firstClockIn:date(-1440*d),lastClockOut:date(480-1440*d),eventCount:4,exceptionCodes:[],payrollReady:true,
  paidMinutes:450,regularMinutes:450,breakMinutes:30,grossMinutes:480,unpaidGapMinutes:0,overtimeMinutes:0,
  payrollBatchWeekStartsOn:d<5?'2026-12-20':'2026-12-13',payrollBatchWeekEndsOn:d<5?'2026-12-26':'2026-12-19',
  payrollCategory:'regular',payrollOccurrenceKey:'occurrence-'+d
}))
const correction={id:'10000000-0000-4000-8000-000000000012', employeeName:employee.displayName,username:employee.username,
  recordedAt:date(0),replacementTime:date(5),reason:'Corrected arrival on the training post after reporting for relief.', kind:'clock_in'}
const splitShift = {
  ...rows[0], shiftId:'previous-split-shift', operationalDate:'2026-12-10', payrollReady:false,
  firstClockIn:'2026-12-10T14:00:00Z', lastClockOut:'2026-12-10T22:00:00Z',
  payrollBatchWeekStartsOn:'2026-12-06', payrollBatchWeekEndsOn:'2026-12-12', payrollOccurrenceKey:'previous-split',
  exceptionCodes:['multiple_work_segments'], unpaidGapMinutes:30, breakMinutes:0,
  eventTimeline:['14:00','16:00','16:30','22:00'].map((time, index) => ({
    kind:index % 2 ? 'clock_out' : 'clock_in', effectiveAt:'2026-12-10T'+time+':00Z', recordedAt:'2026-12-10T'+time+':00Z',
  })),
}
for(const p of [period,previous,prior]){
  q.setQueryData(['my-time-review',employeeId,p.fromDate,p.throughDate],{...p,serverTimestamp:clock,
    rows:p===period?rows:p===previous?[splitShift]:[], pendingCorrections:p===period?[correction]:[]})
}
q.setQueryData(['my-missing-time-workspace',employeeId,'2025-12-26',period.throughDate],{requests:[
  {id:'10000000-0000-4000-8000-000000000021',employeeId,employeeName:employee.displayName,workDate:'2026-12-24',
    requestedLocation:'Site T · Administrative / Human Resources',requestedTimeZone:'America/Denver',
    requestedClockInAt:date(0),requestedClockOutAt:date(480),status:'submitted',reason:'Test missing worked time.'}
],posts:[{id:'10000000-0000-4000-8000-000000000022',siteName:'Site T',siteCode:'T',postName:'Administrative / Human Resources',timeZone:'America/Chicago'}]})
createRoot(document.getElementById('root')!).render(
  <QueryClientProvider client={q}><MemoryRouter initialEntries={['/time/my-time']}>
    <div className="app-shell app-shell--compact-navigation"><div className="workspace"><main id="main-content">
      <Routes><Route path="/time" element={<TimeWorkspace/>}><Route path="my-time" element={<MyTimePage/>}/></Route></Routes>
    </main></div></div>
  </MemoryRouter></QueryClientProvider>
)
