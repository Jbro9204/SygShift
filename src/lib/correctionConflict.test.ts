import { expect, it } from 'vitest'
import { correctionConflict } from './correctionConflict'

it('prevents a McTester start crossing a break or exit despite a same-minute resume', () => {
  const punch = (kind: string, at: string) => ({ id: at, kind, shiftId: 'training', recordedAt: '2026-12-25T19:' + at + 'Z' })
  const start = punch('clock_in','33:07')
  const end = punch('clock_out','33:57')
  const resume = punch('clock_in','34:21')
  const move = (at: string, neighbors = [resume,end]) => correctionConflict(start, neighbors, '2026-12-25T19:' + at + 'Z', 'America/Denver')
  expect(move('34:00')).toContain('clock out at Dec 25')
  expect(move('33:57')).toContain('before')
  expect(move('33:56')).toBeNull()
  expect(move('34:00', [punch('break_start','33:12'), end])).toContain('break start')
  expect(move('34:00', [{ ...end, shiftId: 'other' }])).toBeNull()
  expect(correctionConflict(resume, [end, start], start.recordedAt, 'America/Denver')).toContain('after')
})
