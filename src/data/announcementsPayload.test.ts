import { beforeEach, describe, expect, it, vi } from 'vitest'
import { getActiveAnnouncementBanners, isCurrentBanner, publishAnnouncementWorkItem, saveAnnouncementBanner } from './announcements'

const supabase = vi.hoisted(() => ({ rpc: vi.fn() }))

vi.mock('../lib/supabase', () => ({
  getSupabaseClient: () => supabase,
}))

describe('employee-facing announcement banner payload', () => {
  beforeEach(() => {
    supabase.rpc.mockReset()
  })

  it('binds each receipt to the exact draft and rejects mixed replay responses', async () => {
    const data = { id: '10000000-0000-4000-8000-000000000001', workItemId: 'one', recipientCount: 1, title: 'Test', body: 'Fixture' }
    supabase.rpc.mockResolvedValue({ data })
    await expect(publishAnnouncementWorkItem('one')).resolves.toEqual(data)
    await expect(publishAnnouncementWorkItem('other')).rejects.toThrow()
    supabase.rpc.mockResolvedValue({ data: { ...data, alreadyPublished: true } })
    await expect(publishAnnouncementWorkItem('one')).rejects.toThrow()
  })

  it('recognizes the locked already-published receipt without fabricating delivery counts', async () => {
    const receipt = { id: '10000000-0000-4000-8000-000000000001', alreadyPublished: true }
    supabase.rpc.mockResolvedValueOnce({ data: receipt })
    await expect(publishAnnouncementWorkItem('draft')).resolves.toEqual(receipt)
    expect(supabase.rpc).toHaveBeenCalledExactlyOnceWith('publish_announcement_work_item', { target_work_item_id: 'draft' })
    supabase.rpc.mockResolvedValueOnce({ data: { ...receipt, alreadyPublished: false } })
    await expect(publishAnnouncementWorkItem('draft')).rejects.toThrow()
  })

  it('retires both July banner windows while keeping current notices with the same title and all history intact', async () => {
    const notice = {
      title: 'SCHEDULE MIGRATION', message: 'Check your schedule.', tone: 'info',
      ctaLabel: 'Open', ctaHref: '/schedule', audience: 'all', audienceRoles: [],
      active: true, lifecycleStatus: 'active', startsAt: '2026-07-19T12:00:00Z',
      expiresAt: null, canceledAt: null, createdAt: '2026-07-19T12:00:00Z', updatedAt: '2026-07-19T12:00:00Z',
    }
    const rows = [
      { lifecycleStatus: 'expired' }, { expiresAt: '2026-08-02T12:00:00Z' },
      { startsAt: '2026-07-17T12:00:00Z', expiresAt: '2026-07-31T12:00:00Z', message: 'Earlier notice' },
      { tone: 'urgent', expiresAt: '2026-12-28T00:00:00Z' }, { startsAt: '2026-12-27T12:00:00Z', expiresAt: '2026-12-28T00:00:00Z' }, { expiresAt: '2026-12-27T12:00:00Z' },
      { startsAt: '2026-12-27T12:00:01Z' }, { active: false }, { canceledAt: '2026-07-20T12:00:00Z' },
    ].map((changes, index) => ({ ...notice, ...changes, id: '10000000-0000-4000-8000-00000000000' + index }))
    supabase.rpc.mockResolvedValue({ data: rows, error: null })
    const cards = await getActiveAnnouncementBanners()
    expect(cards.filter(card => isCurrentBanner(card, '2026-12-27T12:00:00Z')).map(row => row.id))
      .toEqual([rows[3].id, rows[4].id])
    expect(isCurrentBanner({ ...cards[3], expiresAt: null }, '2026-12-27T12:00:00Z')).toBe(false)
    expect(isCurrentBanner({ ...cards[3], startsAt: new Date(Date.now() - 60_000).toISOString(), expiresAt: new Date(Date.now() + 60_000).toISOString() })).toBe(true)
    expect(isCurrentBanner(cards[1])).toBe(false)
    expect(cards).toHaveLength(9)
    expect(supabase.rpc).toHaveBeenCalledExactlyOnceWith('get_active_announcement_banners')
  })

  it('refuses an invalid dedicated window or audience before calling the server', async () => {
    const input = { title: 'Alert', message: 'Test', active: true, audience: 'all' as const, audienceRoles: [], tone: 'urgent' as const,
      startsAt: new Date(Date.now() + 30_000).toISOString(), expiresAt: new Date(Date.now() + 60_000).toISOString() }
    for (const expiresAt of [null, 'infinity', input.startsAt, '2000-01-01T00:00:00Z']) {
      await expect(saveAnnouncementBanner({ ...input, expiresAt })).rejects.toThrow('expiration')
    }
    await expect(saveAnnouncementBanner({ ...input, startsAt: null })).rejects.toThrow('starts')
    await expect(saveAnnouncementBanner({ ...input, audience: 'roles' })).rejects.toThrow('role')
    expect(supabase.rpc).not.toHaveBeenCalled()
    supabase.rpc.mockResolvedValue({ error: { message: 'Cannot publish' } })
    await expect(saveAnnouncementBanner(input)).rejects.toThrow('Cannot publish')
    expect(supabase.rpc).toHaveBeenCalledWith('upsert_announcement_banner', expect.objectContaining({
      target_starts_at: input.startsAt, target_expires_at: input.expiresAt, target_audience: 'all',
    }))
  })

  it('accepts a mixed dedicated-banner and ordinary-announcement feed with one lifecycle contract', async () => {
    supabase.rpc.mockResolvedValue({
      data: [
        {
          id: '10000000-0000-4000-8000-000000000001',
          title: 'System maintenance',
          message: 'Maintenance is in progress.',
          tone: 'urgent',
          ctaLabel: null,
          ctaHref: null,
          audience: 'all',
          audienceRoles: [],
          active: true,
          lifecycleStatus: 'active',
          startsAt: '2026-10-27T13:00:00.000Z',
          expiresAt: '2026-10-28T13:00:00.000Z',
          canceledAt: null,
          createdAt: '2026-10-27T13:00:00.000Z',
          updatedAt: '2026-10-27T13:00:00.000Z',
        },
        {
          id: '20000000-0000-4000-8000-000000000002',
          title: 'Published employee announcement',
          message: 'An ordinary announcement shares the banner feed.',
          tone: 'info',
          ctaLabel: 'Open SygShift',
          ctaHref: '/',
          audience: 'roles',
          audienceRoles: ['guard'],
          active: true,
          lifecycleStatus: 'active',
          startsAt: '2026-10-27T12:00:00.000Z',
          expiresAt: '2026-11-10T12:00:00.000Z',
          canceledAt: null,
          createdAt: '2026-10-27T12:00:00.000Z',
          updatedAt: '2026-10-27T12:00:00.000Z',
        },
      ],
      error: null,
    })

    await expect(getActiveAnnouncementBanners()).resolves.toMatchObject([
      { lifecycleStatus: 'active', tone: 'urgent' },
      { lifecycleStatus: 'active', tone: 'info' },
    ])
    expect(supabase.rpc).toHaveBeenCalledWith('get_active_announcement_banners')
  })
})
