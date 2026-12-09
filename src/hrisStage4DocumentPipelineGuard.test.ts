/// <reference types="node" />

import { zipSync, strToU8 } from 'fflate'
import { describe, expect, it } from 'vitest'
import { parseHrDocumentMetadata, recentAuthenticatorMfa, validateHrDocumentFile } from '../worker/index'

const encoder = new TextEncoder()

function uploadMetadata(overrides: Record<string, unknown> = {}) {
  const metadata = {
    accessClassification: 'highly_restricted',
    category: 'separation',
    declaredMimeType: 'application/pdf',
    employeeId: 'c020ac78-d485-4b8d-b175-505cffe23819',
    idempotencyKey: 'db06f8f2-1244-4f98-bbbf-a93e2b7e11b0',
    originalFilename: 'example.pdf',
    title: 'Example letter',
    vaultCode: 'hr-separation',
    ...overrides,
  }
  return new Request('https://qa.example.invalid/api/v1/hr/documents/upload', {
    headers: { 'x-sygshift-document-metadata': Buffer.from(JSON.stringify(metadata)).toString('base64url') },
    method: 'PUT',
  })
}

describe('HRIS Stage 4 protected document pipeline', () => {
  it('routes Separation only as a highly restricted PDF belonging to an employee', () => {
    expect(parseHrDocumentMetadata(uploadMetadata())).toMatchObject({
      category: 'separation', declaredMimeType: 'application/pdf', vaultCode: 'hr-separation',
    })

    for (const overrides of [
      { employeeId: null },
      { accessClassification: 'confidential' },
      { category: 'onboarding' },
      { declaredMimeType: 'image/png' },
    ]) {
      expect(() => parseHrDocumentMetadata(uploadMetadata(overrides))).toThrow('File a Separation PDF')
    }
  })

  it('rejects a Separation filing sent to an ordinary vault without changing ordinary metadata', () => {
    expect(() => parseHrDocumentMetadata(uploadMetadata({ category: 'Separation', vaultCode: 'hr-general' })))
      .toThrow('Separation PDFs must use the restricted Separation section.')
    expect(parseHrDocumentMetadata(uploadMetadata({
      accessClassification: 'confidential', category: 'Employment & Onboarding', declaredMimeType: 'image/png',
      employeeId: null, vaultCode: 'hr-general',
    }))).toMatchObject({ category: 'Employment & Onboarding', vaultCode: 'hr-general', employeeId: null })
  })

  it('accepts only content whose extension, declared MIME type, and signature agree', () => {
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0])

    expect(validateHrDocumentFile(png, 'guard-card.png', 'image/png')).toEqual({
      detectedMimeType: 'image/png',
      extension: 'png',
      sanitizedFilename: 'guard-card.png',
    })
    expect(() => validateHrDocumentFile(png, 'guard-card.jpg', 'image/jpeg'))
      .toThrow('The file name, declared type, and verified content do not match.')
  })

  it('rejects active PDF content before protected storage acceptance', () => {
    const unsafePdf = encoder.encode('%PDF-1.7\n1 0 obj << /OpenAction 2 0 R /JavaScript true >>')

    expect(() => validateHrDocumentFile(unsafePdf, 'unsafe.pdf', 'application/pdf'))
      .toThrow('PDF files with scripts, launch actions, or embedded content are not allowed.')
  })

  it('does not mistake compressed PDF stream bytes for active object directives', () => {
    const safePdf = encoder.encode('%PDF-1.7\n1 0 obj << /Length 14 >>\nstream\nrandom/JS data\nendstream\nendobj')

    expect(validateHrDocumentFile(safePdf, 'safe.pdf', 'application/pdf').detectedMimeType)
      .toBe('application/pdf')
  })

  it('accepts a normal PDF initial view without weakening active-content checks', () => {
    const normalPdf = encoder.encode('%PDF-1.7\n1 0 obj << /OpenAction [2 0 R /Fit] >>\nendobj')

    expect(validateHrDocumentFile(normalPdf, 'normal.pdf', 'application/pdf').detectedMimeType)
      .toBe('application/pdf')
  })

  it('rejects Office files with macros, embedded objects, or external relationships', () => {
    const macroDocument = zipSync({
      'word/document.xml': strToU8('<document/>'),
      'word/vbaProject.bin': new Uint8Array([1, 2, 3]),
    })
    expect(() => validateHrDocumentFile(
      macroDocument,
      'unsafe.docx',
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    )).toThrow('Macro, embedded, or external Office content is not allowed.')

    const externalDocument = zipSync({
      'word/document.xml': strToU8('<document/>'),
      'word/_rels/document.xml.rels': strToU8('<Relationship TargetMode="External" Target="https://example.invalid"/>'),
    })
    expect(() => validateHrDocumentFile(
      externalDocument,
      'external.docx',
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    )).toThrow('Office documents cannot contain linked files, remote templates, or external data sources.')
  })

  it('accepts a structurally verified macro-free Office document', () => {
    const document = zipSync({
      '[Content_Types].xml': strToU8('<Types/>'),
      'word/document.xml': strToU8('<document><body>Verified</body></document>'),
    })

    expect(validateHrDocumentFile(
      document,
      'verified.docx',
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    ).detectedMimeType).toBe('application/vnd.openxmlformats-officedocument.wordprocessingml.document')
  })

  it('accepts ordinary web hyperlinks but still rejects linked files and remote data', () => {
    const linkedDocument = zipSync({
      '[Content_Types].xml': strToU8('<Types/>'),
      'word/document.xml': strToU8('<document><body>Proposal</body></document>'),
      'word/_rels/document.xml.rels': strToU8('<Relationships><Relationship Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink" Target="https://sygilant.us" TargetMode="External" /></Relationships>'),
    })

    expect(validateHrDocumentFile(
      linkedDocument,
      'linked-proposal.docx',
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    ).detectedMimeType).toBe('application/vnd.openxmlformats-officedocument.wordprocessingml.document')
  })

  it('accepts recent authenticator MFA and rejects stale or trusted-device-only sessions', () => {
    const now = 2_000_000_000
    const recentClaims = {
      aal: 'aal2',
      amr: [{ method: 'totp', timestamp: now - 60 }],
    }
    const staleClaims = {
      aal: 'aal2',
      amr: [{ method: 'totp', timestamp: now - (16 * 60) }],
    }
    const trustedDeviceOnly = {
      aal: 'aal2',
      amr: [{ method: 'trusted_device', timestamp: now - 5 }],
    }

    expect(recentAuthenticatorMfa(recentClaims, now)).toBe(new Date((now - 60) * 1000).toISOString())
    expect(recentAuthenticatorMfa(staleClaims, now)).toBeNull()
    expect(recentAuthenticatorMfa(trustedDeviceOnly, now)).toBeNull()
  })
})
