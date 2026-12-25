import { expect, test, type Page } from '@playwright/test'

async function openReview(page: Page, scenario: string) {
  await page.context().route('**/*', route => route.request().url().startsWith('http://127.0.0.1:4298/') ? route.continue() : route.abort())
  await page.goto('/tests/fixtures/payroll-review.html' + scenario)
  await expect(page.getByRole('heading', { name: 'Payroll Review Queue' })).toBeVisible()
}

test('McTester: the Guard clock and tabs fit a 320 px phone without a scroll strip', async ({page}) => {
  await page.context().route('**/*', route => route.request().url().startsWith('http://127.0.0.1:4298/') ? route.continue() : route.abort())
  await page.setViewportSize({width:320,height:700})
  await page.goto('/tests/fixtures/payroll-review.html?guard-clock')
  await expect(page.getByText('SygShift Time')).toBeVisible()
  await expect(page.getByRole('button', {name:'Clock in'})).toBeDisabled()
  await expect(page.getByRole('link', {name:'Report missing assignment'})).toBeVisible()
  for (const selector of ['body','.time-workspace-tabs','.time-workspace-clock','.time-workspace-header']) {
    expect(await page.locator(selector).evaluate(el => el.scrollWidth-el.clientWidth),selector).toBeLessThanOrEqual(1)
  }
})

test('Team dates: an invalid link blocks the review until the correct period is selected', async ({page}) => {
  await page.context().route('**/*', route => route.request().url().startsWith('http://127.0.0.1:4298/') ? route.continue() : route.abort())
  await page.goto('/tests/fixtures/payroll-review.html?invalid-team')
  await expect(page.getByRole('alert')).toContainText('46 days')
  await expect(page.getByRole('button',{name:'Use current week'})).toBeVisible()
  await expect(page.getByText('Test McTester')).toHaveCount(0)
  await page.getByLabel('From',{exact:true}).fill('2026-12-20')
  await expect(page.getByText('Test McTester').first()).toBeVisible()
  await page.getByLabel('Through',{exact:true}).fill('')
  await expect(page.getByRole('alert')).toContainText('46 days')
  await expect(page.getByText('Test McTester')).toHaveCount(0)
})

async function exportLock(page: Page) {
  await page.getByRole('link', { name: 'Export & History' }).click()
  await page.getByLabel('Export note').fill('Check eligibility only; never lock')
  return page.getByRole('button', { name: 'Lock official export' })
}

