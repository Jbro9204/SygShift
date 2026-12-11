// The protected Separation lane is provided only by Sygilant. Do not offer
// its vault or records in SygShift's general document actions. Access is
// still authorized independently by the shared document service.
const separationVaultCode = 'hr-separation'

export function isOrdinaryDocumentVault(vault: { code: string }): boolean {
  return vault.code !== separationVaultCode
}

export function isOrdinaryDocumentRecord(record: { vaultCode: string }): boolean {
  return record.vaultCode !== separationVaultCode
}
import type { HrDocumentRecord } from '../data/hrDocuments'


// SygShift no longer offers company HR form sources. This is an app-surface
// rule; the shared document service remains available to Sygilant.
export function isSygShiftDocumentWorkspaceRecord(record: Pick<HrDocumentRecord, 'vaultCode' | 'employeeId' | 'sourceMetadata'>): boolean {
  if (!isOrdinaryDocumentRecord(record)) return false
  const source = record.employeeId ? null : record.sourceMetadata
  if (source?.sourceType === 'controlled_form') return false
  return source?.documentKind !== 'hr_source' || source.sourceType === 'reference_material'
}
