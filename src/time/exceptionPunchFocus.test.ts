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
  it('targets only McTester’s flagged active punches across revisions, including a clock-in 11 hours early', () => {
    const employeeId = 'mctester'
    const scheduledStartsAt = '2026-12-21T01:00:00Z'
    const scheduledEndsAt = '2026-12-21T14:00:00Z'
    const punch = (id: string, revision: number, kind: 'clock_in' | 'clock_out', effectiveAt: string): TimeMaintenanceEvent => ({
      ...overnight, employeeId, id, kind, effectiveAt, shiftId: 'stone-' + revision,
      occurrenceKey: 'shift:stone-' + revision + ':employee:' + employeeId,
    })
    const flagged = [
      { ...punch('prior-night', 1, 'clock_in', '2026-12-20T01:00:00Z'), operationalDate: '2026-12-19', shiftId: 'patrol' },
      { ...punch('early', 3, 'clock_in', '2026-12-20T14:00:00Z'), operationalDate: '2026-12-19' },
      punch('at-start', 14, 'clock_out', scheduledStartsAt),
      punch('automatic', 3, 'clock_out', scheduledEndsAt),
      punch('supervisor', 14, 'clock_out', scheduledEndsAt),
    ]
    const focus = {
      employeeId, operationalDate: day, shiftId: 'stone-17', scheduledStartsAt, scheduledEndsAt,
      exceptionCodes: ['invalid_sequence'], punchConflictEventIds: flagged.map((event) => event.id),
    }
    const matches = exceptionPunchCandidates([
      ...flagged, punch('other', 17, 'clock_in', scheduledStartsAt),
      { ...flagged[2], employeeId: 'someone-else' },
      { ...flagged[2], voided: true },
      { ...flagged[2], operationalDate: '2026-12-18', shiftId: 'patrol' },
      { ...flagged[2], id: 'voided-patrol', operationalDate: '2026-12-19', shiftId: 'patrol', voided: true },
    ], focus)
    expect(matches).toEqual(flagged)
    expect(exceptionPunchCandidates(flagged, { ...focus, punchConflictEventIds: undefined })).toEqual([])
    expect(needsExceptionPunchPicker(focus, matches, 2)).toBe(true)
    expect(exactExceptionPunch(focus, [matches[0]])).toBeNull()
  })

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
