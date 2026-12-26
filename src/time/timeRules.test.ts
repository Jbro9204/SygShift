import { describe, expect, it } from 'vitest'
import { completedPayrollPeriod, currentPayrollPeriod, currentPayrollWeek, formatUsDateKey, payrollPeriodFromBoundary, shiftPayrollPeriod } from './timeRules'

const biweeklyRules = {
  payDateAnchor: '2026-07-31',
  payFrequency: 'biweekly' as const,
  weekStartsOn: 0,
}

describe('payroll period rules', () => {
  it('keeps calendar labels and days remaining stable across a repeated hour', () => {
    expect(formatUsDateKey('2026-11-02')).toBe('11/02/2026')
    expect(payrollPeriodFromBoundary({
      fromDate: '2026-10-25', throughDate: '2026-11-07', serverTimestamp: '2026-10-31T19:00:00Z',
    }).daysRemaining).toBe(7)
  })

  it('changes weeks only at Mountain midnight even when crossing the spring clock change', () => {
    expect(currentPayrollWeek(new Date('2026-03-08T06:59:59Z')).fromDate).toBe('2026-03-01')
    expect(currentPayrollWeek(new Date('2026-03-08T07:00:00Z'))).toMatchObject({
      fromDate: '2026-03-08', throughDate: '2026-03-14', daysRemaining: 6,
    })
  })

  it('anchors the active biweekly payroll period to the configured pay date', () => {
    expect(currentPayrollPeriod(new Date('2026-07-30T16:00:00.000Z'), biweeklyRules)).toMatchObject({
      fromDate: '2026-07-26',
      throughDate: '2026-08-08',
    })
  })

  it('finds the most recent closed payroll period for export', () => {
    expect(completedPayrollPeriod(new Date('2026-07-30T16:00:00.000Z'), biweeklyRules)).toMatchObject({
      fromDate: '2026-07-12',
      throughDate: '2026-07-25',
    })
  })

  it('moves selected payroll ranges by full pay periods', () => {
    const selected = { fromDate: '2026-07-26' }

    expect(shiftPayrollPeriod(selected, -1, biweeklyRules)).toMatchObject({
      fromDate: '2026-07-12',
      throughDate: '2026-07-25',
    })
    expect(shiftPayrollPeriod(selected, 1, biweeklyRules)).toMatchObject({
      fromDate: '2026-08-09',
      throughDate: '2026-08-22',
    })
  })

  it('returns the current Sunday through Saturday payroll week independently of pay frequency', () => {
    expect(currentPayrollWeek(new Date('2026-08-26T16:00:00.000Z'), biweeklyRules)).toMatchObject({
      fromDate: '2026-08-23',
      throughDate: '2026-08-29',
    })
  })

  it('keeps Sunday inside the new current week', () => {
    expect(currentPayrollWeek(new Date('2026-08-23T16:00:00.000Z'), biweeklyRules)).toMatchObject({
      fromDate: '2026-08-23',
      throughDate: '2026-08-29',
    })
  })

  it('uses the server-resolved employee-safe boundary without recalculating its dates', () => {
    expect(payrollPeriodFromBoundary({
      fromDate: '2026-08-23',
      throughDate: '2026-09-05',
      serverTimestamp: '2026-09-03T01:30:00.000Z',
    })).toEqual({
      daysRemaining: 3,
      fromDate: '2026-08-23',
      status: 'open',
      throughDate: '2026-09-05',
    })
  })
})
