import { describe, expect, it } from 'vitest'
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs'
import type { VacancyPatrolFinanceReport } from '../data/vacancyPatrolFinance'
import { vacancyPatrolFinanceCsv, vacancyPatrolFinancePdf, vacancyPatrolFinanceXlsxSheet } from './vacancyPatrolFinanceExport'

const report: VacancyPatrolFinanceReport = {
  from: '2026-09-27', generatedAt: '2026-09-28T02:00:00Z', through: '2026-10-03',
  permissions: { canExport: true, canReview: true, canView: true },
  summary: { totalRequests: 1, awaitingCompletion: 0, pendingReview: 1, reviewed: 0, billSeparately: 0, includedInContract: 0, nonBillable: 0, duplicateSuppressed: 0 },
  rows: [{
    acceptedAt: '2026-09-27T23:00:00Z', acceptedById: null, acceptedByName: 'Patrol Manager',
    acceptedRouteId: null, acceptedRouteName: 'Central Night Route', assignedEmployeeId: null,
    assignedEmployeeName: 'Patrol Officer', assignedEmployeeNumber: 'SYG-1001', billingDisposition: 'pending_review',
    billingReason: null, billingReference: null, canReview: true, clientId: null, clientName: 'Elevon',
    completedAt: '2026-09-28T01:30:00Z', completedHits: 3, endsAt: '2026-09-28T04:00:00Z',
    missedHits: 0, originalShiftHours: 6, patrolAssignmentId: null, plannedHits: 3, postId: null,
    postName: 'Elevon-Unarmed', remainingHits: 0, requestId: '10000000-0000-4000-8000-000000000001',
    requestNumber: 'VPR-20260927-000001', requestedAt: '2026-09-27T22:30:00Z',
    requestedById: '10000000-0000-4000-8000-000000000002', requestedByName: 'Scheduler',
    requestedRouteId: '10000000-0000-4000-8000-000000000003', requestedRouteName: 'Central Night Route',
    reviewedAt: null, reviewedById: null, reviewedByName: null, serviceDate: '2026-09-27',
    shiftId: '10000000-0000-4000-8000-000000000004', siteId: null, siteName: 'Elevon',
    startsAt: '2026-09-27T22:00:00Z', status: 'completed', timeZone: 'America/Denver',
  }],
}

describe('vacancy Patrol Finance PDF', () => {
  it('shows a missed visit even with zero remaining and keeps site times distinct from generated time', async () => {
    const source = { ...report, rows: [{ ...report.rows[0], completedHits: 2, missedHits: 1, timeZone: 'America/New_York' }] }
    const loading = getDocument({ data: await vacancyPatrolFinancePdf(source), disableFontFace: true })
    try {
      const page = await (await loading.promise).getPage(1)
      const fields = (await page.getTextContent()).items.flatMap(item => 'str' in item ? [item.str] : [])
      expect(fields).toContain('2 completed')
      expect(fields).toContain('1 missed / 0 left')
      expect(fields).not.toContain('complete')
      for (const output of [fields.join(' '), vacancyPatrolFinanceCsv(source), JSON.stringify(vacancyPatrolFinanceXlsxSheet(source).rows)]) {
        expect(output).toContain('09/27/2026, 6:00 PM EDT')
        expect(output).toContain('09/28/2026, 12:00 AM EDT')
      }
      expect(fields.join(' ')).toContain('09/27/2026, 8:00 PM MDT')
    } finally {
      await loading.destroy()
    }
  })

  it('creates a stable, compatibility-safe PDF with aligned table text', async () => {
    const bytes = await vacancyPatrolFinancePdf(report)
    const text = new TextDecoder('latin1').decode(bytes)

    expect(bytes.byteLength).toBeGreaterThan(1_000)
    expect(text).toContain('%PDF-')
    expect(text).not.toContain('/ObjStm')
  })

  it('neutralizes spreadsheet formulas in CSV fields without losing the original evidence', () => {
    const csv = vacancyPatrolFinanceCsv({
      ...report,
      rows: [{ ...report.rows[0], billingReason: '=HYPERLINK("https://example.test")', clientName: '+Elevon' }],
    })

    expect(csv).toContain('"\'=HYPERLINK(""https://example.test"")"')
    expect(csv).toContain('"\'+Elevon"')
    expect(csv.startsWith('\ufeff')).toBe(true)
  })

  it('keeps the Excel summary complete and the table header aligned with its filter and frozen rows', () => {
    const sheet = vacancyPatrolFinanceXlsxSheet(report)

    expect(sheet.rows.slice(3, 12)).toEqual([
      ['Exported matching rows', 1],
      ['All recovery requests in range', 1],
      ['Awaiting Patrol completion', 0],
      ['Pending Finance review', 1],
      ['Finance reviewed', 0],
      ['Bill separately', 0],
      ['Included in contract', 0],
      ['Non-billable', 0],
      ['Duplicate billing suppressed', 0],
    ])
    expect(sheet.headerRows).toEqual([13])
    expect(sheet.filterRowIndex).toBe(13)
    expect(sheet.freezeRows).toBe(14)
    expect(sheet.rows[13]).toHaveLength(21)
  })
})
