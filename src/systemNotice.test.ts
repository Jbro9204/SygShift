import { describe, expect, it } from 'vitest'
import { operationalNotice, systemAction } from '../worker/systemNotice'

describe('operational work email action and date boundaries', () => {
  it.each([
    ['schedule_published', '/schedule'],
    ['announcement_published', '/notifications'],
    ['automatic_clock_out_employee', '/timekeeping'],
    ['call_off_supervisor_alert', '/my-actions'],
    ['direct_employee_notification', '/my-actions'],
  ])('only the trusted Sygilant page is used for %s', (kind, path) => {
    const notice = operationalNotice(kind, {
      messageType: kind, site: '<img src=x>', post: 'https://example.test',
      week: '2026-02-30', eventAt: 'not a timestamp', url: 'https://example.test',
    })
    expect(notice?.[systemAction].url).toBe('https://sygilant.us' + path)
    expect(notice?.text).toContain('Sent: ')
    expect(notice?.text).not.toMatch(/example\.test|<img|Week:|Invalid Date|Site \/ post:/)
  })

  it('uses Denver daylight time while keeping the week independent of the local time zone', () => {
    const messageType = 'schedule_published'
    const notice = operationalNotice(messageType, { messageType, week: '2027-01-31', eventAt: '2026-07-01T03:45:00Z' })
    expect(notice?.text).toContain('06/30/2026, 9:45 PM MDT')
    expect(notice?.text).toContain('01/31/2027 – 02/06/2027')
  })

  it('does not reuse another event’s site or create a notice for a mismatched type', () => {
    expect(operationalNotice('announcement_published', { messageType: 'call_off_supervisor_alert', site: 'Site T' })?.text).not.toContain('Site T')
    expect(operationalNotice('constructor', {})).toBeNull()
  })
})
