import { PDFDocument, StandardFonts } from 'pdf-lib'
import type { PatrolReport } from '../data/patrol'
import { downloadXlsxWorkbook, type XlsxSheet } from '../lib/xlsxWorkbook'
import { formatUsDateKey } from '../time/timeRules'
import { reportTimestamp } from './reportCriteria'
import { addReportPdfFooters, addReportPdfPage, drawReportPdfText, pdfSafeText, reportPdfColors } from './pdfReportLayout'
import { patrolSelectionSummary } from './patrolReportSummary'

export type PatrolReportProfile = 'internal' | 'client'
export { patrolSelectionSummary }

function generatedZone(report: PatrolReport) {
  const zones = new Set(report.rows.map(row => row.timeZone))
  return zones.size === 1 ? report.rows[0].timeZone : 'UTC'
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
    { label: 'Completed', value: (row: PatrolReport['rows'][number]) => reportTimestamp(row.completedAt, row.timeZone, 'Not completed') },
    { label: 'Outcome', value: (row: PatrolReport['rows'][number]) => title(row.outcome) },
    { label: 'Evidence', value: (row: PatrolReport['rows'][number]) => row.evidenceCount },
  ]
  if (profile === 'client') return common
  return [
    common[0], common[1],
    { label: 'PAT number', value: (row: PatrolReport['rows'][number]) => row.reportNumber ?? 'Not submitted' },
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
    ['Generated', reportTimestamp(report.generatedAt, generatedZone(report))],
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

// Always re-encode a small preview. Original bytes, EXIF, filenames, object
// keys and signed URLs never become PDF attachments or image metadata.
async function patrolThumbnail(id: string) {
  const { fetchPatrolPhoto } = await import('../data/patrol')
  const bitmap = await createImageBitmap(await fetchPatrolPhoto(id))
  try {
    const scale = Math.min(1, 320 / Math.max(bitmap.width, bitmap.height))
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(bitmap.width * scale))
    canvas.height = Math.max(1, Math.round(bitmap.height * scale))
    const context = canvas.getContext('2d')
    if (!context) throw new Error('Photo preview unavailable.')
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
    return canvas.toDataURL('image/jpeg', 0.78)
  } finally {
    bitmap.close()
  }
}

export async function patrolReportPdf(report: PatrolReport, profile: PatrolReportProfile,
  thumbnail: (id: string) => Promise<string | Uint8Array> = patrolThumbnail): Promise<Uint8Array> {
  const pdf = await PDFDocument.create()
  pdf.setCreator('Guardianship Security')
  pdf.setProducer('Guardianship Security')
  pdf.setTitle('Patrol Activity')
  const regular = await pdf.embedFont(StandardFonts.Helvetica)
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold)
  const columns = reportColumns(profile).filter((column) => !column.label.includes('Note') && !column.label.includes('Employee ID') && !column.label.includes('Location Verification'))
  const pageWidth = 792
  const pageHeight = 612
  const margin = 34
  const usableWidth = pageWidth - margin * 2
  const columnWidth = usableWidth / columns.length
  const beginPage = () => {
    const state = addReportPdfPage({
      bold, document: pdf, height: pageHeight, kicker: 'SygShift Operations Reporting', margin, regular,
      subtitle: `${profile === 'internal' ? 'Internal operational report' : 'Client-ready report'} | Generated ${reportTimestamp(report.generatedAt, generatedZone(report))} | ${report.rows.length} matching record${report.rows.length === 1 ? '' : 's'}`,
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
  const wrap = (value: unknown) => {
    let text = pdfSafeText(value)
    const lines: string[] = []
    while (text) {
      let length = 1
      while (length < text.length && regular.widthOfTextAtSize(text.slice(0, length + 1), 7) <= columnWidth - 8) length++
      const space = text.lastIndexOf(' ', length)
      if (length < text.length && space > 0) length = space
      lines.push(text.slice(0, length))
      text = text.slice(length).trimStart()
    }
    return lines
  }
  let remaining = 120
  for (const [rowIndex, row] of report.rows.entries()) {
    const cells = columns.map(column => wrap(column.value(row)))
    const rowHeight = Math.max(24, 9 + 9 * Math.max(...cells.map(cell => cell.length)))
    if (current.y - rowHeight < current.bottom) current = beginPage()
    const rowTop = current.y
    const rowBottom = rowTop - rowHeight
    if (rowIndex % 2 === 1) current.page.drawRectangle({ x: margin, y: rowBottom, width: usableWidth, height: rowHeight, color: reportPdfColors.soft })
    cells.forEach((lines, index) => {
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
    if (profile !== 'internal' || !row.reportNumber || !row.photoIds?.length) continue
    // Fetch serially to bound memory and avoid competing for all transfer slots.
    for (let start = 0; start < row.photoIds.length; start += 6) {
      if (current.y - 99 < current.bottom) current = beginPage()
      const label = row.reportNumber + ' | ' + (row.hitNumber ? 'Hit ' + row.hitNumber : title(row.classification))
      drawReportPdfText(current.page, label + ' | ' + row.locationLabel, {
        font: bold, size: 8, x: margin + 4, y: current.y - 12, color: reportPdfColors.ink, maximumWidth: usableWidth - 8,
      })
      if (!remaining) {
        drawReportPdfText(current.page, 'Photo preview limit reached. Filter by PAT number for additional previews.', {
          font: regular, size: 8, x: margin + 4, y: current.y - 25, color: reportPdfColors.muted,
        })
        current.y -= 32
        break
      }
      const ids = row.photoIds.slice(start, start + 6)
      for (const [index, id] of ids.entries()) {
        const x = margin + 4 + index * usableWidth / 6
        try {
          if (!remaining) throw new Error('Preview limit reached.')
          remaining--
          const image = await pdf.embedJpg(await thumbnail(id))
          const dimensions = image.scaleToFit(108, 72)
          current.page.drawImage(image, { ...dimensions, x, y: current.y - 90 })
        } catch {
          drawReportPdfText(current.page, 'Photo preview unavailable', {
            x, y: current.y - 52, font: regular, size: 8, color: reportPdfColors.muted,
          })
        }
      }
      current.y -= 99
    }
  }
  addReportPdfFooters(pdf, regular, profile === 'internal' ? 'Protected internal patrol report' : 'Client-ready patrol report')
  return pdf.save({ useObjectStreams: false })
}

export async function downloadPatrolPdf(report: PatrolReport, profile: PatrolReportProfile): Promise<string> {
  const bytes = await patrolReportPdf(report, profile)
  const name = filename(profile, 'pdf', report.generatedAt)
  downloadBlob(new Blob([bytes as BlobPart], { type: 'application/pdf' }), name)
  return name
}
