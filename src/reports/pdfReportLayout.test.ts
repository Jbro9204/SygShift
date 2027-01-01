import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { PDFDocument } from 'pdf-lib'
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { describe, expect, it } from 'vitest'
import type { UserAccountActivityReport, UserAccountActivityRow } from '../data/userAccountActivityReport'
import type { PatrolReport } from '../data/patrol'
import type { ShortNoticeCallOutReport, ShortNoticeCallOutRow } from '../data/shortNoticeCallOutReport'
import { patrolReportCsv, patrolReportPdf, patrolReportSheet, patrolSelectionSummary } from './patrolReportExport'
import { shortNoticeCallOutPdf } from './shortNoticeCallOutReport'
import { userAccountActivityPdf } from './userAccountActivityReport'

async function textByPage(bytes: Uint8Array): Promise<string[][]> {
  const loadingTask = getDocument({ data: bytes.slice(), disableFontFace: true })
  const document = await loadingTask.promise
  const result: string[][] = []
  for (let index = 1; index <= document.numPages; index += 1) {
    const content = await (await document.getPage(index)).getTextContent()
    result.push(content.items.flatMap((item) => 'str' in item ? [item.str] : []))
  }
  await loadingTask.destroy()
  return result
}

async function fontResourcesPerPage(bytes: Uint8Array): Promise<number[]> {
  const document = await PDFDocument.load(bytes)
  return document.getPages().map((page) => page.node.normalizedEntries().Font.keys().length)
}

function accountRow(index: number): UserAccountActivityRow {
  return {
    employeeId: `00000000-0000-4000-8000-${String(index).padStart(12, '0')}`,
    employeeNumber: `SYG-${String(1000 + index)}`,
    employeeName: `Employee ${String(index).padStart(2, '0')} With A Long Name`,
    username: `employee${index}`,
    companyEmail: `employee${index}@example.com`,
    employmentStatus: 'active',
    employmentType: 'hourly',
    jobTitle: 'Security Officer',
    primaryRole: 'guard',
    accessRoles: ['Guard'],
    accountState: 'active',
    loginState: 'recent',
    invitedAt: '2026-09-01T12:00:00Z',
    activatedAt: '2026-09-01T12:05:00Z',
    passwordChangedAt: '2026-09-01T12:10:00Z',
    firstCompletedSignInAt: '2026-09-01T12:15:00Z',
    lastCompletedSignInAt: '2026-09-24T14:15:00Z',
    completedSignInCount: index,
    completedSources: ['native'],
    requiresMfa: true,
    mfaEnrolled: true,
    mfaEnrolledAt: '2026-09-01T12:20:00Z',
    activeSessionCount: index % 4,
    trustedDeviceCount: index % 3,
    securityException: 'none',
    nextAction: 'No action required',
  }
}

function accountReport(count: number): UserAccountActivityReport {
  return {
    serverTimestamp: '2026-09-24T16:00:00Z', staleDays: 30, pageSize: 5000, offset: 0, totalCount: count,
    summary: { total: count, activeAccounts: count, neverSignedIn: 0, pendingSetup: 0, mfaAttention: 0, disabled: 0, securityExceptions: 0 },
    rows: Array.from({ length: count }, (_, index) => accountRow(index + 1)),
  }
}

function shortNoticeRow(index: number): ShortNoticeCallOutRow {
  return {
    id: `10000000-0000-4000-8000-${String(index).padStart(12, '0')}`,
    employeeId: `20000000-0000-4000-8000-${String(index).padStart(12, '0')}`,
    employeeName: `Employee ${index}`, employeeNumber: `SYG-${1000 + index}`, jobTitle: 'Security Officer', employmentType: 'hourly',
    operationalDate: '2026-09-24', scheduledStartAt: '2026-09-24T14:00:00Z', scheduledEndAt: '2026-09-24T22:00:00Z',
    timeZone: 'America/Denver', callReceivedAt: '2026-09-24T12:30:00Z', noticeMinutes: 90, noticeBucket: '1_to_2_hours',
    occurrenceType: 'call_off', reason: 'Unexpected family emergency requiring immediate attention', operationalDetails: 'Dispatch recorded the call.',
    replacementNeeded: true, recordStatus: 'recorded', canceledAt: null, reviewOutcome: 'pending_hr_review', reviewedAt: null,
    reviewedByName: null, decisionNote: null, clientName: 'Example Client', siteName: 'Main Campus', siteCode: 'MAIN', postName: 'Front Desk',
    eventName: null, locationName: 'Main Campus', submissionSource: 'management_entry', receivedByName: 'Dispatcher', reportedByName: `Employee ${index}`,
    coverageStatus: 'pending', replacementEmployeeName: null, overtimeCreated: false, attendanceEventId: null,
    actionPath: `/requests?callOff=${index}`,
  }
}

