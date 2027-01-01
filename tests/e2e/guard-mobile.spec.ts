import { expect, test, type Page } from '@playwright/test'

const fixture = 'http://127.0.0.1:' + (4186 + Number(process.env.PLAYWRIGHT_PORT_OFFSET ?? 0)) + '/tests/fixtures/guard-shell.html'
const viewports = [{ width: 320, height: 700 }, { width: 360, height: 800 }, { width: 390, height: 844 }, { width: 412, height: 915 }]
test.use({ timezoneId: 'America/Denver' })

test('Guard patrol saves Hit 1 without credit, files other visits and resumes the same gallery upload', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 700 })
  const requests: string[] = []
  const camera: string[] = []
  await page.exposeFunction('unexpectedCamera', () => camera.push('used'))
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'mediaDevices', { value: {
      getUserMedia: async () => {
        await (window as unknown as { unexpectedCamera(): Promise<void> }).unexpectedCamera()
        throw new Error('Camera denied')
      },
    } })
  })
  await page.route('**/api/v1/patrol/hits/*/evidence/upload-url', async route => {
    const request = route.request()
    requests.push(request.url() + ':' + request.postDataJSON().idempotencyKey)
    if (requests.length === 1) return route.fulfill({ status: 503, json: { detail: 'Transfer interrupted' } })
    await route.fulfill({ json: { evidenceId: '10000000-0000-4000-8000-000000000055', status: 'stored' } })
  })
  await page.goto(fixture + '?path=/patrol/my-patrol')
  const rows = page.locator('.patrol-obligation-row')
  const dialog = page.getByRole('dialog')
  const fill = async (n: number) => {
    await rows.nth(n - 1).getByRole('button').click()
    await dialog.getByLabel('Outcome').selectOption('secure')
    await dialog.getByLabel(/Patrol note/).fill('All entries secured on visit ' + n)
  }
  const saveDraft = async () => {
    await dialog.getByRole('button', { name: 'Save checkpoint draft' }).click()
    await expect(dialog.getByText('Draft saved. No completion credit recorded.')).toBeVisible()
    await dialog.getByRole('button', { name: 'Close', exact: true }).click()
  }
  await expect(rows).toHaveCount(4)
  await fill(1)
  await expect(dialog.getByText(/Submitting without verified proof/)).toBeVisible()
  await saveDraft()
  await expect(rows.first()).toContainText('Saved draft · not submitted')
  for (const n of [2, 3]) {
    await fill(n)
    await dialog.getByRole('button', { name: 'Submit patrol hit' }).click()
    await expect(rows.nth(n - 1)).toContainText('Completed and recorded')
  }
  await fill(4)
  await expect(dialog.getByText(/submit this observation for review/)).toHaveCount(0)
  await dialog.getByRole('button', { name: 'Submit patrol hit' }).click()
  await expect(rows.nth(3)).toContainText('Completed and recorded')
  await expect(page.locator('.patrol-progress')).toContainText('75%')
  for (const retry of [false, true]) {
    await rows.first().getByRole('button').click()
    await expect(dialog.getByLabel(/Patrol note/)).toHaveValue('All entries secured on visit 1')
    await expect(dialog.locator('input[type="file"]:not([capture])')).toHaveCount(2)
    await expect(dialog.getByLabel('Take photo')).toHaveAttribute('capture', 'environment')
    const picker = dialog.locator('input[name="proof"]')
    expect(await picker.getAttribute('capture')).toBeNull()
    await picker.setInputFiles({ name: 'gallery.jpg', mimeType: 'image/jpeg', buffer: Buffer.from('synthetic photo') })
    await dialog.getByRole('button', { name: 'Submit patrol hit' }).click()
    if (!retry) {
      await expect(dialog.getByRole('alert')).toContainText('Draft saved. gallery.jpg pending')
      await dialog.getByRole('button', { name: 'Cancel' }).click()
    }
  }
  await expect(rows.first()).toContainText('Completed and recorded')
  await expect(page.locator('.patrol-progress')).toContainText('100%')
  await expect(page.locator('body')).toHaveAttribute('data-visit-count', '4')
  expect(requests).toHaveLength(2)
  expect(requests[0]).toBe(requests[1])
  expect(camera).toEqual([])
})

