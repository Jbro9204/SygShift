import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createSupervisorCoveragePlan, createSupervisorCoveragePlanBatch, createSupervisorOpenShift, getScheduledOvertimeCreatePreview, getScheduleBuilderOptions, getSchedulerWeek, getWeeklySchedule, removeScheduleDraftShift, resolveScheduleReviewShift, updateScheduleDraftShift } from './schedule'

const rpc = vi.fn()

vi.mock('../lib/supabase', () => ({
  getSupabaseClient: () => ({ rpc }),
}))

describe('published Schedule reads', () => {
  const week = '2026-09-20'
  const employee = {
    id: '70000000-0000-4000-8000-000000000001',
    first_name: 'Test', last_name: 'McTester', preferred_name: null, employee_number: null,
  }
  const shiftId = '40000000-0000-4000-8000-000000000001'
  const shift = {
    id: shiftId, starts_at: '2026-09-25T13:00:00Z', ends_at: '2026-09-25T21:00:00Z',
    time_zone: 'America/New_York', time_zone_source: 'employee', time_zone_employee_id: employee.id,
    is_open: false, is_overtime: false, requires_armed: false, headcount_required: 1,
    payrollCategory: 'ep', work_type: 'training', assignment_type: 'dispatch_primary',
    notes: null, post: null, event: null,
    coverage: {
      shiftId, marker: 'call_off', coverageCaseId: '60000000-0000-4000-8000-000000000001',
      coverageStatus: 'pending', absentEmployeeId: employee.id, absentEmployeeName: 'Test McTester',
      replacementEmployeeId: null, replacementEmployeeName: null,
    },
    assignments: [
      { id: '50000000-0000-4000-8000-000000000001', employee, status: 'assigned' },
      { id: '50000000-0000-4000-8000-000000000002', employee, status: 'canceled' },
    ],
  }
  const published = {
    id: '30000000-0000-4000-8000-000000000001', week_starts_on: week, revision: 4,
    status: 'published', published_at: '2026-09-18T14:00:00Z', shifts: [shift],
  }

  beforeEach(() => { rpc.mockReset() })

  it('loads one published snapshot including coverage and classifications without draft-aware maps', async () => {
    rpc.mockResolvedValue({ data: published, error: null })
    await expect(getWeeklySchedule(week)).resolves.toEqual({
      ...published, shifts: [{ ...shift, assignments: [shift.assignments[0]] }],
    })
    expect(rpc).toHaveBeenCalledExactlyOnceWith('get_published_weekly_schedule_payload', { target_week_starts_on: week })
  })

  it('does not fall back to Scheduler for draft-only weeks or access failures', async () => {
    rpc.mockResolvedValueOnce({ data: null, error: null })
      .mockResolvedValueOnce({ data: null, error: { message: 'database detail' } })
    await expect(getWeeklySchedule(week)).resolves.toBeNull()
    await expect(getWeeklySchedule(week)).rejects.toThrow('The published schedule could not be loaded for this account.')
    expect(rpc.mock.calls.map(([name]) => name)).toEqual(['get_published_weekly_schedule_payload', 'get_published_weekly_schedule_payload'])
  })

  it.each([
    { status: 'draft' },
    { status: 'archived' },
    { status: 'superseded' },
    { week_starts_on: '2026-09-27' },
    { shifts: [{ ...shift, payrollCategory: undefined }] },
    { shifts: [{ ...shift, coverage: undefined }] },
    { shifts: [{ ...shift, work_type: undefined }] },
    { shifts: [{ ...shift, assignment_type: undefined }] },
  ])('rejects non-current or incomplete published payload #%#', async (override) => {
    rpc.mockResolvedValue({ data: { ...published, ...override }, error: null })
    await expect(getWeeklySchedule(week)).rejects.toThrow('The published schedule for this week could not be verified.')
    expect(rpc).toHaveBeenCalledTimes(1)
  })
})