const shortNoticeReport: ShortNoticeCallOutReport = {
  serverTimestamp: '2026-09-24T16:00:00Z', fromDate: '2026-09-01', throughDate: '2026-09-24', noticeThresholdMinutes: 240,
  countingRule: 'Call received less than four hours before scheduled start. Exactly four hours is compliant.',
  summary: { shortNoticeCount: 20, afterStartCount: 0, noShowCount: 0, uncoveredCount: 20, repeatEmployeeCount: 0 }, rows: [],
}

function patrolReport(count: number): PatrolReport {
  return {
    canExport: true, generatedAt: '2026-09-24T16:00:00Z',
    summary: { completed: count, evidence: count, extra: 0, incidents: 0, makeupAssigned: 0, makeupCompleted: 0, missed: 0, required: count },
    rows: Array.from({ length: count }, (_, index) => ({
      armed: false, completedAt: '2026-09-24T16:00:00Z', dueEndAt: '2026-09-24T17:00:00Z', dueStartAt: '2026-09-24T16:00:00Z',
      employeeName: `Guard ${index + 1}`, employeeNumber: `SYG-${1100 + index}`, evidenceCount: 1, hitNumber: index + 1,
      locationLabel: 'Main Campus North Entrance', locationStatus: 'verified', note: 'All secure',
      obligationId: `30000000-0000-4000-8000-${String(index + 1).padStart(12, '0')}`, outcome: 'secure', requirementLabel: 'Perimeter patrol',
      routeName: 'Main Campus Overnight Patrol', serviceDate: '2026-09-24', status: 'completed', classification: 'required',
      recordId: `40000000-0000-4000-8000-${String(index + 1).padStart(12, '0')}`,
    })),
  }
}

