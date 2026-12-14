import logoDataUrl from '../public/brand/sygshift-email-logo.png?inline'

export const emailLogoId = 'sygshift-logo@sygilant.us'

// Decode only on the first send in each Worker isolate. The binding gets its
// own buffer for every recipient, even if a previous send transferred it.
let pixels: Uint8Array | undefined

export function inlineEmailLogo() {
  if (!pixels) {
    const [prefix, encoded] = logoDataUrl.split(',', 2)
    if (prefix !== 'data:image/png;base64' || !encoded) throw new Error('Missing bundled SygShift email logo.')
    pixels = Uint8Array.from(atob(encoded), (byte) => byte.charCodeAt(0))
  }
  return {
    content: pixels.slice().buffer,
    contentId: emailLogoId,
    disposition: 'inline',
    filename: 'sygshift.png',
    type: 'image/png',
  } as const
}
