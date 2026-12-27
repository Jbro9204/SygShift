import { expect, it, vi } from 'vitest'
import { getSchedulerWeek } from './schedule'

const rpc = vi.hoisted(() => vi.fn())
vi.mock('../lib/supabase', () => ({ getSupabaseClient: () => ({ rpc }) }))

it('does not expose an unrelated planning revision even when a stale response succeeds', async () => {
  rpc.mockImplementation(async (name: string) => ({ data: name === 'get_weekly_schedule_payload' ? {
    id: '10000000-0000-4000-8000-000000000001',
    week_starts_on: '2026-12-20', revision: 32, status: 'published', published_at: '2026-12-19T15:00:00Z', shifts: [],
  } : [], error: null }))
  await expect(getSchedulerWeek('2026-12-27')).rejects.toThrow('planning week could not be verified')
  await expect(getSchedulerWeek('2026-12-20')).resolves.toMatchObject({ week_starts_on: '2026-12-20', revision: 32 })
})