describe('shared report PDF layout', () => {
  it('renders complete names, signed PAT, site-local times and protected thumbnails only on internal PDFs', async () => {
    const report = patrolReport(1)
    report.generatedAt = '2027-01-01T06:54:00Z'
    const row = report.rows[0]
    Object.assign(row, {
      timeZone: 'America/New_York', completedAt: '2027-01-01T06:09:00Z', serviceDate: '2027-01-01',
      employeeName: 'Taylor Morgan Northgate Verifiable', routeName: 'Patrol North Extended Test Route',
      reportNumber: 'PAT-20261231-4-S1', photoIds: ['protected-photo'],
    })
    const calls: string[] = []
    const image = async (id: string) => {
      calls.push(id)
      // Synthetic one-pixel JPEG.
      return 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQEAYABgAAD/2wBDAAMCAgMCAgMDAwMEAwMEBQgFBQQEBQoHBwYIDAoMDAsKCwsNDhIQDQ4RDgsLEBYQERMUFRUVDA8XGBYUGBIUFRT/2wBDAQMEBAUEBQkFBQkUDQsNFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBT/wAARCAABAAEDASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwD8qqKKKAP/2Q=='
    }
    const bytes = await patrolReportPdf(report, 'internal', image)
    const pdf = await PDFDocument.load(bytes, { updateMetadata: false })
    expect(pdf.getCreator()).toBe('Guardianship Security')
    expect(pdf.getProducer()).toBe('Guardianship Security')
    expect(pdf.getPage(0).node.normalizedEntries().XObject.keys()).toHaveLength(1)
    const content = (await textByPage(bytes)).flat().join(' ').replaceAll(/\s+/g, ' ')
    for (const value of ['1:09 AM EST', '1:54 AM EST', 'Northgate', 'Verifiable', 'Extended', 'Test Route', 'PAT-20261231-4-S1']) {
      expect(content).toContain(value)
    }
    expect(content).not.toContain('MST')
    const client = await patrolReportPdf(report, 'client', image)
    expect(calls).toEqual(['protected-photo'])
    expect((await textByPage(client)).flat().join(' ')).not.toMatch(/PAT-|Taylor|Northgate/)
    expect((await PDFDocument.load(client)).getPage(0).node.normalizedEntries().XObject.keys()).toHaveLength(0)
  })

  it('counts each shared slot once without dropping individual evidence', () => {
    const report = patrolReport(8)
    report.rows.forEach((row,index) => Object.assign(row, {
      sharedPatrolId: 'team', stopId: 'stop', hitNumber: index % 4 + 1, status: index < 4 ? 'missed' : 'completed',
    }))
    expect(patrolSelectionSummary(report.rows)).toMatchObject({ required: 4, completed: 4, missed: 0, evidence: 8 })
  })
  it('exports only the matching patrol set, including its totals, correct Excel filter row and safe client fields', async () => {
    const report = patrolReport(60)
    report.rows = [
      { ...report.rows[0], employeeName: 'Private Officer', note: '=test("internal only")', routeName: '  +Route', evidenceCount: 3, outcome: 'incident' },
      { ...report.rows[1], classification: 'extra' },
      { ...report.rows[2], classification: 'makeup', status: 'assigned', completedAt: null, outcome: null },
      { ...report.rows[3], classification: 'makeup' },
      { ...report.rows[4], status: 'missed', completedAt: null, outcome: null },
    ]
    expect(patrolSelectionSummary(report.rows)).toEqual({ completed: 1, evidence: 7, extra: 1, incidents: 1, makeupAssigned: 1, makeupCompleted: 1, missed: 1, required: 2 })
    Object.assign(report.rows[0], { startedAt: '2026-09-24T12:01:39Z', endedAt: '2026-09-24T13:12:55Z',
      durationSeconds: 4276, siteSeconds: 3897, scheduleRelation: 'private-relation',
      timing: { flags: ['fewer_than_two_photos'], startedAt: 'private-visit-start' } })
    const sheet = patrolReportSheet(report, 'client')
    expect(sheet.rows).toContainEqual(['Required hits', 2])
    expect(sheet.rows).toContainEqual(['Evidence files', 7])
    const header = sheet.rows.findIndex(row => row[0] === 'Service Date')
    expect(header).toBeGreaterThan(0)
    expect(sheet.headerRows).toEqual([header])
    expect(sheet.filterRowIndex).toBe(header)
    expect(sheet.freezeRows).toBe(header + 1)
    const csv = patrolReportCsv(report, 'client')
    expect(csv).toContain('"\'  +Route"')
    const internal = patrolReportCsv(report, 'internal')
    expect(internal).toContain('"\'=test(""internal only"")"')
    expect(internal).toContain('Private Officer')
    const pdf = (await textByPage(await patrolReportPdf(report, 'client'))).flat().join(' ')
    for (const output of [csv, JSON.stringify(sheet.rows), pdf]) {
      expect(output).not.toMatch(/durationSeconds|siteSeconds|private-relation|fewer_than_two_photos|private-visit-start|06:01|07:12|4276|3897/)
      expect(output).not.toMatch(/Private Officer|SYG-1100|internal only|Location Verification|Verified/)
      expect(output).toContain('09/24/2026')
      expect(output).toContain('10:00 AM MDT')
      expect(output).toContain('Not completed')
    }
  })

  it('repeats the complete account report banner and table heading on every page', async () => {
    const bytes = await userAccountActivityPdf(accountReport(83), 'All employees | All account states | 30-day threshold')
    if (process.env.PDF_LAYOUT_QA_OUTPUT) await writeFile(process.env.PDF_LAYOUT_QA_OUTPUT, bytes)
    const pages = await textByPage(bytes)
    expect(await fontResourcesPerPage(bytes)).toEqual(Array.from({ length: pages.length }, () => 2))
    expect(pages.length).toBeGreaterThanOrEqual(6)
    pages.forEach((items) => {
      expect(items).toContain('User Account & Sign-In Activity')
      expect(items).toContain('Employee')
      expect(items).toContain('Last completed sign-in')
      expect(items).toContain('Next action')
      expect(items.some((item) => /^Page \d+ of \d+$/.test(item))).toBe(true)
    })
  })

  it('uses the same complete repeated page chrome for attendance and patrol PDFs', async () => {
    const attendanceBytes = await shortNoticeCallOutPdf(shortNoticeReport, Array.from({ length: 20 }, (_, index) => shortNoticeRow(index + 1)), 'All records')
    const patrolBytes = await patrolReportPdf(patrolReport(60), 'internal')
    if (process.env.PDF_LAYOUT_QA_DIRECTORY) {
      await mkdir(process.env.PDF_LAYOUT_QA_DIRECTORY, { recursive: true })
      await Promise.all([
        writeFile(join(process.env.PDF_LAYOUT_QA_DIRECTORY, 'short-notice-call-out-layout-qa.pdf'), attendanceBytes),
        writeFile(join(process.env.PDF_LAYOUT_QA_DIRECTORY, 'patrol-activity-layout-qa.pdf'), patrolBytes),
      ])
    }
    const attendancePages = await textByPage(attendanceBytes)
    const patrolPages = await textByPage(patrolBytes)
    expect(await fontResourcesPerPage(attendanceBytes)).toEqual(Array.from({ length: attendancePages.length }, () => 2))
    expect(await fontResourcesPerPage(patrolBytes)).toEqual(Array.from({ length: patrolPages.length }, () => 2))
    expect(attendancePages.length).toBeGreaterThan(1)
    expect(patrolPages.length).toBeGreaterThan(1)
    attendancePages.forEach((items) => {
      expect(items).toContain('Short-Notice Call-Out Report')
      expect(items.some((item) => /^Page \d+ of \d+$/.test(item))).toBe(true)
    })
    patrolPages.forEach((items) => {
      expect(items).toContain('Patrol Activity')
      expect(items).toContain('Service Date')
      expect(items.some((item) => /^Page \d+ of \d+$/.test(item))).toBe(true)
    })
  })
})