test('McTester: a zero-minute conflict next to payable hours blocks all three views', async ({ page }) => {
  await openReview(page, '?scenario=blocked-with-hours')
  await expect(page.getByRole('button', { name: 'Fix blocker' }).first()).toBeVisible()
  await page.getByRole('link', { name: 'Employee Payroll', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Employee Payroll', exact: true }).first()).toBeVisible()
  await expect(page.getByRole('article').filter({ hasText: 'Test McTester' }).getByText('Needs review', { exact: true }).first()).toBeVisible()
  await expect(page.getByRole('article').filter({ hasText: 'Test McTester' }).getByText('Ready', { exact: true })).toHaveCount(0)
  await expect(await exportLock(page)).toBeDisabled()
})

test('McTester: a live shift waits for clock-out, not a correction; refresh rechecks the same period', async ({ page }) => {
  await openReview(page, '?scenario=open')
  const active = page.getByRole('heading', { name: /Shifts in progress/i })
  await expect(active).toBeVisible()
  const shifts = page.getByRole('region', { name: 'Shifts in progress' })
  const main = page.getByRole('main')
  await expect(shifts).toContainText('Test McTester')
  await expect(shifts).toContainText('Site T')
  await expect(shifts).toContainText('Day patrol')
  await expect(shifts).toContainText(/Clocked in.*7:00\s*AM/i)
  await expect(shifts).toContainText(/Scheduled end.*3:00\s*PM/i)
  await expect(shifts).toContainText(/Review if still open.*9:00\s*PM/i)
  await expect(main).not.toContainText(/totals do not match|reconciliation failed|reconciliation needs review/i)
  await expect(page.getByRole('button', { name: 'Fix blocker' })).toHaveCount(0)
  expect(await main.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1)
  expect(await shifts.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1)
  await expect(await exportLock(page)).toBeDisabled()
  await expect(page.locator('.payroll-export-panel')).toContainText(/in progress|clock.out/i)
  await page.getByRole('link', { name: 'Review Queue', exact: true }).click()
  await page.getByRole('button', { name: 'Refresh review', exact: true }).click()
  await expect(active).toHaveCount(0)
  await expect(page.getByLabel('From', { exact: true })).toHaveValue('2026-12-20')
  await expect(page.getByLabel('Through', { exact: true })).toHaveValue('2026-12-26')
  await expect(await exportLock(page)).toBeEnabled()
  expect(await page.evaluate(() => (window as Window & { fixtureCalls?: string[] }).fixtureCalls)).toEqual(['get_timekeeping_review_v2'])
})

test('McTester: active shift cannot conceal a real allocation mismatch', async ({ page }) => {
  await openReview(page, '?scenario=mismatch')
  await expect(page.getByRole('heading', { name: /Shifts in progress/i })).toBeVisible()
  await expect(page.getByRole('main')).toContainText('Payroll reconciliation needs review')
  await expect(page.getByRole('main')).toContainText(/Paid totals do not match: 480 min.*479 min/i)
  await expect(await exportLock(page)).toBeDisabled()
})

test('McTester: at the review deadline a missing departure becomes actionable', async ({ page }) => {
  await openReview(page, '?scenario=overdue')
  await expect(page.getByRole('button', { name: 'Fix blocker' })).toBeVisible()
  await expect(page.getByRole('main')).toContainText(/missing clock.out/i)
  await expect(page.getByRole('heading', { name: /Shifts in progress/i })).toHaveCount(0)
  await expect(await exportLock(page)).toBeDisabled()
})

for (const readOnly of [false, true]) {
  test('McTester: Payroll Time Tools opens Team with the selected dates for a ' + (readOnly ? 'viewer' : 'manager'), async ({ page }) => {
    await openReview(page, '?scenario=mixed' + (readOnly ? '&readonly' : ''))
    const tools = page.getByRole('link', { name: 'Time Tools', exact: true })
    await expect(tools).toHaveAttribute('href', '/time/team?from=2026-12-20&through=2026-12-26')
    await tools.click()
    await expect(page.getByRole('heading', { name: 'Team Attendance', exact: true })).toBeVisible()
    await expect(page.getByLabel('From', { exact: true })).toHaveValue('2026-12-20')
    await expect(page.getByLabel('Through', { exact: true })).toHaveValue('2026-12-26')
    await page.getByRole('button', { name: /Test McTester/ }).click()
    await expect(page.getByRole('button', { name: 'Open Employee Time' })).toHaveCount(readOnly ? 0 : 1)
    if (readOnly) await expect(page.getByText('View-only access')).toBeVisible()
  })

  test('McTester: active shift and duplicate punches with ' + (readOnly ? 'view only' : 'time management only'), async ({ page }) => {
    await openReview(page, '?scenario=mixed' + (readOnly ? '&readonly' : ''))
    await expect(page.getByRole('heading', { name: /Shifts in progress/i })).toBeVisible()
    await expect(page.getByRole('main')).toContainText(/duplicate clock-out/i)
    const fix = page.getByRole('button', { name: 'Fix blocker' })
    if (readOnly) {
      await expect(fix).toHaveCount(0)
      await expect(page.getByRole('main')).toContainText(/view only/i)
    } else {
      await expect(fix).toHaveCount(1)
      await fix.click()
      const editor = page.getByRole('dialog', { name: 'Fix payroll blocker' })
      await expect(editor).toContainText('Test McTester')
      await expect(editor).toContainText('12/20/2026')
      await expect(editor).not.toContainText('Day patrol')
      await expect(editor.getByRole('group', { name: 'Choose the punch or assignment to correct' }).getByRole('button')).toHaveCount(5)
    }
  })
}

for (const carry of [false, true]) {
  test('McTester: resolved alert cannot hide duplicate clock-outs across revisions from ' + (carry ? 'prior' : 'current') + ' workday', async ({ page }) => {
    const errors: string[] = []
    page.on('pageerror', error => errors.push(error.stack ?? error.message))
    await openReview(page, carry ? '?carry' : '')
    await expect(page.getByRole('heading', { name: 'Payroll blockers' })).toBeVisible()
    await expect(page.getByText(/Duplicate clock-out/i).first()).toBeVisible()
    await page.getByRole('button', { name: 'Fix blocker' }).click()
    const editor = page.getByRole('dialog', { name: 'Fix payroll blocker' })
    await expect.poll(async () => errors.length ? errors : editor.isVisible()).toBe(true)
    await expect(editor).toContainText('Test McTester')
    await expect(editor).toContainText(carry ? '12/19/2026' : '12/20/2026')
    const choices = editor.getByRole('group', { name: 'Choose the punch or assignment to correct' })
    await expect(choices.getByRole('button')).toHaveCount(5)
    await expect(editor).not.toContainText('Unrelated patrol')
    expect(await choices.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1)
    await expect(choices.getByRole('button', { name: /Employee.*12\/19\/2026/i })).toHaveCount(1)
    await expect(choices.getByRole('button', { name: /Automatic \/ system.*7:00 AM/i })).toHaveCount(1)
    await expect(choices.getByRole('button', { name: /Supervisor.*7:00 AM/i })).toHaveCount(1)
    await expect(choices.getByRole('button', { name: /Supervisor.*Corrected.*6:00 PM/i })).toHaveCount(1)
    const clockIn = choices.getByRole('button', { name: /Employee.*Corrected/i })
    await expect(clockIn).toContainText(/7:00 AM/)
    await clockIn.click()
    const correction = page.getByRole('dialog', { name: 'Correct punch', exact: true })
    await expect(correction.locator('input[type=date]')).toHaveValue('2026-12-20')
    await expect(correction.locator('input[type=time]')).toHaveValue('07:00')
    await correction.getByRole('button', { name: 'Cancel' }).click()
    await expect(correction).toHaveCount(0)
    await page.keyboard.press('Escape')
    await expect(editor).toHaveCount(0)
    await page.getByRole('link', { name: 'Export & History' }).click()
    await page.getByLabel('Export note').fill('Review must still be blocked')
    await expect(page.getByRole('button', { name: 'Lock official export' })).toBeDisabled()
    await expect(page.locator('.payroll-export-panel')).toContainText(/punch/i)
    await page.getByRole('link', { name: 'Review conflicting punches' }).click()
    await expect(page.getByRole('button', { name: 'Fix blocker' })).toBeVisible()
    expect(errors).toEqual([])
  })
}
