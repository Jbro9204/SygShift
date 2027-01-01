// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { captureMetadata } from './evidenceCapture'

function photo(date = '2026:12:31 22:30:00', zone = '-07:00', little = true) {
  const tags = new Uint8Array(83)
  const view = new DataView(tags.buffer)
  const u16 = (at: number, value: number) => view.setUint16(at, value, little)
  const u32 = (at: number, value: number) => view.setUint32(at, value, little)
  u16(0, little ? 0x4949 : 0x4d4d)
  u16(2, 42)
  u32(4, 8)
  u16(8, 1)
  u16(10, 0x8769)
  u16(12, 4)
  u32(14, 1)
  u32(18, 26)
  u16(26, 2)
  for (const [at, tag, offset, value] of [[28, 0x9003, 56, date], [40, 0x9011, 76, zone]] as const) {
    u16(at, tag)
    u16(at + 2, 2)
    u32(at + 4, value.length + 1)
    u32(at + 8, offset)
    tags.set(new TextEncoder().encode(value), offset)
  }
  return new File([new Uint8Array([255, 216, 255, 225, 0, 91, 69, 120, 105, 102, 0, 0]), tags,
    new Uint8Array([255, 217])], 'patrol.jpg', { type: 'image/jpeg', lastModified: 12345 })
}

describe('advisory evidence capture time', () => {
  it.each([true, false])('only uses an original timestamp with an explicit offset (little endian %s)', async little => {
    expect(await captureMetadata(photo(undefined, undefined, little))).toEqual({
      capturedAt: '2027-01-01T05:30:00.000Z', mediaSource: 'unknown',
    })
  })
  it('does not invent an instant for a bad date, invalid zone, edited file or missing tags', async () => {
    for (const file of [photo('2026:02:30 04:35:00'), photo(undefined, '+14:15'), photo(undefined, '-00:00'),
      new File(['short'], 'today.jpg', { type: 'image/jpeg' }), new File([], 'today.mov', { type: 'video/quicktime' })]) {
      expect(await captureMetadata(file)).toEqual({ capturedAt: null, mediaSource: 'unknown' })
    }
  })
  it('does not block when a file provider cannot read metadata', async () => {
    const f = photo()
    f.slice = () => { throw new Error('Unavailable') }
    expect((await captureMetadata(f)).capturedAt).toBeNull()
  })
})
