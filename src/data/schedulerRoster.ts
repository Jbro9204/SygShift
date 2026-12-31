import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { z } from 'zod'
import { scheduledOvertimeWeek } from '../lib/scheduledOvertime'
import { schedulerCheck } from '../lib/schedulerCheck'
import { getSupabaseClient } from '../lib/supabase'

const mode = z.enum(['standard', 'restricted'])
const status = z.enum(['default', 'approved', 'preferred', 'restricted'])
const checks = z.object({
  employeeId: z.string().uuid(),
  blockers: z.array(z.string()),
  warnings: z.array(z.string()),
})
const projection = scheduledOvertimeWeek.extend({
  employeeId: z.string().uuid(),
  shiftId: z.string().uuid().nullish(),
  affectedWeeks: z.array(scheduledOvertimeWeek).optional(),
  requiresOverride: z.boolean(),
})
const employee = checks.extend({
  // Missing = not authorized or an older roster; null = checked, none on file.
  guardLicenseNumber: z.string().trim().min(1).nullish(),
  overlaps: z.array(z.object({
    shiftId: z.string().uuid(),
    week: z.iso.date(),
    revision: z.number().int().positive(),
    status: z.enum(['published', 'draft']),
    startsAt: z.iso.datetime({ offset: true }),
    endsAt: z.iso.datetime({ offset: true }),
    location: z.string().min(1),
    timeZone: z.string().min(1),
  }).refine(item => Date.parse(item.startsAt) < Date.parse(item.endsAt))).optional(),
  fieldStaff: z.boolean(),
  hasWorkedHere: z.boolean(),
  trained: z.boolean(),
  status,
  expiresOn: z.iso.date().nullable(),
  expired: z.boolean(),
  available: z.boolean(),
  qualified: z.boolean(),
  currentMinutes: z.number().int().nonnegative(),
  overtimeMinutes: z.number().int().nonnegative(),
  projection: projection.nullable(),
}).refine((row) => !row.projection || row.projection.employeeId === row.employeeId)

const rosterSchema = z.object({
  siteId: z.string().uuid().nullable(),
  mode,
  canManage: z.boolean(),
  employees: z.array(employee),
  review: z.array(checks.extend({ shiftId: z.string().uuid() })),
})

export type RosterEmployee = z.infer<typeof employee>
export type RosterData = z.infer<typeof rosterSchema>
export type RosterQuery = ReturnType<typeof useSchedulerRoster>
export interface RosterRequest {
  ownerId: string | null
  weekKey: string
  siteId: string | null
  shiftId?: string | null
  postId?: string | null
  dates?: string[]
  startTime?: string
  endTime?: string
  useEmployeeTimeZone?: boolean
  eventTimeZone?: string | null
  dispatchMode?: 'primary_shift' | 'concurrent_duty'
  requiresArmed?: boolean
  training?: boolean
  enabled?: boolean
}

type ClearanceChange = { siteId: string } & (
  | { mode: RosterData['mode'] }
  | { employeeId: string; status: RosterEmployee['status']; trained: boolean; expiresOn: string | null }
)

async function rosterRequest(operation: string, args: Record<string, unknown>, signal?: AbortSignal) {
  const result = await schedulerCheck(signal ?? new AbortController().signal, async (requestSignal) =>
    getSupabaseClient().rpc(operation, args).abortSignal(requestSignal),
  ).catch(() => null)
  if (result && !result.error) return result.data
  if (result?.error?.code === '42501') throw new Error('Check your scheduling access and MFA, then try again.')
  if (operation === 'save_scheduler_coverage_v1') {
    throw new Error('Site change not confirmed. Refresh the roster before trying again.')
  }
  throw new Error(result ? 'Unable to check eligibility. Try again.' : 'Roster check interrupted or timed out. Try again.')
}

export async function getSchedulerRoster(request: RosterRequest, signal?: AbortSignal): Promise<RosterData> {
  const result = rosterSchema.safeParse(await rosterRequest('get_scheduler_roster_v1', {
    target_week_starts_on: request.weekKey,
    target_site_id: request.siteId || null,
    target_post_id: request.postId || null,
    target_shift_id: request.shiftId || null,
    shift_operational_dates: request.dates ?? null,
    shift_start_time: request.startTime || null,
    shift_end_time: request.endTime || null,
    use_employee_time_zone: request.useEmployeeTimeZone ?? false,
    event_time_zone: request.eventTimeZone || null,
    target_dispatch_mode: request.dispatchMode ?? null,
    target_requires_armed: request.requiresArmed ?? false,
    target_training: request.training ?? null,
  }, signal))
  if (!result.success || (request.siteId && result.data.siteId !== request.siteId)) {
    throw new Error('Could not verify this roster. Refresh before assigning.')
  }
  return result.data
}

export function useSchedulerRoster({ enabled = true, ownerId, ...request }: RosterRequest) {
  const active = enabled && Boolean(ownerId && request.weekKey)
  const query = useQuery({
    queryKey: ['scheduler-roster', ownerId, request],
    queryFn: ({ signal }) => getSchedulerRoster({ ...request, ownerId }, signal),
    enabled: active,
    retry: false,
    staleTime: 0,
  })
  const scope = [ownerId, request.weekKey, request.siteId, request.shiftId].join(':')
  const [allScope, setAllScope] = useState<string | null>(null)
  const data = active && !query.isError && !query.isPaused ? query.data : undefined
  const byId = new Map(data?.employees.map((row) => [row.employeeId, row]))
  return {
    ...query,
    data,
    byId,
    scope,
    weekKey: request.weekKey,
    hasShift: Boolean(request.shiftId || request.dates?.length),
    showAll: allScope === scope,
    setShowAll: (show: boolean) => setAllScope(show ? scope : null),
    blocksSelection: (id: string | null | undefined) => Boolean(id && (query.isFetching || byId.get(id)?.blockers.length !== 0)),
  }
}

async function saveClearance(change: ClearanceChange) {
  const result = await rosterRequest('save_scheduler_coverage_v1', {
    target_site_id: change.siteId,
    ...('mode' in change ? { target_mode: change.mode } : {
      target_employee_id: change.employeeId,
      target_status: change.status,
      target_trained: change.trained,
      target_expires_on: change.expiresOn,
    }),
  })
  if (!z.object({ siteId: z.literal(change.siteId) }).safeParse(result).success) {
    throw new Error('Site change not confirmed. Refresh the roster before trying again.')
  }
}

export function useSaveClearance() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: saveClearance,
    retry: false,
    networkMode: 'always',
    onSettled: async () => {
      // A timed-out write may have committed. Refresh all weeks, editors and publication reviews.
      await client.invalidateQueries({ queryKey: ['scheduler-roster'] })
    },
  })
}
