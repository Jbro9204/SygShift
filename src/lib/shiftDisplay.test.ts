import { describe, expect, it } from 'vitest'
import {
  alignPostNameWithShiftRequirement,
  formatPersonalShiftRange,
  shiftDisplayTitle,
  shiftRequirementLabel,
} from './shiftDisplay'

describe('shift display labels', () => {
  it('shows McTester’s local date first, preserving both dates and clocks on a cross-zone night shift', () => {
    expect(formatPersonalShiftRange('2026-12-23T05:30:00Z', '2026-12-23T13:30:00Z', 'America/Denver', 'America/New_York'))
      .toBe('Your time: Wed, 12/23/2026 · 12:30 AM (00:30) – 8:30 AM (08:30) EST · Shift time: Tue, 12/22/2026 · 10:30 PM (22:30) – Wed, 12/23/2026 · 6:30 AM (06:30) MST')
  })

  it('does not duplicate matching zones and distinguishes both occurrences of a repeated hour', () => {
    expect(formatPersonalShiftRange('2026-11-01T05:30:00Z', '2026-11-01T06:30:00Z', 'America/New_York', 'America/New_York'))
      .toBe('Sun, 11/01/2026 · 1:30 AM (01:30) EDT – 1:30 AM (01:30) EST')
  })

  it('uses the recorded zone without assuming a device zone or guessing a missing employee profile', () => {
    expect(formatPersonalShiftRange('2026-07-02T17:00:00Z', '2026-07-02T19:00:00Z', 'America/Phoenix', null))
      .toBe('Shift time: Thu, 07/02/2026 · 10:00 AM (10:00) – 12:00 PM (12:00) MST')
  })

  it('keeps a valid employee clock if a historical shift zone cannot be read', () => {
    expect(formatPersonalShiftRange('2026-07-02T17:00:00Z', '2026-07-02T19:00:00Z', 'unknown', 'America/Phoenix'))
      .toBe('Your time: Thu, 07/02/2026 · 10:00 AM (10:00) – 12:00 PM (12:00) MST · Shift time zone unavailable')
  })

  it('uses the shift requirement for generic qualification-based post names', () => {
    expect(alignPostNameWithShiftRequirement('Armed coverage', false)).toBe('Unarmed coverage')
    expect(alignPostNameWithShiftRequirement('Unarmed position', true)).toBe('Armed position')
    expect(alignPostNameWithShiftRequirement('Patrol - Armed', false)).toBe('Patrol - Unarmed')
  })

  it('preserves physical post names and event names', () => {
    expect(alignPostNameWithShiftRequirement('Front Desk', false)).toBe('Front Desk')
    expect(alignPostNameWithShiftRequirement('Armed Forces Pavilion', false)).toBe('Armed Forces Pavilion')
    expect(shiftDisplayTitle({ eventName: 'Community gala', requiresArmed: true })).toBe('Community gala')
  })

  it('selects a useful fallback and exposes an explicit requirement label', () => {
    expect(shiftDisplayTitle({ locationName: 'West entrance', requiresArmed: false })).toBe('West entrance')
    expect(shiftDisplayTitle({ requiresArmed: false }, 'Shift')).toBe('Shift')
    expect(shiftRequirementLabel(true)).toBe('Armed')
    expect(shiftRequirementLabel(false)).toBe('Unarmed')
  })
})
