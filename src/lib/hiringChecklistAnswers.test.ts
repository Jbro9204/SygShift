import { describe, expect, it } from 'vitest'
import { hiringChecklistDenverStatusAccepted } from './hiringChecklistAnswers'

describe('hiring checklist Denver status answers', () => {
  it.each(['preparing', 'submitted', 'verified', 'denverApprovedIssued', 'denverVerifiedPending'])(
    'accepts %s',
    (value) => {
      expect(hiringChecklistDenverStatusAccepted(value)).toBe(true)
    },
  )

  it('rejects an unknown Denver status', () => {
    expect(hiringChecklistDenverStatusAccepted('issued')).toBe(false)
  })
})
