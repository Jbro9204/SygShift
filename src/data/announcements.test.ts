import { describe, expect, it } from 'vitest'
import { announcementDisplayText } from '../lib/announcementDisplay'
import { bannerAudienceLabel, emptyFields, recipientSummary, type AnnouncementTemplate } from './announcements'

const template: AnnouncementTemplate = {
  key: 'open_shift_available',
  name: 'Open shift available',
  description: 'Coverage needed.',
  kind: 'open_shift',
  displayOrder: 10,
  recipientRoles: ['guard'],
  requiredFields: [
    { key: 'site', label: 'Site', type: 'text' },
    { key: 'notes', label: 'Notes', type: 'textarea' },
  ],
}

describe('announcement template helpers', () => {
  it('shows the current app address without rewriting lookalike hosts or embedded credentials', () => {
    const old = 'https://sygshift.sygilant.workers.dev'
    expect(announcementDisplayText(`Site link: ${old}\n(${old}/time?week=1).`))
      .toBe('Site link: https://app.sygilant.us\n(https://app.sygilant.us/time?week=1).')
    for (const link of [`${old}.example.org`, `${old}@example.org`, `${old}:8443`, `https://example.org/?url=${old}`]) {
      expect(announcementDisplayText(link)).toBe(link)
    }
  })

  it('creates an empty field map from approved template fields', () => {
    expect(emptyFields(template)).toEqual({ notes: '', site: '' })
  })

  it('summarizes recipient scope clearly', () => {
    expect(recipientSummary({ recipientCount: 17, recipientRoles: ['guard'], requiresArmed: true }))
      .toBe('17 armed-qualified guards')
  })

  it('labels workspace banner audiences clearly', () => {
    expect(bannerAudienceLabel({ audience: 'all', audienceRoles: [] })).toBe('Everyone')
    expect(bannerAudienceLabel({ audience: 'supervisors', audienceRoles: ['supervisor', 'admin'] }))
      .toBe('Supervisors and admins')
    expect(bannerAudienceLabel({ audience: 'roles', audienceRoles: ['dispatcher', 'scheduler'] }))
      .toBe('Dispatchers, Schedulers')
  })
})
