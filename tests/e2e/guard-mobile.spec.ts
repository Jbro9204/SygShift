import { expect, test, type Page } from '@playwright/test'

const fixture = 'http://127.0.0.1:' + (4186 + Number(process.env.PLAYWRIGHT_PORT_OFFSET ?? 0)) + '/tests/fixtures/guard-shell.html'
const viewports = [{ width: 320, height: 700 }, { width: 360, height: 800 }, { width: 390, height: 844 }, { width: 412, height: 915 }]
test.use({ timezoneId: 'America/Denver' })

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
  await expect(page.locator('.sphere-mobile-launcher')).toBeHidden()
  await expect(page.getByRole('link', { name: 'Open My Account' })).toBeInViewport()
})

for (const theme of ['light', 'dark']) {
  for (const viewport of viewports) {
    test('Guard Home fits ' + viewport.width + 'px in ' + theme + ' mode with full account controls', async ({ page }) => {
      await page.setViewportSize(viewport)
      await openMissingShiftHome(page, theme)
      await expect(page.locator('.sphere-mobile-launcher')).toContainText('99+')
      await expect(page.locator('.user-menu__avatar')).toHaveText('TM')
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
      if (path === '/time/my-time') await target.click({ trial: true })
      await shortcut.click({ trial: true })
    })
  }
}

for (const theme of ['light', 'dark']) {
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
      } else await expect(page.locator('.time-workspace-tabs')).toBeVisible()
      await page.evaluate(() => document.fonts.ready)
      expect(await page.evaluate(() => document.documentElement.scrollWidth), path).toBe(320)
    }
  })
}
