import { describe, expect, it } from 'vitest'
import type { TimeMaintenanceEvent } from '../data/timekeeping'
import { exactExceptionPunch, exceptionPunchCandidates, needsExceptionPunchPicker } from './exceptionPunchFocus'

const employeeId = 'alpha'
const day = '2026-12-20'
const overnight = {
  employeeId, id: 'in-1', operationalDate: day, shiftId: 'shift-night', occurrenceKey: 'shift:shift-night:employee:alpha',
  kind: 'clock_in', effectiveAt: '2026-12-21T05:00:00.000Z', voided: false,
} as TimeMaintenanceEvent
const later = {
  ...overnight, id: 'in-2', shiftId: 'shift-next', occurrenceKey: 'shift:shift-next:employee:alpha',
  effectiveAt: '2026-12-21T13:00:00.000Z',
} as TimeMaintenanceEvent

describe('exception punch targeting', () => {
  it('keeps only the overnight assignment punches inside the scheduled window', () => {
    const matches = exceptionPunchCandidates([overnight, later], {
      employeeId, operationalDate: day, shiftId: 'shift-night',
      scheduledStartsAt: '2026-12-21T05:00:00.000Z', scheduledEndsAt: '2026-12-21T13:00:00.000Z',
    })
    expect(matches.map((event) => event.id)).toEqual(['in-1'])
  })

  it('requires a picker when the exception has no shift or more than one candidate punch', () => {
    expect(needsExceptionPunchPicker({ employeeId, operationalDate: day, shiftId: null }, [overnight, later], 2)).toBe(true)
    expect(needsExceptionPunchPicker({ employeeId, operationalDate: day, shiftId: 'shift-night' }, [overnight, later], 1)).toBe(true)
    expect(needsExceptionPunchPicker({ employeeId, operationalDate: day, shiftId: 'shift-night' }, [overnight], 1)).toBe(false)
  })

  it('opens the single matching clock-in for a missing clock-in and ignores a lone clock-out', () => {
    expect(exactExceptionPunch({
      employeeId, operationalDate: day, shiftId: 'shift-night', exceptionCodes: ['missing_clock_in'],
    }, [overnight])?.id).toBe('in-1')
    expect(exactExceptionPunch({
      employeeId, operationalDate: day, shiftId: 'shift-night', exceptionCodes: ['missing_clock_in'],
    }, [{ ...overnight, kind: 'clock_out' }])).toBeNull()
  })
})
