// Real components and data parsers; isolated RPC transport. Never uses live accounts.
import { patrolFieldRpc } from './patrol-field-rpc'
export const isSupabaseConfigured = true
// The fixture client is already isolated; shared-session switching is intentionally a no-op.
export async function activateSharedIdentitySupabaseSession(_accessToken: string, _refreshToken: string) {}
export function deactivateSharedIdentitySupabaseSession() {}
const params = new URLSearchParams(location.search)
const scenario = params.get('scenario') ?? 'early'
const employeeId = '10000000-0000-4000-8000-000000000001'
const shiftId = '20000000-0000-4000-8000-000000000001'
const serverTimestamp = '2026-09-06T16:00:00Z'
const startsAt = '2026-09-06T16:05:00Z'
const endsAt = '2026-09-07T00:00:00Z'
const shift = { assignmentId: shiftId, shiftId, status: 'assigned', startsAt, endsAt, timeZone: 'America/Denver', requiresArmed: false, isOvertime: false, assignmentType: 'standard', postName: 'Front desk', siteName: 'Test site', siteCode: 'TEST', eventName: null, locationName: 'Test site' }
const previous = { ...shift, startsAt: '2026-09-06T08:05:00Z', endsAt: '2026-09-06T14:00:00Z' }
const secondId = '20000000-0000-4000-8000-000000000002'
const current = { ...shift, shiftId: secondId, assignmentId: secondId, postName: 'Other post' }
const future = { ...shift, startsAt: '2026-09-09T20:00:00Z', endsAt: '2026-09-10T00:00:00Z' }
const isResume = ['resume-after-end', 'prior-current'].includes(scenario)
let lastEvent: null | { id: string; kind: string; shiftId: string; recordedAt: string; source: string } = isResume || ['working', 'break'].includes(scenario)
  ? { id: employeeId, kind: scenario === 'break' ? 'break_start' : isResume ? 'clock_out' : 'clock_in', shiftId, recordedAt: serverTimestamp, source: 'web' } : null
