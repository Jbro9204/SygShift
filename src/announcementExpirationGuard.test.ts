import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const migration = readFileSync(join(process.cwd(), 'supabase/migrations/20261223221000_announcement_expiration_validation.sql'), 'utf8')
const schedulePublish = readFileSync(join(process.cwd(), 'supabase/migrations/20261222183434_schedule_prepared_openings.sql'), 'utf8')

describe('announcement expiration validation migration', () => {
  it('keeps the check in both installed definitions without overwriting either function', () => {
    for (const name of ['public.save_announcement_work_item', 'private.publish_announcement_work_item_internal']) {
      const declarations = migration.split('create or replace function ' + name + '(')
      expect(declarations).toHaveLength(2)
      const body = declarations[1].split('$$;')[0]
      expect(body).toContain('perform private.assert_announcement_visibility_window(')
    }
  })

  it('requires visible-until after publish and leaves the stale vacancy skip in place', () => {
    expect(migration).toContain('Visible until must be after the publish time.')
    expect(migration).toContain('private.assert_announcement_visibility_window')
    expect(migration).toContain('create or replace function public.save_announcement_work_item(')
    expect(migration).toContain('create or replace function private.publish_announcement_work_item_internal(')
    expect(migration).not.toContain('publish_prepared_schedule_announcements')
    expect(schedulePublish).toContain('a.expires_at is null or a.expires_at > cutoff')
  })
})
