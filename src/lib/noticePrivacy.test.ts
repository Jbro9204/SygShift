import { expect, it } from 'vitest'
import { announcementDisplayText } from './announcementDisplay'

it('gives one support instruction for both migration contacts and leaves other notices intact', () => {
  const raw = 'We are migrating to a new application. There should had been an email from staff@example.org. If you cannot find it contact other@example.org'
  const rendered = announcementDisplayText(raw)
  expect(rendered.match(/Requests Center/g)).toHaveLength(1)
  expect(rendered).toContain('welcome email')
  expect(rendered).not.toContain('@')
  expect(announcementDisplayText('Contact <mailto:a+b@office.example.org> or x@example.org.')).not.toContain('@')
  expect(announcementDisplayText('Report at 5 PM.')).toBe('Report at 5 PM.')
  expect(announcementDisplayText(rendered)).toBe(rendered)
})