test('Guard patrol reconnects, signs filed visits and reopens for a separate PAT supplement', async ({ page, context }, info) => {
  if (info.project.name === 'mobile-chromium') await page.setViewportSize({ width: 320, height: 700 })
  await page.goto(fixture + '?path=/patrol/my-patrol')
  const row = page.locator('.patrol-obligation-list .patrol-obligation-row')
  const dialog = page.getByRole('dialog')
  const panel = page.getByRole('region', { name: 'Visit signatures' })
  for (const n of [2, 3]) {
    await row.nth(n - 1).getByRole('button').click()
    await dialog.getByLabel('Outcome').selectOption('secure')
    await dialog.getByLabel(/Patrol note/).fill(n === 2 ? 'OK' : 'All entries secured on the third visit')
    if (n === 2) {
      await expect(dialog.getByText(/Short notes save/)).toBeVisible()
      await context.setOffline(true)
      await dialog.getByRole('button', { name: 'Submit patrol hit' }).click()
      await expect(dialog.getByText(/Connection interrupted/)).toBeVisible()
      await expect(dialog.getByLabel(/Patrol note/)).toBeEditable()
      await context.setOffline(false)
      await expect(row.nth(1)).toContainText('Completed and recorded')
      await expect(page.locator('.patrol-progress')).toContainText('25%')
    } else {
      await dialog.getByRole('button', { name: 'Submit patrol hit' }).click()
      await expect(row.nth(2)).toContainText('Completed and recorded')
      await page.getByRole('button', { name: 'Overview', exact: true }).click()
      await expect(page.getByRole('heading', { name: 'My active patrols' })).toBeVisible()
      await page.getByRole('button', { name: 'My Patrol', exact: true }).click()
    }
    const name = panel.getByLabel(/Type your name exactly as shown: Test Officer/)
    const sign = panel.getByRole('button', { name: 'Sign this visit' })
    const submit = panel.getByRole('button', { name: n === 2 ? 'Submit patrol for review' : 'Submit patrol supplement' })
    await name.fill('Test McTester')
    await expect(sign).toBeDisabled()
    await expect(submit).toBeDisabled()
    await name.fill('Test Officer')
    await sign.click()
    await expect(panel.getByText('Visit signed. Other visits can stay open.')).toBeVisible()
    if (n === 2) {
      await panel.getByRole('button', { name: 'Edit hit' }).click()
      await dialog.getByLabel('Patrol note').fill('Rechecked entrance')
      await dialog.getByRole('button', { name: 'Save changes' }).click()
      await expect(panel.getByText('Rechecked entrance')).toBeVisible()
      await expect(submit).toBeDisabled()
      await name.fill('Test Officer')
      await sign.click()
      await expect(panel.getByText('Visit signed. Other visits can stay open.')).toBeVisible()
    }
    await submit.click()
    await expect(panel.getByText(n === 2 ? 'Patrol submitted for review as PAT-20260906-1.'
      : 'Patrol submitted for review as PAT-20260906-1-S1.')).toBeVisible()
    await expect(submit).toHaveCount(0)
    await expect(panel.getByRole('button', { name: 'Edit hit' })).toHaveCount(0)
    await expect(page.locator('body')).toHaveAttribute('data-visit-count', String(n - 1))
    expect(await panel.evaluate(element => element.scrollWidth <= element.clientWidth + 1)).toBe(true)
  }
  await expect(page.locator('.patrol-progress')).toContainText('50%')
})

async function openMissingShiftHome(page: Page, theme: string) {
  const errors: string[] = []
  page.on('pageerror', error => errors.push(error.message))
  page.on('requestfailed', request => {
    if (request.resourceType() === 'script') errors.push(new URL(request.url()).pathname + ': ' + request.failure()?.errorText)
  })
  const response = await page.goto(fixture + '?theme=' + theme + '&scenario=missing')
  expect(response?.status()).toBe(200)
  // Wait for the actual Guard view to finish initializing, separately from
  // the unchanged five-second assertion on its missing-shift action.
  try {
    await page.locator('main .home-page[class*="home-page--"]').waitFor({ state: 'visible' })
    await expect(page.getByRole('link', { name: 'Report missing assignment' })).toBeVisible()
  } catch (error) {
    console.error('Guard Home startup:', errors, await page.locator('body').innerText().catch(() => 'unavailable'))
    throw error
  }
  expect(errors).toEqual([])
}

