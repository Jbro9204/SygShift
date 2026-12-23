import { useEffect, useRef } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { z } from 'zod'
import { schedulerCheck } from '../lib/schedulerCheck'
import { getSupabaseClient } from '../lib/supabase'

const statusSchema = z.object({
  id: z.string().uuid(), employeeId: z.string().uuid(), name: z.string(),
  until: z.iso.datetime({ offset: true }), remainingMs: z.number().positive(),
})
export type Advisory = z.infer<typeof statusSchema>

export function useStaffingAdvisories(scope: string | null) {
  const client = useQueryClient()
  const query = useQuery({
    queryKey: ['staffing-advisories', scope],
    enabled: Boolean(scope), retry: false, gcTime: 0, staleTime: 0,
    queryFn: async ({ signal }) => {
      const { data, error } = await schedulerCheck(signal, async requestSignal =>
        getSupabaseClient().rpc('get_staffing_advisories_v1', {}).abortSignal(requestSignal))
      if (error) throw new Error('Could not check staffing notices.')
      return z.array(statusSchema).parse(data)
    },
    // Remaining time comes from the server, not the device clock.
    refetchInterval: query => Math.max(1000, Math.min(60_000, ...(query.state.data ?? []).map(item => item.remainingMs))),
  })
  const rows = scope && !query.isError && !query.isPaused ? query.data : undefined
  const version = rows?.map(row => row.id).join(':')
  const previous = useRef<string | undefined>(undefined)
  useEffect(() => {
    if (version === undefined) return
    if (previous.current !== undefined && previous.current !== version) {
      void client.invalidateQueries({ queryKey: ['scheduler-roster'] })
      void client.invalidateQueries({ queryKey: ['call-off-coverage'] })
    }
    previous.current = version
  }, [client, version])
  return { rows, failed: Boolean(scope) && (query.isError || query.isPaused), retry: query.refetch }
}
