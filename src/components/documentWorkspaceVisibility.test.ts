import { describe, expect, it } from 'vitest'
import type { HrDocumentSourceMetadata } from '../data/hrDocuments'
import { isSygShiftDocumentWorkspaceRecord } from './documentWorkspaceVisibility'

const hrForm: HrDocumentSourceMetadata = {
  code: 'TEST-HR-FORM',
  documentKind: 'hr_source',
  lifecycleStatus: 'adopted',
  purpose: 'Test app discovery',
  recordClass: 'Test',
  section: 'Test',
  sourceFilename: 'hr-source.pdf',
  sourceType: 'controlled_form',
  title: 'Test HR form',
}

const companyRecord = { employeeId: null, vaultCode: 'hr-general', sourceMetadata: null }

describe('SygShift document workspace availability', () => {
  it('omits controlled HR sources and older unclassified HR catalog rows', () => {
    expect(isSygShiftDocumentWorkspaceRecord({ ...companyRecord, sourceMetadata: hrForm })).toBe(false)
    expect(isSygShiftDocumentWorkspaceRecord({
      ...companyRecord,
      sourceMetadata: { ...hrForm, sourceType: 'unclassified' },
    })).toBe(false)
  })

  it('keeps previously filed company and employee PDFs, including during a workspace metadata fallback', () => {
    expect(isSygShiftDocumentWorkspaceRecord(companyRecord)).toBe(true)
    expect(isSygShiftDocumentWorkspaceRecord({
      ...companyRecord,
      employeeId: '00000000-0000-4000-8000-000000000003',
      sourceMetadata: hrForm,
    })).toBe(true)
    expect(isSygShiftDocumentWorkspaceRecord({ ...companyRecord, sourceMetadata: undefined })).toBe(true)
  })

  it('keeps guides and training while retaining the existing restricted Separation rule', () => {
    expect(isSygShiftDocumentWorkspaceRecord({
      ...companyRecord,
      sourceMetadata: { ...hrForm, sourceType: 'reference_material' },
    })).toBe(true)
    expect(isSygShiftDocumentWorkspaceRecord({
      ...companyRecord,
      sourceMetadata: { ...hrForm, documentKind: 'training_form', sourceType: 'training_form' },
    })).toBe(true)
    expect(isSygShiftDocumentWorkspaceRecord({ ...companyRecord, vaultCode: 'hr-separation' })).toBe(false)
  })
})
