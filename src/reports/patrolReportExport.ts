import { PDFDocument, StandardFonts } from 'pdf-lib'
import type { PatrolReport } from '../data/patrol'
import { downloadXlsxWorkbook, type XlsxSheet } from '../lib/xlsxWorkbook'
import { formatUsDateKey } from '../time/timeRules'
import { reportTimestamp } from './reportCriteria'
import { addReportPdfFooters, addReportPdfPage, drawReportPdfText, reportPdfColors } from './pdfReportLayout'

export type PatrolReportProfile = 'internal' | 'client'

export function patrolSelectionSummary(rows: PatrolReport['rows']): PatrolReport['summary'] {
  return rows.reduce((total, row) => {
    if (row.classification === 'required') {
      total.required++
      if (row.status === 'completed') total.completed++
      if (row.status === 'missed') total.missed++
    } else if (row.classification === 'extra') total.extra++
    else if (row.status === 'completed') total.makeupCompleted++
    else if (row.status === 'assigned') total.makeupAssigned++
    if (row.outcome === 'incident') total.incidents++
    total.evidence += row.evidenceCount
    return total
  }, { required: 0, completed: 0, missed: 0, extra: 0, makeupAssigned: 0, makeupCompleted: 0, incidents: 0, evidence: 0 })
}

function title(value: string | null): string {
  if (!value) return 'Not recorded'
  return value.replaceAll('_', ' ').replace(/\b\w/g, (letter) => letter.toUpperCase())
}

function reportColumns(profile: PatrolReportProfile) {
  if (profile !== 'internal' && profile !== 'client') throw new Error('Choose Internal or Client-ready before exporting.')
  const common = [
    { label: 'Service Date', value: (row: PatrolReport['rows'][number]) => formatUsDateKey(row.serviceDate) },
    { label: 'Route', value: (row: PatrolReport['rows'][number]) => row.routeName },
    { label: 'Stop', value: (row: PatrolReport['rows'][number]) => row.locationLabel },
    { label: 'Activity Type', value: (row: PatrolReport['rows'][number]) => title(row.classification) },
    { label: 'Requirement', value: (row: PatrolReport['rows'][number]) => `${row.requirementLabel}${row.hitNumber ? ` #${row.hitNumber}` : ''}` },
    { label: 'Status', value: (row: PatrolReport['rows'][number]) => title(row.status) },
    { label: 'Completed', value: (row: PatrolReport['rows'][number]) => reportTimestamp(row.completedAt, undefined, 'Not completed') },
    { label: 'Outcome', value: (row: PatrolReport['rows'][number]) => title(row.outcome) },
    { label: 'Evidence', value: (row: PatrolReport['rows'][number]) => row.evidenceCount },
  ]
  if (profile === 'client') return common
  return [
    common[0], common[1],
    { label: 'Employee', value: (row: PatrolReport['rows'][number]) => row.employeeName },
    { label: 'Employee ID', value: (row: PatrolReport['rows'][number]) => row.employeeNumber ?? 'Not recorded' },
    ...common.slice(2),
    { label: 'Location Verification', value: (row: PatrolReport['rows'][number]) => title(row.locationStatus) },
    { label: 'Patrol Note', value: (row: PatrolReport['rows'][number]) => row.note ?? 'Not recorded' },
  ]
}

function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = filename
  anchor.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 30_000)
}

function filename(profile: PatrolReportProfile, extension: string, generatedAt: string): string {
  return `sygshift-patrol-${profile}-${generatedAt.slice(0, 10)}.${extension}`
}

export function patrolReportCsv(report: PatrolReport, profile: PatrolReportProfile): string {
  const columns = reportColumns(profile)
  const escape = (value: unknown) => {
    const raw = String(value ?? '')
    const safe = /^\s*[=+@-]|^[\t\r\n]/u.test(raw) ? `'${raw}` : raw
    return `"${safe.replaceAll('"', '""')}"`
  }
  const rows = [columns.map((column) => escape(column.label)).join(',')]
  for (const row of report.rows) rows.push(columns.map((column) => escape(column.value(row))).join(','))
  return `\ufeff${rows.join('\r\n')}`
}

export function downloadPatrolCsv(report: PatrolReport, profile: PatrolReportProfile): string {
  const name = filename(profile, 'csv', report.generatedAt)
  downloadBlob(new Blob([patrolReportCsv(report, profile)], { type: 'text/csv;charset=utf-8' }), name)
  return name
}

