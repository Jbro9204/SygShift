import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { inlineEmailLogo } from '../worker/emailLogo'

const emailLogoPath = '/brand/sygshift-email-logo.png'
const readPublicFile = (relativePath: string) => readFileSync(resolve('public', relativePath))

describe('public email brand asset', () => {
  it('replaces the same-origin policy only for the public email logo served by static assets', () => {
    const rules = readPublicFile('_headers').toString('utf8').split(/\r?\n/)
    const corpSettings = new Map<string, string[]>()
    let path = ''
    for (const line of rules) {
      if (!line.trim() || line.trimStart().startsWith('#')) continue
      if (!/^\s/.test(line)) {
        path = line
      } else if (line.includes('Cross-Origin-Resource-Policy')) {
        const values = corpSettings.get(path) ?? []
        values.push(line.trim())
        corpSettings.set(path, values)
      }
    }

    expect([...corpSettings]).toEqual([
      ['/*', ['Cross-Origin-Resource-Policy: same-origin']],
      [emailLogoPath, ['! Cross-Origin-Resource-Policy', 'Cross-Origin-Resource-Policy: cross-origin']],
    ])

    const configuration = JSON.parse(readFileSync(resolve('wrangler.jsonc'), 'utf8'))
    expect(configuration.assets.run_worker_first).toContain('!/brand/*')
  })

  it('keeps the email logo as a compact 2× PNG for broad client support', () => {
    const image = readPublicFile(emailLogoPath.slice(1))
    expect([...image.subarray(0, 8)]).toEqual([137, 80, 78, 71, 13, 10, 26, 10])
    expect(image.toString('ascii', 12, 16)).toBe('IHDR')
    expect(image.readUInt32BE(16)).toBe(560)
    expect(image.readUInt32BE(20)).toBe(443)
    expect(image[25]).toBe(6) // PNG truecolor with alpha
    expect(image.length).toBeLessThan(160 * 1024)
  })

  it('embeds the public artwork without sharing a mutable buffer between sends', () => {
    const first = inlineEmailLogo()
    new Uint8Array(first.content).fill(0)
    const next = inlineEmailLogo()
    expect(next.content).not.toBe(first.content)
    expect(readPublicFile(emailLogoPath.slice(1)).equals(new Uint8Array(next.content))).toBe(true)
  })
})
