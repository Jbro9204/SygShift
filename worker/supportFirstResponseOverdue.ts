export interface SupportFirstResponseOverdueResult {
  queuedCount: number
  skippedCount: number
}

export function readSupportFirstResponseOverdueResult(value: unknown): SupportFirstResponseOverdueResult {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error('The overdue first-response result could not be verified.')
  }
  const record = value as Record<string, unknown>
  if (!Number.isSafeInteger(record.queuedCount) || (record.queuedCount as number) < 0
    || !Number.isSafeInteger(record.skippedCount) || (record.skippedCount as number) < 0) {
    throw new Error('The overdue first-response result could not be verified.')
  }
  return { queuedCount: record.queuedCount as number, skippedCount: record.skippedCount as number }
}

export async function queueSupportFirstResponseOverdue(
  rpc: (name: string, parameters: Record<string, unknown>) => Promise<unknown>,
): Promise<SupportFirstResponseOverdueResult> {
  return readSupportFirstResponseOverdueResult(await rpc('service_queue_support_first_response_overdue', {}))
}
