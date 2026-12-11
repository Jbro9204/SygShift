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
