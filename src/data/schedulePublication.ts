import { z } from 'zod'
import { getSupabaseClient } from '../lib/supabase'

const timestamp = z.string().refine(value => Number.isFinite(Date.parse(value)))
const publication = z.object({
  checkedAt: timestamp,
  total: z.number().int().nonnegative(),
  warnings: z.array(z.object({
    assignmentId: z.string().min(1),
    employeeName: z.string().min(1),
    location: z.string().min(1),
    startsAt: timestamp,
    endsAt: timestamp,
    timeZone: z.string().min(1).refine(timeZone => {
      try { return Boolean(new Intl.DateTimeFormat('en-US', { timeZone })) } catch { return false }
    }),
    weekStart: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  })).max(50),
}).refine(data => data.warnings.length === Math.min(data.total, 50))

export function canCheckSchedulePublication(permissions: readonly string[]) {
  return ['schedule.manage', 'scheduler.manage', 'schedule.publish'].some(permission => permissions.includes(permission))
}

export async function checkSchedulePublication() {
  // No client-selected employee or browser clock. The shared read-only RPC
  // compares current drafts with the live coverage in a single RLS snapshot.
  const { data, error } = await getSupabaseClient().rpc('sygilant_schedule_publish_warnings_v1')
  if (error) throw error
  return publication.parse(data)
}
