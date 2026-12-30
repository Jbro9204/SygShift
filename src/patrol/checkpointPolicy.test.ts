import { describe, expect, it } from 'vitest'
import { evidenceFileIssue } from './checkpointPolicy'

describe('patrol evidence file checks', () => {
  it('warns immediately when a HEIC photo is selected', () => {
    const file = new File(['heic'], 'visit.heic', { type: 'image/heic' })
    expect(evidenceFileIssue(file)).toBe('HEIC photos are not supported. Choose a JPEG, PNG or WebP photo.')
  })

  it('accepts a JPEG photo', () => {
    const file = new File(['jpeg'], 'visit.jpg', { type: 'image/jpeg' })
    expect(evidenceFileIssue(file)).toBe('')
  })
})
