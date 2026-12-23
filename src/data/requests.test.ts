import { describe, expect, it, vi } from 'vitest'
import {
  employeeName,
  parseCallOffCoverageWorkspace,
  parseRequestCenterPayload,
  parseRequestCenterRecords,
  releaseApprovedLeaveDates,
  requestShiftLocation,
  requestShiftTitle,
  type RequestShift,
} from './requests'

const rpc = vi.hoisted(() => vi.fn())
vi.mock('../lib/supabase', () => ({ getSupabaseClient: () => ({ rpc }) }))

const employee = {
  id: '10000000-0000-4000-8000-000000000001',
  first_name: 'Alexandra',
  last_name: 'Rivera',
  preferred_name: 'Alex',
}

const shift: RequestShift = {
  id: '20000000-0000-4000-8000-000000000001',
  starts_at: '2099-07-06T14:00:00.000Z',
  ends_at: '2099-07-06T22:00:00.000Z',
  time_zone: 'America/Denver',
  post: {
    id: '30000000-0000-4000-8000-000000000001',
    name: 'Main entrance',
    site: { id: '40000000-0000-4000-8000-000000000001', name: 'North Campus' },
  },
  event: null,
}

describe('request center contracts', () => {
  it('stops a stalled date release without retrying an unconfirmed write', async () => {
    vi.useFakeTimers()
    try {
      const abortSignal = vi.fn((_signal: AbortSignal) => new Promise<never>(() => {}))
      rpc.mockReturnValueOnce({ abortSignal })
      const release = releaseApprovedLeaveDates({
        requestId: '50000000-0000-4000-8000-000000000001', employeeId: employee.id,
        revision: 0, from: '2099-08-02', through: '2099-08-02', reason: 'Synthetic release',
      })
      const rejection = expect(release).rejects.toThrow(/refresh.*before retrying/i)
      await vi.advanceTimersByTimeAsync(15_001)
      await rejection
      expect(abortSignal.mock.calls[0][0].aborted).toBe(true)
      expect(rpc).toHaveBeenCalledTimes(1)
    } finally {
      vi.useRealTimers()
    }
  })

  it('accepts the exact nested records returned by the database', () => {
    const parsed = parseRequestCenterRecords({
      timeOff: [{
        id: '50000000-0000-4000-8000-000000000001',
        employee_id: employee.id,
        starts_on: '2099-08-01',
        ends_on: '2099-08-01',
        partial_day_start: null,
        partial_day_end: null,
        reason: null,
        status: 'pending',
        decision_note: null,
        created_at: '2099-07-01T12:00:00.000Z',
        employee,
      }],
      shiftRequests: [],
      callOffs: [],
      assignments: [{
        id: '60000000-0000-4000-8000-000000000001',
        status: 'confirmed',
        shift,
      }],
    })

    expect(parsed.timeOff[0].status).toBe('pending')
    expect(parsed.assignments[0].shift.time_zone).toBe('America/Denver')
  })

  it('uses preferred names and clear location labels', () => {
    expect(employeeName(employee)).toBe('Alex Rivera')
    expect(requestShiftTitle(shift)).toBe('Main entrance')
    expect(requestShiftLocation(shift)).toBe('North Campus')
  })

  it('rejects request-center payloads that omit manager permissions', () => {
    expect(() => parseRequestCenterPayload({
      employeeId: employee.id,
      role: 'supervisor',
      timeOff: [],
      shiftRequests: [],
      callOffs: [],
      upcomingAssignments: [],
    })).toThrow()
  })

  it('accepts rich time-off records and bounded manager-history metadata from the request-center payload', () => {
    const affectedShift = {
      shiftId: shift.id,
      assignmentId: '60000000-0000-4000-8000-000000000001',
      workday: '2099-08-01',
      startsAt: '2099-08-01T14:00:00.000Z',
      endsAt: '2099-08-01T22:00:00.000Z',
      timeZone: 'America/Denver',
      siteCode: 'NORTH',
      siteName: 'North Campus',
      postName: 'Main entrance',
      eventName: null,
      location: 'North Campus',
      estimatedMinutes: 480,
    }
    const parsed = parseRequestCenterPayload({
      employeeId: employee.id,
      employeeTimeZone: 'America/New_York',
      role: 'supervisor',
      permissions: { canManage: true },
      timeOffHistory: { managerHistoryLimit: 100, truncated: true },
      timeOff: [{
        id: '50000000-0000-4000-8000-000000000001',
        employeeId: employee.id,
        employeeName: 'Alex Rivera',
        employeeNumber: 'SYG-1041',
        startsOn: '2099-08-01',
        endsOn: '2099-08-02',
        partialDayStart: null,
        partialDayEnd: null,
        requestType: 'sick_time',
        employmentType: 'hourly',
        payTreatment: 'sick_policy',
        requestedMinutes: 480,
        returnOn: '2099-08-03',
        affectedShiftCount: 1,
        affectedShifts: [affectedShift],
        reason: 'Medical appointment.',
        status: 'approved',
        decisionNote: 'Coverage confirmed.',
        decidedAt: '2099-07-03T15:00:00.000Z',
        decidedByName: 'Taylor Supervisor',
        updatedAt: '2099-07-03T15:00:00.000Z',
        createdAt: '2099-07-01T12:00:00.000Z',
      }],
      shiftRequests: [],
      callOffs: [],
      upcomingAssignments: [],
    })

    expect(parsed.timeOffHistory).toEqual({ managerHistoryLimit: 100, truncated: true })
    expect(parsed.employeeTimeZone).toBe('America/New_York')
    expect(parsed.timeOff[0]).toMatchObject({
      employeeNumber: 'SYG-1041',
      requestType: 'sick_time',
      employmentType: 'hourly',
      payTreatment: 'sick_policy',
      requestedMinutes: 480,
      returnOn: '2099-08-03',
      affectedShiftCount: 1,
      affectedShifts: [affectedShift],
      decisionNote: 'Coverage confirmed.',
      decidedByName: 'Taylor Supervisor',
    })
  })

  it('keeps legacy request-center responses compatible by defaulting only newly added history fields', () => {
    const parsed = parseRequestCenterPayload({
      employeeId: employee.id,
      role: 'guard',
      permissions: { canManage: false },
      timeOff: [{
        id: '50000000-0000-4000-8000-000000000001',
        employeeId: employee.id,
        employeeName: 'Alex Rivera',
        startsOn: '2099-08-01',
        endsOn: '2099-08-01',
        partialDayStart: null,
        partialDayEnd: null,
        reason: null,
        status: 'pending',
        decisionNote: null,
        createdAt: '2099-07-01T12:00:00.000Z',
      }],
      shiftRequests: [],
      callOffs: [],
      upcomingAssignments: [],
    })

    expect(parsed.timeOffHistory).toEqual({ managerHistoryLimit: null, truncated: false })
    expect(parsed.employeeTimeZone).toBeNull()
    expect(parsed.timeOff[0]).toMatchObject({
      employeeNumber: null,
      requestType: null,
      employmentType: null,
      payTreatment: null,
      requestedMinutes: null,
      returnOn: null,
      affectedShiftCount: 0,
      affectedShifts: [],
      decidedAt: null,
      decidedByName: null,
      updatedAt: null,
    })
  })

  it('normalizes a legacy null Flex flag without rejecting the coverage worklist', () => {
    const parsed = parseCallOffCoverageWorkspace({
      actionable: true,
      callOff: {
        id: '70000000-0000-4000-8000-000000000001',
        employeeId: employee.id,
        employeeName: 'Alex Rivera',
        reason: null,
        reportedAt: '2099-07-01T12:00:00.000Z',
        replacementNeeded: true,
      },
      shift: {
        id: shift.id,
        startsAt: shift.starts_at,
        endsAt: shift.ends_at,
        timeZone: shift.time_zone,
        title: 'Main entrance',
        location: 'North Campus',
        requiresArmed: false,
        isOpen: false,
      },
      coverageCase: null,
      candidates: [{
        id: '80000000-0000-4000-8000-000000000001',
        name: 'Regular Guard',
        employeeNumber: 'SYG-1008',
        employmentType: 'hourly',
        workClassification: null,
        isFlex: null,
        available: true,
        noOverlap: true,
        armedReady: true,
        overtimeMinutes: 0,
        requiresOvertimeApproval: false,
        eligible: true,
        recommended: true,
        blockReason: null,
      }],
      actions: [],
      attendancePolicy: { pointsActive: false, message: 'No point policy is active.' },
      patrolFallback: { available: true, message: 'Dispatch can review this site.' },
    })

    expect(parsed.candidates).toHaveLength(1)
    expect(parsed.candidates[0].isFlex).toBe(false)
    expect(parsed.actionable).toBe(true)
  })

  it('fails closed when an older coverage payload omits its lifecycle decision', () => {
    const parsed = parseCallOffCoverageWorkspace({
      callOff: {
        id: '70000000-0000-4000-8000-000000000001', employeeId: employee.id,
        employeeName: 'Alex Rivera', reason: null, reportedAt: '2099-07-01T12:00:00.000Z', replacementNeeded: true,
      },
      shift: {
        id: shift.id, startsAt: shift.starts_at, endsAt: shift.ends_at, timeZone: shift.time_zone,
        title: 'Main entrance', location: 'North Campus', requiresArmed: false, isOpen: false,
      },
      coverageCase: null,
      candidates: [],
      actions: [],
      attendancePolicy: { pointsActive: false, message: 'No point policy is active.' },
      patrolFallback: { available: false, message: 'Coverage is closed.' },
    })

    expect(parsed.actionable).toBe(false)
    expect(parsed.nonActionableReason).toBeNull()
  })

  it('replaces malformed coverage payload details with a safe user message', () => {
    expect(() => parseCallOffCoverageWorkspace({ candidates: [] }))
      .toThrow('The coverage details could not be verified. Refresh and try again.')
  })
})
