import { describe, expect, it } from 'vitest'
import type { TimeEventKind, TimeMaintenanceEvent } from '../data/timekeeping'
import { missingEndpoint, previewTimecard, resolveDraftInstant, summarizeTimecard, timecardGroups, timecardShiftId, type PunchDraft } from './timecardPreview'

const shift = {
  shiftId: 'overnight', selectedEmployeeAssigned: true,
  startsAt: '2026-11-01T04:00:00Z', endsAt: '2026-11-01T13:00:00Z',
}
function event(kind: TimeEventKind, effectiveAt: string, extras: Partial<TimeMaintenanceEvent> = {}): TimeMaintenanceEvent {
  return {
    id: kind + effectiveAt, employeeId: 'alpha', employeeName: 'Test Guard', role: 'guard',
    username: 'test-guard', employmentType: 'hourly', shiftId: shift.shiftId,
    occurrenceKey: shift.shiftId, assignmentAnchor: shift.startsAt, operationalDate: '2026-10-31',
    kind, recordedAt: effectiveAt, effectiveAt, clientRecordedAt: null,
    source: 'web', createdBy: null, createdByName: null, voided: false,
    pendingCorrectionCount: 0, maintenanceNoteCount: 0, latestNote: null, latestAction: null,
    siteName: 'Test', siteCode: 'TST', postName: 'Gate', eventName: null,
    locationName: 'Test Gate', timeZone: 'America/Denver', workType: 'post',
    workTypeLabel: 'Worked Time', payCode: 'POST', payrollCategory: 'regular',
    payrollCategoryLabel: 'Regular', ...extras,
  }
}
const start = event('clock_in', shift.startsAt)
const end = event('clock_out', shift.endsAt, { latestAction: 'automatic_clock_out' })
const draft: PunchDraft = {
  action: 'add', employeeId: start.employeeId, workday: start.operationalDate, kind: 'clock_out',
  shift, shiftId: shift.shiftId, location: start.locationName, effectiveAt: shift.endsAt,
}

describe('Supervisor punch preview', () => {
  it('uses the effective order within the selected employee’s occurrence, ignoring voids', () => {
    const groups = timecardGroups([end, start, { ...start, employeeId: 'beta' }, { ...start, voided: true }], 'alpha')
    expect(groups).toEqual([[start, end]])
    expect(missingEndpoint(groups[0])).toBeNull()
    expect(missingEndpoint([start])).toBe('clock_out')
    expect(missingEndpoint([end])).toBe('clock_in')
  })

  it('counts both DST clock hours, subtracts breaks and gaps, and does not value invalid work', () => {
    const firstFold = event('break_start', '2026-11-01T07:30:00Z')
    const secondFold = event('break_end', '2026-11-01T08:30:00Z')
    expect(summarizeTimecard([start, firstFold, secondFold, end]).minutes).toBe(480)
    expect(summarizeTimecard([start, { ...firstFold, kind: 'clock_out' }, { ...secondFold, kind: 'clock_in' }, end]).minutes).toBe(480)
    expect(summarizeTimecard([start, secondFold, end]).minutes).toBeNull()
    expect(summarizeTimecard([start, firstFold]).minutes).toBeNull()
    expect(resolveDraftInstant('2026-03-08', '02:30').error).toContain('does not exist')
    expect(resolveDraftInstant('2026-11-01', '01:30').error).toContain('occurs twice')
  })

  it('blocks re-adding any already closed endpoint and accepts a real split', () => {
    expect(previewTimecard([start, end], draft).blocker).toContain('duplicate')
    expect(previewTimecard([start, end], { ...draft, effectiveAt: '2026-11-01T12:00:00Z' }).blocker).toContain('duplicate')
    expect(previewTimecard([start, end], { ...draft, kind: 'clock_in', effectiveAt: '2026-11-01T14:00:00Z' }).blocker).toBe('')
    expect(previewTimecard([start], draft).warnings.join(' ')).toContain('Overnight')
  })

  it('shows the proposed sequence and does not mutate old punch evidence', () => {
    const preview = previewTimecard([start, end], { ...draft, action: 'adjust', original: end, effectiveAt: '2026-11-01T12:30:00Z' })
    expect(preview.minutes).toBe(510)
    expect(preview.current[1].effectiveAt).toBe(shift.endsAt)
    expect(preview.next[1].id).toBe(end.id)
    expect(previewTimecard([start, end], { ...draft, action: 'void', original: end }).minutes).toBeNull()
  })

  it('checks active overlap, long shifts, assigned move and four-hour window', () => {
    const other = { occurrenceKey: 'other', shiftId: 'other', locationName: 'Test lobby' }
    const preview = previewTimecard([start, event('clock_in', '2026-11-01T10:00:00Z', other), event('clock_out', '2026-11-01T11:00:00Z', other)], draft)
    expect(preview.blocker).toContain('Overlaps recorded work at Test lobby')
    const adjacent = event('clock_in', draft.effectiveAt, other)
    expect(previewTimecard([start, adjacent, event('clock_out', '2026-11-01T16:00:00Z', other)], draft).blocker).toBe('')
    expect(previewTimecard([start], { ...draft, effectiveAt: '2026-11-01T17:00:01Z' }).blocker).toContain('Outside')
    expect(previewTimecard([start], { ...draft, shift: undefined, effectiveAt: '2026-11-01T18:00:00Z' }).warnings.join(' ')).toContain('Long shift')
    const move = previewTimecard([start], { ...draft, action: 'move', original: end, shift: { ...shift, selectedEmployeeAssigned: false } })
    expect(move.blocker).toContain('assigned')
  })

  it('catches AM/PM mistakes against server time and minute duplicates across assignments', () => {
    expect(previewTimecard([start], { ...draft, serverTimestamp: '2026-11-01T12:44:59Z' }).blocker).toContain('AM/PM')
    expect(previewTimecard([start], { ...draft, serverTimestamp: '2026-11-01T12:45:00Z' }).blocker).toBe('')
    const existing = event('clock_out', '2026-11-01T13:00:59Z', { occurrenceKey: 'other', shiftId: 'other' })
    expect(previewTimecard([start, existing], draft).blocker).toContain('duplicate')
    expect(previewTimecard([start, { ...existing, voided: true }], draft).blocker).toBe('')
  })

  it('distinguishes shift ownership from display links and keeps unscheduled work unlinked', () => {
    const mislabeled = { ...end, occurrenceKey: 'shift:other:employee:alpha' }
    expect(timecardShiftId(mislabeled)).toBe('other')
    expect(timecardShiftId({ ...end, occurrenceKey: 'unscheduled-session:abc:employee:alpha' })).toBeNull()
    expect(timecardShiftId({ ...end, occurrenceKey: 'unscheduled:alpha:2026-10-31' })).toBeNull()
    expect(timecardShiftId({ ...end, occurrenceKey: 'shift:other:employee:beta' })).toBe(shift.shiftId)
    expect(timecardShiftId(end)).toBe(shift.shiftId)
    const move: PunchDraft = { ...draft, action: 'move', original: mislabeled }
    const preview = previewTimecard([mislabeled, start], move)
    expect(preview.current).toEqual([start])
    expect(preview.blocker).toBe('')
    expect(preview.minutes).toBe(540)
    expect(previewTimecard([mislabeled, start], {
      ...move, shiftId: 'other', shift: { ...shift, shiftId: 'other' },
    }).blocker).toContain('different shift')
  })
})