test('historical event title and coverage show the month once and retain the request status', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 })
  await page.goto(fixture + '?path=/events')
  await expect(page.getByRole('heading', { name: 'December 10', exact: true })).toBeVisible()
  await expect(page.locator('.opportunity-card dd').first()).toHaveText('December 10')
  await expect(page.getByText('Withdrawn', { exact: true })).toBeVisible()
})

test('wide headers keep one clock and no duplicate mobile shortcut', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 })
  await openMissingShiftHome(page, 'light')
  await expect(page.locator('.user-system-time__time')).toBeVisible()
  await expect(page.locator('.user-system-time__time')).toHaveText('12:00 PM EDT')
  await expect(page.locator('.sphere-mobile-launcher')).toBeHidden()
  await expect(page.getByRole('link', { name: 'Open My Account' })).toBeInViewport()
})

for (const theme of ['light', 'dark']) {
  test('Guard schedule search fits and finds both training codes in ' + theme, async ({ page }) => {
    await page.goto(fixture + '?theme=' + theme + '&scenario=training-schedule&path=/schedule')
    const search = page.getByRole('searchbox', { name: 'Search your schedule' })
    const cards = page.locator('.employee-shift-card')
    await expect(cards).toHaveCount(2)
    await page.evaluate(() => document.fonts.ready)
    for (const width of [320, 360, 390, 412, 640, 768, 900, 901, 1024, 1280, 1440, 1920]) {
      await page.setViewportSize({ width, height: 700 })
      const metrics = await search.evaluate((input: HTMLInputElement) => {
        const style = getComputedStyle(input, '::placeholder')
        const ctx = document.createElement('canvas').getContext('2d')!
        ctx.font = [style.fontStyle, style.fontWeight, style.fontSize, style.fontFamily].join(' ')
        const available = input.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight)
        return {
          fits: Boolean(input.placeholder) && ctx.measureText(input.placeholder).width <= available,
          inside: input.getBoundingClientRect().right <= innerWidth + 1 && document.documentElement.scrollWidth <= innerWidth + 1,
          clipped: [...document.querySelectorAll<HTMLElement>('.employee-schedule-days, .employee-schedule-day, .employee-shift-card, .employee-shift-card__tags, .employee-schedule-controls')]
            .filter(el => el.scrollWidth > el.clientWidth + 1).map(el => el.className),
        }
      })
      expect(metrics, 'Schedule at ' + width + 'px').toEqual({ fits: true, inside: true, clipped: [] })
    }
    await expect(search).toHaveAccessibleDescription(/site.*post.*notes/i)
    await expect(cards).toHaveText([/Training site · STET/, /Training site · TQTP2/])
    await expect(cards.getByText('Paid training')).toHaveCount(0)
    for (const [query, site] of [['stet', 'Site T'], ['tqtp2', 'Second site'], ['front desk', 'Site T'], ['lobby', 'Site T']]) {
      await search.fill(query)
      await expect(cards).toHaveCount(1)
      await expect(cards).toContainText(site)
    }
    await search.fill('')
    await expect(cards).toHaveCount(2)
  })

  for (const width of [320, 390]) {
    test('My Time at ' + width + 'px shows the full shift and a disabled future assignment in ' + theme, async ({ page }) => {
      await page.setViewportSize({ width, height: 700 })
      await page.goto(fixture + '?theme=' + theme + '&scenario=active-upcoming&path=/time/my-time')
      const picker = page.locator('.clock-shift-picker')
      const label = picker.locator('.clock-shift-picker__display')
      await expect(label).toContainText('12:05–8:00 PM EDT')
      await expect(picker.locator('option:checked')).toHaveText(await label.innerText())
      await expect(picker.locator('option:disabled')).toContainText('Too early')
      await expect(page.getByText(/Too early to clock in\. Clock-in opens 09\/06\/2026, 9:55 PM \(21:55\) EDT/)).toBeVisible()
      await expect(page.locator('.user-system-time__time')).toHaveText('12:00 PM EDT')
      await page.evaluate(() => document.fonts.ready)
      const bell = await page.locator('.header-notification').boundingBox()
      expect(bell!.width).toEqual(bell!.height)
      const clipped = await page.evaluate(() => {
        const width = document.documentElement.clientWidth
        return [...document.querySelectorAll<HTMLElement>('html, body, .workspace, .time-workspace-clock, .clock-shift-picker__display, .clock-shift-details, .user-system-time__time')]
          .filter(element => {
            const rect = element.getBoundingClientRect()
            return rect.left < 0 || rect.right > width + 1 || element.scrollWidth > element.clientWidth + 1
              || (element.matches('.clock-shift-picker__display') && element.scrollHeight > element.clientHeight + 1)
          }).map(element => [element.className || element.tagName, element.clientWidth, element.scrollWidth])
      })
      expect(clipped).toEqual([])
      await picker.locator('select').focus()
      await page.keyboard.press('ArrowDown')
      await expect(picker.locator('option:checked')).toHaveText(await label.innerText())
    })
  }
  for (const viewport of viewports) {
    test('Guard Home fits ' + viewport.width + 'px in ' + theme + ' mode with full account controls', async ({ page }) => {
      await page.setViewportSize(viewport)
      await openMissingShiftHome(page, theme)
      await expect(page.locator('.sphere-mobile-launcher')).toContainText('99+')
      await expect(page.locator('.user-menu__avatar')).toHaveText('TM')
      const bell = await page.locator('.header-notification').boundingBox()
      expect(bell!.width).toBe(bell!.height)
      const layout = await page.evaluate(() => {
        const avatar = document.querySelector('.user-menu__avatar')!.getBoundingClientRect()
        const initials = document.querySelector('.user-menu__avatar > span')!.getBoundingClientRect()
        const clipped = [...document.querySelectorAll<HTMLElement>('.topbar :is(button, a), .home-page > section, .home-quick-action, .home-quick-action small, .home-announcement-list article')]
          .filter(element => {
            const rect = element.getBoundingClientRect()
            const overflow = element.clientWidth + 1 < element.scrollWidth && !element.matches('.header-notification')
            return rect.width === 0 || rect.left < 0 || rect.right > innerWidth || overflow
          }).map(element => element.className)
        return {
          width: document.documentElement.scrollWidth, clipped,
          offsetX: Math.abs(initials.left + initials.width / 2 - avatar.left - avatar.width / 2),
          offsetY: Math.abs(initials.top + initials.height / 2 - avatar.top - avatar.height / 2),
        }
      })
      expect(layout.width).toBe(viewport.width)
      expect(layout.clipped).toEqual([])
      expect(layout.offsetX).toBeLessThan(1)
      expect(layout.offsetY).toBeLessThan(1)
      await page.getByRole('link', { name: /Report sick \/ call-off/ }).click({ trial: true })
    })
  }
  for (const [path, selector] of [['/time/my-time', 'a[href*="report-missing-shift"]'], ['/actions', '.action-summary article:nth-child(2)'], ['/schedule', '.schedule-intro']]) {
    test('Guard ' + path + ' keeps SygSphere in the header above content in ' + theme + ' mode', async ({ page }) => {
      await page.setViewportSize({ width: 360, height: 800 })
      await page.goto(fixture + '?theme=' + theme + '&scenario=missing&path=' + path)
      const shortcut = page.getByRole('link', { name: /Open SygSphere/ })
      await expect(shortcut).toHaveAttribute('href', '/sygsphere')
      await expect(page.locator('header.topbar .sphere-mobile-launcher')).toBeVisible()
      const target = page.locator(selector)
      await expect(target).toBeInViewport()
      const bounds = await target.boundingBox()
      const linkBounds = await shortcut.boundingBox()
      expect(linkBounds!.y + linkBounds!.height).toBeLessThanOrEqual(bounds!.y)
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(360)
      if (path === '/actions') await expect(page.getByRole('heading', { name: 'Week of 12/20/2026' })).toBeVisible()
      if (path === '/schedule') {
        await expect(page.locator('html')).toHaveAttribute('data-schedule-subscription', 'schedule-live:2026-12-20')
        await expect(page.getByText('No assigned shifts in range', { exact: true })).toBeVisible()
        await expect(page.getByText(/Schedule acknowledgments could not load/)).toHaveCount(0)
        await page.getByRole('button', { name: 'Next week', exact: true }).click()
        await expect(page.locator('html')).toHaveAttribute('data-schedule-subscription', 'schedule-live:2026-12-27')
        await expect(page.getByText('No assigned shifts in range', { exact: true })).toBeVisible()
      }
      if (path === '/time/my-time') await target.click({ trial: true })
      await shortcut.click({ trial: true })
    })
  }
}

