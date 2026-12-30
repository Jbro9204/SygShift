import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const worker = readFileSync('worker/index.ts', 'utf8')

describe('password recovery does not mint a temporary password', () => {
  it('keeps recovery on a reset link and never generates a temporary password', () => {
    expect(worker).not.toContain('generateTemporaryPassword')
    expect(worker).toContain("type: 'recovery'")
    expect(worker).toContain('buildApplicationPasswordRecoveryLink')
    const start = worker.indexOf('async function handleSelfServicePasswordResetApi')
    const recovery = worker.slice(start, worker.indexOf('async function sendWelcomeEmail', start))
    expect(recovery).toContain('generate_link')
    expect(recovery).not.toContain('temporaryPassword')
    expect(recovery).not.toMatch(/Temporary password:/)
  })
})
