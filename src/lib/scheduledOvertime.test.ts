import { describe, expect, it } from 'vitest'
import { scheduledOvertimeBreakdown, scheduledOvertimeLines, scheduledOvertimeWeek } from './scheduledOvertime'

const saturday = {
  weekStartsOn: '2026-12-13',
  weekEndsOn: '2026-12-19',
  currentMinutes: 2280,
  proposedMinutes: 120,
  resultingMinutes: 2400,
  overtimeMinutes: 0,
}

describe('Scheduled overtime notices', () => {
  it('shows both Denver weeks in time order without modifying the highest-exposure response', () => {
    const sunday = {
      ...saturday,
      weekStartsOn: '2026-12-20',
      weekEndsOn: '2026-12-26',
      currentMinutes: 2400,
      proposedMinutes: 360,
      resultingMinutes: 2760,
      overtimeMinutes: 360,
      additionalOvertimeMinutes: 360,
      weeklyOvertimeMinutes: 360,
    }
    const affectedWeeks = [sunday, saturday]
    expect(scheduledOvertimeLines({ ...sunday, affectedWeeks })).toEqual([
      'Week of 12/13/2026 (Denver): 38h + 2h = 40h scheduled. 0h overtime.',
      'Week of 12/20/2026 (Denver): 40h + 6h = 46h scheduled. 6h overtime (6h weekly). Adds 6h overtime.',
    ])
    expect(affectedWeeks[0]).toBe(sunday)
  })

  it('reports minutes without rounding or displaying zero components', () => {
    expect(scheduledOvertimeBreakdown({ dailyOvertimeMinutes: 35, consecutiveOvertimeMinutes: 0, weeklyOvertimeMinutes: 75 }))
      .toBe('35m daily · 1h 15m weekly')
    expect(scheduledOvertimeBreakdown({ consecutiveOvertimeMinutes: 60 })).toBe('1h consecutive')
  })

  it('handles prior responses without inventing overtime reasons, and rejects invalid durations', () => {
    expect(scheduledOvertimeLines(scheduledOvertimeWeek.parse(saturday))).toHaveLength(1)
    expect(scheduledOvertimeWeek.safeParse({ ...saturday, dailyOvertimeMinutes: -1 }).success).toBe(false)
    expect(scheduledOvertimeWeek.safeParse({ ...saturday, weeklyOvertimeMinutes: 0.5 }).success).toBe(false)
  })
})