for (const theme of ['light', 'dark']) {
  test('Retired HR links at 125%, 150% and 200% zoom in ' + theme + ' keep identity guidance and both destinations usable', async ({ page }) => {
    for (const [path, zoom] of [['/hr', 1.25], ['/hr/onboarding', 1.5], ['/hr/documents', 2]] as const) {
      await page.setViewportSize({ width: Math.floor(1280 / zoom), height: Math.floor(800 / zoom) })
      await page.goto(fixture + '?theme=' + theme + '&path=' + path)
      const handoff = page.locator('.page--people-handoff')
      await expect(handoff.getByText(/Verify your identity in Sygilant if asked/)).toBeVisible()
      const open = handoff.getByRole('link', { name: 'Open People & HR' })
      const back = handoff.getByRole('link', { name: 'Back to SygShift' })
      await expect(open).toHaveAttribute('href', 'https://sygilant.us/hr')
      await expect(back).toHaveAttribute('href', '/')
      await open.click({ trial: true })
      await back.click({ trial: true })
      await expect(handoff.locator('form, input')).toHaveCount(0)
      await page.evaluate(() => document.fonts.ready)
      expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1)
    }
  })

  test('Team navigation keeps Accountability whole across phone and zoom breakpoints in ' + theme, async ({ page }) => {
    await page.goto(fixture + '?theme=' + theme + '&scenario=missing&path=/time/team')
    const label = page.getByText('Accountability', { exact: true })
    await expect(label).toBeVisible()
    await page.evaluate(() => document.fonts.ready)
    for (const width of [320, 399, 400, 402, 426, 502, 524, 640, 720, 721]) {
      await page.setViewportSize({ width, height: width >= 640 ? 400 : 568 })
      const result = await label.evaluate(el => {
        const range = document.createRange()
        range.selectNodeContents(el)
        const link = el.closest('a')!
        return {
          lines: range.getClientRects().length,
          fits: link.scrollWidth <= link.clientWidth + 1,
          scrolls: document.documentElement.scrollWidth > innerWidth + 1,
        }
      })
      expect(result, 'Team tabs at ' + width + 'px').toEqual({ lines: 1, fits: true, scrolls: false })
      await page.getByRole('link', { name: 'Accountability', exact: true }).click({ trial: true })
    }
  })

  test('Mobile ' + theme + ': time tabs and HR handoff fit with full header controls', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 700 })
    for (const path of ['/time/my-time', '/time/team', '/hr/onboarding']) {
      await page.goto(fixture + '?theme=' + theme + '&scenario=missing&path=' + path)
      await expect(page.locator('.header-notification')).toBeVisible()
      await expect(page.locator('.user-menu__divider').first()).toBeHidden()
      if (path === '/time/team') {
        const label = page.getByText('Accountability', { exact: true })
        await expect(label).toBeVisible()
        const lines = await label.evaluate(el => {
          const range = document.createRange()
          range.selectNodeContents(el)
          return range.getClientRects().length
        })
        expect(lines).toEqual(1)
      } else if (path.startsWith('/hr')) {
        await expect(page.getByRole('link', { name: 'Open People & HR' })).toHaveAttribute('href', 'https://sygilant.us/hr')
        await expect(page.getByText(/Verify your identity in Sygilant if asked/)).toBeVisible()
        await page.getByRole('link', { name: 'Open People & HR' }).click({ trial: true })
        await page.getByRole('link', { name: 'Back to SygShift' }).click({ trial: true })
      } else await expect(page.locator('.time-workspace-tabs')).toBeVisible()
      await page.evaluate(() => document.fonts.ready)
      expect(await page.evaluate(() => document.documentElement.scrollWidth), path).toBe(320)
    }
  })
}