export function patrolReportSheet(report: PatrolReport, profile: PatrolReportProfile): XlsxSheet {
  const columns = reportColumns(profile)
  const summary = patrolSelectionSummary(report.rows)
  const heading = [
    [`SygShift Patrol Activity · ${profile === 'internal' ? 'Internal' : 'Client-ready'}`],
    ['Generated', reportTimestamp(report.generatedAt)],
    ['Matching records', report.rows.length],
    ['Required hits', summary.required],
    ['Completed hits', summary.completed],
    ['Missed hits', summary.missed],
    ['Extra hits', summary.extra],
    ['Makeup assigned', summary.makeupAssigned],
    ['Makeup completed', summary.makeupCompleted],
    ['Incidents', summary.incidents],
    ['Evidence files', summary.evidence],
  ]
  const header = heading.length + 1
  return {
    centerColumns: [0, 4, 5, 6, 7],
    columnWidths: columns.map(({ label }) => label === 'Patrol Note' ? 52 : ['Route', 'Stop', 'Completed'].includes(label) ? 32 : 22),
    filterRowIndex: header,
    freezeRows: header + 1,
    headerRows: [header],
    metadataRows: heading.slice(1).map((_, index) => index + 1),
    mergedCells: [`A1:${String.fromCharCode(64 + Math.min(columns.length, 26))}1`],
    name: profile === 'internal' ? 'Internal Patrol Activity' : 'Client Patrol Activity',
    rows: [
      ...heading,
      [],
      columns.map((column) => column.label),
      ...report.rows.map((row) => columns.map((column) => column.value(row))),
    ],
    statusColumns: [columns.findIndex((column) => column.label === 'Status')],
    titleRows: [0],
    wrapColumns: columns.map((column, index) => column.label.includes('Note') || column.label.includes('Route') || column.label.includes('Stop') ? index : -1).filter((index) => index >= 0),
  }
}

export function downloadPatrolXlsx(report: PatrolReport, profile: PatrolReportProfile): string {
  const name = filename(profile, 'xlsx', report.generatedAt)
  downloadXlsxWorkbook([patrolReportSheet(report, profile)], name)
  return name
}

export async function patrolReportPdf(report: PatrolReport, profile: PatrolReportProfile): Promise<Uint8Array> {
  const pdf = await PDFDocument.create()
  const regular = await pdf.embedFont(StandardFonts.Helvetica)
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold)
  const columns = reportColumns(profile).filter((column) => !column.label.includes('Note') && !column.label.includes('Employee ID') && !column.label.includes('Location Verification'))
  const pageWidth = 792
  const pageHeight = 612
  const margin = 34
  const rowHeight = 24
  const usableWidth = pageWidth - margin * 2
  const columnWidth = usableWidth / columns.length
  const beginPage = () => {
    const state = addReportPdfPage({
      bold, document: pdf, height: pageHeight, kicker: 'SygShift Operations Reporting', margin, regular,
      subtitle: `${profile === 'internal' ? 'Internal operational report' : 'Client-ready report'} | Generated ${reportTimestamp(report.generatedAt)} | ${report.rows.length} matching record${report.rows.length === 1 ? '' : 's'}`,
      title: 'Patrol Activity', width: pageWidth,
    })
    const headerTop = state.bodyTop
    state.page.drawRectangle({ x: margin, y: headerTop - 22, width: usableWidth, height: 22, color: reportPdfColors.gold })
    columns.forEach((column, index) => {
      drawReportPdfText(state.page, column.label, {
        x: margin + index * columnWidth + 4, y: headerTop - 14,
        font: bold, size: 7.1, color: reportPdfColors.ink,
        maximumWidth: columnWidth - 8,
      })
    })
    return { ...state, y: headerTop - 26 }
  }

  let current = beginPage()
  report.rows.forEach((row, rowIndex) => {
    if (current.y - rowHeight < current.bottom) current = beginPage()
    const rowTop = current.y
    const rowBottom = rowTop - rowHeight
    if (rowIndex % 2 === 1) current.page.drawRectangle({ x: margin, y: rowBottom, width: usableWidth, height: rowHeight, color: reportPdfColors.soft })
    columns.forEach((column, index) => {
      const value = column.value(row)
      const lines = column.label === 'Completed' ? String(value).split(', ') : [value]
      lines.forEach((line, lineIndex) => drawReportPdfText(current.page, line, {
        x: margin + index * columnWidth + 4, y: rowTop - (lines.length === 1 ? 15 : 10 + lineIndex * 9),
        font: regular, size: 7, color: reportPdfColors.ink,
        maximumWidth: columnWidth - 8,
      }))
    })
    current.page.drawLine({
      start: { x: margin, y: rowBottom }, end: { x: pageWidth - margin, y: rowBottom },
      thickness: 0.45, color: reportPdfColors.rule,
    })
    current.y = rowBottom
  })
  addReportPdfFooters(pdf, regular, profile === 'internal' ? 'Protected internal patrol report' : 'Client-ready patrol report')
  return pdf.save({ useObjectStreams: false })
}

export async function downloadPatrolPdf(report: PatrolReport, profile: PatrolReportProfile): Promise<string> {
  const bytes = await patrolReportPdf(report, profile)
  const name = filename(profile, 'pdf', report.generatedAt)
  downloadBlob(new Blob([bytes as BlobPart], { type: 'application/pdf' }), name)
  return name
}
