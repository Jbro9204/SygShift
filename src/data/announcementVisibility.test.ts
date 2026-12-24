import { describe, expect, it } from 'vitest'
import { announcementVisibilityError } from './announcements'

describe('announcement visibility window', () => {
  it('rejects a visible-until time that is not after publish', () => {
    expect(announcementVisibilityError('2026-12-23T12:00:00.000Z', '2026-12-23T12:00:00.000Z'))
      .toBe('Visible until must be after the publish time.')
    expect(announcementVisibilityError('2026-12-23T11:00:00.000Z', '2026-12-23T12:00:00.000Z'))
      .toBe('Visible until must be after the publish time.')
  })

  it('allows an open-ended notice and a later expiration', () => {
    expect(announcementVisibilityError(null, '2026-12-23T12:00:00.000Z')).toBeNull()
    expect(announcementVisibilityError('2026-12-24T12:00:00.000Z', '2026-12-23T12:00:00.000Z')).toBeNull()
  })
})
