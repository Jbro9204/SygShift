// Some browsers cannot decode a recording's codec. Read the bounded MP4/MOV
// movie header in that case; unknown length is supplemental only.
async function movieHeaderDuration(file: File, mimeType: string): Promise<number | null> {
  if (mimeType !== 'video/mp4' && mimeType !== 'video/quicktime') return null
  let offset = 0
  let limit = file.size
  let inMovie = false
  for (let boxes = 0; boxes < 128 && offset + 8 <= limit; boxes++) {
    const header = new DataView(await file.slice(offset, Math.min(offset + 48, limit)).arrayBuffer())
    if (header.byteLength < 8) return null
    const size = header.getUint32(0)
    const kind = header.getUint32(4)
    const start = size === 1 ? 16 : 8
    if (header.byteLength < start) return null
    const length = size === 1 ? Number(header.getBigUint64(8)) : size || limit - offset
    if (!Number.isSafeInteger(length) || length < start || length > limit - offset) return null
    if (!inMovie && kind === 0x6d6f6f76) { // moov
      inMovie = true
      limit = offset + length
      offset += start
      continue
    }
    if (inMovie && kind === 0x6d766864) { // mvhd
      if (length <= start || header.byteLength <= start) return null
      const version = header.getUint8(start)
      const scaleOffset = start + (version === 1 ? 20 : 12)
      if (version > 1 || Math.min(length, header.byteLength) < scaleOffset + (version === 1 ? 12 : 8)) return null
      const scale = header.getUint32(scaleOffset)
      const ticks = version === 1 ? Number(header.getBigUint64(scaleOffset + 4)) : header.getUint32(scaleOffset + 4)
      if (!scale || !Number.isSafeInteger(ticks) || !ticks || (version === 0 && ticks === 0xffffffff)) return null
      return ticks / scale
    }
    offset += length
  }
  return null
}

// Retrying the same immutable File must repeat the original authorization
// payload, even if the browser decoder becomes available on reconnect.
const readings = new WeakMap<File, Promise<number | null>>()

export function checkpointVideoLength(file: File, mimeType = file.type): Promise<number | null> {
  if (!mimeType.startsWith('video/')) return Promise.resolve(null)
  const prior = readings.get(file)
  if (prior) return prior
  const pending = readDuration(file, mimeType).catch(error => {
    readings.delete(file)
    throw error
  })
  readings.set(file, pending)
  return pending
}

function readDuration(file: File, mimeType: string): Promise<number | null> {
  return new Promise((resolve, reject) => {
    const video = document.createElement('video')
    const url = typeof URL.createObjectURL === 'function' ? URL.createObjectURL(file.type === mimeType ? file : file.slice(0, file.size, mimeType)) : ''
    let settled = false
    let checkingHeader = false
    const finish = (value: number | null, error?: Error) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      if (url && typeof URL.revokeObjectURL === 'function') URL.revokeObjectURL(url)
      if (error) reject(error)
      else resolve(value)
    }
    const acceptDuration = (raw: number) => {
      const duration = Math.ceil(raw)
      if (!Number.isInteger(duration) || duration < 1 || duration > 3600) {
        finish(null, new Error('Choose a video between 1 second and 60 minutes.'))
        return
      }
      finish(duration)
    }
    const fallback = () => {
      if (checkingHeader || settled) return
      checkingHeader = true
      void movieHeaderDuration(file, mimeType).then(async (duration) => {
        if (settled) return
        if (duration === null) {
          // A real container with no usable length may still document an incident.
          // The Worker verifies the stored bytes independently.
          const view = new DataView(await file.slice(0, 12).arrayBuffer())
          if (view.byteLength >= 12 && (mimeType === 'video/webm'
            ? view.getUint32(0) === 0x1a45dfa3
            : view.getUint32(4) === 0x66747970)) return finish(null)
        }
        if (duration === null) finish(null, new Error('Choose a video between 1 second and 60 minutes. The video duration could not be verified.'))
        else acceptDuration(duration)
      }).catch(() => finish(null, new Error('The complete video could not be read. Reselect the original file.')))
    }
    video.preload = 'metadata'
    video.onloadedmetadata = () => {
      const raw = video.duration
      if (Number.isFinite(raw) && raw > 0) {
        acceptDuration(raw)
        return
      }
      if (raw === Infinity) {
        try { video.currentTime = 1e9 } catch { /* Some environments cannot seek. */ }
        return
      }
      fallback()
    }
    video.ondurationchange = () => {
      if (Number.isFinite(video.duration) && video.duration > 0) acceptDuration(video.duration)
    }
    video.onseeked = () => {
      if (Number.isFinite(video.duration) && video.duration > 0) acceptDuration(video.duration)
      else fallback()
    }
    video.onerror = fallback
    const timer = globalThis.setTimeout(() => {
      if (Number.isFinite(video.duration) && video.duration > 0) acceptDuration(video.duration)
      else fallback()
    }, 4000)
    if (url) video.src = url
    else fallback()
  })
}