let attempts = 0
let punches = 0
let dashboardCalls = 0
const delay = (ms = 150) => new Promise((resolve) => setTimeout(resolve, ms))
function eligibleShifts() {
  if (['missing', 'working', 'break'].includes(scenario)) return []
  if (scenario === 'distant') return [future]
  if (scenario === 'active-upcoming') return [shift, {
    ...shift, shiftId: secondId, assignmentId: secondId, siteName: 'Next site',
    startsAt: '2026-09-07T02:00:00Z', endsAt: '2026-09-07T08:00:00Z',
  }]
  if (scenario === 'ended' || scenario === 'resume-after-end') return [previous]
  if (scenario === 'prior-current') return [previous, current]
  if (scenario === 'multiple') return [shift, current]
  // Initially valid; the server's authoritative refusal must survive a changed dashboard.
  if (attempts && ['empty', 'no-assignment'].includes(scenario)) return []
  return [shift]
}
export function getSupabaseClient() {
  return {
    auth: {
      async getSession() {
        if (params.get('path') !== '/patrol/my-patrol') throw new Error('Unexpected session request in fixture')
        return { data: { session: { access_token: 'local-fixture-only' } }, error: null }
      },
    },
    // The Guard schedule subscribes once the trusted clock selects a week.
    // Record only a local subscription; never connect to realtime or write.
    channel(name: string) {
      if (!/^schedule-live:\d{4}-\d{2}-\d{2}$/.test(name)) throw new Error('Unexpected fixture subscription')
      return {
        name,
        on() { return this },
        subscribe() {
          document.documentElement.dataset.scheduleSubscription = name
          return this
        },
      }
    },
    removeChannel(channel: { name: string }) {
      if (document.documentElement.dataset.scheduleSubscription === channel.name) {
        delete document.documentElement.dataset.scheduleSubscription
      }
    },
    async rpc(name: string, input?: { target_kind?: string; target_shift_id?: string; target_week_starts_on?: string }) {
      await delay()
      if (params.get('path') === '/patrol/my-patrol') return patrolFieldRpc(name, input)
      if (params.get('path') === '/schedule') {
        if (name === 'get_published_weekly_schedule_payload' && scenario === 'training-schedule' && input?.target_week_starts_on === '2026-12-20') {
          const trainingShift = {
            id: shiftId, starts_at: '2026-12-24T15:00:00Z', ends_at: '2026-12-24T23:00:00Z',
            time_zone: 'America/New_York', assignment_type: 'standard', work_type: 'post', payrollCategory: 'regular',
            headcount_required: 1, is_open: false, requires_armed: false, is_overtime: false, coverage: null,
            assignments: [{ id: shiftId, status: 'assigned', employee: { id: employeeId, first_name: 'Test', last_name: 'McTester', preferred_name: null, employee_number: null } }],
          }
          return { error: null, data: {
            id: shiftId, week_starts_on: input.target_week_starts_on, revision: 1, status: 'published', published_at: '2026-12-19T15:00:00Z',
            shifts: [
              { ...trainingShift, notes: 'Lobby check', post: { id: shiftId, name: 'Front desk', site: { id: shiftId, code: 'STET', name: 'Site T' } }, event: null },
              { ...trainingShift, id: secondId, starts_at: '2026-12-25T15:00:00Z', ends_at: '2026-12-25T23:00:00Z',
                notes: null, post: null, event: { id: secondId, name: 'Gate', location_name: null, site: { id: secondId, code: 'TQTP2', name: 'Second site' } } },
            ],
          } }
        }
        if (name === 'get_published_weekly_schedule_payload') return { error: null, data: null }
        if (name === 'get_employee_action_center') return { error: null, data: {
          serverTimestamp: '2026-12-24T16:00:00Z', announcements: [], schedules: [], training: [],
          summary: { announcementCount: 0, trainingCount: 0, scheduleCount: 0 },
        } }
      }
      if (name === 'get_session_context_emergency') return { error: null, data: { accessGeneration: 1, active: true, authSessionActive: true, emergencyAccessEnforced: true, emergencyAccessState: 'active', employee_id: employeeId, username: 'testmctester', display_name: 'Test McTester', role: params.get('role') ?? 'guard', must_change_password: false, password_changed_at: null, mfa_enrolled_at: null, mfa_required: false, has_mfa: false, time_zone: 'America/New_York', permissions: params.has('viewonly') ? ['time.self.view'] : ['time.self.view', 'time.punch'] } }
      if (name === 'get_timekeeping_dashboard') {
        dashboardCalls++
        if (scenario === 'loading') await delay(1000)
        if (scenario === 'error' && dashboardCalls === 1) return { data: null, error: { message: 'Fixture connection failure' } }
        return { error: null, data: { serverTimestamp, operationalDate: '2026-09-06', operationalTimeZone: 'America/Denver', employee: { id: employeeId, username: 'testmctester', displayName: 'Test McTester', role: params.get('role') ?? 'guard', employmentType: 'hourly', timeZone: 'America/New_York' }, lastEvent, eligibleShifts: eligibleShifts(), recentEvents: lastEvent ? [lastEvent] : [], pendingCorrectionCount: 0 } }
      }
      if (name === 'record_time_event') {
        attempts++
        const displayCounts = () => { document.getElementById('clock-fixture-records')!.textContent = `${attempts} attempts · ${punches} punches` }
        displayCounts()
        if (input?.target_kind === 'clock_in') {
          document.getElementById('clock-fixture-records')!.dataset.shift = input.target_shift_id ?? 'none'
        }
        if (input?.target_kind === 'clock_in' && !['ready', 'multiple', 'prior-current', 'resume-after-end'].includes(scenario)) {
          if (scenario === 'no-assignment') return { data: null, error: { message: 'No active published shift is assigned for clock-in. Open your schedule or contact your supervisor.' } }
          return { error: null, data: { status: 'blocked', code: 'EARLY_CLOCK_IN_BLOCKED', trustedServerTime: serverTimestamp, scheduledShiftStart: future.startsAt, scheduledShiftEnd: future.endsAt, clockInEligibleAt: '2026-09-09T19:55:00Z', shiftDate: '2026-09-09', shiftDisplayName: 'Front desk', siteCode: 'TEST', siteName: 'Test site', postName: 'Front desk', locationName: 'Test site', coverageType: 'Unarmed coverage', timeZone: 'America/Denver', employeeTimeZone: 'America/New_York', clockInWindowMinutes: 5 } }
        }
        punches++
        lastEvent = { id: `${employeeId.slice(0, -1)}${punches}`, kind: input!.target_kind!, shiftId: input?.target_shift_id ?? lastEvent?.shiftId ?? shiftId, recordedAt: serverTimestamp, source: 'web' }
        displayCounts()
        return { data: lastEvent, error: null }
      }
      return { data: null, error: { message: 'This unrelated fixture workspace is not connected.' } }
    },
  }
}
