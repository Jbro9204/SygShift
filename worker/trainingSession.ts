// Read only the server's session projection. Test eligibility is separate
// from verification level and never substitutes for a permission check.
export interface TrainingSessionFields {
  is_training?: boolean
  mfa_required?: boolean
  training_guard_eligible?: boolean
  training_access_until?: string | null
  training_server_time?: string | null
}

const maximumWindowMs = 168 * 3_600_000

export function validTrainingSession(context: TrainingSessionFields & { role?: string }) {
  if (context.is_training === undefined || context.is_training === false) {
    return context.training_guard_eligible == null && context.training_access_until == null && context.training_server_time == null
  }
  if (context.is_training !== true || context.role !== 'guard' || context.training_guard_eligible !== true
    || context.mfa_required !== false || typeof context.training_access_until !== 'string'
    || typeof context.training_server_time !== 'string') return false
  const deadline = Date.parse(context.training_access_until)
  const serverTime = Date.parse(context.training_server_time)
  const now = Date.now()
  // The database window has no grace period. Allow a minute of clock skew
  // only when comparing the maximum lifetime with the separate Worker clock.
  return deadline > serverTime && deadline - serverTime <= maximumWindowMs
    && deadline > now && deadline - now <= maximumWindowMs + 60_000
}
