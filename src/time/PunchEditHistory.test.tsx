import { fireEvent, render, screen, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { parseTimeMaintenance, type TimeMaintenanceEvent } from '../data/timekeeping'
import { PunchEditHistory } from './PunchEditHistory'

const original = '2026-11-01T07:30:00Z'
const changed = '2026-11-01T08:30:00Z'
const id = 'e1000000-0000-4000-8000-000000000001'
const update = {
  at: '2026-11-02T21:34:00Z', by: 'First reviewer', action: 'correction',
  time: changed, kind: null, reason: 'Verified second occurrence', decision: null,
}

function readEvent(editHistory?: TimeMaintenanceEvent['editHistory']) {
  return parseTimeMaintenance({
    serverTimestamp: original, fromDate: '2026-10-31', throughDate: '2026-11-01', employees: [],
    operationalTimeZone: 'America/Denver',
    events: [{
      id, employeeId: id, employeeName: 'Test McTester', role: 'guard', username: 'mctester',
      employmentType: 'hourly', shiftId: null, occurrenceKey: id, assignmentAnchor: original,
      operationalDate: '2026-10-31', recordedKind: 'clock_in', kind: 'clock_out',
      recordedAt: original, effectiveAt: changed, clientRecordedAt: null, source: 'web',
      createdBy: id, createdByName: 'Test McTester', voided: true, pendingCorrectionCount: 0,
      maintenanceNoteCount: 3, latestNote: 'Prior client note', latestAction: 'void',
      siteName: 'Site T', siteCode: 'T', postName: 'Gate', eventName: null,
      locationName: 'Site T', timeZone: 'America/Chicago', editHistory,
    }],
  }).events[0]
}

describe('Team punch edit history', () => {
  it('preserves each before/after, exact zone through fall-back, note, editor and original event', () => {
    HTMLDialogElement.prototype.showModal = function () { this.open = true }
    HTMLDialogElement.prototype.close = function () { this.open = false }
    const event = readEvent([
      update,
      { ...update, by: 'Second reviewer', at: '2026-11-03T00:00:00Z', time: null, kind: 'clock_out', reason: 'Fixed type' },
      { ...update, time: null, action: 'location_update', reason: 'Corrected site' },
      { ...update, time: null, action: 'void', reason: '<img src=x>Accidental duplicate' },
    ])
    render(<PunchEditHistory event={event} />)
    fireEvent.click(screen.getByRole('button', { name: /Edit history \(4\)/ }))
    const dialog = within(screen.getByRole('dialog'))
    const entries = dialog.getAllByRole('article')
    expect(entries).toHaveLength(5)
    expect(entries[0]).toHaveTextContent(/Clock-in.*11\/01\/2026.*MDT/)
    expect(entries[1]).toHaveTextContent(/First reviewer.*11\/02\/2026.*MST.*Before.*MDT.*After.*MST.*Verified second occurrence/)
    expect(entries[2]).toHaveTextContent(/Second reviewer.*Before.*Clock-in.*MST.*After.*Clock-out.*MST.*Fixed type/)
    expect(entries[3]).toHaveTextContent('Corrected site')
    expect(entries[3]).not.toHaveTextContent('Before')
    expect(entries[4]).toHaveTextContent(/Before.*Clock-out.*MST.*After.*Voided.*Accidental duplicate/)
    expect(dialog.queryByRole('img')).toBeNull()
    expect(event.recordedAt).toBe(original)
    fireEvent.click(dialog.getByRole('button', { name: 'Close dialog' }))
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('still shows a prior server’s last note without inventing edits', () => {
    render(<PunchEditHistory event={readEvent()} />)
    expect(screen.getByText('Prior client note')).toBeInTheDocument()
    expect(screen.queryByRole('button')).toBeNull()
  })
})
