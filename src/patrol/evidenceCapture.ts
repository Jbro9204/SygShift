// Same EXIF time rules as the Sygilant report reader. Advisory only;
// read neither thumbnails nor GPS, and never guess a missing time zone.
const maximumHeaderBytes = 512 * 1024
type ReadInt = (at: number) => number

function originalTime(start: number, short: ReadInt, long: ReadInt, data: Uint8Array) {
  const count = short(start)
  const end = start + 2 + count * 12 + 4
  if (count > 512 || end > data.length) return null
  const values = new Map<number, string>()
  for (let i = 0; i < count; i++) {
    const at = start + 2 + i * 12
    const tag = short(at)
    if (tag !== 0x9003 && tag !== 0x9011) continue
    const length = long(at + 4)
    const offset = long(at + 8)
    if (values.has(tag) || short(at + 2) !== 2 || length !== (tag === 0x9003 ? 20 : 7)
      || offset < end || offset + length > data.length || data[offset + length - 1] !== 0) return null
    values.set(tag, String.fromCharCode(...data.subarray(offset, offset + length - 1)))
  }
  const date = values.get(0x9003)
  const zone = values.get(0x9011)
  if (!date || !/^\d{4}:\d{2}:\d{2} \d{2}:\d{2}:\d{2}$/.test(date)) return null
  const wall = date.slice(0, 10).replaceAll(':', '-') + 'T' + date.slice(11)
  const check = Date.parse(wall + 'Z')
  if (!Number.isFinite(check) || new Date(check).toISOString().slice(0, 19) !== wall) return null
  const zoned = zone && zone !== '-00:00' && /^[+-](?:(?:0\d|1[0-3]):[0-5]\d|14:00)$/.test(zone)
  return zoned ? new Date(wall + zone).toISOString() : null
}

function readCameraTags(data: Uint8Array): { time?: string | null } {
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength)
  const little = view.getUint16(0) === 0x4949
  const short = (at: number) => view.getUint16(at, little)
  const long = (at: number) => view.getUint32(at, little)
  if ((!little && short(0) !== 0x4d4d) || short(2) !== 42) return {}
  const first = long(4)
  const count = short(first)
  const end = first + 2 + count * 12 + 4
  if (first < 8 || count > 512 || end > view.byteLength) return {}
  const result: { time?: string | null } = {}
  for (let i = 0; i < count; i++) {
    const at = first + 2 + i * 12
    const tag = short(at)
    if (tag === 0x8769) {
      if (Object.hasOwn(result, 'time') || short(at + 2) !== 4 || long(at + 4) !== 1 || long(at + 8) < end) return {}
      result.time = originalTime(long(at + 8), short, long, data)
      continue
    }
  }
  return result
}

function readHeader(original: Uint8Array): { time?: string | null } {
  const bytes = original.subarray(0, maximumHeaderBytes)
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const jpeg = view.getUint16(0) === 0xffd8
  const png = view.getUint32(0) === 0x89504e47 && view.getUint32(4) === 0x0d0a1a0a
  const webp = view.getUint32(0) === 0x52494646 && view.getUint32(8) === 0x57454250
  if (!jpeg && !png && !webp) return {}
  let at = jpeg ? 2 : png ? 8 : 12
  let tags
  for (let i = 0; i < 256 && at < bytes.length; i++) {
    let start, end, isExif
    if (jpeg) {
      if (view.getUint8(at) !== 0xff) return {}
      while (view.getUint8(at) === 0xff) at++
      const marker = view.getUint8(at++)
      if (marker === 0xda || marker === 0xd9) break
      const length = view.getUint16(at)
      if (length < 2) return {}
      start = at + 2
      end = at + length
      isExif = marker === 0xe1 && length >= 8 && view.getUint32(start) === 0x45786966 && view.getUint16(start + 4) === 0
      if (isExif) start += 6
      at = end
    } else {
      const length = view.getUint32(at + (png ? 0 : 4), webp)
      const kind = view.getUint32(at + (png ? 4 : 0))
      start = at + 8
      end = start + length
      isExif = png ? kind === 0x65584966 : kind === 0x45584946
      at = end + (png ? 4 : length % 2)
    }
    if (end > bytes.length) break
    if (!isExif) continue
    if (tags) return {}; // Multiple blocks: never guess between devices.
    tags = readCameraTags(bytes.subarray(start, end))
  }
  return tags ?? {}
}

export async function captureMetadata(file: File) {
  let capturedAt: string | null = null
  if (file.type.startsWith('image/')) {
    try {
      const header = await file.slice(0, maximumHeaderBytes).arrayBuffer()
      capturedAt = readHeader(new Uint8Array(header)).time ?? null
    } catch { /* Incomplete or unavailable device tags must not block evidence. */ }
  }
  return { capturedAt, mediaSource: 'unknown' as const }
}
