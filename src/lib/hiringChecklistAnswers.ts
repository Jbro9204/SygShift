const denverStatuses = new Set([
  'preparing',
  'submitted',
  'verified',
  'denverApprovedIssued',
  'denverVerifiedPending',
])

export function hiringChecklistDenverStatusAccepted(value: string): boolean {
  return denverStatuses.has(value)
}
