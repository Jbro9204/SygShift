// Bound the full lookup, including waiting for the session before a network request.
export async function schedulerCheck<T>(parent: AbortSignal, lookup: (signal: AbortSignal) => Promise<T>, maxMs = 15000) {
  const controller = new AbortController()
  const cancel = () => controller.abort()
  parent.addEventListener('abort', cancel, { once: true })
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    if (parent.aborted) throw new Error('Schedule check canceled.')
    return await Promise.race([
      lookup(controller.signal),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          controller.abort()
          reject(new Error('Unable to verify the current schedule. Retry this check.'))
        }, maxMs)
      }),
    ])
  } finally {
    clearTimeout(timer)
    parent.removeEventListener('abort', cancel)
  }
}

export function hourLabel(minutes: number) {
  const extra = minutes % 60
  return Math.floor(minutes / 60) + 'h' + (extra ? ' ' + extra + 'm' : '')
}