describe('schedule builder data contract', () => {
  beforeEach(() => {
    rpc.mockReset()
  })

  it('retains the authoritative time-zone source in weekly schedule payloads', async () => {
    rpc
      .mockResolvedValueOnce({
        data: {
          id: '30000000-0000-4000-8000-000000000001',
          week_starts_on: '2026-09-20',
          revision: 4,
          status: 'draft',
          published_at: null,
          shifts: [{
            id: '40000000-0000-4000-8000-000000000001',
            starts_at: '2026-09-25T13:00:00.000Z',
            ends_at: '2026-09-25T21:00:00.000Z',
            time_zone: 'America/New_York',
            time_zone_source: 'employee',
            time_zone_employee_id: '70000000-0000-4000-8000-000000000001',
            headcount_required: 1,
            requires_armed: false,
            is_open: false,
            is_overtime: false,
            notes: null,
            post: null,
            event: null,
            assignments: [],
          }],
        },
        error: null,
      })
      .mockResolvedValueOnce({ data: [], error: null })
      .mockResolvedValueOnce({ data: [], error: null })
      .mockResolvedValueOnce({
        data: [{
          shiftId: '40000000-0000-4000-8000-000000000001',
          payrollCategory: 'ep',
        }],
        error: null,
      })
      .mockResolvedValueOnce({ data: [], error: null })

    await expect(getSchedulerWeek('2026-09-20')).resolves.toMatchObject({
      status: 'draft',
      shifts: [{
        time_zone: 'America/New_York',
        time_zone_source: 'employee',
        time_zone_employee_id: '70000000-0000-4000-8000-000000000001',
        payrollCategory: 'ep',
      }],
    })
    expect(rpc.mock.calls.map(([name]) => name)).toEqual([
      'get_weekly_schedule_payload', 'get_shift_work_type_map', 'get_shift_assignment_type_map',
      'get_shift_payroll_category_map', 'get_shift_coverage_status_map',
    ])
  })

  it('fails closed when shift payroll classifications cannot be loaded', async () => {
    rpc
      .mockResolvedValueOnce({
        data: {
          id: '30000000-0000-4000-8000-000000000001',
          week_starts_on: '2026-09-20',
          revision: 4,
          status: 'draft',
          published_at: null,
          shifts: [],
        },
        error: null,
      })
      .mockResolvedValueOnce({ data: [], error: null })
      .mockResolvedValueOnce({ data: [], error: null })
      .mockResolvedValueOnce({ data: null, error: { message: 'classification map unavailable' } })
      .mockResolvedValueOnce({ data: [], error: null })

    await expect(getSchedulerWeek('2026-09-20')).rejects.toThrow(
      'Shift payroll classifications could not be loaded. The schedule was not displayed to prevent incorrect payroll labels.',
    )
  })

  it('loads supervisor builder options from the guarded RPC', async () => {
    rpc.mockResolvedValueOnce({
      data: {
        posts: [{
          id: '10000000-0000-4000-8000-000000000001',
          name: 'Main entrance',
          requires_armed: true,
          site: {
            id: '20000000-0000-4000-8000-000000000001',
            code: 'HQ',
            name: 'Headquarters',
            time_zone: 'America/Denver',
            supports_ep_truep_payroll: true,
          },
        }],
        employees: [
          {
            id: '70000000-0000-4000-8000-000000000002',
            first_name: 'Michael',
            last_name: 'Adams',
            preferred_name: null,
            employee_number: 'SYG-1002',
            role: 'scheduler',
            employment_type: 'hourly',
            time_zone: 'America/Denver',
            has_armed_guard_credential: false,
          },
          {
            id: '70000000-0000-4000-8000-000000000001',
            first_name: 'Jordan',
            last_name: 'Brown',
            preferred_name: null,
            employee_number: 'SYG-1001',
            role: 'admin',
            employment_type: 'salary',
            time_zone: 'America/Denver',
            has_armed_guard_credential: true,
          },
        ],
      },
      error: null,
    })

    await expect(getScheduleBuilderOptions()).resolves.toEqual({
      posts: [{
        id: '10000000-0000-4000-8000-000000000001',
        name: 'Main entrance',
        requires_armed: true,
        site: {
          id: '20000000-0000-4000-8000-000000000001',
          code: 'HQ',
          name: 'Headquarters',
          time_zone: 'America/Denver',
          supports_dispatch_phone_duty: false,
          supports_ep_truep_payroll: true,
        },
      }],
      employees: [
        {
          id: '70000000-0000-4000-8000-000000000001',
          first_name: 'Jordan',
          last_name: 'Brown',
          preferred_name: null,
          employee_number: 'SYG-1001',
          role: 'admin',
          employment_type: 'salary',
          time_zone: 'America/Denver',
          has_armed_guard_credential: true,
        },
        {
          id: '70000000-0000-4000-8000-000000000002',
          first_name: 'Michael',
          last_name: 'Adams',
          preferred_name: null,
          employee_number: 'SYG-1002',
          role: 'scheduler',
          employment_type: 'hourly',
          time_zone: 'America/Denver',
          has_armed_guard_credential: false,
        },
      ],
    })
    expect(rpc).toHaveBeenCalledWith('get_schedule_builder_options')
  })

  it('fails closed when a builder employee is missing an authoritative time zone', async () => {
    rpc.mockResolvedValueOnce({
      data: {
        posts: [],
        employees: [{
          id: '70000000-0000-4000-8000-000000000001',
          first_name: 'Jordan',
          last_name: 'Brown',
          preferred_name: null,
          employee_number: 'SYG-1001',
          role: 'admin',
          employment_type: 'salary',
          has_armed_guard_credential: true,
        }],
      },
      error: null,
    })

    await expect(getScheduleBuilderOptions()).rejects.toThrow()
  })

  it('passes an explicit standalone-event time zone when creating a published opening', async () => {
    rpc.mockResolvedValueOnce({
      data: {
        schedule_id: '30000000-0000-4000-8000-000000000001',
        schedule_revision: 2,
        shift_id: '40000000-0000-4000-8000-000000000001',
        event_id: '50000000-0000-4000-8000-000000000001',
        announcement_id: '60000000-0000-4000-8000-000000000001',
        starts_at: '2026-07-08T14:00:00.000Z',
        ends_at: '2026-07-08T22:00:00.000Z',
        time_zone: 'America/Denver',
      },
      error: null,
    })

    await createSupervisorOpenShift({
      weekStartsOn: '2026-07-05',
      mode: 'event',
      eventName: '  Concert coverage  ',
      eventLocationName: '  Ball Arena  ',
      eventTimeZone: 'America/New_York',
      eventRequiresArmed: true,
      shiftDate: '2026-07-08',
      startTime: '08:00',
      endTime: '16:00',
      headcount: 4,
      isOvertime: true,
      notes: '  North gate  ',
      publishAnnouncement: true,
    })

    expect(rpc).toHaveBeenCalledWith('scheduler_create_typed_open_shift_with_payroll_category_v1', {
      target_week_starts_on: '2026-07-05',
      target_post_id: null,
      event_name: 'Concert coverage',
      event_location_name: 'Ball Arena',
      event_site_id: null,
      event_time_zone: 'America/New_York',
      event_requires_armed: true,
      shift_operational_date: '2026-07-08',
      shift_start_time: '08:00',
      shift_end_time: '16:00',
      target_headcount: 4,
      target_is_overtime: true,
      target_notes: 'North gate',
      publish_announcement: true,
      target_employee_id: null,
      target_availability_override_note: null,
      target_credential_override_note: null,
      target_work_type: 'post',
      target_payroll_category: 'regular',
    })
  })

  it('does not silently replace a missing standalone-event time zone with Mountain Time', async () => {
    rpc.mockResolvedValueOnce({
      data: null,
      error: { message: 'Choose the event time zone.' },
    })

    await expect(createSupervisorOpenShift({
      weekStartsOn: '2026-07-05',
      mode: 'event',
      eventName: 'Concert coverage',
      eventLocationName: 'East Coast venue',
      eventTimeZone: '',
      eventRequiresArmed: false,
      shiftDate: '2026-07-08',
      startTime: '09:00',
      endTime: '17:00',
      headcount: 1,
      isOvertime: false,
      publishAnnouncement: true,
    })).rejects.toThrow('Choose the event time zone.')

    expect(rpc).toHaveBeenCalledWith('scheduler_create_typed_open_shift_with_payroll_category_v1', expect.objectContaining({
      event_time_zone: null,
    }))
  })

  it('can create a directly assigned shift without publishing an opening announcement', async () => {
    rpc.mockResolvedValueOnce({
      data: {
        schedule_id: '30000000-0000-4000-8000-000000000001',
        schedule_revision: 2,
        shift_id: '40000000-0000-4000-8000-000000000001',
        assignment_id: '80000000-0000-4000-8000-000000000001',
        event_id: null,
        announcement_id: null,
        starts_at: '2026-07-08T14:00:00.000Z',
        ends_at: '2026-07-08T22:00:00.000Z',
        time_zone: 'America/Denver',
      },
      error: null,
    })

    await expect(createSupervisorOpenShift({
      weekStartsOn: '2026-07-05',
      mode: 'post',
      postId: '10000000-0000-4000-8000-000000000001',
      shiftDate: '2026-07-08',
      startTime: '08:00',
      endTime: '16:00',
      headcount: 1,
      employeeId: '70000000-0000-4000-8000-000000000001',
      isOvertime: false,
      notes: '',
      publishAnnouncement: false,
      payrollCategory: 'ep',
    })).resolves.toMatchObject({
      assignment_id: '80000000-0000-4000-8000-000000000001',
    })

    expect(rpc).toHaveBeenCalledWith('scheduler_create_typed_open_shift_with_payroll_category_v1', {
      target_week_starts_on: '2026-07-05',
      target_post_id: '10000000-0000-4000-8000-000000000001',
      event_name: null,
      event_location_name: null,
      event_site_id: null,
      event_time_zone: null,
      event_requires_armed: false,
      shift_operational_date: '2026-07-08',
      shift_start_time: '08:00',
      shift_end_time: '16:00',
      target_headcount: 1,
      target_is_overtime: false,
      target_notes: null,
      publish_announcement: false,
      target_employee_id: '70000000-0000-4000-8000-000000000001',
      target_availability_override_note: null,
      target_credential_override_note: null,
      target_work_type: 'post',
      target_payroll_category: 'ep',
    })
  })

  it('accepts permanent post creation responses when the database omits event_id', async () => {
    rpc.mockResolvedValueOnce({
      data: {
        schedule_id: '30000000-0000-4000-8000-000000000001',
        schedule_revision: 3,
        shift_id: '40000000-0000-4000-8000-000000000002',
        assignment_id: '80000000-0000-4000-8000-000000000002',
        announcement_id: null,
        starts_at: '2026-07-31T13:30:00.000Z',
        ends_at: '2026-08-01T00:00:00.000Z',
        time_zone: 'America/Denver',
      },
      error: null,
    })

    await expect(createSupervisorOpenShift({
      weekStartsOn: '2026-07-26',
      mode: 'post',
      postId: '10000000-0000-4000-8000-000000000001',
      shiftDate: '2026-07-31',
      startTime: '07:30',
      endTime: '18:00',
      headcount: 2,
      employeeId: '70000000-0000-4000-8000-000000000001',
      isOvertime: false,
      notes: 'Cobalt EP coverage',
      publishAnnouncement: false,
    })).resolves.toMatchObject({
      assignment_id: '80000000-0000-4000-8000-000000000002',
      shift_id: '40000000-0000-4000-8000-000000000002',
    })
  })

  it('passes armed credential override notes only when a scheduler intentionally records one', async () => {
    rpc.mockResolvedValueOnce({
      data: {
        schedule_id: '30000000-0000-4000-8000-000000000001',
        schedule_revision: 2,
        shift_id: '40000000-0000-4000-8000-000000000001',
        assignment_id: '80000000-0000-4000-8000-000000000001',
        event_id: null,
        announcement_id: null,
        starts_at: '2026-07-08T14:00:00.000Z',
        ends_at: '2026-07-08T22:00:00.000Z',
        time_zone: 'America/Denver',
      },
      error: null,
    })

    await createSupervisorOpenShift({
      weekStartsOn: '2026-07-05',
      mode: 'post',
      postId: '10000000-0000-4000-8000-000000000001',
      shiftDate: '2026-07-08',
      startTime: '08:00',
      endTime: '16:00',
      headcount: 1,
      employeeId: '70000000-0000-4000-8000-000000000001',
      isOvertime: false,
      notes: '',
      publishAnnouncement: false,
      credentialOverrideNote: '  License verified outside SygShift; upload pending.  ',
    })

    expect(rpc).toHaveBeenCalledWith('scheduler_create_typed_open_shift_with_payroll_category_v1', expect.objectContaining({
      target_employee_id: '70000000-0000-4000-8000-000000000001',
      target_credential_override_note: 'License verified outside SygShift; upload pending.',
    }))
  })

  it('sends a separate overtime approval note through the atomic coverage workflow', async () => {
    rpc.mockResolvedValueOnce({
      data: {
        schedule_id: '30000000-0000-4000-8000-000000000001',
        schedule_revision: 2,
        shift_ids: ['40000000-0000-4000-8000-000000000001'],
        armed_shift_id: null,
        unarmed_shift_id: '40000000-0000-4000-8000-000000000001',
        assignment_id: '80000000-0000-4000-8000-000000000001',
        event_id: null,
        announcement_id: null,
        starts_at: '2026-09-01T14:00:00.000Z',
        ends_at: '2026-09-01T22:00:00.000Z',
        time_zone: 'America/Denver',
        headcount: 1,
        armed_headcount: 0,
        unarmed_headcount: 1,
      },
      error: null,
    })

    await createSupervisorCoveragePlan({
      weekStartsOn: '2026-08-30',
      mode: 'post',
      postId: '10000000-0000-4000-8000-000000000001',
      shiftDate: '2026-09-01',
      startTime: '08:00',
      endTime: '16:00',
      headcount: 1,
      armedHeadcount: 0,
      employeeId: '70000000-0000-4000-8000-000000000001',
      assignmentRequirement: 'unarmed',
      isOvertime: false,
      notes: 'Patrol route',
      publishAnnouncement: false,
      overtimeOverrideNote: '  Matt approved patrol overtime.  ',
      useEmployeeTimeZone: true,
    })

    expect(rpc).toHaveBeenCalledWith('scheduler_create_coverage_plan_with_payroll_category_v1', expect.objectContaining({
      target_employee_id: '70000000-0000-4000-8000-000000000001',
      target_notes: 'Patrol route',
      target_overtime_override_note: 'Matt approved patrol overtime.',
      target_dispatch_mode: 'primary_shift',
      target_payroll_category: 'regular',
      use_employee_time_zone: true,
    }))
  })

  it('creates a repeated series through one zone-bound atomic RPC', async () => {
    const result = {
      schedule_id: '30000000-0000-4000-8000-000000000001',
      schedule_revision: 2,
      shift_ids: ['40000000-0000-4000-8000-000000000001'],
      armed_shift_id: null,
      unarmed_shift_id: '40000000-0000-4000-8000-000000000001',
      assignment_id: '80000000-0000-4000-8000-000000000001',
      event_id: null,
      announcement_id: null,
      starts_at: '2026-09-01T13:00:00.000Z',
      ends_at: '2026-09-01T21:00:00.000Z',
      time_zone: 'America/New_York',
      headcount: 1,
      armed_headcount: 0,
      unarmed_headcount: 1,
    }
    rpc.mockResolvedValueOnce({
      data: {
        results: [result, { ...result, starts_at: '2026-09-02T13:00:00.000Z', ends_at: '2026-09-02T21:00:00.000Z' }],
        time_zone: 'America/New_York',
        date_count: 2,
        atomic: true,
      },
      error: null,
    })

    await expect(createSupervisorCoveragePlanBatch({
      weekStartsOn: '2026-08-30',
      mode: 'post',
      postId: '10000000-0000-4000-8000-000000000001',
      shiftDates: ['2026-09-01', '2026-09-02'],
      startTime: '09:00',
      endTime: '17:00',
      headcount: 1,
      armedHeadcount: 0,
      employeeId: '70000000-0000-4000-8000-000000000001',
      assignmentRequirement: 'unarmed',
      isOvertime: false,
      notes: '  Eastern assignment  ',
      publishAnnouncement: false,
      useEmployeeTimeZone: true,
      expectedTimeZone: 'America/New_York',
      payrollCategory: 'truep',
    })).resolves.toHaveLength(2)

    expect(rpc).toHaveBeenCalledTimes(1)
    expect(rpc).toHaveBeenCalledWith('scheduler_create_coverage_plan_batch_with_payroll_category_v1', expect.objectContaining({
      shift_operational_dates: ['2026-09-01', '2026-09-02'],
      target_notes: 'Eastern assignment',
      use_employee_time_zone: true,
      expected_time_zone: 'America/New_York',
      target_dispatch_mode: 'primary_shift',
      target_payroll_category: 'truep',
    }))
  })

  it('sends the chosen standalone-event zone through the atomic repeat RPC', async () => {
    const result = {
      schedule_id: '30000000-0000-4000-8000-000000000001',
      schedule_revision: 2,
      shift_ids: ['40000000-0000-4000-8000-000000000001'],
      armed_shift_id: null,
      unarmed_shift_id: '40000000-0000-4000-8000-000000000001',
      assignment_id: null,
      event_id: '50000000-0000-4000-8000-000000000001',
      announcement_id: null,
      starts_at: '2026-09-01T13:00:00.000Z',
      ends_at: '2026-09-01T21:00:00.000Z',
      time_zone: 'America/New_York',
      headcount: 1,
      armed_headcount: 0,
      unarmed_headcount: 1,
    }
    rpc.mockResolvedValueOnce({
      data: {
        results: [result],
        time_zone: 'America/New_York',
        date_count: 1,
        atomic: true,
      },
      error: null,
    })

    await createSupervisorCoveragePlanBatch({
      weekStartsOn: '2026-08-30',
      mode: 'event',
      eventName: 'Eastern event',
      eventLocationName: 'Raleigh',
      eventTimeZone: 'America/New_York',
      shiftDates: ['2026-09-01'],
      startTime: '09:00',
      endTime: '17:00',
      headcount: 1,
      armedHeadcount: 0,
      assignmentRequirement: 'unarmed',
      isOvertime: false,
      publishAnnouncement: false,
      expectedTimeZone: 'America/New_York',
    })

    expect(rpc).toHaveBeenCalledWith('scheduler_create_coverage_plan_batch_with_payroll_category_v1', expect.objectContaining({
      event_site_id: null,
      event_time_zone: 'America/New_York',
      expected_time_zone: 'America/New_York',
    }))
  })

  it('loads the exact active shifts counted by the new-coverage overtime preview', async () => {
    const impact = {
      weekStartsOn: '2026-08-30',
      weekEndsOn: '2026-09-05',
      currentMinutes: 2400,
      proposedMinutes: 480,
      resultingMinutes: 2880,
      overtimeMinutes: 480,
      additionalOvertimeMinutes: 480,
      dailyOvertimeMinutes: 0,
      consecutiveOvertimeMinutes: 0,
      weeklyOvertimeMinutes: 480,
    }
    rpc.mockResolvedValueOnce({
      data: {
        employeeId: '70000000-0000-4000-8000-000000000001',
        ...impact,
        affectedWeeks: [impact],
        requiresOverride: true,
        countedShifts: [{
          shiftId: '40000000-0000-4000-8000-000000000001',
          startsAt: '2026-08-30T14:00:00.000Z',
          endsAt: '2026-08-30T22:00:00.000Z',
          timeZone: 'America/Denver',
          location: 'Patrol / Day route',
          minutes: 480,
        }],
      },
      error: null,
    })

    await expect(getScheduledOvertimeCreatePreview({
      weekStartsOn: '2026-08-30',
      employeeId: '70000000-0000-4000-8000-000000000001',
      postId: '10000000-0000-4000-8000-000000000001',
      shiftDates: ['2026-09-01'],
      startTime: '08:00',
      endTime: '16:00',
      useEmployeeTimeZone: true,
    })).resolves.toMatchObject({
      currentMinutes: 2400,
      resultingMinutes: 2880,
      affectedWeeks: [impact],
      additionalOvertimeMinutes: 480,
      countedShifts: [{ location: 'Patrol / Day route' }],
    })

    expect(rpc).toHaveBeenCalledWith('get_scheduled_overtime_create_preview_v2', {
      target_week_starts_on: '2026-08-30',
      target_employee_id: '70000000-0000-4000-8000-000000000001',
      target_post_id: '10000000-0000-4000-8000-000000000001',
      event_time_zone: null,
      shift_operational_dates: ['2026-09-01'],
      shift_start_time: '08:00',
      shift_end_time: '16:00',
      use_employee_time_zone: true,
      target_dispatch_mode: 'primary_shift',
    })
  })

  it('updates draft shift assignments through the unambiguous scheduler RPC', async () => {
    rpc
      .mockResolvedValueOnce({
        data: {
          id: '30000000-0000-4000-8000-000000000001',
          week_starts_on: '2026-07-26',
          revision: 4,
          status: 'draft',
          published_at: null,
          shifts: [],
        },
        error: null,
      })
      .mockResolvedValueOnce({ data: [], error: null })

    await expect(updateScheduleDraftShift({
      shiftId: '40000000-0000-4000-8000-000000000001',
      expectedVersionToken: 'schedule-revision-shift-token',
      shiftDate: '2026-07-29',
      startTime: '08:00',
      endTime: '16:00',
      headcount: 1,
      isOpen: false,
      isOvertime: false,
      notes: '  Armed coverage  ',
      employeeId: '70000000-0000-4000-8000-000000000001',
      credentialOverrideNote: '  Pending upload  ',
      payrollCategory: 'ep',
    })).resolves.toMatchObject({
      id: '30000000-0000-4000-8000-000000000001',
      status: 'draft',
    })

    expect(rpc).toHaveBeenCalledWith('scheduler_materialize_and_update_shift_v1', {
      target_shift_id: '40000000-0000-4000-8000-000000000001',
      expected_shift_version: 'schedule-revision-shift-token',
      shift_operational_date: '2026-07-29',
      shift_start_time: '08:00',
      shift_end_time: '16:00',
      target_headcount: 1,
      target_is_open: false,
      target_is_overtime: false,
      target_notes: 'Armed coverage',
      target_employee_id: '70000000-0000-4000-8000-000000000001',
      target_availability_override_note: null,
      target_credential_override_note: 'Pending upload',
      target_overtime_override_note: null,
      target_work_type: 'post',
      target_payroll_category: 'ep',
      target_dispatch_mode: 'primary_shift',
    })
  })

  it('sends supervisor review resolutions through the guarded revision RPC', async () => {
    rpc.mockResolvedValueOnce({
      data: {
        schedule_id: '30000000-0000-4000-8000-000000000001',
        schedule_revision: 3,
        shift_id: '40000000-0000-4000-8000-000000000001',
        employee_id: '70000000-0000-4000-8000-000000000001',
        retained_current_assignment: true,
      },
      error: null,
    })

    await expect(resolveScheduleReviewShift({
      shiftId: '90000000-0000-4000-8000-000000000001',
      employeeId: '70000000-0000-4000-8000-000000000001',
      note: '  Confirmed with supervisor  ',
    })).resolves.toEqual({
      schedule_id: '30000000-0000-4000-8000-000000000001',
      schedule_revision: 3,
      shift_id: '40000000-0000-4000-8000-000000000001',
      employee_id: '70000000-0000-4000-8000-000000000001',
      retained_current_assignment: true,
    })

    expect(rpc).toHaveBeenCalledWith('scheduler_resolve_review_shift', {
      target_shift_id: '90000000-0000-4000-8000-000000000001',
      target_employee_id: '70000000-0000-4000-8000-000000000001',
      resolution_note: 'Confirmed with supervisor',
      target_credential_override_note: null,
    })
  })

  it('removes duplicate draft shifts through the guarded removal RPC', async () => {
    rpc
      .mockResolvedValueOnce({
        data: {
          id: '30000000-0000-4000-8000-000000000001',
          week_starts_on: '2026-07-26',
          revision: 4,
          status: 'draft',
          published_at: null,
          shifts: [],
        },
        error: null,
      })
      .mockResolvedValueOnce({ data: [], error: null })

    await expect(removeScheduleDraftShift({
      shiftId: '40000000-0000-4000-8000-000000000001',
      note: '  Duplicate Neon Local open shift  ',
    })).resolves.toMatchObject({
      id: '30000000-0000-4000-8000-000000000001',
      shifts: [],
      status: 'draft',
    })

    expect(rpc).toHaveBeenCalledWith('remove_schedule_draft_shift', {
      target_shift_id: '40000000-0000-4000-8000-000000000001',
      removal_note: 'Duplicate Neon Local open shift',
    })
  })
})
